import * as THREE from 'three'
import { CFG } from './config.js'
import { sfx } from './audio.js'

const BEAM = 0xa8f6ff

const _oc = new THREE.Vector3()
const _mid = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _stop = new THREE.Vector3()  // where a shot ends. Kept off _mid: _streak owns that
const _conv = new THREE.Vector3()  // body -> crosshair point, see shotDir
const _head = new THREE.Vector3()  // a body's head, for headshots
const _hup = new THREE.Vector3()
const _hitAt = new THREE.Vector3() // where an AR round connected. Off _stop: trace owns that
const _seen = new THREE.Vector3()  // where a hit is DRAWN (seenAt). Off _stop, _pt and _hitAt: the hits own those
const _ah = new THREE.Vector3()
// m over which a zoomed round's drawing closes on its true line (_launchRound).
// Long enough that the streak comes in at an angle you can see, short enough
// that it is on the line before anything at fighting range.
const CONVERGE = 40
// The hit the damage sound was voiced for: a bigger one plays louder.
const DAMAGE_REF = 14
const POP_LIFE = 0.06 // s a chip's pinprick lasts

// The shotgun's pattern on the unit disc: 1 centre, 3 inner, 6 outer, fixed so
// the one-hit kill is a distance you learn. Scaled by tan(shotgunSpread) and
// rolled by one random angle a blast (_blast). The inner ring is staggered
// against the outer so the gaps between them are as small as ten can make them.
const PELLETS = 10
const PAT_X = new Float32Array(PELLETS), PAT_Y = new Float32Array(PELLETS)
for (let i = 1; i < PELLETS; i++) {
  const inner = i <= 3
  const a = inner ? (i - 1) * 2.0944 + 0.5236 : (i - 4) * 1.0472
  PAT_X[i] = Math.cos(a) * (inner ? 0.45 : 1)
  PAT_Y[i] = Math.sin(a) * (inner ? 0.45 : 1)
}
// One slot per body a blast hit (at most ten).
const _bu = new THREE.Vector3(), _bv = new THREE.Vector3(), _pd = new THREE.Vector3()
const _pt = new THREE.Vector3(), _chest = new THREE.Vector3(), _ps = new THREE.Vector3()
const _sBody = new Array(PELLETS).fill(null)
const _sTot = new Float64Array(PELLETS), _sHead = new Uint8Array(PELLETS), _sN = new Uint8Array(PELLETS)
const _sAt = Array.from({ length: PELLETS }, () => new THREE.Vector3())
const _sSeen = Array.from({ length: PELLETS }, () => new THREE.Vector3()), _sUp = new Uint8Array(PELLETS)
// A pellet's streak: white-hot, a touch warm, and gone in 0.07 s. Not orange
// (the pistol) and not amber (a team). Together they draw a cone of hot light.
const PELLET_LOOK = { color: 0xfff2d8, life: 0.07, alpha: 0.5, width: 0.3 }

/**
 * Four guns that differ in KIND, not in a damage number.
 *
 *   SNIPER — a ray. Instant, exact, heavy, slow. It pays you for holding
 *            still, which is what being attached to a rock already is.
 *   AR     — a THING that flies, at arBoltSpeed. Fast, weak, and past about
 *            75 m you have to lead a crossing target (the crossover maths is
 *            in config.js). It pays you for volume and for tumbling.
 *   PISTOL — the backup, and a projectile on the AR's path: same round, same
 *            speed, slower and heavier per shot, and it locks in about eight.
 *            It exists so a Marksman caught at 10 m has an answer and an
 *            Assault caught in a lockout has a way out.
 *   SHOTGUN — ten rays in a fixed cone, summed into one hit per body. It
 *            pays you for closing the distance and is nothing past 46 m.
 *
 * Every number is a GETTER onto CFG rather than a copy. A weapon table that
 * snapshots CFG at boot is a tuning panel that silently stops working for half
 * the game, and that failure is invisible — the slider still moves.
 *
 * Heat is PER WEAPON, so a swap is the way out of a lockout. That is
 * deliberate and it is the mechanical argument for carrying two: the decision
 * the heat creates is "burn the rest of this magazine or change hands".
 *
 * `zoom` lives on the gun, so the right-click lens never has to ask which one
 * it is looking down (it used to: a name === 'SNIPER' ternary in main.js).
 */
const DEFS = {
  AR: {
    hitscan: false,
    get interval() { return CFG.fireInterval },
    get heatRate() { return CFG.arHeat },
    get coolRate() { return CFG.arCool },
    get coolDelay() { return CFG.arCoolDelay },
    get playerDamage() { return CFG.arPlayerDamage },
    get zoom() { return CFG.adsZoomAR },
  },
  SNIPER: {
    hitscan: true,
    get interval() { return CFG.sniperInterval },
    get heatRate() { return CFG.sniperHeat },
    get coolRate() { return CFG.sniperCool },
    get coolDelay() { return CFG.sniperCoolDelay },
    get playerDamage() { return CFG.sniperPlayerDamage },
    get zoom() { return CFG.adsZoomSniper },
  },
  PISTOL: {
    hitscan: false,
    get interval() { return CFG.pistolInterval },
    get heatRate() { return CFG.pistolHeat },
    get coolRate() { return CFG.pistolCool },
    get coolDelay() { return CFG.pistolCoolDelay },
    get playerDamage() { return CFG.pistolPlayerDamage },
    get zoom() { return CFG.adsZoomPistol },
  },
  SHOTGUN: {
    hitscan: true,
    pellets: true,
    semi: true,   // one pull, one blast: holding the button never gives a second
    get interval() { return CFG.shotgunInterval },
    get heatRate() { return CFG.shotgunHeat },
    get coolRate() { return CFG.shotgunCool },
    get coolDelay() { return CFG.shotgunCoolDelay },
    get playerDamage() { return CFG.shotgunPelletDamage }, // per pellet
    get zoom() { return CFG.adsZoomShotgun },
  },
}

/**
 * The wire order. A snapshot's `w` is an index into THIS, never into somebody's
 * own pair: since classes (2026-10-23) slot 0 is the AR for one player and the
 * sniper for the next, so a per-class index means a different gun on each end.
 * AR and SNIPER keep the 0 and 1 they always had.
 */
export const WEAPON_NAMES = ['AR', 'SNIPER', 'PISTOL', 'SHOTGUN']

/**
 * Classes, pinned 2026-10-08 and decided by Charles: nobody carries both
 * mains. Assault is the AR, Marksman the sniper, Breacher the shotgun (added
 * 2026-11-24), and all have the pistol on 2. Each also carries one passive
 * (2026-11-26): SPOTTER (match.js _spot), QUIET (a shot never lights its
 * shooter) and LUNGE (player.js, a faster jump).
 */
export const CLASSES = {
  assault: { label: 'ASSAULT', main: 'AR', passive: 'SPOTTER' },
  marksman: { label: 'MARKSMAN', main: 'SNIPER', passive: 'QUIET' },
  breacher: { label: 'BREACHER', main: 'SHOTGUN', passive: 'LUNGE' },
}

/** A class's passive, or null. Read at the moment it matters, never cached. */
export const passiveOf = cls => CLASSES[cls]?.passive

/** One live gun: the CFG getters plus its own heat, cooldown and lockout. */
export function weapon(name) {
  const w = { name, cooldown: 0, heat: 0, locked: false, sinceShot: 1e3 }
  return Object.defineProperties(w, Object.getOwnPropertyDescriptors(DEFS[name]))
}

/**
 * A class's pair: its main on 1, the pistol on 2. A free function rather than a
 * Combat method because bots carry a pair too: a bot is just another body with
 * two guns and its own heat.
 */
export function makeWeapons(cls = 'assault') {
  return [weapon((CLASSES[cls] ?? CLASSES.assault).main), weapon('PISTOL')]
}

/** The stats for a weapon by name, for shots other clients report. */
const TABLE = WEAPON_NAMES.map(weapon)
export const weaponByName = name => TABLE.find(w => w.name === name) ?? TABLE[0]

/**
 * Heat sheds on BOTH guns, stowed or not — putting the AR away has to actually
 * cool it, or the swap is a dodge rather than a trade. Nothing sheds while the
 * trigger is live (coolDelay after the last round), and a locked gun vents
 * faster than a merely warm one — see the overheat block in config.js.
 *
 * The lockout ends at heatReset and not at 1, and the hysteresis is the load-
 * bearing half: release it the instant heat leaves the ceiling and topping out
 * buys you one round per frame up there, which is the opposite of a punishment.
 *
 * Returns true on the frame a lockout ends.
 */
export function coolWeapon(w, dt) {
  w.cooldown = Math.max(0, w.cooldown - dt)
  if ((w.sinceShot += dt) >= w.coolDelay) {
    w.heat = Math.max(0, w.heat - w.coolRate * (w.locked ? CFG.ventBoost : 1) * dt)
  }
  if (w.locked && w.heat <= CFG.heatReset) { w.locked = false; return true }
  return false
}

/** Spend a round's heat and cooldown. False if the gun cannot fire this frame. */
export function trigger(w) {
  if (w.locked || w.cooldown > 0) return false
  w.cooldown = w.interval
  w.sinceShot = 0
  w.heat = Math.min(1, w.heat + w.heatRate)
  if (w.heat >= 1) w.locked = true
  return true
}

export class Combat {
  constructor(scene, world) {
    this.scene = scene
    this.world = world
    this.onWeapon = null   // fn(weapon) — main.js redraws the HUD off this
    this._buildWeapons()

    // Every BODY a shot can hit: you, other people, bots. Entries are
    // { id, player, alive } and main.js / match.js own the list. A shot skips
    // its own owner's entry, so the local player can be in here and still not
    // shoot itself.
    this.bodies = []
    this.localId = 'me'
    this.aimPoint = null   // where the centre of the screen points; main.js sets it
    this.aimBody = false   // ...and whether it is on a body, which may be close
    this.shotFrom = null   // zoomed: the eye, which shots then leave from (shotOrigin)
    this.drawFrom = null   // zoomed: where your own shot is DRAWN from (fire, _launchRound)
    this.fx = null         // fx.js: sprays and corpses; main.js sets it
    this.onBodyImpact = null // fn(body, dir): any round landing on a body, cosmetic or not
    this.lastBy = null     // who last hurt you, for the kill credit
    this.onFire = null     // fn(weapon, origin, dir) — a round of OURS left
    this.onBodyHit = null  // fn(ownerId, body, damage, weapon, at) — someone's
                           // round hit a body; match.js routes the damage

    // --- your health ---------------------------------------------------
    // Normal regenerating health (BACKLOG.md, reversed 2026-09-28): hit
    // anywhere, you take damage, and it winds back up once you have been left
    // alone for hpRegenDelay. It lives HERE rather than on the player because
    // player.js belongs to someone else this pass; nothing about it needs to.
    this.hp = CFG.hpMax
    this.sinceHit = 1e3    // big, so a fresh session isn't mid-regen
    this.down = false
    this.downFor = 0
    this.lives = 0         // revives so far: main.js spends a held pull on each
    this.taken = 0         // total damage this life, for the HUD/tests
    this.onDamage = null   // fn(fromWorldPos) — main.js draws flash + direction
    this.onRespawn = null  // fn() — main.js owns player.spawn, Combat does not

    // Launch and landing are fired from HERE, off player.mode, rather than from
    // player.js — which belongs to another pass — and the transition is all we
    // need: combat.update runs after player.update, so mode is already current.
    this._mode = null

    this._buildBeams()
    this._buildPops()
    this._buildRounds()
    this._buildFlashes()
  }

  // ---------------------------------------------------------------- weapons

  /**
   * The class's two guns, index 0 the main and 1 the pistol, so 1/2 and the
   * wheel are main/pistol without either knowing about classes. The weapon
   * table and why every number is a getter are at weapon() above.
   */
  _buildWeapons(cls = 'assault') {
    this.cls = Object.hasOwn(CLASSES, cls) ? cls : 'assault'
    this.weapons = makeWeapons(this.cls)
    this.weaponIndex = 0
  }

  /**
   * Change class: fresh guns, cold, main drawn. Called at your next spawn
   * (main.js), so a pick mid-fight cannot swap the gun out of your hands.
   */
  setClass(cls) {
    this._buildWeapons(cls)
    this.onWeapon?.(this.weapon)
  }

  get weapon() { return this.weapons[this.weaponIndex] }
  get heat() { return this.weapon.heat }
  get locked() { return this.weapon.locked }

  /**
   * The ACTIVE weapon's cooldown, as a property. Every script in scratchpad/
   * zeroes `combat.cooldown` to fire on demand and none of them should have to
   * learn about a weapon table to keep doing it.
   */
  get cooldown() { return this.weapon.cooldown }
  set cooldown(v) { this.weapon.cooldown = v }

  /** Heat is not reset by a swap — see weapon() and the table above it. */
  selectWeapon(i) {
    const n = this.weapons.length
    const next = ((i % n) + n) % n
    if (next === this.weaponIndex) return false
    this.weaponIndex = next
    // The gun you just drew cannot fire the frame the last one did. Without this
    // the mouse wheel is a rate-of-fire exploit: two intervals, interleaved.
    this.weapon.cooldown = Math.max(this.weapon.cooldown, CFG.fireInterval)
    sfx.swap()
    this.onWeapon?.(this.weapon)
    return true
  }

  cycleWeapon(dir = 1) { return this.selectWeapon(this.weaponIndex + (dir >= 0 ? 1 : -1)) }

  /**
   * Heat sheds on BOTH guns, stowed or not — putting the AR away has to actually
   * cool it, or the swap is a dodge rather than a trade.
   *
   * The lockout ends at heatReset and not at 1, and the hysteresis is the load-
   * bearing half: release it the instant heat leaves the ceiling and topping out
   * buys you one round per frame up there, which is the opposite of a punishment.
   */
  _cool(dt) {
    for (const w of this.weapons) {
      if (coolWeapon(w, dt) && w === this.weapon) sfx.overheat(true)
    }
  }

  update(dt, player = null) {
    this._cool(dt)
    this._fadeBeams(dt)
    this._flyRounds(dt)
    this._fadePops(dt)
    this._fadeFlashes(dt)

    if (player) {
      const m = player.mode
      if (this._mode !== m) {
        if (m === 'flying') { sfx.launch(player.vel.length()); sfx.hup?.() }
        else if (this._mode === 'flying' && m === 'attached' && player.impactSpeed > 0) sfx.land(player.impactSpeed)
        this._mode = m
      }
      this._health(dt)
    }
  }

  // ------------------------------------------------------------------ health

  _health(dt) {
    if (this.down) {
      if ((this.downFor += dt) >= CFG.hpRespawn) {
        this.onRespawn?.()  // main.js: player.spawn(world.randomStar())
        this.revive()
      }
      return
    }
    this.hp = Math.min(this.hp, CFG.hpMax) // the slider can move under us
    this.sinceHit += dt
    if (this.sinceHit >= CFG.hpRegenDelay && this.hp < CFG.hpMax) {
      this.hp = Math.min(CFG.hpMax, this.hp + CFG.hpRegen * dt)
    }
  }

  /** Take a hit. `from` is where it came from, for the direction indicator. */
  hurt(amount, from, by = null, head = false) {
    if (this.down || !Number.isFinite(amount) || amount <= 0) return
    this.lastBy = by
    this.lastHead = head // was the killing blow a headshot? (the corpse loses its head)
    this.lastFrom = from ? from.clone() : null // which way a corpse is thrown
    this.hp = Math.max(0, this.hp - amount)
    this.taken += amount
    this.sinceHit = 0
    sfx.damage(from, Math.min(1.4, amount / DAMAGE_REF))
    this.onDamage?.(from)
    if (this.hp <= 0) { this.down = true; this.downFor = 0; this.onDown?.(this.lastBy) }
  }

  /** Back on your feet: full pool, cool guns. */
  revive() {
    this.hp = CFG.hpMax
    this.sinceHit = 1e3
    this.down = false
    this.downFor = 0
    this.lives++
    this.taken = 0
    // Dying hands you a cool weapon. Coming back locked out is a punishment for
    // the death you already paid for.
    for (const w of this.weapons) { w.heat = 0; w.locked = false; w.cooldown = 0 }
  }

  // ----------------------------------------------------------------- firing

  /**
   * Where the shot would stop if the trigger went down this instant: the nearer
   * of the first body on the line and the first bit of room. `fire` below and
   * the crosshair in main.js both read THIS, so the marker cannot disagree with
   * the gun about where the bolt ends.
   *
   * `player.host` is deliberately NOT ignored, and that is the whole of the
   * over-the-horizon fix: the rock you are gripping has to be able to stop your
   * own bolt, or standing on a rock and shooting down through your own feet
   * kills whatever is on the far side. The jump probe still ignores it — a
   * launch grazing your own surface has to be allowed to clear it — but a bullet
   * has no such excuse.
   *
   * Why no skin is needed to protect a point-blank grazing shot, which is the
   * thing you would expect to break: the body is seated exactly playerRadius off
   * the nearest point of a CONVEX hull, and a convex body lies entirely behind
   * the supporting plane at that point. So an aim with a non-negative component
   * along the seat normal cannot touch your own rock at ANY range, and one that
   * dips into it by sin(a) cannot be stopped nearer than playerRadius / sin(a).
   * Measured over 40 spawns: 0 of 1600 outward aims stopped on the host; dips of
   * 0.001 to 0.05 never stopped on it inside 2 km; a dip of 0.1 stopped no
   * nearer than 9.00 m, and straight down the normal at 0.90 m — which is the
   * shot at your own feet you actually asked for.
   */
  trace(player, out = _stop) {
    return this.traceRay(this.shotOrigin(player), this.shotDir(player), this.localId, out)
  }

  /**
   * Which bodies `owner`'s shot can hit: live ones, not its own, and not its
   * side's. Friendly fire is off (2026-10-23, Charles): in team mode a shot
   * passes through the shooter's own side as if it were not there, in both
   * body loops (traceRay and _flyRounds). Through rather than stopped, so a friend
   * crossing your line never eats your round or your crosshair. Match puts a
   * `team` on every body in team mode; in a deathmatch there is none, and
   * nothing is skipped.
   */
  _ownerSide(owner) {
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.bodies[i].id === owner) return this.bodies[i].team
    }
    return undefined
  }

  /**
   * The same question for any ray and any shooter: nearest body that is not
   * `owner` or on its side, or nearest bit of room. `max` is how far it looks,
   * for a gun that does not reach as far as CFG.range (the shotgun).
   */
  traceRay(origin, dir, owner, out = _stop, max = CFG.range) {
    const side = this._ownerSide(owner)
    // Nearest body on the line...
    let body = null, bestT = Infinity
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]
      if (!b.alive || b.id === owner || (side != null && b.team === side)) continue
      const d = raySphere(origin, dir, b.player.pos, CFG.playerHitRadius)
      if (d !== null && d < bestT && d <= max) { bestT = d; body = b }
    }

    // ...versus the nearest bit of room. Whichever is closer stops the shot.
    const wall = this.world.sweep(origin, dir, max)
    const wallT = wall ? origin.distanceTo(wall.point) : Infinity

    if (body && bestT < wallT) {
      return { body, head: headHit(origin, dir, body), surface: null, dist: bestT, point: out.copy(origin).addScaledVector(dir, bestT) }
    }
    if (wall) return { body: null, surface: wall, dist: wallT, point: out.copy(wall.point) }
    return { body: null, surface: null, dist: max, point: out.copy(origin).addScaledVector(dir, max) }
  }

  /**
   * THE origin and direction of every shot, hitscan and projectile alike, in
   * one place each. Both are the BODY's, never the camera's.
   *
   * Nothing is ignored, and the reason is the comment above trace(): the body is
   * seated exactly playerRadius off a CONVEX hull, so an outward aim cannot
   * touch the rock you are standing on at any range. That is what closed the
   * shoot-through-your-own-rock exploit, and an AR round launched from here
   * inherits it for free.
   *
   * The DIRECTION now answers to the crosshair, which is pinned to the middle
   * of the screen: main.js casts a ray out of the camera through the centre and
   * hands its stop over as `aimPoint`, and the round flies from the body to
   * THAT point — the standard third-person convergence. The origin stays the
   * body's, so everything above about your own rock still holds. A point that
   * is not well in front of the body (the centre ray found something between
   * the lens and you) falls back to the body's own aim.
   */
  //
  // ZOOMED, the origin is the EYE (`shotFrom`, set by main.js): looking down
  // the optic, a rock lip between the eye and the body used to eat shots at
  // things you could plainly see. From the eye, the round goes exactly where
  // the crosshair is. main.js only sets it when the line from the body up to
  // the eye is clear, so it cannot put a shot's start inside a rock.
  shotOrigin(player) { return this.shotFrom ?? player.pos }
  shotDir(player) {
    const p = this.aimPoint
    if (!p) return player.aimDir
    _conv.copy(p).sub(this.shotOrigin(player))
    const d = _conv.length()
    // Too near, or well off to the side, it is a rock or wall between the lens
    // and the body, not something to aim at. A body is: a point blank shot flies
    // to it, however near, because the body's own aim runs parallel to the
    // camera's and well under it. And the camera sits high and looks steeply
    // down at a body this close, so the line to it is 60 deg or more off that
    // aim. Past 78 deg it is refused all the same, but only inside 2 m: with
    // bodies overlapping and the boom pulled in, the point the crosshair
    // converges on can sit almost over the shooter, and a round sent there goes
    // straight up. Further out an enemy to the side is a target, not an overlap.
    let minD = 2, minDot = 0.5
    if (this.aimBody) { minD = 0.05; minDot = d < 2 ? 0.2 : 0 }
    if (d < minD || _conv.dot(player.aimDir) < d * minDot) return player.aimDir
    return _conv.divideScalar(d)
  }

  /**
   * Pull the trigger. Returns true if a round LEFT — not whether it hit, which
   * the AR genuinely cannot know yet: at 150 m its round is still 0.4 s from the
   * target. Hits arrive through onBodyHit when the round lands (match.js).
   */
  fire(player) {
    const w = this.weapon
    if (!trigger(w)) return false
    if (w.locked) sfx.overheat(false)
    const origin = this.shotOrigin(player), dir = this.shotDir(player)
    // Zoomed, the body is hidden and its pose is no guide: measured, the hidden
    // muzzle wandered from above-left of the eye to a metre below it between
    // runs, and the sniper's streak came in from the top left. main.js hands
    // over a fixed point low and right of the lens instead.
    this.shoot(origin, dir, this.drawFrom ?? player.muzzle(), w, this.localId, false)
    player.kick(w.pellets ? 1.4 : w.hitscan ? 1.2 : w.name === 'PISTOL' ? 0.65 : 0.45)
    this.onFire?.(w, origin, dir)
    return true
  }

  /**
   * A round leaves, whoever fired it. `owner` is the body it cannot hit;
   * `cosmetic` is a shot another client fired and is resolving itself, so here
   * it only has to LOOK right — it stops on what it meets and damages nothing.
   * `muzzle` is only where the drawn streak starts.
   */
  shoot(origin, dir, muzzle, w, owner, cosmetic) {
    const mine = owner === this.localId
    if (muzzle && !(mine && this.drawFrom)) this._flash(muzzle, w)
    if (w.pellets) {
      if (mine) sfx.shotgun()
      else sfx.shotAt?.('SHOTGUN', origin)
      this._blast(origin, dir, muzzle, w, owner, cosmetic)
    } else if (w.hitscan) {
      if (mine) sfx.rifle()
      else sfx.shotAt?.('SNIPER', origin)
      this._snipe(origin, dir, muzzle, w, owner, cosmetic)
    } else {
      // By NAME, not by slot: a remote shot arrives as weaponByName(m.w) and a
      // bot's as its own gun, so all three ends hear and see the same pistol.
      const pistol = w.name === 'PISTOL'
      if (mine) pistol ? sfx.pistol() : sfx.laser()
      else sfx.shotAt?.(pistol ? 'PISTOL' : 'AR', origin)
      this._launchRound(origin, dir, w, owner, cosmetic, mine && this.drawFrom ? muzzle : null)
    }
  }

  /** Hitscan. Instant and exact; what it leaves behind is a streak, not a bolt. */
  _snipe(origin, dir, muzzle, w, owner, cosmetic) {
    const shot = this.traceRay(origin, dir, owner)
    // _streak mutates a scratch vector of its own, so hand it the trace's point
    // and not a shared one: aliasing the two is what made the drawn bolt on a
    // HIT come out the length of the muzzle's distance from the world origin.
    // A body is hit on its sphere and seen hit on its armour (seenAt).
    const end = shot.body ? seenAt(origin, dir, shot.body, _seen) : shot.point
    if (ahead(muzzle, end, dir)) this._streak(muzzle, end)
    if (shot.body) {
      this.fx?.spray(end, dir, 1.6)
      this.onBodyImpact?.(shot.body, dir)
      if (!cosmetic) this.onBodyHit?.(owner, shot.body, w.playerDamage * (shot.head ? CFG.headshotMult : 1), w, shot.point, shot.head)
    } else {
      // It chips whatever it lands on. The sniper's impact gets a sound because
      // it fires at most once a second; the AR's does not — eight of those a
      // second is a rattle, and the shot going off is already the sound of it.
      this._pop(shot.point, 0.4)
      sfx.pop(shot.point, 0.4)
    }
  }

  /**
   * The shotgun: ten rays in the fixed pattern, rolled by one angle, each as
   * far as shotgunFar and no further. A pellet's damage is a flat shotgunPelletDamage
   * x zone x range falloff, and the pellets that meet one body are SUMMED into
   * one onBodyHit, one spray and one impact, so the wire and the hit tick see a
   * blast as one event. The zone is upper (chest or head, no head bonus) or limb.
   */
  _blast(origin, dir, muzzle, w, owner, cosmetic) {
    // One basis for the blast: the pattern lives in the plane across `dir`.
    _bu.set(0, 1, 0).cross(dir)
    if (_bu.lengthSq() < 1e-6) _bu.set(1, 0, 0).cross(dir) // looking straight up or down
    _bu.normalize()
    _bv.copy(dir).cross(_bu)
    const spread = Math.tan(CFG.shotgunSpread * Math.PI / 180)
    const far = CFG.shotgunFar, near = CFG.shotgunNear
    const roll = Math.random() * Math.PI * 2, cr = Math.cos(roll), sr = Math.sin(roll)
    // Zoomed, the muzzle is one point beside the lens, so ten streaks leaving it
    // add up to a white bar across the view. Start each a few metres down its
    // own line instead and they read as ten thin lines closing on the crosshair.
    const zoomed = owner === this.localId && this.drawFrom
    let n = 0, popped = false
    for (let i = 0; i < PELLETS; i++) {
      const x = (PAT_X[i] * cr - PAT_Y[i] * sr) * spread
      const y = (PAT_X[i] * sr + PAT_Y[i] * cr) * spread
      _pd.copy(dir).addScaledVector(_bu, x).addScaledVector(_bv, y).normalize()
      const shot = this.traceRay(origin, _pd, owner, _pt, far)
      // A body is hit on its sphere and seen hit on its armour (seenAt).
      const end = shot.body ? seenAt(origin, _pd, shot.body, _seen) : shot.point
      if (zoomed && ahead(muzzle, end, _pd)) {
        _ps.copy(end).sub(muzzle)
        _ps.multiplyScalar(Math.min(0.5, 4 / Math.max(1e-6, _ps.length()))).add(muzzle)
        this._streak(_ps, end, PELLET_LOOK)
      } else if (ahead(muzzle, end, _pd)) this._streak(muzzle, end, PELLET_LOOK)
      if (!shot.body) {
        if (shot.surface) {
          this._pop(shot.point, 0.4)
          if (!popped) { sfx.pop(shot.point, 0.4); popped = true } // one a blast, not ten
        }
        continue
      }
      const upper = shot.head || chestHit(origin, _pd, shot.body)
      const fall = Math.max(0, Math.min(1, (far - shot.dist) / Math.max(1e-6, far - near)))
      const dmg = w.playerDamage * (upper ? 1 : CFG.shotgunLimb) * fall
      let k = 0
      while (k < n && _sBody[k] !== shot.body) k++
      if (k === n) {
        n++
        _sBody[k] = shot.body; _sTot[k] = 0; _sHead[k] = 0; _sN[k] = 0
        _sAt[k].copy(shot.point)
        _sSeen[k].copy(end); _sUp[k] = upper ? 1 : 0
      } else if (upper && !_sUp[k]) { _sSeen[k].copy(end); _sUp[k] = 1 } // the spray on the chest or head, if any pellet found it
      _sTot[k] += dmg
      _sN[k]++
      if (shot.head) _sHead[k]++
    }
    for (let k = 0; k < n; k++) {
      const body = _sBody[k]
      _sBody[k] = null // do not keep a dead body alive through the scratch
      this.fx?.spray(_sSeen[k], dir, 1.6)
      this.onBodyImpact?.(body, dir)
      // The head comes off only if most of the pellets that landed went through it.
      // Whole damage: health goes over the wire rounded, and predictHit subtracts exactly.
      const dmg = Math.round(_sTot[k])
      if (!cosmetic && dmg > 0) this.onBodyHit?.(owner, body, dmg, w, _sAt[k], _sHead[k] * 2 > _sN[k])
    }
  }

  // -------------------------------------------------------- the AR's rounds

  _buildRounds() {
    // A head AND a trail, and the trail is the half that matters — a 0.4 m dot
    // moving 6 m per frame is a flickering pixel, while a streak dragged behind
    // it is what the eye reads as one object travelling.
    // A slug, not a ball (2026-10-01): a 0.26 m sphere in a 2.6 m glow read as
    // a plasma orb. A short bright cylinder laid along the flight line, blunt
    // nose forward, reads as a round — and +Y is the nose, so the whole mesh is
    // turned onto the direction and the trail hangs off it in local space.
    // Slimmed 2026-10-08 (playtest: "too poofy ... they block out a lot of the
    // actual hit visualization"): a thinner slug, a fainter trail, a smaller
    // and dimmer halo.
    //
    // No halo at all since 2026-10-23 (Charles: "remove the glow at the tracer
    // tip"). The 0.8 m additive sprite at the head was the glob: bloom took it
    // up to a soft ball a metre and more across, so a round read as an orb with
    // a thread behind it rather than as one streak. It was there to carry the
    // round past 150 m, where the slug is under a pixel; the trail carries it
    // now, and a crisp line you lose at the far wall beats a blob you see
    // everywhere.
    const head = new THREE.CylinderGeometry(0.025, 0.05, 0.95, 6, 1)
    head.translate(0, -0.475, 0) // pivot at the nose
    const tail = new THREE.CylinderGeometry(0.045, 0.004, 1, 6, 1, true)
    tail.translate(0, -0.5, 0)  // pivot at the HEAD, body hanging back along -Y
    // The pistol's round (2026-10-23): it used to BE this one, so at a glance a
    // pistol was a slow AR. Its own shape and its own heat instead — half the
    // length and twice the girth, a stubby slug with a short fat
    // orange-hot trail where the AR's is a long thin cyan needle. Orange and
    // not amber: amber is a team. Same pool, same flight: _launchRound swaps
    // the geometry and the colours on the way out.
    // Slimmed the same day: end-on through the 1.4x sight, a 0.22 m white-hot
    // nose bloomed into exactly the ball the AR had just lost.
    const pHead = new THREE.CylinderGeometry(0.045, 0.075, 0.5, 8, 1)
    pHead.translate(0, -0.25, 0)
    const pTail = new THREE.CylinderGeometry(0.075, 0.008, 1, 8, 1, true)
    pTail.translate(0, -0.5, 0)
    const mat = (color, opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, fog: false,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
    this.roundLooks = {
      AR: { head, tail, headMat: mat(0xe8fcff, 1), tailMat: mat(BEAM, 0.5), len: () => CFG.arTrail },
      PISTOL: { head: pHead, tail: pTail, headMat: mat(0xffe2b8, 1), tailMat: mat(0xff6a1e, 0.75), len: () => CFG.pistolTrail },
    }
    this.rounds = []
    // 96, not 28: eight shooters at ten rounds a second, each round up to half
    // a second in the air, is forty live at once before anyone is trying.
    // Share the 4 static materials across all 96 slots instead of creating 192.
    const arLook = this.roundLooks.AR
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(head, arLook.headMat)
      const trail = new THREE.Mesh(tail, arLook.tailMat)
      trail.frustumCulled = false // rescaled every frame; culling misjudges it
      m.add(trail)
      m.visible = false
      this.scene.add(m)
      this.rounds.push({
        mesh: m, trail, pos: new THREE.Vector3(), dir: new THREE.Vector3(),
        flown: 0, live: false, w: null, owner: null, cosmetic: false, look: null,
        lead: new THREE.Vector3(), drawDir: new THREE.Vector3(), conv: 0,
      })
    }
    this.nextRound = 0
  }

  /**
   * `from`, when given, is where the round is DRAWN from (zoomed, your own
   * shot: Combat.drawFrom). Zoomed, a round leaves the eye straight down the
   * view, so its trail is end-on and the slug under a pixel — measured,
   * nothing on screen at all. So the drawn round starts low and right of the
   * lens and closes on the true line over its first `conv` metres: the
   * crosshair point, or CONVERGE m out if that is further. A streak that comes
   * in from the gun's side and meets what you are aiming at. Only the
   * drawing moves. r.pos, the sweep and every hit stay on the true ray.
   */
  _launchRound(origin, dir, w, owner, cosmetic, from = null) {
    const r = this.rounds[this.nextRound = (this.nextRound + 1) % this.rounds.length]
    r.dir.copy(dir)
    r.pos.copy(origin)
    // Drawn at the true ray and not offset to the hand, unlike the old beam.
    // A beam was a static line and you could see where it started, so starting
    // it at the navel read as a bug. The claim used to be that a round is 6 m
    // downrange on its first drawn frame — it is not: fire() runs AFTER
    // update(), so a fresh round rendered once AT the navel, a white flash on
    // the body every shot. Hidden until its first flight step instead.
    r.flown = 0
    r.w = w
    r.owner = owner
    r.cosmetic = cosmetic
    r.live = true
    const look = r.look = this.roundLooks[w.name] ?? this.roundLooks.AR
    r.mesh.geometry = look.head
    r.trail.geometry = look.tail
    r.mesh.material = look.headMat
    r.trail.material = look.tailMat
    r.conv = 0
    if (from) {
      r.lead.copy(from).sub(origin)
      const aim = this.aimPoint ? this.aimPoint.distanceTo(origin) : CONVERGE
      r.conv = Math.max(8, Math.min(CONVERGE, aim))
      // The drawn line: from `from` to the point conv down the true one.
      r.drawDir.copy(r.dir).multiplyScalar(r.conv).sub(r.lead).normalize()
    }
    r.mesh.position.copy(r.pos)
    r.mesh.visible = false
    r.mesh.quaternion.setFromUnitVectors(_up, r.conv ? r.drawDir : r.dir)
    r.trail.scale.set(1, 0.01, 1)
  }

  /**
   * BOTH hits along this frame's segment, nearer one wins. Getting that order
   * wrong is how a round passes through the rock something is hiding behind and
   * kills it anyway.
   *
   * The wall sweep ignores nothing, exactly as the hitscan ignores nothing.
   */
  _flyRounds(dt) {
    const step = CFG.arBoltSpeed * dt
    for (const r of this.rounds) {
      if (!r.live) continue

      let bestT = Infinity, body = null
      const side = this._ownerSide(r.owner)
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i]
        if (!b.alive || b.id === r.owner || (side != null && b.team === side)) continue
        const d = raySphere(r.pos, r.dir, b.player.pos, CFG.playerHitRadius)
        if (d !== null && d <= step && d < bestT) { bestT = d; body = b }
      }
      const wall = this.world.sweep(r.pos, r.dir, step)
      const wallT = wall ? r.pos.distanceTo(wall.point) : Infinity

      if (body && bestT <= wallT) {
        _hitAt.copy(r.pos).addScaledVector(r.dir, bestT)
        this.fx?.spray(seenAt(r.pos, r.dir, body, _seen), r.dir, 1)
        this.onBodyImpact?.(body, r.dir)
        const head = headHit(r.pos, r.dir, body)
        const dmg = r.w.playerDamage * (head ? CFG.headshotMult : 1)
        if (!r.cosmetic) this.onBodyHit?.(r.owner, body, dmg, r.w, _hitAt, head)
        this._kill(r)
        continue
      }
      if (wallT <= step) {
        this._pop(wall.point, 0.4)   // visual only — see _snipe
        this._kill(r)
        continue
      }

      r.pos.addScaledVector(r.dir, step)
      r.flown += step
      r.mesh.position.copy(r.pos)
      if (r.conv) {
        if (r.flown < r.conv) r.mesh.position.addScaledVector(r.lead, 1 - r.flown / r.conv)
        else { r.conv = 0; r.mesh.quaternion.setFromUnitVectors(_up, r.dir) }
      }
      r.mesh.visible = true
      // The trail cannot be longer than the round has flown, or a point-blank
      // shot draws a streak out of the back of your own head.
      r.trail.scale.y = r.conv ? this._zoomTrail(r) : Math.min(r.look.len(), r.flown)
      if (r.flown >= CFG.arBoltRange) this._kill(r)
    }
  }

  _kill(r) {
    r.live = false
    r.mesh.visible = false
  }

  /**
   * A zoomed round's trail while it closes on the line. It stops 1.5 m short
   * of the lens: that last stretch is where perspective turns a hairline into
   * a bar across the bottom of the view. And it is at least 6 m, because the
   * pistol's 3.5 m, nearly end-on, came out a 20 px dash under a bright dot.
   */
  _zoomTrail(r) {
    return Math.max(0.5, Math.min(Math.max(r.look.len(), 6), r.flown - 1.5))
  }

  // --------------------------------------------------- the sniper's streak

  _buildBeams() {
    // A pool: firing allocates nothing, so a long burst can't stutter.
    // Tapered the "wrong" way on purpose: 0.045 at the muzzle, 0.14 at the far
    // end. Perspective already makes the near end wide and the far end vanish,
    // and a taper that AGREES with it turns the streak into a cone aimed at your
    // own face — that was the first cut and it reads as a blade, not a shot.
    // Widening with distance partly cancels perspective and leaves something
    // nearer a line of even thickness, which is the only thing "thin streak" can
    // mean on a screen. It cannot cancel it exactly — that would need the radius
    // to track the range, and the range changes every shot.
    //
    // The far radius is a floor set by pixels, not by taste: measured at 110 m,
    // 0.075 m came out under half a pixel wide and the lingering thread was
    // simply invisible, alpha regardless. A line under about a pixel is not a
    // faint line, it is no line.
    const geo = new THREE.CylinderGeometry(0.14, 0.045, 1, 6, 1, true)
    geo.translate(0, 0.5, 0) // pivot at the base so scale.y is length
    // 64: the sniper's streak is one, a blast is ten, and four shotguns firing
    // together must not recycle a streak that is still lit.
    this.beams = []
    for (let i = 0; i < 64; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: BEAM, transparent: true, opacity: 0, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.visible = false
      this.scene.add(m)
      this.beams.push({ mesh: m, life: 0, look: null })
    }
    this.nextBeam = 0
  }

  /** `look`, if given, is a short thin streak (PELLET_LOOK); the sniper's is the default. */
  _streak(from, to, look = null) {
    const b = this.beams[this.nextBeam = (this.nextBeam + 1) % this.beams.length]
    // Leaves the hand, not the navel — the shot is computed from the body
    // centre, so the two are a few degrees apart at close range. That reads as
    // a gun being held rather than as an error. It matters more here than it
    // ever did for a travelling round: a streak is a static line and you can
    // see exactly where it starts.
    b.mesh.position.copy(from)
    b.mesh.quaternion.setFromUnitVectors(_up, _mid.copy(to).sub(from).normalize())
    const w = look ? look.width : 0.6
    b.mesh.scale.set(w, from.distanceTo(to), w)
    b.mesh.visible = true
    b.look = look
    b.mesh.material.color.setHex(look ? look.color : BEAM)
    b.life = look ? look.life : CFG.beamLife + CFG.sniperLinger
    // Opacity set HERE as well as in _fadeBeams, and this is not redundant: the
    // loop runs update() BEFORE fire(), so the fade never sees a streak on the
    // frame it was born and the brightest frame of the whole effect rendered at
    // whatever alpha the pool slot was left at — which for a fresh one is 0.
    // Measured: the first frame of every sniper shot was invisible.
    b.mesh.material.opacity = look ? look.alpha : 0.6
  }

  // ------------------------------------------------------------------- pops

  _buildPops() {
    const geo = new THREE.SphereGeometry(1, 12, 8)
    this.pops = []
    // 32, not 6: the AR chips a wall eight times a second and each impact wants
    // its own flash, and a shotgun blast chips ten at once, so a short ring
    // buffer eats its own tail mid-burst.
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xfff1dc, transparent: true, opacity: 0, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.visible = false
      this.scene.add(m)
      this.pops.push({ mesh: m, life: 0, size: 1 })
    }
    this.nextPop = 0
  }

  /**
   * A round chipping rock or plating: a spit of sparks and a white-hot
   * pinprick for a twentieth of a second. It was a pink ball that cut into
   * the rock face it hit and read as a flat pink disc on the stone
   * (2026-11-16, the trailer).
   */
  _pop(at, size) {
    const p = this.pops[this.nextPop = (this.nextPop + 1) % this.pops.length]
    p.mesh.position.copy(at)
    p.mesh.visible = true
    p.size = size
    p.life = POP_LIFE
    this.fx?.chip(at, size)
  }

  _fadePops(dt) {
    for (const p of this.pops) {
      if (p.life <= 0) continue
      p.life -= dt
      const k = Math.max(0, p.life / POP_LIFE)
      p.mesh.scale.setScalar(0.03 + 0.14 * p.size * k)
      p.mesh.material.opacity = k * k
      if (p.life <= 0) p.mesh.visible = false
    }
  }

  _buildFlashes() {
    const N = 64
    const c = document.createElement('canvas')
    c.width = c.height = N
    const g = c.getContext('2d')
    const r = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
    r.addColorStop(0, 'rgba(255,255,255,1)')
    r.addColorStop(0.22, 'rgba(255,245,220,0.85)')
    r.addColorStop(0.55, 'rgba(130,220,255,0.28)')
    r.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = r
    g.fillRect(0, 0, N, N)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.userData.shared = true
    this.flashes = []
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: 0xffffff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
      }))
      sp.visible = false
      this.scene.add(sp)
      this.flashes.push({ sp, life: 0, max: 0.045, size: 0.5 })
    }
    this.nextFlash = 0
  }

  _flash(at, w) {
    const f = this.flashes[this.nextFlash = (this.nextFlash + 1) % this.flashes.length]
    f.sp.position.copy(at)
    f.sp.visible = true
    f.sp.material.rotation = Math.random() * Math.PI * 2
    const warm = w.pellets || w.name === 'PISTOL'
    f.sp.material.color.setHex(warm ? 0xffdfa8 : 0xbcf6ff).multiplyScalar(1.8)
    f.size = w.pellets ? 0.85 : w.hitscan ? 0.72 : w.name === 'PISTOL' ? 0.38 : 0.48
    f.life = f.max = w.pellets ? 0.055 : 0.042
    f.sp.scale.setScalar(f.size)
    f.sp.material.opacity = 1
  }

  _fadeFlashes(dt) {
    for (const f of this.flashes) {
      if (f.life <= 0) continue
      f.life -= dt
      const k = Math.max(0, f.life / f.max)
      f.sp.material.opacity = k * k
      f.sp.scale.setScalar(f.size * (0.45 + 0.55 * k))
      if (f.life <= 0) f.sp.visible = false
    }
  }

  /**
   * Two stages, and this is the whole of the sniper's visual language. A ray has
   * no travel to watch, so what has to read is that a line WAS there: a bright
   * fat core for beamLife, then a thin thread hanging on for sniperLinger while
   * it goes out. Against the AR's moving head-and-trail the two are one glance
   * apart — one of them is somewhere, the other was everywhere at once.
   *
   * x/z only. scale.y is the streak's LENGTH and touching it would walk the far
   * end back toward the muzzle as it faded, which reads as a retracting rod.
   */
  _fadeBeams(dt) {
    const linger = Math.max(0.001, CFG.sniperLinger)
    for (const b of this.beams) {
      if (b.life <= 0) continue
      b.life -= dt
      if (b.look) {
        // A pellet's streak just dims out at its own width.
        b.mesh.material.opacity = b.look.alpha * Math.max(0, b.life / b.look.life)
        if (b.life <= 0) b.mesh.visible = false
        continue
      }
      const hot = Math.min(1, Math.max(0, (b.life - linger) / Math.max(0.001, CFG.beamLife)))
      const thread = Math.min(1, Math.max(0, b.life / linger))
      // Dimmer and thinner since 2026-10-08, same two stages.
      b.mesh.material.opacity = 0.2 * thread + 0.4 * hot
      b.mesh.scale.x = b.mesh.scale.z = 0.45 + 0.25 * hot
      if (b.life <= 0) b.mesh.visible = false
    }
  }
}

/**
 * Does the ray pass through this body's head? The head bone when there is a
 * rig, otherwise where a head would sit on the block figure: 0.65 m up the
 * body. Bone positions are the last rendered frame's, 16 ms old, which is
 * nothing against a 0.3 m sphere.
 */
function headHit(origin, dir, body) {
  return raySphere(origin, dir, headOf(body, _head), CFG.headRadius) !== null
}
function headOf(body, out) {
  const p = body.player
  const bone = p.model?.bones?.head
  if (bone) return bone.getWorldPosition(out).addScaledVector(_hup.set(0, 1, 0).applyQuaternion(p.orient), 0.1)
  return out.copy(p.pos).addScaledVector(_hup.set(0, 1, 0).applyQuaternion(p.orient), 0.65)
}

/**
 * Does the ray pass through the chest? The spine2 bone, or 0.3 m up the body
 * when there is no rig. With headHit this is the shotgun's "upper body".
 */
function chestHit(origin, dir, body) {
  return raySphere(origin, dir, chestOf(body, _chest), CFG.shotgunUpperRadius) !== null
}
function chestOf(body, out) {
  const p = body.player
  const bone = p.model?.bones?.spine2
  if (bone) return bone.getWorldPosition(out)
  return out.copy(p.pos).addScaledVector(_hup.set(0, 1, 0).applyQuaternion(p.orient), 0.3)
}

/**
 * Where a round that hit `body` is SEEN to land: where its line enters the
 * chest or the head (the shotgun's upper body), the nearer, or, missing both
 * (a limb, or a graze of the hit sphere), where it passes nearest the body's
 * centre. Hits are still decided on the hit sphere (playerHitRadius, 1.1 m),
 * a generous ball for aiming, but its front is most of a metre short of the
 * armour: the blood and sparks drawn there hung in the air, and inside 2 m it
 * is behind the shooter's own muzzle, so the streak ran back out of the
 * barrel (2026-12-08, the trailer's slow-motion blast).
 */
function seenAt(origin, dir, body, out) {
  let t = raySphere(origin, dir, chestOf(body, _chest), CFG.shotgunUpperRadius)
  const h = raySphere(origin, dir, headOf(body, _head), CFG.headRadius)
  if (h !== null && (t === null || h < t)) t = h
  if (t === null) t = Math.max(0, _ah.copy(body.player.pos).sub(origin).dot(dir))
  return out.copy(origin).addScaledVector(dir, t)
}

/** Is `to` ahead of the muzzle along the shot? Point blank, the gun reaches past where the round lands. */
function ahead(muzzle, to, dir) {
  return _ah.subVectors(to, muzzle).dot(dir) > 0
}

/** Distance along the ray to the near surface of a sphere, or null. */
function raySphere(origin, dir, centre, radius) {
  _oc.copy(centre).sub(origin)
  const r2 = radius * radius
  const oc2 = _oc.lengthSq()
  if (oc2 <= r2) return 0 // inside the sphere: hit at zero range
  const tca = _oc.dot(dir)
  if (tca < 0) return null
  const d2 = oc2 - tca * tca
  if (d2 > r2) return null
  const t = tca - Math.sqrt(r2 - d2)
  return t < 0 ? 0 : t
}
