#!/usr/bin/env node
// Room checks for every map, headless, against a running `npm start`:
//
//   node tools/maps-check.mjs [http://localhost:8123] [seed]      (ONLY=<map> for one map)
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
//   counts   the cube maps still build 6 walls, 12 neon bars (BLOCKS none on
//            the high look: src/hall.js), 2 gates; LANE
//            every stone and cube, and eight stones in each gate's own cell
//   torus    TORUS's walls are flat panels at any angle (polygon quads), and
//            the walls check above crawls them along each panel's own axes:
//            over a 15 deg crease it must end seated flat on the next panel.
//            Then its counts, a twin for every cube half a turn about the
//            axis, and how far round the ring the tread sees, walls only
//   deep     DEEP builds no walls and two gates; every rock has its twin
//            turned half a turn about x and sits in the field; every rock can
//            be reached in hops of at most 30 m; and a jump straight out off
//            the fringe is lost past the margin, in the time the margin says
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
const maps = (await page0.evaluate(async () => Object.keys((await import('./src/maps.js')).MAPS))).filter(m => !process.env.ONLY || m === process.env.ONLY)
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
    const V = BR.camera.position.constructor, THREE_Q = BR.camera.quaternion.constructor
    const W = BR.world, P = BR.player, CFG = BR.CFG, dt = 1 / 60
    const walls = W.surfaces.filter(s => !s.userData.convex)
    const out = { walls: walls.length, gates: W.gates.length, bad: [] }
    let neon = 0
    BR.scene.traverse(o => {
      if (o.userData?.neon) { neon += o.isInstancedMesh ? o.count : 1; return }
      if (o.isMesh && o.geometry.type === 'BoxGeometry' && o.parent === BR.scene && o.material.color?.getHex() === BR.CYAN) neon++
    })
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
        const c = q.poly ? q.o.clone() : q.lo.clone().add(q.hi).multiplyScalar(0.5)
        // 20 m off, or nearer where 20 is out of the room (TORUS's spokes) or
        // a star is between (a cube in the middle of TORUS's 28 m tube).
        const off = [20, 10, 5].find(d => {
          const f = c.clone().addScaledVector(nrm, d)
          return W.inside(f) && W.sweep(f, nrm.clone().negate(), d + 1)?.object === wall
        }) ?? 20
        const from = c.clone().addScaledVector(nrm, off)
        if (!hitOnce && W.inside(from)) {
          const pre = W.sweep(from, nrm.clone().negate(), off + 1)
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
        const dirs = []
        if (q.poly) {
          dirs.push(q.u.clone(), q.u.clone().negate(), q.v.clone(), q.v.clone().negate(), q.u.clone().addScaledVector(q.v, 0.6).normalize())
        } else {
          const ax = ['x', 'y', 'z'].filter(k => nrm[k] === 0)
          for (const k of ax) for (const sgn of [1, -1]) { const d = new V(); d[k] = sgn; dirs.push(d) }
          { const d = new V(); d[ax[0]] = 1; d[ax[1]] = 0.6; dirs.push(d.normalize()) }
        }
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
          let last = P.pos.clone(), worst = 0, least = Infinity, kind = null, end = null, ok = true, reached = null, leaving = null
          const was = new V()
          for (let i = 0; i < 150; i++) {
            was.copy(P.normal)
            P.update(dt, inp)
            // On angled panels (TORUS) the aim rolls with the floor, as a
            // player's does who looks where they go. Held still in the world,
            // it turns the heading straight back over any rim past 90 deg
            // (a spoke's mouth meets the next inner panel at 105): that is
            // the aim's contract with the heading, on every map, and not what
            // this crawl is here to test, which is whether the seat carries
            // the body over.
            if (q.poly) P.aimDir.applyQuaternion(new THREE_Q().setFromUnitVectors(was, P.normal))
            const m = P.pos.distanceTo(last) / want
            worst = Math.max(worst, m); least = Math.min(least, m); last.copy(P.pos)
            if (P.mode !== 'attached' || !W.inside(P.pos, -1e-3)) ok = false
            const turn = P.normal.angleTo(nrm)
            if (!kind && turn > Math.PI / 4) kind = P.normal.dot(dir) > 0 ? 'rim' : 'seam'
            if (kind && !end && turn > Math.PI / 2 - 1e-3) end = P.normal.clone()
            // On a panel at any angle (TORUS), crossing is reaching the next
            // panel flat, as reaching 90 deg is above: the first frame the
            // normal has moved and sits square on some other quad. (Held still,
            // the aim then turns the heading back over a rim, on every map.)
            if (q.poly && !reached && P.normal.angleTo(nrm) > 0.05 && W.roomQuads.some(o => o.n.dot(P.normal) > 1 - 1e-6)) reached = P.normal.clone()
            if (q.poly && !leaving && P.normal.angleTo(nrm) > 0.05) leaving = P.normal.clone()
          }
          crawls++
          const slant = dir === dirs[dirs.length - 1]
          let square = end && Math.abs(end.dot(nrm)) < 2e-3 && (kind === 'rim' ? end.dot(dir) > 0.3 : end.dot(dir) < -0.3)
          let glancing = false
          if (q.poly) {
            // A shallow crease never turns 45 deg: it is crossed when the
            // normal has moved and come to rest flat on another panel. A
            // crawl that meets its crease more than 30 deg off square (straight
            // across a side wall's ring into the curved tread) runs along it
            // instead, as the diagonal crawl does on every map: it must only
            // stay on and inside, without a hop or a stall.
            const tilt = leaving && leaving.clone().projectOnPlane(nrm)
            glancing = !tilt || tilt.lengthSq() < 1e-8 || Math.abs(tilt.normalize().dot(dir)) < Math.cos(Math.PI / 6)
            if (reached) kind = reached.dot(dir) > 0 ? 'rim' : 'seam'
            else if (leaving) kind = leaving.dot(dir) > 0 ? 'rim' : 'seam'
            end = reached
            square = !!reached
          }
          if (kind) kinds[kind]++
          if (!ok || worst > 1.02 || least < 0.33 || (!q.poly && P.aimDir.angleTo(aim) > 1e-9) || (!slant && !glancing && !square)) {
            out.bad.push(`crawl ${dir.toArray().map(v => v.toFixed(2))} from ${s0.pos.toArray().map(v => v.toFixed(1))}: ` +
              `attached+inside ${ok}, steps ${least.toFixed(2)}-${worst.toFixed(2)}x, crossed ${kind}, ended ${end ? end.toArray().map(v => v.toFixed(2)) : 'mid-turn'}`)
          }
        }
      }
    }
    out.landed = landed; out.crawls = crawls; out.kinds = kinds
    if (landed < walls.length) out.bad.push(`${landed} landings for ${walls.length} walls`)

    // --- seat continuity
    out.stretch = 0
    if (W.roomQuads.length) {
      const rng = mulberry32(5), h = 0.002
      let worst = 0, at = null
      for (let i = 0; i < 40000; i++) {
        const q = W.roomQuads[(rng() * W.roomQuads.length) | 0]
        let p
        if (q.poly) {
          const xs = q.poly.filter((_, i) => i % 2 === 0), ys = q.poly.filter((_, i) => i % 2 === 1)
          const x = Math.min(...xs) - 2 + rng() * (Math.max(...xs) - Math.min(...xs) + 4)
          const y = Math.min(...ys) - 2 + rng() * (Math.max(...ys) - Math.min(...ys) + 4)
          p = q.o.clone().addScaledVector(q.u, x).addScaledVector(q.v, y).addScaledVector(q.n, CFG.playerRadius + (rng() - 0.5) * 0.3)
        } else {
          p = new V(q.lo.x + rng() * (q.hi.x - q.lo.x), q.lo.y + rng() * (q.hi.y - q.lo.y), q.lo.z + rng() * (q.hi.z - q.lo.z))
          p.addScaledVector(q.n, CFG.playerRadius + (rng() - 0.5) * 0.3)
          for (const k of ['x', 'y', 'z']) if (q.n[k] === 0) p[k] += (rng() - 0.5) * 4
        }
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
    } else if (CFG.room === 'torus') {
      const S = W.stars, Rc = CFG.wheelRadius, Ro = Rc + CFG.wheelWidth / 2, Ri = Rc - CFG.wheelWidth / 2
      if (out.walls !== 64 || out.gates !== 2) out.bad.push(`torus built ${out.walls} walls, ${out.gates} gates`)
      if (S.length !== CFG.starCount) out.bad.push(`torus dealt ${S.length} cubes of ${CFG.starCount}`)
      for (const s of S) {
        const t = new V(-s.position.x, s.position.y, -s.position.z)
        if (!S.some(o => o.position.distanceTo(t) < 1e-6)) out.bad.push(`the cube at ${s.position.toArray().map(v => v.toFixed(1))} has no twin`)
        if (!W.inside(s.position, s.userData.radius + 2)) out.bad.push(`a cube within 2 m of a wall at ${s.position.toArray().map(v => v.toFixed(1))}`)
      }
      // How far round the tread sees, walls only: from an eye 1.6 m over the
      // tread at the cyan gate, the farthest point 1.6 m over the tread ahead
      // that a straight line reaches. The sketch says about 92 deg at 75 m.
      const all = W.surfaces
      W.surfaces = walls
      const g = CFG.wheelGate, pt = (a, h) => new V(Math.cos(a) * (Ro - h), 0, Math.sin(a) * (Ro - h))
      const eye = pt(g, 1.6)
      let seen = 0
      for (let a = 1; a < 180; a += 0.5) {
        const q = pt(g + (a * Math.PI) / 180, 1.6), d = q.clone().sub(eye), L = d.length()
        if (W.sweep(eye, d.divideScalar(L), L - 0.05)) break
        seen = a
      }
      W.surfaces = all
      const gatesSee = !W.sweep(W.gates[0].pos, W.gates[1].pos.clone().sub(W.gates[0].pos).normalize(), W.gates[0].pos.distanceTo(W.gates[1].pos) - 1)
      if (gatesSee) out.bad.push('the gates see each other')
      out.sight = `${S.length} cubes, the tread sees ${seen} deg round, gates ${gatesSee ? 'SEE' : 'do not see'} each other`
    } else if (CFG.room === 'deep') {
      const S = W.stars, near = (a, b) => a.distanceTo(b) < 1e-6
      if (out.walls || out.neon || out.gates !== 2 || W.roomQuads.length || !W.open) {
        out.bad.push(`deep built ${out.walls} walls, ${out.neon} bars, ${out.gates} gates`)
      }
      const want = 2 + 2 * Math.round(CFG.starCount / 2)
      if (S.length < 0.9 * want) out.bad.push(`deep dealt ${S.length} rocks of ${want}`)
      for (const s of S) {
        const t = new V(s.position.x, -s.position.y, -s.position.z)
        if (!S.some(o => near(o.position, t) && Math.abs(o.userData.radius - s.userData.radius) < 1e-9)) {
          out.bad.push(`the rock at ${s.position.toArray().map(v => v.toFixed(1))} has no twin`)
        }
        if (!W.inside(s.position, CFG.deepMargin)) out.bad.push(`a rock outside the field at ${s.position.toArray().map(v => v.toFixed(1))}`)
      }
      // Hops: how far apart two rocks are along the line between them, off
      // each one's own vertices (the turn is baked into them). The longest hop
      // you must take to reach every rock is the widest edge of the minimum
      // spanning tree.
      const verts = S.map(s => { const a = s.geometry.getAttribute('position'); return Array.from({ length: a.count }, (_, i) => new V().fromBufferAttribute(a, i)) })
      const sup = (i, u) => Math.max(...verts[i].map(v => v.dot(u)))
      const hop = (i, j) => {
        const u = S[j].position.clone().sub(S[i].position), L = u.length()
        u.divideScalar(L)
        return Math.max(0, L - sup(i, u) - sup(j, u.clone().negate()))
      }
      const inTree = new Set([0]), best = S.map((_, j) => hop(0, j))
      let widest = 0
      while (inTree.size < S.length) {
        let k = -1
        for (let j = 0; j < S.length; j++) if (!inTree.has(j) && (k < 0 || best[j] < best[k])) k = j
        widest = Math.max(widest, best[k])
        inTree.add(k)
        for (let j = 0; j < S.length; j++) if (!inTree.has(j)) best[j] = Math.min(best[j], hop(k, j))
      }
      if (widest > 30) out.bad.push(`a rock is ${widest.toFixed(1)} m from the rest`)
      // Off the fringe: the rock furthest out, straight off its centre, at a
      // jump's speed. Nothing to land on, lost within (distance to the edge of
      // the margin) / jumpSpeed, and inside every frame before that.
      const [ax, ay, az] = CFG.deepField
      const rho = p => Math.hypot(p.x / ax, p.y / ay, p.z / az)
      const far = S.reduce((a, b) => (rho(a.position) > rho(b.position) ? a : b))
      const out1 = far.position.clone().divide(new V(ax * ax, ay * ay, az * az)).normalize()
      P.mode = 'flying'; P.host = null; P.ignore = far; P.ignoreT = 1
      P.pos.copy(far.position).addScaledVector(out1, far.userData.radius + 1)
      P.vel.copy(out1).multiplyScalar(CFG.jumpSpeed)
      const keys = new Set(), inp = { dx: 0, dy: 0, running: false, firing: false, held: k => keys.has(k) }
      let t = 0
      while (W.inside(P.pos) && P.mode === 'flying' && t < 30) { P.update(dt, inp); t += dt }
      if (P.mode !== 'flying') out.bad.push(`a jump off the fringe landed on something`)
      else if (W.inside(P.pos)) out.bad.push(`a jump off the fringe was still inside after ${t.toFixed(1)} s`)
      if (W.inside(new V(0, 0, 0)) !== true || W.inside(new V(0, 0, az + CFG.deepMargin + 1))) out.bad.push('inside() has the egg wrong')
      out.sight = `${S.length} rocks, longest hop ${widest.toFixed(1)} m, off the fringe lost in ${t.toFixed(1)} s`
    } else if (CFG.room === 'airlock') {
      const S = W.stars, near = (a, b) => a.distanceTo(b) < 1e-6
      if (out.gates !== 2) out.bad.push(`airlock built ${out.gates} gates`)
      const want = 2 + 2 * Math.round(CFG.starCount / 2)
      if (S.length !== want) out.bad.push(`airlock dealt ${S.length} cubes of ${want}`)
      for (const s of S) {
        const t = new V(s.position.x, -s.position.y, -s.position.z)
        if (!S.some(o => near(o.position, t) && Math.abs(o.userData.radius - s.userData.radius) < 1e-9)) {
          out.bad.push(`the cube at ${s.position.toArray().map(v => v.toFixed(1))} has no twin`)
        }
        if (!W.inside(s.position, s.userData.radius + 1)) out.bad.push(`a cube too close to a wall at ${s.position.toArray().map(v => v.toFixed(1))}`)
      }
      // Every one of the 5 passages (center bore + 4 corner ducts) must be open
      // straight through the bulkhead, walls only, while a bulkhead pillar blocks.
      const all = W.surfaces
      W.surfaces = walls
      const A = CFG.airVentAt, z0 = -CFG.airBulk - 6, len = (CFG.airBulk + 6) * 2
      const holes = [[0, 0], [-A, -A], [A, -A], [-A, A], [A, A]]
      let open = 0
      for (const [x, y] of holes) if (!W.sweep(new V(x, y, z0), new V(0, 0, 1), len)) open++
      const pillarBlocked = !!W.sweep(new V(0, 22, z0), new V(0, 0, 1), len)
      W.surfaces = all
      if (open !== 5) out.bad.push(`only ${open}/5 airlock passages are open`)
      if (!pillarBlocked) out.bad.push('the bulkhead pillar failed to block a ray')
      out.sight = `${S.length} cubes, ${open}/5 passages open, bulkhead solid`
    } else if (CFG.room === 'lattice') {
      const S = W.stars, near = (a, b) => a.distanceTo(b) < 1e-6
      if (!W.open || out.gates !== 2 || !W.roomQuads.length) {
        out.bad.push(`lattice built open=${W.open}, ${out.gates} gates, ${W.roomQuads.length} quads`)
      }
      if (S.length !== 10) out.bad.push(`lattice dealt ${S.length} cubes of 10`)
      for (const s of S) {
        const t = new V(s.position.x, -s.position.y, -s.position.z)
        if (!S.some(o => near(o.position, t) && Math.abs(o.userData.radius - s.userData.radius) < 1e-9)) {
          out.bad.push(`the cube at ${s.position.toArray().map(v => v.toFixed(1))} has no twin`)
        }
        if (!W.inside(s.position, s.userData.radius + 1)) out.bad.push(`a cube too close to a girder at ${s.position.toArray().map(v => v.toFixed(1))}`)
      }
      if (W.inside(new V(0, 0, 0)) !== false) out.bad.push('origin inside center girder should not be free')
      if (W.inside(new V(22, 22, 22)) !== true) out.bad.push('bay center should be free')
      if (W.inside(new V(0, 0, CFG.latField[2] + 5)) !== false) out.bad.push('outside latField should be lost')
      out.sight = `${S.length} cubes, ${out.walls} girder faces, open-space bounds ok`
    } else if (out.walls !== 6 || (out.neon !== 12 && !W.station) || out.gates !== 2) {
      out.bad.push(`cube built ${out.walls} walls, ${out.neon} neon bars, ${out.gates} gates`)
    }
    return out
  })
  if (errors.length) r.bad.push(...errors.map(e => `console: ${e}`))
  const ok = r.bad.length === 0
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'} ${map}: ${r.walls} walls, ${r.neon} bars, ${r.gates} gates; ` +
    `${r.landed} landings, ${r.crawls} crawls over ${r.kinds.seam} seams and ${r.kinds.rim} rims, seat stretch ${r.stretch.toFixed(2)}x` + (r.sight ? `; sight ${r.sight}` : ''))
  for (const m of r.bad.slice(0, +(process.env.BAD ?? 8))) console.log('   ' + m)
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
