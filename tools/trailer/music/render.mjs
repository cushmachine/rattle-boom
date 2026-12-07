// PLAYWRIGHT_DIR=... [CHROME_EXE=...] node render.mjs [score file] (run in an empty dir) → mix_raw.f32 (interleaved float32 stereo, 48 kHz)
// The score file sits next to this one and sets its own length: score.js (v4, 30 s, the default) or score-v5.js (v5, 41.25 s).
// Chrome orders the ping-pong delay's feedback loop differently from run to run, so a render comes out one of two
// ways that differ only in the delay's echoes: v4 raw peak 3.410 (the logged one) or 3.407.
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
const here = path.dirname(fileURLToPath(import.meta.url)) // kit.js and the scores live next to this file
const out = process.cwd() // outputs land in the working dir; master.py reads them from there
const score = path.resolve(here, process.argv[2] ?? 'score.js')
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? '.', 'package.json'))
const { chromium } = require('playwright')
const exe = process.env.CHROME_EXE
const b = await chromium.launch({ headless: true, executablePath: exe })
const p = await b.newPage()
p.on('console', m => console.log('[page]', m.text()))
p.on('pageerror', e => console.log('[pageerror]', e.message))
await p.setContent('<html><body></body></html>')
await p.addScriptTag({ path: path.join(here, 'kit.js') })
await p.addScriptTag({ path: score })
const boom = fs.readFileSync(path.join(here, '../../../assets/sfx/boom_2.wav')).toString('base64')
const t0 = Date.now()
const r = await p.evaluate(b64 => window.renderScore({ boom: b64 }), boom)
console.log('rendered', path.basename(score) + ':', r.len, 'frames @', r.sr, 'in', (Date.now() - t0) / 1000, 's')
await b.close()
const L = new Float32Array(new Uint8Array(Buffer.from(r.L, 'base64')).buffer)
const R = new Float32Array(new Uint8Array(Buffer.from(r.R, 'base64')).buffer)
const n = L.length, inter = new Float32Array(n * 2)
let peak = 0
for (let i = 0; i < n; i++) { inter[2 * i] = L[i]; inter[2 * i + 1] = R[i]; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])) }
fs.writeFileSync(path.join(out, 'mix_raw.f32'), Buffer.from(inter.buffer))
console.log('raw peak', peak.toFixed(3), `(${(20 * Math.log10(peak)).toFixed(1)} dBFS)`)
