#!/usr/bin/env node
// The limp corpse (fx.js LIMP), headless, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/ragdoll-check.mjs [http://localhost:8123]
//
// Loads BLOCKS as a breacher, stops the render loop, seeds Math.random, and
// throws corpses of your own body with BR.fx.corpse, stepping BR.fx.update by
// hand. Bones are read off the corpse by name, never off the ragdoll's own
// bookkeeping, so the springs can be built any way as long as this holds:
//
//   rig      every bone the rig names (model.bones) is found on the corpse, 18+
//   limp     within 0.5 s the neck, head, spine, arms, forearms, thighs and
//            knees have each turned 3+ degrees off the death pose
//   settle   at 1.5 s no joint turns faster than 15 deg/s and each is within
//            12 deg of where a corpse with no kick and no spin comes to rest;
//            that rest is the posture its draws asked for: knees and elbows
//            inside FLOAT's ranges (fx.js), thighs a sensible way off the pelvis
//   variety  six seeds come to rest in postures that differ pairwise, over
//            the major joints, by 12+ deg on average
//   arms     over 24 seeds no upper arm rests more than 65 deg behind the
//            chest: about as far back as a shoulder goes
//   sane     every frame: finite, unit quaternions, no bone's scale touched,
//            knees and elbows bent between 0 and 150 deg the way they bend;
//            a limb that died straight bends the same way (within 30 deg) as
//            one that died bent
//   headless the head stays at 0.001 and the neck keeps leaking
//   seed     the same seed gives bit-identical bones after 90 frames, in one
//            page and in a fresh one
//   coarse   at 50 ms a step it stays finite, inside the limits, and settles
//   cost     8 corpses at once: mean fx.update(1/60) next to 8 stiff ones,
//            under 0.5 ms more; and what corpse() itself costs
//   flash    the kill leaves the corpse's guns as they were: no white flash on them
//   blocks   a body with no rig still makes a corpse, stiff, without error
//   gone     every corpse is disposed at the end of its life
//
// Exits 1 on any FAIL. Playwright is found as in tools/maps-check.mjs.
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

const base = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '')
let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${info === undefined ? '' : `  [${typeof info === 'string' ? info : JSON.stringify(info)}]`}`); if (!ok) failed++ }
async function check(name, fn) {
  try { const [ok, info] = await fn(); say(!!ok, name, info) } catch (e) { say(false, name, 'threw: ' + String(e).split('\n')[0]) }
}
const errors = []

// mulberry32 in place of Math.random, reseedable: the trailer does the same.
const SEEDED = `(() => {
  let a = 0x5eed1234
  globalThis.__seed = s => { a = s >>> 0 }
  Math.random = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
})()`

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

async function open() {
  const ctx = await b.newContext({ viewport: { width: 320, height: 180 } })
  await ctx.addInitScript(SEEDED)
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto(`${base}/?map=blocks&seed=1a2b3c4d&class=breacher`)
  await page.waitForFunction(() => globalThis.BR?.player?.model?.bones?.head && BR.player.gunsDone, null, { timeout: 30000 })
  await page.evaluate(helpers)
  return { ctx, page }
}

// Installed in the page: RC.* for the checks below.
async function helpers() {
  const THREE = await import('three')
  const { stop, reseed, spawnOn, DEG: D } = await import('/tools/step.js')
  stop()
  const { fx, player: P, CFG } = BR
  // The pose you die in, the same on every load: the clip's clock from zero,
  // the spawn's draws seeded, half a second standing on the same rock.
  P.model.mixer.setTime(0)
  reseed(1)
  spawnOn(0)
  const rig = P.model.bones
  const roles = Object.keys(rig).filter(r => rig[r]?.isBone)
  // Read once off the body as it stood when its model came in (model.js), which a load may do a
  // few frames sooner or later: the same but for the last bit.
  const measured = () => ['hipLat', 'chestLat', 'headUp'].map(k => rig[k])
  const HINGES = [['armL', 'foreL', 'handL'], ['armR', 'foreR', 'handR'], ['hipL', 'kneeL', 'footL'], ['hipR', 'kneeR', 'footR']]
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion()
  const W = (o, v) => o.getWorldPosition(v)
  // Open space above where you stand, so nothing is in the way for a while.
  const spot = P.pos.clone().addScaledVector(P.normal, 6)
  P.mesh.position.copy(spot); P.mesh.updateMatrixWorld(true)

  const RC = globalThis.RC = {
    D, roles,
    clear() { while (fx.corpses.length) { fx.corpses[0].life = 0; fx.update(1e-6) } },
    /** A corpse of your body, thrown along `dir`, Math.random seeded with `seed` first. */
    corpse(dir = [0, 0, 1], { seed = 7, headless = false, who = P } = {}) {
      globalThis.__seed(seed)
      fx.corpse(who, new THREE.Vector3(...dir).normalize(), { headless })
      return fx.corpses[fx.corpses.length - 1]
    },
    bones(c) { const o = {}; for (const r of roles) o[r] = c.mesh.getObjectByName(rig[r].name); return o },
    quats(c, B = RC.bones(c)) { const o = {}; for (const r of roles) if (B[r]) o[r] = B[r].quaternion.clone(); return o },
    /** Signed bend at each knee and elbow, degrees: + is the way it bends, measured about `axes`. */
    bends(B, axes) {
      const out = {}
      for (const [u, k, e] of HINGES) {
        if (!B[u] || !B[k] || !B[e] || !axes[k]) continue
        W(B[k], _b); const uu = _a.subVectors(_b, W(B[u], _a)), ff = _c.subVectors(W(B[e], _c), _b)
        const h = axes[k].clone().applyQuaternion(B[k].parent.getWorldQuaternion(_q))
        out[k] = Math.atan2(_b.crossVectors(uu, ff).dot(h), uu.dot(ff)) * D
      }
      return out
    },
    /** Each hinge's axis as it bends at the death pose, in its parent's frame (the corpse is still unstepped). */
    axes(B) {
      const out = {}
      for (const [u, k, e] of HINGES) {
        if (!B[u] || !B[k] || !B[e]) continue
        W(B[k], _b); const uu = _a.subVectors(_b, W(B[u], _a)).clone(), ff = _c.subVectors(W(B[e], _c), _b).clone()
        const bent = uu.angleTo(ff) * D
        out[k] = uu.cross(ff).normalize().applyQuaternion(B[k].parent.getWorldQuaternion(_q).invert())
        out[k].bent = bent
      }
      return out
    },
    // Normalised: the clip's float32 rotations are a hair off unit, which reads as a turn.
    angle: (q1, q2) => 2 * Math.acos(Math.min(1, Math.abs(q1.dot(q2)) / (q1.length() * q2.length()))) * D,
    /** Every frame: finite, normalised, scale untouched, hinges in range. Returns the worst of each. */
    sane(c, B, axes, scale0, s) {
      for (const r of roles) {
        const q = B[r]?.quaternion
        if (!q) continue
        const n = Math.hypot(q.x, q.y, q.z, q.w)
        if (!Number.isFinite(n)) s.nan++
        s.norm = Math.max(s.norm, Math.abs(n - 1))
        if (!B[r].scale.equals(scale0[r])) s.scaled.add(r)
      }
      if (!Number.isFinite(c.mesh.position.x)) s.nan++
      for (const [k, v] of Object.entries(RC.bends(B, axes))) { s.lo = Math.min(s.lo, v); s.hi = Math.max(s.hi, v); if (v < -0.5 || v > 150.5) s.out.add(k) }
    },
    /** Throw one, step it `frames` at `dt`, checking every frame; the trace of each joint's turn off the death pose. */
    run(dir, { frames = 90, dt = 1 / 60, seed = 7, headless = false, each = null } = {}) {
      const c = RC.corpse(dir, { seed, headless })
      const B = RC.bones(c), q0 = RC.quats(c, B), axes = RC.axes(B)
      const scale0 = {}; for (const r of roles) if (B[r]) scale0[r] = B[r].scale.clone()
      const s = { nan: 0, norm: 0, scaled: new Set(), lo: 1e9, hi: -1e9, out: new Set() }
      const moved = {}, prev = RC.quats(c, B)
      let speed = {}
      for (let i = 1; i <= frames; i++) {
        fx.update(dt)
        RC.sane(c, B, axes, scale0, s)
        for (const r of roles) if (B[r]) {
          moved[r] = Math.max(moved[r] ?? 0, i * dt <= 0.5 + 1e-9 ? RC.angle(B[r].quaternion, q0[r]) : 0)
          speed[r] = RC.angle(B[r].quaternion, prev[r]) / dt
          prev[r].copy(B[r].quaternion)
        }
        each?.(i, c, B)
      }
      return { c, B, q0, axes, s, moved, speed }
    },
    summary: s => ({ nan: s.nan, norm: +s.norm.toExponential(1), scaled: [...s.scaled], bend: [+s.lo.toFixed(1), +s.hi.toFixed(1)], out: [...s.out] }),
    // The pose your body dies in depends on when the loop was stopped: carry
    // it to another page whole, so only the corpse's own code differs.
    snapshot() {
      const bones = []; P.model.root.traverse(o => { if (o.isBone) bones.push([o.quaternion.toArray(), o.position.toArray()]) })
      return { bones, at: P.mesh.position.toArray(), q: P.mesh.quaternion.toArray(), axes: measured().map(v => v.toArray()) }
    },
    restore(s) {
      let i = 0; P.model.root.traverse(o => { if (o.isBone) { o.quaternion.fromArray(s.bones[i][0]); o.position.fromArray(s.bones[i][1]); i++ } })
      measured().forEach((v, i) => v.fromArray(s.axes[i]))
      P.mesh.position.fromArray(s.at); P.mesh.quaternion.fromArray(s.q); P.mesh.updateMatrixWorld(true)
      return i === s.bones.length
    },
    CFG, THREE, fx, P,
  }
}

try {
  const { ctx, page } = await open()

  await check('rig: every bone model.bones names is on the corpse (18 or more)', () => page.evaluate(() => {
    const c = RC.corpse(), B = RC.bones(c)
    const found = RC.roles.filter(r => B[r]), missing = RC.roles.filter(r => !B[r])
    RC.clear()
    return [missing.length === 0 && found.length >= 18, { found: found.length, missing }]
  }))

  // The main run: shot from in front, 1.5 s, everything recorded.
  const main = await page.evaluate(() => {
    const r = RC.run([0, 0, 1], { frames: 90 })
    const bent = Object.fromEntries(Object.entries(r.axes).map(([k, v]) => [k, +v.bent.toFixed(1)]))
    const out = { moved: r.moved, speed: r.speed, sane: RC.summary(r.s), bent, q: RC.quats(r.c, r.B) }
    RC.clear()
    // Where it comes to rest with nothing thrown at it: no kick, no pull from the spin.
    const { limpKick, limpSpin } = RC.CFG
    RC.CFG.limpKick = 0; RC.CFG.limpSpin = 0
    const rest = RC.run([0, 0, 1], { frames: 138 })
    RC.CFG.limpKick = limpKick; RC.CFG.limpSpin = limpSpin
    out.near = {}
    for (const k of RC.roles) if (rest.B[k]) out.near[k] = RC.angle(out.q[k], rest.B[k].quaternion)
    // The rest pose, measured: hinges and thighs off the pelvis.
    const B = rest.B, T = RC.THREE, w = o => o.getWorldPosition(new T.Vector3())
    out.restBend = RC.bends(B, rest.axes)
    const hips = w(B.hipL).add(w(B.hipR)).multiplyScalar(0.5)
    const pelvisUp = w(B.spine).sub(hips).normalize()
    out.thigh = ['hipL', 'hipR'].map(r => w(B[r.replace('hip', 'knee')]).sub(w(B[r])).normalize().angleTo(pelvisUp.clone().negate()) * RC.D)
    RC.clear()
    return out
  })
  const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, +o[k].toFixed(1)]))
  const MAJOR = ['neck', 'head', 'spine', 'spine1', 'spine2', 'armL', 'armR', 'foreL', 'foreR', 'hipL', 'hipR', 'kneeL', 'kneeR']
  await check('limp: within 0.5 s every major joint turns 3+ deg off the death pose', async () =>
    [MAJOR.every(k => main.moved[k] >= 3), pick(main.moved, MAJOR)])
  await check('settle: at 1.5 s no joint turns faster than 15 deg/s', async () => {
    const worst = Object.entries(main.speed).sort((a, b) => b[1] - a[1])[0]
    return [worst[1] < 15, { worst: [worst[0], +worst[1].toFixed(2)] }]
  })
  await check('settle: at 1.5 s every joint is within 12 deg of the corpse that was thrown nothing', async () => {
    const worst = Object.entries(main.near).sort((a, b) => b[1] - a[1])
    return [worst[0][1] < 12, Object.fromEntries(worst.slice(0, 5).map(([k, v]) => [k, +v.toFixed(1)]))]
  })
  await check('settle: the rest pose is the one drawn (knees 12-125, elbows 17-135, thighs 0-130 off the pelvis)', async () => {
    const { kneeL, kneeR, foreL, foreR } = main.restBend
    const ok = [kneeL, kneeR].every(v => v >= 12 && v <= 125) && [foreL, foreR].every(v => v >= 17 && v <= 135) &&
      main.thigh.every(v => v >= 0 && v <= 130)
    return [ok, { knee: [kneeL, kneeR].map(v => +v.toFixed(1)), elbow: [foreL, foreR].map(v => +v.toFixed(1)), thigh: main.thigh.map(v => +v.toFixed(1)) }]
  })
  await check('variety: six seeds rest in postures 12+ deg apart, averaged over the major joints', () => page.evaluate(MAJOR => {
    const rests = [11, 22, 33, 44, 55, 66].map(seed => {
      const r = RC.run([0, 0, 1], { frames: 138, seed })
      const q = RC.quats(r.c, r.B)
      RC.clear()
      return q
    })
    let least = 1e9
    for (let i = 0; i < rests.length; i++) for (let j = i + 1; j < rests.length; j++) {
      const mean = MAJOR.reduce((t, k) => t + RC.angle(rests[i][k], rests[j][k]), 0) / MAJOR.length
      least = Math.min(least, mean)
    }
    return [least >= 12, { leastPair: +least.toFixed(1) }]
  }, MAJOR))
  await check('arms: over 24 seeds no upper arm rests more than 65 deg behind the chest', () => page.evaluate(() => {
    const T = RC.THREE, w = o => o.getWorldPosition(new T.Vector3())
    let worst = -90
    for (let seed = 1; seed <= 24; seed++) {
      const { B } = RC.run([0, 0, 1], { frames: 138, seed: seed * 7919 })
      // The chest's forward: its up crossed with its right (+X right, +Y up, -Z ahead).
      const up = w(B.neck).sub(w(B.spine2)).normalize(), right = w(B.armR).sub(w(B.armL)).normalize()
      const fwd = new T.Vector3().crossVectors(up, right).normalize()
      for (const r of ['armL', 'armR']) {
        const arm = w(B[r.replace('arm', 'fore')]).sub(w(B[r])).normalize()
        worst = Math.max(worst, Math.asin(Math.max(-1, Math.min(1, -arm.dot(fwd)))) * RC.D)
      }
      RC.clear()
    }
    return [worst <= 65, { furthestBehind: +worst.toFixed(1) }]
  }))
  await check('sane: 1.5 s at 1/60: finite, unit quaternions, no scale touched, hinges 0-150 deg the right way', async () => {
    const s = main.sane
    return [s.nan === 0 && s.norm < 1e-5 && !s.scaled.length && !s.out.length && Object.values(main.bent).every(v => v > 8), { ...s, deathBend: main.bent }]
  })

  await check('sane: from four more directions and seeds too', () => page.evaluate(() => {
    const dirs = [[1, 0, 0], [0, 0, -1], [-0.6, 0.8, 0], [0.3, -0.9, 0.3]]
    const res = dirs.map((d, i) => { const r = RC.run(d, { frames: 150, seed: 100 + i }); RC.clear(); return RC.summary(r.s) })
    return [res.every(s => s.nan === 0 && s.norm < 1e-5 && !s.scaled.length && !s.out.length), res]
  }))

  await check('sane: a knee and an elbow that died dead straight bend the same way as ones that died bent', () => page.evaluate(() => {
    const T = RC.THREE, { P } = RC
    const B0 = { kneeL: P.model.bones.kneeL, foreR: P.model.bones.foreR }
    const was = { kneeL: B0.kneeL.quaternion.clone(), foreR: B0.foreR.quaternion.clone() }
    // The way each bends on a normal corpse, at rest, in its parent's frame.
    const way = c => {
      const B = RC.bones(c)
      const ax = RC.axes(B)
      return { kneeL: ax.kneeL, foreR: ax.foreR, bend: RC.bends(B, { kneeL: ax.kneeL, foreR: ax.foreR }) }
    }
    const bent = RC.run([0, 0, 1], { frames: 138 })
    const ref = way(bent.c)
    RC.clear()
    // Straighten the live rig's knee and elbow (the loop is stopped; put back after).
    B0.kneeL.quaternion.identity(); B0.foreR.quaternion.identity()
    let res
    try {
      const c0 = RC.corpse([0, 0, 1]), B = RC.bones(c0), ax = RC.axes(B)
      const straight = { kneeL: ax.kneeL.bent, foreR: ax.foreR.bent }
      let worst = 1e9
      for (let i = 0; i < 138; i++) { RC.fx.update(1 / 60); const bb = RC.bends(B, ref); worst = Math.min(worst, bb.kneeL ?? 1e9, bb.foreR ?? 1e9) }
      const end = way(c0)
      res = { straight, axisOff: { kneeL: +(end.kneeL.angleTo(ref.kneeL) * RC.D).toFixed(1), foreR: +(end.foreR.angleTo(ref.foreR) * RC.D).toFixed(1) }, worstBend: +worst.toFixed(1), endBend: RC.bends(B, ref) }
    } finally {
      B0.kneeL.quaternion.copy(was.kneeL); B0.foreR.quaternion.copy(was.foreR)
      RC.clear()
    }
    return [res.straight.kneeL < 2 && res.straight.foreR < 2 && res.axisOff.kneeL < 30 && res.axisOff.foreR < 30 && res.worstBend > -0.5, res]
  }))

  await check('headless: the head stays at 0.001 and the neck keeps leaking', () => page.evaluate(() => {
    const { fx } = RC
    let head = [], spawned = 0, from = 0
    const r = RC.run([0, 0, 1], {
      frames: 100, headless: true,
      each: (i, c, B) => {
        head.push(B.head.scale.x, B.head.scale.y, B.head.scale.z)
        if (i === 10) from = fx.nextDrop
        if (i === 60) spawned = (fx.nextDrop - from + fx.dropState.length) % fx.dropState.length
      },
    })
    const s = RC.summary(r.s)
    RC.clear()
    return [head.every(v => v === 0.001) && spawned >= 5 && s.nan === 0 && !s.out.length, { headScale: [...new Set(head)], dropsIn50Frames: spawned, scaled: s.scaled }]
  }))

  // Bit-identical: twice in this page, then once in a fresh one.
  const shot = () => page.evaluate(() => {
    const r = RC.run([0.4, 0.2, 0.9], { frames: 90, seed: 4242 })
    const flat = RC.roles.flatMap(k => r.B[k] ? r.B[k].quaternion.toArray() : [])
    flat.push(...r.c.mesh.quaternion.toArray(), ...r.c.mesh.position.toArray())
    RC.clear()
    return flat
  })
  const pose = await page.evaluate(() => RC.snapshot())
  const one = await shot(), two = await shot()
  const fresh = await open()
  const three = await fresh.page.evaluate(pose => {
    if (!RC.restore(pose)) return []
    const r = RC.run([0.4, 0.2, 0.9], { frames: 90, seed: 4242 })
    const flat = RC.roles.flatMap(k => r.B[k] ? r.B[k].quaternion.toArray() : [])
    flat.push(...r.c.mesh.quaternion.toArray(), ...r.c.mesh.position.toArray())
    return flat
  }, pose)
  await fresh.ctx.close()
  const same = (x, y) => x.length === y.length && x.every((v, i) => Object.is(v, y[i]))
  await check('seed: the same seed gives bit-identical bones after 90 frames, in one page and in a fresh one', async () =>
    [one.length > 70 && same(one, two) && same(one, three), { values: one.length, samePage: same(one, two), freshPage: same(one, three) }])
  await check('seed: a different seed gives a different corpse', () => page.evaluate(() => {
    const flat = seed => { const r = RC.run([0.4, 0.2, 0.9], { frames: 90, seed }); const f = RC.roles.flatMap(k => r.B[k].quaternion.toArray()); RC.clear(); return f }
    const a = flat(1), b = flat(2)
    return [a.some((v, i) => v !== b[i]), 'differs']
  }))

  await check('coarse: 50 ms steps stay finite and inside the limits, and end where 1/60 steps do', () => page.evaluate(() => {
    const fine = RC.run([1, 0, 0], { frames: 90, seed: 9 })
    const qf = RC.quats(fine.c, fine.B), fineFastest = Math.max(...Object.values(fine.speed))
    RC.clear()
    const r = RC.run([1, 0, 0], { frames: 30, dt: 0.05, seed: 9 })
    const s = RC.summary(r.s)
    const off = Math.max(...RC.roles.filter(k => r.B[k]).map(k => RC.angle(r.B[k].quaternion, qf[k])))
    const fastest = Math.max(...Object.values(r.speed))
    RC.clear()
    return [s.nan === 0 && s.norm < 1e-5 && !s.out.length && !s.scaled.length && off < 5 && fastest < fineFastest + 5,
      { ...s, offFine: +off.toFixed(1), fastest: +fastest.toFixed(1), fineFastest: +fineFastest.toFixed(1) }]
  }))

  await check('cost: 8 corpses, mean fx.update(1/60), limp vs stiff, under 0.5 ms more', () => page.evaluate(() => {
    const { fx } = RC
    const dirs = [...Array(8)].map((_, i) => [Math.cos(i), Math.sin(i * 1.3), Math.sin(i)])
    // Stiff is the corpse as it was before LIMP: no springs built, none stepped.
    const frame = (stiff) => {
      if (stiff) fx._limp = () => null
      const kill = []
      for (const [i, d] of dirs.entries()) {
        const t = performance.now(); RC.corpse(d, { seed: 50 + i }); kill.push(performance.now() - t)
      }
      delete fx._limp
      let t = performance.now(), n = 0
      for (; n < 140; n++) fx.update(1 / 60)
      t = performance.now() - t
      RC.clear()
      return { update: t / n, corpse: kill.slice(1).reduce((a, b) => a + b, 0) / (kill.length - 1) }
    }
    frame(false); frame(true) // warm both paths up
    const runs = [0, 1, 2].map(() => ({ limp: frame(false), stiff: frame(true) }))
    const best = k => ({ update: Math.min(...runs.map(r => r[k].update)), corpse: Math.min(...runs.map(r => r[k].corpse)) })
    const limp = best('limp'), stiff = best('stiff')
    const extra = limp.update - stiff.update
    return [extra < 0.5, { limpMs: +limp.update.toFixed(3), stiffMs: +stiff.update.toFixed(3), extraMs: +extra.toFixed(3), corpseLimpMs: +limp.corpse.toFixed(2), corpseStiffMs: +stiff.corpse.toFixed(2) }]
  }))

  // The kill flash whitened every material with an emissive, and on today's
  // pilot those are only the guns' (player.glb is unlit): the dead pilot's
  // rifle turned flat white for a quarter second, over a second in slow
  // motion (2026-12-08, the trailer's hero blast).
  await check('flash: the kill leaves every gun on the corpse as it was (emissive and its intensity), 0.4 s', () => page.evaluate(() => {
    const { fx } = RC
    const c = RC.corpse()
    const gun = []
    c.mesh.traverse(o => {
      if (!o.material) return
      let p = o
      while (p && p !== c.mesh && !/-model$/.test(p.name)) p = p.parent // guns.js names a gun's holder <kind>-model
      if (!p || p === c.mesh) return
      for (const mt of [o.material].flat()) if (mt.emissive) gun.push([mt, mt.emissive.getHex(), mt.emissiveIntensity])
    })
    const changed = new Set()
    for (let i = 0; i < 24; i++) {
      fx.update(1 / 60)
      for (const [mt, e, k] of gun) if (mt.emissive.getHex() !== e || mt.emissiveIntensity !== k) changed.add(mt.name || mt.uuid)
    }
    RC.clear()
    return [gun.length > 0 && changed.size === 0, { gunMats: gun.length, changed: [...changed] }]
  }))

  await check('blocks: a body with no rig still makes a stiff corpse, without error', () => page.evaluate(() => {
    const T = RC.THREE, { fx } = RC
    const mesh = new T.Group()
    mesh.add(new T.Mesh(new T.BoxGeometry(0.5, 1.6, 0.3), new T.MeshStandardMaterial()))
    mesh.position.copy(RC.P.mesh.position)
    const c = RC.corpse([0, 0, 1], { who: { mesh } })
    const q0 = c.mesh.quaternion.clone()
    for (let i = 0; i < 30; i++) fx.update(1 / 60)
    const turned = RC.angle(c.mesh.quaternion, q0)
    const ok = !!c && !c.limp && turned > 10 && fx.corpses.includes(c)
    RC.clear()
    return [ok, { limp: c.limp ?? null, tumbled: +turned.toFixed(0) }]
  }))

  await check('gone: every corpse is disposed at the end of its life', () => page.evaluate(() => {
    const { fx } = RC
    for (let i = 0; i < 5; i++) RC.corpse([Math.sin(i), 0.3, Math.cos(i)], { seed: 900 + i, headless: i === 2 })
    const n0 = fx.corpses.length
    let i = 0
    for (; i < 200 && fx.corpses.length; i++) fx.update(1 / 60)
    return [n0 === 5 && fx.corpses.length === 0 && i <= 146, { thrown: n0, left: fx.corpses.length, frames: i }]
  }))

  await ctx.close()
} catch (e) {
  say(false, `could not run the checks: ${String(e).split('\n')[0]}`)
} finally {
  for (const e of errors) say(false, `page error: ${e}`)
  await b.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
