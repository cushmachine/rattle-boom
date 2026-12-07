// Trailer v5's rendered takes (tools/trailer/v5.md): four empty-map flyovers,
// the two team line-ups and the end card. Writes one plan per map next to this
// file, each take carrying its place on the timeline (T) and its folder (dir)
// so edit.mjs can cut takes from several plans together.
//
//   node tools/trailer/v5/plans.mjs [scale]       scale 1 to iterate on stills; 2 (default) renders 4K down to 1080p
//   node tools/trailer/shoot.mjs stills tools/trailer/v5/deep.json lineup-cyan
//   node tools/trailer/shoot.mjs takes  tools/trailer/v5/deep.json
//
// A camera is written here as a function of time and sampled into SHOTS.path
// points with easing off: the spline through dense samples is the function, so
// each move gets its own speed profile, look and roll (baked into `ups`).
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SCALE = +(process.argv[2] ?? 2)
const OUT = join(homedir(), 'Movies', 'Rattle Boom', 'trailer-v5', 'shots')
const FPS = 60

// ------------------------------------------------------------------ vectors
const add = (...vs) => vs.reduce((a, b) => a.map((x, i) => x + b[i]))
const sub = (a, b) => a.map((x, i) => x - b[i])
const mul = (a, k) => a.map(x => x * k)
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = a => mul(a, 1 / Math.hypot(...a))
const lerp = (a, b, k) => typeof a === 'number' ? a + (b - a) * k : a.map((x, i) => x + (b[i] - x) * k)
const clamp01 = x => Math.min(1, Math.max(0, x))
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x) }
const r3 = a => a.map(x => Math.round(x * 1000) / 1000)
const rad = d => d * Math.PI / 180
/** Point at distance r, azimuth az (deg, +x toward +z) and elevation el (deg) round c. */
const sph = (c, r, az, el) => add(c, mul([Math.cos(rad(el)) * Math.cos(rad(az)), Math.sin(rad(el)), Math.cos(rad(el)) * Math.sin(rad(az))], r))

// DEEP's sky (src/world.js SUN, PLANET, NEBULA): what a line-up is framed against.
const PLANET = norm([-0.25, -0.92, 0.3]), NEBULA = norm([1, 0.25, 0.15])

/**
 * A camera track: c(t) gives { pos, look, up?, roll? (deg) } for t in seconds;
 * sampled every 1/30 s into a path with no easing. Roll turns the up about the
 * line of sight, positive tipping the top of the frame to the right.
 */
function track(dur, c, { fov } = {}) {
  const n = Math.max(2, Math.round(dur * 30)), points = [], looks = [], ups = []
  for (let i = 0; i <= n; i++) {
    const { pos, look, up = [0, 1, 0], roll = 0 } = c(i / n * dur)
    const f = norm(sub(look, pos)), u = norm(sub(up, mul(f, dot(up, f)))), right = cross(f, u)
    points.push(r3(pos)); looks.push(r3(look)); ups.push(r3(add(mul(u, Math.cos(rad(roll))), mul(right, Math.sin(rad(roll))))))
  }
  return { type: 'path', dur, ease: false, points, looks, ups, ...(fov ? { fov } : {}) }
}

/** Distance travelled by t under a speed curve v(t), by the midpoint rule. */
const travelled = (v, t) => { const h = 1 / 240; let s = 0; for (let x = 0; x < t; x += h) s += v(Math.min(t, x + h / 2)) * Math.min(h, t - x); return s }

// The flyovers start at sim frame 1, as they were shot (any `at` frames the same
// now that cine clears the start screen's view offset every frame).
const plan = (map, takes, extra = {}) => {
  const out = join(OUT, map)
  return { seed: 7, map, out, scale: SCALE, cast: { count: 0 }, ...extra, takes: takes.map(t => ({ dir: out, preroll: 0, ...t })) }
}
/** Output frames to look at while iterating: first, quarters, last. */
const quarters = n => [0, Math.round(n / 4), Math.round(n / 2), Math.round(3 * n / 4), n - 1]

// ------------------------------------------------------------------ 1 LATTICE
// From outside, a slow approach on the girder web with the nebula behind it,
// both gates hanging off its ends. High three-quarter view from -x, +z: the
// nebula is at +x, and from here neither gate lamp's hot spot faces the lens.
const lattice = plan('lattice', [{
  name: 'lattice', T: 0, at: 1, frames: 169, stills: quarters(169),
  shot: track(169 / FPS, t => {
    const k = t / (169 / FPS), e = 0.65 * k + 0.35 * (1 - (1 - k) * (1 - k)) // steady, easing a little at the end
    return { pos: sph([0, 0, 0], lerp(300, 236, e), lerp(171, 165, e), lerp(39, 36, e)), look: [0, 1, 0], roll: lerp(5, 1.5, e) }
  }, { fov: 40 }),
}])

// ------------------------------------------------------------------ 2 BLOCKS
// Inside: a slow drift forward into the gap between two cubes (cine.where's
// 0 and 3, 10 m apart) with the amber gate beyond, rolling as it goes.
const blocks = plan('blocks', [{
  name: 'blocks', T: 2.8125, at: 1, frames: 169, stills: quarters(169),
  shot: track(169 / FPS, t => {
    const k = t / (169 / FPS)
    return {
      pos: lerp([-7, 7.5, -38], [-9.5, 3.5, -13], k),
      look: lerp([-8, 3, 30], [-7, 0, 40], k),
      roll: lerp(-8, 16, k),
    }
  }, { fov: 58 }),
}])

// ------------------------------------------------------------------ 3 TORUS
// From outside, approaching the ring's near side and the window band in its
// floor (the near walls face in and drop away, so the tube reads as a cutaway),
// the nebula behind.
const torus = plan('torus', [{
  name: 'torus', T: 5.625, at: 1, frames: 168, stills: quarters(168),
  shot: track(168 / FPS, t => {
    const k = t / (168 / FPS), e = 1 - Math.pow(1 - k, 1.6)
    return { pos: lerp([-152, 58, -78], [-102, 27, -33], e), look: lerp([-22, -2, -2], [-50, -1, -6], e), roll: lerp(-3, 2, e) }
  }, { fov: 46 }),
}])

// ------------------------------------------------------------------ 4 LANE
// First person down the corridor, then a whip to the cube going by low on the
// right (-x, looking down +z), held on it as it passes. Two paths on one
// travel, blended: the second starts where the first is, so only the look moves.
const LANE_CUBE = [-12, -10.5, -33.75]
const laneV = t => t < 1.5 ? 21 : lerp(21, 9, smooth((t - 1.5) / 1.3)) // m/s: on at speed, slowing as it tracks
const laneAt = t => [-2, -1.5, -74 + travelled(laneV, t)]
const LANE_DUR = 169 / FPS, WHIP = 1.15, WHIP_BLEND = 0.32
const lane = plan('lane', [{
  name: 'lane', T: 8.4375, at: 1, frames: 169, stills: [0, 60, 72, 82, 92, 110, 140, 168],
  shot: { type: 'seq', parts: [
    { at: 0, shot: track(LANE_DUR, t => ({ pos: laneAt(t), look: add(laneAt(t), [-0.3, -0.25, 10]), roll: lerp(0, -4, t / LANE_DUR) }), { fov: 60 }) },
    { at: WHIP, blend: WHIP_BLEND, shot: track(LANE_DUR - WHIP, t => ({ pos: laneAt(WHIP + t), look: LANE_CUBE, roll: lerp(-6, -10, t / (LANE_DUR - WHIP)) }), { fov: 58 }) },
  ] },
}])

// ------------------------------------------------------------------ DEEP
// One cast for the line-ups and the card: cyan's trio on cyan's home rock with
// the planet behind them, gold's on gold's home rock with the nebula behind,
// and a seventh, the card's pilot, on a rock of its own (a plan places once,
// for every take). All on their marks, held: nobody fights. Faces found off
// seed 7 (tools/trailer/v5/faces.js).
const ROCK0_PLANET = { c: [3.87, -5.83, -81.26], n: [0.43, -0.65, -0.63], half: 9, sky: PLANET }
const ROCK1_NEBULA = { c: [3.84, 4.21, 68.63], n: [0.43, 0.47, -0.77], half: 9, sky: NEBULA }
const ROCK15_CARD = { c: [-37.18, 17.82, 2.01], n: [0.55, 0.46, -0.7], half: 6.93, sky: NEBULA }

/** A face's own frame: d along it toward the sky we want behind, s across it, n out of it. */
function faceFrame({ c, n, half, sky }) {
  n = norm(n)
  const d = norm(sub(sky, mul(n, dot(sky, n)))), s = cross(n, d)
  return { n, d, half, at: (x, y, z = 0) => add(c, mul(d, x), mul(s, y), mul(n, z)) }
}

const turnIn = (v, axis, deg) => add(mul(v, Math.cos(rad(deg))), mul(cross(axis, v), Math.sin(rad(deg))))

/**
 * Three on a face, near its far edge, facing back along it: a shallow arc
 * open to the camera, the two outer ones a step forward and turned a little
 * in, so circling the middle one never tucks a far one in behind it. `left`,
 * `mid`, `right` as the camera sees them coming in.
 */
function trio(F, [left, mid, right]) {
  const x = F.half - 4.4, face = mul(F.d, -1)
  // Looking along d with n up, screen-left is +s; turning by + swings toward -s.
  return {
    [mid]: { at: r3(F.at(x, 0)), n: r3(F.n), heading: r3(face), pitch: -0.12, hold: true },
    [left]: { at: r3(F.at(x - 0.6, 1.9)), n: r3(F.n), heading: r3(turnIn(face, F.n, 8)), pitch: -0.12, hold: true },
    [right]: { at: r3(F.at(x - 0.6, -1.9)), n: r3(F.n), heading: r3(turnIn(face, F.n, -8)), pitch: -0.12, hold: true },
  }
}

/**
 * The line-up move: skim in low over the face from past its near edge, rush
 * up to the trio, pop up and circle the middle one (`dir` +1 or -1 picks the
 * way round). A path for the skim, a hero round the middle pilot, blended.
 */
const LINEUP = 225 // frames: 3.75 s, two bars
function lineup(F, mid, { dir = 1, settle = LINEUP / FPS } = {}) {
  const xm = F.half - 4.4
  const H = 1.45, BLEND = 0.55 // the hero takes over here
  const skim = t => {
    const k = clamp01(t / (H + BLEND)), e = 1 - Math.pow(1 - k, 2.2) // in at speed, braking into the pop
    const x = lerp(-F.half - 3, xm - 4.6, e)
    const z = 0.45 + 0.5 * smooth((t - 1.0) / 1.0)
    return { pos: F.at(x, dir * lerp(0.9, 0.2, e), z), look: F.at(xm, 0, 1.35), up: F.n, roll: dir * lerp(5, 1, e) }
  }
  const end = settle - H // the hero's last key, in its own seconds
  return { type: 'seq', parts: [
    { at: 0, shot: track(H + BLEND + 0.1, skim, { fov: [64, 56] }) },
    { at: H, blend: BLEND, shot: {
      type: 'hero', subject: mid, up0: r3(F.n), back: r3(mul(F.d, -1)),
      // Past about 40 deg round, the far pilot tucks in behind the middle one.
      theta: [[0, 0], [0.45, dir * 5], [end, dir * 38]],
      dist: [[0, 4.7], [0.6, 4.3], [end, 5]],
      height: [[0, 0.1], [0.7, 0.8], [end, 1.1]], // above the body's centre, 0.9 m off the face
      lookUp: [[0, 0.45], [end, 0.4]],
      roll: [[0, dir * rad(1)], [0.8, 0], [end, 0]],
      fov: [[0, 56], [end, 50]],
    } },
  ] }
}

const CYAN = faceFrame(ROCK0_PLANET), GOLD = faceFrame(ROCK1_NEBULA), CARD = faceFrame(ROCK15_CARD)
const deep = plan('deep', [
  { name: 'lineup-cyan', T: 11.25, at: 60, frames: LINEUP, stills: quarters(LINEUP), shot: lineup(CYAN, 'b0', { dir: 1 }) },
  { name: 'lineup-gold', T: 15, at: 60, frames: LINEUP, stills: [...quarters(LINEUP), 197], shot: lineup(GOLD, 'b3', { dir: -1, settle: 3.3 }) },
  {
    name: 'endcard', T: 33.75, at: 60, frames: 450, stills: [0, 30, 112, 225, 337, 400, 449],
    // v4's card: the title hits on the take's first frame (the score's boom on
    // bar 19's downbeat); the last second goes to black, all black by frame 449.
    title: { line1: 'RATTLE BOOM', line2: 'Browser-based multiplayer null-g shooter', at: 0, fade: 6.48 },
    shot: {
      type: 'hero', subject: 'b6', up0: r3(CARD.n), back: r3(mul(CARD.d, -1)),
      theta: [[0, 18], [7.5, -16]],
      dist: [[0, 6.5], [1.5, 8], [7.5, 27]],
      height: [[0, 1.6], [1.5, 2.4], [7.5, 9.5]],
      lookUp: [[0, 0.35], [7.5, 0.3]],
      fov: [[0, 48], [7.5, 54]],
    },
  },
], {
  cast: {
    count: 7, teams: [0, 0, 0, 1, 1, 1, 0], lamps: false,
    classes: ['assault', 'marksman', 'breacher', 'assault', 'marksman', 'breacher', 'assault'],
  },
  // No halos: held bots never run the brain that sets them (bots.js), and
  // past 8 m cine fades them in, a glow at the feet of every far pilot.
  setup: 'for (const b of cine.bots.values()) b.halo.visible = false',
  place: {
    ...trio(CYAN, ['b1', 'b0', 'b2']), // marksman, assault, breacher
    ...trio(GOLD, ['b5', 'b3', 'b4']), // mirrored: breacher, assault, marksman
    b6: { at: r3(CARD.at(0, 0)), n: r3(CARD.n), heading: r3(mul(CARD.d, -1)), pitch: -0.1, hold: true },
  },
})

for (const p of [lattice, blocks, torus, lane, deep]) {
  writeFileSync(join(here, `${p.map}.json`), JSON.stringify(p, null, 1) + '\n')
  console.log(`${p.map}.json: ${p.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
