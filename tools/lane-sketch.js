// LANE sketch: the long-sightline map in plain boxes, to scale, before any of
// it is game code. See lane-sketch.html.
//
// Every stone here is ONE convex slab, so the game's crawl (projectOnHull)
// would seat a body on it as it does on a cube today. What makes a sniper
// stone is two things on top of that:
//   - its floor is tilted up toward the wall: walk forward and your eye rises
//     to the gaps, the ramp without a ramp;
//   - the wall: solid boxes that stop rounds, sight and the camera, and stop
//     your crawl, but that you never land on or climb.
// The slab is wider than its wall; the bare floor past each end is a wing,
// open to the lane, the place to launch from.
import * as THREE from 'three'

const CYAN = 0x2fd8ff, AMBER = 0xffa42e
const JUMP = 18                        // m/s, CFG.jumpSpeed
const FOV = 72, ZOOM = 4               // CFG.fov; the sniper's optic
// The body (player.js, camera.js): its centre 0.9 m off the face, where the
// unzoomed round leaves from; the eye about 1.6 m, where the zoomed view and
// round are; the third-person camera 1.5 m over the centre, 6 m back.
const CENTRE = 0.9, EYE = 1.6, HEAD = 1.8, CAM_UP = 1.5, CAM_BACK = 6

// A sniper stone, in its own frame: u along the wall, n out of the floor, f
// toward the enemy.
const KEEP = { wallW: 10, wing: 2.5, d: 12, t: 4 }
const MID = { wallW: 10, wing: 3.5, d: 12, t: 5 }
const WALL = 1.2                       // wall thickness along f
const CRENEL = 2.5                     // gap width
const MERLON_OVER = 1.6                // merlon height over the sill

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.prepend(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x05070c)
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.05, 6000)
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a2230, 1.1))
const sun = new THREE.DirectionalLight(0xffffff, 1.6)
sun.position.set(0.6, 1, 0.35)
scene.add(sun)

// A 10 m grid on the walls: in a room with no up, distance is read off lines.
const gridTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = '#0c1626'; g.fillRect(0, 0, 64, 64)
  g.strokeStyle = '#2a7fa3'; g.lineWidth = 2; g.strokeRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  return t
})()

const stoneMat = new THREE.MeshLambertMaterial({ color: 0x66788f, flatShading: true })
const slabMat = new THREE.MeshLambertMaterial({ color: 0x55667d, flatShading: true })
const floorMat = new THREE.MeshLambertMaterial({ color: 0x8a7a5a, flatShading: true })
const wallMat = new THREE.MeshLambertMaterial({ color: 0x8696ac, flatShading: true })
const ribMat = new THREE.MeshLambertMaterial({ color: 0x2f4a66, flatShading: true })
const edgeMat = new THREE.LineBasicMaterial({ color: 0x8fd2ec, transparent: true, opacity: 0.45 })

let world = null, P = null
const tags = [], halos = [], lines = []
const V = (x, y, z) => new THREE.Vector3(x, y, z)

function addMesh(parent, geo, mat) {
  const m = new THREE.Mesh(geo, mat)
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat))
  parent.add(m)
  return m
}
/** A solid box between two corners, in the parent's frame. */
function B(parent, x0, y0, z0, x1, y1, z1, mat) {
  const m = addMesh(parent, new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), mat)
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return m
}

/**
 * A convex slab in a stone's frame: `profile` is its cross-section as
 * [f, n] points, counter-clockwise, pushed out along u across `w`. The floor
 * faces (the profile's top, and on the centre its bottom too) are drawn in
 * the floor colour so you can see what is walked on.
 */
function slab(parent, w, profile, floors) {
  const shape = new THREE.Shape(profile.map(([f, n]) => new THREE.Vector2(f, n)))
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false })
  // Extruded along +z with the profile in (x, y) = (f, n). Turned -90 deg about
  // y, x becomes -u and z becomes f: (f, n, ·) lands in the stone's (u, n, f).
  geo.rotateY(-Math.PI / 2)
  geo.translate(w / 2, 0, 0)
  // Material per face: the extrude's groups are caps (0) and sides (1); paint
  // the side quads whose normal is mostly ±n as floor.
  geo.clearGroups()
  const pos = geo.getAttribute('position'), idx = geo.getIndex()
  const count = idx ? idx.count : pos.count
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3()
  for (let i = 0; i < count; i += 3) {
    const v = k => (idx ? idx.getX(i + k) : i + k)
    a.fromBufferAttribute(pos, v(0)); b.fromBufferAttribute(pos, v(1)); c.fromBufferAttribute(pos, v(2))
    nrm.subVectors(c, b).cross(a.clone().sub(b)).normalize()
    const isFloor = floors.some(sign => nrm.y * sign > 0.9)
    geo.addGroup(i, 3, isFloor ? 1 : 0)
  }
  const m = new THREE.Mesh(geo, [slabMat, floorMat])
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat))
  parent.add(m)
  return m
}

/**
 * The wall along the front of a floor that rises `rise` over depth d: two
 * gaps, a merlon between them and one at each end. Built in a frame whose
 * floor is n = off at the back edge.
 */
function crenels(parent, spec, sill, rise, off) {
  const { wallW, d } = spec
  const hw = off + rise * (d - WALL) / d    // the floor where it meets the wall
  const end = (wallW - 2 * CRENEL - 1.6) / 2
  const spans = [[-wallW / 2, -wallW / 2 + end, 'm'], [-wallW / 2 + end, -wallW / 2 + end + CRENEL, 'c'],
    [-0.8, 0.8, 'm'], [wallW / 2 - end - CRENEL, wallW / 2 - end, 'c'], [wallW / 2 - end, wallW / 2, 'm']]
  const gaps = []
  for (const [a, b, k] of spans) {
    B(parent, a, hw - 0.6, d / 2 - WALL, b, hw + (k === 'm' ? sill + MERLON_OVER : sill), d / 2, wallMat)
    if (k === 'c') gaps.push((a + b) / 2)
  }
  return gaps
}

/** A frame: basis (u, n, f) at `origin`, as a group whose matrix is that. */
function frame(parent, origin, n, f) {
  n = n.clone().normalize(); f = f.clone().normalize()
  const u = new THREE.Vector3().crossVectors(n, f)   // u x n = f: right-handed
  const g = new THREE.Group()
  g.matrixAutoUpdate = false
  g.matrix.makeBasis(u, n, f).setPosition(origin)
  parent.add(g)
  return { g, u, n, f }
}

/**
 * A floor's places, in world space: `at(u, f)` gives feet and up for a body
 * standing there. The floor is the plane through (f = -d/2, n = off) and
 * (f = d/2, n = off + rise).
 */
function floorOf(fr, spec, rise, off, gaps) {
  const { d } = spec
  const upL = V(0, d, -rise).normalize()
  const up = upL.clone().transformDirection(fr.g.matrix)
  const at = (u, f) => ({ feet: V(u, off + rise * (f + d / 2) / d, f).applyMatrix4(fr.g.matrix), up })
  return { at, up, gaps, f: fr.f, front: d / 2 - WALL - 0.45, back: -d / 2 + 1.2, wingU: spec.wallW / 2 + spec.wing / 2 }
}

/** A keep's sniper stone: one floor, facing out along `n`, its wall toward `f`. */
function keepStone(parent, origin, n, f, sill, rise) {
  const s = KEEP, w = s.wallW + 2 * s.wing
  const fr = frame(parent, origin, n, f)
  slab(fr.g, w, [[-s.d / 2, -s.t], [s.d / 2, -s.t], [s.d / 2, rise], [-s.d / 2, 0]], [1])
  const gaps = crenels(fr.g, s, sill, rise, 0)
  return { fr, floor: floorOf(fr, s, rise, 0, gaps), corners: corners(fr, w, s.d, -s.t, rise + sill) }
}

/**
 * The centre: one slab, a floor on each big face. The top floor's wall faces
 * +f, the bottom's faces -f, so each team has a forward nest on it, back to
 * back through the stone. The cross-section is a parallelogram: both floors
 * rise toward their own walls, and it is still convex.
 */
function centreStone(parent, sill, rise) {
  const s = MID, w = s.wallW + 2 * s.wing, T = s.t
  const top = frame(parent, V(0, T / 2 + rise / 2, 0), V(0, 1, 0), V(0, 0, 1))   // faces amber: cyan's nest
  slab(top.g, w, [[-s.d / 2, -T - rise], [s.d / 2, -T], [s.d / 2, rise], [-s.d / 2, 0]], [1, -1])
  const topGaps = crenels(top.g, s, sill, rise, 0)
  // The bottom floor, from a frame turned 180 deg about u: there it is the
  // same floor as the top one, T further along n.
  const bot = frame(parent, V(0, T / 2 + rise / 2, 0), V(0, -1, 0), V(0, 0, -1))
  const botGaps = crenels(bot.g, s, sill, rise, T)
  return {
    top: floorOf(top, s, rise, 0, topGaps),
    bottom: floorOf(bot, s, rise, T, botGaps),
  }
}

function corners(fr, w, d, n0, n1) {
  const out = []
  for (const x of [-w / 2, w / 2]) for (const y of [n0, n1]) for (const z of [-d / 2, d / 2])
    out.push(V(x, y, z).applyMatrix4(fr.g.matrix))
  return out
}

/** One inward-facing wall: seen from inside, culled from outside (the cutaway). */
function wall(group, w, h, pos, normal) {
  const tex = gridTex.clone(); tex.repeat.set(w / 10, h / 10); tex.needsUpdate = true
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }))
  m.position.copy(pos)
  m.lookAt(pos.clone().add(normal))
  group.add(m)
}

/** A pilot: 1.8 m, feet on a face whose normal is `up`, in the team colour. */
function pilot(group, { feet, up }, color) {
  up = up.clone().normalize()
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 4, 8), new THREE.MeshBasicMaterial({ color }))
  body.position.y = 0.9
  g.add(body)
  g.position.copy(feet)
  g.quaternion.setFromUnitVectors(V(0, 1, 0), up)
  // A halo so a body 200 m off is a dot you can find in the overview.
  const halo = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }))
  halo.position.y = 0.9
  g.add(halo)
  halos.push(halo)
  group.add(g)
  const at = h => feet.clone().addScaledVector(up, h)
  return { feet, up, centre: at(CENTRE), eye: at(EYE), head: at(HEAD - 0.15) }
}

function line(group, a, b, color) {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]),
    new THREE.LineDashedMaterial({ color, dashSize: 2, gapSize: 1.5 }))
  l.computeLineDistances()
  group.add(l)
  lines.push(l)
}

function tag(text, pos, color) {
  const el = document.createElement('div')
  el.className = 'tag'; el.textContent = text; el.style.color = color
  document.body.append(el)
  tags.push({ el, pos })
}

function build(laneLen, width, sill, rise) {
  if (world) { scene.remove(world); world.traverse(o => o.geometry?.dispose()) }
  for (const t of tags) t.el.remove()
  tags.length = 0; halos.length = 0; lines.length = 0
  world = new THREE.Group()
  scene.add(world)

  const L = laneLen / 2, W = width / 2

  // The room: a long box, gates at -Z (cyan) and +Z (amber).
  wall(world, 2 * W, 2 * L, V(0, -W, 0), V(0, 1, 0))
  wall(world, 2 * W, 2 * L, V(0, W, 0), V(0, -1, 0))
  wall(world, 2 * L, 2 * W, V(-W, 0, 0), V(1, 0, 0))
  wall(world, 2 * L, 2 * W, V(W, 0, 0), V(-1, 0, 0))
  wall(world, 2 * W, 2 * W, V(0, 0, -L), V(0, 0, 1))
  wall(world, 2 * W, 2 * W, V(0, 0, L), V(0, 0, -1))

  // A keep: eight stones. Six in a ring round the lane's axis, in two rows so
  // neighbours never touch; two behind them either side of the gate. Every
  // floor faces IN, toward the axis: a gap only shows you what is above your
  // wall's top, and the lane, the centre and the other keep are all inward of
  // you. Facing out, they were all below it, and a sniper saw only the stone
  // level with their own at the far end.
  const keeps = {}
  const ringR = Math.min(18, W - 12)
  for (const s of [-1, 1]) {
    const color = s < 0 ? CYAN : AMBER
    const f = V(0, 0, -s)
    const stones = []
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 2 + k * Math.PI / 3
      const out = V(Math.cos(a), Math.sin(a), 0)
      stones.push(keepStone(world, out.clone().multiplyScalar(ringR).setZ(s * (L - (k % 2 ? 26 : 40))), out.clone().negate(), f, sill, rise))
    }
    for (const side of [-1, 1])
      stones.push(keepStone(world, V(side * 12, 0, s * (L - 12)), V(-side, 0, 0), f, sill, rise))
    keeps[s] = stones

    const gate = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }))
    gate.position.set(0, 0, s * (L - 0.2))
    world.add(gate)
    const glow = new THREE.PointLight(color, 900, 70)
    glow.position.set(0, 0, s * (L - 5))
    world.add(glow)
    tag(s < 0 ? 'CYAN KEEP' : 'AMBER KEEP', V(0, ringR + 10, s * (L - 30)), s < 0 ? '#2fd8ff' : '#ffa42e')

    // Ribs: a frame round the walls at two stations each side, 3 m proud.
    for (const fr of [0.28, 0.56]) {
      const z = s * fr * L, R = 3
      B(world, -W, W - R, z - 1, W, W, z + 1, ribMat)
      B(world, -W, -W, z - 1, W, -W + R, z + 1, ribMat)
      B(world, -W, -W + R, z - 1, -W + R, W - R, z + 1, ribMat)
      B(world, W - R, -W + R, z - 1, W, W - R, z + 1, ribMat)
    }
  }

  // The centre: the forward nests.
  const centre = centreStone(world, sill, rise)
  tag('CENTRE', V(0, 16, 0), '#e8eef6')

  // Stepping stones between keep and centre: mirrored across the middle, a
  // zigzag so no two line up with a keep.
  const STONES = [
    [0.42, -0.42, 0.50, 4], [-0.47, 0.30, 0.46, 3.5],
    [0.45, 0.40, 0.24, 4], [-0.40, -0.35, 0.27, 4],
  ]
  const stones = []
  for (const s of [-1, 1]) for (const [fx, fy, fz, h] of STONES)
    stones.push({ p: V(fx * W, fy * W, s * fz * L), h })
  for (const { p, h } of stones) B(world, p.x - h, p.y - h, p.z - h, p.x + h, p.y + h, p.z + h, stoneMat)

  // Who is where.
  const ck = keeps[-1][0], ak = keeps[1][0]
  const cf = ck.floor, af = ak.floor
  const pilots = {
    cyanWall: pilot(world, cf.at(cf.gaps[0], cf.front), CYAN),     // at the wall, head in a gap
    cyanBack: pilot(world, cf.at(cf.gaps[1], cf.back), CYAN),      // the back of the floor, hidden
    cyanWing: pilot(world, cf.at(cf.wingU, cf.front - 0.5), CYAN), // out on a wing, about to go
    amberWall: pilot(world, af.at(af.gaps[1], af.front), AMBER),
    cyanMid: pilot(world, centre.top.at(centre.top.gaps[0], centre.top.front), CYAN),
    amberMid: pilot(world, centre.bottom.at(centre.bottom.gaps[1], centre.bottom.front), AMBER),
  }
  // A cyan pilot in flight between two of its ring stones.
  const nb = keeps[-1][1]
  pilots.hopper = pilot(world, {
    feet: cf.at(-cf.wingU, 0).feet.lerp(nb.floor.at(nb.floor.wingU, 0).feet, 0.5), up: V(0, 1, 0),
  }, CYAN)
  // The amber keep's line on the cyan pilot in the centre; the keeps' line
  // on each other; the wing's launch.
  line(world, pilots.amberWall.head, pilots.cyanMid.head, 0xff5478)
  line(world, pilots.cyanWall.head, pilots.amberWall.head, 0xff5478)
  const launchTo = stones.filter(st => st.p.z < 0).sort((a, b) => a.p.distanceTo(pilots.cyanWing.centre) - b.p.distanceTo(pilots.cyanWing.centre))[0]
  line(world, pilots.cyanWing.centre, launchTo.p, CYAN)

  // --- numbers ---
  const gap = (a, b) => Math.max(0, a.p.distanceTo(b.p) - (a.h + b.h) * 1.2)
  const nearest = (a, list) => Math.min(...list.map(b => gap(a, b)))
  const keepFront = L - 40 - KEEP.d / 2
  const face = { p: V(0, 0, -keepFront), h: 0 }
  const mid = { p: V(0, 0, 0), h: MID.d / 2 }
  const outer = stones.filter(st => st.p.z < -0.4 * L), inner = stones.filter(st => st.p.z < 0 && st.p.z >= -0.4 * L)
  const longest = Math.max(nearest(face, outer), ...outer.map(o => nearest(o, inner)), ...inner.map(i => gap(i, mid)))
  const cg = (a, b) => Math.min(...a.corners.flatMap(p => b.corners.map(q => p.distanceTo(q))))
  const ring = keeps[-1].slice(0, 6)
  const kh = ring.map((st, i) => cg(st, ring[(i + 1) % 6]))
  const keepRange = pilots.cyanWall.eye.distanceTo(pilots.amberWall.eye)
  const midRange = pilots.cyanMid.eye.distanceTo(pilots.amberWall.eye)
  const px = d => 1.8 / (2 * d * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / ZOOM) * innerHeight
  // Where along the floor the third-person camera first clears the sill:
  // floor height h(x) = rise * x / d from the back; the sill sits at
  // h(d - WALL) + sill; the camera rides CENTRE + CAM_UP over the floor.
  const d = KEEP.d, hw = rise * (d - WALL) / d
  const camClear = rise > 0 ? Math.max(0, d * (hw + sill - CENTRE - CAM_UP) / rise) : (sill < CENTRE + CAM_UP ? 0 : Infinity)
  const peekBack = Math.max(0, (d - WALL) - camClear)
  const tilt = THREE.MathUtils.radToDeg(Math.atan2(rise, d))
  // Standing at the wall: the floor there, against the sill.
  const hFront = rise * (d / 2 - WALL - 0.45 + d / 2) / d
  const eyeOver = hFront + EYE - hw - sill
  document.getElementById('stats').innerHTML = `
    <dt>gate to gate</dt><dd>${laneLen} m</dd>
    <dt>keep to keep, eyes</dt><dd>${keepRange.toFixed(0)} m · ${px(keepRange).toFixed(0)} px at 4x</dd>
    <dt>centre to keep</dt><dd>${midRange.toFixed(0)} m · ${px(midRange).toFixed(0)} px at 4x</dd>
    <dt>longest lane hop</dt><dd>${longest.toFixed(0)} m · ${(longest / JUMP).toFixed(1)} s</dd>
    <dt>keep hops</dt><dd>${Math.min(...kh).toFixed(0)}–${Math.max(...kh).toFixed(0)} m · ${(Math.max(...kh) / JUMP).toFixed(1)} s</dd>
    <dt>floor tilt</dt><dd>${tilt.toFixed(0)}°</dd>
    <dt>eye / head over sill</dt><dd>${eyeOver.toFixed(1)} / ${(eyeOver + HEAD - EYE).toFixed(1)} m</dd>
    <dt>camera sees over from</dt><dd class="${peekBack > 4 ? 'warn' : ''}">${Number.isFinite(peekBack) ? peekBack.toFixed(1) + ' m back' : 'never'}</dd>`
  return { L, W, keeps, centre, P: pilots, launchTo: launchTo.p }
}

// --- camera: orbit from outside, or a pilot's eyes ---------------------------
const orbit = { target: V(0, 0, 0), r: 400, theta: 0.9, phi: 1.05 }
let mode = 'orbit'
function placeOrbit() {
  const { target, r, theta, phi } = orbit
  camera.up.set(0, 1, 0)
  camera.position.set(target.x + r * Math.sin(phi) * Math.sin(theta), target.y + r * Math.cos(phi), target.z + r * Math.sin(phi) * Math.cos(theta))
  camera.lookAt(target)
}
function setOrbit(fov, o) {
  mode = 'orbit'
  camera.fov = fov; camera.updateProjectionMatrix()
  Object.assign(orbit, o); placeOrbit()
}
function eye(from, at, up = V(0, 1, 0), fov = FOV) {
  mode = 'eye'
  camera.fov = fov; camera.updateProjectionMatrix()
  camera.position.copy(from); camera.up.copy(up); camera.lookAt(at)
}
const ZFOV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / ZOOM))
/** The third-person camera for a body at `feet` on a face `up`, aimed along `dir`. */
function thirdPerson(feet, up, dir) {
  const from = feet.clone().addScaledVector(up, CENTRE + CAM_UP).addScaledVector(dir, -CAM_BACK)
  eye(from, from.clone().addScaledVector(dir, 100), up)
}

const VIEWS = [
  ['OVERVIEW', '', () => setOrbit(45, { target: V(0, -6, -P.L * 0.12), r: P.L * 2.3, theta: 0.5, phi: 0.92 })],
  ['SIDE', '', () => setOrbit(14, { target: V(0, 0, 0), r: P.L * 6.2, theta: Math.PI / 2, phi: Math.PI / 2 - 0.0001 })],
  ['CYAN KEEP', 'the cyan keep from the lane', () => setOrbit(50, { target: V(0, 0, -(P.L - 30)), r: 80, theta: 0.55, phi: 1.12 })],
  ['KEEP STONE', 'a keep stone: tilted floor, wall with two gaps, a wing each side', () => {
    // Over the floor in ITS up, not the world's: the floor faces the axis.
    const t = P.P.cyanWall.feet.clone().lerp(P.P.cyanBack.feet, 0.5), up = P.P.cyanWall.up
    const side = new THREE.Vector3().crossVectors(up, V(0, 0, 1))
    eye(t.clone().addScaledVector(up, 13).add(V(0, 0, -12)).addScaledVector(side, 9), t, up, 50)
  }],
  ['CENTRE', 'the centre: a nest each side, back to back', () => setOrbit(50, { target: V(0, 3, 0), r: 38, theta: Math.PI / 2 - 0.3, phi: Math.PI / 2 - 0.06 })],
  ['FLOOR BACK', 'third-person camera, body at the back of the floor', () => thirdPerson(P.P.cyanBack.feet, P.P.cyanBack.up, V(0, 0, 1))],
  ['WALL 4X', 'eye at the wall, zoomed on the amber keep sniper', () => eye(P.P.cyanWall.eye, P.P.amberWall.head, P.P.cyanWall.up, ZFOV)],
  ['CENTRE 4X', 'from the centre nest, zoomed on the same sniper', () => eye(P.P.cyanMid.eye, P.P.amberWall.head, P.P.cyanMid.up, ZFOV)],
  ['ENEMY 4X', 'the amber keep, zoomed on the cyan centre nest', () => eye(P.P.amberWall.eye, P.P.cyanMid.head, P.P.amberWall.up, ZFOV)],
  ['WING', 'out on the wing, looking where you would jump', () => eye(P.P.cyanWing.eye, P.launchTo, P.P.cyanWing.up)],
]
let view = 0
const viewsEl = document.getElementById('views')
const btns = VIEWS.map(([name], i) => {
  const b = document.createElement('button')
  b.innerHTML = `<kbd>${(i + 1) % 10}</kbd>${name}`
  b.onclick = () => setView(i)
  viewsEl.append(b)
  return b
})
function setView(i) {
  view = i
  btns.forEach((b, j) => b.classList.toggle('on', j === i))
  VIEWS[i][2]()
  document.getElementById('caption').textContent = VIEWS[i][1]
  // Halos find a body in the overview, and the lines show who sees whom;
  // through a pilot's eyes the halos triple a body and a line is a stray stroke.
  for (const h of halos) h.visible = mode === 'orbit' && i < 3
  for (const l of lines) l.visible = mode === 'orbit'
}
addEventListener('keydown', e => {
  const i = e.key === '0' ? 9 : +e.key - 1
  if (i >= 0 && i < VIEWS.length) setView(i)
})

let drag = null
renderer.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId) })
addEventListener('pointerup', () => { drag = null })
addEventListener('pointermove', e => {
  if (!drag) return
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y
  drag = { x: e.clientX, y: e.clientY }
  if (mode === 'orbit') {
    orbit.theta -= dx * 0.005
    orbit.phi = THREE.MathUtils.clamp(orbit.phi - dy * 0.005, 0.05, Math.PI - 0.05)
    placeOrbit()
  } else {
    const k = 0.0035 * camera.fov / FOV
    camera.rotateOnWorldAxis(camera.up, -dx * k)
    camera.rotateX(-dy * k)
  }
})
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault()
  if (mode === 'orbit') { orbit.r *= Math.pow(1.0015, e.deltaY); placeOrbit() }
  else { camera.fov = THREE.MathUtils.clamp(camera.fov * Math.pow(1.001, e.deltaY), 8, 100); camera.updateProjectionMatrix() }
}, { passive: false })

// --- sliders -------------------------------------------------------------------
const el = id => document.getElementById(id)
const sliders = { len: [el('len'), v => `${v} m`], wid: [el('wid'), v => `${v} m`], sill: [el('sill'), v => `${(+v).toFixed(1)} m`], rise: [el('rise'), v => `${(+v).toFixed(1)} m`] }
function rebuild() {
  for (const [id, [input, fmt]] of Object.entries(sliders)) el(id + 'v').textContent = fmt(input.value)
  P = build(+sliders.len[0].value, +sliders.wid[0].value, +sliders.sill[0].value, +sliders.rise[0].value)
  setView(view)
}
for (const [input] of Object.values(sliders)) input.oninput = rebuild
// ?len=&wid=&sill=&rise=&view= so a screenshot can name its own setup.
const q = new URLSearchParams(location.search)
for (const [id, [input]] of Object.entries(sliders)) if (q.has(id)) input.value = q.get(id)
view = Math.max(0, Math.min(VIEWS.length - 1, (+q.get('view') || 1) - 1))
rebuild()

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
})
const _p = new THREE.Vector3()
renderer.setAnimationLoop(() => {
  renderer.render(scene, camera)
  for (const { el, pos } of tags) {
    _p.copy(pos).project(camera)
    const show = _p.z < 1 && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1
    el.style.display = show ? '' : 'none'
    if (show) el.style.left = `${(_p.x + 1) / 2 * innerWidth}px`, el.style.top = `${(1 - _p.y) / 2 * innerHeight}px`
  }
})
window.SKETCH = { setView, rebuild, camera, views: VIEWS.map(v => v[0]) }
