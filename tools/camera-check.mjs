#!/usr/bin/env node
// Where the chase camera ends up (src/camera.js), on every map, headless and
// seeded, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir with node_modules/playwright> \
//     node tools/camera-check.mjs [http://localhost:8123] [--json now.json] [--against before.json]
//                                                       (ONLY=<map>, SEED=<n>)
//
// Nothing is rendered. The sim is stepped at exactly 1/60 by hand, as
// tools/step.js does, from four kinds of run, most of them within a few
// metres of where two walls meet (a crease, a rim or a corner of the room)
// or of a star's edge:
//
//   stand    the body seated at such a place, the camera snapped (a respawn's
//            teleport frame) and left 12 frames to settle, looking every way:
//            a third of them anywhere, a third steeply up off the face (50-85
//            deg, the most the aim allows), a third along the crease
//   crawl    3 s from 2.5 m short of an edge toward it in taps (4 frames held,
//            5 let go), sideways with the crease to the side as you would
//            strafe along a lane, or straight at it, looking along it
//   land     a jump from 8-20 m out onto such a place, then 1 s on the face
//   clear    the control: seated mid-wall, 10 m from any other wall or star,
//            stood and then crawled 1 s, looking anywhere. Away from corners
//            the camera should not change at all, so --against wants these
//            identical to the bit
//
// and every frame of each it measures, all of the camera's own pose:
//
//   out      the camera is outside the room (World.inside) or inside a solid
//            (inside every face plane of a convex star or stone)
//   near     a corner of the near plane (0.1 m, 16:9) is, and `out` is not
//   wrong    the share of a 16x9 grid of view rays that START outside the room
//            or in a solid, so draw through the wall they are behind
//   void     the share of those that never come into the room inside 200 m:
//            black space or stars where a room should be
//   pilot    the body's centre off screen, and all of it (feet, centre, head)
//   speed    how far the camera moves and turns from one frame to the next
//            (m and deg a frame), crawl and land only, worst per run
//
// --json keeps every frame's camera pose; --against reads one kept from other
// code and says, for every frame that was not out or near there, how far the
// camera's position and turn differ now (0 is the same to the bit), and how
// each run's worst speed compares. Every run is seeded, so the same frame in
// both files is the same body, aim and input.
//
// Exits 1 if any frame is out or near. Written 2026-12-29 for a camera that
// came out through a side wall crawling along a crease on LANE: on the code
// before the fix 2-6% of frames were out, the whole of a crawl at worst, and
// standing still too; after it, none standing, and under 0.3% for up to 0.3 s
// after a landing or a fast swing (the camera's position easing).
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  process.exit(2)
}

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null }
const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:8123'
const SEED = Number(process.env.SEED ?? 1)
const MAPS = ['lane', 'bigstar', 'corner', 'airlock', 'blocks', 'torus', 'deep', 'lattice'].filter(m => !process.env.ONLY || m === process.env.ONLY)
const COUNTS = { clear: 250, stand: 1000, crawl: 64, land: 32 }
const KINDS = Object.keys(COUNTS)

// ---------------------------------------------------------------- in the page
async function probe({ SEED, COUNTS, KINDS }) {
  const { updateCamera, resetCamera } = await import('/src/camera.js')
  const { mulberry32 } = await import('/src/rng.js')
  BR.renderer.setAnimationLoop(null) // nothing steps the sim but us
  const W = BR.world, P = BR.player, CFG = BR.CFG, cam = BR.camera, dt = 1 / 60
  const V = cam.position.constructor, Q = cam.quaternion.constructor
  cam.aspect = 16 / 9; cam.updateProjectionMatrix()
  BR.scene.updateMatrixWorld(true)
  const rng = mulberry32(SEED * 7919 + 13)
  const rnd = (a, b) => a + rng() * (b - a)

  // Convex solids as face planes, world space: inside all of them is inside.
  const solids = W.surfaces.filter(s => s.userData.convex && s.geometry?.attributes?.position).map(s => {
    const g = s.geometry, pos = g.attributes.position, idx = g.index, planes = []
    const a = new V(), b = new V(), c = new V()
    const n = idx ? idx.count : pos.count
    for (let i = 0; i < n; i += 3) {
      const at = k => idx ? idx.getX(i + k) : i + k
      a.fromBufferAttribute(pos, at(0)).applyMatrix4(s.matrixWorld)
      b.fromBufferAttribute(pos, at(1)).applyMatrix4(s.matrixWorld)
      c.fromBufferAttribute(pos, at(2)).applyMatrix4(s.matrixWorld)
      const nn = new V().subVectors(b, a).cross(new V().subVectors(c, a))
      if (nn.lengthSq() < 1e-12) continue
      nn.normalize()
      planes.push([nn, nn.dot(a)])
    }
    if (!g.boundingSphere) g.computeBoundingSphere()
    return { planes, c: g.boundingSphere.center.clone().applyMatrix4(s.matrixWorld), r: g.boundingSphere.radius * s.matrixWorld.getMaxScaleOnAxis() }
  })
  const inSolid = p => solids.some(s => p.distanceTo(s.c) < s.r && s.planes.every(([n, d]) => n.dot(p) - d < 0))
  const bad = p => !W.inside(p) || inSolid(p)

  // A seat the game could put you in: inside the room, in no solid, and off a
  // stone's walls (World.clearWalls, as a crawl step is).
  function seatOn(host, p) {
    if (!host.userData.convex) { const s = W._seatInRoom(p); return W.inside(s.pos, -1e-3) && !inSolid(s.pos) ? s : null }
    const t = W.snapToSurface(host, p, null), s = { pos: t.pos.clone(), normal: t.normal.clone(), object: host }
    return W.clearWalls(host, s) && W.inside(s.pos, -1e-3) && !inSolid(s.pos) ? s : null
  }

  // ---- poses: a seat near an edge, and which way along it and toward it
  const quads = W.roomQuads
  const convex = W.surfaces.filter(s => s.userData.convex && W.stars.includes(s))
  function nearEdge() {
    if (quads.length && rng() < 0.8) {
      const q = quads[(rng() * quads.length) | 0]
      const d = rnd(0, 2.5), corner = rng() < 0.3
      let p, along, toward
      if (q.poly) {
        const m = q.poly.length / 2, i = (rng() * m) | 0, j = (i + 1) % m
        const ax = q.poly[2 * i], ay = q.poly[2 * i + 1], bx = q.poly[2 * j], by = q.poly[2 * j + 1]
        const L = Math.hypot(bx - ax, by - ay)
        if (L < 1e-3) return null
        const ex = (bx - ax) / L, ey = (by - ay) / L
        const t = corner ? (rng() < 0.5 ? rnd(0, 2.5) : L - rnd(0, 2.5)) : rnd(0, L)
        const x = ax + ex * t - ey * d, y = ay + ey * t + ex * d // inward is left of an anticlockwise edge
        p = q.o.clone().addScaledVector(q.u, x).addScaledVector(q.v, y)
        along = q.u.clone().multiplyScalar(ex).addScaledVector(q.v, ey)
        toward = q.u.clone().multiplyScalar(ey).addScaledVector(q.v, -ex)
      } else {
        const ax = ['x', 'y', 'z'].filter(k => q.n[k] === 0)
        const k = ax[(rng() * 2) | 0], o = ax[0] === k ? ax[1] : ax[0]
        const lo = rng() < 0.5
        p = new V(rnd(q.lo.x, q.hi.x), rnd(q.lo.y, q.hi.y), rnd(q.lo.z, q.hi.z))
        p[k] = lo ? Math.min(q.hi[k], q.lo[k] + d) : Math.max(q.lo[k], q.hi[k] - d)
        if (corner) p[o] = rng() < 0.5 ? Math.min(q.hi[o], q.lo[o] + rnd(0, 2.5)) : Math.max(q.lo[o], q.hi[o] - rnd(0, 2.5))
        along = new V(); along[o] = 1
        toward = new V(); toward[k] = lo ? -1 : 1
      }
      const s = seatOn(q.wall, p.addScaledVector(q.n, CFG.playerRadius))
      if (!s) return null
      along.projectOnPlane(s.normal); toward.projectOnPlane(s.normal)
      if (along.lengthSq() < 1e-6) return null
      return { host: s.object, pos: s.pos.clone(), normal: s.normal.clone(), along: along.normalize(), toward: toward.normalize() }
    }
    // A star or stone: a far point projected onto it lands on an edge or a corner most often.
    if (!convex.length) return null
    const star = convex[(rng() * convex.length) | 0]
    const r = star.userData.radius ?? 5
    const far = new V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(r * 3).add(star.position)
    const s = seatOn(star, far)
    if (!s) return null
    const along = new V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).projectOnPlane(s.normal)
    if (along.lengthSq() < 1e-6) return null
    along.normalize()
    return { host: star, pos: s.pos.clone(), normal: s.normal.clone(), along, toward: new V().crossVectors(along, s.normal) }
  }

  // An aim elev radians off the face, yaw radians round from `along`.
  const aimAt = (e, yaw, elev) => e.along.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(e.toward, Math.sin(yaw))
    .multiplyScalar(Math.cos(elev)).addScaledVector(e.normal, Math.sin(elev)).normalize()

  function seat(e, aim) {
    P.mode = 'attached'; P.host = e.host; P.ignore = null; P.ignoreT = 0
    P.pos.copy(e.pos); P.normal.copy(e.normal); P.bodyUp.copy(e.normal); P.landT = null
    P.vel.set(0, 0, 0); P.aimDir.copy(aim)
    P.heading.copy(aim).projectOnPlane(e.normal)
    if (P.heading.lengthSq() < 1e-6) P.heading.copy(e.along)
    P.heading.normalize(); P.headingN.copy(e.normal)
    resetCamera()
  }

  // ---- what each frame is measured for
  const fy = Math.tan(cam.fov * Math.PI / 360), fx = fy * cam.aspect, near = cam.near
  const nc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new V(x * fx * near, y * fy * near, -near))
  const tmp = new V(), dir = new V(), q0 = new Q(), p0 = new V()
  const frames = [], runs = []
  const tally = { frames: 0, out: 0, near: 0, wrong: 0, void: 0, worstWrong: 0, worstVoid: 0, off: 0, gone: 0, steep: 0, steepOff: 0, steepGone: 0 }
  const worstAt = []
  function grid() {
    let wrong = 0, lost = 0
    for (let i = 0; i < 16; i++) for (let j = 0; j < 9; j++) {
      dir.set(((i + 0.5) / 16 * 2 - 1) * fx, ((j + 0.5) / 9 * 2 - 1) * fy, -1).normalize().applyQuaternion(cam.quaternion)
      tmp.copy(cam.position).addScaledVector(dir, near)
      if (!bad(tmp)) continue
      wrong++
      let t = near, found = false
      while (t < 200 && !found) { t = Math.max(t * 1.12, t + 0.05); if (!bad(tmp.copy(cam.position).addScaledVector(dir, t))) found = true }
      if (!found) lost++
    }
    return [wrong / 144, lost / 144]
  }
  const ndc = p => { tmp.copy(p).project(cam); return Math.abs(tmp.x) <= 1 && Math.abs(tmp.y) <= 1 && tmp.z < 1 }
  function measure(kind, run, move) {
    cam.updateMatrixWorld()
    const out = bad(cam.position)
    let nearOut = false
    if (!out) for (const c of nc) if (bad(tmp.copy(c).applyMatrix4(cam.matrixWorld))) { nearOut = true; break }
    tally.frames++
    let wr = 0, vd = 0
    if (out || nearOut) {
      if (out) tally.out++; else tally.near++
      ;[wr, vd] = grid()
      if (wr) tally.wrong++
      if (vd) tally.void++
      tally.worstWrong = Math.max(tally.worstWrong, wr); tally.worstVoid = Math.max(tally.worstVoid, vd)
      if (worstAt.length < 4000) worstAt.push({ kind, run, out, room: !W.inside(cam.position), wrong: +wr.toFixed(3), void: +vd.toFixed(3), pos: P.pos.toArray().map(x => +x.toFixed(2)), normal: P.normal.toArray().map(x => +x.toFixed(2)), aim: P.aimDir.toArray().map(x => +x.toFixed(3)), cam: cam.position.toArray().map(x => +x.toFixed(2)) })
    }
    // The pilot: feet on the face, centre, head.
    if (P.grounded) {
      const c = ndc(P.pos)
      const any = c || ndc(p0.copy(P.pos).addScaledVector(P.bodyUp, -CFG.playerRadius)) || ndc(p0.copy(P.pos).addScaledVector(P.bodyUp, 0.8))
      if (!c) tally.off++
      if (!any) tally.gone++
      if (P.aimDir.dot(P.normal) > Math.sin(50 * Math.PI / 180)) { tally.steep++; if (!c) tally.steepOff++; if (!any) tally.steepGone++ }
    }
    let dp = 0, dr = 0
    if (move) { dp = cam.position.distanceTo(p0.copy(move.p)); dr = move.q.angleTo(cam.quaternion) * 180 / Math.PI; move.p.copy(cam.position); move.q.copy(cam.quaternion) }
    const p = cam.position, qq = cam.quaternion
    frames.push(p.x, p.y, p.z, qq.x, qq.y, qq.z, qq.w, out || nearOut ? 1 : 0, KINDS.indexOf(kind))
    return [dp, dr]
  }
  const step = (inp) => { P.update(dt, inp); updateCamera(cam, P, W, dt, { ads: 0, mag: 1 }) }

  // ---- clear: the control. Seated mid-wall, 10 m from any other wall or any
  // star (the boom is 6.2 m), looking anywhere; stood, then crawled 1 s.
  const boxDist = (lo, hi, p) => Math.hypot(Math.max(lo.x - p.x, 0, p.x - hi.x), Math.max(lo.y - p.y, 0, p.y - hi.y), Math.max(lo.z - p.z, 0, p.z - hi.z))
  const quadDist = (q, p) => {
    if (!q.poly) return boxDist(q.lo, q.hi, p)
    // A polygon by the rectangle round it, in its own plane: never further than the polygon.
    tmp.copy(p).sub(q.o)
    const x = tmp.dot(q.u), y = tmp.dot(q.v), z = tmp.dot(q.n), xs = q.poly.filter((_, i) => i % 2 === 0), ys = q.poly.filter((_, i) => i % 2)
    return Math.hypot(Math.max(Math.min(...xs) - x, 0, x - Math.max(...xs)), Math.max(Math.min(...ys) - y, 0, y - Math.max(...ys)), z)
  }
  function clearSeat() {
    const q = quads[(rng() * quads.length) | 0]
    const p = q.poly
      ? q.o.clone().addScaledVector(q.u, rnd(Math.min(...q.poly.filter((_, i) => i % 2 === 0)), Math.max(...q.poly.filter((_, i) => i % 2 === 0))))
        .addScaledVector(q.v, rnd(Math.min(...q.poly.filter((_, i) => i % 2)), Math.max(...q.poly.filter((_, i) => i % 2))))
      : new V(rnd(q.lo.x, q.hi.x), rnd(q.lo.y, q.hi.y), rnd(q.lo.z, q.hi.z))
    const s = seatOn(q.wall, p.addScaledVector(q.n, CFG.playerRadius))
    if (!s || s.normal.angleTo(q.n) > 1e-6) return null
    if (quads.some(o => o.n.dot(q.n) < 1 - 1e-9 && quadDist(o, s.pos) < 10)) return null
    if (W.surfaces.some(o => o.userData.convex && o.userData.bSphere && o.userData.bSphere.center.distanceTo(s.pos) < o.userData.bSphere.radius + 10)) return null
    const along = new V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).projectOnPlane(s.normal)
    if (along.lengthSq() < 1e-6) return null
    along.normalize()
    return { host: s.object, pos: s.pos.clone(), normal: s.normal.clone(), along, toward: new V().crossVectors(along, s.normal) }
  }
  const keys = new Set()
  const inp = { dx: 0, dy: 0, running: false, firing: false, held: k => keys.has(k) }
  for (let n = 0, tries = 0; quads.length && n < COUNTS.clear && tries < COUNTS.clear * 200; tries++) {
    const e = clearSeat(); if (!e) continue
    seat(e, aimAt(e, rnd(-Math.PI, Math.PI), rnd(-1.45, 1.45)))
    keys.clear()
    for (let k = 0; k < 12; k++) step(inp)
    measure('clear', n)
    keys.clear()
    for (let k = 0; k < 60; k++) { if (k % 9 === 0) keys.add(['KeyW', 'KeyA', 'KeyS', 'KeyD'][n % 4]); else if (k % 9 === 4) keys.clear(); step(inp) }
    measure('clear', n)
    n++
  }

  // ---- stand
  for (let n = 0, tries = 0; n < COUNTS.stand && tries < COUNTS.stand * 20; tries++) {
    const e = nearEdge(); if (!e) continue
    const r = rng()
    const aim = r < 1 / 3 ? aimAt(e, rnd(-Math.PI, Math.PI), rnd(-1.45, 1.45))
      : r < 2 / 3 ? aimAt(e, rnd(-Math.PI, Math.PI), rnd(50, 85) * Math.PI / 180)
      : aimAt(e, (rng() < 0.5 ? 0 : Math.PI) + rnd(-0.5, 0.5), rnd(-0.2, 0.6))
    seat(e, aim)
    keys.clear(); inp.dx = inp.dy = 0
    for (let k = 0; k < 12; k++) step(inp)
    measure('stand', n)
    n++
  }

  // ---- crawl in taps, and land
  const runOf = (kind, n) => { const r = { kind, n, frames: 0, dp: 0, dr: 0 }; runs.push(r); return r }
  for (let n = 0, tries = 0; n < COUNTS.crawl && tries < COUNTS.crawl * 20; tries++) {
    const e = nearEdge(); if (!e) continue
    // Back off 2.5 m from the edge, then reseat.
    const back = e.pos.clone().addScaledVector(e.toward, -2.5)
    const s = seatOn(e.host, back)
    if (!s) continue
    const f = { ...e, host: s.object ?? e.host, pos: s.pos.clone(), normal: s.normal.clone() }
    f.along = e.along.clone().projectOnPlane(f.normal); f.toward = e.toward.clone().projectOnPlane(f.normal)
    if (f.along.lengthSq() < 1e-6 || f.toward.lengthSq() < 1e-6) continue
    f.along.normalize(); f.toward.normalize()
    const sideways = rng() < 0.7
    const aim = sideways ? aimAt(f, (rng() < 0.5 ? 0 : Math.PI) + rnd(-0.35, 0.35), rnd(-0.15, 0.5))
      : aimAt(f, Math.PI / 2 + rnd(-0.6, 0.6), rnd(-0.15, rng() < 0.3 ? 1.45 : 0.5))
    seat(f, aim)
    keys.clear(); inp.dx = inp.dy = 0
    step(inp)
    const r = new V().crossVectors(P.heading, P.normal)
    const key = sideways ? (r.dot(f.toward) > 0 ? 'KeyD' : 'KeyA') : (P.heading.dot(f.toward) > 0 ? 'KeyW' : 'KeyS')
    const run = runOf('crawl', n)
    const move = { p: cam.position.clone(), q: cam.quaternion.clone() }
    for (let k = 0; k < 180; k++) {
      if (k % 9 === 0) keys.add(key); else if (k % 9 === 4) keys.delete(key)
      step(inp)
      const [dp, dr] = measure('crawl', n, move)
      run.frames++; run.dp = Math.max(run.dp, dp); run.dr = Math.max(run.dr, dr)
    }
    n++
  }
  for (let n = 0, tries = 0; n < COUNTS.land && tries < COUNTS.land * 40; tries++) {
    const e = nearEdge(); if (!e || e.host.userData.convex) continue
    const d = rnd(8, 20)
    const way = e.normal.clone().addScaledVector(e.along, rnd(-0.8, 0.8)).addScaledVector(e.toward, rnd(-0.8, 0.3)).normalize()
    const from = e.pos.clone().addScaledVector(way, d)
    if (!W.inside(from, 1) || inSolid(from)) continue
    const to = way.clone().negate()
    const hit = W.sweep(from, to, d + 2)
    if (!hit || hit.object !== e.host) continue
    P.mode = 'flying'; P.host = null; P.ignore = null; P.ignoreT = 0; P.landT = null
    P.pos.copy(from); P.vel.copy(to).multiplyScalar(CFG.jumpSpeed)
    P.aimDir.copy(rng() < 0.5 ? to : new V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize())
    resetCamera()
    keys.clear(); inp.dx = inp.dy = 0
    step(inp)
    const run = runOf('land', n)
    const move = { p: cam.position.clone(), q: cam.quaternion.clone() }
    let after = 0
    for (let k = 0; k < 300 && after < 60; k++) {
      step(inp)
      const [dp, dr] = measure('land', n, move)
      run.frames++; run.dp = Math.max(run.dp, dp); run.dr = Math.max(run.dr, dr)
      if (P.mode === 'attached') after++
    }
    n++
  }
  return { tally, worstAt, runs, frames }
}

// ---------------------------------------------------------------- node side
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const all = {}
// Four maps at a time: most of the wait is a page building its map.
const queue = [...MAPS]
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let map; (map = queue.shift());) {
    const page = await b.newPage({ viewport: { width: 320, height: 180 } })
    page.on('pageerror', e => console.error(`${map} pageerror:`, e.message))
    await page.goto(`${base}/?map=${map}&seed=1a2b3c4d`)
    await page.waitForFunction(() => globalThis.BR?.player && BR.world?.surfaces?.length)
    all[map] = await page.evaluate(probe, { SEED, COUNTS, KINDS })
    await page.close()
  }
}))
await b.close()

let failed = false
const pct = (k, n) => n ? `${(100 * k / n).toFixed(2)}%` : '-'
for (const map of MAPS) {
  const r = all[map], t = r.tally
  if (t.out || t.near) failed = true
  const worst = (k, f) => Math.max(0, ...r.runs.filter(x => x.kind === k).map(x => x[f]))
  console.log(`== ${map}: ${t.frames} frames`)
  console.log(`  out ${t.out} (${pct(t.out, t.frames)})  near ${t.near}  wrong>0 ${t.wrong} (worst ${(100 * t.worstWrong).toFixed(0)}% of the frame)  void>0 ${t.void} (worst ${(100 * t.worstVoid).toFixed(0)}%)`)
  console.log(`  pilot centre off screen ${pct(t.off, t.frames)}, all of it ${pct(t.gone, t.frames)}; looking 50+ deg up (${t.steep} frames): centre ${pct(t.steepOff, t.steep)}, all ${pct(t.steepGone, t.steep)}`)
  console.log(`  worst a frame: crawl ${worst('crawl', 'dp').toFixed(3)} m ${worst('crawl', 'dr').toFixed(2)} deg, land ${worst('land', 'dp').toFixed(3)} m ${worst('land', 'dr').toFixed(2)} deg`)
  for (const w of r.worstAt.filter(w => w.out).sort((a, b) => b.void - a.void).slice(0, 3)) console.log('   ', JSON.stringify(w))
}

const json = arg('--json')
if (json) writeFileSync(json, JSON.stringify(all))
const against = arg('--against')
if (against) {
  const old = JSON.parse(readFileSync(against, 'utf8'))
  console.log(`== against ${against}: frames that were not out or near there`)
  for (const map of MAPS) {
    const A = old[map]?.frames, B = all[map].frames
    if (!A || A.length !== B.length) { console.log(`  ${map}: not the same runs`); continue }
    const by = KINDS.map(() => ({ n: 0, same: 0, dp: 0, dr: 0 }))
    for (let i = 0; i < A.length; i += 9) {
      if (A[i + 7]) continue // out or near before: meant to change
      const k = by[A[i + 8]]
      k.n++
      let eq = true
      for (let j = 0; j < 7; j++) if (A[i + j] !== B[i + j]) eq = false
      if (eq) { k.same++; continue }
      k.dp = Math.max(k.dp, Math.hypot(A[i] - B[i], A[i + 1] - B[i + 1], A[i + 2] - B[i + 2]))
      const dot = Math.min(1, Math.abs(A[i + 3] * B[i + 3] + A[i + 4] * B[i + 4] + A[i + 5] * B[i + 5] + A[i + 6] * B[i + 6]))
      k.dr = Math.max(k.dr, 2 * Math.acos(dot) * 180 / Math.PI)
    }
    const line = by.map((k, i) => k.n ? `${KINDS[i]} ${k.same}/${k.n} the same${k.same < k.n ? ` (most ${k.dp.toFixed(3)} m, ${k.dr.toFixed(3)} deg)` : ''}` : '').filter(Boolean).join(', ')
    const ro = old[map].runs, rn = all[map].runs
    let faster = 0, mp = 0, mr = 0
    for (let i = 0; i < rn.length; i++) {
      if (rn[i].dp > ro[i].dp + 1e-9 || rn[i].dr > ro[i].dr + 1e-9) faster++
      mp = Math.max(mp, rn[i].dp - ro[i].dp); mr = Math.max(mr, rn[i].dr - ro[i].dr)
    }
    console.log(`  ${map}: ${line}`)
    console.log(`    crawls and landings with a faster worst frame: ${faster} of ${rn.length} (most +${mp.toFixed(3)} m, +${mr.toFixed(2)} deg)`)
  }
}
process.exit(failed ? 1 : 0)
