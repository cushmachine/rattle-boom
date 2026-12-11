// Trailer v6's timeline: 22.5 s, 1350 frames, 12 bars at 128 BPM (a bar is
// 112.5 frames, so slots alternate 112 and 113). lineup-cyan and hero are v5's
// renders; the five gameplay slots and the end card are new (plans.mjs).
import { homedir } from 'node:os'
import { join } from 'node:path'

export const OUT = join(homedir(), 'Movies', 'Rattle Boom', 'trailer-v6', 'shots')

/** The five new gameplay takes, one per map, in T order. */
export const SLOTS = [
  { name: 'play-airlock', map: 'airlock', T: 3.75, frames: 113 },
  { name: 'play-blocks', map: 'blocks', T: 5.625, frames: 112 },
  { name: 'play-lattice', map: 'lattice', T: 7.5, frames: 113 },
  { name: 'play-torus', map: 'torus', T: 9.375, frames: 225 },
  { name: 'play-lane', map: 'lane', T: 13.125, frames: 112 },
]

/** The slot for a map or take name: `slot('airlock')` or `slot('play-airlock')`. */
export const slot = name => SLOTS.find(s => s.map === name || s.name === name) ?? (() => { throw new Error(`no v6 slot called ${name}`) })()
