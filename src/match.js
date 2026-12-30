import * as THREE from 'three'
import { CFG } from './config.js'
import { Avatar, pack, wear } from './avatar.js'
import { Bot } from './bots.js'
import { weaponByName, WEAPON_NAMES, passiveOf } from './combat.js'
import { sfx } from './audio.js'
import { inviteLink } from './net.js'
import { CYAN, AMBER } from './world.js'
import { MAPS, resolveMap } from './maps.js'
import { mapSvg, MAP_HINTS } from './map-art.js'

// A match in a room: a deathmatch, everybody for themselves, or a team game,
// two sides. Rounds are timed (server/worker.js ROUND_SECONDS): at the end the
// most kills win, and a level top is a draw.
//
// This file is the only place that knows the game is networked. It turns
// messages into bodies, shots and damage, and turns the local game's events
// into messages. The rules of who decides what are in server/worker.js; the
// short version is that every client owns its own body, a shooter owns its
// own hits, and the host owns the bots.

/** The modes a room can be opened in. The room keeps its first player's pick. */
export const MODES = {
  dm: { label: 'DEATHMATCH' },
  team: { label: 'TEAM' },
}

/**
 * The sides, named after the gates they spawn round (world.gates[i]). `color`
 * is the gate's own, `css` the same for tags, the board and the HUD.
 */
export const TEAMS = [
  { name: 'CYAN', color: CYAN, css: '#2fd8ff' },
  { name: 'AMBER', color: AMBER, css: '#ffa42e' },
]

/**
 * The stars a side spawns on: the k nearest its own gate, of the ones nearer
 * that gate than any other, so no star is home to both sides. k is a quarter
 * of the field, and never fewer than three, so a respawn still has a choice.
 *
 * A room of several cells (Corner: a junction and three arms) puts the stars
 * in the gate's own cell and no other first, which is down its own arm.
 * Measured 2026-10-23 over twelve Corner seeds: the plain rule's third-nearest
 * star was in the junction on eight of them, where both sides meet. But an
 * arm holds only two on most seeds, so the rest of the side's stars, nearest
 * the gate first, top it up to k.
 */
export function homeStars(world, team) {
  const gates = world.gates
  const home = gates[team].pos
  const k = Math.max(3, Math.ceil(world.stars.length / 4))
  const ours = world.starsNear(home, world.stars.length).filter(s => {
    const d = s.position.distanceToSquared(home)
    return gates.every((g, i) => i === team || s.position.distanceToSquared(g.pos) > d)
  })
  const cells = world.cells
  const cell = cells.length > 1 && cells.find(c => c.containsPoint(home))
  const arm = cell ? ours.filter(s => cell.containsPoint(s.position) &&
    !cells.some(c => c !== cell && c.containsPoint(s.position))) : []
  const pick = [...arm, ...ours.filter(s => !arm.includes(s))].slice(0, k)
  return pick.length ? pick : world.starsNear(home, 1)
}

const SEND_HZ = 20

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
    this.spotSent = new Map() // body id -> when we last sent a SPOTTER spot on it (forgotten at its death)
    this.sendT = 0
    this.bannerT = 0
    // False until you first go in from the lobby (main.js, deploy). Until then
    // your body is not sent and not a target, so sitting in the lobby choosing
    // a class cannot get you killed; nobody else's screen has you on it yet.
    // Once in, it stays true: ESC back to the lobby leaves the body out there,
    // because a menu you could hide in would be a free escape from any fight.
    this.deployed = false
    // main.js: a round started and you have not taken the pointer back yet, at
    // the drop-in prompt or in the menu. Your body cannot be hurt, and is sent
    // as down: hidden and no target on every screen, the host's bots included.
    // Once in, ESC is no such escape: see deployed.
    this.away = false
    this.wantSide = null // main.js: your side for your next life, if it waits

    combat.localId = net.you
    this.me = { id: net.you, player, alive: true, vel: new THREE.Vector3() }
    combat.bodies.push(this.me)

    combat.onFire = (w, o, d) => this._fire(this.me, combat.cls, w, o, d)
    combat.onBodyHit = (owner, body, dmg, w, at, head) => this._bodyHit(owner, body, dmg, w, at, head)
    combat.onBodyImpact = (body, dir) => this._flinch(body, dir)
    combat.onDown = by => {
      sfx.playerDown?.()
      net.send({ t: 'died', id: net.you, by, hs: combat.lastHead ? 1 : 0 })
    }

    net.on('s', m => this._states(m))
    net.on('fire', m => this._remoteFire(m))
    net.on('hit', m => this._hit(m))
    net.on('spot', m => this._spot(m.id, m.by))
    net.on('died', m => this._died(m))
    net.on('roster', () => this._sync())
    net.on('left', m => this._drop(m.id))
    net.on('round', m => this._round(m))
    net.on('votes', () => this._drawIntermission())
    net.on('next', () => { this.ui.prepare(net.next); this._drawIntermission(); this._drawIntermissionTimer() })
    // The host changed the game or the map before the start: a new arena now.
    net.on('settings', () => { this._arenaCheck(); this._sync(); this._drawIntermission() })
    // The seed the arena on screen was built from: the WORLD's, not the room's.
    // A settings change can land while main.js is still awaiting the bloom
    // import, before this exists; net.seed has moved on by then, and taking it
    // here would have hidden the change from _arenaCheck for good. main.js
    // runs one check once it can rebuild.
    this.built = world.seed >>> 0
    const onClosed = () => {
      this.ui.onDisconnect?.()
      this._banner('DISCONNECTED — reload to rejoin', 1e9)
    }
    net.on('close', onClosed)
    if (!net.open) onClosed()

    // Named, so dispose() can take them off again when you switch rooms.
    this._tabDown = e => { if (e.code === 'Tab' && !this.net.round?.over) { e.preventDefault(); this.ui.board.classList.add('on') } }
    this._tabUp = e => { if (e.code === 'Tab') this.ui.board.classList.remove('on') }
    addEventListener('keydown', this._tabDown)
    addEventListener('keyup', this._tabUp)

    this._imResult = null
    this._imTimerText = null
    const mapKeys = Object.keys(MAPS)
    this._voteClick = e => {
      const btn = e.target.closest('button[data-map]')
      if (btn) this.vote(btn.dataset.map)
    }
    this._skipClick = () => { if (this.net.isHost && this.net.round?.over) this.net.send({ t: 'skip' }) }
    this._voteKey = e => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (!document.body.classList.contains('intermission')) return
      if (document.querySelector('dialog[open]')) return
      // With the cursor free the keys may be somebody else's: a note being
      // typed into the feedback panel votes for nothing and starts no round.
      if (!document.pointerLockElement && e.target !== document.body && !e.target.closest?.('#intermission')) return
      // The lock is held through the break, so there is no cursor for START
      // NOW: ENTER is it. A focused button on the sheet takes its own ENTER.
      if (e.key === 'Enter') { if (!e.target.closest?.('#intermission button')) this._skipClick(); return }
      const i = +e.key - 1
      if (Number.isInteger(i) && i >= 0 && i < mapKeys.length) this.vote(mapKeys[i])
    }
    this.ui.intermission?.maps.addEventListener('click', this._voteClick)
    this.ui.intermission?.skip.addEventListener('click', this._skipClick)
    addEventListener('keydown', this._voteKey)

    this._sync()
    // Joined during an intermission: the round that just ended was not yours,
    // so no VICTORY or DEFEAT, just where things are and the next-map vote.
    if (net.round?.over) {
      if (net.next && net.open) this.ui.prepare(net.next)
      this._imResult = { head: 'ROUND OVER', sub: 'next round in a moment', team: null, kind: '' }
      this._drawIntermission()
      this._drawIntermissionTimer(true)
    }
  }

  // --------------------------------------------------------------- per frame

  update(dt) {
    const now = performance.now()
    if (this.net.round?.over) {
      // End-of-round pause: bodies freeze, bots stop fighting, no snapshots sent.
      this.me.alive = false
      for (const a of this.avatars.values()) a.body.alive = false
      for (const b of this.bots.values()) b.body.alive = false
      this._drawIntermissionTimer()
      if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.ui.banner.classList.remove('on')
      this._drawFeed(now)
      return
    }
    this.me.alive = this.deployed && !this.away && !this.combat.down

    for (const a of this.avatars.values()) {
      a.update(dt, now)
      const body = a.body
      const old = body.last ?? a.player.pos.clone()
      body.vel.copy(a.player.pos).sub(old).divideScalar(Math.max(dt, 1e-3))
      body.last = (body.last ?? new THREE.Vector3()).copy(a.player.pos)
      body.alive = a.present(now)
    }

    const bodies = this.combat.bodies
    for (const b of this.bots.values()) {
      b.update(dt, bodies)
      // DEEP: a bot that drifts out is lost like anyone (main.js checkLost).
      // Bots only jump at rocks they can see, so this should not happen.
      if (this.world.open && b.alive && !this.world.inside(b.player.pos)) {
        b.hurt(CFG.hpMax * 10, b.sinceHit < CFG.lostCredit ? b.lastBy : null, null)
      }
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
      // Accumulate remainder instead of resetting so 20 Hz doesn't drift by refresh rate.
      this.sendT = Math.max(-1 / SEND_HZ, this.sendT) + 1 / SEND_HZ
      // `w` names the GUN, not the slot: slot 0 is the AR for an Assault and
      // the sniper for a Marksman, so a slot index means a different gun on
      // every client that does not know your class.
      const list = this.deployed ? [pack(this.net.you, this.player, {
        w: WEAPON_NAMES.indexOf(this.combat.weapon.name), f: this.player.aimHold > 0 ? 1 : 0, d: this.combat.down || this.away ? 1 : 0,
        h: Math.round(this.combat.hp), // so a shooter can tell its round is the lethal one
      })] : []
      for (const b of this.bots.values()) {
        list.push(pack(b.id, b.player, { w: WEAPON_NAMES.indexOf(b.weapon.name), f: b.input.firing ? 1 : 0, d: b.down ? 1 : 0, h: Math.round(b.hp) }))
      }
      if (list.length) this.net.send({ t: 's', ts: Math.round(now), b: list })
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
    this._side(id, a)
    return a
  }

  get teamMode() { return this.net.mode === 'team' }

  /** Are `a` and `b` on the same side? Never, in a deathmatch. */
  _mates(a, b) {
    const t = this.net.teamOf(a)
    return t != null && t === this.net.teamOf(b)
  }

  /**
   * Give a body its side from the roster: `body.team` for Combat's friendly
   * fire skip and the bots' targeting, the colours for its tag and glow.
   * `who` is its Avatar or Bot; omitted for our own body.
   */
  _side(id, who) {
    const t = this.net.teamOf(id)
    const body = who ? who.body : this.me
    if (body) body.team = t
    if (!who) { wear(this.player, TEAMS[t] ?? null); return } // your own armour, too
    const team = TEAMS[t] ?? null
    const friendly = t != null && t === this.net.teamOf(this.net.you)
    who.setTeam(team, friendly, t)
  }

  _drop(id) {
    this.spotSent.delete(id)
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
        // A bot we just inherited was an avatar a moment ago: carry its pose,
        // HP and weapon over so host migration doesn't teleport or heal it.
        const prevAvatar = this.avatars.get(r.id) ?? null
        const bot = new Bot(r.id, r.name, this.world, this.scene, this.combat, () => this.spawnStar(r.id), r.cls)
        if (prevAvatar) {
          bot.inheritFrom(prevAvatar)
          this._drop(r.id)
        }
        bot.body = { id: r.id, player: bot.player, alive: !bot.down, vel: new THREE.Vector3() }
        bot.onFire = (w, o, d) => this._fire(bot.body, bot.cls, w, o, d)
        bot.onDied = by => net.send({ t: 'died', id: bot.id, by, hs: bot.lastHead ? 1 : 0 })
        this.combat.bodies.push(bot.body)
        this.bots.set(r.id, bot)
      } else if (!r.bot || !net.isHost) {
        if (this.bots.has(r.id)) this._drop(r.id) // no longer host: someone else runs it
        this._avatar(r.id)?.rename(r.name)
      }
    }
    // Sides last, ours first: whether a body is friendly depends on ours, and
    // a bot moved over to even the sides up (server _balance) changes colour.
    this._side(net.you)
    for (const [id, a] of this.avatars) this._side(id, a)
    for (const [id, b] of this.bots) this._side(id, b)
    this._drawLobby()
    this._drawBoard()
  }

  _states(m) {
    const now = performance.now()
    const roster = new Set(this.net.roster.map(r => r.id))
    for (const s of m.b ?? []) {
      if (!s || !s.id || s.id === this.net.you || this.bots.has(s.id) || !roster.has(s.id)) continue
      const a = this._avatar(s.id)
      if (!a) continue
      a.observeHp(s.h, now)
      a.push(s, now, m.ts)
    }
  }

  /** Where a body is, whoever owns it. */
  _posOf(id) {
    if (id === this.net.you) return this.player.pos
    return this.bots.get(id)?.player.pos ?? this.avatars.get(id)?.player.pos ?? null
  }

  // ------------------------------------------------------------ shooting

  /**
   * A shot from a body this client runs (you, or a bot), to everyone. The class
   * is read now, not cached: it can change between lives. Firing gives you
   * away (bots notice whoever just fired) unless you are QUIET, which every
   * other client learns from `q`.
   */
  _fire(body, cls, w, o, d) {
    const q = passiveOf(cls) === 'QUIET'
    if (!q) body.lastShot = performance.now()
    this.net.send({ t: 'fire', id: body.id, w: w.name, o: arr(o), d: arr(d), ...(q && { q: 1 }) })
  }

  /** Someone else's shot: draw it, and let it stop on what it meets. */
  _remoteFire(m) {
    if (this.net.round?.over || !Array.isArray(m.o) || !Array.isArray(m.d)) return
    const origin = v3(m.o), dir = v3(m.d)
    if (!Number.isFinite(origin.x + origin.y + origin.z + dir.x + dir.y + dir.z) || dir.lengthSq() < 1e-8) return
    dir.normalize()
    const a = this.avatars.get(m.id)
    if (a && !m.q) a.lastShot = a.body.lastShot = performance.now() // firing gives you away (not a QUIET shot)
    const muzzle = a ? a.player.muzzle() : origin
    this.combat.shoot(origin, dir, muzzle, weaponByName(m.w), m.id, true)
  }

  /**
   * One of OUR rounds (ours, or a bot's we run) hit a body. The body's owner
   * applies the damage — unless that is also us.
   */
  _bodyHit(owner, body, dmg, w, at, head = false) {
    if (this.net.round?.over) return
    const src = this._posOf(owner) ?? at
    const mine = owner === this.net.you
    const dir = this._dir(at, src)
    let killed = false
    // SPOTTER: an Assault hit lights the body for the shooter's side.
    const shooter = mine ? this.combat.cls : this.bots.get(owner)?.cls
    if (CFG.spotReveal > 0 && passiveOf(shooter) === 'SPOTTER' && body.id !== owner && !this._mates(owner, body.id)) {
      // Only a teammate can use it, so a deathmatch keeps it on this screen;
      // and once per half spotReveal is enough, not once per AR round. Keyed
      // by the body alone: only one side can be hitting it.
      const now = performance.now()
      if (this.net.teamOf(owner) != null && now - (this.spotSent.get(body.id) ?? -1e9) > CFG.spotReveal * 500) {
        this.spotSent.set(body.id, now)
        this.net.send({ t: 'spot', id: body.id, by: owner })
      }
      this._spot(body.id, owner)
    }
    if (body.id === this.net.you) {
      if (this.deployed && !this.away) this.combat.hurt(dmg, src, owner, head)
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

  /** SPOTTER: `id` shows its tag and glow for spotReveal s, if `by` is you or on your side. */
  _spot(id, by) {
    if (by !== this.net.you && !this._mates(by, this.net.you)) return
    const t = this.avatars.get(id) ?? this.bots.get(id) // never you: neither map holds you
    // Not on a body that is down: a spot that lands after the death would light it at respawn.
    if (t && !t.down) t.spotUntil = performance.now() + CFG.spotReveal * 1000
  }

  _hit(m) {
    if (this.net.round?.over) return
    if (typeof m.dmg !== 'number' || !Number.isFinite(m.dmg) || m.dmg <= 0) return
    // Friendly fire is off. Every client already lets its rounds pass through
    // its own side (combat.js), so this is a stale or lying client's word.
    if (this._mates(m.by, m.to)) return
    let src = null
    if (Array.isArray(m.src) && m.src.length >= 3) {
      const s = v3(m.src)
      if (Number.isFinite(s.x + s.y + s.z)) src = s
    }
    if (m.to === this.net.you) { if (this.deployed && !this.away) this.combat.hurt(m.dmg, src, m.by, !!m.hs); return }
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
    this.spotSent.delete(m.id) // its next life gets a fresh spot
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
      kt: this.net.teamOf(m.by), vt: this.net.teamOf(m.id),
    })
    if (this.feed.length > 5) this.feed.shift()
    this._drawBoard()
  }

  /** The room's seed moved on (settings, or a round that brings them): rebuild. */
  _arenaCheck(respawn = true) {
    if (this.net.seed === this.built) return
    this.built = this.net.seed
    this.ui.arena(respawn)
  }

  /**
   * A new arena, in place (main.js setArena): every body we draw or run moves
   * into it. Bots respawn on its rocks; an avatar is hidden until its owner's
   * next snapshot says where it is now.
   */
  setWorld(world, respawn = true) {
    this.world = world
    for (const a of this.avatars.values()) {
      a.player.world = world
      a.reset()
    }
    for (const b of this.bots.values()) {
      b.world = b.player.world = world
      if (respawn) b.spawn()
    }
  }

  /**
   * Leave the room (main.js switchRoom): every body we drew or ran goes, our
   * hooks come off Combat and the window, and the room's DOM is cleared. The
   * Net is closed by the caller, which also drops every handler on it.
   */
  dispose() {
    for (const id of [...this.avatars.keys(), ...this.bots.keys()]) this._drop(id)
    this.combat.bodies.length = 0
    for (const k of ['onFire', 'onBodyHit', 'onBodyImpact', 'onDown']) this.combat[k] = null
    removeEventListener('keydown', this._tabDown)
    removeEventListener('keyup', this._tabUp)
    removeEventListener('keydown', this._voteKey)
    this.ui.intermission?.maps.removeEventListener('click', this._voteClick)
    this.ui.intermission?.skip.removeEventListener('click', this._skipClick)
    this.ui.board.classList.remove('on')
    this.ui.board.innerHTML = ''
    if (this.ui.intermission) {
      this.ui.intermission.board.innerHTML = ''
      this.ui.intermission.maps.innerHTML = ''
      this.ui.intermission.status.textContent = ''
      this.ui.intermission.timer.textContent = ''
    }
    this.ui.banner.classList.remove('on')
    this.ui.feed.innerHTML = ''
    this.ui.status.textContent = ''
  }

  /**
   * The end of a round, as YOUR result: VICTORY, DEFEAT or DRAW, with who won
   * and the score under it, and why it ended if the host ended it. Everybody
   * in the room gets their own, lobby or not.
   */
  _result(r) {
    const net = this.net
    let head, sub, team = null
    if (r.team != null || (r.draw && this.teamMode)) {
      const [c, a] = net.teams ?? [0, 0]
      const score = `${TEAMS[0].name} ${c} – ${a} ${TEAMS[1].name}`
      const mine = net.teamOf(net.you)
      head = r.draw ? 'DRAW' : r.team === mine ? 'VICTORY' : 'DEFEAT'
      sub = r.draw ? score : `${TEAMS[r.team].name} WINS ${Math.max(c, a)} – ${Math.min(c, a)}`
      team = r.draw ? null : r.team
    } else {
      const k = id => net.scores[id]?.k ?? 0
      const top = Math.max(0, ...net.roster.map(x => k(x.id)))
      head = r.draw ? 'DRAW' : r.winner === net.you ? 'VICTORY' : 'DEFEAT'
      sub = r.draw ? (top ? `level at ${top} kills` : 'nobody scored')
        : r.winner === net.you ? `${k(net.you)} kills, the most in the room`
          : `${net.nameOf(r.winner)} wins with ${k(r.winner)} · you ${k(net.you)}`
    }
    const why = r.reason === 'host' ? ' · the host ended the round'
      : r.reason === 'switch' && r.next ? ` · next: ${MAPS[resolveMap(r.next.map)].label} ${MODES[r.next.mode]?.label ?? ''}` : ''
    return { head, sub: sub + why, team }
  }

  _round(m) {
    // A round that brings the host's pending change (or voted/random next map)
    // brings the arena with it, and its roster: rebuilt and re-sided before
    // anybody respawns into it. Skip spawning inside setArena when a live round
    // is about to spawn everyone right below.
    const r = m.round
    if (m.seed != null) { this._arenaCheck(!!r.over); this._sync() }
    if (r.over) {
      const { head, sub, team } = this._result(r)
      this._imResult = { head, sub, team: head === 'VICTORY' ? team : null, kind: head.toLowerCase() }
      this.ui.board.classList.remove('on')
      this.ui.banner.classList.remove('on')
      this.bannerT = 0
      this._drawIntermission()
      this._drawIntermissionTimer(true)
      this.ui.onRoundOver?.(r)
    } else {
      this._imResult = null
      this._imTimerText = null
      this.ui.board.classList.remove('on')
      this.ui.respawn()
      // Everybody is somewhere else now, on the same map too: nothing is drawn
      // from last round's snapshots.
      for (const a of this.avatars.values()) a.reset()
      for (const b of this.bots.values()) b.spawn()
      this.ui.onRoundStart?.(r)
      const left = this.net.timeLeft
      const mapLabel = MAPS[resolveMap(this.net.map)].label
      this._banner(mapLabel, 3, null, left != null ? `${clock(left)} on the clock · most kills wins` : '')
    }
    this._drawBoard()
  }

  /** Cast or clear your next-map vote during intermission. */
  vote(map) {
    if (!this.net.round?.over || !this.net.round.vote || this.net.pending || this.net.next) return
    const mine = this.net.votes?.[this.net.you] ?? null
    this.net.send({ t: 'vote', map: mine === map ? null : map })
  }

  /**
   * Where `id` comes back. Best of a handful of random rocks by distance to the
   * nearest living enemy: a deathmatch that respawns you beside the person who
   * just killed you is a loop, not a game. Random rather than simply the
   * farthest, or everybody queues up on the same two corner rocks.
   */
  spawnStar(id) {
    if (this.world.devStone && id === this.net.you) return this.world.devStone // ?stone
    // Team mode: only the stars round your own gate, and only the other side
    // repels. The roster rather than the body, because a bot spawns once in
    // its constructor, before it has a body to carry a team.
    const team = this.net.teamOf(id)
    const stars = team != null ? homeStars(this.world, team) : this.world.stars
    let best = null, bestD = -1
    for (let i = 0; i < 6; i++) {
      const s = stars[(this.world.play() * stars.length) | 0]
      let near = Infinity
      for (const b of this.combat.bodies) {
        if (!b.alive || b.id === id || (team != null && b.team === team)) continue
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

  /** `team` colours it: the winning side's, on a team round's end. */
  _banner(text, secs, team = null, sub = '', kind = '') {
    this.ui.banner.textContent = text
    for (const k of ['victory', 'defeat', 'draw']) this.ui.banner.classList.toggle(k, k === kind)
    if (sub) this.ui.banner.append(Object.assign(document.createElement('small'), { textContent: sub }))
    this.ui.banner.classList.toggle('t0', team === 0)
    this.ui.banner.classList.toggle('t1', team === 1)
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
    // In team mode each name wears its side's colour (t0/t1 in index.html).
    const tc = t => t != null ? ` class="t${t}"` : ''
    const html = live.map(f => {
      const op = Math.min(1, (5000 - (now - f.t)) / 1000).toFixed(1)
      const line = f.killer && f.killer !== f.victim
        ? `<b${tc(f.kt)}>${esc(f.killer)}</b> killed <span${tc(f.vt)}>${esc(f.victim)}</span>`
        : `<span${tc(f.vt)}>${esc(f.victim)}</span> died`
      return `<div class="${f.mine ? 'mine' : ''}" style="opacity:${op}">${line}</div>`
    }).join('')
    if (html !== this._feedHtml) { this.ui.feed.innerHTML = html; this._feedHtml = html }
  }

  _boardHtml(hint = true) {
    const net = this.net
    const rows = net.roster.map(r => ({ ...r, ...(net.scores[r.id] ?? { k: 0, d: 0 }) }))
      .sort((a, b) => b.k - a.k || a.d - b.d)
    const row = r => `<tr class="${r.id === net.you ? 'me' : ''}"><td>${esc(r.name)}${r.cls ? ` <i class="cls">${esc(r.cls)}</i>` : ''}${r.bot ? ' <i>bot</i>' : ''}${r.id === net.host ? ' <i>host</i>' : ''}</td><td>${r.k}</td><td>${r.d}</td></tr>`
    const head = '<tr><th></th><th>kills</th><th>deaths</th></tr>'
    let body
    if (this.teamMode) {
      // Two blocks, a side each, headed by its name and its total: the total
      // is the score, so it is the biggest thing on the board. Your side's
      // block is marked, because the colours alone do not say which you are.
      const mine = net.teamOf(net.you)
      const lead = net.teams && net.teams[0] !== net.teams[1] ? (net.teams[0] > net.teams[1] ? 0 : 1) : null
      body = TEAMS.map((t, i) =>
        `<section class="side t${i}${i === mine ? ' mine' : ''}${i === lead ? ' lead' : ''}">` +
        `<header><b>${t.name}</b>${i === mine ? '<i>your side</i>' : ''}<em>${net.teams?.[i] ?? 0}</em></header>` +
        `<table>${head}${rows.filter(r => r.team === i).map(row).join('')}</table></section>`).join('')
    } else {
      body = `<table>${head}${rows.map(row).join('')}</table>`
    }
    const meta = [MAPS[resolveMap(net.map)].label.toLowerCase(), this.teamMode ? 'team' : null, net.round?.over ? 'final' : null].filter(Boolean).join(' · ')
    return `<h3>ROOM ${esc(net.code)} <span>${meta}</span></h3>` +
      body + (hint ? '<p>hold TAB for this</p>' : '')
  }

  _drawBoard() {
    this.ui.board.innerHTML = this._boardHtml(true)
    if (this.net.round?.over) this._drawIntermission()
  }

  _drawIntermission() {
    const im = this.ui.intermission
    const net = this.net
    if (!im || !net.round?.over) return
    const res = this._imResult ?? { head: 'ROUND OVER', sub: 'next round in a moment', team: null, kind: '' }
    im.head.textContent = res.head
    for (const k of ['victory', 'defeat', 'draw']) im.head.classList.toggle(k, k === res.kind)
    im.head.classList.toggle('t0', res.team === 0)
    im.head.classList.toggle('t1', res.team === 1)
    im.sub.textContent = res.sub
    im.board.innerHTML = this._boardHtml(false)

    const voting = !!net.round.vote && !net.pending
    if (!voting) {
      im.vlab.textContent = 'NEXT ROUND'
      im.maps.hidden = true
      const next = net.next ?? net.pending ?? net.round.next
      if (next) sayNext(im.status, next)
      else im.status.textContent = 'Starting next round…'
      return
    }

    // Settled: the vote is over, and the cards stay where they are with it lit.
    const settled = net.next && resolveMap(net.next.map)
    im.vlab.textContent = settled ? 'NEXT ROUND' : 'VOTE NEXT MAP'
    im.maps.hidden = false
    const here = new Set(net.roster.filter(r => !r.bot).map(r => r.id))
    const counts = {}
    for (const [id, map] of Object.entries(net.votes ?? {})) {
      if (here.has(id) && MAPS[map]) counts[map] = (counts[map] ?? 0) + 1
    }
    const top = Math.max(0, ...Object.values(counts))
    const leaders = top > 0 ? Object.keys(counts).filter(k => counts[k] === top) : []
    const mine = net.votes?.[net.you] ?? null
    const curMap = resolveMap(net.map)
    im.maps.innerHTML = Object.entries(MAPS).map(([key, m], i) => {
      const n = counts[key] ?? 0
      const on = mine === key
      const lead = settled ? key === settled : top > 0 && n === top
      return `<button type="button"${settled ? ' disabled' : ''} data-map="${key}" data-testid="vote-map-${key}" data-votes="${n}" class="${on ? 'on' : ''}${lead ? ' lead' : ''}" aria-pressed="${on}" aria-label="${esc(m.label)}" aria-keyshortcuts="${i + 1}">` +
        `<span class="mtop"><kbd>${i + 1}</kbd>${key === curMap ? '<i class="cur">current</i>' : ''}<em class="vc">${n || ''}</em></span>` +
        `<span class="mart">${mapSvg(key)}</span>` +
        `<span class="mlbl"><b>${esc(m.label)}</b><small>${esc(MAP_HINTS[key] ?? '')}</small></span>` +
        `</button>`
    }).join('')

    if (settled) sayNext(im.status, net.next)
    else if (top === 0) {
      im.status.textContent = 'No votes yet — a random next map will be chosen.'
    } else if (leaders.length === 1) {
      im.status.innerHTML = `Leading: <b>${esc(MAPS[leaders[0]].label)}</b> (${top} vote${top === 1 ? '' : 's'})`
    } else {
      im.status.innerHTML = `Tied: <b>${leaders.map(k => esc(MAPS[k].label)).join(' · ')}</b> (${top} each — random tiebreak)`
    }
  }

  _drawIntermissionTimer(force = false) {
    const im = this.ui.intermission
    if (!im) return
    const left = this.net.intermissionLeft
    const secs = left == null ? null : Math.ceil(left)
    const text = secs == null ? '' : `${secs}s`
    if (!force && text === this._imTimerText) return
    this._imTimerText = text
    im.timer.innerHTML = text ? `<span>NEXT ROUND IN</span> ${text}` : ''
    im.timer.classList.toggle('low', secs != null && secs <= 5)
  }

  _drawLobby() {
    const net = this.net
    const l = this.ui.lobby
    const humans = net.roster.filter(r => !r.bot).length
    l.querySelector('.code').textContent = net.code
    l.querySelector('.link').value = inviteLink(net.code)
    // Team mode: a chip you may move is a button (main.js takes the click).
    // The host may move any bot; anybody may move themselves; nobody moves
    // another human. Your own chip carries your next-life side if one waits.
    const team = this.teamMode
    const mine = r => r.id === net.you
    const can = r => team && (mine(r) || (r.bot && net.isHost))
    const other = r => TEAMS[1 - (r.team ?? 0)].name
    const who = net.roster.map(r => {
      const pend = mine(r) && team && this.wantSide != null && this.wantSide !== r.team
      const tag = can(r) ? 'button' : 'span'
      return `<${tag} data-id="${esc(r.id)}" data-testid="pilot-${esc(r.id)}" class="${r.bot ? 'bot' : ''}${mine(r) ? ' me' : ''}${r.team != null ? ' t' + r.team : ''}` +
        `${can(r) ? ' can' : ''}${pend ? ' pend' : ''}"` +
        (team && r.team != null ? ` data-team="${TEAMS[r.team].name}"` : '') +
        (can(r) ? ` type="button" aria-label="${esc(r.name)}, ${TEAMS[r.team ?? 0].name}, move to ${other(r)}" title="move to ${other(r)}"` : '') +
        (pend ? ` data-to="${TEAMS[this.wantSide].name}"` : '') + `>${esc(r.name)}</${tag}>`
    }).join('')
    // Not rewritten when it says the same: a chip being focused or clicked stays put.
    if (who !== this._whoHtml) l.querySelector('.who').innerHTML = this._whoHtml = who // sec-guard-ok: SEC-XSS-001 every name and id in it went through esc() above
    const mode = MODES[net.mode]?.label ?? MODES.dm.label
    // Bodies: bots, and the humans who are in. Somebody still in the lobby is
    // on the roster but takes no slot (server, `in`).
    const bodies = net.roster.filter(r => r.bot || r.in).length
    l.querySelector('.count').textContent = `${mode} · ${bodies}/${net.cap} · ${humans} human${humans === 1 ? '' : 's'}`
    l.querySelector('.bots').hidden = !net.isHost
    l.querySelector('.botn').textContent = this.botCount
    this.ui.status.textContent = `ROOM ${net.code} · ${mode} · ${bodies}/${net.cap}`
  }
}

const sayNext = (el, next) => { el.innerHTML = `Next: <b>${esc(MAPS[resolveMap(next.map)].label)}</b> · ${esc(MODES[next.mode]?.label ?? '')}` }

/** 4:07 */
export const clock = secs => {
  const t = Math.ceil(secs)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
