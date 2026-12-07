#!/usr/bin/env node
// Production build for Cloudflare Workers Static Assets (`dist/`).
// Bundles & tree-shakes src/ + vendored three.js with content-hashed filenames,
// minifies CSS, transcodes WAV/OGG SFX to universal MP3 (if ffmpeg is present),
// and emits Cloudflare `_headers` for security & caching.
//
// `npm start` continues to serve raw src/ directly for zero-build dev & tools/.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import * as esbuild from 'esbuild'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIST = path.join(ROOT, 'dist')
const APP = path.join(DIST, 'app')

fs.rmSync(DIST, { recursive: true, force: true })
fs.mkdirSync(APP, { recursive: true })

// Detect ffmpeg for WAV/OGG -> MP3 transcoding (universal Safari + Chrome + Firefox)
let hasFfmpeg = false
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
  hasFfmpeg = true
} catch {}

// 1. Bundle & minify JS (resolving bare `three` specifiers to vendor/three/)
const vendorThreePlugin = {
  name: 'vendor-three',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, () => ({
      path: path.join(ROOT, 'vendor/three/three.module.js'),
    }))
    build.onResolve({ filter: /^three\/addons\// }, args => ({
      path: path.join(ROOT, 'vendor/three/addons', args.path.slice('three/addons/'.length)),
    }))
  },
}

// Optional feedback widget config (disabled for forks when FEEDBACK_HOSTS is empty).
const feedbackHosts = (process.env.FEEDBACK_HOSTS ?? 'rattleboom.com,www.rattleboom.com')
  .split(',').map(s => s.trim()).filter(Boolean)
const feedbackProject = process.env.FEEDBACK_PROJECT ?? 'RB'
const hasFeedback = feedbackHosts.length > 0

const jsResult = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src/main.js')],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  splitting: true,
  outdir: APP,
  entryNames: '[name].[hash]',
  chunkNames: 'chunk.[hash]',
  metafile: true,
  define: {
    ...(hasFfmpeg ? { __SFX_EXT__: '"mp3"' } : {}),
    __FEEDBACK_HOSTS__: JSON.stringify(feedbackHosts),
    __FEEDBACK_PROJECT__: JSON.stringify(feedbackProject),
  },
  plugins: [vendorThreePlugin],
})

const jsEntry = Object.keys(jsResult.metafile.outputs)
  .find(p => path.basename(p).startsWith('main.') && p.endsWith('.js'))
const jsRel = path.relative(DIST, path.resolve(ROOT, jsEntry)).replace(/\\/g, '/')

// 2. Minify & hash CSS (rewrite relative `assets/` URLs for `app/` subdir)
const rawCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')
  .replace(/url\((['"]?)assets\//g, 'url($1../assets/')
const minCss = (await esbuild.transform(rawCss, { loader: 'css', minify: true })).code
const cssHash = crypto.createHash('sha256').update(minCss).digest('hex').slice(0, 8)
const cssRel = `app/styles.${cssHash}.css`
fs.writeFileSync(path.join(DIST, cssRel), minCss)

// 3. Emit dist/index.html pointing to hashed JS/CSS (importmap no longer needed)
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
html = html
  .replace(/<link rel="stylesheet" href="styles\.css">/, `<link rel="stylesheet" href="${cssRel}">`)
  .replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '')
  .replace(/boot\.src\s*=\s*'src\/main\.js'/, `boot.src = '${jsRel}'`)
fs.writeFileSync(path.join(DIST, 'index.html'), html)

// 4. Copy static runtime assets (fonts, models, og.png) — skipping docs/sources
function copyAsset(rel) {
  const src = path.join(ROOT, rel)
  const dst = path.join(DIST, rel)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)
}

copyAsset('og.png')
if (fs.existsSync(path.join(ROOT, 'assets/player.glb'))) copyAsset('assets/player.glb')
for (const f of fs.readdirSync(path.join(ROOT, 'assets/fonts'))) {
  if (f.endsWith('.woff2') || f.startsWith('OFL-')) copyAsset(`assets/fonts/${f}`)
}
for (const f of fs.readdirSync(path.join(ROOT, 'assets/guns'))) {
  if (f.endsWith('.glb')) copyAsset(`assets/guns/${f}`)
}

// 5. Copy or transcode SFX
const sfxSrcDir = path.join(ROOT, 'assets/sfx')
const sfxDstDir = path.join(DIST, 'assets/sfx')
fs.mkdirSync(sfxDstDir, { recursive: true })
let sfxRawBytes = 0, sfxOutBytes = 0
for (const f of fs.readdirSync(sfxSrcDir)) {
  if (!/\.(wav|ogg|mp3)$/i.test(f)) continue
  const inPath = path.join(sfxSrcDir, f)
  sfxRawBytes += fs.statSync(inPath).size
  if (hasFfmpeg && /\.(wav|ogg)$/i.test(f)) {
    const outPath = path.join(sfxDstDir, f.replace(/\.(wav|ogg)$/i, '.mp3'))
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', inPath, '-codec:a', 'libmp3lame', '-b:a', '128k', outPath])
    sfxOutBytes += fs.statSync(outPath).size
  } else {
    const outPath = path.join(sfxDstDir, f)
    fs.copyFileSync(inPath, outPath)
    sfxOutBytes += fs.statSync(outPath).size
  }
}

// 6. Emit Cloudflare Static Assets `_headers` (security + immutable caching)
const csp = hasFeedback
  ? "default-src 'self'; script-src 'self' 'unsafe-inline' https://clish.dev https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://clish.dev; img-src 'self' data: blob:; connect-src 'self' blob: wss: ws: https://clish.dev https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  : "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: wss: ws:; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"

const headers = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: ${csp}

/
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache

/app/*
  Cache-Control: public, max-age=31536000, immutable

/assets/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`
fs.writeFileSync(path.join(DIST, '_headers'), headers)

const jsBytes = Object.values(jsResult.metafile.outputs).reduce((s, o) => s + o.bytes, 0)
console.log(
  `Built dist/:\n` +
  `  JS:  ${jsRel} (${(jsBytes / 1024).toFixed(1)} KB minified across ${Object.keys(jsResult.metafile.outputs).length} file(s))\n` +
  `  CSS: ${cssRel} (${(Buffer.byteLength(minCss) / 1024).toFixed(1)} KB minified)\n` +
  `  SFX: ${(sfxRawBytes / 1024).toFixed(0)} KB -> ${(sfxOutBytes / 1024).toFixed(0)} KB (${hasFfmpeg ? 'MP3 128k' : 'copied'})`
)
