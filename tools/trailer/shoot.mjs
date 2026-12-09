// Shoots the trailer's footage. Needs `npm start` (the static server) running
// and playwright installed outside the repo (PLAYWRIGHT_DIR, as maps-check).
//
//   node tools/trailer/shoot.mjs scout  <plan.json> [secs]   battle log → events.json, states.json
//   node tools/trailer/shoot.mjs stills <plan.json> [names]  one frame per take → <out>/stills/
//   node tools/trailer/shoot.mjs takes  <plan.json> [names]  every take → <out>/takes/<name>.mp4
//
// A plan names the arena and the cast, and lists takes:
//   { seed, map, out, cast: { count, classes }, takes: [
//       { name, at: <sim frame at 60 Hz>, frames, ms: <virtual ms per output frame>, shot: {...} } ] }
// Each take loads a fresh page and fast-forwards to `at` without drawing:
// vclock.js makes that the same battle the scout logged, frame for frame.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(process.env.PLAYWRIGHT_DIR ?? '.', 'package.json'))
const { chromium } = require('playwright')
const EXE = process.env.CHROME_EXE

const [mode, planPath, arg] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(planPath, 'utf8'))
const out = plan.out
mkdirSync(out, { recursive: true })
const BASE = process.env.BASE ?? 'http://localhost:8123/'
const SCALE = plan.scale ?? 2 // device pixels per CSS pixel: 2 renders 4K and ffmpeg takes it down to 1080p
const vclock = readFileSync(join(here, 'vclock.js'), 'utf8')
const cineSrc = readFileSync(join(here, 'cine.js'), 'utf8')

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SCALE })
  await ctx.addInitScript(`globalThis.__CINE_SEED = ${plan.rngSeed ?? 0x5eed1234};\n${vclock}`)
  const page = await ctx.newPage()
  page.on('pageerror', e => console.log('[page error]', e.message))
  page.on('console', m => { if (m.type() === 'error') console.log('[console]', m.text()) })
  const url = `${BASE}?map=${plan.map}&mode=team&seed=${plan.seed}${plan.pilot?.cls ? `&class=${plan.pilot.cls}` : ''}`
  await page.goto(url)
  await page.waitForFunction(() => globalThis.BR?.composer?.() && globalThis.BR.player?.model, null, { timeout: 30000, polling: 100 })
  // The module is served by the static server like the game's own; a data URL
  // could not resolve '/src/...'.
  await page.evaluate(async () => { await import('/tools/trailer/cine.js') })
  await page.evaluate(c => globalThis.cine.setup(c), plan.cast ?? {})
  await page.waitForFunction(() => globalThis.cine.ready(), null, { timeout: 30000, polling: 100 })
  if (plan.setup) await page.evaluate(plan.setup)
  // The pilot: your own body, scripted through the game's input (cine.fly).
  if (plan.pilot) {
    await page.evaluate(pl => globalThis.cine.fly(pl.program, pl), plan.pilot)
    await page.evaluate(() => globalThis.cine.run(2)) // the deploy happens on the next step
  }
  // Marks: bodies put on exact spots once everyone is in (cine.place).
  for (const [who, spec] of Object.entries(plan.place ?? {})) await page.evaluate(([w, s]) => globalThis.cine.place(w, s), [who, spec])
  // Puppets: held bots with programs of their own (cine.puppet).
  for (const [who, prog] of Object.entries(plan.puppets ?? {})) await page.evaluate(([w, p]) => globalThis.cine.puppet(w, p), [who, prog])
  return { ctx, page }
}

/** Run the sim `n` frames at 60 Hz without drawing, in chunks the page can bear. */
async function ff(page, n) {
  if (!process.env.DRAW) await page.evaluate(() => globalThis.cine.draw(false))
  for (let done = 0; done < n;) {
    const k = Math.min(600, n - done)
    await page.evaluate(k => globalThis.cine.run(k), k)
    done += k
  }
  await page.evaluate(() => globalThis.cine.draw(true))
}

function encoder(file, fps = 60) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=1920:1080:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '12', '-pix_fmt', 'yuv420p', file],
    { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise(r => ff.on('close', r))
  return { write: buf => new Promise(r => ff.stdin.write(buf) ? r() : ff.stdin.once('drain', r)), end: () => { ff.stdin.end(); return done } }
}

const jpeg = d => Buffer.from(d.slice(d.indexOf(',') + 1), 'base64')

const browser = await chromium.launch({ headless: true, executablePath: EXE, args: ['--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const pick = arg ? new Set(arg.split(',')) : null

if (mode === 'eval') {
  // Run a script file in a fresh page of this plan (an async function body,
  // with `cine`, `BR` and `args` in scope) and print what it returns as JSON.
  const [, , file, ...rest] = process.argv.slice(2)
  const { page, ctx } = await open(browser)
  const body = readFileSync(file, 'utf8')
  const res = await page.evaluate(async ([body, args]) => {
    const fn = new Function('cine', 'BR', 'args', `return (async () => {\n${body}\n})()`)
    return fn(globalThis.cine, globalThis.BR, args)
  }, [body, rest])
  console.log(JSON.stringify(res, null, 1))
  await ctx.close()
} else if (mode === 'scout') {
  const secs = +(arg ?? 120)
  const { page, ctx } = await open(browser)
  await page.evaluate(() => { globalThis.cine.logStates = true })
  const t0 = Date.now()
  await ff(page, secs * 60)
  const { events, states } = await page.evaluate(() => ({ events: globalThis.cine.events, states: globalThis.cine.states.filter((s, i) => i % 2 === 0) }))
  writeFileSync(join(out, 'events.json'), JSON.stringify(events))
  writeFileSync(join(out, 'states.json'), JSON.stringify(states))
  writeFileSync(join(out, 'where.json'), JSON.stringify(await page.evaluate(() => globalThis.cine.where())))
  console.log(`scouted ${secs}s in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${events.length} events`)
  await ctx.close()
} else if (mode === 'stills' || mode === 'takes' || mode === 'dry') {
  // stills: the frames listed in take.stills (output frame indices), tiled into one sheet
  // dry:    no drawing, no capture; print where the take's events land, in output frames
  // takes:  every frame, encoded
  const dir = join(out, mode)
  mkdirSync(dir, { recursive: true })
  for (const take of plan.takes) {
    if (pick && !pick.has(take.name)) continue
    const t0 = Date.now()
    const { page, ctx } = await open(browser)
    const pre = Math.min(take.at, take.preroll ?? 30)
    await ff(page, take.at - pre)
    if (take.title) await page.evaluate(t => globalThis.cine.titleSetup(t), take.title)
    if (take.hud) await page.evaluate(h => globalThis.cine.hudSetup(h), take.hud)
    if (take.gamehud) await page.evaluate(lite => globalThis.cine.gameHudSetup(lite), take.gamehud === 'lite')
    if (take.cfg) await page.evaluate(c => globalThis.cine.cfg(c), take.cfg)
    await page.evaluate(s => globalThis.cine.setShot(s), take.shot)
    await page.evaluate(n => globalThis.cine.run(n), pre) // let the camera settle into its smoothing
    // Where the take starts in the log, and in sim steps: a pilot's deploy
    // (open) is two steps more than `at`, so output frames count from here.
    const [startEv, f0] = await page.evaluate(() => { globalThis.cine.camLog = []; return [globalThis.cine.events.length, globalThis.cine.frame] })
    const frames = take.frames ?? 1
    const want = mode === 'stills' ? new Set(take.stills ?? [0]) : null
    if (mode === 'dry') await page.evaluate(() => globalThis.cine.draw(false))
    const enc = mode === 'takes' ? encoder(join(dir, `${take.name}.mp4`)) : null
    const shots = []
    for (let i = 0; i < frames; i++) {
      const ms = msAt(take, i)
      if (take.title) await page.evaluate(t => globalThis.cine.title(t), i / 60 - (take.title.at ?? 0))
      if (mode === 'dry' || (want && !want.has(i))) { await page.evaluate(ms => globalThis.cine.run(1, ms), ms); continue }
      let buf
      if (take.title || take.hud || take.gamehud) {
        // The title and the HUDs are DOM over the canvas: a screenshot carries them.
        await page.evaluate(ms => globalThis.__vt.step(ms), ms)
        buf = await page.screenshot({ type: 'jpeg', quality: 93, scale: 'device' })
      } else {
        buf = jpeg(await page.evaluate(ms => globalThis.cine.grab(ms, 0.93), ms))
      }
      if (enc) await enc.write(buf)
      else { const f = join(dir, `${take.name}.${String(i).padStart(4, '0')}.jpg`); writeFileSync(f, buf); shots.push(f) }
    }
    if (enc) await enc.end()
    // What happened in the take, by output frame (i), for the edit and the sound mix.
    const ev = (await page.evaluate(n => globalThis.cine.events.slice(n), startEv)).map(e => ({ ...e, i: e.f - f0 - 1 }))
    writeFileSync(join(dir, `${take.name}.events.json`), JSON.stringify(ev))
    writeFileSync(join(dir, `${take.name}.cam.json`), JSON.stringify(await page.evaluate(() => globalThis.cine.camLog)))
    if (mode === 'dry') {
      const show = ev.filter(e => e.e === 'kill' || (e.e === 'mode' && (e.to === 'flying' || e.from === 'flying')) || (take.watch && (take.watch.includes(e.id) || take.watch.includes(e.by))))
      for (const e of show) console.log(`  i${e.i} (${(e.i / 60).toFixed(2)}s) ${e.e} ${e.id ?? e.by + '>' + e.to} ${e.w ?? e.to ?? ''}${e.head ? ' HEAD' : ''}`)
    }
    if (mode === 'stills' && shots.length > 1) {
      const n = shots.length, cols = Math.min(n, 3), rows = Math.ceil(n / cols)
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...shots.flatMap(f => ['-i', f]), '-filter_complex',
        shots.map((_, k) => `[${k}]scale=640:360[s${k}]`).join(';') + ';' + shots.map((_, k) => `[s${k}]`).join('') +
        `xstack=inputs=${n}:layout=${shots.map((_, k) => `${(k % cols) * 640}_${Math.floor(k / cols) * 360}`).join('|')}:fill=black`,
        join(dir, `${take.name}.sheet.jpg`)])
    }
    console.log(`${take.name}: ${((Date.now() - t0) / 1000).toFixed(1)}s`)
    await ctx.close()
  }
}

/** Virtual ms for output frame i: take.ms, or a ramp [[i, ms], ...], piecewise linear. */
function msAt(take, i) {
  const r = take.speed
  if (!r) return take.ms ?? 1000 / 60
  let k = r.length - 1
  while (k > 0 && r[k][0] > i) k--
  const [f0, m0] = r[k], [f1, m1] = r[Math.min(r.length - 1, k + 1)]
  const u = f1 > f0 ? Math.min(1, Math.max(0, (i - f0) / (f1 - f0))) : 0
  return m0 + (m1 - m0) * u
}
await browser.close()
