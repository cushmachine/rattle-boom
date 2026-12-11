// v6 gameplay shot: torus. From the inner floor to the outer one, past a star,
// a kill on the way: the world turns over (Charles, 2026-12-11: "going from the
// inner 'floor' to the outer 'floor' is one of the most disorienting
// transitions in the game"). Two bars, 225 frames, beats every 28.125.
//
//   0     The pilot (cyan Assault) walks on the hub wall, the inner floor, right
//         under cyan's gate, which glows on the tread overhead; the tube rises
//         ahead and arches over, the window bands on the nebula either side.
//   28    Beat 2: off the floor (SPACE at 19), for a spot on the tread 25 deg on.
//   28-84 Up the tube at star 8, which hangs in the middle between the floors.
//   84    Beat 4: zoomed in (RMB) as he skims past the star; an amber Assault
//         comes out from behind it, standing upside down on the tread, which
//         is the ceiling still. He is firing already: two of his rounds land.
//   112   Bar 2's downbeat: the pilot's fifth hit drops him.
//   111   Q/E held, out of the zoom at 116, looking on along the tube: the
//         tube turns over about his crosshair, the tread coming round under him.
//   169   Beat 3 of bar 2: down on the tread, the landing taking the roll's
//         last 35 deg; he walks on, the hub overhead now, a spoke's mouth
//         glowing in it where the gate glowed before.
//
// Everyone else is held on the far side of the ring, so nothing strays in.
//   node tools/trailer/v6/shots/torus.mjs [scale]    writes tools/trailer/v6/play-torus.json
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { add, sub, mul, r3, rad, pin, FIGHT, playPlan } from '../../plan-kit.mjs'
import { OUT, slot } from '../timeline.mjs'

const { map, name, T, frames } = slot('torus')

// TORUS's tube (src/maps.js torus, world.js _wheel): round the y axis, the hub
// wall 47 m out, the tread 69, each of 24 flat panels 15 deg wide.
const HUB_R = 47, TREAD_R = 69, PANEL = 15
/** A point on the wheel's wall of radius R at angle th (deg, +x toward +z) and height y, and its face's normal into the tube. */
const wall = (R, th, y, sign) => {
  const k = rad(PANEL * Math.round(th / PANEL)), r = [Math.cos(k), 0, Math.sin(k)], t = [-Math.sin(k), 0, Math.cos(k)]
  return { at: r3(add(mul(r, R), mul(t, R * Math.tan(rad(th) - k)), [0, y, 0])), n: r3(mul(r, sign)) }
}
const hub = (th, y) => wall(HUB_R, th, y, 1) // the inner floor, facing out
const tread = (th, y) => wall(TREAD_R, th, y, -1) // the outer floor, facing in
/** On round the wheel (+theta) at angle th: toward +x near -90 deg, so the windows look onto the nebula. */
const onward = th => [-Math.sin(rad(th)), 0, Math.cos(rad(th))]

// Star 8 (-121.2 deg, 61.6 m out, y -1.5, a 5 m cube): the line from ME to
// LAND passes it 2 m off its faces, at mid-flight. HIM is behind it as seen
// from the pilot and his camera until about frame 77, 12.7 m off at the kill
// (about 150 px tall, zoomed). LOOK is on along the tread past the landing,
// up off it, so he lands looking down the tube with the hub over him; any
// higher and the chase camera, swung down behind him, sinks through the tread.
const AT = 300
const ME = hub(-137.9, -1) // the hub wall, under cyan's gate (-135 deg on the tread)
const LAND_TH = -111
const LAND = tread(LAND_TH, 6) // the tread, 25 deg on
const HIM = tread(-113.5, -2.5) // the tread, past star 8, 8 m short of LAND
const LOOK = add(LAND.at, mul(onward(LAND_TH), 30), mul(LAND.n, 10))
const JUMP = 19 // SPACE; the crouch takes 9 frames, so off on beat 2
const ZOOM = [84, 116]
const KILL = 112

// Everyone not in the shot, held on the far side of the ring.
const away = Object.fromEntries(['b0', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'].map((id, i) => {
  const w = tread(58 + 4 * i, i % 2 ? 4 : -4)
  return [id, { at: w.at, n: w.n, heading: [0, 1, 0], hold: true }]
}))

const plan = playPlan({
  map, out: join(OUT, map), scale: +(process.argv[2] ?? 2), name, T, frames, at: AT,
  cls: 'assault', body: true, cast: FIGHT,
  stills: [0, 14, 28, 42, 56, 70, 84, 92, 100, 106, 112, 120, 134, 148, 160, 169, 183, 197, 211, 224],
  place: {
    me: { at: ME.at, n: ME.n, heading: r3(sub(LAND.at, ME.at)), pitch: 0.25 },
    b1: { at: HIM.at, n: HIM.n, heading: r3(sub(ME.at, HIM.at)), hold: true },
    ...away,
  },
  // He fires as soon as he sees the pilot: wide, then two rounds on him, then
  // wild as the pilot's rounds find him.
  puppets: { b1: [
    { f: [pin(AT, -60), pin(AT, 130)], aim: { at: 'me', k: 50, rate: 1.4, off: [[pin(AT, 70), 12, 6], [pin(AT, 86), 9, 4], [pin(AT, 90), 1, 0.5], [pin(AT, 96), 1, 0.5], [pin(AT, 99), 18, 9]] } },
    { f: [pin(AT, 78), pin(AT, KILL)], fire: true },
  ] },
  program: [
    { f: [pin(AT, -2), pin(AT, JUMP - 2)], keys: ['KeyW'] },
    { f: [pin(AT, -60), pin(AT, JUMP + 4)], aim: { at: LAND.at, cam: true, k: 60, rate: 1, shake: 0.1 } },
    { f: [pin(AT, JUMP), pin(AT, JUMP + 1)], jump: true },
    // On him from the launch (on the star till he shows), the first round into
    // the star's edge, the next five on him. Zoomed listed before the aim: the aim reads it.
    { f: [pin(AT, ZOOM[0]), pin(AT, ZOOM[1])], ads: true },
    { f: [pin(AT, JUMP + 4), pin(AT, ZOOM[1])], aim: { at: 'corpse:b1', cam: true, k: 110, z: 0.75, rate: 1.3, lag: 1.3, shake: 0.1, off: [[pin(AT, 70), 6, 3], [pin(AT, 82), 3, 1.5], [pin(AT, 85), 0, 0]] } },
    { f: [pin(AT, 80), pin(AT, KILL + 1)], fire: true },
    // Then on down the tube, rolling the tread under him (Q/E, held from the
    // frame after his last round is away) as he comes down onto it; the
    // landing's own level takes the last 35 deg.
    { f: [pin(AT, ZOOM[1]), pin(AT, 225)], aim: { at: r3(LOOK), k: 25, z: 0.9, rate: 1.1 } },
    { f: [pin(AT, KILL - 1), pin(AT, 180)], level: { n: LAND.n, duty: 1, dead: 3 } },
    { f: [pin(AT, 180), pin(AT, 230)], keys: ['KeyW'] },
  ],
})
export default plan

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', `${name}.json`)
  writeFileSync(file, JSON.stringify(plan, null, 1) + '\n')
  console.log(`${name}.json: ${plan.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
