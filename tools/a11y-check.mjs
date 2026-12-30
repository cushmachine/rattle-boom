// Menu accessibility check (2026-12-30): every control on every screen is a
// real button, input or link; has a data-testid, one that nothing else has; has
// a short name with no hidden text in it; and a choice that is always made
// (game, map, side, class) has exactly one pressed. Then the path an outside
// agent takes, by testid, plain clicks and nothing else: landing, CREATE ROOM,
// BIG STAR, START, a loadout, in play on BIG STAR; and again with the keys
// 1/2/3 on the loadout. It builds, then starts its own `wrangler dev` with
// 25 s rounds and 25 s breaks (or runs against URL=<server with those>):
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/a11y-check.mjs
//
// There is no pointer lock stand-in: headless Chrome takes the lock for a click
// or a key, as an agent's browser does. (ESC, the browser's, is a call to
// document.exitPointerLock here.) What counts as a control: button, a[href],
// input, select, textarea, summary, anything with an interactive role, a
// tabindex, an onclick or cursor: pointer outside one of those. Not the touch
// zones: they are aria-hidden. Exits 1 on any FAIL.

import { spawn, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  process.exit(2)
}

const PORT = +process.env.PORT || 8812
const BASE = process.env.URL ?? `http://localhost:${PORT}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }

let dev = null, out = ''
const stop = () => { try { process.kill(-dev.pid) } catch {} }
if (!process.env.URL) {
  execSync('npm run build', { stdio: 'ignore' })
  const state = mkdtempSync(join(tmpdir(), 'rattle-boom-a11y-'))
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--inspector-port', String(PORT + 100), '--persist-to', state,
    '--var', 'ROUND_SECONDS:25', '--var', 'INTERMISSION_MS:25000'],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  dev.stdout.on('data', d => { out += d })
  dev.stderr.on('data', d => { out += d })
  process.on('SIGINT', () => { stop(); process.exit(130) })
}

// --- the audit, run in the page --------------------------------------------------

// Where the choices that are always made live, and the one pressed in each.
const GROUPS = ['#roommodes', '#roommaps', '#loside .seg', '#loadout .cards', '#downcls']

function audit(groups) {
  const bad = []
  const text = s => (s ?? '').replace(/\s+/g, ' ').trim()
  const flat = s => (s ?? '').replace(/\s+/g, '').toLowerCase()
  const shown = el => el.checkVisibility({ visibilityProperty: true })
  const SEMANTIC = 'button, a[href], input:not([type=hidden]), select, textarea, summary'
  const ROLES = /^(button|link|checkbox|radio|switch|tab|menuitem|option|slider|textbox|combobox)$/
  const label = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.dataset.testid ? `[${el.dataset.testid}]` : ''} "${text(el.textContent).slice(0, 30)}"`

  const nameOf = el => {
    const by = el.getAttribute('aria-labelledby')
    if (by) return text(by.split(/\s+/).map(i => document.getElementById(i)?.textContent).join(' '))
    if (text(el.getAttribute('aria-label'))) return text(el.getAttribute('aria-label'))
    if (el.labels?.length) return text([...el.labels].map(l => l.textContent).join(' '))
    return el.matches('input, select, textarea') ? '' : text(el.textContent)
  }

  const controls = new Set(document.querySelectorAll(SEMANTIC))
  const inside = el => !!el.parentElement?.closest(SEMANTIC + ', label')
  for (const el of document.body.querySelectorAll('*')) {
    if (controls.has(el) || inside(el) || el.closest('[aria-hidden=true]')) continue
    const role = el.getAttribute('role')
    const why = role && ROLES.test(role) ? `role=${role}`
      : el.hasAttribute('onclick') ? 'onclick'
        : el.matches('[tabindex]:not([tabindex^="-"])') ? 'tabindex'
          : shown(el) && el.localName !== 'label' && getComputedStyle(el).cursor === 'pointer' ? 'cursor: pointer' : null
    if (why) bad.push(`not semantic (${why}): ${label(el)}`)
  }

  const ids = {}
  for (const el of document.querySelectorAll('[data-testid]')) (ids[el.dataset.testid] ??= []).push(el)
  for (const [id, els] of Object.entries(ids)) if (els.length > 1) bad.push(`testid "${id}" on ${els.length} elements`)

  for (const el of controls) {
    const here = label(el)
    if (!el.dataset.testid) bad.push(`no testid: ${here}`)
    if (el.matches('button') && el.type !== 'button' && !el.closest('form[method=dialog]')) bad.push(`button without type=button: ${here}`)
    const name = nameOf(el)
    if (!name) bad.push(`no name: ${here}`)
    const named = el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')
    if (name && !el.matches('input, select, textarea')) {
      if (!named && shown(el) && flat(el.textContent) !== flat(el.innerText)) bad.push(`hidden text in textContent "${text(el.textContent)}" vs shown "${text(el.innerText)}": ${here}`)
      // Two or more bits of text run together: a name has to be said.
      const parts = [...el.querySelectorAll('*')].filter(c => [...c.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
      if (!named && parts.length > 1) bad.push(`${parts.length} texts run together, no aria-label: ${here}`)
      if (named && shown(el)) {
        const lines = el.innerText.split('\n').map(l => l.trim()).filter(l => l.replace(/[^a-z]/gi, '').length >= 3)
        if (lines.length && !lines.some(l => name.toLowerCase().includes(l.toLowerCase()))) bad.push(`name "${name}" holds none of what shows (${lines.join(' / ')}): ${here}`)
      }
    }
    const lit = el.classList.contains('on') || el.classList.contains('held')
    if (el.hasAttribute('aria-pressed') && lit !== (el.getAttribute('aria-pressed') === 'true')) {
      bad.push(`aria-pressed=${el.getAttribute('aria-pressed')} but lit=${lit}: ${here}`)
    }
    if (lit && !el.hasAttribute('aria-pressed') && !el.closest('#touch-actions')) bad.push(`lit, no aria-pressed: ${here}`)
  }

  for (const sel of groups) {
    const g = document.querySelector(sel)
    if (!g || !shown(g)) continue
    const n = g.querySelectorAll('[aria-pressed=true]').length
    if (n !== 1) bad.push(`${sel}: ${n} pressed, not 1`)
    if (!g.closest('[role=group]') && g.getAttribute('role') !== 'group') bad.push(`${sel}: not a group`)
  }
  return { bad, count: [...controls].filter(shown).length, ids: Object.keys(ids) }
}

/** One screen: how many controls, and everything wrong with them. */
const seen = new Set()
async function scan(page, what) {
  const { bad, count, ids } = await page.evaluate(audit, GROUPS)
  for (const id of ids) seen.add(id)
  check(bad.length === 0 && count > 0, `${what}: ${count} controls${bad.length ? '\n        ' + bad.join('\n        ') : ''}`)
}

// --- the walk ---------------------------------------------------------------------

let browser
const errors = []
const code = () => 'A' + Math.random().toString(36).slice(2, 7).toUpperCase()
async function open(opts = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 }, ...opts })).newPage()
  page.on('pageerror', e => errors.push(String(e)))
  return page
}
// In play, and the page has the focus again: the loadout card that took the click keeps it for a frame or two.
const inPlay = async page => {
  await page.waitForFunction(() => BR.started() && BR.input.locked && !BR.net.round.over && document.body.classList.contains('started'), null, { timeout: 20000 })
  await page.waitForFunction(() => document.activeElement === document.body, null, { timeout: 5000 })
}
const hosting = page => page.waitForFunction(() => globalThis.BR?.match && BR.net.isHost, null, { timeout: 30000 })
const body = page => page.evaluate(() => [...document.body.classList])
const pressed = (page, id) => page.getByTestId(id).getAttribute('aria-pressed')
/** The plain path: landing, CREATE ROOM, a map, START, a loadout by `pick`, in play. */
async function path(page, how, pick) {
  await page.goto(BASE + '/')
  await page.getByTestId('callsign-input').fill('Agent')
  await page.getByTestId('create-room').click()
  await hosting(page)
  await page.getByTestId('map-bigstar').click()
  // The room answers a pick with the arena; START before that is the old one's.
  await page.waitForFunction(() => BR.net.map === 'bigstar' && !document.getElementById('setupnote').textContent, null, { timeout: 10000 })
  check(await pressed(page, 'map-bigstar') === 'true' && await pressed(page, 'map-blocks') === 'false', `${how}: BIG STAR is the one pressed`)
  await page.getByTestId('start-match').click()
  await page.waitForFunction(() => document.body.classList.contains('loadout'))
  await scan(page, `${how}: loadout`)
  await pick()
  await inPlay(page)
  const s = await page.evaluate(() => ({ map: BR.net.map, cls: BR.combat.cls, started: document.body.classList.contains('started'), room: new URL(location.href).searchParams.get('room') }))
  return s
}

try {
  if (dev) {
    for (let t = 0; !/Ready on/.test(out); t += 250) {
      if (t > 60e3) { console.log(out); throw new Error('wrangler dev never came up') }
      await sleep(250)
    }
  }
  browser = await chromium.launch({ args: [...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist'] })

  // --- landing and the dialogs ---------------------------------------------------
  const land = await open()
  await land.goto(BASE + '/')
  await scan(land, 'landing')
  for (const d of ['controls', 'about']) {
    await land.getByTestId(`${d}-open`).click()
    await scan(land, `${d} dialog`)
    await land.getByTestId(`${d}-close`).click()
    check(!(await land.evaluate(id => document.getElementById(id).open, d)), `${d} dialog: CLOSE closes it`)
  }
  // The room code, bad: the landing says so and stays.
  await land.getByTestId('room-code-input').fill('x')
  await land.getByTestId('join-room').click()
  check(/3–12/.test(await land.locator('#menuerr').textContent()), 'landing: JOIN with a bad code says so')

  // --- first through an invite link ----------------------------------------------
  const team = code()
  const host = await open()
  await host.goto(`${BASE}/?room=${team}&map=bigstar&mode=team`)
  await host.getByTestId('callsign-first-input').waitFor()
  await scan(host, 'first join: callsign')
  await host.getByTestId('callsign-first-input').fill('Host')
  await host.getByTestId('callsign-first-join').click()
  await hosting(host)

  // --- a team room: host, two AI pilots, a guest ---------------------------------
  await scan(host, 'room: host, team')
  // A new room starts with AI pilots in it (3); one more, then one fewer.
  const bots = +await host.getByTestId('ai-pilots-count').textContent()
  await host.getByTestId('ai-pilots-inc').click()
  await host.waitForFunction(n => +document.querySelector('[data-testid=ai-pilots-count]').textContent === n, bots + 1)
  check(await host.locator('.who button').count() === bots + 2, `room: every pilot you may move is a button (you and ${bots + 1} AI)`)
  await scan(host, 'room: host, team, AI pilots')
  // A chip moves its pilot to the other side: once for a click, once for Enter (not twice).
  const chip = host.locator('[data-testid^=pilot-b]').first()
  const side0 = await chip.getAttribute('data-team')
  await chip.click()
  await host.waitForFunction(([id, t]) => document.querySelector(`[data-testid=${id}]`).dataset.team !== t, [await chip.getAttribute('data-testid'), side0])
  const side1 = await chip.getAttribute('data-team')
  await sleep(400) // the room takes one move of a pilot per 250 ms
  await chip.focus()
  await host.keyboard.press('Enter')
  await host.waitForFunction(([id, t]) => document.querySelector(`[data-testid=${id}]`).dataset.team !== t, [await chip.getAttribute('data-testid'), side1])
  await sleep(600)
  check(side1 !== side0 && await chip.getAttribute('data-team') === side0, `room: a pilot chip moves its pilot, by click and by Enter, once each (${side0} > ${side1} > ${await chip.getAttribute('data-team')})`)
  await host.getByTestId('ai-pilots-dec').click()
  await host.waitForFunction(n => +document.querySelector('[data-testid=ai-pilots-count]').textContent === n, bots)
  const guest = await open()
  await guest.goto(`${BASE}/?room=${team}`)
  await guest.getByTestId('callsign-first-input').fill('Guest')
  await guest.getByTestId('callsign-first-join').click()
  await guest.waitForFunction(() => globalThis.BR?.match && !BR.net.isHost, null, { timeout: 30000 })
  await scan(guest, 'room: guest')
  check(await guest.getByTestId('map-lane').isDisabled() && await guest.getByTestId('mode-dm').isDisabled(), 'room: a guest may not change the map or the game (disabled)')
  check(await host.getByTestId('map-lane').isEnabled(), 'room: the host may')
  await host.getByTestId('map-lane').click()
  await guest.waitForFunction(() => document.querySelector('[data-testid=map-lane]').getAttribute('aria-pressed') === 'true', null, { timeout: 10000 })
  check(await pressed(guest, 'map-bigstar') === 'false', 'room: the guest\'s pressed map follows the host\'s pick')
  await host.getByTestId('mode-dm').click()
  await guest.waitForFunction(() => document.querySelector('[data-testid=mode-dm]').getAttribute('aria-pressed') === 'true', null, { timeout: 10000 })
  check(await pressed(guest, 'mode-team') === 'false' && await guest.locator('.who button').count() === 0, 'room: and the game; a deathmatch has no side to move to')
  await host.getByTestId('mode-team').click()
  await host.waitForFunction(() => document.body.classList.contains('teamroom') && document.querySelectorAll('.who button').length >= 3)
  // START, and the loadout with its sides.
  await host.getByTestId('start-match').click()
  await host.waitForFunction(() => document.body.classList.contains('loadout'))
  await scan(host, 'loadout: team room')
  const side = await host.evaluate(() => document.querySelector('#loside button[aria-pressed=true]').dataset.testid)
  const other = side === 'loadout-side-cyan' ? 'loadout-side-amber' : 'loadout-side-cyan'
  await host.getByTestId(other).click()
  check(await pressed(host, other) === 'true' && await pressed(host, side) === 'false', `loadout: ${other} pressed, ${side} not`)
  await host.getByTestId('loadout-back').click()
  check(!(await body(host)).includes('loadout'), 'loadout: back leaves it')
  await host.getByTestId('start-match').click()
  await host.getByTestId('loadout-breacher').click()
  await inPlay(host)
  await guest.close()

  // --- the path, by clicks ---------------------------------------------------------
  const a = await open()
  const click = await path(a, 'path (clicks)', async () => {
    check(await pressed(a, 'loadout-assault') === 'true', 'loadout: the pick you had is the one pressed')
    await a.getByTestId('loadout-marksman').click()
  })
  check(click.map === 'bigstar' && click.cls === 'marksman' && click.started, `path (clicks): in play on ${click.map} as ${click.cls}`)
  await sleep(200)
  await scan(a, 'in play')
  // Space, Enter and Tab in play press nothing and move nothing.
  const before = await a.evaluate(() => ({ body: [...document.body.classList].join(' '), url: location.href, started: BR.started() }))
  for (const k of ['Space', 'Enter', 'Tab', 'Space', 'Enter']) await a.keyboard.press(k)
  const after = await a.evaluate(() => ({ body: [...document.body.classList].join(' '), url: location.href, started: BR.started(), active: document.activeElement.tagName, lock: !!document.pointerLockElement }))
  check(after.body === before.body && after.url === before.url && after.started && after.lock && after.active === 'BODY', `in play: Space, Enter and Tab leave the screen alone (${after.active}, lock ${after.lock})`)

  // ESC: the pause menu.
  await a.evaluate(() => document.exitPointerLock())
  await a.waitForFunction(() => document.body.classList.contains('menu'))
  await scan(a, 'pause menu')
  check((await a.getByTestId('start-match').count()) === 1 && (await a.getByTestId('start-match').isHidden()), 'pause menu: START is not on this screen (it is in the setup)')
  await a.getByTestId('pause-resume').click()
  await inPlay(a)

  // The break: the vote, with the pointer free, as ESC leaves it.
  await a.waitForFunction(() => document.body.classList.contains('intermission') || (BR.net.round.over && document.body.classList.contains('menu')), null, { timeout: 40000 })
  await a.evaluate(() => document.exitPointerLock())
  await a.waitForFunction(() => document.body.classList.contains('menu'))
  await sleep(250) // past the ESC that took the lock (main.js, unlockedAt)
  await a.keyboard.press('Escape')
  await a.waitForFunction(() => document.body.classList.contains('intermission'))
  await scan(a, 'vote')
  check((await a.locator('#immaps [aria-pressed=true]').count()) === 0, 'vote: no vote yet, none pressed')
  await a.getByTestId('vote-map-torus').click()
  await a.waitForFunction(() => document.querySelector('[data-testid=vote-map-torus]')?.getAttribute('aria-pressed') === 'true')
  check((await a.locator('#immaps [aria-pressed=true]').count()) === 1, 'vote: TORUS, and only TORUS, pressed')
  await a.getByTestId('vote-map-lane').click()
  await a.waitForFunction(() => document.querySelector('[data-testid=vote-map-lane]')?.getAttribute('aria-pressed') === 'true')
  check(await pressed(a, 'vote-map-torus') === 'false', 'vote: a second vote moves it')
  await scan(a, 'vote, voted')
  check(await a.getByTestId('vote-skip').isVisible() && await a.getByTestId('vote-menu').isVisible(), 'vote: START NOW (host) and MENU are there')

  // The next round, without the pointer: the drop-in prompt.
  await a.waitForFunction(() => document.body.classList.contains('dropin'), null, { timeout: 40000 })
  await scan(a, 'drop-in')
  await a.getByTestId('dropin-play').press('Enter')
  await inPlay(a)
  check(true, 'drop-in: Enter on it takes you back in')
  await a.close()

  // --- the path again, by keys -------------------------------------------------------
  for (const [key, cls] of [['1', 'assault'], ['2', 'marksman'], ['3', 'breacher']]) {
    const b = await open()
    const r = await path(b, `path (key ${key})`, () => b.keyboard.press(key))
    check(r.map === 'bigstar' && r.cls === cls && r.started, `path (key ${key}): in play on ${r.map} as ${r.cls}`)
    await b.context().close()
  }

  // --- the tuning panel (a developer's: ?tune on localhost) --------------------------
  const t = await open()
  await t.goto(`${BASE}/?room=${code()}&map=bigstar&tune`)
  await t.getByTestId('callsign-first-input').fill('Tune')
  await t.getByTestId('callsign-first-join').click()
  await hosting(t)
  await t.getByTestId('start-match').click()
  await t.getByTestId('loadout-assault').click()
  await inPlay(t)
  await t.keyboard.press('t')
  await t.waitForFunction(() => getComputedStyle(document.getElementById('tune')).display === 'block')
  await scan(t, 'tuning panel')
  await t.context().close()

  // --- touch -------------------------------------------------------------------------
  const m = await open({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  await m.goto(BASE + '/?mobile')
  await scan(m, 'touch: landing')
  await m.getByTestId('callsign-input').fill('Touch')
  // An invite link, for ?tune, which a new room does not keep.
  await m.goto(`${BASE}/?room=${code()}&map=bigstar&mobile&tune`)
  await hosting(m)
  await m.getByTestId('start-match').tap()
  await m.getByTestId('loadout-assault').tap()
  await m.waitForFunction(() => BR.started() && BR.input.locked && document.body.classList.contains('started'), null, { timeout: 20000 })
  await sleep(300)
  await scan(m, 'touch: in play')
  check(await pressed(m, 'touch-gyro') === 'false' && await pressed(m, 'touch-scores') === 'false' && await pressed(m, 'touch-ads') === 'false', 'touch: gyro, scores and ADS start unpressed')
  await m.getByTestId('touch-scores').tap()
  check(await pressed(m, 'touch-scores') === 'true', 'touch: SCORES pressed when the scores are up')
  await m.getByTestId('touch-scores').tap()
  await m.getByTestId('touch-settings').tap()
  await scan(m, 'touch: settings')
  await m.getByTestId('touch-settings-done').tap()
  await m.setViewportSize({ width: 390, height: 844 })
  await m.waitForFunction(() => getComputedStyle(document.getElementById('touch-rotate')).display !== 'none')
  await scan(m, 'touch: rotate notice')
  check(await m.getByTestId('touch-move-zone').getAttribute('aria-hidden') === 'true' && await m.getByTestId('touch-look-zone').getAttribute('aria-hidden') === 'true', 'touch: the move and look zones are hidden from the accessibility tree')
  await m.getByTestId('touch-rotate-dismiss').tap()
  await m.getByTestId('touch-menu').tap()
  await m.waitForFunction(() => document.body.classList.contains('menu'))
  await scan(m, 'touch: pause menu')

  // docs/TESTIDS.md names every testid there is, and nothing there is not on a screen above.
  const rows = readFileSync(new URL('../docs/TESTIDS.md', import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('|')).map(l => l.split('|')[1])
  const listed = rows.flatMap(c => [...c.matchAll(/`([^`]+)`/g)].map(m => new RegExp('^' + m[1].replace(/<[^>]+>/g, '[A-Za-z0-9_-]+') + '$')))
  const loose = [...seen].filter(id => !listed.some(r => r.test(id)))
  const gone = listed.filter(r => ![...seen].some(id => r.test(id)))
  check(loose.length === 0, `docs/TESTIDS.md lists every testid seen (${seen.size})${loose.length ? ': missing ' + loose.join(' ') : ''}`)
  check(gone.length === 0, `and every one it lists is on a screen${gone.length ? ': not seen ' + gone.join(' ') : ''}`)
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
} catch (e) {
  check(false, `stopped: ${e.message.split('\n')[0]}`)
} finally {
  await browser?.close()
  stop()
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
