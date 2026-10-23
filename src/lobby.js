import { Net, newRoomCode, roomFromLocation, savedName, saveName, inviteLink } from './net.js'
import { MAPS, savedMap, saveMap, mapFromLocation, resolveMap } from './maps.js'
import { CLASSES } from './combat.js'
import { MODES } from './match.js'
import { choice } from './prefs.js'

/** Assault or Marksman: ?class=, else this browser's last pick, else Assault. */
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
//   LOADOUT  — Assault or Marksman, once, right before your first spawn.
//
// The old solo drone range is still here behind `?solo` (its game and map
// rows and PLAY SOLO), off the menu but not deleted.
//
// Everything in here is DOM. Nothing behind it runs against you until you
// have been through the loadout (main.js, the loop).

const $ = id => document.getElementById(id)
const soloRange = () => new URLSearchParams(location.search).has('solo')

function goRoom(code, map = null, mode = null) {
  const u = new URL(location.href)
  u.search = ''
  u.searchParams.set('room', code.toUpperCase())
  // Only a NEW room needs to be told; an existing one already has its own.
  if (map) u.searchParams.set('map', map)
  if (mode) u.searchParams.set('mode', mode)
  location.href = u
}

/**
 * A segmented picker: one button per entry, the current one lit. Only a click
 * saves — highlighting the current choice on load must not pin it, or a change
 * of default never reaches anyone who has opened the game once.
 *
 * By default a click reloads with the choice in the URL, because solo is
 * already built from the old one (the map). `reload: false` is for a choice
 * that is passed on instead (a room's settings): the URL is rewritten in place
 * so a reload keeps it, and `onPick` hands the key over. Returns `light(key)`
 * for whoever has the real answer (the room) to relight it.
 */
function picker(el, entries, current, save, param, { reload = true, onPick } = {}) {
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
    if (reload) { location.href = u; return }
    history.replaceState(history.state, '', u)
    onPick?.(key)
  }
  for (const [key, e] of Object.entries(entries)) {
    const b = document.createElement('button')
    b.dataset.k = key
    b.textContent = e.label
    b.addEventListener('click', () => pick(key))
    el.append(b)
    buttons.push(b)
  }
  light(current)
  return { light, buttons }
}

/**
 * The loadout: two cards, the last pick lit. A card, or 1 / 2, picks it and
 * goes in; that click is also the gesture the pointer lock needs. main.js
 * calls this once Combat exists, because a pick has to reach it.
 *
 * Returns `pick(key)` — the pick without going in, which is what C in the game
 * and the death screen use, so all three can never disagree — and `show()`.
 */
export function wireLoadout(current, onPick) {
  const box = $('loadout')
  const cards = [...box.querySelectorAll('.card')]
  const light = k => { for (const c of cards) c.classList.toggle('on', c.dataset.k === k) }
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
    if (e.key === '1' || e.key === '2') go(Object.keys(CLASSES)[+e.key - 1])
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

/**
 * Wire the landing. `onSolo` is PLAY SOLO's, which only `?solo` shows: main.js
 * decides whether that is the loadout (first time) or a resume.
 */
export function wireMenu(onSolo) {
  // The game's keys live on window: typing a name with an R in it must not
  // respawn anybody, a T must not open the tuner, and a C must not swap class.
  const gate = $('gate')
  gate.addEventListener('keydown', e => e.stopPropagation())
  gate.addEventListener('keyup', e => e.stopPropagation())
  const name = $('namein')
  name.value = savedName()
  name.placeholder = 'Pilot-000'
  const keep = () => { const n = name.value.trim(); if (n) saveName(n) }
  // On every keystroke, not only on change: a pick that reloads the page
  // would otherwise take a name typed but not yet blurred with it.
  name.addEventListener('input', keep)

  // ?solo: the drone range's own game and map, as they were. They reload,
  // because solo is built from them.
  if (soloRange()) {
    $('menu').hidden = false
    $('solorow').hidden = false
    picker($('maps'), MAPS, mapFromLocation() ?? savedMap(), saveMap, 'map')
    picker($('modes'), MODES, pickedMode(), modePref.save, 'mode')
    $('foothint').textContent = 'The solo drone range. ESC brings you back here.'
  }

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
  $('solo').addEventListener('click', () => { keep(); onSolo() })
}

/**
 * Into the game: take the pointer. The loop in main.js sees the lock and does
 * the rest — the first time, that is your spawn. Chrome rejects a re-lock made
 * too soon after Esc; swallow it, the button can just be pressed again.
 */
export function enter() {
  Promise.resolve(document.querySelector('canvas')?.requestPointerLock()).catch(() => {})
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
    const done = () => {
      const n = input.value.trim() || defaultName()
      saveName(n)
      box.hidden = true
      resolve(n)
    }
    $('namego').addEventListener('click', done, { once: true })
    input.addEventListener('keydown', e => { if (e.key === 'Enter') done() })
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
  $('menu').hidden = true
  $('soloacts').hidden = true
  const name = savedName() || await askName()
  const status = $('gatestatus')
  status.textContent = `joining room ${code}…`
  const net = new Net(code)
  try {
    await net.connect(name, mapFromLocation() ?? savedMap(), classPref.picked('class'), pickedMode())
  } catch (why) {
    status.textContent = ''
    $('landing').hidden = false
    $('soloacts').hidden = false
    $('menuerr').textContent = `could not join ${code}: ${why}`
    return null
  }
  status.textContent = ''
  const lobby = $('lobby')
  lobby.hidden = false
  const acts = $('roomacts')
  acts.hidden = false
  lobby.querySelector('.copy').addEventListener('click', async () => {
    const link = inviteLink(code)
    try { await navigator.clipboard.writeText(link) } catch {
      lobby.querySelector('.link').select()
      document.execCommand?.('copy')
    }
    lobby.querySelector('.copy').textContent = 'COPIED'
    setTimeout(() => { lobby.querySelector('.copy').textContent = 'COPY INVITE' }, 1500)
  })
  acts.querySelector('.leave').addEventListener('click', () => {
    const u = new URL(location.href)
    u.search = ''
    location.href = u
  })
  return net
}

/**
 * The room's setup rows: game and map, which only the host can change, and
 * the one button. A host's click is a `settings` message, not a change: the
 * room answers (before the start, a new arena for everybody at once; after
 * it, a change for the next round) and the rows are drawn from that answer.
 *
 *   before the start — host: START.  Guest: WAITING FOR THE HOST, disabled.
 *   after it         — ENTER THE FIGHT, then (body.started) BACK TO THE FIGHT.
 *
 * `onEnter` is main.js's: START and ENTER both lead to the loadout the first
 * time, and straight back in after that.
 */
export function wireRoom(net, onEnter) {
  const want = () => net.pending ?? { map: resolveMap(net.map), mode: net.mode }
  // Held back to the last of a burst: before the start every settings change
  // rebuilds everybody's arena, and the room takes at most one per 250 ms
  // (server/worker.js SETTINGS_GAP). 300 here, so the last click always lands.
  let held = {}, timer = null
  const send = change => {
    Object.assign(held, change)
    clearTimeout(timer)
    timer = setTimeout(() => { net.send({ t: 'settings', ...want(), ...held }); held = {} }, 300)
  }
  const modes = picker($('roommodes'), MODES, want().mode, modePref.save, 'mode', { reload: false, onPick: mode => send({ mode }) })
  const maps = picker($('roommaps'), MAPS, want().map, saveMap, 'map', { reload: false, onPick: map => send({ map }) })
  const note = $('setupnote')
  const btn = $('enter')
  btn.addEventListener('click', onEnter)

  const draw = () => {
    const host = net.isHost
    const w = want()
    modes.light(w.mode)
    maps.light(resolveMap(w.map))
    for (const b of [...modes.buttons, ...maps.buttons]) b.disabled = !host
    const hostName = net.nameOf(net.host)
    note.textContent = net.pending
      ? `${MAPS[resolveMap(net.pending.map)].label} · ${MODES[net.pending.mode]?.label ?? ''} from the next round.`
      : host ? '' : `${hostName} is the host and sets the game and map.`
    btn.querySelector('.pre').textContent = net.started ? 'ENTER THE FIGHT' : host ? 'START' : 'WAITING FOR THE HOST'
    btn.disabled = !net.started && !host
    $('foothint').textContent = net.started
      ? 'ESC brings you back here. C in the game swaps your class for your next life.'
      : host ? 'Set the game and map, add AI pilots if you want company, then START.'
        : `Waiting for ${hostName} to start. You pick your loadout when it does.`
  }
  for (const t of ['roster', 'settings', 'round']) net.on(t, draw)
  draw()
  return draw
}
