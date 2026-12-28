// Play the game from a command line, as a person would: keys, mouse, screenshots.
// For an agent that knows nothing about the code, against a running game:
//
//   npx wrangler dev --port 8911 --var ROUND_SECONDS:1800   (after npm run build)
//   PLAYWRIGHT_DIR=<dir> node tools/playtest.mjs start --url http://localhost:8911 --map blocks
//   node tools/playtest.mjs controls
//   node tools/playtest.mjs do 'shot before; move 700 0 400; tap space, burst jump 4 200'
//   node tools/playtest.mjs stop
//
// start   --url <base> --map <key> [--gfx low|high] [--mode dm|team] [--class assault|marksman|breacher]
//         [--side cyan|amber] [--players 1|2] [--bots [n]] [--out <dir>] [--rotate]
//         Makes a new room through the game's own screens and leaves the browser
//         running. No --bots is an empty room; --bots alone is the 3 a new room gets.
//         At a round's end it votes to stay on the map, unless --rotate.
// do      '<steps>' [--out <dir>]   One call, one move: the game runs on between calls.
// controls [--out <dir>]            The controls, as the game tells the player.
// stop    [--out <dir>]             A session left alone stops itself after 30 minutes.
//
// Steps: `;` runs in turn, `&` runs side by side, `,` chains inside one side:
//   'hold w 1500 & wait 300, move 400 -100 600, fire 200 ; shot after'
// A step starts with `B:` to be done by the second player.
//   hold <key> <ms>   tap <key>   down <key>   up <key>   keys: w a s d q e c space shift
//                                                         tab esc enter capslock 1-9, w+a
//   move <dx> <dy> [ms]   the mouse, + is right and down, smoothly over ms (300);
//                         about 700 turns 90 degrees unzoomed
//   fire [ms]   zoom <ms>   wheel <n>   wait <ms>   click <x> <y> (menus only)
//   shot <name>   burst <name> <count> <ms apart>
//   stage <meters>   not a move a player has: puts B about that far off, in A's
//                    view, to judge how well a pilot shows (local game only)
// Keys and buttons still down when a call ends are let go.
//
// Playwright is not a dependency: npm i it in a scratch dir, PLAYWRIGHT_DIR.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const IDLE = 30 * 60e3
const sleep = ms => new Promise(r => setTimeout(r, ms))
const die = msg => { console.error(msg); process.exit(1) }

const args = process.argv.slice(2)
const cmd = args.shift()
const opts = {}, rest = []
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) rest.push(args[i])
  else opts[args[i].slice(2)] = args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : args[++i]
}
const out = resolve(typeof opts.out === 'string' ? opts.out : join(tmpdir(), 'rattle-boom-playtest'))
const sessionFile = join(out, 'session.json')

// --- the command line ----------------------------------------------------------

async function call(path, body) {
  const s = JSON.parse(readFileSync(sessionFile, 'utf8'))
  const r = await fetch(`http://127.0.0.1:${s.port}/${path}`, { method: 'POST', headers: { 'x-token': s.token }, body: body ?? '' })
  const text = await r.text()
  if (!r.ok) throw new Error(text)
  return text
}
const running = () => call('ping').then(() => true, () => false)

async function cli() {
  if (cmd === 'start') {
    if (typeof opts.url !== 'string' || typeof opts.map !== 'string') die('start needs --url <base> and --map <key>')
    mkdirSync(out, { recursive: true })
    if (await running()) die(`a session is already running in ${out}: stop it first, or give another --out`)
    rmSync(sessionFile, { force: true })
    const log = join(out, 'driver.log')
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', ...args], { detached: true, stdio: ['ignore', openSync(log, 'w'), openSync(log, 'a')] })
    let dead = false
    child.on('exit', () => { dead = true })
    child.unref()
    for (let i = 0; i < 360 && !dead; i++) {
      await sleep(500)
      if (await running()) { console.log(await call('status')); process.exit(0) }
    }
    if (!dead) child.kill()
    die(`the session did not start:\n${readFileSync(log, 'utf8').slice(-3000)}`)
  }
  if (!['do', 'controls', 'stop'].includes(cmd)) die('usage: playtest.mjs start|do|controls|stop (see the head of the file)')
  try { console.log(await call(cmd, rest.join(' '))) } catch (err) {
    die(err.cause || err.code === 'ENOENT' ? `no session in ${out}` : err.message)
  }
}

// --- the session ---------------------------------------------------------------

/** Headless Chrome has no pointer lock: the same element, calls and event (round-check.mjs). */
function fakeLock() {
  let held = null
  const changed = () => setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')))
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
  Element.prototype.requestPointerLock = function () { held = this; changed(); return Promise.resolve() }
  Document.prototype.exitPointerLock = function () { if (held) { held = null; changed() } }
}

/**
 * In the page: what comes and goes on the HUD, kept from one call to the next so
 * that nothing is missed while the agent thinks, and how long this call's frames take.
 */
function watch() {
  const $ = id => document.getElementById(id)
  const w = window.__watch ??= { saw: new Set(), low: Infinity }
  w.frames = []
  w.last = null
  if (w.on) return
  w.on = true
  const tick = t => {
    if (w.last != null && w.frames.length < 1e5) w.frames.push(t - w.last)
    w.last = t
    if (!document.body.classList.contains('menu')) w.low = Math.min(w.low, +$('hpnum').textContent)
    for (const e of $('feed').children) w.saw.add(e.textContent.trim())
    if ($('banner').classList.contains('on')) w.saw.add($('banner').innerText.replace(/\n+/g, ' · '))
    const r = $('reticle').classList
    if (r.contains('killed')) w.saw.add('kill marker')
    else if (r.contains('hit')) w.saw.add('hit marker')
    if ($('down').classList.contains('on')) w.saw.add($('down').querySelector('b').textContent)
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** In the page: the HUD as it stands now, and the watch's account of the call. */
function read() {
  const $ = id => document.getElementById(id)
  const body = document.body.classList
  const w = window.__watch
  const f = w.frames.slice().sort((a, b) => a - b)
  const since = { lowestHealth: w.low === Infinity ? undefined : w.low, seen: [...w.saw] }
  w.saw.clear()
  w.low = Infinity
  const screen = ['intermission', 'loadout', 'dropin', 'menu'].find(c => body.contains(c)) ?? 'playing'
  const me = $('board').querySelector('tr.me')
  const hud = {
    screen,
    map: $('board').querySelector('h3 span')?.textContent,
    clock: $('clock').textContent,
    kills: me ? +me.cells[1].textContent : undefined,
    deaths: me ? +me.cells[2].textContent : undefined,
  }
  if (screen === 'playing') Object.assign(hud, {
    health: +$('hpnum').textContent,
    alive: !$('down').classList.contains('on'),
    weapon: document.querySelector('#weapslots > .held b')?.textContent,
    overheated: $('heatbar').classList.contains('locked'),
    airborne: !$('thrustwrap').hidden,
    crosshair: ['blocked', 'jump', 'void'].filter(c => $('reticle').classList.contains(c)),
  })
  if (screen === 'intermission') hud.text = $('intermission').innerText.replace(/\n+/g, ' | ')
  return {
    hud,
    sinceLastCall: since,
    frameMs: { median: +f[f.length >> 1]?.toFixed(1), max: +f.at(-1)?.toFixed(1) },
  }
}

const KEYS = { space: 'Space', shift: 'ShiftLeft', tab: 'Tab', esc: 'Escape', enter: 'Enter', capslock: 'CapsLock' }
const keyCode = k => KEYS[k] ?? (/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : null)
const ARITY = { hold: [2, 2], tap: [1, 1], down: [1, 1], up: [1, 1], move: [2, 3], fire: [0, 1], zoom: [1, 1], wheel: [1, 1], wait: [1, 1], click: [2, 2], shot: [1, 1], burst: [3, 3], stage: [1, 1] }

/** The whole script, checked before anything moves. */
function parse(script, players) {
  const groups = script.split(/[;\n]/).filter(s => s.trim()).map(g => g.split('&').map(chain => chain.split(',').map(text => {
    const m = text.trim().match(/^(?:([AB]):\s*)?(\S+)\s*(.*)$/)
    const [, who = 'A', op, tail] = m ?? []
    const a = tail ? tail.trim().split(/\s+/) : []
    const n = ARITY[op]
    if (!n || a.length < n[0] || a.length > n[1]) throw new Error(`bad step "${text.trim()}"`)
    if ((who === 'B' || op === 'stage') && players < 2) throw new Error(`"${text.trim()}" needs --players 2`)
    const keys = ['hold', 'tap', 'down', 'up'].includes(op) ? a[0].toLowerCase().split('+').map(keyCode) : []
    if (keys.includes(null)) throw new Error(`unknown key in "${text.trim()}"`)
    const nums = { hold: a.slice(1), move: a, fire: a, zoom: a, wheel: a, wait: a, click: a, burst: a.slice(1), stage: a }[op] ?? []
    if (nums.some(x => !Number.isFinite(+x))) throw new Error(`not a number in "${text.trim()}"`)
    if ((op === 'shot' || op === 'burst') && !/^[\w-]+$/.test(a[0])) throw new Error(`a shot's name is letters, digits, - and _: "${a[0]}"`)
    return { who, op, a, keys }
  })))
  if (!groups.length) throw new Error('no steps')
  return groups
}

async function serve() {
  const log = (...a) => console.log(...a)
  let chromium
  try { ({ chromium } = createRequire((process.env.PLAYWRIGHT_DIR ?? '.') + '/')('playwright')) } catch {
    die('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  }
  const browser = await chromium.launch({
    headless: true, channel: process.env.PW_CHANNEL ?? 'chromium',
    args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  })
  const base = opts.url.replace(/\/+$/, '')
  const count = opts.players === '2' ? 2 : 1
  const room = 'PT' + randomBytes(3).toString('hex').toUpperCase()
  const players = {}, errors = []
  // Numbered on from whatever is in the out dir, so no session overwrites another's shots.
  let calls = Math.max(0, ...readdirSync(out).map(f => +/^(\d+)-.*\.png$/.exec(f)?.[1] || 0)), voter = null

  const end = async code => {
    clearInterval(voter)
    rmSync(sessionFile, { force: true })
    await browser.close().catch(() => {})
    process.exit(code)
  }
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => end(0))

  /** A pilot, through the same screens a person goes through. */
  async function join_(who) {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage()
    page.setDefaultTimeout(60000)
    page.on('pageerror', e => errors.push(`${who} ${e}`))
    page.on('console', m => m.type() === 'error' && errors.push(`${who} console: ${m.text()}`))
    page.on('response', r => r.status() >= 400 && errors.push(`${who} ${r.status()} ${new URL(r.url()).pathname}`))
    await page.addInitScript(fakeLock)
    const q = new URLSearchParams({ room, map: opts.map, mode: opts.mode ?? 'dm' })
    if (opts.gfx) q.set('gfx', opts.gfx)
    await page.goto(`${base}/?${q}`)
    await page.fill('#namefirst', `Tester-${who}`)
    await page.click('#namego')
    await page.locator('#r-pilots').filter({ hasText: `Tester-${who}` }).waitFor()
    if (who === 'A' && !(await page.locator(`#roommaps button.on[data-k="${opts.map}"]`).count())) throw new Error(`no map "${opts.map}"`)
    if (who === 'A') {
      // A new room has 3 AI pilots; the host's own buttons make it what was asked.
      const want = opts.bots === undefined ? 0 : opts.bots === true ? 3 : +opts.bots
      const bots = async () => +(await page.textContent('#r-bots .botn'))
      for (let i = 0; i < 20 && await bots() !== want; i++) {
        await page.click(await bots() > want ? '#r-bots .minus' : '#r-bots .plus')
        await page.waitForTimeout(250)
      }
    }
    // START, or ENTER THE FIGHT; wired only once the world is built.
    for (let i = 0; i < 300 && !(await page.evaluate(() => document.body.classList.contains('loadout'))); i++) {
      await page.click('#enter', { timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(200)
    }
    if (opts.side) await page.click(`#loside button[data-t="${opts.side === 'amber' ? 1 : 0}"]`)
    await page.click(`#loadout .card[data-k="${opts.class ?? 'assault'}"]`)
    await page.waitForFunction(() => !document.body.classList.contains('menu'))
    players[who] = { page, keys: new Set() }
    log(`${who} is in`)
  }

  await join_('A')
  if (count === 2) await join_('B')
  await sleep(3000)

  // Nobody voting means a different map next round: stay on the one under test.
  if (!opts.rotate) voter = setInterval(() => {
    for (const p of Object.values(players)) p.page.evaluate(map => {
      const b = document.body.classList.contains('intermission') && document.querySelector(`#immaps [data-map="${map}"]`)
      if (b && !b.dataset.voted) { b.dataset.voted = 1; b.click() }
    }, opts.map).catch(() => {})
  }, 1000)

  // --- steps -------------------------------------------------------------------

  /** Mouse movement as a locked pointer reports it, a frame at a time. */
  const move = (page, dx, dy, ms) => page.evaluate(([dx, dy, ms]) => new Promise(done => {
    let t0 = null, sx = 0, sy = 0
    const step = v => Math.max(-400, Math.min(400, v)) // the game drops bigger jumps (input.js)
    const tick = t => {
      t0 ??= t
      const k = Math.min(1, (t - t0) / Math.max(1, ms))
      for (let x = Math.round(dx * k) - sx, y = Math.round(dy * k) - sy; x || y; x -= step(x), y -= step(y)) {
        document.dispatchEvent(new MouseEvent('mousemove', { movementX: step(x), movementY: step(y), bubbles: true }))
      }
      sx = Math.round(dx * k); sy = Math.round(dy * k)
      if (k < 1) requestAnimationFrame(tick)
      else done()
    }
    requestAnimationFrame(tick)
  }), [dx, dy, ms])

  async function press(p, code, down) {
    if (down) p.keys.add(code)
    else p.keys.delete(code)
    await (down ? p.page.keyboard.down(code) : p.page.keyboard.up(code))
    // A browser takes the pointer back on ESC, before the page hears of it.
    if (down && code === 'Escape') await p.page.evaluate(() => document.exitPointerLock())
  }
  async function button(p, which, down) {
    if (down) p.keys.add(which)
    else p.keys.delete(which)
    await (down ? p.page.mouse.down({ button: which }) : p.page.mouse.up({ button: which }))
  }

  /** Puts B on a surface about `want` meters off, where A is looking. */
  async function stage(want) {
    const eye = await players.A.page.evaluate(() => {
      if (!globalThis.BR) return null
      const { camera, player } = BR
      return { at: camera.position.toArray(), q: camera.quaternion.toArray(), body: player.pos.toArray() }
    })
    if (!eye) throw new Error('stage works only on a local game')
    const got = await players.B.page.evaluate(([eye, want]) => {
      const { world, player: p, CFG } = BR
      const V = p.pos.constructor, Q = BR.camera.quaternion.constructor
      const at = new V(...eye.at), body = new V(...eye.body), q = new Q(...eye.q)
      let best = null
      for (let yaw = -40; yaw <= 40; yaw += 2) for (let pitch = -22; pitch <= 22; pitch += 2) {
        if (Math.abs(yaw) < 8 && pitch < 4) continue // behind A's own body, low in the middle of the screen
        const y = yaw * Math.PI / 180, x = pitch * Math.PI / 180
        const dir = new V(Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x)).applyQuaternion(q)
        const hit = world.sweep(at, dir, 600)
        if (!hit) continue
        const spot = hit.point.clone().addScaledVector(hit.normal, CFG.playerRadius)
        const to = spot.clone().sub(at), L = to.length()
        if (world.sweep(at, to.divideScalar(L), L - 0.4)) continue
        const off = Math.abs(spot.distanceTo(body) - want) + Math.hypot(yaw, pitch) * 0.05
        if (!best || off < best.off) best = { off, hit, spot }
      }
      if (!best) return null
      const n = best.hit.normal.clone()
      const tan = body.clone().sub(best.spot).projectOnPlane(n)
      if (tan.lengthSq() < 1e-4) tan.set(1, 0, 0).projectOnPlane(n)
      tan.normalize()
      p.vel.set(0, 0, 0); p.impactSpeed = 0; p.timer = 0; p.landT = null
      p.orient.identity(); p.bodyUp.copy(n); p.aimDir.copy(tan)
      p._restPose(); p._attach(best.hit); p._restOn(tan)
      return Math.round(p.pos.distanceTo(body))
    }, [eye, want])
    if (got == null) throw new Error('nowhere to stand B in A\'s view: turn A and try again')
    await sleep(600) // for A to hear of it
    return got
  }

  async function run(script) {
    const groups = parse(script, count)
    const tag = String(++calls).padStart(3, '0')
    const shots = [], notes = [], t0 = Date.now()
    const shot = async (p, name) => {
      const path = join(out, `${tag}-${name}.png`)
      const ms = Date.now() - t0
      await p.page.screenshot({ path })
      shots.push({ path, ms })
    }
    const step = async ({ who, op, a, keys }) => {
      const p = players[who]
      if (op === 'hold' || op === 'tap' || op === 'down') for (const k of keys) await press(p, k, true)
      if (op === 'hold' || op === 'tap') await sleep(op === 'hold' ? +a[1] : 60)
      if (op === 'hold' || op === 'tap' || op === 'up') for (const k of keys) await press(p, k, false)
      if (op === 'move') await move(p.page, +a[0], +a[1], +(a[2] ?? 300))
      if (op === 'fire' || op === 'zoom') {
        const which = op === 'fire' ? 'left' : 'right'
        await button(p, which, true)
        await sleep(+(a[0] ?? 50))
        await button(p, which, false)
      }
      if (op === 'wheel') await p.page.evaluate(n => document.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(n) * 100 })), +a[0])
      if (op === 'wait') await sleep(+a[0])
      if (op === 'click') {
        if (await p.page.evaluate(() => !document.body.classList.contains('menu') && !!document.pointerLockElement && !document.body.classList.contains('intermission'))) throw new Error('click is for menus; in the game it is fire')
        await p.page.mouse.click(+a[0], +a[1])
      }
      if (op === 'shot') await shot(p, a[0])
      if (op === 'burst') {
        const start = Date.now()
        for (let i = 0; i < Math.min(30, +a[1]); i++) {
          await sleep(start + i * +a[2] - Date.now())
          await shot(p, `${a[0]}-${i + 1}`)
        }
      }
      if (op === 'stage') notes.push(`B stands ${await stage(+a[0])} m from A`)
    }
    for (const p of Object.values(players)) await p.page.evaluate(watch)
    let failed = null
    try {
      for (const group of groups) {
        const done = await Promise.allSettled(group.map(async chain => { for (const s of chain) await step(s) }))
        failed = done.find(d => d.status === 'rejected')?.reason
        if (failed) break
      }
    } finally {
      for (const p of Object.values(players)) for (const k of [...p.keys]) {
        await (k === 'left' || k === 'right' ? button(p, k, false) : press(p, k, false)).catch(() => {})
      }
    }
    const report = { ms: Date.now() - t0, shots, notes, failed: failed?.message, players: {} }
    for (const [who, p] of Object.entries(players)) report.players[who] = await p.page.evaluate(read)
    report.errors = errors.splice(0)
    return report
  }

  const status = async () => ({ out, map: opts.map, room, ...await run('shot start') })

  async function controls() {
    const { page } = players.A
    return page.evaluate(() => {
      const groups = [...document.querySelectorAll('#controls section')].map(s =>
        `${s.querySelector('h3').textContent.toUpperCase()}\n` + [...s.querySelectorAll('dt')].map(dt =>
          `  ${[...dt.querySelectorAll('kbd')].map(k => k.textContent).join(' ')}: ${dt.nextElementSibling.textContent}`).join('\n'))
      const cards = [...document.querySelectorAll('#loadout .card')].map(c => [...c.children].map(e => e.textContent.trim()).join(' · '))
      return `${groups.join('\n')}\nLOADOUT\n  ${cards.join('\n  ')}`
    })
  }

  const token = randomBytes(16).toString('hex')
  let idle = setTimeout(() => end(0), IDLE)
  let queue = Promise.resolve()
  const server = createServer((req, res) => {
    if (req.headers['x-token'] !== token) { res.writeHead(403); return res.end() }
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      const path = req.url.slice(1)
      if (path === 'ping') return res.end()
      clearTimeout(idle)
      queue = queue.then(async () => {
        try {
          if (path === 'stop') { res.end('stopped'); return end(0) }
          res.end(path === 'controls' ? await controls() : JSON.stringify(path === 'status' ? await status() : await run(body), null, 1))
        } catch (err) { res.writeHead(400); res.end(err.message) }
        idle = setTimeout(() => end(0), IDLE)
      })
    })
  })
  server.requestTimeout = 0
  server.listen(0, '127.0.0.1', () => writeFileSync(sessionFile, JSON.stringify({ port: server.address().port, pid: process.pid, token }), { mode: 0o600 }))
}

if (cmd === 'serve') serve().catch(err => die(err.stack))
else cli()
