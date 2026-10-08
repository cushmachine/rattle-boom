import { Net, newRoomCode, roomFromLocation, savedName, saveName, inviteLink } from './net.js'
import { MAPS, savedMap, saveMap, mapFromLocation } from './maps.js'
import { RULES, savedRules, saveRules, rulesFromLocation } from './rules.js'

// The front door. Three ways in, all from the start screen:
//
//   PLAY SOLO    — the drone range, as it always was.
//   CREATE ROOM  — make up a code, put it in the URL, reload into it. There is
//                  nothing to "create" on the server: the first person through
//                  a code's door brings the room into existence.
//   JOIN         — type a friend's code, or just open the link they sent.
//
// Everything in here is DOM. The panels swallow their own clicks, because a
// click anywhere else on the start screen is "enter the game" (input.js).

const $ = id => document.getElementById(id)

function goRoom(code, map = null, rules = null) {
  const u = new URL(location.href)
  u.search = ''
  u.searchParams.set('room', code.toUpperCase())
  // Only a NEW room needs to be told; an existing one already has its own.
  if (map) u.searchParams.set('map', map)
  if (rules) u.searchParams.set('rules', rules)
  location.href = u
}

/**
 * A segmented picker: one button per entry, the current one lit. Only a click
 * saves — highlighting the current choice on load must not pin it, or a change
 * of default never reaches anyone who has opened the game once. A click
 * reloads with the choice in the URL, because solo is already built from the
 * old one.
 */
function picker(el, entries, current, save, param) {
  const light = k => { for (const b of el.querySelectorAll('button')) b.classList.toggle('on', b.dataset.k === k) }
  for (const [key, e] of Object.entries(entries)) {
    const b = document.createElement('button')
    b.dataset.k = key
    b.textContent = e.label
    b.addEventListener('click', () => {
      save(key)
      light(key)
      const u = new URL(location.href)
      u.searchParams.set(param, key)
      location.href = u
    })
    el.append(b)
  }
  light(current)
}

function defaultName() {
  return 'Pilot-' + String((Math.random() * 900 + 100) | 0)
}

/** Wire the solo menu. Returns nothing; its buttons navigate. */
export function wireMenu() {
  const menu = $('menu')
  for (const el of [menu, $('lobby'), $('namebox')]) {
    el.addEventListener('click', e => e.stopPropagation())
    // The game's keys live on window: typing a name with an R in it must not
    // respawn anybody, and a T must not open the tuner.
    el.addEventListener('keydown', e => e.stopPropagation())
    el.addEventListener('keyup', e => e.stopPropagation())
  }
  const name = $('namein')
  name.value = savedName()
  name.placeholder = 'callsign'
  const keep = () => { const n = name.value.trim(); if (n) saveName(n) }
  name.addEventListener('change', keep)

  // The arena and the rules. Both decide solo play and any room you create;
  // a room you join keeps its own.
  picker($('maps'), MAPS, mapFromLocation() ?? savedMap(), saveMap, 'map')
  picker($('rules'), RULES, rulesFromLocation() ?? savedRules(), saveRules, 'rules')

  $('mkroom').addEventListener('click', () => { keep(); if (!savedName()) saveName(defaultName()); goRoom(newRoomCode(), mapFromLocation() ?? savedMap(), rulesFromLocation() ?? savedRules()) })
  const join = () => {
    const c = $('joinin').value.trim()
    if (!/^[A-Za-z0-9]{3,12}$/.test(c)) { $('menuerr').textContent = 'a room code is 3–12 letters or digits'; return }
    keep()
    if (!savedName()) saveName(defaultName())
    goRoom(c)
  }
  $('joingo').addEventListener('click', join)
  $('joinin').addEventListener('keydown', e => { if (e.key === 'Enter') join() })
  $('solo').addEventListener('click', () => {
    keep()
    Promise.resolve(document.querySelector('canvas')?.requestPointerLock()).catch(() => {})
  })
}

/** Ask for a callsign once, the first time someone arrives through a link. */
function askName() {
  const box = $('namebox')
  const input = $('namefirst')
  box.hidden = false
  $('menu').hidden = true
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
  $('menu').hidden = true
  const name = savedName() || await askName()
  const status = $('gatestatus')
  status.textContent = `joining room ${code}…`
  const net = new Net(code)
  try {
    await net.connect(name, mapFromLocation() ?? savedMap(), rulesFromLocation() ?? savedRules())
  } catch (why) {
    status.textContent = ''
    $('menu').hidden = false
    $('menuerr').textContent = `could not join ${code}: ${why}`
    return null
  }
  status.textContent = ''
  const lobby = $('lobby')
  lobby.hidden = false
  lobby.querySelector('.copy').addEventListener('click', async () => {
    const link = inviteLink(code)
    try { await navigator.clipboard.writeText(link) } catch {
      lobby.querySelector('.link').select()
      document.execCommand?.('copy')
    }
    lobby.querySelector('.copy').textContent = 'COPIED'
    setTimeout(() => { lobby.querySelector('.copy').textContent = 'COPY INVITE' }, 1500)
  })
  lobby.querySelector('.leave').addEventListener('click', () => {
    const u = new URL(location.href)
    u.search = ''
    location.href = u
  })
  return net
}
