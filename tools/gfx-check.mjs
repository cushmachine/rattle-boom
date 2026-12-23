#!/usr/bin/env node
// When the high look gives up pixels (src/gfx.js RatioSteps), no browser:
//
//   node tools/gfx-check.mjs
//
// Feeds it frame times and reads back the pixel ratios it asks for:
//
//   steady   60 Hz, and the odd dropped frame, change nothing
//   slow     30 ms a frame goes 2 to 1.5 to 1 and stops, one step at a time,
//            each no sooner than two whole windows after the last
//   enough   a machine that is fine at 1.5 stays at 1.5
//   blips    a second of 80 ms frames (a load, a kill) changes nothing
//   away     slow frames in the menu, or a hidden tab's one long one, are not counted
//   useless  when a step makes no frame faster (a 30 Hz screen), it is taken back
//            and no other is tried, the step to 1x included
//   floor    a screen that is already 1x has nowhere to go
//
// Exits 1 on any FAIL. Runs in CI.
import { RatioSteps } from '../src/gfx.js'

let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  [${JSON.stringify(info)}]`); if (!ok) failed++ }
/** Run `s` seconds of frames, each msAt(ratio, t, i) long; the steps asked for, as [time, ratio]. */
function run(steps, s, msAt, playing = () => true) {
  const got = []
  let t = 0
  for (let i = 0; t < s * 1000; i++) {
    const ms = msAt(steps.ratio, t, i)
    t += ms
    const r = steps.frame(ms, playing(t))
    if (r !== null) got.push([+(t / 1000).toFixed(1), r])
  }
  return got
}
const ratios = got => got.map(g => g[1]).join()

let g = run(new RatioSteps(2), 120, (r, t, i) => i % 40 ? 16.7 : 50)
say(!g.length, 'steady: 60 Hz with a dropped frame in every 40 changes nothing', g)

g = run(new RatioSteps(2), 120, r => 18 + 12 * r) // still slow at 1x
say(ratios(g) === '1.5,1' && g[0][0] >= 5 && g[1][0] - g[0][0] >= 5, 'slow: 2 to 1.5 to 1, one at a time, then no further', g)

g = run(new RatioSteps(2), 120, r => r > 1.5 ? 34 : 16.7)
say(ratios(g) === '1.5', 'enough: fine at 1.5 stays at 1.5', g)

g = run(new RatioSteps(2), 120, (r, t) => t % 20000 < 1000 ? 80 : 16.7)
say(!g.length, 'blips: a slow second in every 20 changes nothing', g)

g = run(new RatioSteps(2), 60, () => 40, () => false)
g.push(...run(new RatioSteps(2), 120, (r, t, i) => i % 200 ? 16.7 : 4000))
say(!g.length, 'away: the menu and a hidden tab are not counted', g)

g = run(new RatioSteps(2), 120, () => 33.4)
say(ratios(g) === '1.5,2', 'useless: a step that buys nothing is taken back, and is the last', g)

g = run(new RatioSteps(2), 120, r => r > 1.5 ? 40 : 30)
say(ratios(g) === '1.5,1,1.5', 'useless: the last step is judged too', g)

g = [...run(new RatioSteps(1), 60, () => 40), ...run(new RatioSteps(1.25), 60, r => 30 * r)]
say(ratios(g) === '1', 'floor: 1x stays, and 1.25x has one step', g)

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
