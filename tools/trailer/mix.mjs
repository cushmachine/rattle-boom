// The trailer's sound: the score plus the game's own guns, hits and kills,
// placed from what the takes logged. Rendered offline in Chromium (Web Audio,
// the same engine the game plays through), then loudness-normalised by ffmpeg.
//
//   node tools/trailer/mix.mjs <plan.json> <music.wav> <out.wav>
//
// Each event in a take's events.json is at output frame i; the take's own
// cam.json says where the lens was on that frame, so a shot is as loud and as
// far left or right as it looks. The guns are layered the way src/audio.js
// layers them (the same files, rates and gains from its BANK and CFG); the
// pistol and the kill reward are its synths, transcribed.
//
// A take with `clip: { src, in }` is gameplay footage with its own sound: its
// audio (from `in`, for `frames`/60 s) is laid at the take's T, and the score
// ducks under it. mix.clipGain (default 1) and mix.clipDuck (dB, default -8).
// A rendered take with `game: true` stands in for that footage (a pilot's own
// eyes): the score ducks under it the same way, and the pilot's own jump and
// landing are heard, as the game plays them for your own body only. Its sounds
// are made here, not recorded at the game's level, so mix.gameGain (dB,
// default 0) sets them against the score. Its sounds are heard from its first
// frame, even before mix.quietUntil (cut B opens on one); every other rendered
// take is silent until then. A take with `in` (the source frame its cut starts
// at, as in edit.mjs) plays its events and camera from there: an event at
// source frame i sounds at output frame i - in, and those outside
// [in, in + frames) are dropped.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { measure } from './ebur128.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(process.env.PLAYWRIGHT_DIR ?? '.', 'package.json'))
const { chromium } = require('playwright')
const [planPath, musicPath, outPath] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(planPath, 'utf8'))
const SFX = join(here, '../../assets/sfx')

const FPS = 60
const LEN = plan.takes.reduce((n, t) => n + t.frames, 0) / FPS // edit.mjs cuts the takes end to end
// Where the score has the room to itself: before the first shot that matters,
// and from the boom that carries the end card. The plan can move both, and
// say when the slow motion lifts the score again (mix.lift).
const QUIET_UNTIL = plan.mix?.quietUntil ?? 12.5 - 2 / 60
const TITLE_AT = plan.mix?.titleAt ?? 25
const LIFT = plan.mix?.lift ?? 22.5
// mix.endFade [from, to]: everything, the game's sounds with the score, fades out
// over it. A short card ends before the slowed blast's tail has died away.
const END_FADE = plan.mix?.endFade ?? null
// Recorded game audio is already at the game's own level, so it goes in at unity
// next to the score; the score gives way by 8 dB under it so the guns read.
const CLIP_GAIN = plan.mix?.clipGain ?? 1
const CLIP_DUCK = Math.pow(10, (plan.mix?.clipDuck ?? -8) / 20)
const GAME_GAIN = Math.pow(10, (plan.mix?.gameGain ?? 0) / 20)

// ------------------------------------------------------------ the cue sheet
// A take starts where edit.mjs puts it: after every earlier take's frames, in T
// order. T itself is a beat time that whole frames only round to.
const start = new Map()
for (let f = 0, k = 0, ts = [...plan.takes].sort((a, b) => a.T - b.T); k < ts.length; f += ts[k++].frames) start.set(ts[k], f / FPS)
const cues = [], clips = [], ducks = []
for (const take of plan.takes) {
  const T = start.get(take)
  if (take.clip || take.game) ducks.push({ t: T, dur: take.frames / FPS })
  if (take.clip) {
    if (!existsSync(take.clip.src)) throw new Error(`clip ${take.name}: no such file ${take.clip.src}`)
    // Its own audio through a WAV beside the output; a clip with no audio stream just fails the extract.
    const wav = `${outPath}.clip-${take.name}.wav`
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(take.clip.in ?? 0), '-t', String(take.frames / FPS), '-i', take.clip.src,
      '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', wav], { encoding: 'utf8' })
    if (r.status === 0) { clips.push({ t: T, dur: take.frames / FPS, wav: readFileSync(wav).toString('base64') }); unlinkSync(wav) }
    else console.log(`clip ${take.name}: no audio (${r.stderr.trim().split('\n').at(-1)})`)
    continue
  }
  // (A take that carries the end card still has a fight in it before the
  // card: TITLE_AT below is what keeps the gunfire off the card.)
  const dir = join(take.dir ?? plan.out, 'takes') // take.dir: a take shot under another plan
  if (!existsSync(join(dir, `${take.name}.events.json`))) continue
  const ev = JSON.parse(readFileSync(join(dir, `${take.name}.events.json`), 'utf8'))
  const cam = JSON.parse(readFileSync(join(dir, `${take.name}.cam.json`), 'utf8'))
  const focus = take.sfxFocus ?? null // in slow motion only these bodies make a sound
  const from = take.in ?? 0 // the first source frame the cut uses
  for (const e of ev) {
    if (e.i < from || e.i >= from + take.frames) continue
    const t = T + (e.i - from) / FPS
    if ((t < QUIET_UNTIL - 1e-6 && !take.game) || t >= TITLE_AT) continue
    const speed = msAt(take, e.i) / (1000 / 60)
    const slow = speed < 0.98
    if (slow && focus && !focus.includes(e.id ?? e.by) && !focus.includes(e.to)) continue
    if (e.e === 'shot' && plan.mix?.skip?.includes(e.w)) continue // a gun the cut leaves out, even off screen
    const at = e.e === 'shot' ? e.o : e.at
    if (!at) continue
    const c = cam[Math.min(cam.length - 1, Math.max(0, e.i))]
    const placed = place(at, c), pan = placed.pan, scale = take.game ? GAME_GAIN : 1, gain = placed.gain * scale
    const rate = slow ? Math.max(0.4, Math.pow(speed, 0.75)) : 1
    if (e.e === 'shot') cues.push({ t, kind: e.w, gain, pan, rate, slow })
    else if (e.e === 'hit') cues.push({ t, kind: 'hit', gain: gain * 0.8, pan, rate, slow })
    else if (e.e === 'kill') cues.push({ t, kind: 'kill', gain, pan, rate, slow, head: e.head, scale, reward: (!take.game || e.by === 'me') && scale }) // through a pilot's eyes, only his own kills ping
    else if (e.e === 'mode' && take.game && e.id === 'me' && e.to === 'flying') cues.push({ t, kind: 'launch', gain: scale, pan: 0, rate, slow })
    else if (e.e === 'mode' && take.game && e.id === 'me' && e.from === 'flying' && e.to === 'attached') cues.push({ t, kind: 'land', gain: scale, pan: 0, rate, slow, speed: e.v ?? 14 })
    else if (e.e === 'thrust' && e.on) {
      // The wrist thruster, for as long as it burns (to the matching off).
      const off = ev.find(x => x.e === 'thrust' && !x.on && x.i > e.i)
      const end = Math.min(from + take.frames, off ? off.i : from + take.frames)
      cues.push({ t, kind: 'thrust', gain: 0.8 * scale, pan: 0, rate, slow, dur: (end - e.i) / FPS })
    }
  }
}
cues.sort((a, b) => a.t - b.t)
console.log(`${clips.length} clips, ${ducks.length} under the duck`)
console.log(`${cues.length} cues:`, Object.entries(cues.reduce((m, c) => (m[c.kind] = (m[c.kind] ?? 0) + 1, m), {})).map(([k, n]) => `${k} ${n}`).join(', '))

/** Loudness and pan of a sound at `p` heard from the lens [x,y,z,qx,qy,qz,qw]. */
function place(p, c) {
  const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
  // rotate by the inverse of the camera's quaternion: world → camera space
  const [qx, qy, qz, qw] = [-c[3], -c[4], -c[5], c[6]]
  const ix = qw * v[0] + qy * v[2] - qz * v[1], iy = qw * v[1] + qz * v[0] - qx * v[2]
  const iz = qw * v[2] + qx * v[1] - qy * v[0], iw = -qx * v[0] - qy * v[1] - qz * v[2]
  const x = ix * qw + iw * -qx + iy * -qz - iz * -qy
  const d = Math.hypot(...v)
  const gain = 1 / (1 + Math.max(0, d - 4) / 14)
  const pan = Math.max(-0.85, Math.min(0.85, x / Math.max(d, 1)))
  return { gain, pan }
}

function msAt(take, i) {
  const r = take.speed
  if (!r) return take.ms ?? 1000 / 60
  let k = r.length - 1
  while (k > 0 && r[k][0] > i) k--
  const [f0, m0] = r[k], [f1, m1] = r[Math.min(r.length - 1, k + 1)]
  const u = f1 > f0 ? Math.min(1, Math.max(0, (i - f0) / (f1 - f0))) : 0
  return m0 + (m1 - m0) * u
}

// ------------------------------------------------------------------- render
const files = ['ar.wav', 'ar_body.wav', 'laser_ar.ogg', 'sniper.wav', 'laser_sniper.ogg', 'sniper_boom.ogg',
  'flesh_0.wav', 'flesh_1.wav', 'flesh_2.wav', 'flesh_3.wav', 'boom_0.wav', 'boom_1.wav', 'ping_0.wav', 'ping_1.wav',
  'shotgun.wav', 'shotgun_boom.wav', 'shotgun_pump.wav', 'hup.mp3']
const samples = Object.fromEntries(files.map(f => [f, readFileSync(join(SFX, f)).toString('base64')]))
const music = readFileSync(musicPath).toString('base64')

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXE })
const page = await browser.newPage()
page.on('pageerror', e => console.log('[page error]', e.message))
await page.setContent('<html><body></body></html>')
const out = await page.evaluate(async ({ cues, clips, ducks, samples, music, LEN, QUIET_UNTIL, TITLE_AT, LIFT, CLIP_GAIN, CLIP_DUCK, END_FADE }) => {
  const SR = 48000
  const ctx = new OfflineAudioContext(2, LEN * SR, SR)
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer
  const buf = {}
  for (const [k, v] of Object.entries(samples)) buf[k] = await ctx.decodeAudioData(b64(v))
  const score = await ctx.decodeAudioData(b64(music))

  // A room: a metal box a hundred metres across. Generated, a couple of seconds.
  const ir = ctx.createBuffer(2, SR * 2.4, SR)
  let seed = 12345
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch)
    for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / d.length, 3.2) * (i < SR * 0.012 ? i / (SR * 0.012) : 1)
  }
  const noise = ctx.createBuffer(1, SR * 2, SR)
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1 }

  const master = ctx.createGain(); master.gain.value = 1
  if (END_FADE) { master.gain.setValueAtTime(1, END_FADE[0]); master.gain.linearRampToValueAtTime(0, END_FADE[1]) }
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15
  master.connect(comp).connect(ctx.destination)

  // The score, ducked under the fight and lifted again for the end card.
  const mus = ctx.createBufferSource(); mus.buffer = score
  const mg = ctx.createGain()
  mg.gain.setValueAtTime(1, 0)
  mg.gain.setValueAtTime(1, QUIET_UNTIL - 0.01)
  mg.gain.linearRampToValueAtTime(0.62, QUIET_UNTIL + 0.05)
  mg.gain.setValueAtTime(0.62, LIFT)
  mg.gain.linearRampToValueAtTime(0.85, LIFT + 0.1)
  mg.gain.setValueAtTime(0.85, TITLE_AT - 0.02)
  mg.gain.linearRampToValueAtTime(1, TITLE_AT)
  // The clips: their own sound at their place on the timeline, the score ducked
  // under each window, and under each game take's.
  const dk = ctx.createGain()
  // One duck per run of clips: back-to-back clips (a whole gameplay section)
  // would otherwise interleave their ramps and pop the score up at every cut.
  const runs = []
  for (const c of ducks.sort((a, b) => a.t - b.t)) {
    const last = runs.at(-1)
    if (last && c.t <= last.end + 0.2) last.end = Math.max(last.end, c.t + c.dur)
    else runs.push({ t: c.t, end: c.t + c.dur })
  }
  for (const r of runs) {
    dk.gain.setValueAtTime(1, Math.max(0, r.t - 0.1))
    dk.gain.linearRampToValueAtTime(CLIP_DUCK, r.t)
    dk.gain.setValueAtTime(CLIP_DUCK, r.end)
    dk.gain.linearRampToValueAtTime(1, r.end + 0.1)
  }
  for (const c of clips) {
    const s = ctx.createBufferSource(); s.buffer = await ctx.decodeAudioData(b64(c.wav))
    // 4 ms in and out: a cut lands mid-waveform, often mid-gunshot, and would click.
    const g = ctx.createGain(), e = c.t + c.dur
    g.gain.setValueAtTime(0, c.t); g.gain.linearRampToValueAtTime(CLIP_GAIN, c.t + 0.004)
    g.gain.setValueAtTime(CLIP_GAIN, e - 0.004); g.gain.linearRampToValueAtTime(0, e)
    s.connect(g).connect(master); s.start(c.t); s.stop(e)
  }
  mus.connect(mg).connect(dk).connect(master)
  mus.start(0)

  // Effects bus: dry plus a send into the room.
  const fx = ctx.createGain(); fx.gain.value = 0.9
  const verb = ctx.createConvolver(); verb.buffer = ir
  const verbIn = ctx.createGain(); verbIn.gain.value = 1
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.35
  verbIn.connect(verb).connect(verbOut).connect(master)
  fx.connect(master)

  function voice(c, wet) {
    const g = ctx.createGain(); g.gain.value = c.gain
    const p = ctx.createStereoPanner(); p.pan.value = c.pan
    g.connect(p)
    p.connect(fx)
    const s = ctx.createGain(); s.gain.value = wet; p.connect(s); s.connect(verbIn)
    return g
  }
  function sample(dest, name, t, { rate = 1, gain = 1, cap = 0 } = {}) {
    const s = ctx.createBufferSource(); s.buffer = buf[name]; s.playbackRate.value = rate
    const g = ctx.createGain(); g.gain.value = gain
    if (cap) { g.gain.setValueAtTime(gain, t + cap - 0.04); g.gain.linearRampToValueAtTime(0, t + cap) }
    s.connect(g).connect(dest); s.start(t)
    if (cap) s.stop(t + cap + 0.01)
  }
  function hiss(dest, t, { type = 'bandpass', f0, f1 = null, glide = 0.1, Q = 1, gain, attack, dur, rate = 1 }) {
    const s = ctx.createBufferSource(); s.buffer = noise; s.playbackRate.value = rate
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = Q
    f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + glide)
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(f).connect(g).connect(dest); s.start(t, rnd()); s.stop(t + dur + 0.02)
  }
  function tone(dest, t, { type = 'sine', f0, f1 = null, glide = 0.1, gain, attack, dur, lp = 0 }) {
    const o = ctx.createOscillator(); o.type = type
    o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + glide)
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    let n = o
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n = o.connect(f) }
    n.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02)
  }

  const pick = (pool) => pool[(rnd() * pool.length) | 0]
  for (const c of cues) {
    const t = c.t, r = c.rate, j = 0.97 + rnd() * 0.06
    const wet = c.slow ? 0.9 : 0.35
    if (c.kind === 'AR') {
      const v = voice(c, wet)
      sample(v, 'ar.wav', t, { rate: 0.55 * r * j, gain: 0.65, cap: 0.7 / r })
      sample(v, 'laser_ar.ogg', t, { rate: 0.3 * r, gain: 0.12 })
      sample(v, 'ar_body.wav', t, { rate: r, gain: 0.75 })
    } else if (c.kind === 'SNIPER') {
      const v = voice({ ...c, gain: c.gain * 1.1 }, wet)
      sample(v, 'sniper.wav', t, { rate: 2 * r, gain: 1.3 })
      sample(v, 'laser_sniper.ogg', t, { rate: 0.2 * r, gain: 0.16 })
      sample(v, 'sniper_boom.ogg', t, { rate: r, gain: 1.1 })
    } else if (c.kind === 'SHOTGUN') {
      // audio.js _shotgunSample: the blast, the AA-12 low end and a 55 -> 30 Hz
      // sub under it, then the pump racked 0.35 s on (all as its BANK has them).
      const v = voice({ ...c, gain: c.gain * 1.1 }, wet)
      sample(v, 'shotgun.wav', t, { rate: r, gain: 1.5 })
      sample(v, 'shotgun_boom.wav', t, { rate: r, gain: 0.8 })
      tone(v, t, { f0: 55 * r, f1: 30 * r, glide: 0.25 / r, gain: 0.3, attack: 0.004, dur: 0.4 / r })
      sample(v, 'shotgun_pump.wav', t + 0.35 / r, { rate: r, gain: 0.5 })
    } else if (c.kind === 'PISTOL') {
      const v = voice(c, wet), k = 1.6
      hiss(v, t, { type: 'highpass', f0: 2600 * r, gain: 0.55 * k, attack: 0.0003, dur: 0.012 / r, rate: 1.5 * r })
      hiss(v, t, { f0: 1800 * j * r, f1: 900 * r, glide: 0.04 / r, Q: 1.6, gain: 0.42 * k, attack: 0.0005, dur: 0.05 / r })
      tone(v, t, { f0: 170 * j * r, f1: 44 * r, glide: 0.08 / r, gain: 0.95 * k, attack: 0.0015, dur: 0.2 / r })
      tone(v, t, { type: 'square', f0: 320 * j * r, f1: 110 * r, glide: 0.03 / r, gain: 0.08 * k, attack: 0.001, dur: 0.05 / r, lp: 1400 })
      hiss(v, t + 0.04 / r, { f0: 3400 * j * r, Q: 4, gain: 0.07 * k, attack: 0.0005, dur: 0.018 / r })
      hiss(v, t + 0.003, { type: 'lowpass', f0: 2200 * r, f1: 260 * r, glide: 0.15 / r, Q: 0.7, gain: 0.24 * k, attack: 0.002, dur: 0.22 / r, rate: 0.9 * r })
    } else if (c.kind === 'launch') {
      // audio.js launch and hup: a lowpass sweep opening under a rising body
      // tone, and your pilot's "hup!" (hupMix, hupPitch) as you push off.
      const v = voice(c, 0.7), d = 0.45 / r
      hiss(v, t, { f0: 140 * r, f1: 1500 * r, glide: d, Q: 1.1, gain: 0.3, attack: d * 0.7, dur: d + 0.12 })
      tone(v, t, { type: 'triangle', f0: 60 * r, f1: 190 * r, glide: d, gain: 0.2, attack: 0.004, dur: d + 0.1 })
      sample(voice(c, 0.35), 'hup.mp3', t, { rate: 0.8 * r, gain: 0.45 })
    } else if (c.kind === 'land') {
      // audio.js land: a hard short clunk, metal plating, by the impact speed.
      const v = voice(c, 0.8), k = Math.min(1.3, 0.5 + c.speed / 28)
      tone(v, t, { f0: 170 * k * r, f1: 55 * r, glide: 0.16 / r, gain: 0.42 * k, attack: 0.006, dur: 0.26 / r })
      hiss(v, t, { f0: 1800 * r, f1: 400 * r, glide: 0.12 / r, Q: 1.6, gain: 0.22 * k, attack: 0.001, dur: 0.14 / r })
    } else if (c.kind === 'thrust') {
      // A gas jet: band noise with a low roar under it, in and out softly.
      const v = voice(c, 0.25), d = Math.max(0.15, c.dur)
      const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.6
      const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 380
      const g = ctx.createGain(), gl = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.06); g.gain.setValueAtTime(0.16, t + d - 0.08); g.gain.linearRampToValueAtTime(0.0001, t + d)
      gl.gain.setValueAtTime(0.0001, t); gl.gain.linearRampToValueAtTime(0.5, t + 0.08); gl.gain.setValueAtTime(0.5, t + d - 0.08); gl.gain.linearRampToValueAtTime(0.0001, t + d)
      s.connect(f).connect(g).connect(v); s.connect(lo).connect(gl).connect(v)
      s.start(t, rnd()); s.stop(t + d + 0.02)
    } else if (c.kind === 'hit') {
      const v = voice(c, wet * 0.5)
      sample(v, pick(['flesh_0.wav', 'flesh_1.wav', 'flesh_2.wav', 'flesh_3.wav']), t, { rate: r * j, gain: 1.1 })
    } else if (c.kind === 'kill') {
      // The body coming apart, where it is…
      const v = voice({ ...c, gain: Math.max(0.5 * c.scale, c.gain) }, wet)
      sample(v, pick(['boom_0.wav', 'boom_1.wav']), t, { rate: r * j, gain: 1.6 })
      // …and the shooter's reward, the game's kill sound, dead centre.
      if (!c.reward) continue
      const k = voice({ gain: 0.9 * c.reward, pan: 0 }, c.slow ? 0.8 : 0.2)
      hiss(k, t, { type: 'highpass', f0: 4200 * r, gain: 0.5, attack: 0.0004, dur: 0.012 / r })
      hiss(k, t, { f0: 2400 * r, Q: 2.5, gain: 0.3, attack: 0.0005, dur: 0.035 / r })
      sample(k, 'ping_0.wav', t, { rate: r, gain: 1.1 })
      tone(k, t, { f0: 110 * r, f1: 38 * r, glide: 0.18 / r, gain: 0.85, attack: 0.002, dur: 0.38 / r })
      tone(k, t + 0.012, { type: 'triangle', f0: 1760 * r, gain: 0.11, attack: 0.002, dur: 0.32 / r })
      tone(k, t + 0.012, { type: 'triangle', f0: 2637 * r, gain: 0.08, attack: 0.002, dur: 0.42 / r })
    }
  }

  const res = await ctx.startRendering()
  const enc = a => { const u = new Uint8Array(a.buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
  return { L: enc(res.getChannelData(0)), R: enc(res.getChannelData(1)), sr: SR }
}, { cues, clips, ducks, samples, music, LEN, QUIET_UNTIL, TITLE_AT, LIFT, CLIP_GAIN, CLIP_DUCK, END_FADE })
await browser.close()

const L = new Float32Array(new Uint8Array(Buffer.from(out.L, 'base64')).buffer)
const R = new Float32Array(new Uint8Array(Buffer.from(out.R, 'base64')).buffer)
const inter = new Float32Array(L.length * 2)
for (let i = 0; i < L.length; i++) { inter[2 * i] = L[i]; inter[2 * i + 1] = R[i] }
const raw = outPath.replace(/\.wav$/, '.raw.wav')
const hdr = Buffer.alloc(44), bytes = inter.byteLength
hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + bytes, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12)
hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(3, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(out.sr, 24)
hdr.writeUInt32LE(out.sr * 8, 28); hdr.writeUInt16LE(8, 32); hdr.writeUInt16LE(32, 34); hdr.write('data', 36); hdr.writeUInt32LE(bytes, 40)
writeFileSync(raw, Buffer.concat([hdr, Buffer.from(inter.buffer)]))

// To the platforms' -14 LUFS by plain gain and a peak limiter, NOT loudnorm:
// loudnorm falls back to its dynamic mode whenever linear gain would break
// the peak ceiling, and that flattened the slow build (LRA 7.9 → 3.9 LU).
// The limiter costs a little loudness, so the gain is corrected and run again.
// (The true peak the platforms see is set after the AAC encode: edit.mjs.)
const before = measure(raw)
let gain = -14 - before.I, got
for (let pass = 0; pass < 4; pass++) {
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af',
    `volume=${gain.toFixed(2)}dB,alimiter=limit=0.57:attack=1:release=80:level=false,aresample=48000`, '-c:a', 'pcm_s24le', outPath])
  got = measure(outPath)
  if (Math.abs(got.I + 14) < 0.15) break
  gain += -14 - got.I
}
console.log(`raw ${before.I} LUFS → ${got.I} LUFS, LRA ${got.LRA} LU, true peak ${got.TP} dBTP → ${outPath}`)
