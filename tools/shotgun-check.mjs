#!/usr/bin/env node
// The shotgun's numbers, headless, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/shotgun-check.mjs [http://localhost:8123]
//
// Loads BLOCKS, stops the render loop, and builds a second Combat on a fake
// world (a wall plane you can place, nothing else) with fake bodies, then
// fires the SHOTGUN through Combat.shoot, the call a player's trigger ends in,
// and reads what onBodyHit hears. Nothing private is touched, so the gun can
// be built any way it likes as long as the outcomes below hold:
//
//   wire     WEAPON_NAMES is the wire order, BREACHER carries SHOTGUN then PISTOL
//   one hit  a blast is ONE onBodyHit per body, the pellets summed, weapon SHOTGUN
//   reach    40 blasts each: the chest dies to one blast out to 10 m, the body
//            centre to 6 m, a leg never; two or three blasts at 18 m, a scratch
//            at 28 m, nothing at 40 m. The pattern rolls, the kill may not
//   falloff  mean damage never rises with distance
//   cover    two bodies in one cone share the pellets; a wall stops them; a
//            teammate is passed through; a cosmetic blast hurts nothing
//   whole    every onBodyHit damage is a whole number, at every distance of the table
//   inverted a blast still works with shotgunNear set past shotgunFar (no NaN, no negative)
//   rate     one blast per shotgunInterval, locked after 5 held, 1 to 3 s out
//   others   AR, SNIPER and PISTOL still hit for what CFG says
//
// Fake bodies have no rig, so the chest is 0.3 m up the body and the head
// 0.65 m (combat.js headHit). Every blast is aimed down +z from the origin, and
// the BODY is moved so the aim point lands where the check wants it.
//
// The measured table (distance x aim point, min / mean / max of 40) is printed
// at the end however the checks went: it is what the numbers are tuned from.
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

const base = process.argv[2] || 'http://localhost:8123'
let failed = 0
const say = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let report = null
try {
  const page = await b.newPage({ viewport: { width: 320, height: 180 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto(`${base}/?map=blocks&seed=1a2b3c4d&class=breacher`)
  await page.waitForFunction(() => globalThis.BR && BR.world, null, { timeout: 20000 })
  report = await page.evaluate(run)
  for (const e of errors) say(false, `page error: ${e}`)
} catch (e) {
  say(false, `could not run the check: ${String(e).split('\n')[0]}`)
} finally {
  await b.close()
}

if (report) {
  for (const r of report.results) say(r.ok, r.detail ? `${r.name}: ${r.detail}` : r.name)
  console.log(table(report.table))
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)

function table(t) {
  if (!t) return '\nno damage table: the SHOTGUN could not be fired'
  const f = n => n.toFixed(0).padStart(3)
  const cell = s => `${f(s.min)} ${f(s.mean)} ${f(s.max)}`
  const names = Object.keys(t.aims)
  const lines = ['', 'damage per blast, min mean max of 40 (no hit counts as 0)',
    'dist ' + names.map(n => n.padEnd(15)).join('')]
  for (const d of t.dists) lines.push(String(d).padStart(3) + ' m ' + names.map(n => cell(t.aims[n][d]).padEnd(15)).join(''))
  return lines.join('\n')
}

// Runs in the page.
async function run() {
  BR.renderer.setAnimationLoop(null) // nothing steps the sim but us
  const { Combat, WEAPON_NAMES, makeWeapons, weapon, trigger, coolWeapon } = await import('/src/combat.js')
  const CFG = BR.CFG
  const V = BR.camera.position.constructor, Q = BR.camera.quaternion.constructor, Scene = BR.scene.constructor
  const out = { results: [], table: null }
  const N = 40

  const check = async (name, fn) => {
    try {
      const r = await fn()
      out.results.push({ name, ok: r === true || r?.ok === true, detail: r?.detail ?? '' })
    } catch (e) {
      out.results.push({ name, ok: false, detail: 'threw: ' + e.message })
    }
  }
  const gun = () => {
    try { return weapon('SHOTGUN') } catch { throw new Error('no SHOTGUN weapon') }
  }

  // --- the fake room: one wall plane z = wallZ, or none -------------------
  let wallZ = null
  const world = {
    sweep(o, d, dist) {
      if (wallZ == null || d.z <= 1e-6) return null
      const t = (wallZ - o.z) / d.z
      if (t < 0 || t > dist) return null
      return { point: o.clone().addScaledVector(d, t), normal: new V(0, 0, -1), object: null }
    },
  }
  const combat = new Combat(new Scene(), world)
  let hits = [], impacts = []
  combat.onBodyHit = (owner, body, damage, w) => hits.push({ owner, id: body.id, damage, w: w?.name })
  combat.onBodyImpact = body => impacts.push(body.id)

  const body = (id, x, y, z, team) => ({ id, team, alive: true, player: { pos: new V(x, y, z), orient: new Q(), model: null } })
  // Where a body sits so that `aim` lands on the ray: chest 0.3 up, head 0.65
  // up, legs 0.6 down from the centre (combat.js headHit, no rig).
  const AIMS = { chest: 0.3, centre: 0, leg: -0.6, head: 0.65 }
  const at = (id, d, aim, x = 0, team) => body(id, x, -AIMS[aim], d, team)

  /** One blast from the origin down +z, the way a shot reaches Combat.shoot. */
  function blast(w, bodies, { cosmetic = false, shooter = body('s', 0, 0, 0) } = {}) {
    combat.bodies = [shooter, ...bodies]
    hits = []; impacts = []
    const o = new V(0, 0, 0)
    combat.shoot(o, new V(0, 0, 1), o.clone(), w, shooter.id, cosmetic)
    return { hits, impacts }
  }

  const memo = new Map()
  /** N blasts at one lone body: per-blast totals, and the worst shape seen. */
  function sample(d, aim) {
    const key = d + aim
    if (memo.has(key)) return memo.get(key)
    const w = gun()
    const tot = [], s = { tot, maxCalls: 0, notShotgun: 0, frac: 0 }
    for (let i = 0; i < N; i++) {
      const r = blast(w, [at('t', d, aim)])
      tot.push(r.hits.reduce((a, h) => a + h.damage, 0))
      s.maxCalls = Math.max(s.maxCalls, r.hits.length)
      s.notShotgun += r.hits.filter(h => h.w !== 'SHOTGUN').length
      s.frac += r.hits.filter(h => !Number.isInteger(h.damage)).length
    }
    s.min = Math.min(...tot); s.max = Math.max(...tot); s.mean = tot.reduce((a, b) => a + b, 0) / N
    memo.set(key, s)
    return s
  }
  const f1 = n => n.toFixed(1)
  const span = s => `min ${f1(s.min)} mean ${f1(s.mean)} max ${f1(s.max)}`

  // --- wire ----------------------------------------------------------------
  await check('WEAPON_NAMES is the wire order', () => ({
    ok: JSON.stringify(WEAPON_NAMES) === JSON.stringify(['AR', 'SNIPER', 'PISTOL', 'SHOTGUN']),
    detail: WEAPON_NAMES.join(','),
  }))
  await check('breacher carries SHOTGUN then PISTOL', () => {
    const n = makeWeapons('breacher').map(w => w.name)
    return { ok: n.join() === 'SHOTGUN,PISTOL', detail: n.join(',') }
  })

  // --- one hit -------------------------------------------------------------
  await check('one blast into one body is one onBodyHit, weapon SHOTGUN', () => {
    const s = sample(6, 'chest')
    return { ok: s.maxCalls === 1 && s.notShotgun === 0 && s.min > 0, detail: `most calls in a blast ${s.maxCalls}, ${span(s)}` }
  })

  // --- reach ---------------------------------------------------------------
  for (const d of [3, 6, 9, 10]) await check(`chest aim at ${d} m: every blast kills (>= 100)`, () => {
    const s = sample(d, 'chest'); return { ok: s.min >= 100, detail: span(s) }
  })
  for (const d of [4, 6]) await check(`body-centre aim at ${d} m: every blast kills (>= 100)`, () => {
    const s = sample(d, 'centre'); return { ok: s.min >= 100, detail: span(s) }
  })
  for (const d of [2, 4, 6, 10]) await check(`leg aim at ${d} m: no blast kills (< 100)`, () => {
    const s = sample(d, 'leg'); return { ok: s.max < 100, detail: span(s) }
  })
  await check('chest aim at 18 m: two or three blasts (34..99 each)', () => {
    const s = sample(18, 'chest'); return { ok: s.min >= 34 && s.max <= 99, detail: span(s) }
  })
  await check('chest aim at 28 m: a scratch (< 12)', () => {
    const s = sample(28, 'chest'); return { ok: s.max < 12, detail: span(s) }
  })
  await check('chest aim at 40 m: no hit at all', () => {
    const s = sample(40, 'chest'); return { ok: s.maxCalls === 0, detail: span(s) }
  })
  for (const aim of ['chest', 'centre']) await check(`${aim} aim: mean damage never rises with distance (2..34 m)`, () => {
    const m = []
    for (let d = 2; d <= 34; d += 2) m.push(sample(d, aim).mean)
    const bad = m.map((v, i) => i && v > m[i - 1] + 2 ? `${2 * i} m ${f1(v)} > ${f1(m[i - 1])}` : null).filter(Boolean)
    return { ok: bad.length === 0, detail: bad.join('; ') || m.map(f1).join(' ') }
  })

  // --- cover ---------------------------------------------------------------
  await check('two bodies in one cone: one hit each at most, pellets shared', () => {
    const w = gun(), d = 5
    const ceiling = 10 * CFG.shotgunPelletDamage // every pellet, none lost, at full damage
    let worst = 0, most = 0, a = 0, c = 0
    for (let i = 0; i < N; i++) {
      const r = blast(w, [at('l', d, 'chest', -0.15), at('r', d, 'chest', 0.15)])
      for (const id of ['l', 'r']) most = Math.max(most, r.hits.filter(h => h.id === id).length)
      const sum = r.hits.reduce((x, h) => x + h.damage, 0)
      worst = Math.max(worst, sum)
      if (r.hits.some(h => h.id === 'l')) a++
      if (r.hits.some(h => h.id === 'r')) c++
    }
    return {
      ok: most <= 1 && worst <= ceiling + 1e-6 && a > 0 && c > 0,
      detail: `most hits on one body ${most}, biggest sum ${f1(worst)} of ${ceiling}, left hit in ${a}, right in ${c} of ${N}`,
    }
  })
  await check('a wall 5 m out stops a body at 8 m', () => {
    const w = gun()
    wallZ = 5
    try {
      let n = 0
      for (let i = 0; i < N; i++) n += blast(w, [at('t', 8, 'chest')]).hits.length
      return { ok: n === 0, detail: `${n} hits in ${N} blasts` }
    } finally { wallZ = null }
  })
  await check('a teammate in the line is passed through, the enemy behind is hit', () => {
    const w = gun()
    const shooter = body('s', 0, 0, 0, 'a')
    let mate = 0, foe = 0, missed = 0
    for (let i = 0; i < N; i++) {
      const r = blast(w, [at('mate', 4, 'chest', 0, 'a'), at('foe', 8, 'chest', 0, 'b')], { shooter })
      mate += r.hits.filter(h => h.id === 'mate').length
      const f = r.hits.filter(h => h.id === 'foe')
      foe += f.length
      if (!f.length) missed++
    }
    return { ok: mate === 0 && missed === 0, detail: `teammate hit ${mate}, enemy missed in ${missed} of ${N}` }
  })
  await check('a cosmetic blast never hurts, and still lands on the body', () => {
    const w = gun()
    let hurt = 0, landed = 0
    for (let i = 0; i < N; i++) {
      const r = blast(w, [at('t', 4, 'chest')], { cosmetic: true })
      hurt += r.hits.length
      landed += r.impacts.length ? 1 : 0
    }
    return { ok: hurt === 0 && landed === N, detail: `onBodyHit ${hurt}, onBodyImpact in ${landed} of ${N}` }
  })

  // --- whole numbers ---------------------------------------------------------
  // Health goes over the wire rounded and predictHit subtracts what onBodyHit
  // says, so a fractional total could predict a kill that did not happen.
  await check('every onBodyHit damage is a whole number, every distance of the table', () => {
    const bad = []
    for (const aim of Object.keys(AIMS)) for (const d of [2, 3, 4, 6, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 40]) {
      const s = sample(d, aim)
      if (s.frac || s.tot.some(t => !Number.isInteger(t))) bad.push(`${aim} ${d} m`)
    }
    return { ok: bad.length === 0, detail: bad.join('; ') }
  })
  await check('shotgunNear past shotgunFar: the blast still works (no NaN, no negative)', () => {
    const w = gun(), near = CFG.shotgunNear
    CFG.shotgunNear = CFG.shotgunFar + 5
    try {
      const all = []
      for (const d of [2, 10, 20, 30, 40]) for (let i = 0; i < 10; i++) all.push(...blast(w, [at('t', d, 'chest')]).hits.map(h => h.damage))
      const bad = all.filter(x => !Number.isFinite(x) || x <= 0)
      return { ok: bad.length === 0, detail: `${all.length} hits, bad ${bad.join(',')}` }
    } finally { CFG.shotgunNear = near }
  })

  // --- rate ----------------------------------------------------------------
  await check('rate: one blast per shotgunInterval, locked after 5 held, out 1 to 3 s', () => {
    const w = gun(), dt = 1 / 60, shots = []
    let t = 0
    // The order the game runs them in: cool, then fire if the trigger is down.
    for (let i = 0; i < 60 * 16; i++) {
      coolWeapon(w, dt); t += dt
      if (trigger(w)) shots.push({ t, locked: w.locked })
    }
    if (shots.length < 6) return { ok: false, detail: `only ${shots.length} blasts in 16 s held` }
    const gaps = shots.slice(1).map((s, i) => s.t - shots[i].t)
    const lockedAt = shots.findIndex(s => s.locked) + 1
    const out = gaps[4]
    return {
      ok: Math.min(...gaps) >= CFG.shotgunInterval - 1e-6 && lockedAt === 5 && out >= 1 && out <= 3,
      detail: `shortest gap ${f1(Math.min(...gaps) * 1000)} ms, locked on blast ${lockedAt}, next blast ${out.toFixed(2)} s after`,
    }
  })

  // --- the others ----------------------------------------------------------
  await check('assault and marksman keep their pairs', () => {
    const p = c => makeWeapons(c).map(w => w.name).join()
    return { ok: p('assault') === 'AR,PISTOL' && p('marksman') === 'SNIPER,PISTOL', detail: `${p('assault')} / ${p('marksman')}` }
  })
  await check('SNIPER: chest CFG.sniperPlayerDamage, head twice that, one hit each', () => {
    const w = weapon('SNIPER')
    const c = blast(w, [at('t', 10, 'chest')]).hits, h = blast(w, [at('t', 10, 'head')]).hits
    return {
      ok: c.length === 1 && h.length === 1 && c[0].damage === CFG.sniperPlayerDamage && h[0].damage === CFG.sniperPlayerDamage * 2,
      detail: `chest ${c.map(x => x.damage)}, head ${h.map(x => x.damage)}`,
    }
  })
  await check('AR and PISTOL rounds still do their own damage in one hit', () => {
    const got = {}
    for (const [name, dmg] of [['AR', CFG.arPlayerDamage], ['PISTOL', CFG.pistolPlayerDamage]]) {
      const w = weapon(name)
      combat.bodies = [body('s', 0, 0, 0), at('t', 10, 'chest')]
      hits = []
      const o = new V(0, 0, 0)
      combat.shoot(o, new V(0, 0, 1), o.clone(), w, 's', false)
      for (let i = 0; i < 12; i++) combat.update(1 / 60)
      got[name] = hits.length === 1 && hits[0].damage === dmg ? 'ok' : `${hits.length} hits ${hits.map(h => h.damage)} want ${dmg}`
    }
    return { ok: got.AR === 'ok' && got.PISTOL === 'ok', detail: `AR ${got.AR}, PISTOL ${got.PISTOL}` }
  })

  // --- the table ----------------------------------------------------------
  try {
    const dists = [...new Set([2, 3, 4, 6, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 40])].sort((a, b) => a - b)
    const aims = {}
    for (const aim of Object.keys(AIMS)) {
      aims[aim] = {}
      for (const d of dists) { const s = sample(d, aim); aims[aim][d] = { min: s.min, mean: s.mean, max: s.max } }
    }
    out.table = { dists, aims }
  } catch { /* no gun: the checks above already say so */ }
  return out
}
