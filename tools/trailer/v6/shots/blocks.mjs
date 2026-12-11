// v6 gameplay shot: blocks. Over the edge (Charles: "walking over an edge and
// suddenly having down be up").
//   node tools/trailer/v6/shots/blocks.mjs [scale]    writes tools/trailer/v6/play-blocks.json
//
// The pilot (cyan Assault) runs sideways across the top of rock 13, looking
// along its edge toward the cyan gate, with the gray rock 5 in front of the gate
// and rock 0 overhead. As he reaches the edge an amber Assault comes into view
// under it, standing out sideways from the side face (frame 8). The pilot runs
// on over the edge and the world rolls 90 deg about his crosshair: the gate
// turns from landscape to upright, the top he was on becomes a wall on the left,
// and the side face becomes his floor, bringing the enemy round and up into the
// crosshair. The enemy's first rounds go wide, the pilot's first two go over
// him, and then they trade: the pilot takes three hits (40 hp left) and drops
// him on the fourth beat, frame 84 (the roll needs the first half of the bar).
// The body is thrown off the far end of the face and tumbles out into the room,
// the crosshair following it.
//
// Free bots are parked behind the camera so that nothing else fires in the take.
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FIGHT, playPlan, pin, add, mul, r3 } from '../../plan-kit.mjs'
import { OUT, slot } from '../timeline.mjs'

const { map, name, T, frames } = slot('blocks')

const AT = 600
const A = { c: [-24.92, -14.85, -0.6], n: [0, 1, 0], half: 7.42 } // rock 13's top, in the key light, rock 0 above it
const B = { c: [-17.5, -22.27, -0.6], n: [1, 0, 0] } // the face round its +x edge, also lit, 75 m clear
const RUN = [0, 0, -1] // along the edge, toward the cyan gate
const EDGE = add(A.c, mul(B.n, A.half)) // the edge's middle
const ME = add(EDGE, mul(B.n, -2.6), mul(RUN, 1.3)) // on A, 2.6 m in from the edge
const HIM = add(EDGE, mul(A.n, -2.6), mul(RUN, 5.0)) // on B, out of sight under the edge, 2.4 m from its far end
// Faces behind the camera, for the bots not in the shot: rock 11 (+z, +x),
// rock 9 (+z, -x), rock 2, rock 7 and rock 4 (+z).
const PARK = [
  [[29.02, 13.55, 19.33], [0, 0, 1]], [[33.04, 13.55, 15.31], [1, 0, 0]],
  [[-25.2, -16, 27.38], [0, 0, 1]], [[-31.69, -16, 20.89], [-1, 0, 0]],
  [[-2.31, -23.58, 38.17], [0, 0, 1]], [[-6.4, -1.42, 43.49], [0, 0, 1]], [[-22.44, 21.94, 24.56], [0, 0, 1]],
]
const parked = Object.fromEntries(['b0', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'].map((id, k) =>
  [id, { at: PARK[k][0], n: PARK[k][1], heading: PARK[k][1][2] ? [1, 0, 0] : [0, 0, 1], hold: true }]))

const plan = playPlan({
  map, out: join(OUT, map), scale: +(process.argv[2] ?? 2), name, T, frames, at: AT,
  cls: 'assault', body: true, cast: FIGHT, stills: [0, 14, 28, 42, 56, 70, 84, 98, 111],
  // Both at full health just before the take, so the hits are what the duel counts.
  setup: `
    const prev = BR.preRender
    let healed = false
    BR.preRender = dt => {
      prev(dt)
      if (!healed && cine.t * 60 >= ${pin(AT, -40)}) { healed = true; cine.bots.get('b1').hp = 100; BR.combat.hp = 100 }
    }
  `,
  place: {
    // Looking a little down along the edge: after the roll that is a little to his right, toward the enemy.
    me: { at: r3(ME), n: A.n, heading: RUN, pitch: -0.1 },
    b1: { at: r3(HIM), n: B.n, heading: mul(RUN, -1), hold: true },
    ...parked,
  },
  // The enemy fires wide while the pilot comes round, then lands three rounds on him.
  puppets: { b1: [
    { f: [pin(AT, -40), pin(AT, 130)], aim: { at: 'me', k: 50, rate: 1.2, off: [[pin(AT, 20), 24, 10], [pin(AT, 60), 20, 8], [pin(AT, 67), 0.5, 0.3], [pin(AT, 72), 0.5, 0.3], [pin(AT, 77), 22, 9]] } },
    { f: [pin(AT, 38), pin(AT, 90)], fire: true },
  ] },
  program: [
    { f: [pin(AT, -21), pin(AT, 52)], keys: ['KeyD'] }, // right, over the edge and on down his face
    // The hand holds the crosshair above him (a pitch offset that runs down as
    // the roll lifts him into it), so the aim adds little to the roll; it
    // settles a hair low so that no round is a headshot. Then it follows the body.
    { f: [pin(AT, 18), pin(AT, 130)], aim: { at: 'corpse:b1', cam: true, k: 160, z: 0.75, rate: 1.4, lag: 1.3, shake: 0.12, off: [[pin(AT, 18), -4, 20], [pin(AT, 44), -3, 17], [pin(AT, 52), 0, 2], [pin(AT, 58), 0, -3]] } },
    { f: [pin(AT, 41), pin(AT, 90)], fire: true }, // two over him, then five into him: 56, 63, 70, 77, 84
  ],
})
export default plan

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', `${name}.json`)
  writeFileSync(file, JSON.stringify(plan, null, 1) + '\n')
  console.log(`${name}.json: ${plan.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
