// v6 gameplay shot: lattice. Shooting while jumping while Q/E twisting.
//
// The pilot (cyan Assault) is already in the air and zoomed in (RMB), on a
// 90 m jump across LATTICE's -x bay. Ahead of him an amber Assault stands on
// the hub's z girder, right under his line, and shoots back. The pilot holds E
// (feathered) the whole fight, so the girder web and the nebula turn round
// the crosshair (98 deg/s) while the aim stays on the man:
//   0      nearly upside down, the enemy hanging off the girder's edge; the
//          first burst goes wide, and one of his rounds finds the pilot (the
//          hurt flash is gone by 28)
//   27-56  the second burst walks onto him as he trades tracers back; he
//          drops on the third beat (56), 9 m off
//   56-90  the body tumbles off the girder and past him
//   74-    his eye leaves the body for where he will land, and the roll eases
//          out onto the lattice's own up, level by ~105
// The rest of the cast stands still out of shot, behind him.
//
//   node tools/trailer/v6/shots/lattice.mjs [scale]    writes tools/trailer/v6/play-lattice.json
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { add, sub, mul, lerp, r3, pin, FIGHT, BEAT3, playPlan } from '../../plan-kit.mjs'
import { OUT, slot } from '../timeline.mjs'

const { map, name, T, frames } = slot('lattice')

// LATTICE (src/maps.js, src/world.js _lattice): 7 m square girders on a 44 m
// grid at x, y and z = -44, 0 and 44; a girder's faces are 3.5 m off its axis.
const AT = 600
const LAUNCH = { at: [-40.5, 6, -41], n: [1, 0, 0] } // the +x face of the upright at x -44, z -44
const LAND = { at: [40.5, 6, 0], n: [-1, 0, 0] } // the -x face of the upright at x 44, z 0, 90 m on
// The line he flies, body centre to body centre (playerRadius off each face),
// and the point on it at a given x.
const FROM = add(LAUNCH.at, mul(LAUNCH.n, 0.9)), TO = add(LAND.at, mul(LAND.n, 0.9))
const ON = x => r3(lerp(FROM, TO, (x - FROM[0]) / (TO[0] - FROM[0])))
const HIM = { at: [-1.5, 3.5, ON(-1.5)[2]], n: [0, 1, 0] } // the top of the hub's z girder (x 0, y 0), by its cyan band, 2.5 m under the line
const AWAY = { x: -47.5, z: 44, n: [-1, 0, 0] } // the outside face of the upright at x -44, z 44, behind him

const LEAP = -100 // he jumps 1.5 s before the take: in the air from the first frame
const ROLL = [-67, 80] // E, feathered: upside down at frame 0, onto the level by the end
const B2 = BEAT3 - 29 // the second burst: five rounds 7 frames apart, the fifth kills on the third beat
const LOOK = 74 // off the body, ahead

const plan = playPlan({
  map, out: join(OUT, map), scale: +(process.argv[2] ?? 2), name, T, frames, at: AT,
  cls: 'assault', body: true, cast: FIGHT, stills: [0, 14, 28, 42, 56, 70, 84, 98, 112],
  place: {
    me: { at: LAUNCH.at, n: LAUNCH.n, heading: r3(sub(LAND.at, LAUNCH.at)), pitch: 0 },
    b1: { at: HIM.at, n: HIM.n, heading: r3(sub(FROM, HIM.at)), hold: true },
    ...Object.fromEntries(['b0', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'].map((id, k) => [id, { at: [AWAY.x, -30 + k * 10, AWAY.z], n: AWAY.n, heading: [0, 1, 0], hold: true }])),
  },
  // He fires back: one round on the pilot early, the rest past him.
  puppets: { b1: [
    { f: [pin(AT, -40), pin(AT, 120)], aim: { at: 'me', k: 50, rate: 1.4, off: [[pin(AT, -40), 7, 3.5], [pin(AT, 3), 0.5, 0.3], [pin(AT, 8), 10, 5], [pin(AT, 24), 12, 6]] } },
    { f: [pin(AT, 2), pin(AT, 18)], fire: true },
    { f: [pin(AT, 24), pin(AT, 54)], fire: true },
  ] },
  program: [
    { f: [pin(AT, LEAP - 60), pin(AT, LEAP)], aim: { at: LAND.at, cam: true, k: 60, rate: 1 } },
    { f: [pin(AT, LEAP), pin(AT, LEAP + 1)], leap: LAND.at },
    { f: [pin(AT, -30), pin(AT, 130)], ads: true }, // listed before the aims: they read it
    // On him, the first burst wide, the second on him; then the body.
    { f: [pin(AT, -40), pin(AT, LOOK)], aim: { at: 'corpse:b1', cam: true, k: 160, z: 0.75, rate: 1.3, lag: 1.5, shake: 0.12, off: [[pin(AT, -40), 7, 3], [pin(AT, 14), 6, 2.5], [pin(AT, 24), 0, 0]] } },
    { f: [pin(AT, LOOK), pin(AT, 130)], aim: { at: ON(30), cam: true, k: 40, z: 0.9, rate: 0.9, shake: 0.12 } },
    { f: [pin(AT, 0), pin(AT, 14)], fire: true },
    { f: [pin(AT, B2), pin(AT, 60)], fire: true },
    { f: [pin(AT, ROLL[0]), pin(AT, ROLL[1])], keys: ['KeyE'], duty: 0.7 },
    { f: [pin(AT, ROLL[1]), pin(AT, 130)], level: { n: [0, 1, 0], duty: 0.5, dead: 3 } },
  ],
})
export default plan

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', `${name}.json`)
  writeFileSync(file, JSON.stringify(plan, null, 1) + '\n')
  console.log(`${name}.json: ${plan.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
