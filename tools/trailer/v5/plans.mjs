// Trailer v5's rendered takes (tools/trailer/v5.md): four empty-map flyovers,
// the cyan line-up, the hero moment and the end card. Writes one plan per
// map next to this file (and deep-hero.json, the hero moment's own cast), each
// take carrying its place on the timeline (T) and its folder (dir) so edit.mjs
// can cut takes from several plans together.
//
// Cut B (v5.md, B cut) is derived from the same definitions: play-*-b.json are
// the six gameplay plans with the lite HUD (and 113 frames for the snipe),
// endcard-b.json the shorter end card; cut-b.json is B's own cut plan. They
// render under shots/deep-b, and A's plans and cut.json are written as before.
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
// First person down the corridor, the cube going by low on the right (-x,
// looking down +z). No whip: the head whip is the hero moment's alone. The
// look only drifts a few degrees toward the cube's side as it closes, so it
// stays in frame longer, and the roll leans into that drift.
const LANE_DUR = 169 / FPS
const laneV = t => lerp(21, 16, smooth(t / LANE_DUR)) // m/s: easing off a little
// Sinking a metre toward the cube's side on the way, so it passes closer.
const laneAt = t => { const k = t / LANE_DUR; return [lerp(-2, -3, k), lerp(-1.5, -2.6, k), -74 + travelled(laneV, t)] }
const lane = plan('lane', [{
  name: 'lane', T: 8.4375, at: 1, frames: 169, stills: [0, 42, 84, 106, 126, 147, 168],
  shot: track(LANE_DUR, t => {
    const e = smooth(t / LANE_DUR)
    return { pos: laneAt(t), look: add(laneAt(t), lerp([-0.3, -0.25, 10], [-1.4, -1.3, 10], e)), roll: lerp(0, 6, e) }
  }, { fov: 60 }),
}])

// ------------------------------------------------------------------ DEEP
// One cast for the line-up and the card: cyan's trio on cyan's home rock with
// the planet behind them, and a seventh, the card's pilot, on a rock of its own
// (a plan places once, for every take). Gold's trio is still held on gold's
// home rock, out of shot, so nobody fights or wanders into frame. Faces found
// off seed 7 (tools/trailer/v5/faces.js).
const ROCK0_PLANET = { c: [3.87, -5.83, -81.26], n: [0.43, -0.65, -0.63], half: 9, sky: PLANET }
const ROCK1_NEBULA = { c: [3.84, 4.21, 68.63], n: [0.43, 0.47, -0.77], half: 9, sky: NEBULA }
const ROCK15_CARD = { c: [-37.18, 17.82, 2.01], n: [0.55, 0.46, -0.7], half: 6.93, sky: NEBULA }

/** A face's own frame: d along it toward the sky we want behind, s across it, n out of it. */
function faceFrame({ c, n, half, sky }) {
  n = norm(n)
  const d = norm(sub(sky, mul(n, dot(sky, n)))), s = cross(n, d)
  return { n, d, s, half, at: (x, y, z = 0) => add(c, mul(d, x), mul(s, y), mul(n, z)) }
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
 * up to the trio, pop up and circle the middle one, settling before the break.
 * A path for the skim, a hero round the middle pilot, blended.
 */
const LINEUP = 225 // frames: 3.75 s, two bars
function lineup(F, mid) {
  const xm = F.half - 4.4
  const H = 1.45, BLEND = 0.55 // the hero takes over here
  const skim = t => {
    const k = clamp01(t / (H + BLEND)), e = 1 - Math.pow(1 - k, 2.2) // in at speed, braking into the pop
    const x = lerp(-F.half - 3, xm - 4.6, e)
    const z = 0.45 + 0.5 * smooth((t - 1.0) / 1.0)
    return { pos: F.at(x, lerp(0.9, 0.2, e), z), look: F.at(xm, 0, 1.35), up: F.n, roll: lerp(5, 1, e) }
  }
  const end = 3.3 - H // the hero's last key, in its own seconds: the camera comes to rest for the break, the take's last beat
  return { type: 'seq', parts: [
    { at: 0, shot: track(H + BLEND + 0.1, skim, { fov: [64, 56] }) },
    { at: H, blend: BLEND, shot: {
      type: 'hero', subject: mid, up0: r3(F.n), back: r3(mul(F.d, -1)),
      // Past about 40 deg round, the far pilot tucks in behind the middle one.
      theta: [[0, 0], [0.45, 5], [end, 38]],
      dist: [[0, 4.7], [0.6, 4.3], [end, 5]],
      height: [[0, 0.1], [0.7, 0.8], [end, 1.1]], // above the body's centre, 0.9 m off the face
      lookUp: [[0, 0.45], [end, 0.4]],
      roll: [[0, rad(1)], [0.8, 0], [end, 0]],
      fov: [[0, 56], [end, 50]],
    } },
  ] }
}

const CYAN = faceFrame(ROCK0_PLANET), GOLD = faceFrame(ROCK1_NEBULA), CARD = faceFrame(ROCK15_CARD)
const deep = plan('deep', [
  { name: 'lineup-cyan', T: 11.25, at: 60, frames: LINEUP, stills: [...quarters(LINEUP), 197], shot: lineup(CYAN, 'b0') },
  {
    name: 'endcard', T: 30, at: 60, frames: 450, stills: [0, 30, 112, 225, 337, 400, 449],
    // v4's card: the title hits on the take's first frame (the score's boom on
    // bar 17's downbeat); the last second goes to black, all black by frame 449.
    title: { line1: 'RATTLE BOOM', line2: 'Browser-based multiplayer null-g shooter', line3: 'Play free \u2014 rattleboom.com', at: 0, fade: 6.48 },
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

// ------------------------------------------------------------------ 13 HERO
// Behind a cyan pilot's eyes, flying through the field: a cyan Breacher comes
// past close in front of the lens, the head whips after him on bar 15 beat 3,
// and he lands behind a gold Marksman looking out at the nebula, creeps in and
// shotguns him on bar 16 beat 2 (28.59 s), in slow motion. The Breacher is the pilot
// (cine.fly: the game's own jump, roll, aim and trigger); the Marksman is held
// on his mark. Its own plan, as its cast is not the line-ups'.
const HERO = 225, WHIP_I = 56, BLAST_I = 141 // output frames: 0.9375 s and 2.34375 s in
const RT = 1000 / FPS
// Virtual ms per output frame (shoot.mjs msAt): full speed into the landing, then down to 0.22.
const HERO_SPEED = [[0, RT], [70, RT], [94, RT * 0.4], [114, RT * 0.22], [150, RT * 0.22], [HERO, RT * 0.4]]
const msAt = (r, i) => {
  let k = r.length - 1
  while (k > 0 && r[k][0] > i) k--
  const [f0, m0] = r[k], [f1, m1] = r[Math.min(r.length - 1, k + 1)]
  return m0 + (m1 - m0) * (f1 > f0 ? clamp01((i - f0) / (f1 - f0)) : 0)
}
/** Sim seconds into the take by the end of each output frame. */
const heroT = []
for (let i = 0, t = 0; i < HERO; i++) heroT.push(t += msAt(HERO_SPEED, i) / 1000)
// A seq part that takes over on output frame i starts its clock there: its t = 0 is this.
const before = i => heroT[i - 1]
const tBlast = heroT[BLAST_I], HERO_DUR = heroT[HERO - 1]

const ROCK16_NEBULA = { c: [5.77, 22.12, -46.43], n: [0.55, -0.34, -0.76], half: 5.33, sky: NEBULA }
const HF = faceFrame(ROCK16_NEBULA)
const BODY = 0.9 // a body's centre off its face (CFG.playerRadius)
const SNIPER = HF.at(HF.half - 1.8, 0) // 1.8 m in from the edge he looks out over
const LAND = HF.at(HF.half - 4.2, 0) // 2.4 m behind him
// On cyan's home rock, where an approach from straight behind him, about
// 38 deg down onto the face, meets it traced back from LAND: clear all the way.
const LAUNCH = { at: [-1.74, 7.51, -70.22], n: [-0.43, 0.65, 0.63] }
const LUNGE = 14 * 1.25 // m/s: jumpSpeed x lungeBoost, the Breacher's passive
const from = add(LAUNCH.at, mul(norm(LAUNCH.n), BODY)), line = norm(sub(LAND, from))

// The lens. On PASS_I he is PASS_AHEAD m in front of it, PASS_BEFORE m short
// of LAND; at the blast it is 7 m from the pair, round on the sniper's right
// and a little behind, 20 deg above the face, the planet beyond them. It flies
// straight between the two at one speed and brakes after the blast. Before
// the whip it looks 75 deg off his motion as the lens sees it, so he crosses
// the frame in front of it.
const PASS_I = 50, PASS_AHEAD = 1.6, PASS_BEFORE = 10
const passAt = add(LAND, mul(line, -PASS_BEFORE))
const MIDDLE = add(lerp(LAND, SNIPER, 0.5), mul(HF.n, BODY))
const blastLens = add(MIDDLE, mul(add(mul(add(mul(HF.d, -Math.cos(rad(75))), mul(HF.s, -Math.sin(rad(75)))), Math.cos(rad(20))), mul(HF.n, Math.sin(rad(20)))), 7))
const tPass = heroT[PASS_I]
let look0 = line, lens0, lensDir, lensV
for (let k = 0; k < 20; k++) { // the pass point moves with the look: settle the two together
  lens0 = add(passAt, mul(look0, -PASS_AHEAD))
  lensDir = norm(sub(blastLens, lens0)); lensV = Math.hypot(...sub(blastLens, lens0)) / (tBlast - tPass)
  const rel = norm(sub(mul(line, LUNGE), mul(lensDir, lensV))) // his motion as the lens sees it
  look0 = norm(add(mul(rel, Math.cos(rad(75))), mul(norm(cross(rel, HF.n)), Math.sin(rad(75)))))
}
const braked = x => x - 0.5 * Math.min(x, 0.5) ** 2 - 0.5 * Math.max(0, x - 0.5) // to half speed over half a second
const lensAt = t => add(lens0, mul(lensDir, lensV * (t <= tBlast ? t - tPass : tBlast - tPass + braked(t - tBlast))))
// From just before the landing (his snap onto the face stays out of the
// lens), a fixed look between the two, drifting after the kill toward where
// the body goes, so the tumble is still in frame at the cut.
const LOOK_I = 76
const LOOK_A = add(lerp(LAND, SNIPER, 0.55), mul(HF.n, BODY + 0.2))
const LOOK_B = add(SNIPER, mul(HF.d, 1.2), mul(HF.n, BODY + 0.4))
const heroLook = t => lerp(LOOK_A, LOOK_B, smooth((t - tBlast) / (HERO_DUR - tBlast)))

// The Breacher's input, in pilot frames: sim time since setup at 60 a second,
// counting open's two deploy steps. Inputs act on the next step.
const HERO_AT = 150
const pf = t => 2 + HERO_AT + t * FPS
const pfPass = pf(tPass), pfLand = pfPass + PASS_BEFORE / LUNGE * FPS
const LEAP = Math.round(pfPass - Math.hypot(...sub(passAt, from)) / LUNGE * FPS - 10.6) // SPACE, then the 0.16 s crouch
const FIRE = +((pf(heroT[BLAST_I - 1]) + pf(tBlast)) / 2).toFixed(3) // the trigger falls in frame BLAST_I's step
const r2 = x => Math.round(x * 100) / 100
const hero = plan('deep', [{
  name: 'hero', T: 26.25, at: HERO_AT, frames: HERO, speed: HERO_SPEED, sfxFocus: ['me', 'b0'], watch: ['me', 'b0'],
  stills: [0, 44, 50, 56, 62, 68, 74, 82, 96, 110, 125, 138, 140, 141, 144, 152, 170, 195, 224],
  shot: { type: 'seq', parts: [
    { at: 0, shot: track(HERO_DUR, t => ({ pos: lensAt(t), look: add(lensAt(t), mul(look0, 10)), up: HF.n }), { fov: 70 }) },
    { at: WHIP_I / FPS, blend: 0.3, shot: {
      ...track(HERO_DUR - before(WHIP_I), t => ({ pos: lensAt(before(WHIP_I) + t), look: LAND, up: HF.n }), { fov: [62, 28] }), look: 'me', lookUp: 0.3,
    } },
    { at: LOOK_I / FPS, blend: 0.6, shot: track(HERO_DUR - before(LOOK_I), t => ({ pos: lensAt(before(LOOK_I) + t), look: heroLook(before(LOOK_I) + t), up: HF.n }), { fov: 28 }) },
  ] },
}], {
  cast: { count: 1, teams: [1], classes: ['marksman'], lamps: false },
  // No halo, and none of your own body's lights (main.js lamp and rim, found
  // by colour): the Breacher is a teammate seen from somebody else's eyes.
  // Then the effects tuned to flash for an instant of real time, which slow
  // motion stretches into glowing bars: the blast's pellet streaks stack on
  // one line at close range and its muzzle sprite blooms, so half their life
  // and less light.
  setup: `
    for (const b of cine.bots.values()) b.halo.visible = false
    for (const o of BR.scene.children) if (o.isPointLight && [0xdce8ff, 0x5fd5ff].includes(o.color.getHex())) o.color.setRGB(0, 0, 0)
    const cb = BR.combat, streak = cb._streak.bind(cb), flash = cb._flash.bind(cb)
    cb._streak = (from, to, look) => streak(from, to, look && { ...look, alpha: look.alpha * 0.4, life: look.life * 0.5 })
    cb._flash = (at, w) => { flash(at, w); const f = cb.flashes[cb.nextFlash]; f.life = f.max *= 0.5; f.sp.material.color.multiplyScalar(0.5) }
  `,
  pilot: { cls: 'breacher', team: 0, program: [
    { f: [LEAP, LEAP + 1], leap: r3(LAND) },
    // He leaves a face that looks back at this one: roll his feet round to it.
    { f: [LEAP + 12, LEAP + 74], keys: ['KeyE'] },
    // In flight the body is the aim: turn it onto the sniper, and land on him.
    { f: [r2(pfPass - 3), FIRE + 3], aim: { at: 'b0', rate: 2.5 } },
    { f: [r2(pfLand + 3), FIRE], keys: ['KeyW'] }, // creep in
    { f: [FIRE, FIRE + 1], fire: true },
  ] },
  place: {
    me: { at: LAUNCH.at, n: LAUNCH.n, heading: r3(line), pitch: 0 },
    b0: { at: r3(SNIPER), n: r3(HF.n), heading: r3(HF.d), pitch: 0, hold: true },
  },
})

// ------------------------------------------------------------------ 6-11 GAMEPLAY
// Six one-bar cuts on DEEP standing in for Charles's own footage: each through
// the pilot's own eyes, the game's camera and the game's own HUD (cine.fly,
// SHOTS.gamecam 'me', take.gamehud), played through the game's input by a
// script that handles the mouse like a hand (cine.js drive: eased, a touch of
// overshoot, a tremor). Each is its own plan, as its cast and marks are its
// own. A key moment lands on the bar's third beat, output frame 56.
const PLAY_FRAMES = [113, 112, 113, 112, 113, 112]
const BEAT3 = 56
/** The pilot's (or a puppet's) program frame whose input is drawn on output frame i of a take that starts at `at`. */
const pin = (at, i) => at + 3 + i
const playPlan = (k, name, { at, cls, team = 0, body = false, program, cast, place, puppets, setup, stills, cfg }) => ({
  seed: 7, map: 'deep', out: join(OUT, 'deep'), scale: SCALE, cast, setup, place, puppets,
  pilot: { cls, team, body, program },
  takes: [{
    name, T: 15 + k * 1.875, at, frames: PLAY_FRAMES[k], dir: join(OUT, 'deep'), gamehud: true, cfg,
    shot: { type: 'gamecam', subject: 'me' }, stills: stills ?? [0, 28, BEAT3, 84, PLAY_FRAMES[k] - 1],
  }],
})
/** Eight in the fight, four a side, classes mixed; marks and puppets come off these. */
const FIGHT = { count: 8, teams: [0, 1, 0, 1, 0, 1, 0, 1], classes: ['assault', 'assault', 'marksman', 'marksman', 'breacher', 'breacher', 'assault', 'marksman'] }

// --- the sniper: scoped on a gold pilot crossing a lit face of rock 3, 52 m
// off, the planet behind him; the crosshair comes onto his head, a hair past
// it and back, and the round goes on the third beat. Then out of the scope.
const SNIPE_AT = 600
const SNIPE_P = { c: [43.3, -4.11, 16.32], n: [0.54, 0.04, -0.84], half: 5.15 } // rock 35, in the sun
const SNIPE_Q = { c: [27.42, -34.52, 16.06], n: [0.13, -0.22, -0.97], half: 4.21 } // rock 3, 34 m off, the planet beyond
const along = (F, to) => { const v = sub(to, F.c); return norm(sub(v, mul(F.n, dot(v, F.n)))) } // across a face toward a point
const SNIPE_ME = add(SNIPE_P.c, mul(along(SNIPE_P, SNIPE_Q.c), SNIPE_P.half - 1.2))
const SNIPE_ACROSS = norm(cross(SNIPE_Q.n, sub(SNIPE_Q.c, SNIPE_ME))) // across his line of sight, along his face
const snipe = playPlan(1, 'play-snipe', {
  at: SNIPE_AT, stills: [0, 30, 50, 56, 58, 62, 70, 84, 95, 111], cls: 'marksman', cast: FIGHT,
  place: {
    me: { at: r3(SNIPE_ME), n: SNIPE_P.n, heading: r3(sub(SNIPE_Q.c, SNIPE_ME)), pitch: -0.2 },
    b3: { at: r3(add(SNIPE_Q.c, mul(SNIPE_ACROSS, -3.5))), n: SNIPE_Q.n, heading: r3(SNIPE_ACROSS), hold: true },
  },
  // He walks across, stops, and looks round.
  puppets: { b3: [{ f: [pin(SNIPE_AT, -40), pin(SNIPE_AT, 26)], keys: ['KeyW'], walk: true }, { f: [pin(SNIPE_AT, 30), pin(SNIPE_AT, 90)], turn: [0.5, 0.05] }] },
  program: [
    { f: [0, pin(SNIPE_AT, 92)], ads: true, aim: { at: 'b3', head: true, eye: true, k: 90, z: 0.6, rate: 1.2, shake: 0.04, off: [[pin(SNIPE_AT, 0), 1.2, -0.8], [pin(SNIPE_AT, 40), 0, 0]] } },
    { f: [pin(SNIPE_AT, BEAT3), pin(SNIPE_AT, BEAT3 + 1)], fire: true },
  ],
})

// --- Assault fire at a flier: an amber Assault jumps rock 3 to rock 17 across
// the pilot's view, 18 m out with the planet behind, firing back as he goes.
// The first burst trails him, the second is on him: the kill on the third beat.
const FLIER_AT = 900
const FLIER_P = { c: [28.02, -13.22, 32.4], n: [0.45, -0.35, -0.82], half: 3.71 } // rock 5
const FLIER_A = { c: [26.33, -32.7, 24.21], n: [-0.13, 0.22, 0.97] } // rock 3
const FLIER_B = { c: [5.31, -20.55, 39.07], n: [0.47, 0.63, -0.62] } // rock 17
const FLIER_MID = lerp(FLIER_A.c, FLIER_B.c, 0.45)
const FLIER_ME = add(FLIER_P.c, mul(along(FLIER_P, FLIER_MID), 1.2))
const flier = playPlan(3, 'play-flier', {
  at: FLIER_AT, cls: 'assault', body: true, cast: FIGHT, stills: [0, 20, 32, 44, 50, 56, 60, 70, 90, 111],
  place: {
    me: { at: r3(FLIER_ME), n: FLIER_P.n, heading: r3(sub(FLIER_A.c, FLIER_ME)), pitch: 0.1 },
    b1: { at: FLIER_A.c, n: FLIER_A.n, heading: r3(sub(FLIER_B.c, FLIER_A.c)), hold: true },
  },
  puppets: { b1: [
    { f: [pin(FLIER_AT, -12), pin(FLIER_AT, -11)], leap: FLIER_B.c },
    { f: [pin(FLIER_AT, 6), pin(FLIER_AT, 100)], aim: { at: 'me', k: 60, rate: 1.6, off: [[pin(FLIER_AT, 6), 5, 2.5], [pin(FLIER_AT, 36), 0.6, 0.3]] } },
    { f: [pin(FLIER_AT, 22), pin(FLIER_AT, 46)], fire: true },
  ] },
  program: [
    // On him, the first burst trailing wide, then the second walking onto him; and watching him go.
    { f: [pin(FLIER_AT, -30), pin(FLIER_AT, 120)], aim: { at: 'corpse:b1', cam: true, k: 70, z: 0.65, rate: 1.3, shake: 0.12, off: [[pin(FLIER_AT, 0), -6, 2], [pin(FLIER_AT, 20), -4, 1.5], [pin(FLIER_AT, 30), 0, 0]] } },
    { f: [pin(FLIER_AT, 10), pin(FLIER_AT, 24)], fire: true },
    { f: [pin(FLIER_AT, 36), pin(FLIER_AT, 62)], fire: true },
  ],
})

// --- Two faces of one rock (Charles, 2026-12-08, in place of a plain sidestep
// over an edge): the pilot on rock 12's sunlit face at its edge, an amber
// Assault on the next face round, 6 m along the same edge, standing out from
// it against the sky. They trade fire across the edge; the pilot sidesteps
// over it still firing, the world rolling about his crosshair, and drops him
// on the third beat as he comes round onto his face, 60 hp left himself.
const DUEL_AT = 700
const DUEL_A = { c: [47.3, -19.4, -8.56], n: [-0.19, 0.23, -0.95], half: 6.52 } // rock 12, in the sun
const DUEL_B = { c: [54.92, -21.16, -3.7], n: [0.98, -0.03, -0.21] } // the next face round
// Along the edge, looking up it away from the planet so he stands against
// black sky: A strafes toward B (_crawl's right is heading x normal).
const DUEL_E = norm(cross(DUEL_B.n, DUEL_A.n))
const DUEL_EDGE = add(DUEL_A.c, mul(norm(DUEL_B.n), DUEL_A.half)) // the edge's middle
const DUEL_ME = add(DUEL_EDGE, mul(DUEL_E, -3), mul(norm(DUEL_B.n), -0.9))
const DUEL_HIM = add(DUEL_EDGE, mul(DUEL_E, 3), mul(norm(DUEL_A.n), -1.2))
const duel = playPlan(2, 'play-duel', {
  at: DUEL_AT, cls: 'assault', body: true, cast: FIGHT, stills: [0, 14, 28, 40, 48, 56, 64, 76, 92, 111],
  place: {
    me: { at: r3(DUEL_ME), n: DUEL_A.n, heading: r3(DUEL_E), pitch: 0.05 },
    b1: { at: r3(DUEL_HIM), n: DUEL_B.n, heading: r3(mul(DUEL_E, -1)), hold: true },
  },
  puppets: { b1: [
    { f: [pin(DUEL_AT, -40), pin(DUEL_AT, 120)], aim: { at: 'me', k: 50, rate: 1.2, off: [[pin(DUEL_AT, -20), 14, 9], [pin(DUEL_AT, 24), 12, 7], [pin(DUEL_AT, 46), 8, 4.5]] } },
    { f: [pin(DUEL_AT, 0), pin(DUEL_AT, 22)], fire: true },
    { f: [pin(DUEL_AT, 36), pin(DUEL_AT, 60)], fire: true },
  ] },
  program: [
    // The first burst wide (low on screen is off across his face), then on him.
    { f: [pin(DUEL_AT, -120), pin(DUEL_AT, 120)], aim: { at: 'corpse:b1', cam: true, k: 160, z: 0.75, rate: 1.3, lag: 1.3, shake: 0.12, off: [[pin(DUEL_AT, -40), -1.5, -13], [pin(DUEL_AT, 4), -1, -12], [pin(DUEL_AT, 14), 0, 0]] } },
    { f: [pin(DUEL_AT, -4), pin(DUEL_AT, 10)], fire: true },
    { f: [pin(DUEL_AT, -18), pin(DUEL_AT, 120)], keys: ['KeyA', 'ShiftLeft'], duty: 0.55 }, // over the edge onto his face
    { f: [pin(DUEL_AT, 20), pin(DUEL_AT, 60)], fire: true },
  ],
})

// --- The firefight: a 2v2 across the gap between rock 34's sunlit face and
// rock 13's, 15 m, both faces in the sun. The pilot (cyan Assault) and his
// teammate (b0, Assault, 3 m off to his left and a little ahead; both strafe as they fire) against an
// amber Assault (E1, b1) and an amber Marksman (E2, b3), the two 5 m apart on
// the far face. Tracers are crossing both ways on frame 0. The pilot's first
// burst trails E1 and the second walks onto him: E1 drops on the third beat.
// E2's sniper rounds go wide; the teammate's walk onto E2, and the pilot
// swings round to finish him on the fourth beat.
const FIGHT_AT = 1200
const FIGHT_A = { c: [43.34, 8.26, -22.29], n: [0.55, 0.77, -0.32], half: 5.15 } // rock 34, in the sun
const FIGHT_B = { c: [49.8, 22.46, -3.85], n: [0.19, 0.23, -0.95], half: 6.52 } // rock 13, in the sun
const FIGHT_TA = along(FIGHT_A, FIGHT_B.c), FIGHT_TB = along(FIGHT_B, FIGHT_A.c)
const FIGHT_RA = cross(FIGHT_TA, FIGHT_A.n) // the pilot's right
const FIGHT_RB = cross(mul(FIGHT_TB, -1), FIGHT_B.n) // the same side, as the far face is seen from here
const FIGHT_ME = add(FIGHT_A.c, mul(FIGHT_TA, FIGHT_A.half - 2.0))
const FIGHT_MATE = add(FIGHT_A.c, mul(FIGHT_TA, FIGHT_A.half - 1.5), mul(FIGHT_RA, -2.9))
const FIGHT_EDGE = add(FIGHT_B.c, mul(FIGHT_TB, FIGHT_B.half - 0.9))
const FIGHT_E1 = add(FIGHT_EDGE, mul(FIGHT_RB, 2.5)), FIGHT_E2 = add(FIGHT_EDGE, mul(FIGHT_RB, -2.5))
const fight = playPlan(0, 'play-fight', {
  at: FIGHT_AT, cls: 'assault', body: true, cast: FIGHT, stills: [0, 14, 28, 42, 56, 70, 84, 98, 112],
  // Held bots do not heal, and the free bots' stray fire has been at them since
  // the start: full health for the four of them just before the take, so the
  // hits to kill are what the fight counts.
  setup: `
    const prev = BR.preRender
    let healed = false
    BR.preRender = dt => {
      prev(dt)
      if (!healed && cine.t * 60 >= ${FIGHT_AT - 100}) { healed = true; for (const id of ['b0', 'b1', 'b3']) cine.bots.get(id).hp = 100 }
    }
  `,
  place: {
    me: { at: r3(FIGHT_ME), n: FIGHT_A.n, heading: r3(sub(FIGHT_E1, FIGHT_ME)), pitch: 0 },
    b0: { at: r3(FIGHT_MATE), n: FIGHT_A.n, heading: r3(sub(FIGHT_E2, FIGHT_MATE)), hold: true },
    b1: { at: r3(FIGHT_E1), n: FIGHT_B.n, heading: r3(sub(FIGHT_ME, FIGHT_E1)), hold: true },
    b3: { at: r3(FIGHT_E2), n: FIGHT_B.n, heading: r3(sub(FIGHT_ME, FIGHT_E2)), hold: true },
  },
  puppets: {
    // The teammate's rounds go wide of E2 and then onto him.
    b0: [
      { f: [pin(FIGHT_AT, -60), pin(FIGHT_AT, 130)], aim: { at: 'corpse:b3', k: 50, rate: 1.2, shake: 0.1, off: [[pin(FIGHT_AT, -60), 9, 5], [pin(FIGHT_AT, 57), 9, 5], [pin(FIGHT_AT, 68), 0, 0]] } },
      { f: [pin(FIGHT_AT, -30), pin(FIGHT_AT, 100)], fire: true },
      // He strafes against the pilot: in toward the middle while the pilot goes right, back out as the pilot crosses, then holds.
      { f: [pin(FIGHT_AT, -14), pin(FIGHT_AT, 4)], keys: ['KeyD'], walk: true },
      { f: [pin(FIGHT_AT, 22), pin(FIGHT_AT, 44)], keys: ['KeyA'], walk: true },
    ],
    // E1 trades with the pilot: wide, then on him.
    b1: [
      { f: [pin(FIGHT_AT, -60), pin(FIGHT_AT, 130)], aim: { at: 'me', k: 50, rate: 1.2, off: [[pin(FIGHT_AT, -60), 12, 6], [pin(FIGHT_AT, 30), 10, 5], [pin(FIGHT_AT, 38), 0.5, 0.3]] } },
      { f: [pin(FIGHT_AT, -30), pin(FIGHT_AT, 60)], fire: true },
    ],
    // E2's sniper: one round past the pilot at the start, one past the teammate.
    b3: [
      { f: [pin(FIGHT_AT, -60), pin(FIGHT_AT, 130)], aim: { at: 'me', k: 50, rate: 1.2, off: [[pin(FIGHT_AT, -60), 7, 0], [pin(FIGHT_AT, 40), 7, 0]] } },
      { f: [pin(FIGHT_AT, 1), pin(FIGHT_AT, 4)], fire: true },
      { f: [pin(FIGHT_AT, 52), pin(FIGHT_AT, 55)], fire: true },
    ],
  },
  program: [
    // Wide of E1 at the start, then walking onto him; then round onto E2 with the teammate.
    { f: [pin(FIGHT_AT, -120), pin(FIGHT_AT, 64)], aim: { at: 'corpse:b1', cam: true, k: 110, z: 0.75, rate: 1.5, shake: 0.12, off: [[pin(FIGHT_AT, -40), -5, -2], [pin(FIGHT_AT, 16), -4, -1.5], [pin(FIGHT_AT, 19), 0, 0]] } },
    { f: [pin(FIGHT_AT, 60), pin(FIGHT_AT, 130)], aim: { at: 'corpse:b3', cam: true, k: 70, z: 0.65, rate: 1.6, shake: 0.12, off: [[pin(FIGHT_AT, 60), 6, 0], [pin(FIGHT_AT, 70), 0, 0]] } },
    // He jinks as he fires: right, then back across, then right again.
    { f: [pin(FIGHT_AT, -20), pin(FIGHT_AT, 16)], keys: ['KeyD'] },
    { f: [pin(FIGHT_AT, 16), pin(FIGHT_AT, 52)], keys: ['KeyA'] },
    { f: [pin(FIGHT_AT, 52), pin(FIGHT_AT, 84)], keys: ['KeyD'] },
    { f: [pin(FIGHT_AT, 84), pin(FIGHT_AT, 110)], keys: ['KeyA'] },
    { f: [pin(FIGHT_AT, -10), pin(FIGHT_AT, 10)], fire: true },
    { f: [pin(FIGHT_AT, 18), pin(FIGHT_AT, 64)], fire: true },
    { f: [pin(FIGHT_AT, 76), pin(FIGHT_AT, 100)], fire: true },
  ],
})

// --- The leap: a Breacher on a sunlit face of rock 13 puts the crosshair on
// rock 34's, SPACE, and goes on the drop; squares up to the face in the air
// (Q/E) and lands on the third beat, running on.
const LEAP_AT = 800
const LEAP_A = { c: [49.8, 22.46, -3.85], n: [0.19, 0.23, -0.95], half: 6.52 } // rock 13
const LEAP_B = { c: [43.34, 8.26, -22.29], n: [0.55, 0.77, -0.32], half: 5.15 } // rock 34
const LEAP_ME = add(LEAP_A.c, mul(along(LEAP_A, LEAP_B.c), LEAP_A.half - 1.6))
const LEAP_TO = add(LEAP_B.c, mul(along(LEAP_B, LEAP_A.c), LEAP_B.half - 1.55))
const LEAP_DIR = norm(sub(LEAP_TO, LEAP_ME))
const LEAP_ON = norm(sub(LEAP_DIR, mul(LEAP_B.n, dot(LEAP_DIR, LEAP_B.n)))) // across B, the way he is going
const LEAP_LOOK = add(LEAP_TO, mul(LEAP_ON, 30), mul(LEAP_B.n, 3)) // where he looks on the way down: on across the face
const leap = playPlan(0, 'play-leap', {
  at: LEAP_AT, cls: 'breacher', cast: FIGHT, stills: [0, 8, 16, 28, 40, 52, 56, 60, 70, 84, 111],
  place: { me: { at: r3(LEAP_ME), n: LEAP_A.n, heading: r3(LEAP_DIR), pitch: 0.15 } },
  program: [
    { f: [pin(LEAP_AT, -60), pin(LEAP_AT, -6)], aim: { at: r3(LEAP_TO), cam: true, k: 60, rate: 1, shake: 0.1 } },
    { f: [pin(LEAP_AT, -8), pin(LEAP_AT, -7)], jump: true },
    { f: [pin(LEAP_AT, 10), pin(LEAP_AT, 64)], aim: { at: r3(LEAP_LOOK), k: 12, z: 0.9, rate: 0.9 }, level: { n: LEAP_B.n, duty: 0.4 } },
    { f: [pin(LEAP_AT, 64), pin(LEAP_AT, 120)], keys: ['KeyW'], aim: { at: r3(LEAP_LOOK), k: 30, rate: 0.8, shake: 0.15 } },
  ],
})

// --- Q/E in flight: an Assault already in the air off rock 7, heading for
// rock 19 with the nebula behind it, its face standing on edge to him. He rolls
// it round under his feet with Q/E, nudges the line with the thrusters, and
// lands on the fourth beat.
const ROLL_AT = 1000
const ROLL_A = { c: [-9.69, -5.76, 10.53], n: [0.33, 0.92, 0.2], half: 3.46 } // rock 7
const ROLL_B = { c: [18.6, 1.99, 8.31], n: [-0.41, 0.17, -0.9], half: 3.12 } // rock 19
const ROLL_ME = add(ROLL_A.c, mul(along(ROLL_A, ROLL_B.c), ROLL_A.half - 0.7))
const ROLL_TO = add(ROLL_B.c, mul(along(ROLL_B, ROLL_A.c), 2.1))
const ROLL_DIR = norm(sub(ROLL_TO, ROLL_ME))
const ROLL_LOOK = add(ROLL_TO, mul(norm(sub(ROLL_DIR, mul(ROLL_B.n, dot(ROLL_DIR, ROLL_B.n)))), 30), mul(ROLL_B.n, 4))
const roll = playPlan(4, 'play-roll', {
  at: ROLL_AT, cls: 'assault', cast: FIGHT, stills: [0, 14, 28, 42, 56, 70, 84, 90, 100, 112],
  place: { me: { at: r3(ROLL_ME), n: ROLL_A.n, heading: r3(ROLL_DIR), pitch: 0.2 } },
  program: [
    { f: [pin(ROLL_AT, -70), pin(ROLL_AT, -30)], aim: { at: r3(ROLL_TO), cam: true, k: 60, rate: 1 } },
    { f: [pin(ROLL_AT, -32), pin(ROLL_AT, -31)], jump: true },
    { f: [pin(ROLL_AT, 4), pin(ROLL_AT, 82)], aim: { at: r3(ROLL_LOOK), k: 10, z: 0.9, rate: 0.7 }, level: { n: ROLL_B.n, duty: 0.55, dead: 3 } },
    { f: [pin(ROLL_AT, 30), pin(ROLL_AT, 44)], keys: ['KeyA'] },
    { f: [pin(ROLL_AT, 58), pin(ROLL_AT, 66)], keys: ['KeyD'] },
    { f: [pin(ROLL_AT, 92), pin(ROLL_AT, 130)], keys: ['KeyW'], aim: { at: r3(ROLL_LOOK), k: 30, rate: 0.8, shake: 0.15 } },
  ],
})

// --- Two in the air: the pilot mid-jump off rock 35 for rock 26, an amber
// Assault leaping off rock 28 the other way, both firing as they close. His
// rounds find the pilot; the pilot's find him, and the kill lands on the
// third beat, the body tumbling on past.
const PASS_AT = 1100
const PASS_A = { c: [43.3, -4.11, 16.32], n: [0.54, 0.04, -0.84], half: 5.15 } // rock 35
const PASS_B = { c: [24.66, -23.91, -10.98], n: [0.55, -0.32, 0.77], half: 3.76 } // rock 26
const PASS_C = { c: [19.87, -39.15, -6.33], n: [0.74, -0.29, -0.6] } // rock 28, his
const PASS_D = { c: [42.18, -20.71, -1.01], n: [-0.98, 0.03, 0.21] } // rock 12
const PASS_ME = add(PASS_A.c, mul(along(PASS_A, PASS_B.c), PASS_A.half - 1.5))
const PASS_TO = add(PASS_B.c, mul(along(PASS_B, PASS_A.c), 1))
const pass = playPlan(5, 'play-pass', {
  at: PASS_AT, cls: 'assault', body: true, cast: FIGHT, stills: [0, 14, 28, 40, 50, 56, 62, 72, 90, 111],
  place: {
    me: { at: r3(PASS_ME), n: PASS_A.n, heading: r3(sub(PASS_TO, PASS_ME)), pitch: 0.1 },
    b1: { at: PASS_C.c, n: PASS_C.n, heading: r3(sub(PASS_D.c, PASS_C.c)), hold: true },
  },
  puppets: { b1: [
    { f: [pin(PASS_AT, 8), pin(PASS_AT, 9)], leap: PASS_D.c },
    { f: [pin(PASS_AT, 0), pin(PASS_AT, 120)], aim: { at: 'me', k: 50, rate: 1.4, off: [[pin(PASS_AT, 20), 3, 2], [pin(PASS_AT, 44), 0.4, 0.3]] } },
    { f: [pin(PASS_AT, 24), pin(PASS_AT, 50)], fire: true },
  ] },
  program: [
    // On the rock he is going for; then he sees him go up off rock 28 and swings
    // onto him, the first burst still trailing the swing, the second on him.
    { f: [pin(PASS_AT, -80), pin(PASS_AT, -12)], aim: { at: r3(PASS_TO), cam: true, k: 60, rate: 1, shake: 0.1 } },
    { f: [pin(PASS_AT, -38), pin(PASS_AT, -37)], jump: true },
    { f: [pin(PASS_AT, -4), pin(PASS_AT, 130)], ads: true }, // zoomed on him (RMB), listed before the aim: the aim reads it
    { f: [pin(PASS_AT, -12), pin(PASS_AT, 120)], aim: { at: 'corpse:b1', cam: true, k: 160, z: 0.75, rate: 1.3, lag: 1.7, shake: 0.12, off: [[pin(PASS_AT, -12), 4, 2], [pin(PASS_AT, 18), 3, 1.5], [pin(PASS_AT, 26), 0, 0]] } },
    { f: [pin(PASS_AT, 10), pin(PASS_AT, 20)], fire: true },
    { f: [pin(PASS_AT, 29), pin(PASS_AT, 62)], fire: true },
  ],
})

const plans = {
  lattice, blocks, torus, lane, deep, 'deep-hero': hero,
  'play-fight': fight, 'play-snipe': snipe, 'play-duel': duel, 'play-flier': flier, 'play-roll': roll, 'play-pass': pass,
}
for (const [file, p] of Object.entries(plans)) {
  writeFileSync(join(here, `${file}.json`), JSON.stringify(p, null, 1) + '\n')
  console.log(`${file}.json: ${p.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}

// ------------------------------------------------------------------ THE CUT
// Every take in T order, for mix.mjs and edit.mjs (v5.md, Assembly): where it
// was shot (dir), and the hero's speed ramp and sound focus. A `game` take is
// a pilot's own eyes standing in for gameplay footage: the score ducks under
// it as under a clip, and the pilot's own jump and landing are heard.
// Single frames held over in the edit (edit.mjs, hold): the white-square
// flash of clish RB-6 in these renders (2026-12-10), in each take's own frames.
const HOLDS = { 'lineup-cyan': [189], 'play-fight': [93], 'play-pass': [66] }
const cut = {
  out: join(homedir(), 'Movies', 'Rattle Boom', 'trailer-v5'),
  // The pistol stays out of it (Charles, 2026-11-17): the cast's Breachers draw
  // theirs past 26 m. gameGain sets the stand-ins' guns so the gameplay comes in
  // level with the line-up and the hero, not 2.5 dB over them.
  mix: { quietUntil: 15, lift: 26.25, titleAt: 30, clipDuck: -4, skip: ['PISTOL'], gameGain: -7 },
  takes: Object.values(plans).flatMap(p => p.takes).sort((a, b) => a.T - b.T).map(t => ({
    name: t.name, T: t.T, frames: t.frames, dir: t.dir,
    ...(t.speed ? { speed: t.speed, sfxFocus: t.sfxFocus } : {}),
    ...(t.gamehud ? { game: true } : {}),
    ...(HOLDS[t.name] ? { hold: HOLDS[t.name] } : {}),
  })),
}
const total = cut.takes.reduce((n, t) => n + t.frames, 0)
if (total !== 2250) throw new Error(`the cut is ${total} frames, not 2250`)
writeFileSync(join(here, 'cut.json'), JSON.stringify(cut, null, 1) + '\n')
console.log(`cut.json: ${cut.takes.length} takes, ${total} frames`)

// ------------------------------------------------------------------ CUT B
// A shorter cut for an A/B test (v5.md, B cut). The six gameplay plans again,
// from the same definitions, with the lite HUD; the end card again, 3.75 s with
// its second line in sooner and clear of the pilot; the rest are A's renders,
// cut in (`in`) where B wants them.
const OUT_B = join(OUT, 'deep-b')
const B_PLAY_FRAMES = { 'play-snipe': 113 } // the rest as A's
const playB = p => ({ ...p, out: OUT_B, takes: p.takes.map(t => ({ ...t, dir: OUT_B, gamehud: 'lite', frames: B_PLAY_FRAMES[t.name] ?? t.frames })) })
const endA = deep.takes.find(t => t.name === 'endcard')
// The title block sits in the top third over a soft dark pool and the camera
// looks higher, so the pilot stands in the lower half: neither the bar nor
// the text crosses him. Everything inside the central 1080 px.
const endcardB = { ...deep, out: OUT_B, takes: [{
  ...endA, name: 'endcard-b', dir: OUT_B, frames: 225, stills: [12, 42, 120, 198],
  title: { line1: 'RATTLE BOOM', line2: 'PLAY FREE \u00b7 RATTLEBOOM.COM', at: 0, fade: 3.2, fadeLen: 0.5,
    size1: 142, size2: 52, gap1: 26, gap2: 28, track2: 0.1, color2: '#f4f9ff', top: 70, scrim: 0.62, settle: 0.05, line2At: 0.15, line2In: 0.45,
    shadow2: '0 0 4px rgba(0,0,0,.95), 0 3px 10px #000, 0 0 26px rgba(0,0,0,.8)' },
  shot: { ...endA.shot, lookUp: [[0, 1.9], [3.75, 1.9]] },
}] }
const plansB = {
  'play-leap-b': playB(leap), 'play-snipe-b': playB(snipe), 'play-duel-b': playB(duel), 'play-flier-b': playB(flier), 'play-roll-b': playB(roll), 'play-pass-b': playB(pass),
  'endcard-b': endcardB,
}
for (const [file, p] of Object.entries(plansB)) {
  writeFileSync(join(here, `${file}.json`), JSON.stringify(p, null, 1) + '\n')
  console.log(`${file}.json: ${p.takes.map(t => `${t.name} ${t.frames}f`).join(', ')}`)
}

// name, source dir, in (first source frame used), frames, T (beat time, 128 BPM)
const heroTake = hero.takes[0]
const B = [
  ['play-duel', OUT_B, 0, 112, 0], ['lattice', join(OUT, 'lattice'), 111, 57, 1.875], ['blocks', join(OUT, 'blocks'), 112, 56, 2.8125],
  ['torus', join(OUT, 'torus'), 111, 56, 3.75], ['lane', join(OUT, 'lane'), 112, 56, 4.6875], ['lineup-cyan', join(OUT, 'deep'), 0, 225, 5.625],
  ['play-snipe', OUT_B, 0, 113, 9.375], ['play-pass', OUT_B, 0, 112, 11.25], ['play-leap', OUT_B, 0, 113, 13.125],
  ['play-roll', OUT_B, 28, 56, 15], ['play-flier', OUT_B, 28, 57, 15.9375], ['hero', join(OUT, 'deep'), 0, 225, 16.875], ['endcard-b', OUT_B, 0, 225, 20.625],
]
const cutB = {
  out: join(homedir(), 'Movies', 'Rattle Boom', 'trailer-v5'),
  fadeIn: 0, // the poster frame is the first frame: no fade from black
  // gameGain is 3 dB under A's: the gunfire masked the drop
  mix: { quietUntil: 9.375, lift: 16.875, titleAt: 20.625, clipDuck: -4, skip: ['PISTOL'], gameGain: -10, endFade: [22.7, 24.3] },
  takes: B.map(([name, dir, i, frames, T]) => ({
    name, T, frames, dir, ...(i ? { in: i } : {}),
    ...(name === 'hero' ? { speed: heroTake.speed, sfxFocus: heroTake.sfxFocus } : {}),
    ...(name.startsWith('play-') ? { game: true } : {}),
  })),
  // On-screen feature text, overlaid by edit.mjs (supers.mjs), so the wording changes with a re-encode.
  supers: [
    { text: 'NULL-G SHOOTER', from: 0, to: 1.875 },
    { text: 'MULTIPLAYER', from: 11.71875, to: 13.125 },
    { text: 'IN YOUR BROWSER', from: 15.46875, to: 16.875 },
  ],
}
const totalB = cutB.takes.reduce((n, t) => n + t.frames, 0)
if (totalB !== 1463) throw new Error(`cut B is ${totalB} frames, not 1463`)
writeFileSync(join(here, 'cut-b.json'), JSON.stringify(cutB, null, 1) + '\n')
console.log(`cut-b.json: ${cutB.takes.length} takes, ${totalB} frames`)
