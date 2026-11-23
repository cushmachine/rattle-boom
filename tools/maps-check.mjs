#!/usr/bin/env node
// Room checks for every map, headless, against a running `npm start`:
//
//   node tools/maps-check.mjs [http://localhost:8123] [seed]
//
// For each map in src/maps.js:
//   walls    every wall plane lands; then from every wall quad, a crawl along
//            each axis of it and one slant, started 3 m short of where the
//            seat leaves that plane, CROSSES the seam or rim cleanly (World.
//            _seatInRoom): attached and inside on every step, no step longer
//            than the crawl asked for or under a third of it (a hop or a
//            stall), aim untouched, and the straight ones end square on the
//            next wall, facing back at you over a seam, away over a rim
//   seat     the seat is continuous: 40 000 points within a crawl step of the
//            walls, each against a point 2 mm off; the seat may move at most
//            2.5x that (a hop at a saddle measured 93x before the fix)
//   sight    Corner only: 200 point pairs per pair of arms, each more than
//            2*armHalf + junctionHalf out, walls only: every one blocked
//   counts   the cube maps still build 6 walls, 12 neon bars, 2 gates; LANE
//            every stone and cube, and eight stones in each gate's own cell
//   pairs    every ordered pair of maps, A then B in one page (a room's host
//            changing map in place, main.js setArena), builds exactly the
//            world a fresh boot of B builds from the same seed: walls, quads,
//            stars and where each one is. CORNER then BLOCKS used to build
//            the tube again, from Corner's keys left in CFG (maps.js applyMap)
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
    const W = BR.world, P = BR.player, CFG = BR.CFG, dt = 1 / 60
    const walls = W.surfaces.filter(s => !s.userData.convex)
    const out = { walls: walls.length, gates: W.gates.length, bad: [] }
    let neon = 0
    BR.scene.traverse(o => { if (o.isMesh && o.geometry.type === 'BoxGeometry' && o.parent === BR.scene && o.material.color?.getHex() === BR.CYAN) neon++ })
    out.neon = neon

    // --- walls
    const keys = new Set()
    const inp = { dx: 0, dy: 0, running: false, firing: false, held: k => keys.has(k) }
    let landed = 0, crawls = 0
    const kinds = { seam: 0, rim: 0 }
    for (const wall of walls) {
      const nrm = new V().fromBufferAttribute(wall.geometry.getAttribute('normal'), 0)
      const quads = W.roomQuads.filter(q => q.wall === wall)
      let hitOnce = false
      for (const q of quads) {
        const c = q.lo.clone().add(q.hi).multiplyScalar(0.5)
        const from = c.clone().addScaledVector(nrm, 20)
        if (!hitOnce && W.inside(from)) {
          const pre = W.sweep(from, nrm.clone().negate(), 21)
          // Nothing at all means the wall faces the wrong way: FrontSide, and
          // the raycaster culls back faces.
          if (!pre) out.bad.push(`a ray straight at wall ${walls.indexOf(wall)} misses it`)
          else if (pre.object === wall) {
            P.mode = 'flying'; P.host = null; P.ignore = null; P.ignoreT = 0
            P.pos.copy(from); P.vel.copy(nrm).multiplyScalar(-CFG.jumpSpeed)
            keys.clear()
            for (let i = 0; i < 300 && P.mode === 'flying'; i++) P.update(dt, inp)
            if (P.mode !== 'attached' || P.host !== wall) out.bad.push(`no landing on wall ${walls.indexOf(wall)}`)
            else { landed++; hitOnce = true }
          }
        }
        const ax = ['x', 'y', 'z'].filter(k => nrm[k] === 0)
        const dirs = []
        for (const k of ax) for (const sgn of [1, -1]) { const d = new V(); d[k] = sgn; dirs.push(d) }
        { const d = new V(); d[ax[0]] = 1; d[ax[1]] = 0.6; dirs.push(d.normalize()) }
        const surf = c.clone().addScaledVector(nrm, CFG.playerRadius)
        if (W._seatInRoom(surf).normal.angleTo(nrm) > 1e-3) continue // quad is all fillet
        for (const dir of dirs) {
          let t = 0
          while (t < 200 && W._seatInRoom(surf.clone().addScaledVector(dir, t + 3)).normal.angleTo(nrm) < 1e-3) t += 0.5
          if (t >= 200) continue
          const s0 = W._seatInRoom(surf.clone().addScaledVector(dir, t))
          P.mode = 'attached'; P.host = s0.object; P.pos.copy(s0.pos); P.normal.copy(nrm); P.bodyUp.copy(nrm); P.landT = null
          const aim = dir.clone().multiplyScalar(Math.cos(0.2)).addScaledVector(nrm, Math.sin(0.2)).normalize()
          P.aimDir.copy(aim); P.heading.copy(dir); P.headingN.copy(nrm)
          keys.clear(); keys.add('KeyW')
          const want = CFG.crawlSpeed * dt
          let last = P.pos.clone(), worst = 0, least = Infinity, kind = null, end = null, ok = true
          for (let i = 0; i < 150; i++) {
            P.update(dt, inp)
            const m = P.pos.distanceTo(last) / want
            worst = Math.max(worst, m); least = Math.min(least, m); last.copy(P.pos)
            if (P.mode !== 'attached' || !W.inside(P.pos, -1e-3)) ok = false
            const turn = P.normal.angleTo(nrm)
            if (!kind && turn > Math.PI / 4) kind = P.normal.dot(dir) > 0 ? 'rim' : 'seam'
            if (kind && !end && turn > Math.PI / 2 - 1e-3) end = P.normal.clone()
          }
          crawls++
          const slant = dir === dirs[dirs.length - 1]
          const square = end && Math.abs(end.dot(nrm)) < 2e-3 && (kind === 'rim' ? end.dot(dir) > 0.3 : end.dot(dir) < -0.3)
          if (kind) kinds[kind]++
          if (!ok || worst > 1.02 || least < 0.33 || P.aimDir.angleTo(aim) > 1e-9 || (!slant && !square)) {
            out.bad.push(`crawl ${dir.toArray().map(v => v.toFixed(2))} from ${s0.pos.toArray().map(v => v.toFixed(1))}: ` +
              `attached+inside ${ok}, steps ${least.toFixed(2)}-${worst.toFixed(2)}x, crossed ${kind}, ended ${end ? end.toArray().map(v => v.toFixed(2)) : 'mid-turn'}`)
          }
        }
      }
    }
    out.landed = landed; out.crawls = crawls; out.kinds = kinds
    if (landed < walls.length) out.bad.push(`${landed} landings for ${walls.length} walls`)

    // --- seat continuity
    {
      const rng = mulberry32(5), h = 0.002
      let worst = 0, at = null
      for (let i = 0; i < 40000; i++) {
        const q = W.roomQuads[(rng() * W.roomQuads.length) | 0]
        const p = new V(q.lo.x + rng() * (q.hi.x - q.lo.x), q.lo.y + rng() * (q.hi.y - q.lo.y), q.lo.z + rng() * (q.hi.z - q.lo.z))
        p.addScaledVector(q.n, CFG.playerRadius + (rng() - 0.5) * 0.3)
        for (const k of ['x', 'y', 'z']) if (q.n[k] === 0) p[k] += (rng() - 0.5) * 4
        if (!W.inside(p)) continue
        const a = W._seatInRoom(p)
        if (a.pos.distanceTo(p) > 0.15) continue
        const d = new V(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize().multiplyScalar(h)
        const L = W._seatInRoom(p.clone().add(d)).pos.distanceTo(a.pos) / h
        if (L > worst) { worst = L; at = p }
      }
      out.stretch = worst
      if (worst > 2.5) out.bad.push(`seat jumps ${worst.toFixed(1)}x near ${at.toArray().map(v => v.toFixed(2))}`)
    }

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
    } else if (CFG.room === 'lane') {
      // LANE is hand-placed: every stone and cube, the gates, and each
      // keep's eight stones in its gate's own cell (homeStars spawns there).
      const n = W.stones.length, cubes = W.stars.length - n
      if (out.gates !== 2 || n !== CFG.stones.length || cubes !== CFG.cubes.length) {
        out.bad.push(`lane built ${out.gates} gates, ${n} stones, ${cubes} cubes`)
      }
      for (const g of W.gates) {
        const cell = W.cells.find(c => c.containsPoint(g.pos))
        const own = W.stones.filter(s => cell.containsPoint(s.position)).length
        if (own !== 8) out.bad.push(`the gate at z ${g.pos.z.toFixed(0)} has ${own} stones in its cell, not 8`)
      }
      out.sight = `${n} stones, ${cubes} cubes`
    } else if (out.walls !== 6 || out.neon !== 12 || out.gates !== 2) {
      out.bad.push(`cube built ${out.walls} walls, ${out.neon} neon bars, ${out.gates} gates`)
    }
    return out
  })
  if (errors.length) r.bad.push(...errors.map(e => `console: ${e}`))
  const ok = r.bad.length === 0
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'} ${map}: ${r.walls} walls, ${r.neon} bars, ${r.gates} gates; ` +
    `${r.landed} landings, ${r.crawls} crawls over ${r.kinds.seam} seams and ${r.kinds.rim} rims, seat stretch ${r.stretch.toFixed(2)}x` + (r.sight ? `; sight ${r.sight}` : ''))
  for (const m of r.bad.slice(0, 8)) console.log('   ' + m)
  await page.close()
}

// --- pairs
// A world's fingerprint: its shape and every star, rounded past float noise.
const print = async (page, how) => page.evaluate(async how => {
  const fp = W => JSON.stringify({
    room: BR.CFG.room ?? null, half: BR.CFG.roomHalf,
    walls: W.surfaces.filter(s => !s.userData.convex).length, quads: W.roomQuads.length, gates: W.gates.length,
    stars: W.stars.map(s => [...s.position.toArray(), s.userData.radius].map(v => +v.toFixed(3))),
  })
  if (!how) return fp(BR.world)
  const [{ applyMap }, { World }, THREE] = await Promise.all([import('./src/maps.js'), import('./src/world.js'), import('three')])
  const out = {}
  for (const [a, to] of how.pairs) {
    applyMap(a)
    new World(new THREE.Scene(), how.seed) // built, so anything A leaves behind is left
    applyMap(to)
    out[`${a}>${to}`] = fp(new World(new THREE.Scene(), how.seed))
  }
  return out
}, how)
const fresh = {}
for (const map of maps) {
  const page = await b.newPage({ viewport: { width: 160, height: 90 } })
  await page.goto(`${base}/?map=${map}&seed=${seed}`)
  await page.waitForFunction(() => globalThis.BR && BR.world)
  fresh[map] = await print(page)
  await page.close()
}
const page = await b.newPage({ viewport: { width: 160, height: 90 } })
await page.goto(`${base}/?seed=${seed}`)
await page.waitForFunction(() => globalThis.BR && BR.world)
const n = await page.evaluate(() => BR.world.seed)
const pairs = maps.flatMap(a => maps.map(to => [a, to]))
const got = await print(page, { pairs, seed: n })
await page.close()
const wrong = pairs.filter(([a, to]) => got[`${a}>${to}`] !== fresh[to]).map(([a, to]) => `${a} then ${to}`)
failed ||= wrong.length > 0
console.log(`${wrong.length ? 'FAIL' : 'PASS'} pairs: ${pairs.length - wrong.length}/${pairs.length} ordered map pairs build what a fresh boot builds` +
  (wrong.length ? `; wrong: ${wrong.join(', ')}` : ''))

await b.close()
process.exit(failed ? 1 : 0)
