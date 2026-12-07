// Trailer v5's rendered takes (tools/trailer/v5.md): four empty-map flyovers,
// the two team line-ups, the hero moment and the end card. Writes one plan per
// map next to this file (and deep-hero.json, the hero moment's own cast), each
// take carrying its place on the timeline (T) and its folder (dir) so edit.mjs
// can cut takes from several plans together.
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

// ------------------------------------------------------------------ 13 HERO
// Behind a cyan pilot's eyes, flying through the field: a cyan Breacher comes
// past close in front of the lens, the head whips after him on bar 17 beat 3,
// and he lands behind a gold Marksman looking out at the nebula, creeps in and
// shotguns him on bar 18 beat 2 (32.34 s), in slow motion. The Breacher is the pilot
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
  name: 'hero', T: 30, at: HERO_AT, frames: HERO, speed: HERO_SPEED, sfxFocus: ['me', 'b0'], watch: ['me', 'b0'],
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
  // motion stretches into glowing bars: the kill flash (fx.js) whitens the whole
  // body, rifle and all, to emissive ~3.5 for 0.25 s, so a third of it here;
  // the blast's ten pellet streaks stack on one line at point blank and its
  // muzzle sprite blooms, so half their life and less light.
  setup: `
    for (const b of cine.bots.values()) b.halo.visible = false
    for (const o of BR.scene.children) if (o.isPointLight && [0xdce8ff, 0x5fd5ff].includes(o.color.getHex())) o.color.setRGB(0, 0, 0)
    const fx = BR.fx, fxUpdate = fx.update.bind(fx)
    fx.update = dt => {
      fxUpdate(dt)
      for (const c of fx.corpses) for (const m of c.mats) if (m.emissive) {
        m.emissive.lerp(m.userData.em, 0.67)
        m.emissiveIntensity = m.userData.ei + (m.emissiveIntensity - m.userData.ei) * 0.33
      }
    }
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

const plans = { lattice, blocks, torus, lane, deep, 'deep-hero': hero }
for (const [file, p] of Object.entries(plans)) {
  writeFileSync(join(here, `${file}.json`), JSON.stringify(p, null, 1) + '\n')
  console.log(`${file}.json: ${p.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
