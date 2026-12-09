// The cut's supers (on-screen feature text), as transparent PNG sequences for
// edit.mjs to overlay: Tektur 800, uppercase, in the end card's own type and
// shadow, rendered in headless Chromium (this ffmpeg has no drawtext).
//
//   renderSupers(supers, dir)  supers: [{ text, from, to }] in frames (from, to exclusive)
//
// Each is a strip (1920 wide, STRIP_H tall at y = STRIP_Y) of one frame a PNG
// in <dir>/<k>/0000.png ..., one per frame it is on: it fades in over 3 frames
// with a slight scale settle (not when it starts on frame 0: that frame is the
// poster) and out over its last 4. Text is centred in the central 1080 px of
// width, at one height for every super (SUPER_Y, the middle of the text): the
// upper third, clear of the pilots and enemies in the three shots they sit on
// (v5.md, B cut). One size for all, 92 px or whatever fits the widest.
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const SUPER_Y = 230
export const STRIP_H = 300
export const STRIP_Y = SUPER_Y - STRIP_H / 2
const W = 1920, SAFE = 1080, SIZE = 92, FADE_IN = 3, FADE_OUT = 4

export async function renderSupers(supers, dir) {
  const require = createRequire(join(process.env.PLAYWRIGHT_DIR ?? '.', 'package.json'))
  const { chromium } = require('playwright')
  const font = readFileSync(join(here, '../../assets/fonts/tektur-800.woff2')).toString('base64')
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXE })
  const page = await browser.newPage({ viewport: { width: W, height: 1080 } })
  await page.setContent(`<html><head><style>
    @font-face { font-family: 'TekturSuper'; font-weight: 800; src: url(data:font/woff2;base64,${font}) format('woff2'); }
    html, body { margin: 0; background: transparent; }
    #s { position: absolute; left: 0; width: ${W}px; top: calc(${SUPER_Y}px - .5em); transform-origin: 50% 50%; text-align: center; white-space: nowrap;
      font: 800 ${SIZE}px/1 'TekturSuper'; text-transform: uppercase; letter-spacing: .08em; padding-left: .08em; color: #e9f2ff;
      text-shadow: 0 0 14px rgba(140,210,255,.35), 0 3px 12px #000, 0 0 40px rgba(0,0,8,.75), 0 6px 28px rgba(0,0,8,.6); }
  </style></head><body><div id="s"></div></body></html>`)
  await page.evaluate(() => document.fonts.load("800 92px 'TekturSuper'"))
  // The text's own width at SIZE, to fit the widest into the central 1080 px.
  const widths = await page.evaluate(texts => texts.map(t => {
    const s = document.getElementById('s'); s.textContent = t
    const r = document.createRange(); r.selectNodeContents(s)
    return r.getBoundingClientRect().width
  }), supers.map(s => s.text))
  const size = Math.min(SIZE, Math.floor(SIZE * (SAFE - 40) / Math.max(...widths)))
  await page.evaluate(([px]) => { document.getElementById('s').style.fontSize = px + 'px' }, [size])
  const out = []
  for (const [k, s] of supers.entries()) {
    const d = join(dir, String(k)); mkdirSync(d, { recursive: true })
    await page.evaluate(t => { document.getElementById('s').textContent = t }, s.text)
    const n = s.to - s.from, seen = new Map() // identical frames (the hold) are written once and copied
    for (let j = 0; j < n; j++) {
      const a = s.from === 0 ? 1 : Math.min(1, (j + 1) / FADE_IN)
      const o = Math.min(a, (n - j) / FADE_OUT, 1)
      const sc = 1 + 0.05 * (1 - a) // settles down to 1 as it fades in
      const key = `${o.toFixed(3)}/${sc.toFixed(4)}`, file = join(d, String(j).padStart(4, '0') + '.png')
      if (seen.has(key)) { copyFileSync(seen.get(key), file); continue }
      await page.evaluate(([o, sc]) => { const e = document.getElementById('s'); e.style.opacity = o; e.style.transform = `scale(${sc})` }, [o, sc])
      await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: STRIP_Y, width: W, height: STRIP_H } })
      seen.set(key, file)
    }
    out.push({ dir: d, from: s.from, frames: n })
  }
  await browser.close()
  return { size, supers: out }
}
