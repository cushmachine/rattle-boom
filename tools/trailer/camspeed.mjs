// How fast the lens turns, from a take's <take>.cam.json (one [x,y,z,qx,qy,qz,qw]
// per output frame). Prints the peak rotation rate over a sliding window, and
// every stretch over the limit, so a transition that whips can be caught
// before anybody watches it.
//
//   node tools/trailer/camspeed.mjs <take.cam.json> [limit deg/s = 90] [window frames = 6]
import { readFileSync } from 'node:fs'

const [file, lim = 90, win = 6] = process.argv.slice(2)
const cam = JSON.parse(readFileSync(file, 'utf8'))
const ang = (a, b) => {
  const d = Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6])
  return 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI
}
const rate = []
for (let i = win; i < cam.length; i++) rate.push([i, ang(cam[i - win], cam[i]) * 60 / win])
let peak = [0, 0]
for (const r of rate) if (r[1] > peak[1]) peak = r
console.log(`${cam.length} frames; peak ${peak[1].toFixed(0)} deg/s at ${(peak[0] / 60).toFixed(2)} s`)
let run = null
for (const [i, v] of rate) {
  if (v > +lim) { if (!run) run = { a: i, b: i, max: v }; run.b = i; run.max = Math.max(run.max, v) }
  else if (run) { console.log(`  over ${lim}: ${(run.a / 60).toFixed(2)}-${(run.b / 60).toFixed(2)} s, max ${run.max.toFixed(0)} deg/s`); run = null }
}
if (run) console.log(`  over ${lim}: ${(run.a / 60).toFixed(2)}-${(run.b / 60).toFixed(2)} s, max ${run.max.toFixed(0)} deg/s`)
// A coarse profile, one line a quarter second.
const line = []
for (let i = 0; i < rate.length; i += 15) line.push(`${(rate[i][0] / 60).toFixed(2)}:${rate[i][1].toFixed(0)}`)
console.log(line.join(' '))
