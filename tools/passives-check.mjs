#!/usr/bin/env node
// Class passives (SPOTTER, QUIET, LUNGE), headless, against a running
// `wrangler dev` (it needs real rooms and the relay) and a static `npm start`
// server (the offline pages and tools/step.js):
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/passives-check.mjs [http://localhost:8787] [http://localhost:8123]
//
// First arg: wrangler dev. Second: the static server. Written BEFORE the
// feature, as its spec. Each check prints PASS or FAIL; "all passed" and exit
// 0, else exit 1. The contract it holds the game to:
//
//   data     CLASSES passives, CFG.spotReveal 4 / lungeBoost 1.25 (and both in
//            TUNABLES), PROTOCOL 13, an <em> on each loadout card
//   LUNGE    Player.passive follows the class; _launch speed is jumpSpeed x
//            lungeBoost for a breacher (read live), jumpSpeed otherwise;
//            _thrust in flight is thrust x boost^2; a host-run bot carries it
//   QUIET    a marksman's fire message has q: 1 (either gun) and none else
//            does; a quiet shot leaves lastShot alone (own, bot, remote)
//   SPOTTER  an assault's _bodyHit sends { t: 'spot', id, by } and marks the
//            body spotUntil ~ now + 4 s on your side's screens only (team
//            mode; in a deathmatch only your own); nobody else's hit marks;
//            an Avatar/Bot with spotUntil in the future shows tag and glow
//
// Shots are fired through Combat.fire (no aiming) and hits are made by calling
// match._bodyHit directly, so nothing depends on where a player landed.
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

const WR = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '')
const ST = (process.argv[3] || 'http://localhost:8123').replace(/\/$/, '')
let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${info === undefined ? '' : `  [${typeof info === 'string' ? info : JSON.stringify(info)}]`}`); if (!ok) failed++ }
/** One named check. fn returns [ok, info] or throws; a throw is a FAIL, never a crash. */
async function check(name, fn) {
  try { const [ok, info] = await fn(); say(!!ok, name, info) } catch (e) { say(false, name, 'threw: ' + String(e).split('\n')[0]) }
}
const code = tag => tag + Math.random().toString(36).slice(2, 7).toUpperCase()
const errors = []
const sleep = ms => new Promise(r => setTimeout(r, ms))

// LocalNetworkAccessChecks off: a routed page counts as public and may not open a ws to localhost.
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=LocalNetworkAccessChecks'] })
const ctxs = []

/** A page in its own context (own localStorage), joined to `url`. */
async function open(url, name, { room = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: 320, height: 180 } })
  ctxs.push(ctx)
  await ctx.addInitScript(n => localStorage.setItem('rattleboom.name', n), name)
  // wrangler serves the built dist/, which has no /src for the checks to import:
  // serve the page's files from the source server and keep only the socket on WR.
  if (room) await ctx.route(`${WR}/**`, async route => {
    const u = new URL(route.request().url())
    const r = await fetch(ST + u.pathname + u.search)
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`))
  await page.goto(url)
  await page.waitForFunction(room ? () => globalThis.BR?.net?.open && BR.match : () => globalThis.BR?.world, null, { timeout: 45000 })
  page.name = name
  return page
}
/** Go in: the loop sees the lock and deploys (a spawn, the class lands). */
async function goIn(page) {
  await page.evaluate(() => { BR.input.locked = true })
  await page.waitForFunction(() => BR.started() && BR.match?.deployed !== false, null, { timeout: 45000 })
}
/** Log what a page sends and receives, for the checks to read back. */
const instrument = page => page.evaluate(() => {
  const net = BR.net, m = BR.match
  window.__out = []; window.__in = []; window.__spotIn = []; window.__shot = []
  const send = net.send.bind(net)
  net.send = msg => { if (msg.t === 'fire' || msg.t === 'spot') __out.push(msg); send(msg) }
  const rf = m._remoteFire.bind(m)
  m._remoteFire = msg => { __in.push(msg); return rf(msg) }
  if (typeof m._spot === 'function') {
    const sp = m._spot.bind(m)
    m._spot = (...a) => { __spotIn.push(a); return sp(...a) }
  }
  const sh = BR.combat.shoot
  BR.combat.shoot = function (o, d, mz, w, owner, cos) { __shot.push(owner); return sh.call(this, o, d, mz, w, owner, cos) }
})

try {
  // ============================================================ data, offline
  {
    const page = await open(`${ST}/?map=blocks&seed=1a2b3c4d&class=assault`, 'Offline', { room: false })
    const data = await page.evaluate(async () => {
      const { CLASSES } = await import('/src/combat.js')
      const { CFG, TUNABLES } = await import('/src/config.js')
      const { PROTOCOL } = await import('/src/net.js')
      const em = k => document.querySelector(`#gate .card[data-k="${k}"] em`)?.textContent.trim() ?? null
      return {
        passives: Object.fromEntries(Object.entries(CLASSES).map(([k, v]) => [k, v.passive])),
        spotReveal: CFG.spotReveal, lungeBoost: CFG.lungeBoost,
        tun: Object.fromEntries(['spotReveal', 'lungeBoost'].map(k => [k, TUNABLES.find(r => r[0] === k) ?? null])),
        PROTOCOL, em: { assault: em('assault'), marksman: em('marksman'), breacher: em('breacher') },
      }
    })
    await check('CLASSES passives: assault SPOTTER, marksman QUIET, breacher LUNGE', async () =>
      [data.passives.assault === 'SPOTTER' && data.passives.marksman === 'QUIET' && data.passives.breacher === 'LUNGE', data.passives])
    await check('CFG.spotReveal is 4 and CFG.lungeBoost is 1.25', async () => [data.spotReveal === 4 && data.lungeBoost === 1.25, { spotReveal: data.spotReveal, lungeBoost: data.lungeBoost }])
    await check('TUNABLES has spotReveal and lungeBoost rows (key, min, max, step)', async () =>
      [Object.values(data.tun).every(r => Array.isArray(r) && r.length === 4 && r[1] < r[2] && r[3] > 0), data.tun])
    await check('PROTOCOL is >= 13', async () => [data.PROTOCOL >= 13, data.PROTOCOL])
    await check('loadout cards carry the passive in an <em>: SPOTTER / QUIET / LUNGE', async () =>
      [data.em.assault?.startsWith('SPOTTER') && data.em.marksman?.startsWith('QUIET') && data.em.breacher?.startsWith('LUNGE'), data.em])
    await page.close()
  }

  // ============================================================ LUNGE, offline
  // A page per class, driven by tools/step.js: spawn on a star, jump at another,
  // read the launch speed the frame the body is first in flight.
  const lungeMeasure = async () => {
    const S = await import('/tools/step.js')
    S.stop()
    const p = BR.player, w = BR.world, CFG = BR.CFG
    const out = { passive: p.passive ?? null, cls: BR.combat.cls }
    const launch = () => {
      for (let i = 0; i < Math.min(8, w.stars.length); i++) for (let j = 0; j < w.stars.length; j++) {
        if (i === j) continue
        S.spawnOn(i)
        const to = w.stars[j].position.clone().sub(p.pos)
        const d = to.length(); to.divideScalar(d)
        const hit = w.sweep(p.pos, to, d + 40, p.host)
        if (!hit || hit.object !== w.stars[j]) continue
        const gap = hit.point.distanceTo(p.pos)
        if (gap < 20 || gap > 80) continue
        p.aimDir.copy(to)
        p.requestJump({ point: hit.point, normal: hit.normal, blocked: to.dot(p.normal) < -0.1, object: w.stars[j] })
        let n = 0
        while (p.mode !== 'flying' && n++ < 600) S.step()
        if (p.mode === 'flying') return true
      }
      return false
    }
    if (!launch()) return { ...out, error: 'no clean jump found' }
    out.jumpSpeed = CFG.jumpSpeed
    out.speed = p.vel.length()
    // The thruster, one step: the velocity change is thrust x dt x boost^2.
    const v0 = p.vel.clone()
    p._thrust(S.DT, S.input(['KeyD']))
    out.dv = p.vel.clone().sub(v0).length()
    out.thrustDv = CFG.thrust * S.DT
    // Read live at launch: change the dial, jump again.
    const was = CFG.lungeBoost
    CFG.lungeBoost = 1.5
    out.live = launch() ? p.vel.length() : null
    CFG.lungeBoost = was
    return out
  }
  const lungePages = await Promise.all(['assault', 'breacher'].map(async k => {
    const page = await open(`${ST}/?map=blocks&seed=1a2b3c4d&class=${k}`, 'L-' + k, { room: false })
    await goIn(page)
    return page
  }))
  const [la, lb] = await Promise.all(lungePages.map(p => p.evaluate(lungeMeasure)))
  const near = (a, b, tol = 0.02) => typeof a === 'number' && Math.abs(a - b) <= tol * Math.abs(b)
  await check('LUNGE: the local player carries its class passive: breacher LUNGE, assault SPOTTER', async () => [lb.passive === 'LUNGE' && la.passive === 'SPOTTER', { breacher: lb.passive, assault: la.passive }])
  await check('LUNGE: assault launches at jumpSpeed', async () => [!la.error && near(la.speed, la.jumpSpeed), la])
  await check('LUNGE: breacher launches at jumpSpeed x lungeBoost (1.25)', async () => [!lb.error && near(lb.speed, lb.jumpSpeed * 1.25), lb])
  await check('LUNGE: the boost is read live at launch (lungeBoost 1.5 -> x1.5)', async () => [near(lb.live, lb.jumpSpeed * 1.5), { live: lb.live, want: lb.jumpSpeed * 1.5 }])
  await check('LUNGE: in flight the thrust is thrust x boost^2 (breacher 1.5625x, assault 1x)', async () =>
    [near(lb.dv, lb.thrustDv * 1.25 * 1.25, 0.03) && near(la.dv, la.thrustDv, 0.03), { breacher: lb.dv / lb.thrustDv, assault: la.dv / la.thrustDv }])
  await Promise.all(lungePages.map(p => p.close()))

  // A new room's AI pilots would fire over the shots counted here.
  const noBots = async host => {
    await host.evaluate(() => BR.net.send({ t: 'bots', n: 0 }))
    await host.waitForFunction(() => !BR.net.roster.some(r => r.bot), null, { timeout: 45000 })
  }

  // ============================================================ DM room: QUIET + SPOTTER
  {
    const room = code('PQD')
    const url = k => `${WR}/?room=${room}&map=blocks&class=${k}`
    const p1 = await open(url('assault'), 'Asl') // the host
    await noBots(p1)
    const [p2, p3] = await Promise.all([open(url('marksman'), 'Mks'), open(url('breacher'), 'Brc')])
    await p1.evaluate(() => BR.net.send({ t: 'start' }))
    await Promise.all([p1, p2, p3].map(goIn))
    await Promise.all([p1, p2, p3].map(instrument))
    await Promise.all([p1, p2, p3].map(p => p.waitForFunction(() => BR.match.avatars.size >= 2 && [...BR.match.avatars.values()].every(a => a.buf.length > 0), null, { timeout: 30000 })))
    const id = {}
    for (const [k, p] of [['asl', p1], ['mks', p2], ['brc', p3]]) id[k] = await p.evaluate(() => BR.net.you)

    /** Fire from `slot` on `shooter`; resolves with what it sent and what the observer saw. */
    const fireAt = async (shooter, observer, shooterId, slot) => {
      const before = await observer.evaluate(id => {
        const a = BR.match.avatars.get(id)
        return { ls: a.lastShot, bls: a.body.lastShot ?? null, n: __in.filter(m => m.id === id).length, shot: __shot.filter(o => o === id).length }
      }, shooterId)
      const mine = await shooter.evaluate(async slot => {
        const c = BR.combat, m = BR.match
        const o = { me0: m.me.lastShot, n0: __out.filter(x => x.t === 'fire').length }
        c.selectWeapon(slot)
        for (let i = 0; i < 100 && !o.fired; i++) { if (c.fire(BR.player)) o.fired = true; else await new Promise(r => setTimeout(r, 60)) }
        const f = __out.filter(x => x.t === 'fire')
        o.msg = f.length > o.n0 ? f[f.length - 1] : null
        o.me1 = m.me.lastShot
        return o
      }, slot)
      let seen = false
      try {
        await observer.waitForFunction(([id, n]) => __in.filter(m => m.id === id).length > n && __shot.filter(o => o === id).length >= 0, [shooterId, before.n], { timeout: 6000 })
        seen = true
      } catch {}
      await sleep(150)
      const after = await observer.evaluate(id => {
        const a = BR.match.avatars.get(id)
        return { ls: a.lastShot, bls: a.body.lastShot ?? null, got: __in.filter(m => m.id === id).slice(-1)[0] ?? null, shot: __shot.filter(o => o === id).length }
      }, shooterId)
      return { mine, before, after, seen, moved: after.ls !== before.ls || after.bls !== before.bls, drawn: after.shot > before.shot }
    }

    const sn = await fireAt(p2, p3, id.mks, 0)
    await check('QUIET: a marksman\'s sniper shot goes out with q: 1', async () => [sn.mine.fired && sn.mine.msg?.q === 1 && sn.mine.msg?.w === 'SNIPER', sn.mine.msg])
    await check('QUIET: a quiet local shot leaves match.me.lastShot alone', async () => [sn.mine.fired && sn.mine.me1 === sn.mine.me0, { before: sn.mine.me0, after: sn.mine.me1 }])
    await check('QUIET: the observer receives q: 1, still draws the shot, and its avatar keeps lastShot / body.lastShot', async () =>
      [sn.seen && sn.after.got?.q === 1 && sn.drawn && !sn.moved, { seen: sn.seen, q: sn.after.got?.q, drawn: sn.drawn, before: [sn.before.ls, sn.before.bls], after: [sn.after.ls, sn.after.bls] }])
    await sleep(1200)
    const pi = await fireAt(p2, p3, id.mks, 1)
    await check('QUIET: a marksman\'s pistol shot is quiet too (q: 1, nothing revealed)', async () =>
      [pi.mine.fired && pi.mine.msg?.w === 'PISTOL' && pi.mine.msg?.q === 1 && pi.mine.me1 === pi.mine.me0 && pi.seen && pi.drawn && !pi.moved, { w: pi.mine.msg?.w, q: pi.mine.msg?.q, seen: pi.seen, moved: pi.moved }])

    const ar = await fireAt(p1, p3, id.asl, 0)
    await check('QUIET: an assault\'s shot has no q, and sets me.lastShot', async () => [ar.mine.fired && ar.mine.msg && !('q' in ar.mine.msg) && typeof ar.mine.me1 === 'number' && ar.mine.me1 !== ar.mine.me0, { msg: ar.mine.msg, me: [ar.mine.me0, ar.mine.me1] }])
    await check('QUIET: the observer\'s avatar of an assault moves lastShot and body.lastShot as before', async () =>
      [ar.seen && ar.moved && ar.after.ls > ar.before.ls && ar.after.bls > (ar.before.bls ?? -Infinity), { before: [ar.before.ls, ar.before.bls], after: [ar.after.ls, ar.after.bls] }])
    const sg = await fireAt(p3, p1, id.brc, 0)
    await check('QUIET: a breacher\'s shot has no q and reveals', async () => [sg.mine.fired && sg.mine.msg && !('q' in sg.mine.msg) && sg.seen && sg.moved, { msg: sg.mine.msg, moved: sg.moved }])

    // Class at the moment of firing: a marksman page switched to assault fires loud, and back.
    await p2.evaluate(() => BR.combat.setClass('assault'))
    const sw = await fireAt(p2, p3, id.mks, 0)
    await p2.evaluate(() => BR.combat.setClass('marksman'))
    await check('QUIET: it is the class at the moment of firing (marksman page set to assault fires without q)', async () =>
      [sw.mine.fired && sw.mine.msg?.w === 'AR' && !('q' in sw.mine.msg) && sw.seen && sw.moved, { w: sw.mine.msg?.w, q: sw.mine.msg?.q, moved: sw.moved }])

    // SPOTTER, deathmatch: only the shooter's own screen.
    const hit = (p, victimId) => p.evaluate(async vid => {
      const { weaponByName } = await import('/src/combat.js')
      const m = BR.match, a = m.avatars.get(vid)
      const n0 = __out.filter(x => x.t === 'spot').length
      const t0 = performance.now()
      m._bodyHit(BR.net.you, a.body, 1, weaponByName('AR'), a.player.pos.clone(), false)
      const sp = __out.filter(x => x.t === 'spot')
      return { until: a.spotUntil, dt: a.spotUntil - t0, msg: sp.length > n0 ? sp[sp.length - 1] : null }
    }, victimId)
    const spot = (p, vid) => p.evaluate(vid => { const a = BR.match.avatars.get(vid); return a ? a.spotUntil ?? null : 'none' }, vid)
    const inCount = p => p.evaluate(() => BR.match._spot ? __spotIn.length : -1)

    const s1 = await hit(p1, id.mks)
    await check('SPOTTER (DM): an assault\'s hit marks the body on its own screen for spotReveal (~4000 ms)', async () => [s1.dt > 3500 && s1.dt <= 4100, { dt: s1.dt }])
    await check('SPOTTER (DM): the hit sends no spot (in a deathmatch no other client could use it)', async () => [s1.msg === null, s1.msg])
    await sleep(800)
    await check('SPOTTER (DM): another player\'s screen does not mark it (nothing arrives, no side to share)', async () => {
      const n = await inCount(p3), v = await spot(p3, id.mks)
      return [n === 0 && v === 0, { relayArrived: n, spotUntil: v }]
    })
    const nm = await hit(p2, id.brc), nb = await hit(p3, id.asl)
    await sleep(800)
    await check('SPOTTER: a marksman\'s or breacher\'s hit sends no spot and marks nothing', async () => {
      const a = await spot(p2, id.brc), c = await spot(p3, id.asl), d = await spot(p1, id.brc), e = await spot(p1, id.mks)
      return [!nm.msg && !nb.msg && a === 0 && c === 0 && d === 0 && e === s1.until, { sent: [nm.msg, nb.msg], own: [a, c], others: d, mksUntouched: e === s1.until }]
    })
    await Promise.all([p1, p2, p3].map(p => p.close()))
  }

  // ============================================================ team room: SPOTTER relay, display
  {
    const room = code('PQT')
    const url = k => `${WR}/?room=${room}&map=blocks&mode=team&class=${k}`
    const S = await open(url('assault'), 'Spot') // host
    await noBots(S)
    const [E, T] = [await open(url('breacher'), 'Enemy'), await open(url('marksman'), 'Mate')]
    const ids = {}
    for (const [k, p] of [['S', S], ['E', E], ['T', T]]) ids[k] = await p.evaluate(() => BR.net.you)
    // Sides by hand: S and T one side, E the other (before anyone is in).
    const want = { S: 0, T: 0, E: 1 }
    for (const [k, p] of [['S', S], ['E', E], ['T', T]]) await p.evaluate(t => BR.net.send({ t: 'side', id: BR.net.you, team: t }), want[k])
    await S.waitForFunction(([ids, want]) => Object.entries(ids).every(([k, id]) => BR.net.teamOf(id) === want[k]), [ids, want], { timeout: 45000 })
    for (const p of [E, T]) await p.waitForFunction(([ids, want]) => Object.entries(ids).every(([k, id]) => BR.net.teamOf(id) === want[k]), [ids, want], { timeout: 45000 })
    await S.evaluate(() => BR.net.send({ t: 'start' }))
    await Promise.all([S, E, T].map(goIn))
    await Promise.all([S, E, T].map(instrument))
    await Promise.all([S, E, T].map(p => p.waitForFunction(() => BR.match.avatars.size >= 2 && [...BR.match.avatars.values()].every(a => a.buf.length > 0), null, { timeout: 30000 })))

    const r = await S.evaluate(async eid => {
      const { weaponByName } = await import('/src/combat.js')
      const m = BR.match, a = m.avatars.get(eid)
      const t0 = performance.now()
      m._bodyHit(BR.net.you, a.body, 1, weaponByName('AR'), a.player.pos.clone(), false)
      return { dt: a.spotUntil - t0, msg: __out.filter(x => x.t === 'spot').slice(-1)[0] ?? null }
    }, ids.E)
    await check('SPOTTER (team): the shooter\'s own screen marks the enemy for ~4000 ms and sends { t: \'spot\', id, by }', async () =>
      [r.dt > 3500 && r.dt <= 4100 && r.msg?.id === ids.E && r.msg?.by === ids.S, { dt: r.dt, msg: r.msg }])
    const got = await T.waitForFunction(eid => { const a = BR.match.avatars.get(eid); return a && a.spotUntil > performance.now() }, ids.E, { timeout: 6000 }).then(() => true, () => false)
    const tl = await T.evaluate(eid => BR.match.avatars.get(eid).spotUntil - performance.now(), ids.E)
    await check('SPOTTER (team): the teammate\'s screen marks the enemy too, once the relay lands (~4 s left)', async () => [got && tl > 2000 && tl <= 4100, { left: tl }])
    await sleep(500)
    const en = await E.evaluate(ids => ({
      relay: BR.match._spot ? __spotIn.length : -1,
      marked: [...BR.match.avatars.values()].filter(a => a.spotUntil > performance.now()).length,
      self: BR.match.avatars.has(ids.E),
    }), ids)
    await check('SPOTTER (team): the enemy\'s own client gets the spot and marks nobody (not even itself)', async () => [en.relay > 0 && en.marked === 0 && !en.self, en])
    const mate = await T.evaluate(ids => ({ s: BR.match.avatars.get(ids.S).spotUntil, e: BR.match.avatars.get(ids.E).spotUntil > performance.now() }), ids)
    await check('SPOTTER (team): the teammate\'s mark is on the enemy only, never on the shooter', async () => [mate.e && mate.s === 0, mate])
    // An AR burst is ten hits a second; one spot per half spotReveal is all a teammate needs.
    const burst = await S.evaluate(async eid => {
      const { weaponByName } = await import('/src/combat.js')
      const m = BR.match, a = m.avatars.get(eid), n0 = __out.filter(x => x.t === 'spot').length
      for (let i = 0; i < 5; i++) m._bodyHit(BR.net.you, a.body, 1, weaponByName('AR'), a.player.pos.clone(), false)
      return { sent: __out.filter(x => x.t === 'spot').length - n0, left: a.spotUntil - performance.now() }
    }, ids.E)
    await check('SPOTTER (team): five more hits inside spotReveal/2 send no further spot, and the mark is refreshed locally', async () => [burst.sent === 0 && burst.left > 3900, burst])

    // Display, last: stop S's loop (hideUnseenTags would hide a tag behind a rock
    // between updates) and call the avatar's own update.
    const disp = await S.evaluate(eid => {
      BR.renderer.setAnimationLoop(null)
      const a = BR.match.avatars.get(eid), now = () => performance.now()
      const read = () => { a.update(1 / 60, now()); return { tag: a.tag.visible, halo: a.halo.visible } }
      const o = { reveal: BR.CFG.tagReveal, friendly: a.friendly, hasField: 'spotUntil' in a }
      a.lastShot = -1e9; a.hideUntil = 0; a.down = false
      a.spotUntil = 0; o.off = read()
      a.spotUntil = now() + 4000; o.on = read()
      a.spotUntil = now() - 1; o.expired = read()
      return o
    }, ids.E)
    await check('Avatar display: a spotted enemy shows tag and glow, and hides again when spotUntil passes', async () => {
      if (!(disp.reveal > 0)) return [true, 'tagReveal 0: tags always on, nothing to show']
      return [disp.hasField && !disp.friendly && !disp.off.tag && !disp.off.halo && disp.on.tag && disp.on.halo && !disp.expired.tag && !disp.expired.halo, disp]
    })
    await Promise.all([S, E, T].map(p => p.close()))
  }

  // ============================================================ host bots: LUNGE, QUIET, SPOTTER
  {
    const room = code('PQB')
    const H = await open(`${WR}/?room=${room}&map=blocks&mode=team&class=assault`, 'HostBots')
    await H.evaluate(() => BR.net.send({ t: 'bots', n: 6 }))
    await H.waitForFunction(() => BR.match.bots.size === 6, null, { timeout: 30000 })
    await H.evaluate(() => BR.net.send({ t: 'start' }))
    await sleep(500)
    const r = await H.evaluate(async () => {
      BR.renderer.setAnimationLoop(null)
      const { makeWeapons, CLASSES } = await import('/src/combat.js')
      const { Bot } = await import('/src/bots.js')
      const c = BR.combat, m = BR.match, net = BR.net
      const send = net.send.bind(net)
      net.send = msg => { if (msg.t !== 's') send(msg) }
      const out = { myTeam: net.teamOf(net.you) }
      const bots = [...m.bots.values()]
      // The room dealt these their classes: the constructor must have set the passive from it.
      out.dealt = bots.map(b => [b.cls, b.player.passive ?? null, CLASSES[b.cls].passive ?? null])
      // A breacher built directly, so the LUNGE case is always covered.
      const extra = new Bot('probe', 'Probe', BR.world, BR.scene, c, () => BR.world.randomStar(), 'breacher')
      out.probe = extra.player.passive ?? null
      extra.dispose()
      // Display on a bot: spotUntil in the future shows tag and glow; expired hides.
      const bt = bots.find(b => !b.friendly) ?? bots[0]
      out.botHasField = 'spotUntil' in bt
      const read = () => { bt.update(1 / 60, []); return { tag: bt.tag.visible, halo: bt.halo.visible } }
      if (BR.CFG.tagReveal > 0) {
        bt.lastShot = -1e9; bt.spotUntil = 0; out.botOff = read()
        bt.spotUntil = performance.now() + 4000; out.botOn = read()
        bt.spotUntil = performance.now() - 1; out.botExpired = read()
      }
      bt.spotUntil = 0
      // Even mix across the two sides: assault, marksman, breacher on each.
      const order = ['assault', 'marksman', 'breacher']
      const byTeam = [...bots].sort((a, b) => (a.team ?? 0) - (b.team ?? 0))
      byTeam.forEach((bot, i) => {
        const k = order[i % 3]
        bot.cls = k; bot.weapons = makeWeapons(k); bot.wi = 0; bot.player.setWeapon(bot.weapon.name)
        bot.player.passive = CLASSES[k].passive ?? null
        bot.lastShot = -1e9; if (bot.body) delete bot.body.lastShot
      })
      out.cls = Object.fromEntries(bots.map(b => [b.id, b.cls]))
      out.team = Object.fromEntries(bots.map(b => [b.id, b.team]))
      // Who fired, and who marked whom.
      const fired = {}
      const sh = c.shoot
      c.shoot = function (o, d, mz, w, owner, cos) { fired[owner] = (fired[owner] ?? 0) + 1; return sh.call(this, o, d, mz, w, owner, cos) }
      const marks = { mine: [], other: [], nonAssault: [] }
      const myTeam = net.teamOf(net.you)
      const orig = c.onBodyHit
      c.onBodyHit = (owner, body, dmg, w, at, head) => {
        const v = m.bots.get(body.id), ob = m.bots.get(owner)
        const before = v?.spotUntil ?? 0
        const ret = orig(owner, body, dmg, w, at, head)
        if (v && ob && v.team !== ob.team && !v.down) { // a hit that kills marks nothing (Match._spot)
          const moved = (v.spotUntil ?? 0) > before
          if (ob.cls !== 'assault') marks.nonAssault.push(moved)
          else if (ob.team === myTeam) marks.mine.push(moved)
          else marks.other.push(moved)
        }
        return ret
      }
      let i = 0
      const quietShots = () => bots.filter(b => b.cls === 'marksman').reduce((s, b) => s + (fired[b.id] ?? 0), 0)
      const loudShots = () => bots.filter(b => b.cls === 'assault').reduce((s, b) => s + (fired[b.id] ?? 0), 0)
      for (; i < 150 * 60; i++) {
        c.update(1 / 60); m.update(1 / 60)
        if (i % 600 === 0) await new Promise(r => setTimeout(r, 0))
        if (i > 600 && quietShots() >= 5 && loudShots() >= 5 && marks.mine.length >= 2 && marks.other.length >= 1 && marks.nonAssault.length >= 2) break
      }
      out.simSeconds = +(i / 60).toFixed(1)
      out.quiet = bots.filter(b => b.cls === 'marksman').map(b => ({ shots: fired[b.id] ?? 0, ls: b.lastShot, bls: b.body.lastShot ?? null }))
      out.loud = bots.filter(b => b.cls === 'assault').map(b => ({ shots: fired[b.id] ?? 0, ls: b.lastShot, bls: b.body.lastShot ?? null }))
      out.marks = marks
      out.passives = bots.map(b => [b.cls, b.player.passive ?? null])
      return out
    })
    const passivesRight = r.dealt.every(([k, got, want]) => got === want) && r.dealt.some(x => x[2])
    await check('LUNGE: bots built from the room\'s classes carry player.passive from CLASSES (breacher LUNGE, others per class)', async () => [passivesRight, r.dealt])
    await check('LUNGE: a breacher Bot has player.passive LUNGE', async () => [r.probe === 'LUNGE', r.probe])
    await check('Bot display: a bot with spotUntil in the future shows tag and glow, hidden once it passes', async () => {
      if (!r.botOff) return [true, 'tagReveal 0: nothing to show']
      return [r.botHasField && !r.botOff.tag && !r.botOff.halo && r.botOn.tag && r.botOn.halo && !r.botExpired.tag && !r.botExpired.halo, { off: r.botOff, on: r.botOn, expired: r.botExpired, field: r.botHasField }]
    })
    const quietSeen = r.quiet.filter(x => x.shots > 0)
    await check('QUIET (host bots): marksman bots fire and neither bot.lastShot nor bot.body.lastShot is set', async () =>
      [quietSeen.length > 0 && r.quiet.every(x => x.ls <= 0 && x.bls == null), { sim: r.simSeconds, quiet: r.quiet }])
    const loudSeen = r.loud.filter(x => x.shots > 0)
    await check('QUIET (host bots): assault bots that fire still set both', async () =>
      [loudSeen.length > 0 && loudSeen.every(x => x.ls > 0 && x.bls > 0), { loud: r.loud }])
    await check('SPOTTER (host bots, team): a hit by an assault bot on my side marks an enemy bot; non-assault hits and the other side\'s assaults do not', async () => {
      const { mine, other, nonAssault } = r.marks
      if (r.myTeam == null) return [false, 'the host has no side in the roster (teamOf(you) is ' + r.myTeam + '): cannot judge "on my side"']
      return [mine.length > 0 && mine.every(Boolean) && other.every(x => !x) && nonAssault.every(x => !x), { myTeam: r.myTeam, mine: r.marks.mine.length, markedMine: mine.filter(Boolean).length, other: other.length, markedOther: other.filter(Boolean).length, nonAssault: nonAssault.length, markedNon: nonAssault.filter(Boolean).length }]
    })
    await H.close()
  }
} catch (e) {
  say(false, `could not run the checks: ${String(e).split('\n')[0]}`)
} finally {
  for (const e of errors) say(false, `page error: ${e}`)
  await b.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
