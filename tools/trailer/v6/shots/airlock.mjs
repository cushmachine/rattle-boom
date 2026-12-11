// v6 gameplay shot: AIRLOCK, on the drop. A firefight with a pilot upside down
// relative to you: the pilot (cyan Assault) on the floor of the cyan bay, an
// amber Assault (b1) standing on the underside of the block hanging 4.6 m over
// it, head down, the two of them one above the other in frame like a
// reflection. The wall grid, the floor and the lit mouth of the corner airlock
// duct behind him say which way is down. Beat by beat, in output frames:
//   0   tracers both ways: he walks along the underside firing wide, his
//       rounds streaking past the pilot and the lens; the pilot's first burst
//       trails him and flies on under the block toward the duct
//   20  the pilot's second burst: wide, then on him from 28 (28, 35, 42, 49)
//   32  he has stopped, and his rounds find the pilot at 32, 39 and 46 (the
//       hurt flash, vitals to 40) as the pilot walks in under the block
//   56  the kill, on the bar's third beat; the body is thrown up into the
//       block, off it and away, tumbling down into the duct's mouth
//   -112 the pilot walks on under the block, the crosshair riding the body
//   node tools/trailer/v6/shots/airlock.mjs [scale]    writes tools/trailer/v6/play-airlock.json
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { add, mul, sub, r3, pin, FIGHT, playPlan } from '../../plan-kit.mjs'
import { OUT, slot } from '../timeline.mjs'

const { map, name, T, frames } = slot('airlock')
const AT = 600

// AIRLOCK, seed 7, the cyan bay (z < 0): rock 6 sits 4.6 m off the bay's
// x = -42 wall, the tightest gap between a block and a wall on the map, so the
// enemy is near enough to read on a phone and the floor and the pilot stay in
// frame (src/world.js, AIRLOCK cubes; tools/trailer/v5/faces.js lists them).
const FLOOR_N = [1, 0, 0] // the x = -42 wall: the pilot's floor
const SLAB = { c: [-37.42, 28.84, -40.59], n: [-1, 0, 0], half: 3.79 } // rock 6's -x face: his ceiling
const FWD = [0, 0, 1] // along the floor toward the bulkhead and the corner duct's mouth
const RIGHT = [0, 1, 0] // the pilot's right, and his: he faces back down FWD, upside down
const on = (c, f, r) => add(c, mul(FWD, f), mul(RIGHT, r))
const HIM = on(SLAB.c, -(SLAB.half - 1.2), -2.2) // near the block's front edge, left of centre; walks right
const ME = on([-42, SLAB.c[1], SLAB.c[2]], -(SLAB.half - 1.2) - 6.4, -1.2) // 6.4 m back along the floor

// The rest of the cast stands on the far side of the bulkhead, out of sight.
const PARK = { b0: [18, 18], b2: [-18, 18], b3: [18, -18], b4: [-18, -18], b5: [0, 20], b6: [0, -20], b7: [22, 18] }
const parked = Object.fromEntries(Object.entries(PARK).map(([id, [x, y]]) => [id, { at: [x, y, 14], n: [0, 0, 1], heading: [1, 0, 0], hold: true }]))

const plan = playPlan({
  map, out: join(OUT, map), scale: +(process.argv[2] ?? 2), name, T, frames, at: AT,
  cls: 'assault', body: true, cast: FIGHT,
  place: {
    ...parked,
    me: { at: r3(ME), n: FLOOR_N, heading: r3(sub(HIM, ME)), pitch: 0.2 },
    b1: { at: r3(HIM), n: SLAB.n, heading: r3(sub(ME, HIM)), hold: true },
  },
  puppets: { b1: [
    // Wide of the pilot while he walks (to the side: a hit is anything within
    // 1.1 m of a body, playerHitRadius), onto him once he stops, and wide again
    // as the pilot's rounds land. His off turns about his own up, the slab's normal.
    { f: [pin(AT, -60), pin(AT, 130)], aim: { at: 'me', k: 70, rate: 2, off: [[pin(AT, -60), 13, -14], [pin(AT, 20), 13, -14], [pin(AT, 29), 0.5, 0], [pin(AT, 41), 0.5, 0], [pin(AT, 47), 13, -14]] } },
    { f: [pin(AT, -22), pin(AT, 12)], fire: true }, // his round in the air on frame 0, as the pilot's is
    { f: [pin(AT, 24), pin(AT, 60)], fire: true },
    { f: [pin(AT, -40), pin(AT, 18)], keys: ['KeyD'], walk: true }, // along the underside, to his left: right on screen
  ] },
  program: [
    // Trailing him as he walks (left of him and under: the rounds fly on under
    // the block), then onto him; then riding the body.
    { f: [pin(AT, -120), pin(AT, 58)], aim: { at: 'corpse:b1', cam: true, k: 160, z: 0.75, rate: 1.5, shake: 0.12, off: [[pin(AT, -40), -9, -3], [pin(AT, 10), -8.5, -2.5], [pin(AT, 19), 0, 0]] } },
    { f: [pin(AT, 58), pin(AT, 130)], aim: { at: 'corpse:b1', cam: true, k: 40, z: 0.8, rate: 1.2, shake: 0.12 } },
    { f: [pin(AT, -15), pin(AT, 12)], fire: true },
    { f: [pin(AT, 20), pin(AT, 57)], fire: true }, // wide at 20, then 28, 35, 42, 49 and the kill at 56
    // In under the block, jinking left and right.
    { f: [pin(AT, -20), pin(AT, 130)], keys: ['KeyW', 'ShiftLeft'] }, // walking: running is the default
    { f: [pin(AT, -20), pin(AT, 14)], keys: ['KeyD'] },
    { f: [pin(AT, 14), pin(AT, 46)], keys: ['KeyA'] },
    { f: [pin(AT, 70), pin(AT, 100)], keys: ['KeyD'] },
  ],
})
export default plan

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', `${name}.json`)
  writeFileSync(file, JSON.stringify(plan, null, 1) + '\n')
  console.log(`${name}.json: ${plan.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
