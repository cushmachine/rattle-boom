import * as THREE from 'three'
import { CFG } from './config.js'
import { mulberry32, formatSeed, randomSeed, randomDir } from './rng.js'

// Cold rock, so the orange player reads against it. Five is enough variety
// between rocks; the variety WITHIN one comes from the vertex colours below.
const TINTS = [0x74879f, 0x7e8ea2, 0x66788e, 0x8a99ae, 0x6f7f93, 0x87899a]

export const CYAN = 0x2fd8ff
export const AMBER = 0xffa42e

export class World {
  constructor(scene, seed = randomSeed()) {
    this.scene = scene
    this.seed = seed >>> 0
    this.seedText = formatSeed(this.seed)

    // Two streams off the one seed, and the split is the whole point.
    //
    //   rng   spent building the room, then thrown away
    //   play  spawn picks, drone rolls — anything that happens while playing
    //
    // Sharing one stream would mean your tenth respawn changed which numbers
    // the next build drew, so "same seed, same room" would only hold in a fresh
    // tab. Split, a seed names one arena whatever happened in the last round.
    this.rng = mulberry32(this.seed)
    this.play = mulberry32(this.seed ^ 0x9e3779b9)

    this.stars = []        // the floating rocks — what you can spawn on
    this.surfaces = []     // everything the body and the camera collide with
    this.gates = []        // [{ pos, normal, color, w, h }]: [0] cyan, [1] amber
    this.ray = new THREE.Raycaster()
    this.cells = roomCells() // the room's free space, a union of boxes
    this._room()
    this._environment() // after _room: it paints the gates
    this._stars()
    this._bodyRig()
    // Raycasts read matrixWorld, and three only fills that in when it renders.
    // Without this the FIRST spawn sweeps rocks that are all still sitting at
    // the origin as far as the raycaster knows, lands 3 m off the real hull,
    // and you float there until the first crawl step re-seats you.
    scene.updateMatrixWorld(true)
    // The build is over. Anything reaching for this now would be pulling room
    // numbers during play — the exact desync the split above exists to stop —
    // so let it throw instead of quietly shifting the next arena.
    this.rng = null
  }

  /**
   * Image-based fill, built out of the room itself: each cube face is that
   * wall as you see it from the middle — dark plating, neon down its border,
   * a gate on the face it lies along. It is what puts a cold edge on the rock and
   * a warm wash off the amber end without adding a single light. Three PMREMs
   * it lazily on first render, so World never needs the renderer.
   *
   * Hung on the MATERIALS, not on scene.environment, and that is the whole
   * performance story of this pass. `scene.environment` compiles USE_ENVMAP
   * into every MeshStandardMaterial in the scene — including the six walls,
   * which fill most of the frame and want none of it. Measured on the software
   * renderer the harness uses: 157 ms a frame with it on the scene, 98 with it
   * off. Per material it costs a few ms, because the rock is a fraction of the
   * pixels. envMapIntensity: 0 does NOT buy this back; the sample still happens.
   *
   * It lives in world.js and not next to the lights in main.js only because
   * main.js is another agent's file this pass. `this.scene` is all it needs.
   */
  _environment() {
    const F = 96
    const faces = []
    // CubeTexture order is +X -X +Y -Y +Z -Z. A gate's normal points into the
    // room, so it paints the face its normal points away from.
    const paint = new Map(this.gates.map(({ normal, color }) => {
      const a = AXES.findIndex(k => Math.abs(normal[k]) > 0.5)
      return [2 * a + (normal.getComponent(a) < 0 ? 0 : 1), color === AMBER ? '#ffbe63' : '#4bd6ff']
    }))
    for (let side = 0; side < 6; side++) {
      const [c, ctx] = canvas2d(F)
      ctx.fillStyle = '#080e18'
      ctx.fillRect(0, 0, F, F)

      ctx.strokeStyle = '#17324c'
      ctx.lineWidth = 1
      for (let i = 1; i < 5; i++) {
        const k = (i * F) / 5
        ctx.beginPath()
        ctx.moveTo(k, 0); ctx.lineTo(k, F)
        ctx.moveTo(0, k); ctx.lineTo(F, k)
        ctx.stroke()
      }

      // The neon runs every edge of the cube, so every wall is framed by it.
      ctx.strokeStyle = '#8fecff'
      ctx.lineWidth = 5
      ctx.strokeRect(2.5, 2.5, F - 5, F - 5)

      if (paint.has(side)) {
        ctx.fillStyle = paint.get(side)
        ctx.fillRect(F * 0.28, F * 0.36, F * 0.44, F * 0.28)
      }
      faces.push(c)
    }

    const env = new THREE.CubeTexture(faces)
    env.colorSpace = THREE.SRGBColorSpace
    env.needsUpdate = true
    this.envMap = env
  }

  /**
   * The two things that stop the figure reading as a sticker: a cold lamp
   * parked just past it on the view axis, which separates the suit from the
   * rock behind it, and a soft dark patch under the feet, which is the only
   * contact cue in a scene with no shadow maps.
   *
   * Both have to follow the body, and the render loop is in main.js, which is
   * not ours to edit this pass — hence its own rAF. It does NOT take
   * BR.onFrame: that is the dev hook the harness scripts claim, and stealing
   * it would silently break every measurement script in the repo.
   */
  _bodyRig() {
    const rim = new THREE.PointLight(0x5fd5ff, 32, 13, 2)
    rim.visible = false
    this.scene.add(rim)

    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 20),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        opacity: 0.62,
        alphaMap: contactTexture(),
        transparent: true,
        depthWrite: false,
        fog: false,
        // It lies flat ON a facet, so without this it z-fights the rock.
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    )
    contact.visible = false
    this.scene.add(contact)

    const Z = new THREE.Vector3(0, 0, 1)
    const beyond = new THREE.Vector3()
    const env = this.envMap
    let dressed = false

    const tick = () => {
      requestAnimationFrame(tick)
      const BR = globalThis.BR
      const p = BR && BR.player
      if (!p) return

      // The suit wants the same room reflection the rock has — it is most of
      // what stops the figure reading as a cut-out. It has to be hung on the
      // model's own materials from out here because the .glb is loaded in
      // player.js, and scene.environment would hand it to the walls too.
      if (!dressed && p.model) {
        dressed = true
        p.mesh.traverse(o => {
          const m = o.material
          if (m && m.isMeshStandardMaterial) {
            m.envMap = env
            m.envMapIntensity = 0.9
            m.needsUpdate = true
          }
        })
      }

      beyond.copy(p.pos).sub(BR.camera.position)
      rim.visible = beyond.lengthSq() > 1e-6
      if (rim.visible) {
        beyond.normalize()
        rim.position.copy(p.pos).addScaledVector(beyond, 2.2).addScaledVector(p.normal, 1.3)
      }

      contact.visible = p.grounded
      if (p.grounded) {
        // pos floats playerRadius off the face; drop to the face and lift 4 cm.
        contact.position.copy(p.pos).addScaledVector(p.normal, -(CFG.playerRadius - 0.04))
        contact.quaternion.setFromUnitVectors(Z, p.normal)
      }
    }
    requestAnimationFrame(tick)
  }

  // ---------------------------------------------------------------- the room

  /**
   * A closed room. Two jobs beyond looking good: it gives absolute
   * orientation, which is the thing free rotation otherwise lacks, and it
   * means every jump lands eventually — there is no void left to drift into.
   *
   * Built from `this.cells` (2026-10-23), the same way for every map: the walls,
   * the neon and the gates all come off the boundary of a union of boxes. The
   * cube is one box and still comes out as six walls, twelve bars and the two
   * gates at -Z and +Z, pixel for pixel what the six hard-coded planes were.
   */
  _room() {
    const mat = new THREE.MeshStandardMaterial({
      map: panelTexture(),
      emissiveMap: seamTexture(),
      emissive: new THREE.Color(CYAN),
      emissiveIntensity: 0.7,
      roughness: 0.75,
      metalness: 0.25,
      // No envMap: the walls ARE the light source. Reflecting the room back
      // into them turned the deep navy to flat steel blue, and cost 60 ms.
    })

    // One mesh per flat connected piece of wall, not per box face and not one
    // inverted box, so a wall is a flat surface the crawl probe can handle —
    // the centre-probe fallback only works on convex bodies — and crawling
    // across a wall that is several quads (a junction wall round an arm's
    // mouth) never stops at a quad seam. Not one per PLANE: two arms' side
    // walls share one, and a sweep that skips the wall you are on must still
    // find the other.
    const { walls, outline } = roomBoundary(this.cells)
    const corner = CFG.room === 'corner'
    const H = CFG.roomHalf
    // Five plating panels across a cube wall, as ever. Corner's are measured
    // from the origin, two to an arm's width, so a panel seam runs down the
    // middle of every arm wall and the rims land on seams.
    const panel = corner ? CFG.armHalf : H * 2 / 5
    for (const piece of walls) {
      const wall = new THREE.Mesh(wallGeometry(piece, panel, corner ? 0 : -H), mat)
      wall.userData.convex = false // flat: straight-down probe only
      this.scene.add(wall)
      this.surfaces.push(wall)
    }

    this._neon(outline)
    // Team 0 is cyan, team 1 amber, on opposite walls. A list, so a map that is
    // not a cube can put them anywhere, and teams (spawns near your own gate,
    // via starsNear) read them from here rather than from the room's shape.
    if (corner) {
      // On the end walls of the +X and +Z arms; +Y is open. Sized to the arm.
      const E = CFG.junctionHalf + CFG.armLen - 0.8, A = CFG.armHalf
      this.gates = [
        { pos: new THREE.Vector3(E, 0, 0), normal: new THREE.Vector3(-1, 0, 0), color: CYAN },
        { pos: new THREE.Vector3(0, 0, E), normal: new THREE.Vector3(0, 0, -1), color: AMBER },
      ].map(g => ({ ...g, w: 1.3 * A, h: 0.85 * A }))
    } else {
      this.gates = [-1, 1].map(face => ({
        pos: new THREE.Vector3(0, 0, face * (H - 0.8)),
        normal: new THREE.Vector3(0, 0, -face), // into the room
        color: face < 0 ? CYAN : AMBER,
        w: 58, h: 36,
      }))
    }
    this._gates(this.gates)
  }

  /**
   * Light strips down every edge of the room. Pure glow, unlit. Corner's are
   * half the cube's 1.4 m: in a 28 m tube that read as beams, not edges, and
   * on an arm mouth's rim three quarters of the bar stands out in the open, so
   * a body crawled up to the rim had a slab of glow across the bottom of the
   * view. One size per room, because where a thick seam bar met a thinner
   * rim bar its end stuck out past the rim as a tick.
   */
  _neon(edges) {
    const T = CFG.room === 'corner' ? 0.7 : 1.4
    const mat = new THREE.MeshBasicMaterial({ color: CYAN, fog: false })
    for (const [a, b] of edges) {
      const size = b.clone().sub(a)
      const bar = new THREE.Mesh(new THREE.BoxGeometry(size.x || T, size.y || T, size.z || T), mat)
      bar.position.copy(a).add(b).multiplyScalar(0.5)
      this.scene.add(bar)
    }
  }

  /**
   * The gates, on opposite walls. Not wired to anything yet — they are here
   * because "the enemy's gate is down" is the one orientation cue the book
   * actually gives you, and two unmistakable poles beat a compass.
   */
  _gates(gates) {
    const Z = new THREE.Vector3(0, 0, 1)
    for (const { pos, normal, color, w: W, h: T } of gates) {
      const g = new THREE.Group()
      g.position.copy(pos)
      g.quaternion.setFromUnitVectors(Z, normal)

      g.add(new THREE.Mesh(
        new THREE.PlaneGeometry(W, T),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, fog: false })
      ))

      // Four bars, so it reads as a doorway rather than a poster.
      const bar = new THREE.MeshBasicMaterial({ color, fog: false })
      for (const [w, h, x, y] of [[W, 2.4, 0, T / 2], [W, 2.4, 0, -T / 2],
                                  [2.4, T, W / 2, 0], [2.4, T, -W / 2, 0]]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bar)
        m.position.set(x, y, 0.4)
        g.add(m)
      }

      // A point light casts no shadow, so the cube's 300 m reach lit Corner's
      // other arms through their walls. There it stops at about an arm.
      const lamp = new THREE.PointLight(color, 1400, CFG.room === 'corner' ? CFG.armLen : 300, 2)
      lamp.position.set(0, 0, 30)
      g.add(lamp)

      this.scene.add(g)
    }
  }

  // --------------------------------------------------------------- the rocks

  _stars() {
    const rng = this.rng
    const tex = rockTextures(rng)

    // One material for all 26 rocks. The colour that used to live per-mesh is
    // in the vertex colours now, so they share a single shader program and a
    // single set of texture binds — which on a software renderer is free money.
    const rockMat = new THREE.MeshStandardMaterial({
      map: tex.albedo,
      normalMap: tex.normal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: tex.rough,
      vertexColors: true,
      flatShading: true,  // the big facets ARE the read; keep them hard
      roughness: 1.0,     // multiplies the map, which lands it around 0.6-0.95
      metalness: 0.14,    // just enough for the neon to glance off wet-looking stone
      envMap: this.envMap,
      envMapIntensity: 0.6,
    })

    // Edge lines matter more than they look — in null-g they are most of how
    // you read a surface's angle before you land on it. Dimmer and colder than
    // they were: the vertex colours now brighten the facet rims on their own,
    // and at full white the rocks read as wireframe rather than as stone.
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x8fd2ec, transparent: true, opacity: 0.22, fog: false,
    })

    const placed = []

    // Cubes or rocks, by map (src/maps.js). For a cube `r` is its HALF-SIDE,
    // and two cubes are kept apart by an exact box test rather than their
    // bounding spheres, so they can pack as close as the gap says.
    const cubes = CFG.rockShape === 'cube'
    const overlaps = (p, r, o) => cubes
      ? Math.abs(p.x - o.p.x) < r + o.r + CFG.rockGap &&
        Math.abs(p.y - o.p.y) < r + o.r + CFG.rockGap &&
        Math.abs(p.z - o.p.z) < r + o.r + CFG.rockGap
      : p.distanceTo(o.p) < r + o.r + CFG.rockGap

    const place = (p, r) => {
      placed.push({ p, r })

      const tint = TINTS[(rng() * TINTS.length) | 0]
      const geo = cubes ? cubeGeometry(r, tint, rng) : rockGeometry(r, tint, rng)

      const mesh = new THREE.Mesh(geo, rockMat)
      mesh.position.copy(p)
      // An OUTER bound either way: spawn probes and drone clearance read it.
      mesh.userData.radius = cubes ? r * Math.sqrt(3) : r
      mesh.userData.convex = true

      const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat)
      // Stood off by 0.4% — the edges lie exactly IN the surface, and at a
      // grazing angle the depth test wins and loses along the same line, which
      // is why they used to render as dashes. Six centimetres on a 15 m rock.
      wire.scale.setScalar(1.004)
      mesh.add(wire)

      this.scene.add(mesh)
      this.stars.push(mesh)
      this.surfaces.push(mesh)
    }

    // Big Star (2026-10-23): one big rock dead centre, on the line between the
    // gates, and a few more big ones round it. Placed first, from the same
    // build stream, so the field below packs round them and a (map, seed) pair
    // still names one arena.
    if (CFG.bigCentre > 0) {
      place(new THREE.Vector3(), CFG.bigCentre)
      const n = CFG.bigCountMin + Math.floor(rng() * (CFG.bigCountMax - CFG.bigCountMin + 1))
      for (let made = 0, tries = 0; made < n && tries < n * 60; tries++) {
        const r = CFG.bigMin + rng() * (CFG.bigMax - CFG.bigMin)
        const p = randomInBall(CFG.fieldRadius - r, rng)
        if (placed.some(o => overlaps(p, r, o))) continue
        place(p, r)
        made++
      }
    }

    // Corner deals its stars round the three arms in turn, so each gated arm
    // gets its share and a team spawn always has rock near its gate. Each sits
    // at least 3 m off the arm's walls, room to crawl past it.
    const arms = CFG.room === 'corner' ? this.cells.slice(1) : null
    let field = 0, guard = 0
    while (field < CFG.starCount && guard++ < CFG.starCount * 60) {
      const r = CFG.rockMin + rng() * (CFG.rockMax - CFG.rockMin)
      const p = arms
        ? randomInBox(arms[field % arms.length], r + 3, rng)
        : randomInBall(CFG.fieldRadius, rng)

      // Leave a real gap between stars — the gaps are the game.
      if (placed.some(o => overlaps(p, r, o))) continue
      place(p, r)
      field++
    }
  }

  // ------------------------------------------------------------------ queries

  /** First surface hit along a ray. Returns { object, point, normal } or null. */
  sweep(origin, dir, dist, ignore = null) {
    this.ray.set(origin, dir)
    this.ray.near = 0
    this.ray.far = dist
    for (const h of this.ray.intersectObjects(this.surfaces, false)) {
      if (h.object === ignore) continue
      return { object: h.object, point: h.point.clone(), normal: worldNormal(h) }
    }
    return null
  }

  /**
   * First hit on ONE specific surface. The plain sweep returns whatever is
   * nearest, which near a wall or a close neighbour can be something other
   * than the rock you're gripping — and then the crawl probe wrongly decides
   * you've run out of surface.
   */
  sweepFor(origin, dir, dist, target) {
    this.ray.set(origin, dir)
    this.ray.near = 0
    this.ray.far = dist
    for (const h of this.ray.intersectObjects(this.surfaces, false)) {
      if (h.object === target) {
        return { object: h.object, point: h.point.clone(), normal: worldNormal(h) }
      }
    }
    return null
  }

  /** What the crosshair is pointing at. */
  aim(camera) {
    this.ray.setFromCamera(CENTER, camera)
    this.ray.near = 0
    this.ray.far = 4000
    const h = this.ray.intersectObjects(this.surfaces, false)[0]
    return h ? { object: h.object, point: h.point.clone(), normal: worldNormal(h) } : null
  }

  /**
   * Pull a crawling player back down onto the surface they are gripping.
   *
   * A rock is projected, not probed. Ray-probing is discontinuous across an
   * edge — the ray down the old normal and the fallback aimed at the rock's
   * centre find different faces, metres apart, so a crawl frame moved up to
   * seven times the step it asked for, then ping-ponged back. Closest
   * point on a convex body is continuous in position, and since projection
   * onto a convex set is 1-Lipschitz the resolved move can never be LONGER
   * than the step requested. That bound is the fix.
   *
   * Walls stay on the ray: they are flat, so it cannot miss in the middle, and
   * crawling off the end returns null, which is what stops you there.
   */
  snapToSurface(host, pos, normal) {
    if (host.userData.convex) return projectOnHull(host, pos)

    const LIFT = 2.5
    const origin = pos.clone().addScaledVector(normal, LIFT)
    const h = this.sweepFor(origin, normal.clone().negate(), LIFT * 2.2, host)
    if (!h) return null

    return {
      pos: h.point.clone().addScaledVector(h.normal, CFG.playerRadius),
      normal: h.normal,
    }
  }

  /**
   * The k stars whose centres are nearest `point`, nearest first. Team spawns
   * narrow the spawn pick to the stars round their own gate with this.
   */
  starsNear(point, k = 1) {
    return this.stars
      .map(s => [s.position.distanceToSquared(point), s])
      .sort((a, b) => a[0] - b[0])
      .slice(0, k)
      .map(e => e[1])
  }

  // Containment. The room is any shape of boxes now, so "inside" is asked of
  // the world rather than worked out from roomHalf.

  /** Is p inside the room, with every box shrunk by `margin` (negative grows it)? */
  inside(p, margin = 0) {
    return this.cells.some(c => inBox(c, p, margin))
  }

  /**
   * Bounce: if p has left every box (shrunk by `margin`), put it back into the
   * nearest one and reverse vel on the axes it had to be moved along. For the
   * one-box cube this is exactly the per-axis bounce it replaces.
   */
  keepInside(p, vel, margin = 0) {
    if (this.inside(p, margin)) return
    let best = null, bestD = Infinity
    for (const c of this.cells) {
      _lo.copy(c.min).addScalar(margin)
      _hi.copy(c.max).subScalar(margin)
      _cl.copy(p).clamp(_lo, _hi)
      const d = _cl.distanceToSquared(p)
      if (d < bestD) { bestD = d; best = _bk.copy(_cl) }
    }
    for (const k of AXES) {
      if (best[k] !== p[k]) { p[k] = best[k]; vel[k] *= -1 }
    }
  }

  /**
   * A uniform point inside the room shrunk by `margin`: a box by volume, then
   * a point in it, drawn again if an earlier box holds it too — the boxes
   * overlap, and counting the overlap twice would crowd the junction.
   */
  randomInside(rng, margin = 0) {
    const cells = this.cells
    if (cells.length === 1) return randomInBox(cells[0], margin, rng)
    const vol = b => Math.max(0, b.max.x - b.min.x - 2 * margin) *
                     Math.max(0, b.max.y - b.min.y - 2 * margin) *
                     Math.max(0, b.max.z - b.min.z - 2 * margin)
    const total = cells.reduce((s, b) => s + vol(b), 0)
    for (;;) {
      let pick = rng() * total
      const i = Math.max(0, cells.findIndex(b => (pick -= vol(b)) <= 0))
      const p = randomInBox(cells[i], margin, rng)
      if (!cells.slice(0, i).some(c => inBox(c, p, margin))) return p
    }
  }

  /** Where you come back. Draws on the PLAY stream — see the constructor. */
  randomStar() {
    return this.stars[(this.play() * this.stars.length) | 0]
  }
}

const CENTER = new THREE.Vector2(0, 0)
const _lo = new THREE.Vector3()
const _hi = new THREE.Vector3()
const _cl = new THREE.Vector3()
const _bk = new THREE.Vector3()
const _nm = new THREE.Matrix3()
const _q = new THREE.Vector3()
const _cp = new THREE.Vector3()
const _best = new THREE.Vector3()
const _bestN = new THREE.Vector3()
const _out = new THREE.Vector3()
const _rel = new THREE.Vector3()

/**
 * Seat a body of playerRadius against a convex mesh: nearest point on the
 * hull, then stand off along the direction back to `p`.
 *
 * Over a face that direction IS the face normal, so nothing changes there.
 * Within playerRadius of an edge the nearest feature is the edge itself and
 * the direction swings round it — the body rolls over the corner on an arc
 * instead of snapping between two face planes. Both the point and the
 * direction are continuous in `p`, which a ray probe never was.
 */
function projectOnHull(mesh, p) {
  const q = _q.copy(p).sub(mesh.position) // rotation is baked in, so this is the whole transform
  let bestD = Infinity
  let outermost = -Infinity

  for (const t of hullTris(mesh)) {
    t.closestPointToPoint(q, _cp)
    const d = _cp.distanceToSquared(q)
    if (d < bestD) { bestD = d; _best.copy(_cp) }

    // Furthest-crossed face plane, tracked separately. Behind every one of
    // them at once is the only real meaning of "inside a convex body".
    const s = _rel.copy(q).sub(t.a).dot(t.outward)
    if (s > outermost) { outermost = s; _bestN.copy(t.outward) }
  }

  // Outside, the way back to the body IS the seat normal. Inside — or standing
  // exactly on the hull — there is no direction to measure, so push out along
  // the face it is least behind.
  //
  // Do not take that decision from the nearest triangle's own normal. When the
  // nearest point lies on an edge, both its triangles tie for it, and the one
  // that happens to win can be a face the body is BEHIND — which sent the seat
  // 1.6 m to the wrong side of the rock on the frame the tie flipped.
  _out.copy(q).sub(_best)
  if (outermost <= 0 || _out.lengthSq() < 1e-12) _out.copy(_bestN)
  else _out.normalize()

  return {
    pos: _best.clone().add(mesh.position).addScaledVector(_out, CFG.playerRadius),
    normal: _out.clone(),
  }
}

/**
 * The mesh's triangles in local space, built once and cached on it. Thirty-odd
 * of them at detail 0, so the exhaustive nearest-point search is cheaper than
 * the raycast it replaced.
 */
function hullTris(mesh) {
  if (mesh.userData.tris) return mesh.userData.tris

  const pos = mesh.geometry.getAttribute('position')
  const idx = mesh.geometry.getIndex()
  const count = idx ? idx.count : pos.count
  const tris = []

  for (let i = 0; i < count; i += 3) {
    const t = new THREE.Triangle()
    for (const [k, v] of [[0, 'a'], [1, 'b'], [2, 'c']]) {
      t[v].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k)
    }
    t.outward = t.getNormal(new THREE.Vector3()) // CCW winding, so this points out
    tris.push(t)
  }

  mesh.userData.tris = tris
  return tris
}

/**
 * Rock normals are already world-space — their rotation is baked into the
 * vertices. The walls are rotated meshes, so theirs need the normal matrix.
 */
function worldNormal(hit) {
  const n = hit.face.normal.clone()
  return hit.object.userData.convex
    ? n
    : n.applyMatrix3(_nm.getNormalMatrix(hit.object.matrixWorld)).normalize()
}

function randomInBall(radius, rng) {
  return randomDir(rng, new THREE.Vector3()).multiplyScalar(radius * Math.cbrt(rng()))
}

// ------------------------------------------------------------------ the room

/**
 * The room's free space, as axis-aligned boxes that may overlap.
 *
 *   cube    one box, ±roomHalf
 *   corner  a junction cube, ±junctionHalf, and three square arms of half-width
 *           armHalf running out along +X, +Y and +Z to junctionHalf + armLen.
 *           The arms start at 0, inside the junction, so a point moving from
 *           the junction into an arm is always in some box.
 */
function roomCells() {
  const box = (x0, y0, z0, x1, y1, z1) =>
    new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1))
  if (CFG.room === 'corner') {
    const J = CFG.junctionHalf, A = CFG.armHalf, E = J + CFG.armLen
    return [
      box(-J, -J, -J, J, J, J),
      box(0, -A, -A, E, A, A),   // +X: the cyan gate's
      box(-A, 0, -A, A, E, A),   // +Y: open
      box(-A, -A, 0, A, A, E),   // +Z: the amber gate's
    ]
  }
  const H = CFG.roomHalf
  return [box(-H, -H, -H, H, H, H)]
}

const inBox = (c, p, margin) =>
  p.x >= c.min.x + margin && p.x <= c.max.x - margin &&
  p.y >= c.min.y + margin && p.y <= c.max.y - margin &&
  p.z >= c.min.z + margin && p.z <= c.max.z - margin

/** Uniform in a box shrunk by `margin`. */
function randomInBox(c, margin, rng) {
  // Centre plus (2u - 1) * half: the arithmetic the cube's drones always
  // used, so a one-box room draws the very same points from the same stream.
  const at = k => (c.min[k] + c.max[k]) / 2 + (rng() * 2 - 1) * ((c.max[k] - c.min[k]) / 2 - margin)
  return new THREE.Vector3(at('x'), at('y'), at('z'))
}

const AXES = ['x', 'y', 'z']

/**
 * The boundary of a union of boxes. Every box bound cuts space into a small
 * grid; a grid cell is free if its centre is in any box, and every grid face
 * with free space on exactly one side is wall, facing the free side.
 *
 *   walls    the wall quads by plane and facing, split into connected pieces,
 *            one list per mesh
 *   outline  [a, b] segments along every edge of the walls — rims, seams and
 *            corners — each once, collinear pieces merged
 */
function roomBoundary(cells) {
  const B = AXES.map(k => [...new Set(cells.flatMap(c => [c.min[k], c.max[k]]))].sort((p, q) => p - q))
  const mid = new THREE.Vector3()
  const free = idx => {
    for (let a = 0; a < 3; a++) if (idx[a] < 0 || idx[a] >= B[a].length - 1) return false
    mid.set(...idx.map((i, a) => (B[a][i] + B[a][i + 1]) / 2))
    return cells.some(c => c.containsPoint(mid))
  }

  const planes = new Map()
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3 // e_u x e_v = e_a
    for (let i = 0; i < B[a].length; i++) {
      for (let j = 0; j < B[u].length - 1; j++) {
        for (let k = 0; k < B[v].length - 1; k++) {
          const at = d => { const x = [0, 0, 0]; x[a] = d; x[u] = j; x[v] = k; return x }
          const below = free(at(i - 1)), above = free(at(i))
          if (below === above) continue
          const sign = above ? 1 : -1 // the normal points into the free side
          const corner = (du, dv) => {
            const p = new THREE.Vector3()
            p.setComponent(a, B[a][i])
            p.setComponent(u, B[u][j + du])
            p.setComponent(v, B[v][k + dv])
            return p
          }
          // CCW seen from the free side: the material is FrontSide, and the
          // raycaster culls back faces, so the wrong winding is a wall you fly
          // straight through.
          const q = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
          if (sign < 0) q.reverse()
          const key = `${a} ${B[a][i]} ${sign}`
          if (!planes.has(key)) planes.set(key, { a, sign, quads: new Map() })
          planes.get(key).quads.set(`${j} ${k}`, q)
        }
      }
    }
  }

  // Flood each plane's grid into its connected pieces.
  const walls = []
  for (const { a, sign, quads } of planes.values()) {
    while (quads.size) {
      const wall = { a, sign, quads: [] }, todo = [quads.keys().next().value]
      while (todo.length) {
        const key = todo.pop()
        if (!quads.has(key)) continue
        wall.quads.push(quads.get(key))
        quads.delete(key)
        const [j, k] = key.split(' ').map(Number)
        todo.push(`${j + 1} ${k}`, `${j - 1} ${k}`, `${j} ${k + 1}`, `${j} ${k - 1}`)
      }
      walls.push(wall)
    }
  }

  // An edge is outline if only one quad of its wall has it; an edge two
  // walls share (every seam and rim) is kept once.
  const id = p => `${p.x} ${p.y} ${p.z}`
  const segs = new Map()
  for (const { quads } of walls) {
    const count = new Map()
    for (const q of quads) {
      for (let e = 0; e < 4; e++) {
        const [p, r] = [q[e], q[(e + 1) % 4]].sort((m, n) => id(m) < id(n) ? -1 : 1)
        const key = `${id(p)}|${id(r)}`
        const c = count.get(key)
        count.set(key, c ? [c[0] + 1, p, r] : [1, p, r])
      }
    }
    for (const [key, [n, p, r]] of count) if (n === 1) segs.set(key, [p, r])
  }

  // Merge collinear touching pieces, so a long edge is one bar, not one per
  // grid step.
  const lines = new Map()
  for (const [p, r] of segs.values()) {
    const a = AXES.findIndex(k => p[k] !== r[k])
    const k = AXES[a]
    const key = `${a} ${AXES.filter(o => o !== k).map(o => p[o]).join(' ')}`
    if (!lines.has(key)) lines.set(key, { k, base: p, spans: [] })
    lines.get(key).spans.push([Math.min(p[k], r[k]), Math.max(p[k], r[k])])
  }
  const outline = []
  for (const { k, base, spans } of lines.values()) {
    spans.sort((m, n) => m[0] - n[0])
    let [lo, hi] = spans[0]
    const flush = () => {
      const a = base.clone(), b = base.clone()
      a[k] = lo; b[k] = hi
      outline.push([a, b])
    }
    for (const [s0, s1] of spans.slice(1)) {
      if (s0 <= hi) hi = Math.max(hi, s1)
      else { flush(); [lo, hi] = [s0, s1] }
    }
    flush()
  }

  return { walls, outline }
}

/**
 * One wall's quads as a mesh in world space. UVs are world metres over the
 * panel size, measured from `origin`, so the plating runs on unbroken across
 * quads and a cube wall still starts on a whole panel at its edge.
 */
function wallGeometry({ a, sign, quads }, panel, origin) {
  const u = (a + 1) % 3, v = (a + 2) % 3
  const pos = [], nrm = [], uv = []
  for (const q of quads) {
    for (const i of [0, 1, 3, 1, 2, 3]) {
      const p = q[i]
      pos.push(p.x, p.y, p.z)
      nrm.push(a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0)
      uv.push((p.getComponent(u) - origin) / panel, (p.getComponent(v) - origin) / panel)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geo
}

// --------------------------------------------------------------- rock shapes

/**
 * A rock is the intersection of a dozen random half-spaces. That is convex by
 * construction, which is not cosmetic: `snapToSurface` projects the crawling
 * body onto this hull, and one concave dimple anywhere breaks the seating.
 * A Platonic solid is convex too, but it reads as a die — same facet size all
 * round, same symmetry every rock. Clipped planes give big cleavage faces next
 * to small chipped ones, which is what stone actually looks like.
 *
 * Returned in LOCAL space with no rotation to bake: the clip directions are
 * already random, so there is nothing left to randomise. Scaled at the end so
 * the furthest vertex sits at exactly `r` — spawn probes and the drone
 * clearance test both read `userData.radius` as an outer bound.
 */
function rockGeometry(r, tint, rng) {
  let faces = boxFaces(r * 2.6) // the clip planes all sit inside this, so the
                                // box is scaffolding and leaves no face behind
  const n = 12 + ((rng() * 5) | 0)
  for (let i = 0; i < n; i++) {
    // Jittered Fibonacci sphere: spread enough that the solid stays bounded,
    // uneven enough that the facets come out different sizes.
    const y = 1 - (2 * i + 1) / n
    const rad = Math.sqrt(Math.max(0, 1 - y * y))
    const th = i * 2.399963 + rng() * 0.9
    const dir = new THREE.Vector3(Math.cos(th) * rad, y, Math.sin(th) * rad)
      .add(randomDir(rng, _rd).multiplyScalar(0.22)).normalize()
    faces = clipSolid(faces, dir, r * (0.58 + rng() * 0.40))
  }

  // Normalise the outer extent to exactly r. A cut vertex is the SAME object
  // in both the clipped face and the cap, so this has to scale each one once:
  // scaling per face instead applied k twice to every shared vertex and pulled
  // the solid concave — which silently breaks the crawl, since snapToSurface
  // projects onto this hull and only a convex body projects continuously.
  let far = 0
  for (const poly of faces) for (const v of poly) far = Math.max(far, v.length())
  const k = r / far
  const scaled = new Set()
  for (const poly of faces) {
    for (const v of poly) {
      if (scaled.has(v)) continue
      scaled.add(v)
      v.multiplyScalar(k)
    }
  }

  return polysGeometry(faces, tint, rng)
}

/**
 * A Battle Room star: an axis-aligned cube of half-side `h` (2026-10-08). The
 * book's stars ARE cubes, and they play better than small rocks: a few big flat
 * faces mean fewer surface changes, nothing to snag on, and an aim that is not
 * thrown about by every facet you crawl across. Same stone as the rocks.
 */
function cubeGeometry(h, tint, rng) {
  return polysGeometry(boxFaces(h * 2), tint, rng)
}

/** Faces (CCW-outward polygons) to a textured, tinted, flat-shaded geometry. */
function polysGeometry(faces, tint, rng) {
  const phase = [0, 1, 2, 3].map(() => rng() * 6.283)
  const base = new THREE.Color(tint)
  const pos = [], uv = [], col = []
  const c = new THREE.Color()
  const t = new THREE.Vector3(), b = new THREE.Vector3(), mid = new THREE.Vector3()

  for (const poly of faces) {
    if (poly.length < 3) continue

    mid.set(0, 0, 0)
    for (const v of poly) mid.add(v)
    mid.multiplyScalar(1 / poly.length)

    // Planar UVs in the facet's own frame. The spherical UVs a polyhedron
    // geometry ships with smear the grain to mush across a 15 m face; this
    // keeps texel density constant and hides its seams under the hard edges.
    faceNormal(poly, _fn) // its own temp: basisFor is about to overwrite t
    basisFor(_fn, t, b)
    const uo = rng() * 10, vo = rng() * 10

    const push = (v, shade) => {
      pos.push(v.x, v.y, v.z)
      uv.push(v.dot(t) / UV_METRES + uo, v.dot(b) / UV_METRES + vo)
      c.copy(base).multiplyScalar(shade * (0.58 + 0.54 * blotch(v, phase)))
      col.push(c.r, c.g, c.b)
    }

    // Fanned from the centroid rather than from a corner, so there is a vertex
    // in the MIDDLE of every facet to darken: rims catch light, the flat sits
    // in shade, and a 15 m face stops being one dead grey plane.
    for (let i = 0; i < poly.length; i++) {
      // Keep the spread small. It is interpolated across a triangle fan, so
      // any real contrast draws the fan itself on the facet as a dark star.
      push(mid, 0.91)
      push(poly[i], 1.04)
      push(poly[(i + 1) % poly.length], 1.04)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.computeVertexNormals()
  return geo
}

// One texture tile per this many metres of face. Too small and a rock at 40 m
// turns into grey static — the tile aliases against the pixel grid faster than
// the mip chain can help.
const UV_METRES = 5.4
const _rd = new THREE.Vector3()

/** Smooth blotching, so the tint drifts across a rock instead of being flat. */
function blotch(p, ph) {
  const v = Math.sin(p.x * 0.23 + ph[0]) * 0.45
          + Math.sin(p.y * 0.31 + ph[1]) * 0.35
          + Math.sin(p.z * 0.19 + ph[2]) * 0.40
          + Math.sin((p.x + p.z) * 0.11 + ph[3]) * 0.30
  return 0.5 + v / 3
}

/** Cut a solid (list of CCW-outward polygons) by the half-space n·v <= d. */
function clipSolid(faces, n, d) {
  const EPS = 1e-4
  const out = []
  const ring = [] // everything that ended up ON the cut plane

  for (const poly of faces) {
    const kept = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], z = poly[(i + 1) % poly.length]
      const da = a.dot(n) - d, dz = z.dot(n) - d
      if (da <= EPS) kept.push(a)
      if (Math.abs(da) <= EPS) ring.push(a)
      if ((da > EPS && dz < -EPS) || (da < -EPS && dz > EPS)) {
        const cut = a.clone().lerp(z, da / (da - dz))
        kept.push(cut)
        ring.push(cut)
      }
    }
    if (kept.length >= 3) out.push(kept)
  }

  const cap = orderRing(ring, n)
  if (cap.length >= 3) out.push(cap)
  return out
}

/**
 * The cut points, deduplicated and wound CCW as seen from outside. Sorting by
 * angle about the centroid is only valid because the ring is convex — which it
 * is, being the section of a convex solid.
 */
function orderRing(pts, n) {
  const uniq = []
  for (const p of pts) {
    if (!uniq.some(q => q.distanceToSquared(p) < 1e-6)) uniq.push(p)
  }
  if (uniq.length < 3) return []

  const mid = new THREE.Vector3()
  for (const p of uniq) mid.add(p)
  mid.multiplyScalar(1 / uniq.length)

  const t = new THREE.Vector3(), b = new THREE.Vector3()
  basisFor(n, t, b)
  const rel = new THREE.Vector3()
  return uniq
    .map(p => ({ p, a: Math.atan2(rel.copy(p).sub(mid).dot(b), rel.dot(t)) }))
    .sort((x, y) => x.a - y.a)
    .map(x => x.p)
}

/**
 * A right-handed pair across n, so that t x b === n — which is what makes
 * atan2(.b, .t) wind CCW as seen from OUTSIDE the face, and the cap polygons
 * come out facing the right way.
 */
function basisFor(n, t, b) {
  t.set(0, 0, 1)
  if (Math.abs(n.z) > 0.9) t.set(1, 0, 0)
  t.crossVectors(n, t).normalize()
  b.crossVectors(n, t).normalize()
}

function faceNormal(poly, out) {
  return out.crossVectors(
    _t1.copy(poly[1]).sub(poly[0]),
    _t2.copy(poly[2]).sub(poly[0])
  ).normalize()
}

const _t1 = new THREE.Vector3()
const _t2 = new THREE.Vector3()
const _fn = new THREE.Vector3()

function boxFaces(size) {
  const h = size / 2
  const out = []
  const t = new THREE.Vector3(), b = new THREE.Vector3()
  for (const axis of [0, 1, 2]) {
    for (const s of [1, -1]) {
      const n = new THREE.Vector3()
      n.setComponent(axis, s)
      basisFor(n, t, b)
      const c = n.clone().multiplyScalar(h)
      out.push([
        c.clone().addScaledVector(t, h).addScaledVector(b, -h),
        c.clone().addScaledVector(t, h).addScaledVector(b, h),
        c.clone().addScaledVector(t, -h).addScaledVector(b, h),
        c.clone().addScaledVector(t, -h).addScaledVector(b, -h),
      ])
    }
  }
  return out
}

// ------------------------------------------------------------------ textures

function canvas2d(n) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  return [c, c.getContext('2d')]
}

/** Tiling texture whose repeat is baked into the UVs instead of the sampler. */
function wrapped(canvas) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** Wall plating: dark panels, riveted, with a recessed border. */
function panelTexture() {
  const N = 256
  const [c, ctx] = canvas2d(N)
  ctx.fillStyle = '#0d1420'
  ctx.fillRect(0, 0, N, N)
  ctx.fillStyle = '#131e2e'
  ctx.fillRect(9, 9, N - 18, N - 18)

  ctx.strokeStyle = '#1e2f45'
  ctx.lineWidth = 2
  ctx.strokeRect(30, 30, N - 60, N - 60)

  ctx.fillStyle = '#273954'
  for (const [x, y] of [[18, 18], [N - 18, 18], [18, N - 18], [N - 18, N - 18]]) {
    ctx.beginPath()
    ctx.arc(x, y, 3.5, 0, Math.PI * 2)
    ctx.fill()
  }
  return wrapped(c)
}

/** The glowing part of the plating — only the channel between panels lights. */
function seamTexture() {
  const N = 256
  const [c, ctx] = canvas2d(N)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, N, N)

  // Just the channel between panels. A second inner line turned the walls
  // into graph paper, which fought the rocks for attention.
  ctx.strokeStyle = '#9fc4e0'
  ctx.lineWidth = 5
  ctx.strokeRect(0, 0, N, N)

  return wrapped(c)
}

/**
 * One tileable fBm height field, which everything the rock wears is derived
 * from: the albedo mottling, the normal relief and the roughness. Deriving
 * them from the same field is the point — pits come out dark, rough AND dented
 * together, which is what makes it read as a material rather than three
 * unrelated patterns stacked.
 */
function fbm(N, octaves, rng) {
  const h = new Float32Array(N * N)
  let amp = 1, norm = 0

  for (let o = 0; o < octaves; o++) {
    const L = 4 << o
    if (L > N) break
    const g = new Float32Array(L * L)
    for (let i = 0; i < L * L; i++) g[i] = rng()

    const cell = N / L
    for (let y = 0; y < N; y++) {
      const fy = y / cell
      const y0 = Math.floor(fy) % L, y1 = (y0 + 1) % L
      const ty = ease(fy - Math.floor(fy))
      for (let x = 0; x < N; x++) {
        const fx = x / cell
        const x0 = Math.floor(fx) % L, x1 = (x0 + 1) % L
        const tx = ease(fx - Math.floor(fx))
        const a = g[y0 * L + x0] * (1 - tx) + g[y0 * L + x1] * tx
        const b = g[y1 * L + x0] * (1 - tx) + g[y1 * L + x1] * tx
        h[y * N + x] += amp * (a * (1 - ty) + b * ty)
      }
    }
    norm += amp
    // 0.62, not the usual half: at half the top octaves carry so little
    // amplitude that the Sobel below reads them as flat, and the rock comes
    // out looking like poured concrete.
    amp *= 0.55
  }
  for (let i = 0; i < h.length; i++) h[i] /= norm
  return h
}

const ease = t => t * t * (3 - 2 * t)

function rockTextures(rng) {
  const N = 256
  const h = fbm(N, 6, rng)
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)]

  // --- albedo: mottled stone, with a few bright flecks to catch the eye
  const [ac, actx] = canvas2d(N)
  const img = actx.createImageData(N, N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const v = h[y * N + x]
      let g = 178 + v * 58
      if (rng() < 0.0035) g = 226 + rng() * 29  // mica fleck
      else if (rng() < 0.006) g *= 0.74         // grit
      // Cool, and cooler in the pits: cold rock is the whole reason the orange
      // suit reads at all. Warm grain here turned the field to mud.
      img.data.set([g * 0.93, g * 0.97, g * (1.02 - v * 0.05), 255], (y * N + x) * 4)
    }
  }
  actx.putImageData(img, 0, 0)
  const albedo = wrapped(ac)
  albedo.colorSpace = THREE.SRGBColorSpace

  // --- normal: Sobel on the same field. This is the one that does the work —
  // without it a facet is a single flat lambert wash whatever you paint on it.
  const [nc, nctx] = canvas2d(N)
  const nimg = nctx.createImageData(N, N)
  // Height is normalised 0-1 over the tile, so the slope has to be scaled back
  // up by hand. Undersized here is the classic silent failure: the map applies,
  // the lighting changes by a degree, and you conclude normal maps don't help.
  const S = 8
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * S
      const dy = (at(x, y + 1) - at(x, y - 1)) * S
      const len = Math.hypot(dx, dy, 1)
      nimg.data.set([
        (-dx / len * 0.5 + 0.5) * 255,
        (-dy / len * 0.5 + 0.5) * 255,
        (1 / len * 0.5 + 0.5) * 255, 255,
      ], (y * N + x) * 4)
    }
  }
  nctx.putImageData(nimg, 0, 0)

  // --- roughness lives in the green channel; high ground is polished smoother
  const [rc, rctx] = canvas2d(N)
  const rimg = rctx.createImageData(N, N)
  for (let i = 0; i < N * N; i++) {
    const g = 245 - h[i] * 90
    rimg.data.set([g, g, g, 255], i * 4)
  }
  rctx.putImageData(rimg, 0, 0)

  return { albedo, normal: wrapped(nc), rough: wrapped(rc) }
}

/** The soft dark pool under the feet. Alpha only — the colour is on the material. */
function contactTexture() {
  const N = 64
  const [c, ctx] = canvas2d(N)
  const g = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.20, '#e2e2e2')
  g.addColorStop(0.50, '#6b6b6b')
  g.addColorStop(0.80, '#161616')
  g.addColorStop(1, '#000000')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, N, N)
  return new THREE.CanvasTexture(c)
}
