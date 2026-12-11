// Trailer v6's plans: the five gameplay shots (shots/*.mjs) and the cut. Writes
// <name>.json next to this file; v5's renders of lineup-cyan, hero and the end
// card (A3's, unchanged) are reused as they are.
//
//   node tools/trailer/v6/plans.mjs [scale]
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OUT, SLOTS } from './timeline.mjs'
import airlock from './shots/airlock.mjs'
import blocks from './shots/blocks.mjs'
import lattice from './shots/lattice.mjs'
import torus from './shots/torus.mjs'
import lane from './shots/lane.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const v5 = join(here, '..', 'v5')
const write = (file, p, summary) => { writeFileSync(join(here, `${file}.json`), JSON.stringify(p, null, 1) + '\n'); console.log(`${file}.json: ${summary}`) }

const plays = { airlock, blocks, lattice, torus, lane }
for (const s of SLOTS) {
  const p = plays[s.map]
  const t = p.takes[0]
  if (t.name !== s.name || t.T !== s.T || t.frames !== s.frames) throw new Error(`${s.map}: the plan does not fill its slot`)
  write(s.name, p, `${t.name} ${t.frames}f @${t.T.toFixed(4)}s`)
}

// ------------------------------------------------------------------ THE CUT
// Every take in T order, as v5's cut.json (v5.md, Assembly). lineup-cyan, hero
// and endcard are copied from it: their renders stay in trailer-v5.
const v5cut = JSON.parse(readFileSync(join(v5, 'cut.json'), 'utf8'))
const old = name => {
  const { name: n, dir, speed, sfxFocus, hold } = v5cut.takes.find(t => t.name === name)
  return { name: n, dir, ...(speed ? { speed, sfxFocus } : {}), ...(hold ? { hold } : {}) }
}
// Single frames held over (edit.mjs, hold): the white-square flash of clish RB-6, per take, in its own frames. v5's lineup-cyan hold comes with its copy.
const HOLDS = { 'play-airlock': [39], 'play-torus': [183] }
const takes = [
  { ...old('lineup-cyan'), T: 0, frames: 225 },
  ...SLOTS.map(s => ({ name: s.name, T: s.T, frames: s.frames, dir: join(OUT, s.map), game: true })),
  { ...old('hero'), T: 15, frames: 225 },
  { ...old('endcard'), T: 18.75, frames: 450 },
].map(t => ({ ...t, ...(HOLDS[t.name] ? { hold: HOLDS[t.name] } : {}) }))
const cut = {
  out: join(homedir(), 'Movies', 'Rattle Boom', 'trailer-v6'),
  fadeIn: 0, // opens on the line-up: no fade from black
  mix: { quietUntil: 3.75, lift: 15, titleAt: 18.75, clipDuck: -4, skip: ['PISTOL'], gameGain: -7 },
  takes,
}
const total = takes.reduce((n, t) => n + t.frames, 0)
if (total !== 1575) throw new Error(`the cut is ${total} frames, not 1575`)
write('cut', cut, `${takes.length} takes, ${total} frames`)
