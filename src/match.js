import * as THREE from 'three'
import { CFG } from './config.js'
import { Avatar, pack } from './avatar.js'
import { Bot } from './bots.js'
import { weaponByName, WEAPON_NAMES } from './combat.js'
import { sfx } from './audio.js'
import { inviteLink } from './net.js'

// A deathmatch in a room: everybody for themselves, first to the kill limit.
//
// This file is the only place that knows the game is networked. It turns
// messages into bodies, shots and damage, and turns the local game's events
// into messages. The rules of who decides what are in server/worker.js; the
// short version is that every client owns its own body, a shooter owns its
// own hits, and the host owns the bots.

const SEND_HZ = 20
const STALE = 3000 // ms without a snapshot before a remote body stops being shootable

const v3 = a => new THREE.Vector3(a[0], a[1], a[2])
const arr = v => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100]

export class Match {
  constructor({ net, world, scene, combat, player, ui }) {
    Object.assign(this, { net, world, scene, combat, player, ui })
    this.avatars = new Map()  // id -> Avatar (bodies other clients own)
    this.bots = new Map()     // id -> Bot (bodies WE own, because we are host)
    this.feed = []
    this.corpsed = new Map()   // id -> when its corpse was thrown, so a death throws one
    this.confirmed = new Map() // id -> when WE predicted killing it (instant confirm)
    this.sendT = 0
    this.bannerT = 0

    combat.localId = net.you
    this.me = { id: net.you, player, alive: true, vel: new THREE.Vector3() }
    combat.bodies.push(this.me)

    combat.onFire = (w, o, d) => {
      this.me.lastShot = performance.now() // bots notice whoever just fired
      net.send({ t: 'fire', id: net.you, w: w.name, o: arr(o), d: arr(d) })
    }
    combat.onBodyHit = (owner, body, dmg, w, at, head) => this._bodyHit(owner, body, dmg, w, at, head)
    combat.onBodyImpact = (body, dir) => this._flinch(body, dir)
    combat.onDown = by => {
      sfx.playerDown?.()
      net.send({ t: 'died', id: net.you, by, hs: combat.lastHead ? 1 : 0 })
    }

    net.on('s', m => this._states(m))
    net.on('fire', m => this._remoteFire(m))
    net.on('hit', m => this._hit(m))
    net.on('died', m => this._died(m))
    net.on('roster', () => this._sync())
    net.on('left', m => this._drop(m.id))
    net.on('round', m => this._round(m))
    net.on('close', () => this._banner('DISCONNECTED — reload to rejoin', 1e9))

    addEventListener('keydown', e => {
      if (e.code === 'Tab') { e.preventDefault(); this.ui.board.classList.add('on') }
    })
    addEventListener('keyup', e => {
      if (e.code === 'Tab' && !net.round?.over) this.ui.board.classList.remove('on')
    })

    this._sync()
    if (net.round?.over) this._round({ round: net.round })
  }

  // --------------------------------------------------------------- per frame

  update(dt) {
    const now = performance.now()
    this.me.alive = !this.combat.down

    for (const a of this.avatars.values()) {
      a.update(dt, now)
      const body = a.body
      const old = body.last ?? a.player.pos.clone()
      body.vel.copy(a.player.pos).sub(old).divideScalar(Math.max(dt, 1e-3))
      body.last = (body.last ?? new THREE.Vector3()).copy(a.player.pos)
      body.alive = !a.down && !(a.hideUntil > now) && now - a.seen < STALE && a.buf.length > 0
    }

    const bodies = this.combat.bodies
    for (const b of this.bots.values()) {
      b.update(dt, bodies)
      b.body.alive = b.alive
      b.body.vel.copy(b.player.vel)
    }
    this.me.vel.copy(this.player.vel)

    // Every hit jolts the body it lands on, and it springs back. Visual only,
    // on top of wherever its owner says it is.
    for (const body of this.combat.bodies) {
      if (!body.flinch || body.id === this.net.you) continue
      body.player.mesh.position.add(body.flinch)
      body.flinch.multiplyScalar(Math.exp(-12 * dt))
    }

    if ((this.sendT -= dt) <= 0) {
      this.sendT = 1 / SEND_HZ
      // `w` names the GUN, not the slot: slot 0 is the AR for an Assault and
      // the sniper for a Marksman, so a slot index means a different gun on
      // every client that does not know your class.
      const list = [pack(this.net.you, this.player, {
        w: WEAPON_NAMES.indexOf(this.combat.weapon.name), f: this.player.aimHold > 0 ? 1 : 0, d: this.combat.down ? 1 : 0,
        h: Math.round(this.combat.hp), // so a shooter can tell its round is the lethal one
      })]
      for (const b of this.bots.values()) {
        list.push(pack(b.id, b.player, { w: WEAPON_NAMES.indexOf(b.weapon.name), f: b.input.firing ? 1 : 0, d: b.down ? 1 : 0, h: Math.round(b.hp) }))
      }
      this.net.send({ t: 's', b: list })
    }

    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.ui.banner.classList.remove('on')
    this._drawFeed(now)
  }

  // ------------------------------------------------------------ bodies

  _avatar(id) {
    let a = this.avatars.get(id)
    if (a) return a
    if (id === this.net.you || this.bots.has(id)) return null
    a = new Avatar(id, this.net.nameOf(id), this.world, this.scene)
    a.body = { id, player: a.player, alive: false, vel: new THREE.Vector3() }
    this.combat.bodies.push(a.body)
    this.avatars.set(id, a)
    return a
  }

  _drop(id) {
    const a = this.avatars.get(id)
    if (a) {
      a.dispose()
      this.avatars.delete(id)
      this._unbody(a.body)
    }
    const b = this.bots.get(id)
    if (b) {
      b.dispose()
      this.bots.delete(id)
      this._unbody(b.body)
    }
  }

  _unbody(body) {
    const i = this.combat.bodies.indexOf(body)
    if (i >= 0) this.combat.bodies.splice(i, 1)
  }

  /** Roster changed: bring avatars and — if we are host — bots into line. */
  _sync() {
    const net = this.net
    const ids = new Set(net.roster.map(r => r.id))
    for (const id of [...this.avatars.keys(), ...this.bots.keys()]) if (!ids.has(id)) this._drop(id)

    for (const r of net.roster) {
      if (r.id === net.you) continue
      if (r.bot && net.isHost) {
        if (this.bots.has(r.id)) continue
        // A bot we just inherited was an avatar a moment ago.
        if (this.avatars.has(r.id)) this._drop(r.id)
        const bot = new Bot(r.id, r.name, this.world, this.scene, this.combat, () => this.spawnStar(r.id), r.cls)
        bot.body = { id: r.id, player: bot.player, alive: true, vel: new THREE.Vector3() }
        bot.onFire = (w, o, d) => {
          bot.body.lastShot = performance.now()
          net.send({ t: 'fire', id: bot.id, w: w.name, o: arr(o), d: arr(d) })
        }
        bot.onDied = by => net.send({ t: 'died', id: bot.id, by, hs: bot.lastHead ? 1 : 0 })
        this.combat.bodies.push(bot.body)
        this.bots.set(r.id, bot)
      } else if (!r.bot || !net.isHost) {
        if (this.bots.has(r.id)) this._drop(r.id) // no longer host: someone else runs it
        this._avatar(r.id)?.rename(r.name)
      }
    }
    this._drawLobby()
    this._drawBoard()
  }

  _states(m) {
    const now = performance.now()
    for (const s of m.b ?? []) {
      if (!s || !s.id || s.id === this.net.you || this.bots.has(s.id)) continue
      const a = this._avatar(s.id)
      if (!a) continue
      a.observeHp(s.h, now)
      a.push(s, now)
    }
  }

  /** Where a body is, whoever owns it. */
  _posOf(id) {
    if (id === this.net.you) return this.player.pos
    return this.bots.get(id)?.player.pos ?? this.avatars.get(id)?.player.pos ?? null
  }

  // ------------------------------------------------------------ shooting

  /** Someone else's shot: draw it, and let it stop on what it meets. */
  _remoteFire(m) {
    if (!m.o || !m.d) return
    const a = this.avatars.get(m.id)
    if (a) a.lastShot = a.body.lastShot = performance.now() // firing gives you away
    const origin = v3(m.o), dir = v3(m.d).normalize()
    const muzzle = a ? a.player.muzzle() : origin
    this.combat.shoot(origin, dir, muzzle, weaponByName(m.w), m.id, true)
  }

  /**
   * One of OUR rounds (ours, or a bot's we run) hit a body. The body's owner
   * applies the damage — unless that is also us.
   */
  _bodyHit(owner, body, dmg, w, at, head = false) {
    const src = this._posOf(owner) ?? at
    const mine = owner === this.net.you
    const dir = this._dir(at, src)
    let killed = false
    if (body.id === this.net.you) {
      this.combat.hurt(dmg, src, owner, head)
    } else if (this.bots.has(body.id)) {
      const bot = this.bots.get(body.id)
      const was = bot.down
      bot.hurt(dmg, owner, src, head)
      killed = !was && bot.down
    } else {
      this.net.send({ t: 'hit', to: body.id, by: owner, dmg, w: w.name, src: arr(src), hs: head ? 1 : 0 })
      // INSTANT CONFIRM. The victim's client decides it is dead, and its word
      // takes a round trip to get back here — the reward used to land a beat
      // after the shot that earned it. Every body sends its health with its
      // position, so the shooter can tell when this round is the lethal one and
      // pay out on THIS frame. The victim still decides; see _died.
      const a = this.avatars.get(body.id)
      if (a && mine) killed = a.predictHit(dmg, performance.now())
    }
    if (killed) this._killed(body.id, dir, mine, head)
    else if (mine) this.ui.onHit?.(false)
  }

  _hit(m) {
    const src = m.src ? v3(m.src) : null
    if (m.to === this.net.you) { this.combat.hurt(m.dmg, src, m.by, !!m.hs); return }
    const bot = this.bots.get(m.to)
    if (!bot) return
    const was = bot.down
    bot.hurt(m.dmg, m.by, src, !!m.hs)
    if (!was && bot.down) this._corpse(m.to, this._dir(bot.player.pos, src), !!m.hs)
  }

  /** The way a shot from `src` was going when it reached `at`. */
  _dir(at, src) {
    const d = src ? at.clone().sub(src) : new THREE.Vector3()
    return d.lengthSq() > 1e-6 ? d.normalize() : d.randomDirection()
  }

  /** A body we know is dead before anyone has said so: ours, or a bot we run. */
  _killed(id, dir, mine, head = false) {
    const now = performance.now()
    this._corpse(id, dir, head)
    const a = this.avatars.get(id)
    // Hidden for long enough to cover the victim's own word arriving. If it
    // never does (two shooters, a bad guess), the body comes back.
    if (a) a.hideUntil = now + 1500
    if (mine) { this.confirmed.set(id, now); this.ui.onHit?.(true) }
  }

  /** Throw `id`'s corpse, once per death, whichever message got here first. */
  _corpse(id, dir, head = false) {
    if (id === this.net.you) return // main.js throws your own
    const now = performance.now()
    if ((this.corpsed.get(id) ?? -1e9) > now - 2500) return
    const p = this.bots.get(id)?.player ?? this.avatars.get(id)?.player
    if (!p) return
    this.corpsed.set(id, now)
    this.combat.fx?.corpse(p, dir, { headless: head })
  }

  _flinch(body, dir) {
    if (body.id === this.net.you) return
    body.flinch ??= new THREE.Vector3()
    body.flinch.addScaledVector(dir, 0.22).clampLength(0, 0.45)
  }

  _died(m) {
    const at = this._posOf(m.id)
    const by = m.by ? this._posOf(m.by) : null
    // A death we predicted (_bodyHit) has had its corpse and its payout
    // already; this is the victim's word catching up. Consumed here, and good
    // for 15 s: it was 3 s, and a slow host's word arrived after 4.9 s and paid
    // the kill out twice.
    const now = performance.now()
    const predicted = (this.confirmed.get(m.id) ?? -1e9) > now - 15000
    this.confirmed.delete(m.id)
    if (!predicted && at && m.id !== this.net.you) this._corpse(m.id, this._dir(at, by), !!m.hs)
    if (!predicted && m.by === this.net.you && m.id !== this.net.you) this.ui.onHit?.(true)
    const name = id => id ? this.net.nameOf(id) : null
    this.feed.push({
      t: performance.now(), killer: name(m.by), victim: name(m.id),
      mine: m.by === this.net.you || m.id === this.net.you,
    })
    if (this.feed.length > 5) this.feed.shift()
    this._drawBoard()
  }

  _round(m) {
    const r = m.round
    if (r.over) {
      const who = r.winner === this.net.you ? 'YOU WIN' : `${this.net.nameOf(r.winner)} WINS`
      this._banner(`${who} — next round in a moment`, 8)
      this.ui.board.classList.add('on')
    } else {
      this._banner(`ROUND ${r.n} — FIRST TO ${this.net.limit}`, 3)
      this.ui.board.classList.remove('on')
      this.ui.respawn()
      for (const b of this.bots.values()) b.spawn()
    }
    this._drawBoard()
  }

  /**
   * Where `id` comes back. Best of a handful of random rocks by distance to the
   * nearest living enemy: a deathmatch that respawns you beside the person who
   * just killed you is a loop, not a game. Random rather than simply the
   * farthest, or everybody queues up on the same two corner rocks.
   */
  spawnStar(id) {
    const stars = this.world.stars
    let best = null, bestD = -1
    for (let i = 0; i < 6; i++) {
      const s = stars[(this.world.play() * stars.length) | 0]
      let near = Infinity
      for (const b of this.combat.bodies) {
        if (!b.alive || b.id === id) continue
        near = Math.min(near, b.player.pos.distanceTo(s.position))
      }
      if (near > bestD) { bestD = near; best = s }
    }
    return best ?? this.world.randomStar()
  }

  // ------------------------------------------------------------------ host

  /** Host only. The server clamps it to the room's free slots. */
  setBots(n) {
    if (this.net.isHost) this.net.send({ t: 'bots', n })
  }

  get botCount() { return this.net.roster.filter(r => r.bot).length }

  // -------------------------------------------------------------------- UI

  _banner(text, secs) {
    this.ui.banner.textContent = text
    this.ui.banner.classList.add('on')
    this.bannerT = secs
  }

  /**
   * "X killed Y", top right: at most five lines, each held for five seconds and
   * faded out over the last one. The opacity is rounded so the DOM is rebuilt
   * a handful of times per fade, not every frame.
   */
  _drawFeed(now) {
    const live = this.feed.filter(f => now - f.t < 5000)
    const html = live.map(f => {
      const op = Math.min(1, (5000 - (now - f.t)) / 1000).toFixed(1)
      const line = f.killer && f.killer !== f.victim
        ? `<b>${esc(f.killer)}</b> killed <span>${esc(f.victim)}</span>`
        : `<span>${esc(f.victim)}</span> died`
      return `<div class="${f.mine ? 'mine' : ''}" style="opacity:${op}">${line}</div>`
    }).join('')
    if (html !== this._feedHtml) { this.ui.feed.innerHTML = html; this._feedHtml = html }
  }

  _drawBoard() {
    const net = this.net
    const rows = net.roster.map(r => ({ ...r, ...(net.scores[r.id] ?? { k: 0, d: 0 }) }))
      .sort((a, b) => b.k - a.k || a.d - b.d)
    this.ui.board.innerHTML =
      `<h3>ROOM ${net.code} <span>first to ${net.limit}</span></h3>` +
      '<table><tr><th></th><th>kills</th><th>deaths</th></tr>' +
      rows.map(r => `<tr class="${r.id === net.you ? 'me' : ''}"><td>${esc(r.name)}${r.cls ? ` <i class="cls">${r.cls}</i>` : ''}${r.bot ? ' <i>bot</i>' : ''}${r.id === net.host ? ' <i>host</i>' : ''}</td><td>${r.k}</td><td>${r.d}</td></tr>`).join('') +
      '</table><p>hold TAB for this</p>'
  }

  _drawLobby() {
    const net = this.net
    const l = this.ui.lobby
    const humans = net.roster.filter(r => !r.bot).length
    l.querySelector('.code').textContent = net.code
    l.querySelector('.link').value = inviteLink(net.code)
    l.querySelector('.who').innerHTML = net.roster.map(r =>
      `<span class="${r.bot ? 'bot' : ''}${r.id === net.you ? ' me' : ''}">${esc(r.name)}</span>`).join('')
    l.querySelector('.count').textContent = `${net.roster.length}/${net.cap} · ${humans} human${humans === 1 ? '' : 's'}`
    l.querySelector('.bots').hidden = !net.isHost
    l.querySelector('.botn').textContent = this.botCount
    this.ui.status.textContent = `ROOM ${net.code} · ${net.roster.length}/${net.cap}`
  }
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
