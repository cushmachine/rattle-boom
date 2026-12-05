import * as THREE from 'three'
import { CFG } from './config.js'
import { Player } from './player.js'
import { attachModel, disposePlayer } from './model.js'
import { makeWeapons, coolWeapon, trigger, passiveOf } from './combat.js'
import { nameTag, halo, revealed, dress } from './avatar.js'

// AI pilots. A bot is a real Player — same crawl, same jump, same flight, same
// two guns with the same heat — driven by a fake Input that this file fills in
// every frame. Nothing in player.js knows the difference, which is the point:
// a bot cannot do anything you cannot, and it looks exactly like you doing it.
//
// Bots run on the room's HOST (the oldest human), and to everyone else they
// are just more bodies on the wire. They are meant to be a decent sparring
// partner, not a wall: they react late, they aim with a wobble, they fire in
// bursts and they respect overheat.

const _to = new THREE.Vector3()
const _want = new THREE.Vector3()
const _loc = new THREE.Vector3()
const _inv = new THREE.Quaternion()
const _err = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

const SIGHT = 170          // m. Past this a bot does not notice you
// A bot has eyes, not radar (2026-10-08): it notices you only inside its view
// cone, up close, for a moment after you fire (the same tagReveal window your
// tag shows for), or when you have just hit it. Once noticed, it keeps you
// while it can see you. Without this it shot everyone it had a line to, which
// made hiding pointless — and with a five-round AR, that was a lot of deaths.
const VIEW_COS = Math.cos(55 * Math.PI / 180)
const NEAR = 12            // m: close enough to notice in any direction
const CLOSE = 8            // m: an enemy this close is the target, whoever else is shooting
const SIDEARM = 12         // m: an enemy this close, seen or not, and a Marksman has the pistol out
const BREACH = 26          // m: a Breacher has the shotgun out inside this and the pistol past it, and closes on a target past it; goes with shotgunNear / shotgunFar and must move with them
const TURN = 3             // rad/s of aim a bot can sweep while gripping a rock (5.5 until
                           // 2026-10-08: "way too good, i get killed so fast")
const FLY_TURN = 3.2       // rad/s of body it can twist in flight
const REACT = [0.6, 1.2]   // s from first seeing you to first round (was 0.28-0.6)

class BotInput {
  constructor() { this.keys = new Set(); this.dx = 0; this.dy = 0; this.firing = false; this.running = true }  // bots run, like the default human (shift walks)
  held(code) { return this.keys.has(code) }
}

export class Bot {
  constructor(id, name, world, scene, combat, pickStar = () => world.randomStar(), cls = 'assault') {
    this.id = id
    this.name = name
    this.world = world
    this.scene = scene
    this.combat = combat
    this.pickStar = pickStar
    this.player = new Player(world)
    this.player.local = false
    scene.add(this.player.mesh)
    attachModel(this.player)
    this.input = new BotInput()
    // A class each, chosen by the room server, same as yours: its main on 0,
    // the pistol on 1. A bot can never draw a gun its class does not carry,
    // because it has no other gun to draw.
    this.cls = cls
    this.player.passive = passiveOf(cls)
    this.weapons = makeWeapons(cls)
    this.wi = 0
    this.player.setWeapon(this.weapon.name)
    this.tag = nameTag(name)
    scene.add(this.tag)
    this.halo = halo()
    this.player.mesh.add(this.halo)
    this.lastShot = -1e9 // for the Tactical reveal
    this.team = undefined // 0 or 1 in team mode (setTeam); a deathmatch has none
    this.spotUntil = 0   // see avatar.js
    this.friendly = false
    this.onFire = null   // fn(weapon, origin, dir)
    this.onDied = null   // fn(by)
    this.rng = Math.random

    this.hp = CFG.hpMax
    this.sinceHit = 1e3
    this.down = false
    this.downFor = 0
    this.lastBy = null
    this._lastFrom = new THREE.Vector3()

    this.target = null
    this.seenFor = 0
    this.react = 0
    this.lookT = 0
    this.moveT = 1 + this.rng() * 3
    this.burst = 0
    this.rest = 0
    this.strafe = null
    this.strafeT = 0
    this.wobble = new THREE.Vector3()
    this.wobbleGoal = new THREE.Vector3()
    this.wobbleT = 0
    this.spawn()
  }

  /** Carry state over from an Avatar on host migration instead of teleporting. */
  inheritFrom(avatar) {
    if (!avatar || !avatar._placed) return
    const src = avatar.player
    const p = this.player
    p.pos.copy(src.pos)
    p.orient.copy(src.orient)
    p.bodyUp.set(0, 1, 0).applyQuaternion(p.orient)
    p.normal.copy(p.bodyUp)
    p.aimDir.copy(src.aimDir)
    p.mesh.position.copy(p.pos)
    p.mesh.quaternion.copy(p.orient)
    this.hp = Math.max(1, Math.min(CFG.hpMax, avatar.hp ?? CFG.hpMax))
    this.down = !!avatar.down
    this.downFor = 0
    this.player.mesh.visible = !this.down
    this.lastShot = avatar.lastShot ?? -1e9
    this.spotUntil = avatar.spotUntil ?? 0
    const wi = this.weapons.findIndex(w => w.name === avatar.weapon)
    if (wi >= 0) { this.wi = wi; p.setWeapon(this.weapon.name) }
    // Re-seat on nearest rock or carry ballistic velocity if airborne.
    const last = avatar.buf[avatar.buf.length - 1]
    if (last?.mode === 'flying' && last.vel) {
      p.mode = 'flying'
      p.vel.copy(last.vel)
    } else {
      const hit = this.world.sweep(p.pos, _to.copy(p.normal).negate(), 4)
      if (hit) p.host = hit.object
    }
  }

  get weapon() { return this.weapons[this.wi] }

  /** As Avatar.setTeam. `team` here is the TEAMS entry; `index` the side. */
  setTeam(team, friendly, index) {
    this.team = index
    dress(this, team, friendly)
  }
  get alive() { return !this.down }

  spawn() {
    this.player.spawn(this.pickStar())
    this.hp = CFG.hpMax
    this.down = false
    this.downFor = 0
    this.sinceHit = 1e3
    this.lastShot = -1e9
    this.target = null
    for (const w of this.weapons) { w.heat = 0; w.locked = false; w.cooldown = 0 }
    this.player.mesh.visible = true
  }

  hurt(amount, by, from, head = false) {
    if (this.down || !Number.isFinite(amount) || amount <= 0) return
    this.lastHead = head
    this.hp -= amount
    this.sinceHit = 0
    this.lastBy = by
    if (from) this._lastFrom.copy(from)
    if (this.hp <= 0) {
      this.hp = 0
      this.down = true
      this.spotUntil = 0 // never come back lit (avatar.js)
      this.downFor = 0
      this.player.mesh.visible = false
      this.onDied?.(by)
    }
  }

  _select(i) {
    if (i === this.wi) return
    this.wi = i
    this.weapon.cooldown = Math.max(this.weapon.cooldown, CFG.fireInterval * 2)
    this.player.setWeapon(this.weapon.name)
  }

  /** Line of sight, stopping short of the target's own body. */
  _sees(pos) {
    _to.copy(pos).sub(this.player.pos)
    const d = _to.length()
    if (d > SIGHT) return false
    if (d <= 1.25) return true
    _to.divideScalar(d)
    return !this.world.sweep(this.player.pos, _to, d - 1.2)
  }

  /** Would this bot notice `b`, before line of sight is even asked? */
  _notices(b, now) {
    if (b === this.target) return true
    if (b.id === this.lastBy && this.sinceHit < 4) return true
    if (b.lastShot && now - b.lastShot < Math.max(CFG.tagReveal, 1) * 1000) return true
    _to.copy(b.player.pos).sub(this.player.pos)
    const d = _to.length()
    if (d < NEAR) return true
    return _to.dot(this.player.aimDir) > VIEW_COS * d
  }

  update(dt, bodies) {
    const p = this.player
    const inp = this.input
    for (const w of this.weapons) coolWeapon(w, dt)

    if (this.down) {
      if ((this.downFor += dt) >= CFG.hpRespawn) this.spawn()
      this.tag.visible = false
      return
    }
    this.sinceHit += dt
    if (this.sinceHit >= CFG.hpRegenDelay) this.hp = Math.min(CFG.hpMax, this.hp + CFG.hpRegen * dt)

    // ---- who to fight. Re-picked a few times a second, not every frame:
    // twenty-six rock sweeps per candidate is cheap but not free.
    if ((this.lookT -= dt) <= 0) {
      this.lookT = 0.2 + this.rng() * 0.15
      const prev = this.target
      let best = null, bestD = Infinity
      const now = performance.now()
      this.nearD = Infinity // the closest enemy, seen or not: what gun to have out
      for (const b of bodies) {
        if (!b.alive || b.id === this.id) continue
        if (this.team != null && b.team === this.team) continue // a teammate
        this.nearD = Math.min(this.nearD, b.player.pos.distanceTo(p.pos))
        if (!this._notices(b, now)) continue
        if (!this._sees(b.player.pos)) continue
        // Whoever shot us last is worth 60 m of distance — unless somebody is
        // right here: an enemy inside CLOSE beats anyone across the room
        // (2026-11-16, the trailer: a Marksman two metres from an enemy, still
        // aiming its rifle at whoever had chipped it from forty).
        const raw = b.player.pos.distanceTo(p.pos)
        const d = raw < CLOSE ? raw - 1e3 : raw - (b.id === this.lastBy && this.sinceHit < 4 ? 60 : 0)
        if (d < bestD) { bestD = d; best = b }
      }
      this.target = best
      if (best !== prev) {
        this.seenFor = 0
        this.react = REACT[0] + this.rng() * (REACT[1] - REACT[0])
      }
    }
    const tgt = this.target?.alive ? this.target : null
    if (tgt) this.seenFor += dt

    // ---- weapon, by class. A Marksman snipes past 30 m and draws the pistol
    // inside it, where a 0.85 s rifle loses to anything with a trigger. An
    // Assault keeps the AR. Either swaps rather than sit out a lockout — the
    // same call a person makes.
    // With nobody targeted the gun follows the closest enemy anyway, so a
    // Marksman does not wander into a knife fight still holding the rifle
    // (2026-11-16, the trailer: two pilots three metres apart, both on long guns).
    {
      const near = this.nearD ?? Infinity
      const main = this.weapons[0]
      // A Breacher's range is its target's: an unseen enemy nearby must not
      // keep the shotgun out while the trigger check refuses a shot past shotgunFar.
      let d = near
      if (tgt && (main.pellets || near >= SIDEARM)) d = tgt.player.pos.distanceTo(p.pos)
      // A band around BREACH so a target hovering at the line does not flip the gun every frame.
      const breachAt = this.wi === 0 ? BREACH + 2 : BREACH - 2
      const want = (main.name === 'SNIPER' && d < 30) || (main.pellets && d >= breachAt) ? 1 : 0
      if (!this.weapons[want].locked) this._select(want)
      else if (this.weapon.locked) this._select(1 - this.wi)
    }

    // ---- where to point. Lead an AR round by the target's velocity; aim with
    // a wandering error so they are good, not perfect. The error drifts toward
    // a fresh random offset a few times a second, so it actually sits at the
    // size CFG asks for. (It used to random-walk at 0.3·dt a frame under a
    // cap, which in practice kept it near 0.005 rad: a bot was a laser.)
    const flying = (p.mode === 'flying') + (tgt?.player.mode === 'flying')
    const err = CFG.botAim * (1 + CFG.botFlightAim * flying)
    if ((this.wobbleT -= dt) <= 0) {
      this.wobbleT = 0.25 + this.rng() * 0.35
      do this.wobbleGoal.set(this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1)
      while (this.wobbleGoal.lengthSq() > 1)
      this.wobbleGoal.multiplyScalar(err * 1.4)
    }
    this.wobble.lerp(this.wobbleGoal, 1 - Math.exp(-5 * dt))
    let aimOK = false
    if (tgt) {
      const tp = tgt.player
      _want.copy(tp.pos)
      const dist = tp.pos.distanceTo(p.pos)
      if (!this.weapon.hitscan && tgt.vel) _want.addScaledVector(tgt.vel, dist / CFG.arBoltSpeed)
      _want.sub(p.pos).normalize().add(this.wobble).normalize()
    }

    inp.keys.clear()
    inp.dx = inp.dy = 0
    inp.firing = false

    if (p.mode === 'attached') this._ground(dt, tgt)
    else if (p.mode === 'flying') this._flight(dt, tgt)
    // approach and crouch steer themselves toward the committed jump

    if (tgt && p.mode !== 'approach' && p.mode !== 'crouch') {
      const off = p.aimDir.angleTo(_want)
      // A shotgun's cone forgives what a rifle's line does not: the cone's own
      // half-angle, and half the hit sphere's angular size. A flat figure was 2 m
      // off at 30 m, where the cone is only 1.5 m across the whole blast.
      let tol = 0.05
      if (this.weapon.pellets) tol = CFG.shotgunSpread * Math.PI / 180 + Math.atan(CFG.playerHitRadius * 0.5 / tgt.player.pos.distanceTo(p.pos))
      else if (this.weapon.hitscan) tol = 0.02
      aimOK = off < tol
    }

    // ---- trigger discipline: bursts, a breath between them, never into a
    // lockout on purpose.
    if (tgt && aimOK && this.seenFor >= this.react) {
      if (this.burst > 0) {
        this.burst -= dt
        const w = this.weapon
        // A shotgun holds fire past its range: past shotgunFar the pellets are spent.
        if ((w.heat + w.heatRate < 1 || w.hitscan) && (!w.pellets || tgt.player.pos.distanceTo(p.pos) <= CFG.shotgunFar)) {
          inp.firing = true
          if (trigger(w)) {
            const origin = p.pos, dir = p.aimDir
            this.combat.shoot(origin, dir, p.muzzle(), w, this.id, false)
            if (passiveOf(this.cls) !== 'QUIET') this.lastShot = performance.now() // QUIET: a shot never gives you away
            this.onFire?.(w, origin, dir)
          }
        }
        if (this.burst <= 0) this.rest = 0.6 + this.rng() * 0.8
      } else if ((this.rest -= dt) <= 0) {
        this.burst = 0.35 + this.rng() * 0.45
      }
    }

    p.update(dt, inp)
    const shown = revealed(this, performance.now())
    this.tag.visible = shown
    this.halo.visible = shown
    this.tag.position.copy(p.pos).addScaledVector(_up.set(0, 1, 0).applyQuaternion(p.orient), 1.0)
  }

  _ground(dt, tgt) {
    const p = this.player
    const inp = this.input
    if (tgt) {
      // Turn the aim toward the target at a limited rate — a flick, not a snap.
      // Rotate via axis-angle (not linear lerp) so an antipodal target directly
      // behind the bot never stalls through the origin.
      const ang = p.aimDir.angleTo(_want)
      if (ang > 1e-4) {
        const step = Math.min(ang, TURN * dt)
        _err.crossVectors(p.aimDir, _want)
        if (_err.lengthSq() < 1e-8) {
          _err.set(Math.abs(p.aimDir.y) < 0.9 ? 0 : 1, Math.abs(p.aimDir.y) < 0.9 ? 1 : 0, 0).cross(p.aimDir)
        }
        p.aimDir.applyAxisAngle(_err.normalize(), step).normalize()
      }
      // Side-step while trading fire, in chunks, so they are not a statue.
      if ((this.strafeT -= dt) <= 0) {
        this.strafeT = 0.5 + this.rng() * 1.1
        this.strafe = this.rng() < 0.6 ? (this.rng() < 0.5 ? 'KeyA' : 'KeyD') : null
      }
      if (this.strafe) inp.keys.add(this.strafe)
    }

    // Move on: every few seconds, sooner when hurt and under fire, and much
    // sooner with nobody to shoot at.
    const pressed = this.hp < 45 && this.sinceHit < 0.6
    this.moveT -= dt * (tgt ? 1 : 2.2)
    if (this.moveT <= 0 || (pressed && this.rng() < dt * 3)) {
      this.moveT = 4 + this.rng() * 6
      this._relocate(tgt, pressed)
    }
  }

  /**
   * Pick another rock and jump for it, crawling to the edge if it must. A
   * Breacher with a target out of its range takes, of the rocks it can reach,
   * the one that ends nearest that target: it has to close, not wander.
   */
  _relocate(tgt, pressed) {
    const p = this.player
    const stars = this.world.stars
    // Hurt and under fire it runs anywhere, like the others.
    const curD = tgt ? tgt.player.pos.distanceTo(p.pos) : 0
    const closing = this.weapons[0].pellets && tgt && !pressed && curD > BREACH
    // Never to a rock further from the target than this one.
    let pick = null, pickD = closing ? curD : Infinity
    for (let tries = 0; tries < 8; tries++) {
      const s = stars[(this.rng() * stars.length) | 0]
      if (s === p.host) continue
      _to.copy(s.position).sub(p.pos)
      const d = _to.length()
      if (d < 15 || d > 190) continue
      _to.divideScalar(d)
      const toTarget = closing ? s.position.distanceTo(tgt.player.pos) : 0
      if (toTarget >= pickD) continue
      const hit = this.world.sweep(p.pos, _to, d + 40, p.host)
      if (!hit || hit.object !== s) continue
      // Don't launch into our own sniper stone's merlon wall on LANE.
      if (p.host?.userData.walls?.length) {
        const first = this.world.sweep(p.pos, _to, hit.point.distanceTo(p.pos), p.host)
        if (first && first.object.userData.stone === p.host) continue
      }
      pick = { s, hit, dir: _to.clone() }
      pickD = toTarget
      if (!closing) break
    }
    if (!pick) {
      if (closing) this.moveT = 1 // nothing nearer: stay put, look again soon
      return
    }
    p.aimDir.copy(pick.dir)
    const blocked = pick.dir.dot(p.normal) < -0.1
    p.requestJump({ point: pick.hit.point.clone(), normal: pick.hit.normal.clone(), blocked, object: pick.s })
  }

  /**
   * In flight the body IS the aim, so turning to face a target is turning the
   * body — which the bot does the way you do, with (synthetic) mouse deltas in
   * body space. See _fly in player.js for the axes.
   */
  _flight(dt, tgt) {
    const p = this.player
    const inp = this.input
    const g = Math.max(1e-6, CFG.flightTurnGain * CFG.mouseSens)
    // Nobody to shoot: face the way you are going, boots last.
    const dir = tgt ? _want : (p.vel.lengthSq() > 1 ? _err.copy(p.vel).normalize() : null)
    if (!dir) return
    _loc.copy(dir).applyQuaternion(_inv.copy(p.orient).invert())
    let ay = Math.atan2(-_loc.x, -_loc.z)
    let ax = Math.atan2(_loc.y, Math.hypot(_loc.x, _loc.z))
    const cap = FLY_TURN * dt
    ay = Math.max(-cap, Math.min(cap, ay))
    ax = Math.max(-cap, Math.min(cap, ax))
    inp.dx = -ay / g
    inp.dy = -ax / g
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
