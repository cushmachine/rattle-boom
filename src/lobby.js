import { Net, newRoomCode, roomFromLocation, savedName, saveName, inviteLink } from './net.js'
import { MAPS, savedMap, saveMap, mapFromLocation, resolveMap } from './maps.js'
import { mapSvg, MAP_HINTS } from './map-art.js'
import { CLASSES } from './combat.js'
import { MODES } from './match.js'
import { choice } from './prefs.js'
import { setFeedbackUser } from './feedback.js'
import { preserveParams } from './mobile.js'

/** A class key: ?class=, else this browser's last pick, else Assault. */
export const classPref = choice('rattleboom.class', CLASSES, 'assault')
/** Deathmatch or Team, the same way. It seeds any room you create. */
export const modePref = choice('rattleboom.mode', MODES, 'dm')
const pickedMode = () => modePref.picked('mode')

// The front door (2026-10-23, second pass, Charles: "add a callsign and create
// room. THEN pick a map"). Everything is a room now, and alone is a room with
// AI pilots in it:
//
//   LANDING  — callsign, then CREATE ROOM, or a code and JOIN. Nothing else.
//   ROOM     — the host sets the game and the map and adds AI pilots, then
//              STARTs; everyone else sees the same rows read-only and waits.
//   LOADOUT  — Assault, Marksman or Breacher, once, right before your first spawn.
//
// Everything in here is DOM. Nothing behind it runs against you until you
// have been through the loadout (main.js, the loop).

const $ = id => document.getElementById(id)

function goRoom(code, map = null, mode = null) {
  const u = new URL(location.href)
  u.search = ''
  u.searchParams.set('room', code.toUpperCase())
  // Only a NEW room needs to be told; an existing one already has its own.
  if (map) u.searchParams.set('map', map)
  if (mode) u.searchParams.set('mode', mode)
  preserveParams(u)
  location.href = u
}

/**
 * A segmented picker: one button per entry, the current one lit. Only a click
 * saves — highlighting the current choice on load must not pin it, or a change
 * of default never reaches anyone who has opened the game once.
 *
 * A click rewrites the URL in place, so a reload keeps the choice, and
 * `onPick` hands the key over (a room's settings). Returns `light(key)` for
 * whoever has the real answer (the room) to relight it.
 */
function picker(el, entries, current, save, param, onPick, render = null) {
  const buttons = []
  const light = k => {
    for (const b of buttons) {
      b.classList.toggle('on', b.dataset.k === k)
      b.setAttribute('aria-pressed', b.dataset.k === k)
    }
  }
  const pick = key => {
    save(key)
    light(key)
    const u = new URL(location.href)
    u.searchParams.set(param, key)
    history.replaceState(history.state, '', u)
    onPick(key)
  }
  for (const [key, e] of Object.entries(entries)) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.k = key
    b.dataset.testid = `${param}-${key}`
    if (render) render(b, key, e)
    else b.textContent = e.label
    b.addEventListener('click', () => pick(key))
    el.append(b)
    buttons.push(b)
  }
  light(current)
  return { light, buttons }
}

/**
 * The loadout: a card per class, the last pick lit. A card, or its number, picks it and
 * goes in; that click is also the gesture the pointer lock needs. main.js
 * calls this once Combat exists, because a pick has to reach it.
 *
 * Returns `pick(key)` — the pick without going in, which is what C in the game
 * and the death screen use, so all three can never disagree — and `show()`.
 */
export function wireLoadout(current, onPick) {
  const box = $('loadout')
  const cards = [...box.querySelectorAll('.card')]
  const light = k => {
    for (const c of cards) {
      c.classList.toggle('on', c.dataset.k === k)
      c.setAttribute('aria-pressed', c.dataset.k === k)
    }
  }
  let now = current
  const pick = key => {
    now = key
    classPref.save(key)
    light(key)
    const u = new URL(location.href)
    u.searchParams.set('class', key)
    history.replaceState(history.state, '', u)
    onPick(key)
  }
  const go = key => { pick(key); enter() }
  const hide = () => document.body.classList.remove('loadout')
  for (const c of cards) c.addEventListener('click', () => go(c.dataset.k))
  box.addEventListener('keydown', e => {
    const k = Object.keys(CLASSES)[+e.key - 1]
    if (k) go(k)
    if (e.key === 'Escape') hide()
  })
  box.querySelector('.back').addEventListener('click', hide)
  light(current)
  return {
    pick,
    show() {
      document.body.classList.add('loadout')
      light(now)
      box.querySelector(`.card[data-k="${now}"]`)?.focus()
    },
  }
}

function defaultName() {
  return 'Pilot-' + String((Math.random() * 900 + 100) | 0)
}

/** Wire the landing: a callsign, then CREATE ROOM or a code and JOIN. */
export function wireMenu() {
  // The game's keys live on window: typing a name with a C in it must not
  // swap class, and a 2 must not draw the pistol.
  const gate = $('gate')
  gate.addEventListener('keydown', e => e.stopPropagation())
  gate.addEventListener('keyup', e => e.stopPropagation())
  const name = $('namein')
  name.value = savedName()
  name.placeholder = 'Pilot-000'
  const keep = () => { const n = name.value.trim(); if (n) { saveName(n); setFeedbackUser(n) } }
  // On every keystroke, not only on change: CREATE ROOM and JOIN leave the
  // page, and would otherwise take a name typed but not yet blurred with them.
  name.addEventListener('input', keep)

  // A new room starts on this browser's last game and map (or a ?map= /
  // ?mode= link's); its host can change both in the room.
  $('mkroom').addEventListener('click', () => { keep(); if (!savedName()) saveName(defaultName()); goRoom(newRoomCode(), mapFromLocation() ?? savedMap(), pickedMode()) })
  const join = () => {
    const c = $('joinin').value.trim()
    if (!/^[A-Za-z0-9]{3,12}$/.test(c)) { $('menuerr').textContent = 'a room code is 3–12 letters or digits'; return }
    keep()
    if (!savedName()) saveName(defaultName())
    goRoom(c)
  }
  $('joingo').addEventListener('click', join)
  $('joinin').addEventListener('keydown', e => { if (e.key === 'Enter') join() })
}

/**
 * Into the game: take the pointer. The loop in main.js sees the lock and does
 * the rest — the first time, that is your spawn. Chrome rejects a re-lock made
 * too soon after Esc; swallow it, the button can just be pressed again.
 */
let _enterOverride = null
/** Mobile/touch hook: replace requestPointerLock entry without touching desktop. */
export function setEnterHandler(fn) { _enterOverride = fn }

export function enter() {
  if (_enterOverride) { _enterOverride(); return }
  const canvas = document.querySelector('canvas')
  if (!canvas?.requestPointerLock) {
    const msg = 'Rattle Boom needs a desktop browser with mouse & keyboard.'
    const el = $('setupnote') || $('menuerr')
    if (el) el.textContent = msg
    return
  }
  Promise.resolve(canvas.requestPointerLock()).catch(() => {})
}

/** Ask for a callsign once, the first time someone arrives through a link. */
function askName() {
  const box = $('namebox')
  const input = $('namefirst')
  box.hidden = false
  input.value = defaultName()
  input.focus()
  input.select()
  return new Promise(resolve => {
    let settled = false
    const onKey = e => { if (e.key === 'Enter') done() }
    const done = () => {
      if (settled) return
      settled = true
      input.removeEventListener('keydown', onKey)
      const n = input.value.trim() || defaultName()
      saveName(n)
      setFeedbackUser(n)
      box.hidden = true
      resolve(n)
    }
    $('namego').addEventListener('click', done, { once: true })
    input.addEventListener('keydown', onKey)
  })
}

/**
 * If the URL names a room, join it before the world is built — the room's seed
 * decides which arena that is. Resolves with a connected Net, or null (no room
 * in the URL, or the room could not be reached: then the landing comes back
 * with the reason).
 */
export async function joinFromLocation() {
  const code = roomFromLocation()
  if (!code) return null
  // The room has its own setup, so the landing's rows and buttons go.
  $('landing').hidden = true
  $('landacts').hidden = true
  const name = savedName() || await askName()
  const status = $('gatestatus')
  status.textContent = `joining room ${code}…`
  let net
  try {
    net = await connectRoom(code, name, mapFromLocation() ?? savedMap(), pickedMode())
  } catch (why) {
    status.textContent = ''
    $('landing').hidden = false
    $('landacts').hidden = false
    $('menuerr').textContent = `could not join ${code}: ${why}`
    return null
  }
  status.textContent = ''
  const lobby = $('lobby')
  lobby.hidden = false
  const acts = $('roomacts')
  acts.hidden = false
  // The link is whatever room this page is in now (match.js draws it), so the
  // button keeps working across a room switch.
  const copy = lobby.querySelector('.copy')
  copy.addEventListener('click', async () => {
    const link = $('r-invite').querySelector('.link')
    try { await navigator.clipboard.writeText(link.value) } catch {
      link.select()
      document.execCommand?.('copy')
    }
    copy.textContent = 'COPIED'
    setTimeout(() => { copy.textContent = 'COPY INVITE' }, 1500)
  })
  acts.querySelector('.leave').addEventListener('click', leaveRoom)
  return net
}

/** Out of rooms altogether: the landing. */
export function leaveRoom() {
  const u = new URL(location.href)
  u.search = ''
  preserveParams(u)
  location.href = u
}

/**
 * Connect to room `code`. `map` and `mode` only matter to a room nobody is in
 * yet (they seed its settings). Resolves with the connected Net, or rejects
 * with a reason a person can read.
 */
export async function connectRoom(code, name = savedName() || defaultName(), map = savedMap(), mode = pickedMode()) {
  const net = new Net(code.toUpperCase())
  await net.connect(name, map, classPref.picked('class'), mode)
  return net
}

/** A fresh room code, for CREATE NEW ROOM in the game's menu. */
export { newRoomCode }

/**
 * Where the room's own rows live: the setup panel (before you have been in,
 * in any room) or the in-game menu's two panels (after). They are MOVED, not
 * copied, so every listener and every query (match.js _drawLobby) still finds
 * them wherever they are.
 */
export function layoutRoom(ingame) {
  const rows = id => $(id)
  if (ingame) {
    $('igRoom').append(...['r-room', 'r-invite', 'r-pilots', 'r-bots'].map(rows))
    $('igMap').append(...['r-game', 'r-map'].map(rows))
  } else {
    $('lobby').append(...['r-room', 'r-invite', 'r-game', 'r-map', 'r-pilots', 'r-bots'].map(rows))
  }
}

/**
 * The room's game and map rows and its buttons, for whichever room this page
 * is in: `getNet()` is asked every time, so a room switch (main.js) only has
 * to call `attach(net)` to bring them along.
 *
 * Before the start a host's pick is a `settings` message straight away: the
 * room answers with a new arena for everybody (lobby rows are drawn from that
 * answer). Once the round is running a pick is only a DRAFT, lit here and
 * nowhere else, until the host says when:
 *
 *   SWITCH NOW  — `settings` with `now`: the round ends on its score and the
 *                 next one, a few seconds later, is the new arena.
 *   NEXT ROUND  — `settings`: it waits for the round's clock (net.pending), or in
 *                 a break whose next arena is settled (net.next), for the round after.
 *   END ROUND   — `end`: the round ends now, same arena.
 *
 * The setup screen's one button: host START, guest WAITING FOR THE HOST, then
 * ENTER THE FIGHT. `onEnter` is main.js's.
 */
export function wireRoom(getNet, onEnter) {
  let draft = null // the host's in-game pick, not yet sent
  // What a pick is a change to: the arena, or once the next round's is settled, that.
  const current = () => getNet().next ?? { map: resolveMap(getNet().map), mode: getNet().mode }
  // The setup last sent before the start: the host's own until the room has
  // answered, or a START or another pick made meanwhile would go out with the old one.
  let sent = null
  const want = () => draft ?? (getNet().started ? null : sent) ?? getNet().pending ?? current()
  const same = (a, b) => !!a && !!b && resolveMap(a.map) === resolveMap(b.map) && a.mode === b.mode
  // Held back to the last of a burst: before the start every settings change
  // rebuilds everybody's arena, and the room takes at most one per 250 ms
  // (server/worker.js SETTINGS_GAP). 300 here, so the last click always lands.
  let held = {}, timer = null
  const send = change => {
    Object.assign(held, change)
    clearTimeout(timer)
    timer = setTimeout(() => {
      sent = { ...want(), ...held }
      held = {}
      getNet().send({ t: 'settings', ...sent })
    }, 300)
  }
  // A draft only in the in-game menu, which has the buttons to say when. On
  // the setup screen — before the start, or a host who has not been in yet
  // (an inherited host in a running room) — the pick goes straight out, and
  // the room applies it now or queues it for the next round.
  const pick = change => {
    if (!getNet().started || !document.body.classList.contains('started')) send(change)
    else { draft = { ...want(), ...change }; draw() }
  }
  const modes = picker($('roommodes'), MODES, want().mode, modePref.save, 'mode', mode => pick({ mode }))
  const maps = picker($('roommaps'), MAPS, resolveMap(want().map), saveMap, 'map', map => pick({ map }), (b, key, e) => {
    b.title = `${e.label} — ${MAP_HINTS[key] ?? ''}`
    b.setAttribute('aria-label', e.label)
    b.innerHTML = `<span class="mart">${mapSvg(key)}</span><b>${e.label}</b>`
  })
  const note = $('setupnote')
  const btn = $('enter')
  // Off in the page until the first draw() below: clicked before this, it did nothing.
  // START takes the setup with it: a pick made just before is still held back
  // above, and would land after the start, as the next round's.
  btn.addEventListener('click', () => {
    const net = getNet()
    if (!net.started && net.isHost) {
      net.send({ t: 'start', ...want(), ...held })
      clearTimeout(timer)
      held = {}
    }
    onEnter()
  })
  const label = x => `${MAPS[resolveMap(x.map)].label} · ${MODES[x.mode]?.label ?? ''}`
  $('switchnow').addEventListener('click', () => {
    const to = draft ?? getNet().pending
    if (to) getNet().send({ t: 'settings', ...to, now: true })
    draft = null
    draw()
  })
  $('nextround').addEventListener('click', () => {
    if (draft) getNet().send({ t: 'settings', ...draft })
    draft = null
    draw()
  })
  $('endround').addEventListener('click', () => getNet().send({ t: 'end' }))

  const draw = () => {
    const net = getNet()
    const host = net.isHost
    if (!host) draft = sent = null
    document.body.classList.toggle('host', host)
    const w = want()
    modes.light(w.mode)
    maps.light(resolveMap(w.map))
    for (const b of [...modes.buttons, ...maps.buttons]) b.disabled = !host
    const hostName = net.nameOf(net.host)
    const over = !!net.round?.over
    // SWITCH NOW takes the draft, or the pending change if there is no draft.
    const target = draft ?? net.pending
    $('switchnow').disabled = !target || same(target, current()) || over
    $('nextround').disabled = !draft || same(draft, net.pending ?? current())
    $('endround').disabled = !net.started || over
    const later = net.next && net.pending && !same(net.pending, net.next)
    const coming = net.next && !same(net.next, net) ? net.next : net.pending
    note.textContent = draft && !same(draft, current())
      ? `${label(draft)}: ${net.next ? 'the round after next' : 'switch now, or at the end of this round'}.`
      : later ? `${label(net.pending)} from the round after next.`
        : coming ? `${label(coming)} from the next round.`
          : host ? '' : `${hostName} is the host and sets the game and map.`
    // Once you have been in (body.started, main.js deploy) it is a way back.
    btn.textContent = document.body.classList.contains('started') ? 'BACK TO THE FIGHT'
      : net.started ? 'ENTER THE FIGHT' : host ? 'START' : 'WAITING FOR THE HOST'
    btn.disabled = !net.started && !host
  }
  const attach = net => {
    clearTimeout(timer)
    timer = null
    held = {}
    sent = null
    for (const t of ['roster', 'settings', 'round', 'next']) net.on(t, draw)
    draft = null
    draw()
  }
  attach(getNet())
  return { draw, attach }
}

/**
 * The in-game menu's own buttons. `onSwitch(code)` and `onCreate()` are
 * main.js's (a room switch in place); a failure comes back as a message for
 * under the buttons.
 */
export function wireInGame({ onResume, onSwitch, onCreate }) {
  const err = $('igerr')
  const code = $('igcode')
  const go = async fn => {
    err.textContent = ''
    try { await fn() } catch (why) { err.textContent = String(why) }
  }
  $('resume').addEventListener('click', onResume)
  const join = () => {
    const c = code.value.trim()
    if (!/^[A-Za-z0-9]{3,12}$/.test(c)) { err.textContent = 'a room code is 3–12 letters or digits'; return }
    go(() => onSwitch(c.toUpperCase()))
  }
  $('igjoin').addEventListener('click', join)
  code.addEventListener('keydown', e => { if (e.key === 'Enter') join() })
  $('ignew').addEventListener('click', () => go(onCreate))
  $('igleave').addEventListener('click', leaveRoom)
  return { clear: () => { err.textContent = ''; code.value = '' } }
}
