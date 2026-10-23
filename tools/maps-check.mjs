#!/usr/bin/env node
// Room checks for every map, headless, against a running `npm start`:
//
//   node tools/maps-check.mjs [http://localhost:8123] [seed]
//
// For each map in src/maps.js:
//   walls    every wall plane lands, and a crawl along each axis of it stops
//            dead at the plane's outline (a rim or seam): no motion over the
//            last 60 fixed steps, still attached to the same wall, inside
//   drones   60 s fixed-step: every live drone inside the room every step
//   sight    Corner only: 200 point pairs per pair of arms, each more than
//            2*armHalf + junctionHalf out, walls only: every one blocked
//   counts   the cube maps still build 6 walls, 12 neon bars, 2 gates
//
// Written 2026-10-23 for the room refactor (world.cells). Playwright is not a
// dependency of the game: install it in a scratch directory and name that
// directory in PLAYWRIGHT_DIR, so package.json never grows a test runner.
import { createRequire } from 'node:module'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  process.exit(2)
}

const base = process.argv[2] || 'http://localhost:8123'
const seed = process.argv[3] || '1a2b3c4d'
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let failed = false

const page0 = await b.newPage()
await page0.goto(base)
await page0.waitForFunction(() => globalThis.BR && BR.world)
const maps = await page0.evaluate(async () => Object.keys((await import('./src/maps.js')).MAPS))
await page0.close()

for (const map of maps) {
  const page = await b.newPage({ viewport: { width: 320, height: 180 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(`${base}/?map=${map}&seed=${seed}`)
  await page.waitForFunction(() => globalThis.BR && BR.world)
  const r = await page.evaluate(async () => {
    BR.renderer.setAnimationLoop(null) // nothing steps the sim but us
    const { mulberry32 } = await import('./src/rng.js')
    const V = BR.camera.position.constructor
    const W = BR.world, P = BR.player, C = BR.combat, CFG = BR.CFG, dt = 1 / 60
    const walls = W.surfaces.filter(s => !s.userData.convex)
    const out = { walls: walls.length, gates: W.gates.length, bad: [] }
    let neon = 0
    BR.scene.traverse(o => { if (o.isMesh && o.geometry.type === 'BoxGeometry' && o.parent === BR.scene && o.material.color?.getHex() === BR.CYAN) neon++ })
    out.neon = neon

    // --- walls
    const keys = new Set()
    const inp = { dx: 0, dy: 0, running: false, firing: false, held: k => keys.has(k) }
    let landed = 0, crawls = 0
    for (const wall of walls) {
      const pos = wall.geometry.getAttribute('position')
      const nrm = new V().fromBufferAttribute(wall.geometry.getAttribute('normal'), 0)
      const ax = ['x', 'y', 'z'].filter(k => Math.abs(nrm[k]) < 0.5)
      const quads = []
      for (let i = 0; i < pos.count; i += 6) {
        const vs = [0, 1, 2, 3, 4, 5].map(k => new V().fromBufferAttribute(pos, i + k))
        const lo = vs.reduce((m, v) => m.min(v), vs[0].clone()), hi = vs.reduce((m, v) => m.max(v), vs[0].clone())
        quads.push({ lo, hi, c: lo.clone().add(hi).multiplyScalar(0.5) })
      }
      const covered = q => quads.some(o => ax.every(k => q[k] >= o.lo[k] - 1e-6 && q[k] <= o.hi[k] + 1e-6))
      for (const { c } of quads) {
        const from = c.clone().addScaledVector(nrm, 20)
        if (!W.inside(from)) continue
        const pre = W.sweep(from, nrm.clone().negate(), 21)
        // Nothing at all means the wall faces the wrong way: FrontSide, and
        // the raycaster culls back faces.
        if (!pre) { out.bad.push(`a ray straight at wall ${walls.indexOf(wall)} misses it`); continue }
        if (pre.object !== wall) continue // a rock in the way
        P.mode = 'flying'; P.host = null; P.ignore = null; P.ignoreT = 0
        P.pos.copy(from); P.vel.copy(nrm).multiplyScalar(-CFG.jumpSpeed)
        keys.clear()
        for (let i = 0; i < 300 && P.mode === 'flying'; i++) P.update(dt, inp)
        if (P.mode !== 'attached' || P.host !== wall) { out.bad.push(`no landing on wall ${walls.indexOf(wall)}`); continue }
        landed++
        const land = P.pos.clone()
        for (const k of ax) for (const sgn of [1, -1]) {
          const dir = new V(); dir[k] = sgn
          P.mode = 'attached'; P.host = wall; P.pos.copy(land); P.normal.copy(nrm)
          P.aimDir.copy(dir); P.heading.copy(dir); P.headingN.copy(nrm)
          keys.clear(); keys.add('KeyW')
          const hist = []
          for (let i = 0; i < 20000; i++) {
            P.update(dt, inp)
            hist.push(P.pos.clone())
            if (hist.length > 61 && hist[hist.length - 61].distanceTo(P.pos) < 1e-9) break
          }
          crawls++
          const jit = Math.max(...hist.slice(-60).map(p => p.distanceTo(P.pos)))
          // From the stop, how far along dir until the plane runs out?
          const q = P.pos.clone().addScaledVector(nrm, -CFG.playerRadius)
          let edge = 0
          while (edge < 200 && covered(q)) { q.addScaledVector(dir, 0.05); edge += 0.05 }
          if (!(P.mode === 'attached' && P.host === wall && jit < 1e-6 && W.inside(P.pos, -1e-3) && edge < 0.5)) {
            out.bad.push(`crawl on wall ${walls.indexOf(wall)} ${sgn > 0 ? '+' : '-'}${k}: mode ${P.mode}, jitter ${jit}, ${edge.toFixed(2)} m short of the edge`)
          }
        }
      }
    }
    out.landed = landed; out.crawls = crawls
    if (landed < walls.length) out.bad.push(`${landed} landings for ${walls.length} walls`)

    // --- drones
    W.play = mulberry32(7)
    for (const t of C.targets) C._respawn(t, true)
    let outside = 0, steps = 0
    for (let i = 0; i < 3600; i++) {
      C.update(dt, null)
      for (const t of C.targets) if (t.dead <= 0) { steps++; if (!W.inside(t.mesh.position)) outside++ }
    }
    out.droneSteps = steps
    if (outside) out.bad.push(`drones outside the room on ${outside} of ${steps} steps`)

    // --- sight (Corner)
    if (CFG.room === 'corner') {
      const rng = mulberry32(99)
      const { junctionHalf: J, armHalf: A } = CFG, E = J + CFG.armLen, deep = 2 * A + J
      const all = W.surfaces
      W.surfaces = walls // stars must not help
      const pt = axis => {
        const p = new V()
        for (const k of ['x', 'y', 'z']) p[k] = k === axis ? deep + rng() * (E - 2 - deep) : -A + 2 + rng() * (2 * A - 4)
        return p
      }
      let seen = 0, tested = 0
      for (const [a, c] of [['x', 'y'], ['y', 'z'], ['x', 'z']]) {
        for (let i = 0; i < 200; i++) {
          const p = pt(a), q = pt(c), d = q.clone().sub(p), L = d.length()
          tested++
          if (!W.sweep(p, d.divideScalar(L), L - 1e-4)) seen++
        }
      }
      W.surfaces = all
      out.sight = `${tested - seen}/${tested} blocked`
      if (seen) out.bad.push(`${seen} of ${tested} deep pairs in different arms see each other`)
    } else if (out.walls !== 6 || out.neon !== 12 || out.gates !== 2) {
      out.bad.push(`cube built ${out.walls} walls, ${out.neon} neon bars, ${out.gates} gates`)
    }
    return out
  })
  if (errors.length) r.bad.push(...errors.map(e => `console: ${e}`))
  const ok = r.bad.length === 0
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'} ${map}: ${r.walls} walls, ${r.neon} bars, ${r.gates} gates; ` +
    `${r.landed} landings, ${r.crawls} crawls; ${r.droneSteps} drone steps` + (r.sight ? `; sight ${r.sight}` : ''))
  for (const m of r.bad.slice(0, 8)) console.log('   ' + m)
  await page.close()
}

await b.close()
process.exit(failed ? 1 : 0)
