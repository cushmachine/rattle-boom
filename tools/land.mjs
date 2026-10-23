#!/usr/bin/env node
// Landing and crawl feel metrics, stepped at a fixed 1/60 (see tools/step.js).
//
//   npm start                                   # or PORT=8141 node tools/serve.mjs
//   PW_DIR=<dir with node_modules/playwright> BASE=http://localhost:8123 \
//     node tools/land.mjs [--shots <dir>] [--json <file>] [--set key=value ...]
//
// Playwright is NOT a dependency of this repo; install it anywhere outside the
// repo (`npm i playwright` in a scratch dir) and point PW_DIR at that dir.
// --set overrides a CFG dial before measuring, e.g. --set landSettle=0.5.
//
// Prints, per map: 20 scripted landings at the default dial (settle time,
// peak camera rate, worst single frame, aim drift at 1 s), the same 20 with
// constant mouse yaw (how long the aim's elevation off the face wanders), and
// the worst 50 ms of camera rotation crawling with W held over a few stars.
import { createRequire } from 'node:module'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null }
const sets = process.argv.flatMap((a, i) => a === '--set' ? [process.argv[i + 1].split('=')] : [])
const BASE = process.env.BASE ?? 'http://localhost:8123'
const req = createRequire(join(process.env.PW_DIR ?? process.cwd(), 'noop.js'))
const { chromium } = req('playwright')

const SEED = 'deadbeef'
const LANDINGS = 20
// Blocks' cubes are lined up with the walls, every other map's are turned at
// random (2026-10-23): all four, so a tilted crawl reads against Blocks'.
const MAPS = ['blocks', 'compact', 'bigstar', 'corner']

const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)] }
const p90 = a => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)] }
const f = (x, d = 2) => x.toFixed(d)

// First t after which every later sample passes. Sample k is at k/60 s.
const settledAt = (out, ok) => {
  let k = out.length
  while (k > 0 && ok(out[k - 1])) k--
  return k / 60
}

async function measure(page, map) {
  await page.goto(`${BASE}/?map=${map}&seed=${SEED}`)
  await page.waitForFunction(() => globalThis.BR?.player && BR.world?.stars?.length)
  return page.evaluate(async ({ LANDINGS, sets }) => {
    const S = await import('/tools/step.js')
    const { mulberry32 } = await import('/src/rng.js')
    for (const [k, v] of sets) BR.CFG[k] = Number(v)
    S.stop()
    const n = BR.world.stars.length
    const pick = mulberry32(0x1a2d)
    const calm = [], fight = []
    for (let tries = 0; calm.length < LANDINGS && tries < 2000; tries++) {
      const i = (pick() * n) | 0, j = (pick() * n) | 0
      if (i === j) continue
      S.reseed(tries)
      const a = S.land(i, j, { after: 5 })
      if (!a) continue
      S.reseed(tries)
      const b = S.land(i, j, { inp: S.input([], 4), after: 5 })
      if (!b) continue
      calm.push(a); fight.push(b)
    }
    // Crawl: the four biggest stars, which have the most faces to cross.
    const big = BR.world.stars.map((s, i) => [s.userData.radius, i]).sort((x, y) => y[0] - x[0]).slice(0, 4)
    const crawls = big.map(([, i]) => { S.reseed(7); return S.crawl(i, 12) })
    return { calm, fight, crawls }
  }, { LANDINGS, sets })
}

async function shots(page, dir) {
  // One ordinary Blocks landing, rendered at 0, 0.15, 0.3 and 0.6 s after touchdown.
  await page.goto(`${BASE}/?map=blocks&seed=${SEED}`)
  await page.waitForFunction(() => globalThis.BR?.player && BR.world?.stars?.length)
  const imgs = await page.evaluate(async ({ sets }) => {
    const S = await import('/tools/step.js')
    const { mulberry32 } = await import('/src/rng.js')
    for (const [k, v] of sets) BR.CFG[k] = Number(v)
    S.stop()
    const n = BR.world.stars.length, pick = mulberry32(0x1a2d)
    const want = { 0: 't0.00', 9: 't0.15', 18: 't0.30', 36: 't0.60' }
    for (let tries = 0; tries < 2000; tries++) {
      const i = (pick() * n) | 0, j = (pick() * n) | 0
      if (i === j) continue
      S.reseed(tries)
      const got = {}
      const r = S.land(i, j, { after: 0.7, onTouch: k => { if (want[k]) { S.render(); got[want[k]] = BR.renderer.domElement.toDataURL('image/png') } } })
      if (r && r.out[0].angle > 45) return got
    }
    return {}
  }, { sets })
  mkdirSync(dir, { recursive: true })
  for (const [name, url] of Object.entries(imgs)) writeFileSync(join(dir, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'))
  return Object.keys(imgs)
}

function report(map, { calm, fight, crawls }) {
  const rows = calm.map(({ out }) => ({
    angle: out[0].angle,
    settle: settledAt(out, s => s.rate < 10 && s.body < 2),
    body: settledAt(out, s => s.body < 2),
    cam: settledAt(out, s => s.rate < 10),
    cant: settledAt(out, s => s.cant < 2),
    peak: Math.max(...out.map(s => s.rate)),
    drift1s: out[60].aimDrift,
  }))
  const elev = fight.map(({ out }) => { const end = out.at(-1).elev; return settledAt(out, s => Math.abs(s.elev - end) <= 2) })
  const col = k => rows.map(r => r[k])
  const lines = [
    `== ${map} seed ${SEED}: ${rows.length} landings, arrival ${f(Math.min(...col('angle')), 0)}-${f(Math.max(...col('angle')), 0)} deg off the face (median ${f(med(col('angle')), 0)})`,
    `  1 settle (rate<10 & body<2)  median ${f(med(col('settle')))} s  p90 ${f(p90(col('settle')))} s  max ${f(Math.max(...col('settle')))} s`,
    `    body within 2 deg          median ${f(med(col('body')))} s  p90 ${f(p90(col('body')))} s`,
    `    camera under 10 deg/s      median ${f(med(col('cam')))} s  p90 ${f(p90(col('cam')))} s`,
    `    cant under 2 deg           median ${f(med(col('cant')))} s  p90 ${f(p90(col('cant')))} s`,
    `  2 peak camera rate           max ${f(Math.max(...col('peak')), 0)} deg/s  worst frame ${f(Math.max(...col('peak')) / 60, 1)} deg`,
    `  4 aim drift 1 s, hands off   max ${f(Math.max(...col('drift1s')), 3)} deg`,
    `  5 elevation within 2 deg (dx 4/frame)  median ${f(med(elev))} s  p90 ${f(p90(elev))} s  max ${f(Math.max(...elev))} s  (worst frame ${f(Math.max(...fight.flatMap(({ out }) => out.map(s => s.rate))) / 60, 1)} deg)`,
    `  3 crawl worst 50 ms          ${crawls.map(c => `star ${c.i} ${f(c.worst, 1)} deg/s (${f(c.dist, 0)} m, aim ${f(c.aimDrift, 3)})`).join(' | ')}`,
    `    crawl worst overall        ${f(Math.max(...crawls.map(c => c.worst)), 1)} deg/s`,
  ]
  return { lines, rows, elev }
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
page.on('pageerror', e => console.error('pageerror:', e.message))
await page.addInitScript(() => localStorage.setItem('rattleboom.name', 'A'))
const all = {}
for (const map of MAPS) {
  const r = report(map, await measure(page, map))
  all[map] = r
  console.log(r.lines.join('\n'))
}
const dir = arg('--shots')
if (dir) console.log('shots:', (await shots(page, dir)).join(' '), '->', dir)
const json = arg('--json')
if (json) writeFileSync(json, JSON.stringify(all, null, 1))
await browser.close()
