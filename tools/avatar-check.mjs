#!/usr/bin/env node
// How somebody else's body is drawn (avatar.js, match.js), headless, against a
// running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/avatar-check.mjs [http://localhost:8123]
//
// Stops the render loop, takes over performance.now, and runs a real Match on
// a stand-in net: snapshots and round messages go in as they would off the
// wire, and Match.update is stepped at 60 Hz.
//
//   stale    3 s after its last snapshot a body's mesh, tag and glow are hidden
//            and it cannot be shot (not before), and the next snapshot shows it
//            again where it is now, with no slide from where it froze
//   respawn  down at A, then up at B 21 m away: every step after that word
//            draws it at B, never on the way there, and no footstep is read
//            out of the jump (2026-12-16: it showed at A, then streaked)
//   reset    Avatar.reset() empties the buffer and hides the body; a round
//            start and a new arena (setWorld) do it to every avatar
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
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${info === undefined ? '' : `  [${JSON.stringify(info)}]`}`); if (!ok) failed++ }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await b.newPage({ viewport: { width: 320, height: 180 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto(base)
  await page.waitForFunction(() => globalThis.BR && BR.world)

  const results = await page.evaluate(async () => {
    BR.renderer.setAnimationLoop(null) // nothing steps the sim but us
    const { Match } = await import('/src/match.js')
    let T = 100000
    performance.now = () => T

    const out = []
    const check = (name, fn) => {
      try { const [ok, info] = fn(); out.push([!!ok, name, info]) } catch (e) { out.push([false, name, 'threw: ' + String(e).split('\n')[0]]) }
    }

    const handlers = {}
    const emit = (type, m) => handlers[type]?.(m)
    const net = {
      you: 'me', host: 'me', isHost: false, open: true, code: 'CHECK', map: 'blocks', mode: 'dm',
      seed: BR.world.seed >>> 0, round: null, pending: null, timeLeft: null, scores: {}, votes: {},
      roster: [{ id: 'me', name: 'Me' }, { id: 'r1', name: 'One' }, { id: 'r2', name: 'Two' }],
      on: (type, fn) => { handlers[type] = fn },
      send: () => {},
      nameOf: id => id,
      teamOf: () => null,
    }
    const el = () => document.createElement('div')
    const ui = { board: el(), banner: el(), feed: el(), status: el(), respawn: () => {} }
    // No lobby and no scoreboard: nothing here reads them.
    class Bare extends Match { _drawLobby() {} _drawBoard() {} }
    const match = new Bare({ net, world: BR.world, scene: BR.scene, combat: { bodies: [] }, player: BR.player, ui })

    const A = [0, 0, 0], B = [21, 0, 0], C = [21, 10, 0]
    const snap = (id, p, extra = {}) => ({ id, p, q: [0, 0, 0, 1], a: [0, 0, -1], v: 0, m: 0, c: 0, w: 0, f: 0, d: 0, h: 100, ...extra })
    const send = (...list) => emit('s', { ts: T, b: list })
    const step = (ms = 1000 / 60) => { T += ms; match.update(ms / 1000) }
    // Snapshots at 20 Hz with three frames between, for `secs`.
    const run = (secs, list, each) => {
      for (let i = 0; i < Math.round(secs * 20); i++) {
        send(...list)
        for (let k = 0; k < 3; k++) { step(); each?.() }
      }
    }
    const one = match.avatars.get('r1'), two = match.avatars.get('r2')
    one.friendly = two.friendly = true // tag and glow always on, so hiding them shows
    const drawn = a => [a.player.mesh.visible, a.tag.visible, a.halo.visible]
    const shown = a => drawn(a).every(Boolean)
    const hidden = a => !drawn(a).some(Boolean)
    const off = (a, p) => Math.hypot(a.player.mesh.position.x - p[0], a.player.mesh.position.y - p[1], a.player.mesh.position.z - p[2])

    // --- stale
    run(1, [snap('r1', A)])
    check('a body with fresh snapshots is drawn and shootable', () => [shown(one) && one.body.alive, drawn(one)])
    const last = T - 50 // when the last snapshot arrived
    while (T < last + 2900) step()
    check('2.9 s without a snapshot: still drawn and shootable', () => [shown(one) && one.body.alive, drawn(one)])
    while (T < last + 3050) step()
    check('3 s without a snapshot: mesh, tag and glow hidden, not shootable', () => [hidden(one) && !one.body.alive, drawn(one)])
    send(snap('r1', B))
    let worst = 0
    for (let k = 0; k < 12; k++) { step(); worst = Math.max(worst, off(one, B)) }
    check('the next snapshot shows it again, shootable', () => [shown(one) && one.body.alive, drawn(one)])
    check('and only where it is now: no slide from where it froze', () => [worst < 0.01, { worstMetres: worst }])

    // --- respawn
    run(1, [snap('r1', A)])
    run(1, [snap('r1', A, { d: 1, h: 0 })])
    check('down: hidden', () => [!one.player.mesh.visible && !one.tag.visible && !one.body.alive, drawn(one)])
    worst = 0
    let frames = 0, stepped = null
    run(0.5, [snap('r1', B, { c: 1 })], () => {
      worst = Math.max(worst, off(one, B))
      stepped ??= one.player.stepped
      if (shown(one)) frames++
    })
    check('up 21 m away: every step draws it at the spawn, none on the way', () => [worst < 0.01 && frames === 30, { worstMetres: worst, framesShown: frames }])
    check('and the jump is not read as a stride', () => [stepped === 0, { stepped }])

    // --- reset
    run(0.5, [snap('r1', A), snap('r2', B)])
    one.reset?.()
    check('Avatar.reset() empties the buffer and hides the body', () => [
      typeof one.reset === 'function' && one.buf.length === 0 && hidden(one), { buffered: one.buf.length, drawn: drawn(one) }])

    const all = () => [one, two].every(a => a.buf.length === 0 && hidden(a))
    run(0.5, [snap('r1', A), snap('r2', B)])
    emit('round', { round: { over: false } })
    check('a round start resets every avatar', () => [all(), { buffered: [one.buf.length, two.buf.length] }])
    send(snap('r1', C), snap('r2', A))
    step()
    check('and the next snapshot draws each only where it says', () => [
      shown(one) && shown(two) && off(one, C) < 0.01 && off(two, A) < 0.01, { metres: [off(one, C), off(two, A)] }])

    run(0.5, [snap('r1', A), snap('r2', B)])
    match.setWorld(BR.world, false)
    check('a new arena resets every avatar', () => [all(), { buffered: [one.buf.length, two.buf.length] }])

    match.dispose()
    return out
  })

  for (const r of results) say(...r)
  say(!errors.length, 'no page errors', errors.length ? errors : undefined)
} finally {
  await b.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
