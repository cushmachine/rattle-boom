#!/usr/bin/env node
// Bots-only class balance sim, headless, against a running `wrangler dev`
// (bots live in a room, so the static server is not enough):
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/class-sim.mjs [http://localhost:8787] [map=blocks] [simSeconds=240] [bots=6]
//
// One host page that never deploys itself. It asks the room for bots, starts
// the round, takes the sim off the render loop and steps combat + match at
// exactly 1/60 s (a page in software WebGL runs at 7-10 fps, so the real loop
// is slow motion). The room deals every bot a random class; here they are
// RE-CLASSED client-side into an even mix (bots 6 -> 2 assault, 2 marksman,
// 2 breacher) so the counts compare class to class. Re-classing is what the
// bot's constructor does for its class: cls, its guns, weapon 0 drawn, and
// the player's passive (CLASSES[cls].passive, absent before class passives).
//
// Prints ONE JSON line: { map, sim, bots, total, assault: { n, kills, deaths,
// kd }, marksman: {...}, breacher: {...} }, then any page errors. A kill is a
// bot going down from a hit by another bot, credited to the shooter's class
// and charged to the victim's.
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

const base = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '')
const MAP = process.argv[3] || 'blocks'
const SECS = +(process.argv[4] || 240)
const BOTS = +(process.argv[5] || 6)

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errs = []
let out = null
try {
  const page = await b.newPage({ viewport: { width: 320, height: 200 } })
  page.on('pageerror', e => errs.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
  await page.addInitScript(() => localStorage.setItem('rattleboom.name', 'Sim'))
  const room = 'SIM' + Math.random().toString(36).slice(2, 7).toUpperCase()
  await page.goto(`${base}/?room=${room}&map=${MAP}&class=assault`)
  await page.waitForFunction(() => globalThis.BR?.net?.open && BR.match, null, { timeout: 60000 })
  await page.evaluate(n => BR.net.send({ t: 'bots', n }), BOTS)
  await page.waitForFunction(n => BR.match.bots.size === n, BOTS, { timeout: 30000 })
  await page.evaluate(() => BR.net.send({ t: 'start' }))
  await page.waitForTimeout(500)
  out = await page.evaluate(async ({ secs, map }) => {
    BR.renderer.setAnimationLoop(null)
    const { makeWeapons, CLASSES } = await import('/src/combat.js')
    const c = BR.combat, m = BR.match
    const send = BR.net.send.bind(BR.net)
    BR.net.send = msg => { if (msg.t !== 's') send(msg) }
    const bots = [...m.bots.values()]
    const order = ['assault', 'marksman', 'breacher']
    bots.forEach((bot, i) => {
      const k = order[i % order.length]
      bot.cls = k
      bot.weapons = makeWeapons(k)
      bot.wi = 0
      bot.player.setWeapon(bot.weapon.name)
      if (bot.player) bot.player.passive = CLASSES[k].passive ?? null
    })
    const stat = Object.fromEntries(order.map(k => [k, { n: bots.filter(b => b.cls === k).length, kills: 0, deaths: 0 }]))
    const clsOf = id => m.bots.get(id)?.cls
    const orig = c.onBodyHit
    c.onBodyHit = (owner, body, dmg, w, at, head) => {
      const victim = m.bots.get(body.id)
      const was = victim?.down
      const ret = orig(owner, body, dmg, w, at, head)
      if (victim && !was && victim.down) {
        const ok = clsOf(owner), vk = victim.cls
        if (ok) stat[ok].kills++
        stat[vk].deaths++
      }
      return ret
    }
    for (let i = 0; i < secs * 60; i++) {
      c.update(1 / 60); m.update(1 / 60)
      if (i % 600 === 0) await new Promise(r => setTimeout(r, 0))
    }
    let total = 0
    for (const k of order) {
      const s = stat[k]
      total += s.kills
      s.kd = s.deaths ? +(s.kills / s.deaths).toFixed(2) : s.kills
    }
    return { map, sim: secs, bots: bots.length, total, ...stat }
  }, { secs: SECS, map: MAP })
} catch (e) {
  errs.push('sim failed: ' + String(e).split('\n')[0])
} finally {
  await b.close()
}
if (out) console.log(JSON.stringify(out))
console.log('errors', JSON.stringify(errs.slice(0, 5)))
process.exit(out ? 0 : 1)
