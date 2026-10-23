import { Net, newRoomCode, roomFromLocation, savedName, saveName, inviteLink } from './net.js'
import { MAPS, savedMap, saveMap, mapFromLocation } from './maps.js'
import { CLASSES } from './combat.js'
import { MODES } from './match.js'
import { choice } from './prefs.js'

/** Assault or Marksman: ?class=, else this browser's last pick, else Assault. */
export const classPref = choice('rattleboom.class', CLASSES, 'assault')
/** Deathmatch or Team, the same way. It decides solo and any room you create. */
export const modePref = choice('rattleboom.mode', MODES, 'dm')
const pickedMode = () => modePref.picked('mode')

// The front door. It reads top to bottom in the order you decide things
// (2026-10-23): callsign, game, map, class, then one of three ways in:
//
//   CREATE ROOM  — make up a code, put it in the URL, reload into it. There is
//                  nothing to "create" on the server: the first person through
//                  a code's door brings the room into existence.
//   PLAY SOLO    — the drone range, as it always was.
//   JOIN         — type a friend's code, or just open the link they sent.
//
// Everything in here is DOM. Nothing behind it runs against you until one of
// those buttons is pressed (main.js, the loop): a click on the backdrop no
// longer counts as "enter", because it used to start a game you were still
// choosing the class for.

const $ = id => document.getElementById(id)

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
 * A segmented picker: one button per entry, the current one lit. An entry's
 * `sub` is a quieter second word (the class's gun). Only a click
 * saves — highlighting the current choice on load must not pin it, or a change
 * of default never reaches anyone who has opened the game once.
 *
 * By default a click reloads with the choice in the URL, because solo is
 * already built from the old one (the map). `reload: false` is for a choice
 * the running game can take on the spot (the class): the URL is rewritten in
 * place so a reload keeps it, and `onPick` hands the key over.
 */
function picker(el, entries, current, save, param, { reload = true, onPick } = {}) {
  const light = k => {
    for (const b of el.querySelectorAll('button')) {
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
    if (e.sub) b.append(Object.assign(document.createElement('small'), { textContent: e.sub }))
    b.addEventListener('click', () => pick(key))
    el.append(b)
  }
  light(current)
  return pick
}

/** What each class is for, under the row. The README's Classes, in one line. */
const CLASS_NOTES = {
  assault: 'Rifle rounds take time to arrive: lead the target. Pistol on 2.',
  marksman: 'Sniper rounds land the instant you fire. Pistol on 2.',
}

/**
 * The class row. It sits between the choices above it and the buttons below,
 * the same in solo and in a room; main.js calls this once Combat exists,
 * because a pick has to reach it. Each button names the main gun as well as
 * the class, so nobody has to guess what MARKSMAN carries.
 *
 * Returns `pick(key)`, which is exactly a click on that button: C in the game
 * calls it, so the key and the row can never disagree about what you chose.
 * `note(text)` replaces the line under the row; main.js uses it for "from
 * your next life" once you have been in.
 */
export function wireClasses(current, onPick) {
  const row = $('classes')
  const entries = Object.fromEntries(Object.entries(CLASSES).map(([k, c]) => [k, { label: c.label, sub: c.main }]))
  const line = row.querySelector('.note')
  const pick = picker(row.querySelector('.seg'), entries, current, classPref.save, 'class', { reload: false, onPick })
  row.hidden = false
  return {
    pick,
    note: (key, pending) => {
      line.textContent = CLASS_NOTES[key] ?? ''
      if (pending) line.append(' ', Object.assign(document.createElement('b'), { textContent: 'From your next life.' }))
    },
  }
}

function defaultName() {
  return 'Pilot-' + String((Math.random() * 900 + 100) | 0)
}

/** Wire the solo menu. Returns nothing; its buttons navigate. */
export function wireMenu() {
  // The game's keys live on window: typing a name with an R in it must not
  // respawn anybody, a T must not open the tuner, and a C must not swap class.
  const gate = $('gate')
  gate.addEventListener('keydown', e => e.stopPropagation())
  gate.addEventListener('keyup', e => e.stopPropagation())
  const name = $('namein')
  name.value = savedName()
  name.placeholder = 'Pilot-000'
  const keep = () => { const n = name.value.trim(); if (n) saveName(n) }
  // On every keystroke, not only on change: a map or game pick reloads the
  // page, and a name typed but not yet blurred went with it.
  name.addEventListener('input', keep)

  // The arena: it decides solo play and any room you create; a room you join
  // keeps its own.
  picker($('maps'), MAPS, mapFromLocation() ?? savedMap(), saveMap, 'map')
  // The mode, the same way: solo Team is you at the cyan gate against the
  // drones, and a room created on TEAM is a team room for everyone in it.
  picker($('modes'), MODES, pickedMode(), modePref.save, 'mode')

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
  $('solo').addEventListener('click', () => { keep(); enter() })
}

/**
 * Into the game: take the pointer. The loop in main.js sees the lock and does
 * the rest — the first time, that is your spawn. Chrome rejects a re-lock made
 * too soon after Esc; swallow it, the button can just be pressed again.
 */
function enter() {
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
 * decides which arena that is. Resolves with a connected Net, or null for solo
 * (no room in the URL, or the room could not be reached: then the menu comes
 * back up with the reason and solo still works).
 */
export async function joinFromLocation() {
  const code = roomFromLocation()
  if (!code) return null
  // The room has its own game and map, so those rows and the solo buttons go.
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
    $('menu').hidden = false
    $('soloacts').hidden = false
    $('menuerr').textContent = `could not join ${code}: ${why}`
    return null
  }
  status.textContent = ''
  const lobby = $('lobby')
  lobby.hidden = false
  const acts = $('roomacts')
  acts.hidden = false
  $('enter').addEventListener('click', enter)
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
