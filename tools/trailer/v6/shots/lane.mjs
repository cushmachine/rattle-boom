// v6 gameplay shot: LANE, the long-range snipe (Charles: "lane - def a long
// range sniper shot"). A cyan Marksman on the wing of cyan's bottom keep
// stone, beside its wall, looks down the tube: the walls, the ribs and the
// cubes receding to amber's keep and gate, and 124 m off, an amber Marksman
// walking upside down along the underside of amber's nearest cube, a speck.
// The scope goes in at the game's 4x, the tube still in it, and dials on in
// to ZOOM: he hangs head-down under the block, walks, stops and looks round.
// The crosshair comes onto his head, a hair past it and back, and the round
// goes on the third beat (output frame 56): a headshot. The scope rides the
// headless body tumbling under the block, then comes out to the long view as
// the pilot steps back.
//
// The game's sniper optic is 4x, at which a body 124 m off is about 40 px
// tall at 1080p. This take dials the magnification (CFG.adsZoomSniper, a
// tuning-panel dial that goes to 16) from 4 up to ZOOM once the scope is in,
// so he fills it: about 160 px.
//
//   node tools/trailer/v6/shots/lane.mjs [scale]    writes tools/trailer/v6/play-lane.json
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FIGHT, BEAT3, pin, add, sub, norm, r3, playPlan } from '../../plan-kit.mjs'
import { OUT, slot } from '../timeline.mjs'

const { map, name, T, frames } = slot('lane')

const AT = 300
const SCOPE = 12 // output frame the scope goes in (RMB), at the game's 4x
const DIAL = [24, 42] // output frames over which it dials on in from 4x to ZOOM
const ZOOM = 16

// Cyan's bottom keep stone (stone 11, maps.js laneLayout): its floor tilts up
// toward the wall along its front edge, z = -93, facing down the lane. The
// wall is 10 m wide, x -5 to 5; past each end, 2.5 m of bare floor, the wing
// (world.js addStone). Not at a gap in the wall: the pilot's own lamp lights
// the wall a metre in front of him into a white blot.
const NEST = { c: [0, -17, -99], n: norm([0, 12, -2]) } // the floor, rising 2 m over its 12 m
const ME = [-6.3, -16.17, -94] // the wing at -x, a metre short of the front edge (from the +x one, cyan's near cube is in the line)
// Amber's nearest cube (maps.js, cyan's [0.45, 0.40, -0.24] turned): its
// underside, 8 m square, 14 m off the floor, at x 13.5 (screen left of the axis from here).
const CUBE = { c: [13.5, -16, 30], n: [0, -1, 0], half: 4 }
const HIM = add(CUBE.c, [2.2, 0, -1.5]) // toward its +x edge, walking in toward the axis
const TOWARD = [-1, 0, 0] // his way across the underside: across the line of sight

// The rest of the cast held out of the way: cyan's four on the back stones
// behind the nest (stones 14 and 15, floors facing in), amber's three in
// their keep 190 m off, left of the line (stones 17, 18 and 22).
const held = (c, n, d = [0, 0, 0]) => ({ at: r3(add(c, d)), n, heading: [0, 0, 1], hold: true })
const PARK = {
  b0: held([-11, 0, -113], [0.99, 0, -0.16], [0, 3, 0]), b4: held([-11, 0, -113], [0.99, 0, -0.16], [0, -3, 0]), // stone 14
  b2: held([11, 0, -113], [-0.99, 0, -0.16], [0, 3, 0]), b6: held([11, 0, -113], [-0.99, 0, -0.16], [0, -3, 0]), // stone 15
  b1: held([-14.72, -8.5, 99], [0.85, 0.49, 0.16]), // stone 17
  b5: held([-14.72, 8.5, 85], [0.85, -0.49, 0.16]), // stone 18
  b7: held([-11, 0, 113], [0.99, 0, 0.16]), // stone 22
}

const plan = playPlan({
  map, out: join(OUT, map), scale: +(process.argv[2] ?? 2), name, T, frames, at: AT,
  cls: 'marksman', cast: FIGHT,
  stills: [0, 14, 20, 28, 36, 42, 50, 56, 62, 70, 84, 98, 111],
  // The dial, on sim time (the pilot's frames): the game eases its lens toward
  // the gun's zoom every frame (main.js updateZoom), so a ramp here is a smooth push.
  setup: `
    const prev = BR.preRender
    BR.preRender = dt => {
      prev(dt)
      const k = Math.min(1, Math.max(0, (cine.t * 60 - ${pin(AT, DIAL[0])}) / ${DIAL[1] - DIAL[0]}))
      cine.cfg({ adsZoomSniper: 4 + ${ZOOM - 4} * k * k * (3 - 2 * k) })
    }
  `,
  place: {
    me: { at: ME, n: r3(NEST.n), heading: r3(sub(HIM, ME)), pitch: 0 },
    b3: { at: r3(HIM), n: CUBE.n, heading: TOWARD, hold: true },
    ...PARK,
  },
  // He walks along the underside, stops, and looks round.
  puppets: { b3: [{ f: [pin(AT, -40), pin(AT, 30)], keys: ['KeyW'], walk: true }, { f: [pin(AT, 34), pin(AT, 90)], turn: [0.5, 0.05] }] },
  program: [
    // Zoomed (RMB), listed before the aims: they read it.
    { f: [pin(AT, SCOPE), pin(AT, 94)], ads: true },
    { f: [pin(AT, 96), pin(AT, 130)], keys: ['KeyS'] }, // and back from the edge
    // Onto his head from a little off as the scope dials in, a tenth of a
    // degree past it (inside the head still) and back; then the body.
    { f: [pin(AT, -60), pin(AT, BEAT3 + 1)], aim: { at: 'b3', head: true, eye: true, cam: true, k: 90, z: 0.6, rate: 1.2, shake: 0.02,
      off: [[pin(AT, -30), 2.5, 1.2], [pin(AT, SCOPE), 0.6, 0.3], [pin(AT, 32), 0.25, 0.12], [pin(AT, 44), -0.1, -0.04], [pin(AT, 52), 0, 0]] } },
    { f: [pin(AT, BEAT3 + 1), pin(AT, 130)], aim: { at: 'corpse:b3', eye: true, cam: true, k: 60, z: 0.7, rate: 0.8, shake: 0.02 } },
    { f: [pin(AT, BEAT3), pin(AT, BEAT3 + 1)], fire: true },
  ],
})
export default plan

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', `${name}.json`)
  writeFileSync(file, JSON.stringify(plan, null, 1) + '\n')
  console.log(`${name}.json: ${plan.takes.map(t => `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`).join(', ')}`)
}
