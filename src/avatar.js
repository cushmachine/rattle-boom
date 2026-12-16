import * as THREE from 'three'
import { CFG } from './config.js'
import { Player } from './player.js'
import { attachModel, setTint, disposePlayer } from './model.js'
import { WEAPON_NAMES } from './combat.js'

// Someone else's body, drawn from what their client says about it.
//
// It is a real Player underneath — same mesh, same rig, same pose code — so a
// remote pilot tucks, shoulders the rifle and runs exactly like you do. What it
// does NOT run is physics: position and attitude come off the wire, and the
// only thing computed here is the animation that goes with them.

const MODES = ['attached', 'approach', 'crouch', 'flying']

// Drawn this far behind the newest snapshot. Two send intervals at 20 Hz plus
// jitter headroom: late enough that there is nearly always a snapshot either
// side to blend between, early enough that a crossing body is where you see it.
const DELAY = 110
/** ms without a snapshot before a remote body is gone (present). */
const STALE = 3000
const r2 = v => Math.round(v * 100) / 100
const r3 = v => Math.round(v * 1000) / 1000

/** One body's state, small enough to send twenty times a second. */
export function pack(id, p, extra = {}) {
  return {
    id,
    p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)],
    q: [r3(p.orient.x), r3(p.orient.y), r3(p.orient.z), r3(p.orient.w)],
    // The way the gun points, which for the local player is the converged shot.
    a: (a => [r3(a.x), r3(a.y), r3(a.z)])(p.shotAim ?? p.aimDir),
    v: p.mode === 'flying' ? [r2(p.vel.x), r2(p.vel.y), r2(p.vel.z)] : 0,
    m: Math.max(0, MODES.indexOf(p.mode)),
    c: p.crawling ? (p.running ? 2 : 1) : 0,
    ...extra, // w: index into WEAPON_NAMES, f: firing, d: down
  }
}

const _a = new THREE.Vector3()
const _b = new THREE.Quaternion()

export class Avatar {
  constructor(id, name, world, scene) {
    this.id = id
    this.name = name
    this.scene = scene
    this.player = new Player(world)
    this.player.local = false
    this.player.mesh.visible = false // until the first snapshot places it
    scene.add(this.player.mesh)
    attachModel(this.player)
    this.buf = []
    this.down = false
    this.firing = false
    this.weapon = 'AR'
    this.seen = 0
    // What its owner last said its health was, and the rounds WE have landed
    // since that the owner may not have counted yet. See predictHit.
    this.hp = 100
    this.pending = []
    this.hideUntil = 0 // a kill we predicted: hidden until the owner agrees
    this.tag = nameTag(name)
    // Hidden with the body until the first snapshot: update() returns early
    // until then, and a player still in their lobby sends none (match.js,
    // deployed), so the tag would hang at the origin with nobody under it.
    this.tag.visible = false
    scene.add(this.tag)
    this.halo = halo()
    this.player.mesh.add(this.halo)
    this.lastShot = -1e9 // when it last fired (match.js), for the Tactical reveal
    this.spotUntil = 0 // performance.now() ms an Assault spot lasts to (match.js _spot)
    this.friendly = false // a teammate's tag and glow never hide (setTeam)
  }

  /** Team colours, from match.js: a TEAMS entry, or null for a deathmatch. */
  setTeam(team, friendly) { dress(this, team, friendly) }

  /** The owner's word on its health. Rounds it has now counted come off pending. */
  observeHp(h, now) {
    if (typeof h !== 'number' || !Number.isFinite(h)) return
    let counted = this.hp - h
    while (counted > 0 && this.pending.length) {
      const p = this.pending[0]
      if (p.dmg <= counted) { counted -= p.dmg; this.pending.shift() } else { p.dmg -= counted; counted = 0 }
    }
    this.hp = h
    // Anything older than this has been counted or was never going to be.
    while (this.pending.length && now - this.pending[0].t > 600) this.pending.shift()
    // False-positive predicted kill recovery: if fresh snapshots after ~350 ms
    // still report the pilot alive with HP, unhide immediately rather than
    // leaving a living enemy invisible for the full 1.5 s.
    if (this.hideUntil > now && now > this.hideUntil - 1150 && h > 0 && !this.down) {
      this.hideUntil = 0
    }
  }

  /** One of our rounds landed for `dmg`. True if, by our count, it was lethal. */
  predictHit(dmg, now) {
    if (this.down || this.hideUntil > now) return false
    this.pending.push({ dmg, t: now })
    let left = this.hp
    for (const p of this.pending) left -= p.dmg
    return left <= 0
  }

  push(s, now, senderTs = null) {
    if (!Array.isArray(s.p) || s.p.length < 3 || !Array.isArray(s.q) || s.q.length < 4 || !Array.isArray(s.a) || s.a.length < 3) return
    if (!Number.isFinite(s.p[0]) || !Number.isFinite(s.p[1]) || !Number.isFinite(s.p[2])) return
    // Use sender simulation timestamps mapped onto our local clock when present,
    // so Wi-Fi packet bunching doesn't compress intervals and warp motion speed.
    let t = now
    if (typeof senderTs === 'number' && Number.isFinite(senderTs)) {
      const off = now - senderTs
      if (this._clockOff === undefined || Math.abs(off - this._clockOff) > 1000) this._clockOff = off
      else this._clockOff = off < this._clockOff ? off : this._clockOff + (off - this._clockOff) * 0.05
      t = senderTs + this._clockOff
      // Keep snapshot time strictly monotonic
      const prevT = this.buf[this.buf.length - 1]?.t
      if (prevT != null && t <= prevT) t = prevT + 1
    }
    const snap = {
      t,
      pos: new THREE.Vector3(s.p[0], s.p[1], s.p[2]),
      q: new THREE.Quaternion(s.q[0], s.q[1], s.q[2], s.q[3]).normalize(),
      aim: new THREE.Vector3(s.a[0], s.a[1], s.a[2]),
      vel: Array.isArray(s.v) && s.v.length >= 3 ? new THREE.Vector3(s.v[0], s.v[1], s.v[2]) : null,
      mode: MODES[s.m] ?? 'attached',
      crawl: s.c | 0,
      w: WEAPON_NAMES[s.w | 0] ?? 'AR',
      f: !!s.f,
      d: !!s.d,
    }
    if (snap.aim.lengthSq() > 1e-8) snap.aim.normalize()
    else snap.aim.set(0, 0, -1)
    // A respawn, a stall or a jump this big: don't blend across it. A respawn
    // is read off `d`, because a spawn can be well under 30 m from the death,
    // and the body, drawn DELAY behind the word that it is up again, showed at
    // the death spot and then streaked (2026-12-16).
    const last = this.buf[this.buf.length - 1]
    if (last && ((last.d && !snap.d) || now - this.seen >= STALE ||
      (last.pos.distanceTo(snap.pos) > 30 && snap.mode !== 'flying'))) this._forget()
    this.buf.push(snap)
    if (this.buf.length > 30) this.buf.shift()
    this.seen = now
  }

  /** Drop what has been heard: the next snapshot is a fresh placing, not a move. */
  _forget() {
    this.buf.length = 0
    this._placed = false // or the jump reads as a stride (update, `stepped`)
  }

  /** Out of sight until the next snapshot: a new arena or a new round. */
  reset() {
    this._forget()
    this.player.mesh.visible = this.tag.visible = this.halo.visible = false
  }

  /**
   * Is there a body here to see and to shoot? One answer for both (match.js):
   * a silent pilot (tabbed away, dropped) used to stand there frozen with every
   * round going through it.
   */
  present(now) {
    return this.buf.length > 0 && !this.down && this.hideUntil <= now && now - this.seen < STALE
  }

  update(dt, now) {
    const p = this.player
    const b = this.buf
    if (!b.length) return
    const at = now - DELAY

    // The two snapshots either side of the render time, or the newest one if
    // we have run out — in which case a flying body carries on along its
    // velocity for a moment, which is exactly what a ballistic body does.
    let i = b.length - 1
    while (i > 0 && b[i - 1].t > at) i--
    const hi = b[i], lo = b[Math.max(0, i - 1)]
    const prev = _a.copy(p.pos)
    if (lo !== hi && hi.t > lo.t && at <= hi.t) {
      const k = Math.max(0, Math.min(1, (at - lo.t) / (hi.t - lo.t)))
      p.pos.lerpVectors(lo.pos, hi.pos, k)
      p.orient.slerpQuaternions(lo.q, hi.q, k)
      p.aimDir.lerpVectors(lo.aim, hi.aim, k)
      if (p.aimDir.lengthSq() > 1e-8) p.aimDir.normalize()
      else p.aimDir.copy(hi.aim)
    } else {
      p.pos.copy(hi.pos)
      if (hi.vel && hi.mode === 'flying') p.pos.addScaledVector(hi.vel, Math.min(0.25, (at - hi.t) / 1000))
      p.orient.copy(hi.q)
      p.aimDir.copy(hi.aim)
    }
    if (!this._placed) { prev.copy(p.pos); this._placed = true }

    const cur = at <= hi.t ? hi : b[b.length - 1]
    p.mode = cur.mode
    p.crawling = cur.crawl > 0 && p.mode !== 'flying'
    p.running = cur.crawl === 2
    p.stepped = p.crawling ? prev.distanceTo(p.pos) : 0
    if (this.weapon !== cur.w) { this.weapon = cur.w; p.setWeapon(cur.w) }
    this.firing = cur.f
    this.down = b[b.length - 1].d
    if (this.down) this.spotUntil = 0 // hpRespawn is shorter than spotReveal: never come back lit

    p._pose(dt, { firing: this.firing })
    p.mesh.position.copy(p.pos)
    p.mesh.quaternion.copy(p.orient)
    p.mesh.visible = this.present(now)
    this.tag.visible = this.halo.visible = p.mesh.visible && revealed(this, now)
    // Over the head along the body's own up — there is no world up to use.
    this.tag.position.copy(p.pos).addScaledVector(_a.set(0, 1, 0).applyQuaternion(_b.copy(p.orient)), 1.0)
  }

  rename(name) {
    if (name === this.name) return
    this.name = name
    retag(this)
  }

  dispose() {
    disposePlayer(this.player)
    this.scene.remove(this.player.mesh)
    this.scene.remove(this.tag)
    this.tag.material.map?.dispose()
    this.tag.material.dispose()
    this.halo.material.dispose()
  }
}

/**
 * Should body `o` (an Avatar or a Bot) be labelled at `now` (ms)? A teammate
 * always is. An enemy's tag and glow show only for CFG.tagReveal seconds after
 * it fires, so you can hide, and shooting gives you away (0 shows them
 * always); or until `spotUntil`, while one of your side's Assaults has it
 * spotted (match.js _spot).
 */
export function revealed(o, now) {
  return o.friendly || !(CFG.tagReveal > 0) || now - o.lastShot < CFG.tagReveal * 1000 || now < o.spotUntil
}

/**
 * A name over a head. Fixed on-screen size (sizeAttenuation off) so it reads
 * across the room, but depth-tested, so a rock between you still hides it —
 * a tag you can see through cover is a wallhack.
 */
export function nameTag(name, color = PINK) {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 48
  const g = c.getContext('2d')
  g.font = '600 26px ui-monospace, Menlo, monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineWidth = 5
  g.strokeStyle = 'rgba(0,0,0,.85)'
  g.strokeText(name, 128, 24)
  g.fillStyle = color
  g.fillText(name, 128, 24)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false,
  }))
  s.scale.set(0.16, 0.03, 1)
  // Anchored BELOW the sprite, so the tag sits above the body on screen at any
  // range. Offset in world space instead and at 70 m the tag is drawn right on
  // top of the 15 px figure it is naming.
  s.center.set(0.5, -0.9)
  s.renderOrder = 3
  return s
}

// The deathmatch colour of a tag and a glow: everyone is the enemy.
const PINK = '#ff8aa6'

const haloTex = new Map() // css colour -> texture, one per colour ever asked for
/**
 * A faint glow round a body: a 1.7 m figure is fifteen pixels at 70 m in a 264 m room, and a
 * fight you cannot find is not a fight. Depth-tested, so it does not give
 * away anybody behind a rock. Pink in a deathmatch, the team's colour in a
 * team game.
 */
export function halo(color = PINK) {
  if (!haloTex.has(color)) {
    const N = 64
    const c = document.createElement('canvas')
    c.width = c.height = N
    const g = c.getContext('2d')
    const r = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
    if (color === PINK) {
      // The original warm stops, kept exactly: a deathmatch looks as it did.
      r.addColorStop(0, 'rgba(255,170,190,0.9)')
      r.addColorStop(0.3, 'rgba(255,80,120,0.35)')
      r.addColorStop(1, 'rgba(255,60,110,0)')
    } else {
      // A white-hot core going over to the colour, the same shape as pink.
      const k = parseInt(color.slice(1), 16)
      const rgb = [k >> 16, (k >> 8) & 255, k & 255]
      const core = rgb.map(v => Math.round(v + (255 - v) * 0.55))
      r.addColorStop(0, `rgba(${core},0.9)`)
      r.addColorStop(0.3, `rgba(${rgb},0.35)`)
      r.addColorStop(1, `rgba(${rgb},0)`)
    }
    g.fillStyle = r
    g.fillRect(0, 0, N, N)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    haloTex.set(color, tex)
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTex.get(color), transparent: true, opacity: 0.55, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending,
  }))
  s.scale.setScalar(3.2)
  return s
}

/** A fresh tag for a new name or colour. */
// The armour's side colours, laid over the plates' own brightness (model.js
// setTint), so a plate keeps its shading and scuffs and takes the hue. Picked
// against the gates' CYAN and AMBER, a step darker so the gates stay loudest.
const ARMOUR = {
  CYAN: new THREE.Color(0.22, 0.95, 1.55),
  AMBER: new THREE.Color(1.7, 0.62, 0.13),
}

/** Put a body in its side's armour; a deathmatch (no team) wears the plain kit. */
export function wear(player, team) {
  setTint(player, team ? ARMOUR[team.name] ?? null : null)
}

function retag(o) {
  // The new sprite takes the old one's visibility: a rename or a side dealt
  // before the first snapshot must not bring a hidden tag back (constructor).
  const shown = o.tag.visible
  o.scene.remove(o.tag)
  o.tag.material.map?.dispose()
  o.tag.material.dispose()
  o.tag = nameTag(o.name, o.tagColor)
  o.tag.visible = shown
  o.scene.add(o.tag)
}

/**
 * Put a body's tag and glow in its side's colour. Shared by Avatar and Bot,
 * which both carry `name`, `scene`, `player`, `tag` and `halo`. `team` is a
 * match.js TEAMS entry, or null for a deathmatch. `friendly` makes the label
 * permanent: you always know where your own side is, and an enemy still only
 * shows for tagReveal after it fires.
 */
export function dress(o, team, friendly) {
  o.friendly = !!friendly
  wear(o.player, team)
  const color = team?.css ?? PINK
  if ((o.tagColor ?? PINK) === color) return
  o.tagColor = color
  retag(o)
  o.player.mesh.remove(o.halo)
  o.halo.material.dispose()
  o.halo = halo(color)
  o.player.mesh.add(o.halo)
}
