import * as THREE from 'three'
import { CFG } from './config.js'
import { mulberry32, formatSeed, randomSeed, randomDir } from './rng.js'
import { GFX_HIGH } from './gfx.js'
import { Shade } from './shade.js'
import { Wheel, fieldMaterial, GATE_K } from './station.js'
import { Hall } from './hall.js'
import { Quarry } from './quarry.js'
import { Yard } from './yard.js'
import { Chamber } from './chamber.js'
import { Metro } from './metro.js'
import { Barrel } from './barrel.js'
import { Dock } from './dock.js'
import { dressLow } from './chamber-low.js'
import { dressLow as dressMetro } from './metro-low.js'
import { dressLow as dressBarrel } from './barrel-low.js'
import { dressLow as dressDock } from './dock-low.js'
import { gets } from './core.js'
import { FAN, SOURCES, STRIPS, E as END, falls } from './lamps.js'
import { RIB, RIBS, SUN as MIRROR, W as BORE, through } from './slots.js'
import { BEAMS } from './locks.js'
import { shows, strung } from './bars.js'
import { layout, DIST } from './deep-sky.js'

// Cold rock, so the orange player reads against it. Five is enough variety
// between rocks; the variety WITHIN one comes from the vertex colours below.
const TINTS = [0x74879f, 0x7e8ea2, 0x66788e, 0x8a99ae, 0x6f7f93, 0x87899a]

export const CYAN = 0x2fd8ff
export const AMBER = 0xffa42e

// DEEP's sky (World._space): where the sun is, which the key light comes from
// (main.js applySky), and the planet under the field. Fixed, not seeded: the
// same sky over every seed, so you learn it.
const SUN = new THREE.Vector3(0.4, 0.5, -0.75).normalize()
const PLANET = { dir: new THREE.Vector3(-0.25, -0.92, 0.3).normalize(), dist: 3600, r: 1170 }
// What the low look draws them as: the glows of its sun, [size, colour], and the planet's bands and streaks.
const WARM = { glows: [[1500, 0xffe6c4], [260, 0xffffff]], bands: ['#c9a27a', '#a8774f', '#e0c9a6', '#8c5a3c', '#d6b48c', '#b88a62', '#efdcc0'], streaks: ['255,240,220', '90,50,30'], env: ['#5a2a70', '#9a6e48', '#fff2dc'] }
// On the high look it is nearer the side the nebula is not on (src/deep-sky.js).
const DRESSED_PLANET = new THREE.Vector3(-0.62, -0.76, 0.12).normalize()
// LATTICE's own on the high look. The sun is nearly square to the line between the
// gates, so neither side looks into it and both see lit faces and dark ones, and
// off square to every beam, so that each throws its shadow slantwise over others.
// Both looks have them, in the same places: who is in the sun is the same on both.
const YARD = {
  sun: new THREE.Vector3(0.58, 0.80, -0.16).normalize(),
  planet: new THREE.Vector3(-0.93, -0.34, 0.10).normalize(),
}
const COLD = { glows: [[620, 0x9cc4ff], [230, 0xffffff]], bands: ['#0c1433', '#132a5c', '#241c58', '#143f73', '#154f60', '#3a2f7c', '#5470b4'], streaks: ['150,190,255', '6,8,30'], env: ['#5a2a70', '#24449a', '#e4f1ff'] }
// Two gates in open space, Z either way.
const floating = Z => [-1, 1].map(face => ({
  pos: new THREE.Vector3(0, 0, face * Z), normal: new THREE.Vector3(0, 0, -face),
  color: face < 0 ? CYAN : AMBER, w: 26, h: 17,
}))
// The nebula's middle (src/nebula.js, baked by main.js applySky): off the
// field's side, so both ends see it alike, and the half turn that makes amber's
// half of the field from cyan's leaves it nearly where it is.
const NEBULA = new THREE.Vector3(1, 0.25, 0.15).normalize()
// Half a turn about x, (x, y, z) -> (x, -y, -z): amber's half of DEEP is cyan's turned by it.
const HALF_X = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
// Half a turn about y, the wheel's axis: amber's half of TORUS is cyan's turned by it.
const HALF_Y = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)

export class World {
  /** `staged`: nothing is built yet, and build() is the caller's to run a piece at a time (src/ahead.js). */
  constructor(scene, seed = randomSeed(), staged = false) {
    this.scene = scene
    this.seed = seed >>> 0
    this.seedText = formatSeed(this.seed)

    // Two streams off the one seed, and the split is the whole point.
    //
    //   rng   spent building the room, then thrown away
    //   play  spawn picks — anything that happens while playing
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
    this.cells = []          // the room's free space, a union of boxes; none on DEEP
    this.sky = null          // DEEP: { sun, planet, nebula } directions (World._space)
    this.blocks = []         // every map but BLOCKS: { c, h, q }, the rocks as boxes: middle, half side, how each lies
    this.beams = []          // LATTICE: { c, h }, its girders: middle and half sides. LANE: { c, h, q, lean }, what its stones are, for their shadows
    this.lamps = []          // LATTICE: its neon and its hub, for the shade: tubes (shade.js)
    this.strips = null       // TORUS: its bars, its gates and its bands, for the shade (bars.js)
    this.shade = null        // the same maps': what falls on a body there (shade.js), on either look
    this.open = false        // DEEP: no walls, and past the margin you are lost
    this.backdrop = null     // TORUS: the nebula's direction, seen through the windows
    this.station = null      // on the high look: what is drawn over the walls and the rocks (station.js, hall.js, quarry.js, yard.js, chamber.js, metro.js, barrel.js, dock.js)
    this.carry = null        // CORNER, LANE and AIRLOCK on low: told each frame of the lamp you carry (metro-low.js, barrel-low.js, dock-low.js), which their unlit walls cannot see
    if (staged) return
    for (const _ of this.build());
    this.station?.wear()
  }

  /**
   * The whole build, in order, stopping for breath: a caller with a frame to
   * draw may leave it at any `yield` and come back. Off the seed's own stream,
   * so it comes out the same however it is cut up. CFG must hold this map's
   * numbers whenever it runs (maps.js withMap).
   */
  *build() {
    this.cells = roomCells()
    yield* this._room()
    yield
    this._environment() // after _room: it paints the gates
    yield
    yield* this._stars()
    yield
    this._stones() // off streams of their own, and before the station looks at what is in the way of its light
    yield
    if (this.station?.close) yield* this.station.close()
    yield
    // Raycasts read matrixWorld, and three only fills that in when it renders.
    // Without this the FIRST spawn sweeps rocks that are all still sitting at
    // the origin as far as the raycaster knows, lands 3 m off the real hull,
    // and you float there until the first crawl step re-seats you.
    this.scene.updateMatrixWorld(true)
    this._indexSurfaces()
    if (CFG.chamber) {
      this.shade = this._reactorShade()
      if (!this.station) yield* dressLow(this)
    }
    else if (CFG.metro) {
      this.shade = this._metroShade()
      if (!this.station) yield* dressMetro(this)
    }
    else if (CFG.barrel) {
      this.shade = this._barrelShade()
      if (!this.station) yield* dressBarrel(this)
    }
    else if (CFG.dock) {
      this.shade = this._dockShade()
      if (!this.station) yield* dressDock(this)
    }
    else if (this.strips) this.shade = new Shade({ strips: this.strips, level: shows, blocks: this.blocks, plate: 1, ...GFX_HIGH ? { day: [1.95, 1.95, 1.98], dusk: 1.85, lift: -0.45 } : { day: [1.65, 1.65, 1.69], dusk: 1.1, lift: 0.12 } }) // the dressed plate is far paler than the bare; that much dusk, and lifted as well up close, your own suit would not look hidden
    else if (this.blocks.length) {
      const [{ w, h }] = this.gates
      this.shade = new Shade({ sun: this.sky.sun, blocks: [...this.beams, ...this.blocks], tubes: [...this.lamps, ...this.station?.tubes ?? []], gates: this.gates.map(g => ({ at: g.pos.z, color: new THREE.Color(g.color) })), w, h, lift: this.beams.length ? 0.12 : 0, plate: this.beams.length ? 1 : 0 }) // sunlit plate is paler than DEEP's rock: a dark pilot close by needs more to be seen on it
    }
    // The build is over. Anything reaching for this now would be pulling room
    // numbers during play — the exact desync the split above exists to stop —
    // so let it throw instead of quietly shifting the next arena.
    this.rng = null
  }

  /** BIG STAR's: the light is the core, the first of the blocks, and it gets out by the cracks (core.js). */
  _reactorShade() {
    const [core, ...blocks] = this.blocks, back = core.q.clone().invert(), v = new THREE.Vector3(), [{ w, h }] = this.gates
    const out = (x, y, z) => { v.set(x, y, z).applyQuaternion(back); return gets(v.x, v.y, v.z) }
    return new Shade({ core: { ...core, out }, blocks, gates: this.gates.map(g => ({ at: g.pos.z, color: new THREE.Color(g.color) })), w, h, lift: 0.12, plate: 1, day: [1.04, 0.99, 1.12] })
  }

  /** CORNER's: its lamps, its strips, and what is at the end of each tunnel (lamps.js). */
  _metroShade() {
    const v = ([x, y, z]) => ({ x, y, z }), [{ w, h }] = this.gates, paint = this.gates.map(g => new THREE.Color(g.color))
    return new Shade({
      lights: SOURCES.map(l => ({ c: v(l.c), out: (x, y, z) => falls(l, x, y, z) })), blocks: this.blocks, w, h, lift: 0.12, plate: 1, day: [1.08, 1.16, 1.10],
      tubes: STRIPS.map(t => ({ a: v(t.a), b: v(t.b), n: v(t.n), color: paint[t.line], reach: 7, power: 1 })),
      gates: [...paint.map((color, i) => ({ axis: i ? 2 : 0, at: END, color })), { axis: 1, at: END, color: new THREE.Color(...FAN.color) }],
    })
  }

  /** LANE's: one sun, off a mirror beside the middle of it, by the slots in its wall (slots.js), past all that stands in the bore. */
  _barrelShade() {
    const [x, y, z] = MIRROR.at, [{ w, h }] = this.gates
    return new Shade({ lights: [{ c: { x, y, z }, out: through }], blocks: this.casters(), gates: this.gates.map(g => ({ at: g.pos.z, color: new THREE.Color(g.color) })), w, h, lift: 0.12, plate: 1, day: [1.13, 1.17, 1.15] })
  }
  /** AIRLOCK's: the beams out of the lock's five corridors (locks.js), past the cargo. */
  _dockShade() {
    const [{ w, h }] = this.gates
    return new Shade({ lights: BEAMS, blocks: this.blocks, gates: this.gates.map(g => ({ at: g.pos.z, color: new THREE.Color(g.color) })), w, h, lift: 0.12, plate: 1, day: [1.68, 1.78, 1.50] })
  }
  /** All that throws a shadow on LANE, as boxes: the stones' (addStone), the cubes, and the coils. */
  casters() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), m = BORE - RIB.deep / 2, d = RIB.deep / 2
    return [...this.beams, ...this.blocks, ...RIBS.flatMap(r => [-r, r]).flatMap(z => [-1, 1].flatMap(s => [{ c: V(s * m, 0, z), h: V(d, BORE, RIB.half) }, { c: V(0, s * m, z), h: V(BORE, d, RIB.half) }]))]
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
    if (this.sky) {
      this.envMap = spaceEnv(F, this.sky)
      return
    }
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
  *_room() {
    if (CFG.room === 'deep') return yield* this._space()
    if (CFG.room === 'torus') return yield* this._wheel()
    if (CFG.room === 'lattice') return yield* this._lattice()
    if (CFG.barrel) this._starfield() // through its slots
    const st = this.station = !GFX_HIGH ? null : CFG.hall ? new Hall(this) : CFG.chamber ? new Chamber(this) : CFG.metro ? new Metro(this) : CFG.barrel ? new Barrel(this) : CFG.dock ? new Dock(this) : null
    const mat = st ? st.hidden : roomMaterial()

    // One mesh per flat connected piece of wall, not per box face and not one
    // inverted box: a mesh is what you are standing on (player.host), what a
    // jump's sweep skips and what the HUD calls your own wall. The crawl does
    // not care about meshes at all; it seats on every quad at once
    // (_seatInRoom). Not one per PLANE: two arms' side walls share one, and a
    // sweep that skips the wall you are on must still find the other.
    const { walls, outline } = roomBoundary(this.cells)
    const corner = CFG.room === 'corner', lane = CFG.room === 'lane', airlock = CFG.room === 'airlock'
    const H = CFG.roomHalf
    // Five plating panels across a cube wall, as ever. Corner's are measured
    // from the origin, two to an arm's width, so a panel seam runs down the
    // middle of every arm wall and the rims land on seams. LANE's are five
    // across its width too, from its side walls. AIRLOCK's 84 m bay divides
    // cleanly into six 14 m panels.
    const panel = corner ? CFG.armHalf : lane ? CFG.laneHalfW * 2 / 5 : airlock ? CFG.airHalfW * 2 / 6 : H * 2 / 5
    // Every quad, with the mesh it belongs to, is what a crawl is seated on:
    // the walls are one surface to crawl over, not one per mesh (_seatInRoom).
    this.roomQuads = []
    for (const piece of walls) {
      const wall = new THREE.Mesh(wallGeometry(piece, panel, corner ? 0 : lane ? -CFG.laneHalfW : airlock ? -CFG.airHalfW : -H), mat)
      wall.userData.convex = false // seated by _seatInRoom, never projectOnHull
      this.scene.add(wall)
      this.surfaces.push(wall)
      const n = new THREE.Vector3().setComponent(piece.a, piece.sign)
      for (const q of piece.quads) {
        const lo = q.reduce((m, v) => m.min(v), q[0].clone())
        const hi = q.reduce((m, v) => m.max(v), q[0].clone())
        this.roomQuads.push({ lo, hi, n, wall })
      }
    }

    if (st) yield* st.build(outline)
    else if (CFG.chamber) for (const e of [-1, 1]) this._bars(outline.filter(([a, b]) => a.z === b.z && a.z * e > 0), 0.4, e < 0 ? CYAN : AMBER) // round each gate's wall, in its colour
    else if (!CFG.metro && !CFG.barrel && !CFG.dock) this._neon(outline)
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
      // LANE's end walls are 60 m, and a keep's two back stones stand 12 m
      // either side of the gate: a smaller gate, between them.
      const E = lane ? CFG.laneHalfL : airlock ? CFG.airBayL + CFG.airBulk : H
      this.gates = [-1, 1].map(face => ({
        pos: new THREE.Vector3(0, 0, face * (E - 0.8)),
        normal: new THREE.Vector3(0, 0, -face), // into the room
        color: face < 0 ? CYAN : AMBER,
        w: lane ? 18 : airlock ? 36 : 58, h: lane ? 12 : airlock ? 24 : 36,
      }))
    }
    if (st) yield* st.gates(this.gates)
    else this._gates(this.gates)
  }

  /**
   * Light strips down every edge of the room. Pure glow, unlit. Corner's are
   * half the cube's 1.4 m: in a 28 m tube that read as beams, not edges, and
   * on an arm mouth's rim three quarters of the bar stands out in the open, so
   * a body crawled up to the rim had a slab of glow across the bottom of the
   * view. One size per room, because where a thick seam bar met a thinner
   * rim bar its end stuck out past the rim as a tick.
   */
  _neon(edges, color = CYAN, boost = 1) {
    if (!edges.length) return
    const T = CFG.room === 'corner' ? 0.7 : CFG.room === 'airlock' ? 0.9 : 1.4
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mat = neonMaterial(color, boost)
    const mesh = new THREE.InstancedMesh(geo, mat, edges.length)
    const pos = new THREE.Vector3(), scl = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4()
    for (let i = 0; i < edges.length; i++) {
      const [a, b] = edges[i]
      pos.copy(a).add(b).multiplyScalar(0.5)
      scl.set(Math.abs(b.x - a.x) || T, Math.abs(b.y - a.y) || T, Math.abs(b.z - a.z) || T)
      m.compose(pos, q, scl)
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.frustumCulled = false
    mesh.userData.neon = true
    this.scene.add(mesh)
  }

  /**
   * The gates, on opposite walls. Not wired to anything yet — they are here
   * because in a room with no down, two unmistakable poles beat a compass.
   */
  _gates(gates) {
    const Z = new THREE.Vector3(0, 0, 1)
    for (const { pos, normal, color, w: W, h: T } of gates) {
      const g = new THREE.Group()
      g.position.copy(pos)
      g.quaternion.setFromUnitVectors(Z, normal)

      // LANE's and AIRLOCK's bars are thinner and further in, where the dressed gate's light is.
      const B = CFG.barrel ? 1.04 : CFG.dock ? 1.6 : 2.4, [X, Y] = CFG.barrel ? [W / 2 - 1.1, T / 2 - 1.1] : CFG.dock ? [W / 2 - 1.7, T / 2 - 1.7] : [W / 2, T / 2]
      // The dressed one's pane, its rim at the bars' inner edge (AIRLOCK's runs on under them), in units of the gate's k metres.
      const k = GATE_K[CFG.room], [x, y] = CFG.dock ? [X, Y] : [X - B / 2, Y - B / 2]
      g.add(new THREE.Mesh(new THREE.PlaneGeometry(2 * x, 2 * y), fieldMaterial(color, 2 * x / k, 2 * y / k, { through: CFG.room === 'deep' || CFG.room === 'lattice' })))

      // Four bars, so it reads as a doorway rather than a poster. The two along it
      // have the corners, and the others stop at them.
      const bar = neonMaterial(color)
      for (const [w, h, x, y] of [[2 * X + B, B, 0, Y], [2 * X + B, B, 0, -Y],
                                  [B, 2 * Y - B, X, 0], [B, 2 * Y - B, -X, 0]]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bar)
        m.position.set(x, y, 0.4)
        g.add(m)
      }

      // A point light casts no shadow, so the cube's 300 m reach lit Corner's
      // other arms through their walls. There it stops at about an arm.
      // LATTICE's amber is held down, as it is dressed: spread over blue plate it is brown.
      const lamp = new THREE.PointLight(color, CFG.room === 'lattice' && color === AMBER ? 400 : 1400, CFG.room === 'corner' ? CFG.armLen : CFG.room === 'torus' ? 90 : CFG.room === 'airlock' ? 160 : 300, 2)
      lamp.position.set(0, 0, CFG.room === 'lattice' ? 12 : 30) // LATTICE's girders end 30 m out: there it was a second sun on them
      g.add(lamp)

      this.scene.add(g)
    }
  }

  /**
   * DEEP (2026-11-24): no room at all. No walls and no neon, so nothing to
   * crawl but the rocks and nothing to drift into. The gates hang in space a
   * little past each home rock, facing up the field: two poles in a sky with
   * no other landmark. The sky is real geometry, unfogged and inside the
   * camera's 5 km far plane: stars, the sun the key light comes from, and a
   * banded planet under the field, lit by that sun.
   */
  *_space() {
    this.roomQuads = []
    this.open = true
    const Z = CFG.deepField[2] + 14
    if (!GFX_HIGH) return this._spaceSky(Z)
    this.gates = floating(Z)
    this.sky = { sun: SUN.clone(), planet: DRESSED_PLANET.clone(), nebula: NEBULA.clone() }
    this.station = new Quarry(this, this.sky)
    yield* this.station.gates(this.gates)
  }

  /**
   * LATTICE (2026-12-05): an open-space 3x3x3 orbital girder skeleton over
   * DEEP's planet and nebula. Built with roomBoundary(solids, true) so every
   * beam edge and 3-way girder junction feeds directly into _seatInRoom for
   * seamless spider-crawling across the entire structure.
   *
   * Spatial orientation landmarks:
   *  - One neon band round the middle of each girder span (not every edge
   *    outlined: that was too much light): cyan on the -Z half, ice-white on
   *    the z = 0 equator, amber on the +Z half.
   *  - Center hub landmark at (0,0,0): a glowing octahedral containment cage
   *    clasped to the 6 central girder arms at ±13 m, readable from anywhere.
   *
   * On the high look all of it is drawn by src/yard.js.
   */
  *_lattice() {
    const S = CFG.latStep, B = CFG.latBeam, E = S + B
    const box = (x0, y0, z0, x1, y1, z1) =>
      new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1))
    const coords = [-S, 0, S]
    const solids = []
    for (const a of coords) for (const b of coords) {
      solids.push(box(-E, a - B, b - B, E, a + B, b + B))
      solids.push(box(a - B, -E, b - B, a + B, E, b + B))
      solids.push(box(a - B, b - B, -E, a + B, b + B, E))
    }
    this.solids = solids
    this.beams = solids.map(b => ({ c: b.getCenter(new THREE.Vector3()), h: b.getSize(new THREE.Vector3()).multiplyScalar(0.5) }))
    const st = GFX_HIGH ? new Yard(this, { sun: YARD.sun.clone(), planet: YARD.planet.clone(), nebula: NEBULA.clone() }) : null
    // Neutral slate-blue plating seams so amber-side girders don't fight cyan seams, and faint: the
    // dressed girders have none. The plate is as pale as theirs is, or a pilot shows better on low.
    const mat = st ? st.hidden : roomMaterial(0x6f96c4, 0.22)
    if (!st) mat.color.setRGB(8.2, 7.4, 6.2)
    const { walls } = roomBoundary(solids, true)
    this.roomQuads = []
    for (const piece of walls) {
      const wall = new THREE.Mesh(wallGeometry(piece, B * 2, -E), mat)
      wall.userData.convex = false // seated continuously by _seatInRoom
      this.scene.add(wall)
      this.surfaces.push(wall)
      const n = new THREE.Vector3().setComponent(piece.a, piece.sign)
      for (const q of piece.quads) {
        const lo = q.reduce((m, v) => m.min(v), q[0].clone())
        const hi = q.reduce((m, v) => m.max(v), q[0].clone())
        this.roomQuads.push({ lo, hi, n, wall })
      }
    }

    // A band round the middle of each of the 54 spans between junctions,
    // coloured by which side of the z = 0 equator it sits on.
    const zone = { cyan: [], white: [], amber: [] }
    const put = (axis, c) => zone[c.z < -B ? 'cyan' : c.z > B ? 'amber' : 'white'].push([axis, c])
    for (const a of coords) for (const b of coords) for (const m of [-S / 2, S / 2]) {
      put(0, new THREE.Vector3(m, a, b))
      put(1, new THREE.Vector3(a, m, b))
      put(2, new THREE.Vector3(a, b, m))
    }
    this.open = true
    this._latticeLamps([[zone.cyan, CYAN], [zone.white, 0xe8f6ff], [zone.amber, AMBER]], B)
    if (st) {
      this.gates = floating(CFG.latGateZ)
      this.sky = { sun: st.sky.sun, planet: st.sky.planet, nebula: st.nebula }
      this.station = st
      yield* st.gates(this.gates)
      return
    }
    this._bands(zone.cyan, B, CYAN)
    this._bands(zone.white, B, 0xe8f6ff, 0.85) // under the bloom threshold, like the rest
    this._bands(zone.amber, B, AMBER)
    this._latticeHub(B)
    this._spaceSky(CFG.latGateZ, YARD, COLD)
  }

  /** What the bands and the hub put on a body near them, on either look: they are in the same places on both. */
  _latticeLamps(bands, B) {
    const axis = k => new THREE.Vector3().setComponent(k, 1), up = B + 0.3
    for (const [spans, hex] of bands) for (const [run, c] of spans) for (const k of [0, 1, 2]) if (k !== run) for (const s of [-1, 1]) {
      const n = axis(k).multiplyScalar(s), u = axis(3 - run - k), at = c.clone().addScaledVector(n, up)
      this.lamps.push({ a: at.clone().addScaledVector(u, -2.3), b: at.addScaledVector(u, 2.3), n, color: new THREE.Color(hex) })
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const n = new THREE.Vector3(x, y, z).normalize(), a = n.clone().multiplyScalar(5 * Math.sqrt(3))
      this.lamps.push({ a, b: a.clone().addScaledVector(n, 0.1), n, color: new THREE.Color(0xeef6ff), reach: 24, power: 7 })
    }
  }

  /**
   * LATTICE's girder bands: a flat neon strip W wide wrapped round a square
   * beam of half-width B at each [axis, centre], 3 cm proud of the plating so
   * it never z-fights and a body crawls straight over it.
   */
  _bands(spans, B, color, boost) {
    if (!spans.length) return
    const W = 0.8, lift = 0.03
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), neonMaterial(color, boost), spans.length * 4)
    const x = new THREE.Vector3(), y = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3(), m = new THREE.Matrix4()
    let i = 0
    for (const [axis, c] of spans) {
      for (const k of [0, 1, 2]) if (k !== axis) for (const sign of [-1, 1]) {
        n.set(0, 0, 0).setComponent(k, sign)
        x.set(0, 0, 0).setComponent(axis, 1)
        y.crossVectors(n, x) // x × y = n, so the plane faces out
        m.makeBasis(x.multiplyScalar(W), y.multiplyScalar(2 * B), n)
        m.setPosition(p.copy(c).addScaledVector(n, B + lift))
        mesh.setMatrixAt(i++, m)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.frustumCulled = false
    mesh.userData.neon = true
    this.scene.add(mesh)
  }

  /**
   * Center hub beacon at (0, 0, 0) on LATTICE: 6 square collars clasping the
   * central girder arms at ±R linked by 12 diagonal octahedral diamond struts.
   * Purely visual (not in surfaces/roomQuads) with > 3 m crawl clearance.
   */
  _latticeHub(B) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z)
    const R = 13, C = B + 0.25
    const edges = []
    // 12 octahedral diamond edges connecting (±R,0,0), (0,±R,0), (0,0,±R)
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      edges.push([V(sx * R, 0, 0), V(0, sy * R, 0)])
      edges.push([V(sx * R, 0, 0), V(0, 0, sy * R)])
      edges.push([V(0, sx * R, 0), V(0, 0, sy * R)])
    }
    // 6 glowing collars anchoring the diamond vertices onto the 3 central beams
    const ring = (mk) => {
      const p = [mk(-C, -C), mk(C, -C), mk(C, C), mk(-C, C)]
      for (let i = 0; i < 4; i++) edges.push([p[i], p[(i + 1) % 4]])
    }
    for (const s of [-1, 1]) {
      ring((u, v) => V(s * R, u, v))
      ring((u, v) => V(u, s * R, v))
      ring((u, v) => V(u, v, s * R))
    }
    this._bars(edges, 0.55, 0xe4f1ff, 0.85)
    this.scene.add(new THREE.PointLight(0xeef6ff, 315, 95, 2))
  }

  /** Open-space sky, sun, banded planet and floating gates (DEEP & LATTICE). */
  _spaceSky(Z, at = { sun: SUN, planet: PLANET.dir }, look = WARM) {
    this.gates = floating(Z)
    this._gates(this.gates)
    this.sky = { sun: at.sun.clone(), planet: at.planet.clone(), nebula: NEBULA.clone(), cold: look === COLD }
    // The sky's own stream, so drawing it never moves a rock.
    const rng = this._starfield()

    const glow = glowTexture()
    for (const [size, color] of look.glows) {
      const sun = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      }))
      sun.position.copy(at.sun).multiplyScalar(4300)
      sun.scale.setScalar(size)
      this.scene.add(sun)
    }

    const planet = new THREE.Mesh(new THREE.SphereGeometry(PLANET.r, 96, 48),
      new THREE.MeshLambertMaterial({ map: planetTexture(rng, look), fog: false }))
    planet.position.copy(at.planet).multiplyScalar(PLANET.dist)
    planet.rotation.set(Math.PI / 2 - 0.3, 0, 0.35) // its bands across the view, not a pole at the field
    this.scene.add(planet)
    if (look === COLD) { planet.material.color.setScalar(0.31); this._rings(planet) }
  }

  /** The dressed planet's place, size and rings, without its picture: LATTICE's on the low look. */
  _rings(planet) {
    const { axis } = layout(this.sky.planet, this.sky.sun), r = PLANET.dist / DIST
    planet.scale.setScalar(r / PLANET.r)
    planet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis)
    const geo = new THREE.RingGeometry(1.26 * r, 1.92 * r, 96, 11), at = geo.attributes.position, col = [], c = new THREE.Color()
    const pale = [0, 0.10, 0.22, 0.16, 0.75, 0.9, 0.7, 0.85, 0.06, 0.5, 0.42, 0] // out from the planet
    for (let i = 0; i < at.count; i++) { c.set(0x343f78).multiplyScalar(pale[Math.round((Math.hypot(at.getX(i), at.getY(i)) / r - 1.26) / 0.66 * 11)]); col.push(c.r, c.g, c.b) }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    const rings = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    rings.position.copy(planet.position)
    rings.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis)
    this.scene.add(rings)
  }

  /**
   * Stars on a far sphere, unfogged, off the sky's own stream (returned, so
   * DEEP draws its planet off the same one): DEEP's sky, and what TORUS's
   * windows look out on.
   */
  _starfield() {
    const rng = mulberry32(0x5eed5)
    const pos = [], col = []
    for (let i = 0; i < 4000; i++) {
      const z = 2 * rng() - 1, a = 2 * Math.PI * rng(), q = Math.sqrt(1 - z * z), R = 4400
      pos.push(R * q * Math.cos(a), R * z, R * q * Math.sin(a))
      const b = 0.3 + 0.7 * rng() ** 3, warm = rng()
      col.push(b * (0.85 + 0.15 * warm), b * 0.92, b * (1 - 0.15 * warm))
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    const pr = Math.min(globalThis.devicePixelRatio || 1, 2)
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6 * pr, sizeAttenuation: false, vertexColors: true, fog: false })))
    return rng
  }

  /**
   * TORUS (2026-11-24, from tools/torus-sketch.html): the inside of a wheel.
   * A ring of square tube round the y axis, built of wheelPanels flat panels
   * round, so every wall is a plane and every join a crease of 360/N degrees:
   * the tread (the outer wall, which curves up ahead of you) meets the next
   * panel in a shallow seam, the hub side (the inner wall) in a shallow rim,
   * and the crawl takes both the way it takes any seam or rim (_seatInRoom,
   * over polygon quads, nearestOn). The side walls are flat rings with a
   * window band round the middle onto the stars, and DEEP's nebula behind
   * them (main.js applySky, this.backdrop). Two spokes run along x and z and
   * cross at the middle, each one inner panel wide, so a spoke's mouth is
   * square to the panel it is cut from.
   *
   * One mesh per connected flat piece, as in the boxed rooms: a jump's sweep
   * skips only the piece you stand on, so the next panel round is still
   * somewhere to go.
   */
  *_wheel() {
    const N = CFG.wheelPanels, Rc = CFG.wheelRadius, W = CFG.wheelWidth, Y = CFG.wheelHeight / 2
    const Ri = Rc - W / 2, Ro = Rc + W / 2, half = Math.PI / N
    const ci = Ri * Math.tan(half), co = Ro * Math.tan(half)   // half an inner, an outer panel
    const S = CFG.wheelSpokeH / 2                               // half a spoke's height
    const V = (x, y, z) => new THREE.Vector3(x, y, z)
    const st = this.station = GFX_HIGH ? new Wheel(this, { N, Rc, Ri, Ro, W, Y, S, ci, co, half, gate: CFG.wheelGate }) : null
    const mat = st ? st.hidden : roomMaterial()
    const glass = st ? st.hidden : new THREE.MeshBasicMaterial({ color: 0x8fd2ec, transparent: true, opacity: 0.06, depthWrite: false })
    this.roomQuads = []
    const wall = (polys, n, uvOf, m = mat) => {
      const mesh = new THREE.Mesh(polyGeometry(polys, n, uvOf), m)
      mesh.userData.convex = false // seated by _seatInRoom, never projectOnHull
      this.scene.add(mesh)
      this.surfaces.push(mesh)
      for (const pts of polys) this.roomQuads.push(polyQuad(pts, n, mesh))
    }
    const edges = []
    const spoked = th => Math.abs(Math.sin(2 * th)) < 1e-6 // panels square to x or z: a spoke's mouth

    for (let k = 0; k < N; k++) {
      const th = (2 * Math.PI * k) / N
      const r = V(Math.cos(th), 0, Math.sin(th)), t = V(-Math.sin(th), 0, Math.cos(th))
      const P = (R, u, y) => r.clone().multiplyScalar(R).addScaledVector(t, u).setY(y)
      // The tread, facing in: one panel a tile.
      wall([[P(Ro, -co, -Y), P(Ro, co, -Y), P(Ro, co, Y), P(Ro, -co, Y)]], r.clone().negate(),
        p => [(p.dot(t) + co) / (2 * co), (p.y + Y) / (2 * Y)])
      // The hub side, facing out, a spoke's mouth cut from it where one goes through.
      const hub = p => [(p.dot(t) + ci) / (2 * ci), (p.y + Y) / (2 * Y)]
      if (spoked(th) && S > 0) {
        wall([[P(Ri, -ci, S), P(Ri, ci, S), P(Ri, ci, Y), P(Ri, -ci, Y)],
              [P(Ri, -ci, -Y), P(Ri, ci, -Y), P(Ri, ci, -S), P(Ri, -ci, -S)]], r.clone(), hub)
        edges.push([P(Ri, -ci, S), P(Ri, ci, S)], [P(Ri, -ci, -S), P(Ri, ci, -S)])
      } else {
        wall([[P(Ri, -ci, -Y), P(Ri, ci, -Y), P(Ri, ci, Y), P(Ri, -ci, Y)]], r.clone(), hub)
      }
      // The four long corners of the tube, lit.
      for (const y of [-Y, Y]) edges.push([P(Ro, -co, y), P(Ro, co, y)], [P(Ri, -ci, y), P(Ri, ci, y)])
    }

    // The side walls: flat rings, each a band of solid, a band of window, a
    // band of solid, one tile a panel across.
    for (const sy of [-1, 1]) {
      const n = V(0, -sy, 0)
      for (const [f0, f1, m] of [[0, 0.4, mat], [0.4, 0.6, glass], [0.6, 1, mat]]) {
        const polys = []
        for (let k = 0; k < N; k++) {
          const th = (2 * Math.PI * k) / N
          const ray = (a, f) => V(Math.cos(a), 0, Math.sin(a)).multiplyScalar((Ri + f * W) / Math.cos(half)).setY(sy * Y)
          polys.push([ray(th - half, f0), ray(th + half, f0), ray(th + half, f1), ray(th - half, f1)])
        }
        // Corners name the tile: 0 and 3 on the panel's leading ray, 1 and 2
        // its trailing one, f0 the inner edge of the band and f1 the outer.
        // (Worked out from the point, a corner on the ray between two panels
        // could land in either, and the tile collapsed onto its glowing seam.)
        wall(polys, n, (p, j) => [j === 1 || j === 2 ? 1 : 0, j < 2 ? f0 : f1], m)
      }
    }

    // The spokes: along x and z through the middle, crossing in a junction no
    // bigger than themselves. Ceiling and floor are one flat cross each; each
    // arm's two side walls are pieces of their own.
    if (S > 0) {
      const tile = 14
      for (const sy of [-1, 1]) {
        const y = sy * S
        wall([[V(-Ri, y, -ci), V(Ri, y, -ci), V(Ri, y, ci), V(-Ri, y, ci)],
              [V(-ci, y, ci), V(ci, y, ci), V(ci, y, Ri), V(-ci, y, Ri)],
              [V(-ci, y, -Ri), V(ci, y, -Ri), V(ci, y, -ci), V(-ci, y, -ci)]], V(0, -sy, 0), p => [p.x / tile, p.z / tile])
      }
      for (const a of [1, -1]) for (const sz of [-1, 1]) {
        // The x arm's side wall at z = sz * ci, out along a * x; the z arm's at x = sz * ci.
        const x0 = a * ci, x1 = a * Ri, z = sz * ci
        wall([[V(x0, -S, z), V(x1, -S, z), V(x1, S, z), V(x0, S, z)]], V(0, 0, -sz), p => [p.x / tile, p.y / tile])
        wall([[V(z, -S, x0), V(z, -S, x1), V(z, S, x1), V(z, S, x0)]], V(-sz, 0, 0), p => [p.z / tile, p.y / tile])
        for (const y of [-S, S]) edges.push([V(x0, y, z), V(x1, y, z)], [V(z, y, x0), V(z, y, x1)])
        edges.push([V(x1, -S, z), V(x1, S, z)], [V(z, -S, x1), V(z, S, x1)]) // a mouth's sides
        edges.push([V(x0, -S, z), V(x0, S, z)])                              // the junction's corners
      }
    }
    if (st) yield* st.build(edges)
    else {
      this._bars(edges, 0.7)
      this._axisMarks(Ri, Ro, Y, W, co)
    }

    const gate = th => V(Math.cos(th), 0, Math.sin(th))
    this.gates = [CFG.wheelGate, CFG.wheelGate + Math.PI].map((th, i) => ({
      pos: gate(th).multiplyScalar(Ro - 0.8), normal: gate(th).negate(),
      color: i ? AMBER : CYAN, w: 0.55 * W, h: 0.5 * CFG.wheelHeight,
    }))
    if (st) yield* st.gates(this.gates)
    else this._gates(this.gates)
    this.strips = strung({ Ri, Ro, W, Y }, edges, this.gates.map(({ normal, color, w, h }) => ({ normal, color: new THREE.Color(color), w, h })))
    this._starfield()
    this.backdrop = NEBULA.clone()
  }

  /**
   * Where the spokes' axes meet the tread (Charles, 2026-11-24: "some visual
   * indicator of the axes on the outer wall so you can more easily see where
   * they are when flying around the ring"). A band of light 3 m wide right
   * across the tread opposite each spoke's mouth, and on up both side walls
   * to the windows, in the colour of the gate whose half of the ring it is
   * in: each gate has a spoke 45 deg either side of it. Unlit and unfogged,
   * like the gates, so they read from across the ring. Not walls: nothing
   * lands on them, they lie a few centimetres off the plating.
   */
  _axisMarks(Ri, Ro, Y, W, co) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), w = 1.5, lift = 0.04
    const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
    for (let k = 0; k < 4; k++) {
      const th = (k * Math.PI) / 2
      const r = V(Math.cos(th), 0, Math.sin(th)), t = V(-Math.sin(th), 0, Math.cos(th))
      const P = (R, u, y) => r.clone().multiplyScalar(R).addScaledVector(t, u).setY(y)
      const color = off(th, CFG.wheelGate) < Math.PI / 2 ? CYAN : AMBER
      const mat = neonMaterial(color)
      const flat = () => [0, 0]
      const tread = new THREE.Mesh(polyGeometry([[P(Ro - lift, -w, -Y), P(Ro - lift, w, -Y), P(Ro - lift, w, Y), P(Ro - lift, -w, Y)]], r.clone().negate(), flat), mat)
      this.scene.add(tread)
      for (const sy of [-1, 1]) {
        const y = sy * (Y - lift)
        this.scene.add(new THREE.Mesh(polyGeometry([[P(Ri + 0.6 * W, -w, y), P(Ro, -w, y), P(Ro, w, y), P(Ri + 0.6 * W, w, y)]], V(0, -sy, 0), flat), mat))
      }
    }
  }

  /** Light strips along any edges, square ones T thick: TORUS's slanting ones too. */
  _bars(edges, T, color = CYAN, boost = 1) {
    if (!edges.length) return
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mat = neonMaterial(color, boost)
    const mesh = new THREE.InstancedMesh(geo, mat, edges.length)
    const Z = new THREE.Vector3(0, 0, 1), d = new THREE.Vector3(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4()
    for (let i = 0; i < edges.length; i++) {
      const [a, b] = edges[i]
      d.copy(b).sub(a)
      const L = d.length()
      pos.copy(a).add(b).multiplyScalar(0.5)
      if (L > 1e-6) q.setFromUnitVectors(Z, d.divideScalar(L)); else q.identity()
      scl.set(T, T, L + T)
      m.compose(pos, q, scl)
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.frustumCulled = false
    mesh.userData.neon = true
    this.scene.add(mesh)
    return mesh
  }


  // --------------------------------------------------------------- the stars

  *_stars() {
    const rng = this.rng
    const tex = yield* rockTextures(rng)
    yield

    // One material for every star. The colour that used to live per-mesh is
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
    if (this.sky?.cold) { rockMat.color.setRGB(0.32, 0.46, 0.80); rockMat.emissive.set(0x0b1530) } // LATTICE's are as dark and as blue as the dressed ones

    // Edge lines matter more than they look — in null-g they are most of how
    // you read a surface's angle before you land on it. Dimmer and colder than
    // they were: the vertex colours now brighten the facet rims on their own,
    // and at full white the rocks read as wireframe rather than as stone.
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x8fd2ec, transparent: true, opacity: 0.22, fog: false,
    })
    if (CFG.chamber || CFG.metro || CFG.barrel || CFG.dock) { edgeMat.color.set(0x86a6c0); edgeMat.opacity = 0.14 }
    this._rockMat = rockMat // the sniper stones (_stones) are the same stone
    this._edgeMat = edgeMat

    const placed = []

    // Every star is a cube of half-side `r` (src/maps.js). Lined up with the
    // walls (Blocks), two are kept apart by an exact box test, so they pack as
    // close as the gap says. Turned at random (every other map), by bounding
    // spheres of r * sqrt 3, which a corner can reach: loose, but it is how the
    // rocks were placed, and maps.js sizes the cubes so the spheres are the
    // rocks' own. An oriented-box test would pack them tighter than the rocks
    // ever were and close up the crawl gaps.
    const tilt = CFG.rockTilt
    const reach = r => tilt ? r * Math.sqrt(3) : r
    const overlaps = (p, r, o) => tilt
      ? p.distanceTo(o.p) < reach(r) + reach(o.r) + CFG.rockGap
      : Math.abs(p.x - o.p.x) < r + o.r + CFG.rockGap &&
        Math.abs(p.y - o.p.y) < r + o.r + CFG.rockGap &&
        Math.abs(p.z - o.p.z) < r + o.r + CFG.rockGap

    // The tint, then the turn, off the stream unless given (DEEP's pairs give
    // both, so a rock and its twin match). The turn is drawn only when tilted,
    // so Blocks takes the very same numbers off the stream as before and every
    // Blocks seed is still the room it was.
    const place = (p, r, tint = TINTS[(rng() * TINTS.length) | 0], turn = tilt ? randomTurn(rng, new THREE.Quaternion()) : null) => {
      placed.push({ p, r })
      const geo = cubeGeometry(r, turn, tint, rng)

      const mesh = new THREE.Mesh(geo, this.station?.hidden ?? rockMat)
      mesh.position.copy(p)
      // An OUTER bound: spawn probes read it.
      mesh.userData.radius = r * Math.sqrt(3)
      mesh.userData.convex = true

      if (this.station) this.station.stone(mesh, r, turn, tint) // before the next line: a block's number is how many came before it
      else {
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat)
        // Stood off by 0.4% — the edges lie exactly IN the surface, and at a
        // grazing angle the depth test wins and loses along the same line, which
        // is why they used to render as dashes. Six centimetres on a 15 m rock.
        wire.scale.setScalar(1.004)
        mesh.add(wire)
      }

      if (CFG.room === 'deep' || CFG.room === 'lattice' || CFG.room === 'torus' || CFG.chamber || CFG.metro || CFG.barrel || CFG.dock) this.blocks.push({ c: mesh.position, h: r, q: turn?.clone() ?? new THREE.Quaternion() })

      this.scene.add(mesh)
      this.stars.push(mesh)
      this.surfaces.push(mesh)
    }

    // TORUS (2026-11-24): cubes down the tube, about one every 30 m of its
    // middle, off-centre across it and clear of its walls however turned, and
    // never right in front of a spoke's mouth. Dealt in cyan's half of the
    // ring (half a turn of it, centred on cyan's gate), each with its twin
    // turned half a turn about the axis into amber's.
    if (CFG.room === 'torus') {
      const Rc = CFG.wheelRadius, W = CFG.wheelWidth, Y = CFG.wheelHeight / 2
      const twin = p => new THREE.Vector3(-p.x, p.y, -p.z)
      const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
      const n = Math.round(CFG.starCount / 2), step = Math.PI / n
      for (let i = 0, guard = 0; i < n && guard < n * 80; guard++) {
        const th = CFG.wheelGate - Math.PI / 2 + step * (i + 0.5) + (rng() - 0.5) * 0.6 * step
        const r = CFG.rockMin + (CFG.rockMax - CFG.rockMin) * rng()
        const m = reach(r) + 3
        const a = (rng() * 2 - 1) * Math.max(0, W / 2 - m), b = (rng() * 2 - 1) * Math.max(0, Y - m)
        if ([0, 1, 2, 3].some(k => off(th, (k * Math.PI) / 2) < 0.1)) continue
        const p = new THREE.Vector3(Math.cos(th) * (Rc + a), b, Math.sin(th) * (Rc + a)), q = twin(p)
        if (placed.some(o => overlaps(p, r, o) || overlaps(q, r, o))) continue
        const tint = TINTS[(rng() * TINTS.length) | 0], turn = randomTurn(rng, new THREE.Quaternion())
        place(p, r, tint, turn)
        place(q, r, tint, HALF_Y.clone().multiply(turn))
        yield
        i++
      }
      return
    }

    // DEEP (2026-11-24), from tools/deep-sketch.html: a home rock before each
    // gate, then the field, uniform in the cyan half of the egg and kept more
    // often near its middle, so the fringe is thin and that is where a miss
    // goes into the dark. Every rock is placed with its twin, turned half a
    // turn about x into amber's half, so neither side is dealt the worse one.
    if (CFG.room === 'deep') {
      const [ax, ay, az] = CFG.deepField
      const twin = p => new THREE.Vector3(p.x, -p.y, -p.z)
      const pair = (p, r) => {
        const tint = TINTS[(rng() * TINTS.length) | 0], turn = randomTurn(rng, new THREE.Quaternion())
        place(p, r, tint, turn)
        place(twin(p), r, tint, HALF_X.clone().multiply(turn))
      }
      pair(new THREE.Vector3(0, 0, -(az - 1.6 * CFG.deepHome)), CFG.deepHome)
      const want = Math.round(CFG.starCount / 2)
      for (let made = 0, guard = 0; made < want && guard < want * 400; guard++) {
        const u = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, -rng())
        if (u.lengthSq() > 1 || rng() > 1 - 0.6 * u.lengthSq()) continue
        const r = CFG.rockMin + (CFG.rockMax - CFG.rockMin) * rng() ** 1.6
        const p = new THREE.Vector3(u.x * ax, u.y * ay, u.z * az), q = twin(p)
        if (p.distanceTo(q) < 2 * reach(r) + CFG.rockGap) continue
        if (placed.some(o => overlaps(p, r, o) || overlaps(q, r, o))) continue
        pair(p, r)
        yield
        made++
      }
      return
    }

    // LATTICE (2026-12-05): a home anchor cube before each floating gate plus
    // 8 tilted cubes suspended dead center in the 8 cubic bays of the 3x3x3
    // girder frame, mirrored (x, -y, -z) for exact symmetry.
    if (CFG.room === 'lattice') {
      const S = CFG.latStep, B = CFG.latBeam, E = S + B, h = S / 2
      const twin = p => new THREE.Vector3(p.x, -p.y, -p.z)
      const pair = (p, r, tilt = false) => {
        const tint = TINTS[(rng() * TINTS.length) | 0]
        const turn = tilt ? randomTurn(rng, new THREE.Quaternion()) : null
        place(p, r, tint, turn)
        place(twin(p), r, tint, turn ? HALF_X.clone().multiply(turn) : null)
      }
      pair(new THREE.Vector3(0, 0, -(E + 16.5)), 6, false)
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        pair(new THREE.Vector3(sx * h, sy * h, -h), 4.5, true)
      }
      return
    }

    // AIRLOCK (2026-12-04): one aligned guard cube in front of each gate
    // (stops spawn snipes straight through the center bore), plus mirrored
    // pairs of aligned cubes in the two bays, kept clear of the bulkhead's
    // five airlock mouths.
    if (CFG.room === 'airlock') {
      const W = CFG.airHalfW, L = CFG.airBayL + CFG.airBulk, B = CFG.airBulk
      const twin = p => new THREE.Vector3(p.x, -p.y, -p.z)
      const pair = (p, r) => {
        const tint = TINTS[(rng() * TINTS.length) | 0]
        place(p, r, tint)
        place(twin(p), r, tint)
      }
      pair(new THREE.Vector3(0, 0, -(L - 22)), 5.5)
      const want = Math.round(CFG.starCount / 2)
      for (let made = 0, guard = 0; made < want && guard < want * 200; guard++) {
        const r = CFG.rockMin + (CFG.rockMax - CFG.rockMin) * rng()
        const x = (rng() * 2 - 1) * (W - r - 4)
        const y = (rng() * 2 - 1) * (W - r - 4)
        const z = -(B + r + 8 + rng() * (L - B - 2 * r - 15))
        const p = new THREE.Vector3(x, y, z)
        if (placed.some(o => overlaps(p, r, o))) continue
        pair(p, r)
        yield
        made++
      }
      return
    }

    // Big Star (2026-10-23): one big star dead centre, on the line between the
    // gates, and a few more big ones round it. Placed first, from the same
    // build stream, so the field below packs round them and a (map, seed) pair
    // still names one arena.
    if (CFG.bigCentre > 0) {
      place(new THREE.Vector3(), CFG.bigCentre)
      const n = CFG.bigCountMin + Math.floor(rng() * (CFG.bigCountMax - CFG.bigCountMin + 1))
      for (let made = 0, tries = 0; made < n && tries < n * 60; tries++) {
        const r = CFG.bigMin + rng() * (CFG.bigMax - CFG.bigMin)
        const p = randomInBall(CFG.fieldRadius - reach(r), rng)
        if (placed.some(o => overlaps(p, r, o))) continue
        place(p, r)
        yield
        made++
      }
    }

    // Corner deals its stars round the three arms in turn, so each gated arm
    // gets its share and a team spawn always has a star near its gate. Each
    // sits at least 3 m off the arm's walls however it is turned (a corner
    // reaches r * sqrt 3, and the arms are only 28 m across): room to crawl
    // past it, and nothing pokes through a wall.
    // Hand-placed cubes (LANE's stepping stones), lined up with the walls.
    for (const [x, y, z, h] of CFG.cubes ?? []) place(new THREE.Vector3(x, y, z), h)

    const arms = CFG.room === 'corner' ? this.cells.slice(1) : null
    let field = 0, guard = 0
    while (field < CFG.starCount && guard++ < CFG.starCount * 60) {
      const r = CFG.rockMin + rng() * (CFG.rockMax - CFG.rockMin)
      const p = arms
        ? randomInBox(arms[field % arms.length], reach(r) + 3, rng)
        : randomInBall(CFG.fieldRadius, rng)

      // Leave a real gap between stars — the gaps are the game.
      if (placed.some(o => overlaps(p, r, o))) continue
      place(p, r)
      yield
      field++
    }
  }

  // ----------------------------------------------------------- sniper stones

  /**
   * Hand-placed sniper stones (2026-11-22, the LANE map): CFG.stones, or the
   * dev one with ?stone. Each draws its look off its own stream, not the
   * build's, so adding one never moves a field star.
   */
  _stones() {
    this.stones = []
    const specs = CFG.stones?.length ? CFG.stones : devStones()
    specs.forEach((spec, i) => this.addStone(spec, mulberry32((this.seed ^ (0x51ed + i * 7919)) >>> 0)))
    if (!CFG.stones?.length && this.stones.length) {
      // The dev stone goes into whatever map is up: clear the field stars
      // round it, and put you on it (main.js startStar, match.spawnStar).
      this.devStone = this.stones[0]
      const keep = this.devStone.userData.radius + 6
      for (const s of [...this.stars]) {
        if (s === this.devStone || s.position.distanceTo(this.devStone.position) > keep + s.userData.radius) continue
        this.scene.remove(s)
        this.stars.splice(this.stars.indexOf(s), 1)
        this.surfaces.splice(this.surfaces.indexOf(s), 1)
      }
    }
  }

  /**
   * One sniper stone. A convex slab you crawl like any star, whose floor
   * tilts up toward a wall along its front edge: walk forward and your eye
   * comes up to the wall's gaps, a ramp without a ramp. The wall is five
   * boxes, solid to rounds, sight, the camera and the crawl, and never landed
   * on (Player._attach hands a wall hit to its stone). The slab runs past the
   * wall at both ends: those are the wings, bare floor to launch from.
   *
   * The spec is in the stone's own frame — n out of the floor, f toward
   * whoever it faces, u = n x f along the wall — with `at` the middle of the
   * floor's back edge:
   *   { at, n, f, wallW, wing, d, t, rise, gap, pier, two }
   * gap is each gap's width and pier the merlon between them.
   * `two` (the centre nest) puts a second floor on the slab's far face, its
   * wall toward -f, back to back with the first.
   */
  addStone(spec, rng) {
    const { wallW = 10, wing = 2.5, d = 12, t = 4, rise = 2, gap = CRENEL, pier = 1.6, two = false } = spec
    const at = new THREE.Vector3(...spec.at)
    const n = new THREE.Vector3(...spec.n).normalize()
    const f = new THREE.Vector3(...spec.f).projectOnPlane(n).normalize()
    const u = new THREE.Vector3().crossVectors(n, f)
    const W = wallW + 2 * wing
    const P = (uu, nn, ff) => at.clone().addScaledVector(u, uu).addScaledVector(n, nn).addScaledVector(f, ff)

    // The slab: its cross-section across f and n, pushed out along u.
    const prof = two
      ? [[-d / 2, -t - rise], [d / 2, -t], [d / 2, rise], [-d / 2, 0]]
      : [[-d / 2, -t], [d / 2, -t], [d / 2, rise], [-d / 2, 0]]
    const ends = [-W / 2, W / 2].map(uu => prof.map(([ff, nn]) => P(uu, nn, ff)))
    const polys = [ends[0], ends[1]]
    for (let i = 0; i < prof.length; i++) {
      const j = (i + 1) % prof.length
      polys.push([ends[0][i], ends[0][j], ends[1][j], ends[1][i]])
    }
    const slab = this._solid(polys, STONE_TINT, rng)
    slab.userData.convex = true
    slab.userData.walls = []
    slab.userData.spawns = []
    this.scene.add(slab)
    this.stars.push(slab)
    this.surfaces.push(slab)
    this.stones.push(slab)

    // The floor's tilt, and where on it a body pressed to the wall stands.
    const alpha = Math.atan2(rise, d)
    const R = CFG.playerRadius, clear = CFG.stoneEyeClear
    const floors = [{ frame: [u, n, f], off: 0, at }], built = [] // what stands on each: for how it is drawn, and its shadow
    // The same stone as boxes: one that leans as its floor does, and under it what is square. They run into each other, and into the wall.
    const turned = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), half = (x, y, z) => new THREE.Vector3(x, y, z)
    if (CFG.barrel) {
      const q = turned(u, n, f), T = two ? t + rise : t
      this.beams.push({ c: P(0, (rise - T) / 2, 0), h: half(W / 2, T / 2, d / 2), q, lean: rise / d })
      if (!two) this.beams.push({ c: P(0, -t / 2, 0), h: half(W / 2, t / 2, d / 2), q })
    }
    if (two) {
      // The far floor, seen from its own side: turned 180 deg about u, where
      // it is the near floor shifted t along the turned n.
      floors.push({ frame: [u, n.clone().negate(), f.clone().negate()], off: t, at })
    }
    for (const { frame: [fu, fn, ff], off } of floors) {
      const Q = (uu, nn, f2) => at.clone().addScaledVector(fu, uu).addScaledVector(fn, nn).addScaledVector(ff, f2)
      const hw = off + rise * (d - WALL_T) / d        // the floor at the wall's back face
      const fc = d / 2 - WALL_T - CFG.wallBody          // a pressed body's centre
      const fp = fc + R * Math.sin(alpha)               // ...and the floor under it
      const eye = off + rise * (fp + d / 2) / d + R * Math.cos(alpha) + CFG.adsEye
      const sill = eye - clear
      const top = sill + MERLON_OVER
      const end = (wallW - 2 * gap - pier) / 2
      const spans = [[-wallW / 2, -wallW / 2 + end, top], [-wallW / 2 + end, -wallW / 2 + end + gap, sill],
        [-pier / 2, pier / 2, top], [wallW / 2 - end - gap, wallW / 2 - end, sill], [wallW / 2 - end, wallW / 2, top]]
      // The floor under the wall, across its thickness: the pieces' bottoms
      // follow it, so they sit on the tilt with no crack and nothing sunk.
      const floorAt = f2 => off + rise * (f2 + d / 2) / d
      built.push({ frame: [fu, fn, ff], off, spans, sill, top })
      if (CFG.barrel) for (const [a, b, h] of [[-wallW / 2, wallW / 2, sill], ...spans.filter(x => x[2] === top)]) this.beams.push({ c: Q((a + b) / 2, (hw - 0.6 + h) / 2, d / 2 - WALL_T / 2), h: half((b - a) / 2, (h - hw + 0.6) / 2, WALL_T / 2), q: turned(fu, fn, ff) })
      for (const [a, b, h] of spans) {
        const lo = [a, hw - 0.6, d / 2 - WALL_T], hi = [b, h, d / 2]
        const wall = this._solid(boxPolys(Q, lo, hi, floorAt), WALL_TINT, rng)
        wall.userData.convex = true // baked, so worldNormal reads it as is; never a host
        wall.userData.stone = slab
        wall.userData.box = {
          c: Q((a + b) / 2, (lo[1] + h) / 2, d / 2 - WALL_T / 2),
          ax: [fu.clone(), fn.clone(), ff.clone()],
          h: new THREE.Vector3((b - a) / 2, (h - lo[1]) / 2, WALL_T / 2),
        }
        this.scene.add(wall)
        this.surfaces.push(wall)
        slab.userData.walls.push(wall)
      }
      // Spawn points: the back half of the floor, across its width.
      const up = fn.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(ff, -Math.sin(alpha))
      for (const uu of [-W / 4, 0, W / 4]) for (const f2 of [-d / 2 + 2, -d / 6]) {
        slab.userData.spawns.push({ point: Q(uu, off + rise * (f2 + d / 2) / d, f2), normal: up.clone(), face: ff.clone() })
      }
      slab.userData.sill = sill // over the back edge of the floor, for the checks
    }
    slab.userData.frame = { u, n, f, at, d, t, W, wallW, wing, rise, two, wallT: WALL_T, floors: built }
    return slab
  }

  /**
   * A convex solid from CCW-outward polygons in world space, built the way
   * the stars are: rotation baked into the vertices, the mesh's position its
   * centroid (projectOnHull and worldNormal read it that way), edges drawn.
   */
  _solid(polys, tint, rng) {
    const c = new THREE.Vector3(), all = polys.flat()
    for (const v of all) c.add(v)
    c.divideScalar(all.length)
    // Wind every face outward, whatever order it was listed in.
    const faces = polys.map(poly => {
      const local = poly.map(v => v.clone().sub(c))
      const mid = local.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(local.length)
      return faceNormal(local, _fn).dot(mid) < 0 ? local.reverse() : local
    })
    const geo = polysGeometry(faces, tint, rng)
    const mesh = new THREE.Mesh(geo, CFG.barrel && this.station ? this.station.hidden : this._rockMat)
    mesh.position.copy(c)
    mesh.userData.radius = Math.max(...all.map(v => v.distanceTo(c)))
    if (CFG.barrel && this.station) return mesh // drawn by it
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), this._edgeMat)
    wire.scale.setScalar(1.004)
    mesh.add(wire)
    return mesh
  }

  /**
   * Keep a seated body out of its stone's walls: push `s.pos` out of any wall
   * piece it is within CFG.wallBody of, and re-seat it on the stone. False if
   * it cannot be got clear — it is inside a piece, or still touching after a
   * few rounds — and the caller keeps the body where it was.
   */
  clearWalls(host, s) {
    const walls = host.userData.walls
    if (!walls?.length) return true
    const R = CFG.wallBody
    for (let round = 0; round < 3; round++) {
      let moved = false
      for (const w of walls) {
        const k = obbPush(w.userData.box, s.pos, R)
        if (k < 0) return false
        if (k > 0) moved = true
      }
      if (!moved) return true
      projectOnHull(host, s.pos, s)
    }
    return walls.every(w => obbPush(w.userData.box, _probe.copy(s.pos), R - 0.02) === 0)
  }

  // ------------------------------------------------------------------ queries

  /** Precompute world-space bounding spheres for fast raycast broadphase. */
  _indexSurfaces() {
    const box = new THREE.Box3()
    for (const s of this.surfaces) {
      if (s.userData.bSphere) continue
      const bs = new THREE.Sphere()
      box.setFromObject(s).getBoundingSphere(bs)
      bs.radius += 0.05 // epsilon margin
      s.userData.bSphere = bs
    }
  }

  /** First surface hit along a ray. Returns { object, point, normal } or null. */
  sweep(origin, dir, dist, ignore = null) {
    if (dist <= 0) return null
    const ray = this.ray
    ray.set(origin, dir)
    ray.near = 0
    ray.far = dist
    let best = null
    let bestDist = dist
    const hits = this._sweepHits ?? (this._sweepHits = [])
    for (let i = 0, n = this.surfaces.length; i < n; i++) {
      const s = this.surfaces[i]
      if (s === ignore) continue
      let bs = s.userData.bSphere
      if (!bs) {
        bs = new THREE.Sphere()
        new THREE.Box3().setFromObject(s).getBoundingSphere(bs)
        bs.radius += 0.05
        s.userData.bSphere = bs
      }
      // Fast sphere broadphase + distance rejection before triangle intersection
      const ocX = bs.center.x - origin.x, ocY = bs.center.y - origin.y, ocZ = bs.center.z - origin.z
      const tca = ocX * dir.x + ocY * dir.y + ocZ * dir.z
      if (tca + bs.radius < 0 || tca - bs.radius > bestDist) continue
      const d2 = ocX * ocX + ocY * ocY + ocZ * ocZ - tca * tca
      if (d2 > bs.radius * bs.radius) continue
      hits.length = 0
      ray.far = bestDist
      ray.intersectObject(s, false, hits)
      for (let j = 0; j < hits.length; j++) {
        if (hits[j].distance < bestDist) {
          best = hits[j]
          bestDist = best.distance
        }
      }
    }
    return best ? { object: best.object, point: best.point.clone(), normal: worldNormal(best) } : null
  }

  /**
   * sweep against one object alone: where a ray meets `obj`, whatever else is
   * in the way. A spawn probe asks this — the body is put ON that rock, and a
   * neighbour between the probe and it (about one spawn in 300) used to send
   * the spawn to its fallback, hanging in the air off a corner.
   */
  sweepOn(obj, origin, dir, dist) {
    const ray = this.ray
    ray.set(origin, dir)
    ray.near = 0
    ray.far = dist
    const h = ray.intersectObject(obj, false)[0]
    return h ? { object: h.object, point: h.point.clone(), normal: worldNormal(h) } : null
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
   * Returns { pos, normal, object }: `object` is what you are now on, which on
   * the walls is not always the host you came in with.
   *
   * A star is projected, not probed. Ray-probing is discontinuous across an
   * edge — the ray down the old normal and the fallback aimed at the rock's
   * centre find different faces, metres apart, so a crawl frame moved up to
   * seven times the step it asked for, then ping-ponged back. Closest
   * point on a convex body is continuous in position, and since projection
   * onto a convex set is 1-Lipschitz the resolved move can never be LONGER
   * than the step requested. That bound is the fix.
   *
   * The walls are seated as ONE surface, the inside of the room: see
   * _seatInRoom. They used to stay on a straight-down ray against the host
   * mesh alone, which missed past the mesh's edge, so every seam and rim
   * stopped a crawl dead (2026-10-23: 432 of Corner's 480 axis crawls stopped
   * at a concave seam half inside the next wall, the other 48 at an arm's rim).
   */
  /*
   * Returns one shared object, overwritten by the next call: this runs every
   * crawl frame for every crawling body, and both callers (player.js) copy out
   * of it on the spot. Hold on to it and it changes under you.
   */
  snapToSurface(host, pos, normal) {
    if (host.userData.convex) {
      projectOnHull(host, pos, _snap)
      _snap.object = host
      return _snap
    }
    return this._seatInRoom(pos, _snap)
  }

  /**
   * Seat a body against the room's walls, from the inside, continuously round
   * every edge (2026-10-23). The same idea as projectOnHull — nearest point,
   * stand off along the way back — with a rolling ball for the concave half:
   *
   *   E    the free space shrunk by R = playerRadius + seamFillet: every point
   *        at least R from any wall (_nearestClear finds its nearest point)
   *   seat the point (R - playerRadius) back from E toward p, normal along it.
   *
   * On a flat wall that is the old seat exactly. Round a CONVEX rim (an arm's
   * mouth, which juts into the room) E's edge is an arc about the rim, so the
   * body rolls over it on a playerRadius arc, which is how projectOnHull rolls
   * it over a cube star's edge. In a CONCAVE seam E has a sharp corner, so the
   * body swings round it on a seamFillet arc instead of stepping the normal
   * through 90 deg at once. That step, through surfaceSmooth, was the ~225
   * deg/s of camera that kept seams out of Corner (BACKLOG, Done). Both arcs
   * turn the normal over about 1.4 m of crawl, and the edge lerp and the
   * carried camera take it from there exactly as they do on a star. Measured
   * crawling every edge of Corner at 1/60: 85 deg/s peak camera in a seam, 62
   * over a rim, against 75-90 over a star's edge; no step longer than asked.
   */
  // `out` is written and returned when given (snapToSurface's shared one);
  // without it, a fresh object, which is what tools/maps-check.mjs keeps two
  // of at a time.
  _seatInRoom(p, out = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), object: null }) {
    const r = CFG.playerRadius, R = r + Math.max(0.01, CFG.seamFillet)
    const e = this._nearestClear(p, R)
    const g = _seatG.copy(e).sub(p)
    const L = g.length()
    const pos = out.pos, nrm = out.normal
    if (L > 1e-6) {
      nrm.copy(g.divideScalar(L))
      pos.copy(e).addScaledVector(nrm, -(R - r))
    } else {
      // Already R clear of everything: a step that lifted off a flat wall. Back
      // down onto the nearest one, which is where E's offset surface is there.
      this._wallDist(p, _seatC, _seatD)
      nrm.copy(_seatD)
      pos.copy(_seatC).addScaledVector(nrm, r)
    }
    out.object = this._nearestQuad(_seatQ.copy(pos).addScaledVector(nrm, -r)).wall
    return out
  }

  /**
   * The nearest point to p that is at least R from every wall (E above).
   * E is everything outside the union of the quads each grown by R, so its
   * nearest point lies on one grown quad (a push straight off it), on the
   * crease where two meet, or on a corner where three do. Every one of those
   * is a candidate; the nearest that is clear of all the others wins.
   *
   * Exact, which is the point. Pushing p off one wall after another lands in
   * E too, but on whichever point the ORDER of the pushes picks, and two
   * orders were tried and dropped (2026-10-23). Nearest wall first: down the
   * centre line of an arm's seam, where it runs out at the mouth, two rims tie
   * for nearest and the order flipped frame to frame, a 0.2 m hop either side
   * of the line, so a crawl down the seam into the junction jittered on it.
   * One fixed order: continuous, but a quad pushes off its own edge even where
   * that edge is only the join to the next quad of the same flat wall, which
   * put a 0.4 m bump in a plain wall at every join.
   */
  _nearestClear(p, R) {
    const near = _near
    near.length = 0
    for (const q of this.roomQuads) {
      if (quadDist(q, p, _seatC, _seatD) < 2 * R) near.push(q)
    }
    // The search's state lives in module scratch (_nc) and its two callbacks
    // are module functions, not closures made per call: this is every crawl
    // frame of every body on a wall. Nothing in here re-enters it.
    const e = _seatE.copy(p)
    _nc.world = this; _nc.p = p; _nc.R = R; _nc.best = Infinity; _nc.e = e
    if (ncClear(p)) return e
    const n = near.length
    for (let i = 0; i < n; i++) {
      const D = quadDist(near[i], p, _seatC, _seatD)
      if (D < R) ncTake(_cand.copy(p).addScaledVector(_seatD, R - D))
      _pair[0] = _trio[0] = near[i]
      for (let j = i + 1; j < n; j++) {
        _pair[1] = _trio[1] = near[j]
        solveOn(_pair, p, R, ncTake, ncClear)
        for (let k = j + 1; k < n; k++) { _trio[2] = near[k]; solveOn(_trio, p, R, ncTake, ncClear) }
      }
    }
    return e
  }

  /** Is x at least R (less a hair) from every wall? */
  _clear(x, R) {
    for (const q of this.roomQuads) if (quadDist(q, x, _seatC, _seatD) < R - 1e-5) return false
    return true
  }

  /** Distance from p to the nearest wall; see quadDist for c and dir. */
  _wallDist(p, c, dir) { return quadDist(this._nearestQuad(p), p, c, dir) }

  _nearestQuad(p) {
    let best = Infinity, bq = null
    for (const q of this.roomQuads) {
      const d = nearestOn(q, p, _seatK).distanceToSquared(p)
      if (d < best) { best = d; bq = q }
    }
    return bq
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

  /**
   * Is p inside the room, with every box shrunk by `margin` (negative grows
   * it)? On DEEP, inside the field's egg grown by deepMargin: past that you
   * are lost.
   */
  inside(p, margin = 0) {
    if (CFG.room === 'torus') return inWheel(p, margin)
    if (CFG.room === 'deep') {
      const [ax, ay, az] = CFG.deepField, M = CFG.deepMargin - margin
      return (p.x / (ax + M)) ** 2 + (p.y / (ay + M)) ** 2 + (p.z / (az + M)) ** 2 <= 1
    }
    if (CFG.room === 'lattice') {
      const [ax, ay, az] = CFG.latField
      if (Math.abs(p.x) > ax - margin || Math.abs(p.y) > ay - margin || Math.abs(p.z) > az - margin) return false
      return !(this.solids?.some(b => inBox(b, p, -margin)))
    }
    return this.cells.some(c => inBox(c, p, margin))
  }

  /** Where you come back. Draws on the PLAY stream — see the constructor. */
  randomStar() {
    return this.stars[(this.play() * this.stars.length) | 0]
  }

  /**
   * The middle of the face of rock `mesh` that `point` lies on, facing
   * `normal`, in world space. Every face is fanned from its own centroid
   * (polysGeometry), so it is the first corner of each of the face's
   * triangles. Null if no triangle faces that way.
   */
  faceCentre(mesh, point, normal) {
    const q = _q.copy(point).sub(mesh.position)
    let best = null, bestD = Infinity
    for (const t of hullTris(mesh)) {
      if (t.outward.dot(normal) < 0.999) continue
      const d = t.closestPointToPoint(q, _cp).distanceToSquared(q)
      if (d < bestD) { bestD = d; best = t }
    }
    return best ? best.a.clone().add(mesh.position) : null
  }
}

const CENTER = new THREE.Vector2(0, 0)

/**
 * Distance from p to one wall quad, signed: negative straight behind it, which
 * a seated body never is. Writes the nearest point to `c` and the unit
 * direction off the quad toward p to `dir`. Behind means the nearest point is
 * the foot of the perpendicular, not just a negative dot: p in the junction
 * beside a rim is behind the arm wall's plane, off its end, and the way out
 * from there is round the rim (and on a rim's own edge a rounding error,
 * 2e-15 m behind, threw the seat 1.9 m across the mouth).
 *
 * And only SHALLOWLY behind (2026-11-22): deeper than the seat's own reach
 * plus a metre, p is past a thin solid, not in it. LANE's ribs are 2 m thick,
 * and the open lane beyond one is straight behind its far face; counted as
 * inside the rock, every seat in a corner down that side found nowhere clear
 * and fell flat onto the nearest wall. Any point really inside a thin solid
 * is within half its thickness of the face it is nearer, which still says so.
 */
function quadDist(q, p, c, dir) {
  nearestOn(q, p, c)
  dir.copy(p).sub(c)
  const d = dir.length()
  if (d < 1e-9) { dir.copy(q.n); return 0 }
  const s = dir.dot(q.n)
  if (s < 0 && d * d - s * s < 1e-12 && d < CFG.playerRadius + CFG.seamFillet + 1) { dir.copy(q.n); return -d }
  dir.divideScalar(d)
  return d
}

/**
 * Points near p on which every quad in `qs` (two or three) is exactly R
 * away, a crease or a corner of E, each handed to `take`. None where the
 * constraints are the same one twice (two quads sharing a rim, or coplanar),
 * or never meet.
 *
 * A crease is searched, not just slid down to. Where an arm's seam runs out
 * at its mouth the crease bends round over the rims, and the point where p is
 * square to it right at the mouth plane is the FARTHEST point of that bend,
 * not the nearest: a slide that stopped there put a 0.4 m hop in the seat
 * either side of it. So walk it 2R each way and slide in from the nearest
 * sample that is `clear` of every other wall, as well as from where it
 * started. Clear matters: walked past the end of a quad, a crease follows
 * its edge, and that edge can be the mere join to the next quad of the same
 * wall, where the crease is not in E at all.
 */
const _gn = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const _gg = [0, 0, 0]
const _tan = new THREE.Vector3()
const _cc = new THREE.Vector3()
const _walk = new THREE.Vector3()
const _bestW = new THREE.Vector3()
const _from = new THREE.Vector3()
function solveOn(qs, p, R, take, clear) {
  const out = _from.copy(p)
  if (!settleOn(qs, R, out)) return
  if (qs.length === 3) return take(out)
  const h = R / 4
  let best = Infinity
  for (let sign = 1; sign >= -1; sign -= 2) {
    _walk.copy(out)
    for (let k = 0; k < 8; k++) {
      creaseTangent(qs, _walk)
      _walk.addScaledVector(_tan, sign * h)
      if (!settleOn(qs, R, _walk)) break
      const d = _walk.distanceToSquared(p)
      if (d < best && clear(_walk)) { best = d; _bestW.copy(_walk) }
    }
  }
  if (slideTo(qs, p, R, out, h)) take(out)
  if (best < Infinity && slideTo(qs, p, R, _bestW, h)) take(_bestW)
}

/** Slide along a crease, in place, to where p is square to it. */
function slideTo(qs, p, R, x, h) {
  for (let it = 0; it < 8; it++) {
    creaseTangent(qs, x)
    const t = _tan.dot(_cc.copy(p).sub(x))
    // Never more than a sample at a time: the search already found the basin.
    x.addScaledVector(_tan, Math.max(-h, Math.min(h, t)))
    if (!settleOn(qs, R, x)) return false
    if (Math.abs(t) < 1e-7) break
  }
  return true
}

/** Unit tangent of the crease of two quads' R-surfaces at x, into _tan. */
function creaseTangent(qs, x) {
  quadDist(qs[0], x, _cc, _gn[0])
  quadDist(qs[1], x, _cc, _gn[1])
  _tan.crossVectors(_gn[0], _gn[1]).normalize()
}

/**
 * Gauss-Newton onto every quad in `qs` being R away, in place: each step is
 * the shortest move that the gradients say fixes them all at once.
 */
function settleOn(qs, R, x) {
  const m = qs.length
  for (let it = 0; it < 16; it++) {
    for (let i = 0; i < m; i++) _gg[i] = quadDist(qs[i], x, _cc, _gn[i]) - R
    let moved
    if (m === 2) {
      const G = _gn[0].dot(_gn[1]), det = 1 - G * G
      if (det < 1e-4) return false
      const a = (-_gg[0] + _gg[1] * G) / det, b = (-_gg[1] + _gg[0] * G) / det
      x.addScaledVector(_gn[0], a).addScaledVector(_gn[1], b)
      moved = Math.abs(a) + Math.abs(b)
    } else {
      const det = _tan.crossVectors(_gn[1], _gn[2]).dot(_gn[0])
      if (Math.abs(det) < 1e-2) return false
      // Cramer's rule on the rows n_i.
      const step = _walk.set(0, 0, 0)
      step.addScaledVector(_tan.crossVectors(_gn[1], _gn[2]), -_gg[0] / det)
      step.addScaledVector(_tan.crossVectors(_gn[2], _gn[0]), -_gg[1] / det)
      step.addScaledVector(_tan.crossVectors(_gn[0], _gn[1]), -_gg[2] / det)
      x.add(step)
      moved = step.length()
    }
    if (moved < 1e-10) break
  }
  for (let i = 0; i < m; i++) if (Math.abs(quadDist(qs[i], x, _cc, _gn[i]) - R) > 1e-6) return false
  return true
}
const _nm = new THREE.Matrix3()
const _q = new THREE.Vector3()
const _cp = new THREE.Vector3()
const _best = new THREE.Vector3()
const _bestN = new THREE.Vector3()
const _out = new THREE.Vector3()
const _rel = new THREE.Vector3()
const _seatE = new THREE.Vector3()
const _seatC = new THREE.Vector3()
const _seatD = new THREE.Vector3()
const _seatG = new THREE.Vector3()
const _seatK = new THREE.Vector3()
const _cand = new THREE.Vector3()
const _near = []
const _seatQ = new THREE.Vector3()
const _pair = [null, null]
const _trio = [null, null, null]
const _snap = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), object: null }
// _nearestClear's search: the nearest clear candidate so far, into `e`.
const _nc = { world: null, p: null, R: 0, best: Infinity, e: null }
function ncClear(x) { return _nc.world._clear(x, _nc.R) }
function ncTake(x) {
  const d = x.distanceToSquared(_nc.p)
  if (d < _nc.best && ncClear(x)) { _nc.best = d; _nc.e.copy(x) }
}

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
function projectOnHull(mesh, p, out) {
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

  // Into `out` (snapToSurface's shared object), not a fresh pair of vectors.
  out.pos.copy(_best).add(mesh.position).addScaledVector(_out, CFG.playerRadius)
  out.normal.copy(_out)
  return out
}

/**
 * The mesh's triangles in local space, built once and cached on it. A cube is
 * 24 (each face fanned from its centre), so the exhaustive nearest-point
 * search is cheaper than the raycast it replaced.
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
 * Star normals are already world-space — their rotation is baked into the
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
  if (CFG.room === 'deep' || CFG.room === 'torus' || CFG.room === 'lattice') return [] // open space, or a wheel (World.inside)
  if (CFG.room === 'lane') {
    // Full cross-section between the ribs, and through each rib only the
    // middle, ribDepth in from every long wall. Not one long core box with
    // the end pieces round it: the gate's own cell (homeStars, match.js) is
    // then the end piece alone, so a keep is the stars in it.
    const W = CFG.laneHalfW, L = CFG.laneHalfL, R = CFG.laneRibDepth, T = 1
    const out = []
    let z0 = -L
    for (const z of [...CFG.laneRibs].sort((a, b) => a - b)) {
      out.push(box(-W, -W, z0, W, W, z - T), box(-W + R, -W + R, z - T, W - R, W - R, z + T))
      z0 = z + T
    }
    out.push(box(-W, -W, z0, W, W, L))
    return out
  }
  if (CFG.room === 'airlock') {
    // Two docking bays joined through a thick central bulkhead by five tight
    // corridors: one center bore and four corner flank ducts flush with the
    // outer bay walls. Each passage extends O m into both bays so a body
    // crossing a doorway stays strictly inside a cell while bay cover cubes
    // (z beyond B + 8) remain strictly in their own bay.
    const W = CFG.airHalfW, L = CFG.airBayL + CFG.airBulk, B = CFG.airBulk
    const C = CFG.airCore, V = CFG.airVent, A = CFG.airVentAt, O = 4
    const out = [
      box(-W, -W, -L, W, W, -B),
      box(-W, -W, B, W, W, L),
      box(-C, -C, -B - O, C, C, B + O),
    ]
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push(box(sx * A - V, sy * A - V, -B - O, sx * A + V, sy * A + V, B + O))
      }
    }
    return out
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
  // Centre plus (2u - 1) * half.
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
function roomBoundary(cells, invert = false) {
  const B = AXES.map(k => [...new Set(cells.flatMap(c => [c.min[k], c.max[k]]))].sort((p, q) => p - q))
  const mid = new THREE.Vector3()
  const free = idx => {
    for (let a = 0; a < 3; a++) if (idx[a] < 0 || idx[a] >= B[a].length - 1) return invert
    mid.set(...idx.map((i, a) => (B[a][i] + B[a][i + 1]) / 2))
    const hit = cells.some(c => c.containsPoint(mid))
    return invert ? !hit : hit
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

// --------------------------------------------------------------- star shapes

/**
 * A star: a cube of half-side `h` (2026-10-08). Cubes play better than rocks
 * did: a few big flat faces mean fewer surface changes, nothing to snag on, and
 * an aim that is not thrown about by every facet you crawl across. Every map's stars are cubes since 2026-10-23;
 * the clipped rocks are gone.
 *
 * `turn` (a quaternion, or null for lined up with the walls) is baked into the
 * vertices, not set on the mesh: projectOnHull and worldNormal take the mesh's
 * position as its whole transform, so a rotation on the mesh would seat a
 * crawling body on the cube as it was before it was turned.
 */
function cubeGeometry(h, turn, tint, rng) {
  const faces = boxFaces(h * 2)
  // boxFaces makes every corner afresh per face, so each is turned once.
  if (turn) for (const poly of faces) for (const v of poly) v.applyQuaternion(turn)
  return polysGeometry(faces, tint, rng)
}

/**
 * A uniformly random orientation off the build stream (Shoemake's three
 * numbers). Random Euler angles would bunch the cubes up round the poles; this
 * favours no axis, so no wall is more likely to have a face square to it.
 */
function randomTurn(rng, out) {
  const u = rng(), a = rng() * Math.PI * 2, b = rng() * Math.PI * 2
  const s = Math.sqrt(1 - u), t = Math.sqrt(u)
  return out.set(s * Math.sin(a), s * Math.cos(a), t * Math.sin(b), t * Math.cos(b))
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

/** Smooth blotching, so the tint drifts across a rock instead of being flat. */
function blotch(p, ph) {
  const v = Math.sin(p.x * 0.23 + ph[0]) * 0.45
          + Math.sin(p.y * 0.31 + ph[1]) * 0.35
          + Math.sin(p.z * 0.19 + ph[2]) * 0.40
          + Math.sin((p.x + p.z) * 0.11 + ph[3]) * 0.30
  return 0.5 + v / 3
}

/**
 * A right-handed pair across n, so that t x b === n — which is what winds
 * boxFaces' corners CCW as seen from OUTSIDE the face, and so what makes every
 * hull triangle's normal point out.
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

// ------------------------------------------------------------- sniper stones

// The slab in the rock's own range of greys; the wall a shade lighter, so a
// built thing reads against a found one.
const STONE_TINT = 0x6f8197
const WALL_TINT = 0x9aa9bd
const WALL_T = 1.2        // wall thickness, along f
const CRENEL = 2.5        // a gap's width
const MERLON_OVER = 1.6   // a merlon's height over the gap's bottom edge

/**
 * A box's six faces, any winding (World._solid winds them), from local
 * corners. With `floorAt(f)` its bottom follows that instead of lo[1]: a wall
 * piece standing on a tilted floor. (Its push-out box, World.addStone, stays
 * the plain box down to lo[1], which only ever errs inside the slab.)
 */
function boxPolys(Q, lo, hi, floorAt = null) {
  const C = (i, j, k) => {
    const f = k ? hi[2] : lo[2]
    return Q(i ? hi[0] : lo[0], j ? hi[1] : floorAt ? floorAt(f) : lo[1], f)
  }
  return [
    [C(0, 0, 0), C(0, 1, 0), C(0, 1, 1), C(0, 0, 1)], [C(1, 0, 0), C(1, 1, 0), C(1, 1, 1), C(1, 0, 1)],
    [C(0, 0, 0), C(1, 0, 0), C(1, 0, 1), C(0, 0, 1)], [C(0, 1, 0), C(1, 1, 0), C(1, 1, 1), C(0, 1, 1)],
    [C(0, 0, 0), C(1, 0, 0), C(1, 1, 0), C(0, 1, 0)], [C(0, 0, 1), C(1, 0, 1), C(1, 1, 1), C(0, 1, 1)],
  ]
}

/**
 * Push p out to R from an oriented box { c, ax: [3 unit axes], h }, along the
 * line from the box's nearest point. 0 clear, 1 pushed, -1 inside the box
 * itself, where there is no honest way out to pick.
 */
function obbPush(b, p, R) {
  _ob.copy(p).sub(b.c)
  const x = _ob.dot(b.ax[0]), y = _ob.dot(b.ax[1]), z = _ob.dot(b.ax[2])
  const dx = x - Math.max(-b.h.x, Math.min(b.h.x, x))
  const dy = y - Math.max(-b.h.y, Math.min(b.h.y, y))
  const dz = z - Math.max(-b.h.z, Math.min(b.h.z, z))
  const dist = Math.hypot(dx, dy, dz)
  if (dist >= R) return 0
  if (dist < 1e-5) return -1
  const k = (R - dist) / dist
  p.addScaledVector(b.ax[0], dx * k).addScaledVector(b.ax[1], dy * k).addScaledVector(b.ax[2], dz * k)
  return 1
}
const _ob = new THREE.Vector3()
const _probe = new THREE.Vector3()

/**
 * ?stone: one sniper stone in whatever map is up, low over the floor wall at
 * the cyan end, facing down the room. Dev only — the room's other clients do
 * not build it. Kept for the tab's session (?stone=0 drops it), because
 * making a room is a fresh page load at the room's own URL.
 */
const DEV_STONE = (() => {
  const ss = globalThis.sessionStorage, loc = globalThis.location
  if (!ss || !loc) return false
  if (loc.hostname !== 'localhost' && loc.hostname !== '127.0.0.1') return false
  const K = 'rattleboom.stone'
  const v = new URLSearchParams(loc.search).get('stone')
  if (v !== null) v === '0' ? ss.removeItem(K) : ss.setItem(K, '1')
  return ss.getItem(K) === '1'
})()
function devStones() {
  if (!DEV_STONE) return []
  const H = CFG.roomHalf
  return [{ at: [0, -(H - 8), -H * 0.45], n: [0, 1, 0], f: [0, 0, 1] }]
}

// ------------------------------------------------------------------ textures

export function canvas2d(n) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  return [c, c.getContext('2d')]
}

/**
 * The nearest point on a wall quad to p, into c. The boxed rooms' quads are
 * lined up with the axes and a clamp is exact; TORUS's are any flat convex
 * polygon (polyQuad), and this is the point of it nearest p.
 */
const _po = new THREE.Vector3()
function nearestOn(q, p, c) {
  if (!q.poly) return c.copy(p).clamp(q.lo, q.hi)
  _po.copy(p).sub(q.o)
  let x = _po.dot(q.u), y = _po.dot(q.v)
  const P = q.poly, n = P.length
  let inside = true
  for (let i = 0; i < n; i += 2) {
    const ax = P[i], ay = P[i + 1], bx = P[(i + 2) % n], by = P[(i + 3) % n]
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) { inside = false; break }
  }
  if (!inside) {
    let best = Infinity, cx = 0, cy = 0
    for (let i = 0; i < n; i += 2) {
      const ax = P[i], ay = P[i + 1], ex = P[(i + 2) % n] - ax, ey = P[(i + 3) % n] - ay
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)))
      const qx = ax + t * ex, qy = ay + t * ey, d = (qx - x) ** 2 + (qy - y) ** 2
      if (d < best) { best = d; cx = qx; cy = qy }
    }
    x = cx; y = cy
  }
  return c.copy(q.o).addScaledVector(q.u, x).addScaledVector(q.v, y)
}

/** A wall quad off a flat convex polygon facing n: its plane's frame, and its corners in it, anticlockwise. */
function polyQuad(pts, n, wall) {
  const o = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length)
  const u = pts[1].clone().sub(pts[0]).normalize()
  const v = new THREE.Vector3().crossVectors(n, u)
  let poly = pts.flatMap(p => { const d = p.clone().sub(o); return [d.dot(u), d.dot(v)] })
  let area = 0
  for (let i = 0; i < poly.length; i += 2) area += poly[i] * poly[(i + 3) % poly.length] - poly[(i + 2) % poly.length] * poly[i + 1]
  if (area < 0) {
    const flipped = []
    for (let i = poly.length - 2; i >= 0; i -= 2) flipped.push(poly[i], poly[i + 1])
    poly = flipped
  }
  const lo = pts.reduce((m, p) => m.min(p), pts[0].clone()), hi = pts.reduce((m, p) => m.max(p), pts[0].clone())
  return { poly, o, u, v, n: n.clone().normalize(), lo, hi, wall }
}

/**
 * Flat convex polygons facing n as one geometry, fanned. uvOf(point, corner)
 * places the plating; `corner` is the point's index in its polygon as given,
 * for walls whose tiles are easier named by corner than worked out.
 */
function polyGeometry(polys, n, uvOf) {
  const pos = [], nrm = [], uv = []
  for (const pts of polys) {
    const a = pts[1].clone().sub(pts[0]), b = pts[2].clone().sub(pts[0])
    const idx = pts.map((_, i) => i)
    if (a.cross(b).dot(n) < 0) idx.reverse()
    for (let i = 1; i + 1 < idx.length; i++) {
      for (const j of [idx[0], idx[i], idx[i + 1]]) {
        const p = pts[j]
        pos.push(p.x, p.y, p.z)
        nrm.push(n.x, n.y, n.z)
        uv.push(...uvOf(p, j))
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geo
}

/** TORUS's free space: in the tube, between its polygons and its side walls, or in a spoke. */
function inWheel(p, m) {
  const N = CFG.wheelPanels, Rc = CFG.wheelRadius, W = CFG.wheelWidth
  const Ri = Rc - W / 2, Ro = Rc + W / 2, Y = CFG.wheelHeight / 2, S = CFG.wheelSpokeH / 2
  const step = (2 * Math.PI) / N
  const th = Math.round(Math.atan2(p.z, p.x) / step) * step
  const along = p.x * Math.cos(th) + p.z * Math.sin(th) // out along the nearest panel's normal
  if (Math.abs(p.y) <= Y - m && along <= Ro - m && along >= Ri + m) return true
  if (S <= 0 || Math.abs(p.y) > S - m) return false
  const c = Ri * Math.tan(Math.PI / N)
  return (Math.abs(p.z) <= c - m && Math.abs(p.x) <= Rc) || (Math.abs(p.x) <= c - m && Math.abs(p.z) <= Rc)
}

/**
 * Unlit neon at its own colour (boost < 1 dims it). Every neon colour stays
 * under the bloom threshold in main.js, so the bars read crisp, not hazy.
 */
export function neonMaterial(hex, boost = 1) {
  const c = new THREE.Color(hex)
  c.multiplyScalar(boost)
  return new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false })
}

/** The rooms' plating: navy panels whose seams glow. */
function roomMaterial(emissive = CYAN, emissiveIntensity = 0.7) {
  return new THREE.MeshStandardMaterial({
    map: panelTexture(),
    emissiveMap: seamTexture(),
    emissive: new THREE.Color(emissive),
    emissiveIntensity,
    roughness: 0.75,
    metalness: 0.25,
    // No envMap: the walls ARE the light source. Reflecting the room back
    // into them turned the deep navy to flat steel blue, and cost 60 ms.
  })
}

let _glowTex = null
/** A soft round glow, white: DEEP's sun. Cached across map switches. */
function glowTexture() {
  if (_glowTex) return _glowTex
  const [c, g] = canvas2d(128)
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.userData.shared = true
  return (_glowTex = t)
}

const _planets = new Map()
/** The planet on the low look: bands (DEEP's tan and rust), streaked so they are not ruled lines. */
function planetTexture(rng, look) {
  const { bands, streaks } = look
  if (_planets.has(look)) return _planets.get(look)
  const c = document.createElement('canvas')
  c.width = 512; c.height = 256
  const g = c.getContext('2d')
  for (let y = 0; y < 256;) {
    const h = 6 + rng() * 26
    g.fillStyle = bands[(rng() * bands.length) | 0]
    g.fillRect(0, y, 512, h + 1)
    y += h
  }
  for (let i = 0; i < 2400; i++) {
    g.fillStyle = `rgba(${streaks[rng() < 0.5 ? 0 : 1]},${0.05 + rng() * 0.08})`
    g.fillRect(rng() * 512, rng() * 256, 20 + rng() * 90, 1 + rng() * 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.userData.shared = true
  _planets.set(look, t)
  return t
}

/**
 * DEEP's reflection for the rock and the suits: black, the planet's tan on
 * the face it lies toward and the sun on its own. Rough, as the room's is:
 * a few metallic glints, not a mirror.
 */
function spaceEnv(F, { sun, planet, nebula, cold }) {
  const [gas, ball, star] = (cold ? COLD : WARM).env
  const faces = Array.from({ length: 6 }, () => {
    const [c, g] = canvas2d(F)
    g.fillStyle = '#020306'
    g.fillRect(0, 0, F, F)
    return c
  })
  // CubeTexture order is +X -X +Y -Y +Z -Z. Project direction `d` onto its
  // dominant face's actual (u, v) so specular glints align with the real sky.
  const blob = (d, color, size) => {
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z)
    let face, u, v
    if (ax >= ay && ax >= az) {
      if (d.x > 0) { face = 0; u = -d.z / ax; v = -d.y / ax }
      else { face = 1; u = d.z / ax; v = -d.y / ax }
    } else if (ay >= ax && ay >= az) {
      if (d.y > 0) { face = 2; u = d.x / ay; v = d.z / ay }
      else { face = 3; u = d.x / ay; v = -d.z / ay }
    } else {
      if (d.z > 0) { face = 4; u = d.x / az; v = -d.y / az }
      else { face = 5; u = -d.x / az; v = -d.y / az }
    }
    const cx = (u * 0.5 + 0.5) * F, cy = (v * 0.5 + 0.5) * F
    const g = faces[face].getContext('2d')
    const r = g.createRadialGradient(cx, cy, 0, cx, cy, size)
    r.addColorStop(0, color); r.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = r
    g.fillRect(0, 0, F, F)
  }
  blob(nebula, gas, F * 0.95)
  blob(planet, ball, F * 0.75)
  blob(sun, star, F * 0.3)
  const env = new THREE.CubeTexture(faces)
  env.colorSpace = THREE.SRGBColorSpace
  env.needsUpdate = true
  return env
}

/** Tiling texture whose repeat is baked into the UVs instead of the sampler. */
function wrapped(canvas, srgb = false) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

let _panelTex = null
/** Wall plating: dark panels, riveted, with a recessed border. */
function panelTexture() {
  if (_panelTex) return _panelTex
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
  const t = wrapped(c, true)
  t.userData.shared = true
  return (_panelTex = t)
}

let _seamTex = null
/** The glowing part of the plating — only the channel between panels lights. */
function seamTexture() {
  if (_seamTex) return _seamTex
  const N = 256
  const [c, ctx] = canvas2d(N)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, N, N)

  // Just the channel between panels. A second inner line turned the walls
  // into graph paper, which fought the rocks for attention.
  ctx.strokeStyle = '#9fc4e0'
  ctx.lineWidth = 5
  ctx.strokeRect(0, 0, N, N)

  const t = wrapped(c, true)
  t.userData.shared = true
  return (_seamTex = t)
}

/**
 * One tileable fBm height field, which everything the rock wears is derived
 * from: the albedo mottling, the normal relief and the roughness. Deriving
 * them from the same field is the point — pits come out dark, rough AND dented
 * together, which is what makes it read as a material rather than three
 * unrelated patterns stacked.
 */
function* fbm(N, octaves, rng) {
  const h = new Float32Array(N * N)
  let amp = 1, norm = 0

  for (let o = 0; o < octaves; o++) {
    const L = 4 << o
    if (L > N) break
    const g = new Float32Array(L * L)
    for (let i = 0; i < L * L; i++) g[i] = rng()

    const cell = N / L
    yield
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

function* rockTextures(rng) {
  const N = 256
  const h = yield* fbm(N, 6, rng)
  yield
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
  yield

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
  yield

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

let _contactTex = null
/** The soft dark pool under the feet. Alpha only — the colour is on the material. */
export function contactTexture() {
  if (_contactTex) return _contactTex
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
  const t = new THREE.CanvasTexture(c)
  t.userData.shared = true
  return (_contactTex = t)
}
