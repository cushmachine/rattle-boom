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
//   reach    40 blasts each: the chest dies to one blast out to 25 m (the
//            card's line; 28 m never), the body centre out to 20 m (from 4 m);
//            a leg never, 2 to 46 m; a blast 0.8 m off the chest never, 2 to
//            46 m; 0.5 m off at 2 and 4 m (always); a wound at 36 m, a
//            scratch at 44 m, nothing at 50 m. The pattern
//            rolls, the kill may not
//   falloff  mean damage never rises with distance
//   cover    two bodies in one cone share the pellets; a wall stops them; a
//            teammate is passed through; a cosmetic blast hurts nothing
//   whole    every onBodyHit damage is a whole number, at every distance of the table
//   inverted a blast still works with shotgunNear set past shotgunFar (no NaN, no negative)
//   rate     one blast per shotgunInterval, locked after 5 held, 1 to 3 s out
//   others   AR, SNIPER and PISTOL still hit for what CFG says
//   drawn    a hit's impact is drawn on the body (within 0.5 m of the chest it
//            was aimed at), not on the 1.1 m hit sphere's front, for the
//            shotgun at 1.2 to 24 m and the sniper and AR at 1.2 to 10 m; and
//            no streak runs back past the muzzle, however close
//   trigger  (first of all, through the game's own loop and real mouse events)
//            the shotgun is semi-auto: a held button is one blast; a pull made
//            in a lockout is spent; a trigger held through a swap or a death
//            fires nothing until it is released. On every gun a click shorter
//            than a frame fires once, and a click in a cooldown fires when it
//            ends if that is within 0.2 s, button up or not, and otherwise
//            never. The AR, sniper and pistol still repeat at their own interval
//   crosshair  (next, through the game's own loop: main.js resolveAim sets
//            combat.aimPoint, then Combat.fire) a rigless body stands on the
//            player's face, the crosshair is put on its chest or its centre,
//            and a blast fired at 1.5 to 10 m kills every time; an AR round's
//            line passes within 0.35 m of the point the crosshair is on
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
  // The game's own loop, first; run() stops it and drives a fake room.
  const trig = await page.evaluate(runTrigger)
  const real = await page.evaluate(runReal)
  real.unshift(...trig)
  report = await page.evaluate(run)
  report.results.unshift(...real)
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

// Runs in the page, on the game's own loop, with real mouse events.
async function runTrigger() {
  const { weapon } = await import('/src/combat.js')
  const { player: p, combat: c, input, CFG } = BR
  const out = []
  const frame = () => new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
  const frames = async n => { for (let i = 0; i < n; i++) await frame() }
  const wait = async ms => { const t = performance.now(); while (performance.now() - t < ms) await frame() }
  input.suppressGate = true
  await frames(4)
  let big = 0; BR.world.stars.forEach((s, k) => { if (s.userData.radius > BR.world.stars[big].userData.radius) big = k })
  p.spawn(BR.world.stars[big])
  await frames(20)

  const bodies = c.bodies
  c.bodies = []
  const onFire = c.onFire, fx = c.fx, locked = input.locked
  const shots = []
  c.onFire = w => shots.push({ t: performance.now(), name: w.name })
  c.fx = null
  const ev = type => document.dispatchEvent(new MouseEvent(type, { button: 0 }))
  const press = () => { input.locked = true; ev('mousedown') }
  const release = () => { ev('mouseup'); input.locked = locked }
  const fresh = async i => {
    release(); await frames(2)
    c.selectWeapon(i)
    for (const w of c.weapons) { w.cooldown = 0; w.heat = 0; w.locked = false }
    shots.length = 0
    await frames(2)
  }
  const test = async (name, fn) => {
    try { const r = await fn(); out.push({ name, ok: r.ok, detail: r.detail }) }
    catch (e) { out.push({ name, ok: false, detail: 'threw: ' + e.message }) }
    release(); c.down = false
  }
  const sg = c.weapons[0]

  try {
    await test('shotgun: holding the button for 2.5 s is one blast', async () => {
      await fresh(0); press(); await wait(2500); release()
      return { ok: shots.length === 1, detail: `${shots.length} blasts` }
    })
    await test('shotgun: pulled 100 ms before ready and held, fires once when it ends, no more', async () => {
      await fresh(0); sg.cooldown = 0.1
      const t0 = performance.now(); press(); await wait(2200); release()
      const at = shots.length ? shots[0].t - t0 : -1
      return { ok: shots.length === 1 && at >= 50, detail: `${shots.length} blasts, the first ${at.toFixed(0)} ms after the pull (cooldown 100)` }
    })
    await test('shotgun: pulled 600 ms before ready and held, fires once when it ends, no more', async () => {
      await fresh(0); sg.cooldown = 0.6
      const t0 = performance.now(); press(); await wait(2200); release()
      const at = shots.length ? shots[0].t - t0 : -1
      return { ok: shots.length === 1 && at >= 450, detail: `${shots.length} blasts, the first ${at.toFixed(0)} ms after the pull (cooldown 600)` }
    })
    await test('shotgun: pulled 600 ms before ready and let go, never fires', async () => {
      await fresh(0); sg.cooldown = 0.6; press(); await frames(3); release(); await wait(1500)
      return { ok: shots.length === 0, detail: `${shots.length} blasts` }
    })
    await test('shotgun: pulled in a lockout and held, nothing when it ends', async () => {
      await fresh(0); sg.heat = 1; sg.locked = true
      press(); await wait(2500)
      const ended = !sg.locked
      release()
      return { ok: ended && shots.length === 0, detail: `${shots.length} blasts, lockout ${ended ? 'ended' : 'NEVER ENDED'} in the window` }
    })
    await test('shotgun: released, then pulled again, is a second blast', async () => {
      await fresh(0); press(); await frames(3); release(); await frames(3); sg.cooldown = 0; press(); await frames(3); release()
      return { ok: shots.length === 2, detail: `${shots.length} blasts` }
    })
    for (const gun of ['PISTOL', 'AR']) await test(`shotgun: ${gun} trigger held, swapped to the shotgun with it down, no blast until released and pulled again`, async () => {
      const keep = c.weapons[1]
      c.weapons[1] = weapon(gun)
      try {
        await fresh(1); press(); await wait(500)
        const before = shots.filter(s => s.name === gun).length
        c.selectWeapon(0); sg.cooldown = 0
        await wait(1500)
        const held = shots.filter(s => s.name === 'SHOTGUN').length
        release(); await frames(3); sg.cooldown = 0; press(); await frames(3); release()
        const after = shots.filter(s => s.name === 'SHOTGUN').length
        return { ok: before > 0 && held === 0 && after === 1, detail: `${gun} rounds ${before}, shotgun blasts while still held ${held}, after the new pull ${after}` }
      } finally { c.weapons[1] = keep; c.selectWeapon(0) }
    })
    await test('shotgun: a click shorter than a frame (down and up between frames) still fires', async () => {
      await fresh(0); press(); release(); await frames(4)
      return { ok: shots.length === 1, detail: `${shots.length} blasts` }
    })
    await test('shotgun: a click shorter than a frame, straight after a held one, still fires', async () => {
      await fresh(0); press(); await frames(3); sg.cooldown = 0; release(); press(); release(); await frames(4)
      return { ok: shots.length === 2, detail: `${shots.length} blasts` }
    })
    await test('shotgun: held through a death and the respawn, nothing', async () => {
      await fresh(0); c.down = true; press(); await frames(3)
      c.down = false; sg.cooldown = 0; await wait(1200); release()
      return { ok: shots.length === 0, detail: `${shots.length} blasts` }
    })
    await test('shotgun: held in the cooldown through a round respawn (no death), nothing', async () => {
      await fresh(0); sg.cooldown = 0.1; press()
      c.onRespawn?.(); c.revive(); await wait(1200); release()
      return { ok: shots.length === 0, detail: `${shots.length} blasts` }
    })
    await test('shotgun: pulled, swapped to the shotgun in the same frame, held: nothing until released and pulled', async () => {
      await fresh(1); press(); c.selectWeapon(0); sg.cooldown = 0
      await wait(1200)
      const held = shots.length
      release(); await frames(3); sg.cooldown = 0; press(); await frames(3); release()
      return { ok: held === 0 && shots.length === 1, detail: `blasts while held ${held}, after the new pull ${shots.length - held}` }
    })
    await test('shotgun: a click made while dead leaves no blast for the respawn', async () => {
      await fresh(0); c.down = true; press(); release(); await frames(3)
      c.down = false; sg.cooldown = 0; await wait(600)
      return { ok: shots.length === 0, detail: `${shots.length} blasts` }
    })
    await test('shotgun: a click made as the menu came up leaves no blast behind', async () => {
      await fresh(0); press(); release()
      document.dispatchEvent(new Event('pointerlockchange'))
      await wait(600)
      return { ok: shots.length === 0, detail: `${shots.length} blasts` }
    })
    // The others: a click is never lost to a frame or to the last of a cooldown.
    const withGun = (name, fn) => async () => {
      const keep = c.weapons[1]
      c.weapons[1] = weapon(name)
      try { await fresh(1); return await fn(c.weapons[1]) }
      finally { c.weapons[1] = keep; c.selectWeapon(0) }
    }
    const click = () => { press(); release() }
    for (const name of ['AR', 'PISTOL', 'SNIPER']) {
      await test(`${name}: a click shorter than a frame fires once`, withGun(name, async () => {
        click(); await wait(600)
        return { ok: shots.length === 1, detail: `${shots.length} rounds` }
      }))
      await test(`${name}: clicked 100 ms before ready and let go, fires once when ready`, withGun(name, async w => {
        w.cooldown = 0.1
        const t0 = performance.now(); click(); await wait(900)
        const at = shots.length ? shots[0].t - t0 : -1
        return { ok: shots.length === 1 && at >= 50 && at < 400, detail: `${shots.length} rounds, ${at.toFixed(0)} ms after the click (cooldown 100)` }
      }))
      await test(`${name}: clicked 300 ms before ready and let go, never fires`, withGun(name, async w => {
        w.cooldown = 0.3; click(); await wait(900)
        return { ok: shots.length === 0, detail: `${shots.length} rounds` }
      }))
      await test(`${name}: a click waiting on a cooldown is lost to a swap, and to a respawn`, withGun(name, async w => {
        w.cooldown = 0.1; click(); c.selectWeapon(0); sg.cooldown = 0; await wait(500)
        const swapped = shots.length
        await fresh(1); w.cooldown = 0.1; click(); c.onRespawn?.(); c.revive(); await wait(500)
        return { ok: swapped === 0 && shots.length === 0, detail: `after the swap ${swapped}, after the respawn ${shots.length}` }
      }))
      await test(`${name}: clicked in a lockout that ends 100 ms later, dropped`, withGun(name, async w => {
        w.heat = CFG.heatReset + 0.1 * w.coolRate * CFG.ventBoost; w.locked = true; w.sinceShot = 1e3
        click(); await wait(800)
        return { ok: !w.locked && shots.length === 0, detail: `${shots.length} rounds, lockout ${w.locked ? 'NEVER ENDED' : 'ended'}` }
      }))
    }
    // Held, still a stream at the gun's own interval.
    for (const [name, want] of [['AR', CFG.fireInterval], ['PISTOL', CFG.pistolInterval], ['SNIPER', CFG.sniperInterval]]) {
      await test(`${name}: held, repeats at its own interval (${want} s)`, async () => {
        const keep = c.weapons[1]
        c.weapons[1] = weapon(name)
        try {
          await fresh(1); press(); await wait(want * 1000 * 4.5 + 300); release()
          const gaps = shots.slice(1).map((s, i) => s.t - shots[i].t)
          return {
            ok: shots.length >= 4 && Math.min(...gaps) >= want * 1000 * 0.75,
            detail: `${shots.length} rounds, gaps ${gaps.map(g => g.toFixed(0)).join(' ')} ms`,
          }
        } finally { c.weapons[1] = keep; c.selectWeapon(0) }
      })
    }
  } finally {
    c.bodies = bodies; c.onFire = onFire; c.fx = fx; input.locked = locked; input.suppressGate = false; c.down = false
    for (const w of c.weapons) { w.cooldown = 0; w.heat = 0; w.locked = false }
  }
  return out
}

// Runs in the page, on the game's own loop: nothing here copies resolveAim.
async function runReal() {
  const THREE = await import('three')
  const { weapon } = await import('/src/combat.js')
  const { player: p, combat: c, camera: cam, input, CFG } = BR
  const out = []
  const frame = () => new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
  const frames = async n => { for (let i = 0; i < n; i++) await frame() }
  input.suppressGate = true // "in the game": the loop now runs play() and so resolveAim()
  await frames(4)
  let big = 0; BR.world.stars.forEach((s, k) => { if (s.userData.radius > BR.world.stars[big].userData.radius) big = k })
  p.spawn(BR.world.stars[big])
  await frames(40)

  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.orient)
  const fwd = p.aimDir.clone().addScaledVector(up, -p.aimDir.dot(up)).normalize()
  const target = { id: 't', alive: true, player: { pos: new THREE.Vector3(), orient: p.orient.clone(), model: null } }
  const bodies = c.bodies.slice(), onHit = c.onBodyHit, onFire = c.onFire, fx = c.fx
  c.bodies = [target]; c.onFire = null; c.fx = null
  let hit = 0; c.onBodyHit = (o, b, d) => { hit += d }

  // How far the crosshair's line passes from `a`, from the camera as drawn.
  const miss = a => {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
    return a.clone().sub(cam.position).addScaledVector(f, -a.clone().sub(cam.position).dot(f)).length()
  }
  // Turn the body's aim until the crosshair is on `a`. Frames are real ones.
  // The camera swings round the body as the aim turns, so close in, aiming
  // straight at the point overshoots; a quarter of each step settles it.
  const lay = async a => {
    for (let i = 0; i < 300; i++) {
      p.aimDir.lerp(a.clone().sub(cam.position).normalize(), 0.25).normalize()
      await frame()
      if (i > 3 && miss(a) < 0.08) return true
    }
    return false
  }
  const w = c.weapon
  const blast = () => { w.cooldown = 0; w.heat = 0; w.locked = false; hit = 0; c.fire(p); return hit }
  const rows = [], close = []
  try {
    for (const d of [1.5, 2, 3, 4, 6, 8, 10]) {
      target.player.pos.copy(p.pos).addScaledVector(fwd, d)
      const chest = target.player.pos.clone().addScaledVector(up, 0.3)
      const row = { d }
      for (const [k, a] of [['chest', chest], ['centre', target.player.pos.clone()]]) {
        const laid = await lay(a)
        const on = c.traceRay(cam.position, new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), 'me').body === target
        const t = []; for (let i = 0; i < 40; i++) t.push(blast())
        row[k] = { laid, on, min: Math.min(...t), mean: t.reduce((x, y) => x + y) / t.length, blocked: BR.aimNow().shotBlocked }
        if (k === 'chest') {
          const o = c.shotOrigin(p), dir = c.shotDir(p)
          const to = chest.clone().sub(o), tca = Math.max(0, to.dot(dir))
          row.arMiss = to.addScaledVector(dir, -tca).length()
        }
      }
      rows.push(row)
    }
    // Close in, the body's near face is up to 1.1 m short of the converged point;
    // stopping on the body under the crosshair is not being blocked. The camera
    // swings round the body too hard here for lay() to settle, so the body is put
    // on the crosshair's line instead, `h` m of it below the line (the upper half
    // of the body is above its centre), d from the shooter. Not every height
    // reaches every distance: the line has to pass within d of the shooter.
    for (const d of [1, 1.25, 1.5, 2]) for (const h of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]) {
      await frames(3)
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
      const w = cam.position.clone().sub(p.pos).addScaledVector(up, -h), wf = w.dot(f)
      const disc = wf * wf - (w.lengthSq() - d * d)
      if (disc < 0) continue
      target.player.pos.copy(cam.position).addScaledVector(f, -wf + Math.sqrt(disc)).addScaledVector(up, -h)
      await frames(3)
      const on = c.traceRay(cam.position, new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), 'me').body === target
      // And a shot along shotDir really lands, or "not blocked" could pass on a miss.
      const hitBody = c.trace(p).body === target
      close.push({ d, h, on, hitBody, blocked: BR.aimNow().shotBlocked })
    }
  } finally {
    c.bodies = bodies; c.onBodyHit = onHit; c.onFire = onFire; c.fx = fx; input.suppressGate = false
  }
  const f = n => n.toFixed(2)
  for (const k of ['chest', 'centre']) {
    const bad = rows.filter(r => !r[k].laid || !r[k].on || r[k].min < 100)
    out.push({
      name: `crosshair on the ${k}, real loop, 1.5 to 10 m: every blast kills (>= 100)`,
      ok: bad.length === 0,
      detail: rows.map(r => `${r.d} m ${r[k].min}/${r[k].mean.toFixed(0)}${r[k].laid ? '' : ' UNLAID'}${r[k].on ? '' : ' OFF'}${r[k].blocked ? ' BLOCKED' : ''}`).join(', '),
    })
  }
  const placed = [1, 1.25, 1.5, 2].map(d => close.filter(r => r.d === d))
  out.push({
    name: 'crosshair on the upper half of a body at 1, 1.25, 1.5, 2 m, real loop: shotBlocked is false and the shot along shotDir hits',
    ok: placed.every(rs => rs.length > 0) && close.every(r => r.on && r.hitBody && !r.blocked),
    detail: placed.map((rs, i) => `${[1, 1.25, 1.5, 2][i]} m ` + (rs.length ? rs.map(r => `${r.h}${r.on ? '' : ' OFF'}${r.hitBody ? '' : ' MISS'}${r.blocked ? ' BLOCKED' : ''}`).join(' ') : 'NOT PLACED')).join('; '),
  })
  const ar = rows.filter(r => [1.5, 2, 3, 6].includes(r.d))
  out.push({
    name: 'AR round (shotDir) passes within 0.35 m of the chest the crosshair is on, 1.5 2 3 6 m',
    ok: ar.every(r => r.arMiss <= 0.35),
    detail: ar.map(r => `${r.d} m ${f(r.arMiss)}`).join(', '),
  })
  return out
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
  function sample(d, aim, side = 0) {
    const key = d + aim + side
    if (memo.has(key)) return memo.get(key)
    const w = gun()
    const tot = [], s = { tot, maxCalls: 0, notShotgun: 0, frac: 0 }
    for (let i = 0; i < N; i++) {
      const r = blast(w, [at('t', d, aim, side)])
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

  await check('SHOTGUN wears its model: shotgun-model in the root, butt behind the grip, support ahead', async () => {
    await BR.player.gunsReady
    const g = BR.player.mesh.userData.guns.SHOTGUN
    const named = !!g.root.children.find(c => c.name === 'shotgun-model')
    const b = g.butt.position, s = g.support.position
    return {
      ok: g.dressed === true && named && b.z > 0.1 && s.z < -0.2,
      detail: `dressed ${g.dressed}, model ${named}, butt z ${b.z.toFixed(3)} y ${b.y.toFixed(3)}, support z ${s.z.toFixed(3)}`,
    }
  })

  // --- one hit -------------------------------------------------------------
  await check('one blast into one body is one onBodyHit, weapon SHOTGUN', () => {
    const s = sample(6, 'chest')
    return { ok: s.maxCalls === 1 && s.notShotgun === 0 && s.min > 0, detail: `most calls in a blast ${s.maxCalls}, ${span(s)}` }
  })

  // --- reach ---------------------------------------------------------------
  for (const d of [3, 4, 6, 8, 10, 14, 18, 22, 24]) await check(`chest aim at ${d} m: every blast kills (>= 100)`, () => {
    const s = sample(d, 'chest'); return { ok: s.min >= 100, detail: span(s) }
  })
  for (const d of [4, 6, 8, 10, 14, 18, 20]) await check(`body-centre aim at ${d} m: every blast kills (>= 100)`, () => {
    const s = sample(d, 'centre'); return { ok: s.min >= 100, detail: span(s) }
  })
  await check('leg aim (0.6 m below the centre), 2 to 46 m every metre: no blast kills (< 100)', () => {
    const bad = []
    for (let d = 2; d <= 46; d++) { const s = sample(d, 'leg'); if (s.max >= 100) bad.push(`${d} m ${span(s)}`) }
    return { ok: bad.length === 0, detail: bad.join('; ') || 'all under 100' }
  })
  await check('chest aim at 25 m: every blast kills (>= 100), the card says so', () => {
    const s = sample(25, 'chest'); return { ok: s.min >= 100, detail: span(s) }
  })
  await check('chest aim at 28 m: no blast kills (< 100)', () => {
    const s = sample(28, 'chest'); return { ok: s.max < 100, detail: span(s) }
  })
  await check('chest aim at 36 m: a wound, several blasts (< 45)', () => {
    const s = sample(36, 'chest'); return { ok: s.max < 45, detail: span(s) }
  })
  await check('chest aim at 44 m: a scratch (< 25)', () => {
    const s = sample(44, 'chest'); return { ok: s.max < 25, detail: span(s) }
  })
  await check('chest aim at 50 m: no hit at all', () => {
    const s = sample(50, 'chest'); return { ok: s.maxCalls === 0, detail: span(s) }
  })
  // The blast's centre beside the chest, not on it: the body's 1.1 m sphere is
  // mostly air, and a blast that only grazes it must not kill.
  await check('blast 0.8 m to the side of the chest: never kills, 2 to 46 m every metre', () => {
    const bad = []
    for (let d = 2; d <= 46; d++) { const s = sample(d, 'chest', 0.8); if (s.max >= 100) bad.push(`${d} m ${span(s)}`) }
    return { ok: bad.length === 0, detail: bad.join('; ') || 'all under 100' }
  })
  for (const d of [2, 4]) await check(`blast 0.5 m to the side of the chest at ${d} m: every blast kills (>= 100)`, () => {
    const s = sample(d, 'chest', 0.5); return { ok: s.min >= 100, detail: span(s) }
  })
  for (const aim of ['chest', 'centre']) await check(`${aim} aim: mean damage never rises with distance (2..46 m)`, () => {
    const m = []
    for (let d = 2; d <= 46; d += 2) m.push(sample(d, aim).mean)
    const bad = m.map((v, i) => i && v > m[i - 1] + 2 ? `${2 * i + 2} m ${f1(v)} > ${f1(m[i - 1])}` : null).filter(Boolean)
    return { ok: bad.length === 0, detail: bad.join('; ') || m.map(f1).join(' ') }
  })

  // --- overlapping bodies --------------------------------------------------
  // The boom pulled in, the crosshair's line 0.3 m above the body it is on, so
  // the point the round converges on is nearly over the shooter (0.02 m ahead,
  // 0.3 m up). An enemy 0.1 m ahead and 0.7 m below must still be hit: the
  // direction may not swing up to a point that far off the aim.
  await check('overlapping bodies, crosshair 0.3 m above: the blast hits the enemy 0.1 m ahead, 0.7 m below', () => {
    const w = gun(), shooter = body('s', 0, 0, 0)
    const player = { pos: new V(0, 0, 0), aimDir: new V(0, 0, 1) }
    combat.aimPoint = new V(0, 0.3, 0.02); combat.aimBody = true; combat.shotFrom = null
    try {
      const dir = combat.shotDir(player)
      let n = 0
      for (let i = 0; i < N; i++) {
        combat.bodies = [shooter, body('foe', 0, -0.7, 0.1)]
        hits = []
        combat.shoot(new V(0, 0, 0), combat.shotDir(player), new V(0, 0, 0), w, 's', false)
        if (hits.some(h => h.id === 'foe')) n++
      }
      return { ok: n === N, detail: `hit in ${n} of ${N}, dir y ${dir.y.toFixed(2)} z ${dir.z.toFixed(2)}` }
    } finally { combat.aimPoint = null; combat.aimBody = false }
  })

  // A crosshair on an enemy off to the side: the aim is 0.5 m ahead and 5 m
  // across, 84 deg off the body's own aim. That is a target, not an overlap.
  await check('boom lifted, crosshair on an enemy 5 m to the side: shotDir points at it', () => {
    const player = { pos: new V(0, 0, 0), aimDir: new V(0, 0, 1) }
    combat.aimPoint = new V(5, 0, 0.5); combat.aimBody = true; combat.shotFrom = null
    try {
      const dir = combat.shotDir(player), want = new V(5, 0, 0.5).normalize()
      return { ok: dir.dot(want) > 0.999, detail: `dir ${dir.x.toFixed(2)} ${dir.y.toFixed(2)} ${dir.z.toFixed(2)}` }
    } finally { combat.aimPoint = null; combat.aimBody = false }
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
    for (const aim of Object.keys(AIMS)) for (const d of [2, 3, 4, 6, 8, 10, 14, 18, 22, 26, 30, 36, 44, 46, 50, 70]) {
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
      for (const d of [2, 20, 40, 44, 50]) for (let i = 0; i < 10; i++) all.push(...blast(w, [at('t', d, 'chest')]).hits.map(h => h.damage))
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

  // --- drawn ---------------------------------------------------------------
  // What a hit LOOKS like, read off the fx it calls and the scene it draws
  // into. The hit sphere (playerHitRadius, 1.1 m) is a generous ball for
  // aiming, and the body you see sits well inside it. Drawn on the sphere's
  // front, the blood and sparks hung in the air most of a metre short of the
  // armour, and inside 2 m that front is behind the shooter's own muzzle, so
  // a pellet's streak ran backward out of the barrel toward his feet
  // (2026-12-08, the trailer's slow-motion blast).
  const MUZZLE = new V(0.25, 0.1, 0.9) // a long gun at the shoulder: 0.9 m ahead of the body's centre
  const f2 = n => n.toFixed(2)
  let sprays = []
  const chestOf = t => t.player.pos.clone().add(new V(0, AIMS.chest, 0))
  const settle = () => combat.update(10) // every streak, pop and flash from the last shot out
  /** How far behind the muzzle, along the shot (+z), any drawn streak reaches. */
  function behind() {
    let worst = 0
    const v = new V()
    combat.scene.updateMatrixWorld(true)
    combat.scene.traverseVisible(o => {
      if (!o.isMesh || o.geometry?.type !== 'CylinderGeometry') return
      const p = o.geometry.attributes.position
      for (let i = 0; i < p.count; i++) worst = Math.max(worst, MUZZLE.z - v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).z)
    })
    return worst
  }
  /** One shot of `w` from the origin down +z at a body `d` m out, chest aim. */
  function drawn(w, d) {
    settle(); sprays = []
    const t = at('t', d, 'chest')
    combat.bodies = [body('s', 0, 0, 0), t]
    combat.shoot(new V(0, 0, 0), new V(0, 0, 1), MUZZLE.clone(), w, 's', false)
    const back = behind()
    for (let i = 0; i < 12 && !sprays.length; i++) combat.update(1 / 60) // an AR round is still flying
    return { back, n: sprays.length, off: sprays.length ? Math.max(...sprays.map(p => p.distanceTo(chestOf(t)))) : Infinity }
  }
  combat.fx = { spray(p) { sprays.push(p.clone()) }, chip() {} }
  try {
    await check('drawn: chest aim 1.2 to 24 m, a blast lands its impact within 0.5 m of the chest and draws nothing back past the muzzle', () => {
      const w = gun(), rows = []
      let ok = true
      for (const d of [1.2, 1.5, 2, 3, 6, 12, 24]) {
        let off = 0, back = 0, n = 0
        for (let i = 0; i < 10; i++) { const r = drawn(w, d); off = Math.max(off, r.off); back = Math.max(back, r.back); n += r.n }
        ok &&= n === 10 && off <= 0.5 && back <= 0.1
        rows.push(`${d} m ${f2(off)} / ${f2(back)}${n === 10 ? '' : ` (${n} impacts in 10)`}`)
      }
      return { ok, detail: 'worst of 10, impact off the chest / streak behind the muzzle: ' + rows.join(', ') }
    })
    await check('drawn: SNIPER and AR chest hits at 1.2, 1.5, 4 and 10 m land within 0.5 m of the chest; the sniper draws nothing back past the muzzle', () => {
      const rows = []
      let ok = true
      for (const name of ['SNIPER', 'AR']) for (const d of [1.2, 1.5, 4, 10]) {
        const r = drawn(weapon(name), d)
        ok &&= r.n === 1 && r.off <= 0.5 && r.back <= 0.1
        rows.push(`${name} ${d} m ${f2(r.off)} / ${f2(r.back)}${r.n === 1 ? '' : ` (${r.n} impacts)`}`)
      }
      return { ok, detail: 'impact off the chest / streak behind the muzzle: ' + rows.join(', ') }
    })
  } finally { combat.fx = null; settle() }

  // --- the table ----------------------------------------------------------
  try {
    const dists = [...new Set([2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 25, 26, 28, 30, 36, 44, 46, 50])].sort((a, b) => a - b)
    const aims = {}
    for (const aim of Object.keys(AIMS)) {
      aims[aim] = {}
      for (const d of dists) { const s = sample(d, aim); aims[aim][d] = { min: s.min, mean: s.mean, max: s.max } }
    }
    for (const side of [0.5, 0.8]) {
      aims[`${side} m off`] = {}
      for (const d of dists) { const s = sample(d, 'chest', side); aims[`${side} m off`][d] = { min: s.min, mean: s.mean, max: s.max } }
    }
    out.table = { dists, aims }
  } catch { /* no gun: the checks above already say so */ }
  return out
}
