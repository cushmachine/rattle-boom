// Round turn-over check (2026-12-16): the pointer lock is held through the
// end-of-round break, so the next round starts in play; votes are number keys
// and the host's START NOW is ENTER; ESC frees the pointer and brings up the
// menu, and that pilot is out of the next round, unhurt, until the pointer is
// back, in the menu or at the drop-in prompt; a dropped room says DISCONNECTED
// in the menu, not LIVE. And the next arena (2026-12-24): the room settles it
// before the round and the round gets just that, whatever comes in after; the page
// builds it off screen meanwhile and swaps it in. START right after a map is
// picked plays that map. It builds, then starts
// its own `wrangler dev` with 8 s rounds and 4 s breaks:
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/round-check.mjs
//
// Headless Chrome has no pointer lock, so the page gets a stand-in with the
// same element, calls and event; ESC is the browser taking the lock away.
// Exits 1 on any FAIL.

import { spawn, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROTOCOL } from '../src/net.js'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  process.exit(2)
}

const PORT = 8811
const sleep = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }

execSync('npm run build', { stdio: 'ignore' })
const state = mkdtempSync(join(tmpdir(), 'rattle-boom-round-'))
const dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--persist-to', state,
  '--var', 'ROUND_SECONDS:8', '--var', 'INTERMISSION_MS:4000'],
{ stdio: ['ignore', 'pipe', 'pipe'], detached: true })
let out = ''
dev.stdout.on('data', d => { out += d })
dev.stderr.on('data', d => { out += d })
const stop = () => { try { process.kill(-dev.pid) } catch {} }
process.on('SIGINT', () => { stop(); process.exit(130) })

function fakeLock() {
  let held = null
  const changed = () => setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')))
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
  Element.prototype.requestPointerLock = function () { held = this; changed(); return Promise.resolve() }
  Document.prototype.exitPointerLock = function () { if (held) { held = null; changed() } }
}

let browser
const errors = []
/** A new pilot, host of a new room, through START and the loadout into the game. */
async function pilot(code, picks = [], onSend = false) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 640 } })).newPage()
  page.on('pageerror', e => errors.push(String(e)))
  await page.addInitScript(fakeLock)
  await page.goto(`http://localhost:${PORT}/?room=${code}&map=blocks`)
  await page.fill('#namefirst', 'Probe')
  await page.click('#namego')
  // main.js wires START only once the room has answered and the world is built.
  await page.waitForFunction(() => globalThis.BR?.match && BR.net.isHost, null, { timeout: 30000 })
  // One pick sent and applied, the rest and START on top of it, quicker than the lobby sends a pick.
  if (picks.length > 1) {
    await page.click(`#roommaps [data-k="${picks[0]}"]`)
    await page.waitForFunction(k => BR.net.map === k, picks[0], { timeout: 10000 })
  }
  await page.evaluate(([ks, onSend]) => {
    const start = () => document.querySelector('#enter').click()
    if (onSend) { // START the moment the pick has gone out
      const send = BR.net.send
      BR.net.send = function (m) { send.call(this, m); if (m.t === 'settings') { BR.net.send = send; setTimeout(start) } }
    }
    for (const k of ks) document.querySelector(`#roommaps [data-k="${k}"]`).click()
    if (!onSend) start()
  }, [picks.slice(-1), onSend])
  await page.click('#loadout .card[data-k="assault"]')
  await page.waitForFunction(() => globalThis.BR?.started() && BR.input.locked, null, { timeout: 20000 })
  return page
}

const snap = page => page.evaluate(() => ({
  lock: !!document.pointerLockElement && BR.input.locked,
  body: [...document.body.classList],
  over: !!BR.net.round?.over,
  left: BR.net.intermissionLeft,
  alive: BR.match.me.alive,
  hp: BR.combat.hp,
  weapon: BR.combat.weaponIndex,
  vote: BR.net.votes?.[BR.net.you] ?? null,
  live: document.getElementById('iglive').textContent,
  liveShown: !!document.getElementById('iglive').offsetParent,
  clock: document.getElementById('igclock').textContent,
}))
const atBreak = page => page.waitForFunction(() => document.body.classList.contains('intermission'), null, { timeout: 20000 })
const atRound = (page, ms = 10000) => page.waitForFunction(() => !BR.net.round.over, null, { timeout: ms })
/** Two frames of the game's own loop, so what the last message set is drawn. */
const settle = page => page.evaluate(async () => {
  for (let i = 0; i < 2; i++) await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
})
/** A bot's 30 damage into you, down both roads: a relayed hit, and a round of a bot run here. */
const hurtMe = page => page.evaluate(() => {
  const m = BR.match, c = BR.combat, by = [...m.bots.keys()][0] ?? 'nobody'
  c.revive()
  const before = c.hp
  m._hit({ t: 'hit', to: BR.net.you, by, dmg: 30, src: [0, 0, 0] })
  m._bodyHit(by, m.me, 30, c.weapon, BR.player.pos.clone())
  const lost = before - c.hp
  c.revive()
  return lost
})

// --- the next arena, as the room settles it: bare sockets, no page ---------------

/** Someone in room `code`, whose round is running if they are the first there. */
async function sock(code, map, name = 'Sock') {
  const ws = new WebSocket(`ws://localhost:${PORT}/room/${code}`), inbox = [], waiting = []
  ws.onmessage = e => {
    const m = { ...JSON.parse(e.data), at: Date.now() }, i = waiting.findIndex(w => w.test(m))
    if (i >= 0) waiting.splice(i, 1)[0].take(m)
    else inbox.push(m)
  }
  const c = {
    ws, inbox,
    send: m => ws.send(JSON.stringify(m)),
    /** The first message `test` likes, from those not asked for yet; null if there is none in `ms`. */
    get: (test, ms = 13000) => {
      const i = inbox.findIndex(test)
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0])
      return new Promise(take => {
        const w = { test, take }
        waiting.push(w)
        setTimeout(() => { if (waiting.includes(w)) { waiting.splice(waiting.indexOf(w), 1); take(null) } }, ms)
      })
    },
    over: () => c.get(m => m.t === 'round' && m.round.over),
    round: () => c.get(m => m.t === 'round' && !m.round.over),
    next: ms => c.get(m => m.t === 'next', ms),
    clear: () => { inbox.length = 0 },
  }
  await new Promise(r => { ws.onopen = r })
  c.send({ t: 'hello', v: PROTOCOL, name, map, mode: 'dm', cls: 'assault' })
  c.hi = await c.get(m => m.t === 'welcome')
  c.send({ t: 'in' })
  if (map) { c.send({ t: 'start' }); await c.round() }
  return c
}
const same = (a, b) => !!a && !!b && a.map === b.map && a.mode === b.mode && a.seed === b.seed
const say = a => a ? `${a.map} ${a.seed ?? a.mode}` : a

/** The vote, and everything that can come after it is settled. */
async function settled() {
  const a = await sock('CHKSA', 'blocks'), b = await sock('CHKSA')
  let over = await a.over()
  a.send({ t: 'vote', map: 'torus' })
  b.send({ t: 'vote', map: 'torus' })
  let next = await a.next()
  const lead = over.round.until - next.now
  check(next.map === 'torus' && next.until === over.round.until && lead > 500 && lead < 1300, `e. the vote settles ${say(next)}, ${lead} ms before the round`)
  b.clear()
  a.send({ t: 'vote', map: 'deep' })
  b.send({ t: 'vote', map: 'deep' })
  b.send({ t: 'next', map: 'deep', mode: 'dm', seed: 1 })
  a.send({ t: 'settings', map: 'lane', mode: 'dm' }) // the host, after it is settled
  const c = await sock('CHKSA')
  check(same(c.hi.next, next) && c.hi.seed !== next.seed, `e. someone who joins then is told it too: ${say(c.hi.next)}`)
  let round = await b.round()
  check(same(round, next) && round.at >= over.round.until - 60, `e. the round is that arena, not a late vote's or a late host's: ${say(round)}`)
  check(!b.inbox.some(m => m.t === 'votes') && !b.inbox.some(m => m.t === 'next'), 'e. late votes are dropped, and a client\'s own `next` goes nowhere')
  // The host's late change is the round after's: known as the break begins, so settled then.
  check(round.pending?.map === 'lane', `e. the host's late change waits: ${round.pending?.map}`)
  over = await b.over()
  next = await b.next(500)
  check(next?.map === 'lane' && !over.round.vote, `e. a change waiting is settled as the break begins: ${say(next)}`)
  // Now everyone but C goes, the host first: it changes nothing.
  a.ws.close()
  b.ws.close()
  round = await c.get(m => m.t === 'round' && !m.round.over && m.map === 'lane')
  check(same(round, next), `e. the host leaving then changes nothing: ${say(round)}`)
  // Staying where we are is settled too, with the seed we have, so there is nothing to build.
  const lane = round
  c.clear()
  await c.over()
  c.send({ t: 'vote', map: 'lane' })
  next = await c.next()
  round = await c.round()
  check(same(next, lane) && round.seed === undefined, `e. voting to stay keeps the arena: ${say(next)}, nothing new in the round`)
  c.ws.close()
}

/** The host's START NOW, once, again and late. */
async function skipped() {
  const a = await sock('CHKSB', 'blocks')
  await a.over()
  a.send({ t: 'vote', map: 'deep' })
  await a.get(m => m.t === 'votes')
  const t = Date.now()
  a.send({ t: 'skip' })
  const next = await a.next(500)
  await sleep(300)
  a.send({ t: 'skip' })
  a.send({ t: 'skip' })
  const round = await a.round(), ms = round.at - t
  check(next?.map === 'deep' && same(round, next) && ms > 1300 && ms < 2000, `f. skip settles at once (${say(next)}) and starts ${ms} ms later; more of them change nothing`)
  check(!a.inbox.some(m => m.t === 'next'), 'f. and settle nothing again')
  const over = await a.over()
  a.send({ t: 'vote', map: 'deep' })
  await a.get(m => m.t === 'votes')
  const t2 = Date.now()
  a.send({ t: 'skip' })
  const stay = await a.round()
  check(stay.at - t2 < 400 && stay.seed === undefined && over.round.until - stay.at > 2000, `f. with no arena to build, skip starts at once (${stay.at - t2} ms)`)
  a.ws.close()
}

/** SWITCH NOW. */
async function switched() {
  const a = await sock('CHKSC', 'blocks')
  a.send({ t: 'settings', map: 'torus', mode: 'team', now: true })
  const over = await a.over(), next = await a.next(500)
  check(next?.map === 'torus' && next.mode === 'team' && over.round.until - next.now > 3500, `g. SWITCH NOW settles as its break begins: ${say(next)}`)
  const round = await a.round()
  check(same(round, next) && round.pending === null && round.at >= over.round.until - 60, `g. and the round is it: ${say(round)}`)
  a.ws.close()
}

/** Everybody goes while an arena is settled, and somebody comes back. */
async function emptied() {
  const a = await sock('CHKSD', 'blocks')
  await a.over()
  const next = await a.next()
  a.ws.close()
  await sleep(150)
  const b = await sock('CHKSD')
  check(!b.hi.started && !b.hi.round.over && b.hi.next === null && b.hi.seed !== next.seed, 'h. emptied with an arena settled: back to setup, and it is forgotten')
  const stray = await b.get(m => m.t === 'round' || m.t === 'next', 2500)
  check(!stray, `h. its alarm starts nothing (${stray?.t ?? 'quiet'})`)
  b.send({ t: 'start' })
  await b.round()
  await b.over()
  const again = await b.next(), round = await b.round()
  check(again.seed !== next.seed && same(round, again), `h. and the next break settles its own: ${say(again)}`)
  b.ws.close()
}

/** Messages no page of ours sends. */
async function hostile() {
  const odd = { toString: 1, valueOf: 1 }, a = await sock('CHKSE', 'blocks'), b = await sock('CHKSE', undefined, odd)
  for (const t of ['fire', 'hit', 'spot', 'side', 'died']) a.send({ t, id: odd, by: odd })
  a.send({ t: 'died', by: '__proto__' })
  a.send({ t: 'died', by: odd })
  await a.get(m => m.t === 'died', 1000)
  a.send({ t: 'died', by: b.hi.you })
  const m = await b.get(m => m.t === 'died' && m.by === b.hi.you, 2000)
  check(!!b.hi && m?.scores[b.hi.you].k === 1 && Object.values(m.scores).every(s => Number.isInteger(s.k)) && a.ws.readyState === 1, 'i. odd ids and names pay nobody and throw nobody out')
  a.ws.close()
  b.ws.close()
}

try {
  for (let t = 0; !/Ready on/.test(out); t += 250) {
    if (t > 60e3) { console.log(out); throw new Error('wrangler dev never came up') }
    await sleep(250)
  }
  // The GPU where headless has one: on SwiftShader a frame can take a tenth of
  // a second or more, and the rounds and breaks here are only seconds long.
  browser = await chromium.launch({ args: [...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist'] })
  const page = await pilot('CHKRA')

  // a. The lock is held over the end of a round, and into the next one.
  await atBreak(page)
  await settle(page)
  let s = await snap(page)
  check(s.lock && s.over && !s.body.includes('menu'), 'a. round over: the sheet is up and the lock is still held')
  const moved = await page.evaluate(() => {
    // Turn the mouse, and press and never let go: both are the break's.
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: 300, movementY: 120 }))
    document.dispatchEvent(new MouseEvent('mousedown', { button: 0 }))
    window.__dx = 0
    window.__shots = 0
    const update = BR.player.update.bind(BR.player), fire = BR.combat.onFire
    BR.player.update = (dt, input) => { window.__dx = Math.max(window.__dx, Math.abs(input.dx), Math.abs(input.dy)); return update(dt, input) }
    BR.combat.onFire = (...a) => { window.__shots++; fire(...a) }
    return BR.input.dx === 300 && BR.input.firing
  })
  await atRound(page)
  await sleep(700)
  s = await snap(page)
  const got = await page.evaluate(() => ({ dx: window.__dx, shots: window.__shots, started: BR.started() }))
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })))
  check(s.lock && got.started && !s.over && !s.body.includes('dropin') && !s.body.includes('intermission') && !s.body.includes('menu') && s.alive,
    'a. next round: straight into play, no drop-in prompt')
  check(moved && got.dx === 0 && got.shots === 0, `a. the break's mouse is dropped: turn ${got.dx}, shots ${got.shots}`)

  // b. Keys on the sheet: a number votes, ENTER starts now.
  await atBreak(page)
  await settle(page)
  const second = await page.evaluate(() => document.querySelectorAll('#immaps button')[1].dataset.map)
  await page.keyboard.press('2')
  await page.waitForFunction(() => BR.net.votes?.[BR.net.you], null, { timeout: 2000 }).catch(() => {})
  s = await snap(page)
  check(s.vote === second && s.weapon === 0 && s.lock, `b. key 2 votes ${s.vote} with the lock held, and draws no gun (slot ${s.weapon})`)
  const left = s.left
  await page.keyboard.press('Enter')
  // Not at once: the arena it settles is given 1.5 s to be built (worker.js SKIP_LEAD).
  const early = await atRound(page, 1900).then(() => true, () => false)
  check(early && left > 2.2, `b. ENTER as host ends the break, with ${left?.toFixed(1)} s still on it`)

  // The arena settled in the break is built off screen, and is the one that goes up.
  await page.evaluate(() => {
    const half = BR.CFG.roomHalf, seed = BR.world.seed
    window.__lead = { steps: 0, wrong: 0 }
    BR.onFrame = () => {
      const a = BR.ahead()
      if (!a) return
      __lead.steps++
      __lead.world = a.world
      if (BR.CFG.roomHalf !== half || BR.world.seed !== seed) __lead.wrong++
    }
  })
  await atBreak(page)
  await page.waitForFunction(() => BR.net.next, null, { timeout: 4000 })
  const locked = await page.evaluate(() => ({ next: BR.net.next, cards: [...document.querySelectorAll('#immaps button')].filter(b => !b.disabled).length, status: document.getElementById('imstatus').textContent }))
  await page.keyboard.press('1')
  // The host changes the game now: it is a change to what is settled, for the round after; and back again.
  const pick = async mode => {
    await page.evaluate(m => { document.querySelector(`#roommodes [data-k="${m}"]`).click(); document.getElementById('nextround').click() }, mode)
    await page.waitForFunction(m => (BR.net.pending?.mode ?? 'dm') === m, mode, { timeout: 500 }).catch(() => {})
    return page.evaluate(() => ({ pending: BR.net.pending, note: document.getElementById('setupnote').textContent }))
  }
  const notes = [await page.evaluate(() => document.getElementById('setupnote').textContent)]
  const teams = await pick('team'), undone = await pick('dm')
  notes.push(teams.note, undone.note)
  check(teams.pending?.map === locked.next.map && teams.pending.mode === 'team' && undone.pending === null, `b. the host's change then keeps the settled map (${say(teams.pending)}), and undoing it leaves none`)
  check(/ from the next round\.$/.test(notes[0]) && /TEAM from the round after next\.$/.test(notes[1]) && notes[2] === notes[0], `b. the note: "${notes.join('" "')}"`)
  await atRound(page)
  await settle(page)
  const up = await page.evaluate(() => {
    BR.onFrame = null
    let lights = 0
    BR.scene.traverse(o => { if (o.isLight) lights++ })
    return { ...__lead, world: BR.world === __lead.world, seed: BR.world.seed, map: BR.net.map, vote: BR.net.votes[BR.net.you] ?? null, left: !!BR.ahead(), lights, bare: !BR.world.station }
  })
  check(locked.cards === 0 && /^Next: /.test(locked.status) && up.vote === null, `b. settled: "${locked.status}", no card to press, a late key votes nothing`)
  check(up.steps > 5 && up.world && up.seed === locked.next.seed && up.map === locked.next.map && !up.left, `b. the arena built in the break (${up.map}, ${up.steps} frames of it) is the one that goes up`)
  check(up.wrong === 0 && up.lights === (up.map === 'lattice' && up.bare ? 8 : 7), `b. the game never ran on the next map's numbers meanwhile (${up.wrong} frames), ${up.lights} lights after`)

  // c. ESC in the break frees the pointer. Until it is back you are out of the
  // round and nothing hurts, in the menu or at the prompt.
  await page.evaluate(() => {
    window.__down = null
    const send = BR.net.send.bind(BR.net)
    BR.net.send = m => { if (m.t === 's') window.__down = m.b.find(b => b.id === BR.net.you)?.d; send(m) }
  })
  /** The browser takes the lock on ESC; the page hears of it, and the menu opens. */
  const esc = async () => {
    await page.evaluate(() => document.exitPointerLock())
    await page.waitForFunction(() => document.body.classList.contains('menu'), null, { timeout: 2000 }).catch(() => {})
  }
  /** Out of the round: not alive here, no damage, down on everybody else's screen. */
  const outOf = async where => {
    await page.waitForFunction(() => window.__down === 1, null, { timeout: 2000 }).catch(() => {})
    s = await snap(page)
    const lost = await hurtMe(page)
    check(!s.alive && lost === 0 && await page.evaluate(() => window.__down) === 1, `c. ${where}: alive ${s.alive}, damage taken ${lost}`)
  }
  const backIn = async how => {
    await page.waitForFunction(() => BR.match.me.alive && window.__down === 0, null, { timeout: 3000 }).catch(() => {})
    s = await snap(page)
    const lost = await hurtMe(page)
    check(s.lock && s.alive && !s.body.includes('dropin') && !s.body.includes('menu') && lost === 60, `c. ${how}: in, alive ${s.alive}, damage taken ${lost}`)
  }

  await atBreak(page)
  await esc()
  s = await snap(page)
  check(!s.lock && s.over && s.body.includes('menu') && !s.body.includes('intermission') && s.liveShown,
    'c. ESC in the break: the lock goes and the menu comes up')
  await atRound(page)
  await settle(page)
  s = await snap(page)
  check(s.body.includes('menu') && !s.body.includes('dropin'), 'c. next round from the menu: the menu stays, no prompt over it')
  await outOf('in that menu')
  await page.click('#resume')
  await backIn('RESUME')

  // Back to the sheet, cursor free: keys typed elsewhere are not the sheet's.
  await atBreak(page)
  await esc()
  await sleep(150) // past the ESC that took the lock (main.js, unlockedAt)
  await page.keyboard.press('Escape')
  await atBreak(page)
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'note'; i.style.cssText = 'position:fixed;top:0;left:0;z-index:99'; document.body.append(i); i.focus() })
  await page.keyboard.type('3')
  await page.keyboard.press('Enter')
  await sleep(300)
  s = await snap(page)
  check(s.over && s.vote === null, `c. 3 and ENTER typed in a text field: no vote (${s.vote}), the break goes on`)
  await page.evaluate(() => document.getElementById('note').remove())
  await atRound(page)
  await settle(page)
  s = await snap(page)
  check(s.body.includes('dropin') && !s.body.includes('menu'), 'c. next round from the sheet without the lock: the drop-in prompt')
  await outOf('at the prompt')
  await page.keyboard.press('Escape')
  await settle(page)
  s = await snap(page)
  check(s.body.includes('menu') && !s.body.includes('dropin'), 'c. ESC at the prompt: the menu')
  await outOf('in the menu from the prompt')
  await page.click('#resume')
  await backIn('RESUME')

  // RESUME in the break takes the lock back, so the round needs no click.
  await atBreak(page)
  await esc()
  await page.click('#resume')
  await atBreak(page)
  s = await snap(page)
  check(s.lock && s.over, 'c. RESUME in the break: the sheet again, with the lock')
  await atRound(page)
  await settle(page)
  await backIn('the round after it')

  // d. The room drops, mid-round and in a break.
  const gone = async p => {
    await p.evaluate(() => BR.net.ws.close())
    await p.waitForFunction(() => !BR.net.open, null, { timeout: 5000 })
    await settle(p)
    await sleep(200)
    return snap(p)
  }
  const dropped = s => s.body.includes('menu') && !s.body.includes('intermission') && s.liveShown && /DISCONNECTED/.test(s.live) && !/LIVE/.test(s.live) && !s.clock
  s = await gone(page)
  check(dropped(s), `d. dropped mid-round, the menu reads "${s.live}" ${s.clock}`)
  await page.context().close() // one game drawing at a time
  const two = await pilot('CHKRB')
  await atBreak(two)
  s = await gone(two)
  check(dropped(s), `d. dropped in a break, the menu reads "${s.live}" ${s.clock}`)

  await two.context().close()

  for (const [code, picks] of [['CHKRC', ['bigstar']], ['CHKRD', ['deep', 'bigstar']]]) {
    const p = await pilot(code, picks)
    const [map, pending, url] = await p.evaluate(() => [BR.net.map, BR.net.pending, new URL(location.href).searchParams.get('map')])
    check(map === 'bigstar' && url === map && !pending && await p.evaluate(() => BR.world.seed === BR.net.seed), `j. START right after picking ${picks.join(', then ')} plays ${map}`)
    await p.context().close()
  }
  {
    // And START between the pick going out and the room's answer to it.
    const p = await pilot('CHKRE', ['bigstar'], true)
    const map = await p.evaluate(() => BR.net.map)
    check(map === 'bigstar', `j. START before the room has answered the pick of bigstar plays ${map}`)
    await p.context().close()
  }

  await Promise.all([settled(), skipped(), switched(), emptied(), hostile()])

  check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
} catch (e) {
  check(false, `stopped: ${e.message.split('\n')[0]}`)
} finally {
  await browser?.close()
  stop()
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
