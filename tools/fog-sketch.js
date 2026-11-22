// FOG sketch: a small room of cubes in a mist you cannot see past the next
// block through. See fog-sketch.html.
//
// The cubes sit on a jittered lattice, lined up with the walls like Blocks, so
// in every direction the next block is about one spacing off and the one past
// it two: the mist is then set by one number, and "you see the next block and
// not the one behind it" is a check, not a hope. The fog is the game's own
// (three's Fog / FogExp2, by depth from the camera), and the third-person
// camera rides 6 m behind the body, so the mist starts counting before you do.
import { THREE, sketch, G, V, CYAN, AMBER, mulberry32, ZFOV, px, mats, fmt, clamp } from './sketch-kit.js'

const TONES = { dark: 0x141c27, pale: 0x5c6773 }

/** The fog, and how much of a thing x metres from the camera still shows. */
function mist(curve, sight, color) {
  if (curve === 'mist') {
    // 95% gone at `sight`: exp(-(d x)^2) = 0.05.
    const d = Math.sqrt(Math.log(20)) / sight
    return { fog: new THREE.FogExp2(color, d), vis: x => Math.exp(-((d * x) ** 2)) }
  }
  const near = 0.3 * sight
  return { fog: new THREE.Fog(color, near, sight), vis: x => clamp((sight - x) / (sight - near), 0, 1) }
}
/** The x at which vis(x) falls to `to` (it only ever falls). */
function reach(vis, to) {
  let lo = 0, hi = 500
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (vis(m) > to) lo = m; else hi = m }
  return lo
}
const boxDist = (p, c, h) => V(Math.max(0, Math.abs(p.x - c.x) - h), Math.max(0, Math.abs(p.y - c.y) - h), Math.max(0, Math.abs(p.z - c.z) - h)).length()
const pct = v => `${Math.round(v * 100)}%`

function build(p, k) {
  const S = p.room, H = S / 2, n = p.grid, sp = S / n
  const rng = mulberry32(p.seed * 2654435761)
  const g = k.group
  g.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a2230, 1.0))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5)
  sun.position.set(0.6, 1, 0.35)
  g.add(sun)

  k.room(g, V(-H, -H, -H), V(H, H, H), mats.grid())

  // The gates: the panel fades like anything else, but its glow does not
  // (fog: false), so a warm or cold smear in the mist is always a compass.
  for (const s of [-1, 1]) {
    const color = s < 0 ? CYAN : AMBER
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(0.34 * S, 0.2 * S),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }))
    gate.position.set(0, 0, s * (H - 0.2))
    g.add(gate)
    k.glow(g, V(0, 0, s * (H - 1)), 0.7 * S, color)
    const lamp = new THREE.PointLight(color, 600, 0.8 * S)
    lamp.position.set(0, 0, s * (H - 5))
    g.add(lamp)
    k.tag(s < 0 ? 'CYAN GATE' : 'AMBER GATE', V(0, 0.16 * S, s * H), color)
  }

  // The lattice.
  const cubes = []
  const mid = i => (i - (n - 1) / 2) * sp
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let l = 0; l < n; l++) {
    const h = (p.size / 2) * (0.8 + 0.4 * rng())
    const jit = () => (rng() * 2 - 1) * 0.12 * sp
    const lim = H - h - 5
    const c = V(clamp(mid(i) + jit(), -lim, lim), clamp(mid(j) + jit(), -lim, lim), clamp(mid(l) + jit(), -lim, lim))
    const mesh = k.cube(g, c, h)
    cubes.push({ c, h, i, j, l, mesh })
  }
  const at = (i, j, l) => cubes[(i * n + j) * n + l]

  // Who is where. You are on top of the block in front of the cyan gate's
  // middle, at its far edge, looking down the room: the next block (B) ahead,
  // the one past it (C) behind that.
  const m = Math.floor((n - 1) / 2), up = V(0, 1, 0)
  const A = at(m, m, 0), B = at(m, m, 1), C = n > 2 ? at(m, m, 2) : null
  const top = (cb, dx, dz) => ({ feet: V(cb.c.x + dx * cb.h, cb.c.y + cb.h, cb.c.z + dz * cb.h), up })
  const you = k.pilot(g, top(A, -0.4, 0.55), CYAN)
  const nextOne = k.pilot(g, top(B, 0.35, 0.1), AMBER)
  const pastIt = C ? k.pilot(g, top(C, -0.3, -0.2), AMBER) : null
  // One who has just fired: on a block up and to the side, on the face toward
  // you. Their tracer and tag are not fogged (they are not in the game either).
  const D = at(Math.min(n - 1, m + 1), Math.min(n - 1, m + 1), Math.min(n - 1, 1))
  const toYou = you.centre.clone().sub(D.c)
  const ax = ['x', 'y', 'z'].reduce((a, b) => (Math.abs(toYou[b]) > Math.abs(toYou[a]) ? b : a))
  const fn = V(); fn[ax] = Math.sign(toYou[ax])
  const firer = k.pilot(g, { feet: D.c.clone().addScaledVector(fn, D.h), up: fn }, AMBER)
  const miss = you.centre.clone().add(V(1.6, 0.7, 2.5))
  k.line(g, firer.centre, firer.centre.clone().lerp(miss, 0.92), 0xfff1dc, { solid: true })
  k.glow(g, firer.centre.clone().addScaledVector(toYou.clone().normalize(), 0.8), 2.2, 0xffd9a0)
  k.tag('AMBER', firer.head.clone().addScaledVector(fn, 1.2), AMBER, true)
  k.line(g, you.head, nextOne.head, 0xff5478)
  if (pastIt) k.line(g, you.head, pastIt.head, 0xff5478)

  // --- numbers ---
  const color = TONES[p.tone]
  const { fog, vis } = mist(p.curve, p.sight, color)
  const camAt = k.thirdFrom(you.feet, up, V(0, 0, 1))
  const dB = boxDist(camAt, B.c, B.h), dC = C ? boxDist(camAt, C.c, C.h) : NaN
  // Face to face between lattice neighbours, along each axis.
  const gaps = []
  for (const a of cubes) for (const b of cubes) {
    const d = Math.abs(a.i - b.i) + Math.abs(a.j - b.j) + Math.abs(a.l - b.l)
    if (d !== 1 || a.mesh.id > b.mesh.id) continue
    const axis = a.i !== b.i ? 'x' : a.j !== b.j ? 'y' : 'z'
    gaps.push(Math.abs(a.c[axis] - b.c[axis]) - a.h - b.h)
  }
  const meanGap = gaps.reduce((s, x) => s + x, 0) / Math.max(1, gaps.length)
  const reads = reach(vis, 0.4)
  const wall = Math.min(...cubes.map(cb => H - Math.max(Math.abs(cb.c.x), Math.abs(cb.c.y), Math.abs(cb.c.z)) - cb.h))
  const inSight = cubes.filter(cb => boxDist(V(), cb.c, cb.h) < reads).length
  const stats = [
    ['room · cubes', `${S} m · ${cubes.length}`],
    ['spacing · gap', `${fmt(sp)} · ${fmt(meanGap)} m`, Math.min(...gaps) < 5 ? 'warn' : ''],
    ['hop a gap', `${fmt(meanGap / G.jump, 1)} s`],
    ['next block, from camera', `${fmt(dB)} m · ${pct(vis(dB))} left`, vis(dB) < 0.35 ? 'warn' : 'good'],
    ['the block behind it', C ? `${fmt(dC)} m · ${pct(vis(dC))} left` : '–', C && vis(dC) > 0.2 ? 'warn' : 'good'],
    ['a body reads to', `${fmt(reads)} m from camera`],
    ['…past your body', `${fmt(reads - G.camBack)} m · zoomed ${fmt(reads)}`],
    ['first sight → on you', `${fmt(reads / G.jump, 1)} s jump · AR kills in ${G.arKill}`],
    ['blocks in reach of the middle', `${inSight} of ${cubes.length}`],
    ['outer block to wall', `${fmt(wall)} m`],
    ['a body at reach, 4x', `${fmt(px(reads, G.zoom))} px`],
  ]
  const over = at(Math.min(n - 1, m + 1), m, Math.max(0, m - 1))
  return { S, H, cubes, over, you, nextOne, pastIt, firer, A, B, C, D, fog, stats, background: 0x05070c }
}

sketch({
  title: 'FOG · SKETCH',
  sliders: [
    { id: 'room', label: 'room', min: 56, max: 120, step: 2, value: 76, fmt: v => `${v} m` },
    { id: 'grid', label: 'grid', min: 2, max: 4, step: 1, value: 3, fmt: v => `${v}³` },
    { id: 'size', label: 'cubes', min: 6, max: 16, step: 1, value: 10, fmt: v => `${v} m` },
    { id: 'sight', label: 'sight', min: 12, max: 90, step: 1, value: 54, fmt: v => `${v} m` },
    { id: 'seed', label: 'seed', min: 1, max: 32, step: 1, value: 1 },
  ],
  toggles: [
    { id: 'curve', label: 'fog', options: ['mist', 'wall'], value: 'mist' },
    { id: 'tone', label: 'tone', options: ['dark', 'pale'], value: 'pale' },
  ],
  views: [
    { name: 'OVERVIEW', caption: 'the room, no fog', go: (P, c) => c.orbit(45, { target: V(), r: P.S * 2.1, theta: 0.6, phi: 1.0 }) },
    { name: 'CLEAR', caption: 'your view with the fog off', halos: false,
      go: (P, c) => c.third(P.you.feet, P.you.up, V(0, 0, 1), P.nextOne.centre) },
    { name: 'YOUR VIEW', caption: 'your view: the next block, and nothing past it', fog: true,
      go: (P, c) => c.third(P.you.feet, P.you.up, V(0, 0, 1), P.nextOne.centre) },
    { name: 'ZOOM 4X', caption: 'sniper zoom down the same line: the eye is 6 m nearer, that is all', fog: true,
      go: (P, c) => c.eye(P.you.eye, P.pastIt?.head ?? P.nextOne.head, P.you.up, ZFOV) },
    { name: 'FIRED', caption: 'one who just fired: the tracer and tag show through, the body does not', fog: true,
      go: (P, c) => c.third(P.you.feet, P.you.up, P.firer.centre.clone().sub(P.you.centre), P.firer.centre) },
    { name: 'GATE', caption: 'the far gate: its glow comes through, so it is the compass', fog: true,
      go: (P, c) => {
        const M = P.over
        c.third(V(M.c.x - 0.3 * M.h, M.c.y + M.h, M.c.z + 0.2 * M.h), V(0, 1, 0), V(0, 0, 1), V(0, 0, P.H))
      } },
    { name: 'SIDE', caption: 'the lattice from the side, no fog', go: (P, c) => c.orbit(16, { target: V(), r: P.S * 4.2, theta: Math.PI / 2, phi: Math.PI / 2 - 0.0001 }) },
  ],
  build,
})
