import * as THREE from 'three'
import { CFG } from './config.js'
import { sfx } from './audio.js'
import { randomDir } from './rng.js'

// Warm pink is the one hue nothing else in the room uses, so a target never
// gets lost against the cyan plating or the grey rock.
const HOT = new THREE.Color(0xff3d6e)
const BEAM = 0xa8f6ff

const _oc = new THREE.Vector3()
const _mid = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _los = new THREE.Vector3()   // drone -> you. Kept off _oc: raySphere owns that
const _bp = new THREE.Vector3()
const _stop = new THREE.Vector3()  // where a shot ends. Kept off _mid: _streak owns that
const _conv = new THREE.Vector3()  // body -> crosshair point, see shotDir
const _head = new THREE.Vector3()  // a body's head, for headshots
const _hup = new THREE.Vector3()
const _hitAt = new THREE.Vector3() // where an AR round connected. Off _stop: trace owns that
// m over which a zoomed round's drawing closes on its true line (_launchRound).
// Long enough that the streak comes in at an angle you can see, short enough
// that it is on the line before anything at fighting range.
const CONVERGE = 40
const WHITE = new THREE.Color(0xffffff)
// How long a drone stays white after a round that did not kill it. Not a CFG
// dial: it is the frame budget of a flinch, not a thing to argue about.
const HIT_FLASH = 0.13

/**
 * Soft radial dot. Billboarded and additive, so a target reads at any range.
 * Parameterised because a sprite's `color` MULTIPLIES the texture: tinting the
 * pink one cyan gives you grey, which is how you lose a cyan round's halo.
 */
function glowTexture(mid = '255,140,180', edge = '255,60,110') {
  const N = 128
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.25, 'rgba(' + mid + ',0.75)')
  g.addColorStop(1, 'rgba(' + edge + ',0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, N, N)
  return new THREE.CanvasTexture(c)
}

/**
 * Three guns that differ in KIND, not in a damage number.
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
    get damage() { return CFG.arDamage },
    get heatRate() { return CFG.arHeat },
    get coolRate() { return CFG.arCool },
    get coolDelay() { return CFG.arCoolDelay },
    get playerDamage() { return CFG.arPlayerDamage },
    get zoom() { return CFG.adsZoomAR },
  },
  SNIPER: {
    hitscan: true,
    get interval() { return CFG.sniperInterval },
    get damage() { return CFG.sniperDamage },
    get heatRate() { return CFG.sniperHeat },
    get coolRate() { return CFG.sniperCool },
    get coolDelay() { return CFG.sniperCoolDelay },
    get playerDamage() { return CFG.sniperPlayerDamage },
    get zoom() { return CFG.adsZoomSniper },
  },
  PISTOL: {
    hitscan: false,
    get interval() { return CFG.pistolInterval },
    get damage() { return CFG.pistolDamage },
    get heatRate() { return CFG.pistolHeat },
    get coolRate() { return CFG.pistolCool },
    get coolDelay() { return CFG.pistolCoolDelay },
    get playerDamage() { return CFG.pistolPlayerDamage },
    get zoom() { return CFG.adsZoomPistol },
  },
}

/**
 * The wire order. A snapshot's `w` is an index into THIS, never into somebody's
 * own pair: since classes (2026-10-23) slot 0 is the AR for one player and the
 * sniper for the next, so a per-class index means a different gun on each end.
 * AR and SNIPER keep the 0 and 1 they always had.
 */
export const WEAPON_NAMES = ['AR', 'SNIPER', 'PISTOL']

/**
 * Two classes, pinned 2026-10-08 and decided by Charles: nobody carries both
 * mains. Assault is the AR, Marksman the sniper, and both have the pistol on 2.
 */
export const CLASSES = {
  assault: { label: 'ASSAULT', main: 'AR' },
  marksman: { label: 'MARKSMAN', main: 'SNIPER' },
}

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
    this.targets = []
    this.shots = 0
    this.hits = 0      // rounds that CONNECTED, not drones killed. They stopped
                       // being one number the moment a drone got a health pool:
                       // the sniper kills in one, the AR needs three
    this.kills = 0
    this.onHit = null  // fn(killed). A callback and not fire()'s return value,
                       // because an AR round lands up to 0.7 s AFTER the trigger
                       // and the flash belongs to the landing
    this.onWeapon = null   // fn(weapon) — main.js redraws the HUD off this
    this._buildWeapons()

    // Every BODY a shot can hit that is not a drone: you, other people, bots.
    // Entries are { id, player, alive } and main.js / match.js own the list.
    // A shot skips its own owner's entry, so the local player can be in here
    // and still not shoot itself. Empty in solo, so solo is unchanged.
    this.bodies = []
    this.localId = 'me'
    this.aimPoint = null   // where the centre of the screen points; main.js sets it
    this.shotFrom = null   // zoomed: the eye, which shots then leave from (shotOrigin)
    this.drawFrom = null   // zoomed: where your own shot is DRAWN from (fire, _launchRound)
    this.fx = null         // fx.js: sprays and corpses; main.js sets it
    this.onBodyImpact = null // fn(body, dir): any round landing on a body, cosmetic or not
    this.lastBy = null     // who last hurt you, for the kill credit
    this.onFire = null     // fn(weapon, origin, dir) — a round of OURS left
    this.onBodyHit = null  // fn(ownerId, body, damage, weapon, at) — someone's
                           // round hit a body; match.js routes the damage

    this.clock = 0

    // --- your health ---------------------------------------------------
    // Normal regenerating health (BACKLOG.md, reversed 2026-09-28): hit
    // anywhere, you take damage, and it winds back up once you have been left
    // alone for hpRegenDelay. It lives HERE rather than on the player because
    // player.js belongs to someone else this pass; nothing about it needs to.
    this.hp = CFG.hpMax
    this.sinceHit = 1e3    // big, so a fresh session isn't mid-regen
    this.down = false
    this.downFor = 0
    this.taken = 0         // total damage this life, for the HUD/tests
    this.onDamage = null   // fn(fromWorldPos) — main.js draws flash + direction
    this.onRespawn = null  // fn() — main.js owns player.spawn, Combat does not
    // Off for the suites that fly the player through walls for 900 frames at a
    // time: they were written against passive drones and a death mid-run moves
    // the body out from under them.
    this.returnFire = true

    // Launch and landing are fired from HERE, off player.mode, rather than from
    // player.js — which belongs to another pass — and the transition is all we
    // need: combat.update runs after player.update, so mode is already current.
    this._mode = null

    this._buildTargets()
    this._buildBeams()
    this._buildPops()
    this._buildBolts()
    this._buildRounds()
    this._buildTells()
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
   * Change class: fresh guns, cold, main drawn. Solo calls it the moment you
   * pick; a room calls it at your next spawn (main.js), so a pick mid-fight
   * cannot swap the gun out of your hands.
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

  // ---------------------------------------------------------------- targets

  _buildTargets() {
    const core = new THREE.OctahedronGeometry(CFG.targetRadius, 0)
    this.glow = glowTexture() // shared with the bolts
    for (let i = 0; i < CFG.targetCount; i++) {
      const mesh = new THREE.Mesh(core, new THREE.MeshStandardMaterial({
        color: 0x2a0a14, emissive: new THREE.Color(HOT), emissiveIntensity: 2.2,
        roughness: 0.4, metalness: 0.3, flatShading: true,
      }))
      mesh.add(new THREE.LineSegments(
        new THREE.EdgesGeometry(core),
        new THREE.LineBasicMaterial({ color: 0xffd9e4, fog: false })
      ))

      // A solid octahedron is a few pixels across the room. The halo is what
      // you actually spot from 100 m; the body is what you aim at up close.
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glow, color: HOT.clone(), transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }))
      halo.scale.setScalar(CFG.targetRadius * 4.5)
      mesh.add(halo)
      const t = {
        mesh,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        dead: 0,    // seconds left before it comes back
        charge: 0,  // >0 = winding up a shot; the tell is drawn off this
        reload: 0,  // seconds until it may wind up again
        hp: CFG.targetHp,
        flash: 0,   // s of white left on a hit that did NOT kill it
      }
      this._respawn(t, true)
      this.scene.add(mesh)
      this.targets.push(t)
    }
  }

  _respawn(t, fresh = false) {
    // The world's PLAY stream, not its build stream — a drone respawning must
    // never touch numbers the room was made from (see World's constructor).
    const rng = this.world.play
    // A comeback lands in a shell round the player (droneSpawnMin..Max), not
    // anywhere in the cube: uniform over 264 m, most of them reappeared behind
    // rock or past the fog and the room read as a field that was emptying out.
    // The very first placement at boot is uniform — there is no player yet.
    const near = !fresh && this._player
    const p = new THREE.Vector3()
    // 12 m off the walls. Corner's arms are only 28 m across, and 12 left them
    // a 4 m core: two thirds of the drones came up in the junction. There it
    // is a quarter of an arm's width, which leaves them the middle half.
    const M = CFG.room === 'corner' ? CFG.armHalf / 2 : 12
    // Keep them out of the rocks at spawn; they'll bounce off after that.
    for (let tries = 0; tries < 60; tries++) {
      if (near) {
        const lo = CFG.droneSpawnMin, hi = Math.max(lo + 1, CFG.droneSpawnMax)
        randomDir(rng, p).multiplyScalar(lo + rng() * (hi - lo)).add(this._player.pos)
        if (!this.world.inside(p, M)) continue
      } else {
        p.copy(this.world.randomInside(rng, M))
      }
      if (this.world.stars.some(s => p.distanceTo(s.position) < s.userData.radius + 8)) continue
      t.mesh.position.copy(p)
      break
    }
    t.warp = fresh ? 0 : CFG.droneWarp
    if (t.warp > 0) {
      t.mesh.scale.setScalar(0.05)
      this._pop(t.mesh.position, 1.3)
      sfx.warpIn?.(t.mesh.position)
    } else {
      t.mesh.scale.setScalar(1)
    }
    randomDir(rng, t.vel).multiplyScalar(CFG.targetSpeed * (0.6 + rng() * 0.8))
    t.spin.set(rand(rng, 1.4), rand(rng, 1.4), rand(rng, 1.4))
    t.mesh.visible = true
    t.dead = 0
    t.charge = 0
    t.hp = CFG.targetHp
    t.flash = 0
    sfx.cancel(t)   // it may have died mid-wind-up; the tone must not outlive it
    // A drone that pops back in your face and fires the same frame is a hit you
    // could not have read. Give every fresh one most of a reload of grace.
    t.reload = CFG.droneReload * (0.6 + rng() * 0.7)
  }

  /** Drones still flying. */
  get dronesLeft() { return this.targets.filter(t => t.dead <= 0).length }

  /** The range is cleared and not empty-by-design (rooms run with none). */
  get cleared() { return this.targets.length > 0 && this.dronesLeft === 0 }

  /** A fresh wave: every dead drone warps back in round the player. */
  newWave() {
    for (const t of this.targets) if (t.dead > 0) this._respawn(t)
  }

  update(dt, player = null) {
    for (const t of this.targets) {
      if (t.dead > 0) {
        if (CFG.droneRespawn && (t.dead -= dt) <= 0) this._respawn(t)
        continue
      }

      // Growing in: a fresh drone swells from a point over droneWarp with a
      // little overshoot, and cannot wind up a shot until it is whole.
      if (t.warp > 0) {
        t.warp = Math.max(0, t.warp - dt)
        const k = 1 - t.warp / Math.max(0.01, CFG.droneWarp)
        const s = t.warp > 0 ? 1 + 0.25 * Math.sin(k * Math.PI) - (1 - k) * (1 - k) : 1
        t.mesh.scale.setScalar(Math.max(0.05, s))
        t.reload = Math.max(t.reload, 0.3)
      }

      const p = t.mesh.position
      p.addScaledVector(t.vel, dt)

      // Walls.
      this.world.keepInside(p, t.vel, CFG.targetRadius)

      // Rocks, as spheres. Loose — they turn a little early — but it costs one
      // distance check per rock and never lets a target sink into geometry.
      for (const s of this.world.stars) {
        const clear = s.userData.radius + CFG.targetRadius + 1
        _oc.copy(p).sub(s.position)
        const d = _oc.length()
        if (d >= clear || d < 1e-4) continue
        _oc.divideScalar(d)
        p.copy(s.position).addScaledVector(_oc, clear)
        if (t.vel.dot(_oc) < 0) t.vel.reflect(_oc) // already leaving? leave it alone
      }

      t.mesh.rotation.x += t.spin.x * dt
      t.mesh.rotation.y += t.spin.y * dt
      t.mesh.rotation.z += t.spin.z * dt
    }

    // Slow pulse on every halo — movement in the corner of your eye is how
    // you notice one drifting behind you.
    this.clock += dt
    const pulse = 0.75 + 0.25 * Math.sin(this.clock * 2.4)
    for (const t of this.targets) {
      t.mesh.children[1].material.opacity = pulse
      if (t.flash > 0) t.flash = Math.max(0, t.flash - dt)
    }

    this._cool(dt)
    this._fadeBeams(dt)
    this._flyRounds(dt)
    this._fadePops(dt)

    // Return fire runs after the drift, so a drone's line of sight is tested
    // from where it actually is this frame.
    if (player) {
      this._player = player
      sfx.tick()   // listener rides the camera; master follows the sliders live
      const m = player.mode
      if (this._mode !== m) {
        // vel is set once at launch and never changes, so it reads the same at
        // both ends of the jump — which is what gives the landing its weight.
        if (m === 'flying') { sfx.launch(player.vel.length()); sfx.hup?.() }
        else if (this._mode === 'flying' && m === 'attached') sfx.land(player.vel.length())
        this._mode = m
      }
      this._health(dt)
      this._aimDrones(dt, player)
      this._flyBolts(dt, player)
      this._drawTells(player)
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
    if (this.down) return
    this.lastBy = by
    this.lastHead = head // was the killing blow a headshot? (the corpse loses its head)
    this.lastFrom = from ? from.clone() : null // which way a corpse is thrown
    this.hp = Math.max(0, this.hp - amount)
    this.taken += amount
    this.sinceHit = 0
    sfx.damage(from, Math.min(1.4, amount / Math.max(1, CFG.droneDamage)))
    this.onDamage?.(from)
    if (this.hp <= 0) { this.down = true; this.downFor = 0; this.onDown?.(this.lastBy) }
  }

  /** Back on your feet: full pool, and nothing still in the air aimed at you. */
  revive() {
    this.hp = CFG.hpMax
    this.sinceHit = 1e3
    this.down = false
    this.downFor = 0
    this.taken = 0
    // THE gotcha: a bolt already flying was aimed at the corpse, and without
    // this it arrives at the new body the frame after it respawns.
    for (const b of this.bolts) { b.live = false; b.mesh.visible = false }
    for (const t of this.targets) { t.charge = 0; t.reload = CFG.droneReload * 0.5 }
    // Dying hands you a cool weapon. Coming back locked out is a punishment for
    // the death you already paid for.
    for (const w of this.weapons) { w.heat = 0; w.locked = false; w.cooldown = 0 }
    sfx.cancelAll()
  }

  // ------------------------------------------------------------- return fire

  /**
   * Line of sight from a drone to you. The rock you are GRIPPING is not
   * ignored — standing on the far side of it is exactly the cover this is here
   * to test. The ray stops a metre short of your centre so the face under your
   * own feet never counts as the thing blocking it; that makes cover slightly
   * generous at a grazing angle, which is the right way to be wrong.
   */
  canSee(t, player) {
    _los.copy(player.pos).sub(t.mesh.position)
    const d = _los.length()
    if (d < 1.2) return true
    _los.divideScalar(d)
    return !this.world.sweep(t.mesh.position, _los, d - 1.0)
  }

  _aimDrones(dt, player) {
    for (const t of this.targets) {
      if (t.dead > 0) { t.charge = 0; sfx.cancel(t); continue }
      if (t.reload > 0) t.reload -= dt

      if (t.charge > 0) {
        t.charge += dt
        if (t.charge < CFG.droneTell) {
          // The tone tracks the drone, not the point it started from: a drone
          // drifts 10 m during an 0.85 s wind-up, which is most of a room-scale
          // bearing change at close quarters.
          sfx.moveCharge(t, t.mesh.position)
          continue
        }
        t.charge = 0
        sfx.release(t, t.mesh.position)
        t.reload = CFG.droneReload * (0.7 + this.world.play() * 0.6)
        // Tested AGAIN at release: breaking the line while the drone is winding
        // up is the dodge the charge-up exists to allow, and it has to actually
        // work or the tell is decoration.
        if (this.returnFire && !this.down && this.canSee(t, player)) {
          this._launchBolt(t, player)
        }
        continue
      }

      if (!this.returnFire || this.down || t.reload > 0) continue
      if (t.mesh.position.distanceTo(player.pos) > CFG.droneRange) continue
      if (!this.canSee(t, player)) continue
      t.charge = 1e-4
      // THE reason this pass exists: the 0.85 s visual charge is invisible when
      // the drone is behind you, and behind you is most of a sphere in null g.
      // Panned at the drone, the wind-up tells you which way to turn.
      sfx.charge(t, t.mesh.position, CFG.droneTell)
    }
  }

  _buildBolts() {
    // Pink, where your own bolt is cyan: at a glance, hue alone says whose shot
    // it is. Pivot at the base and oriented backwards, so the body trails the
    // head rather than leading it.
    const geo = new THREE.CylinderGeometry(0.16, 0.05, 1, 6, 1, true)
    geo.translate(0, 0.5, 0)
    this.bolts = []
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xff7a9c, transparent: true, opacity: 0.95, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.scale.set(1, 2.6, 1)
      // A 0.3 m bolt is a couple of pixels at 80 m. The halo is what you see
      // coming; it is the same trick the drones themselves use.
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glow, color: 0xff9ab4, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }))
      halo.scale.setScalar(2.2)
      m.add(halo)
      m.visible = false
      this.scene.add(m)
      this.bolts.push({
        mesh: m, pos: new THREE.Vector3(), dir: new THREE.Vector3(),
        range: 0, live: false,
      })
    }
    this.nextBolt = 0
  }

  _launchBolt(t, player) {
    const b = this.bolts[this.nextBolt = (this.nextBolt + 1) % this.bolts.length]
    b.dir.copy(player.pos).sub(t.mesh.position)
    const d = b.dir.length()
    if (d < 1e-4) return
    // No lead, deliberately. The bolt goes where you WERE when it left, so
    // crossing its line during the flight beats it — that plus the charge-up is
    // the whole of "dodgeable".
    b.dir.divideScalar(d)
    b.pos.copy(t.mesh.position).addScaledVector(b.dir, CFG.targetRadius)
    b.range = CFG.droneRange * 1.6
    b.live = true
    b.mesh.position.copy(b.pos)
    b.mesh.quaternion.setFromUnitVectors(_up, _bp.copy(b.dir).negate())
    b.mesh.visible = true
  }

  _flyBolts(dt, player) {
    const step = CFG.droneBoltSpeed * dt
    for (const b of this.bolts) {
      if (!b.live) continue

      // Both hits along this frame's segment, nearer one wins. Getting the
      // order wrong is how a bolt passes through the rock you are behind and
      // still lands: the wall has to be able to eat it.
      const you = this.down ? null : raySphere(b.pos, b.dir, player.pos, CFG.droneHitRadius)
      const wall = this.world.sweep(b.pos, b.dir, step)
      const wallT = wall ? b.pos.distanceTo(wall.point) : Infinity

      if (you !== null && you <= step && you <= wallT) {
        this.hurt(CFG.droneDamage, b.pos)
        this._kill(b)
        continue
      }
      if (wallT <= step) {
        this._pop(wall.point, 0.55)
        sfx.pop(wall.point, 0.5)   // a near miss splashing off the plating
        this._kill(b)
        continue
      }

      b.pos.addScaledVector(b.dir, step)
      b.mesh.position.copy(b.pos)
      if ((b.range -= step) <= 0) this._kill(b)
    }
  }

  _kill(b) {
    b.live = false
    b.mesh.visible = false
  }

  _buildTells() {
    // A thin line from a charging drone to where it is pointed. The swelling
    // glow on its own reads as "a pink thing pulsing"; the line is what says it
    // is pointed at YOU, and that is the difference between reacting and losing
    // health for no reason you can see.
    const geo = new THREE.CylinderGeometry(0.07, 0.07, 1, 5, 1, true)
    geo.translate(0, 0.5, 0)
    for (const t of this.targets) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xff5c84, transparent: true, opacity: 0, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.frustumCulled = false // its bounds change every frame; culling misjudges it
      m.visible = false
      this.scene.add(m)
      t.tell = m
    }
  }

  _drawTells(player) {
    for (const t of this.targets) {
      const halo = t.mesh.children[1]
      if (t.dead > 0 || t.charge <= 0) {
        // Reset every frame rather than on the edge: one missed transition and
        // a drone stays white-hot for the rest of the session. Which is also why
        // the hit flash is driven from its own timer HERE rather than written
        // onto the halo at the moment of impact — this loop would wipe it the
        // very next frame, and a one-frame flinch is not a flinch.
        if (t.tell.visible) t.tell.visible = false
        const f = Math.max(0, t.flash) / HIT_FLASH
        halo.scale.setScalar(CFG.targetRadius * (4.5 + 5 * f))
        halo.material.color.copy(HOT).lerp(WHITE, 0.8 * f)
        t.mesh.material.emissiveIntensity = 2.2 + 6 * f
        continue
      }

      const k = Math.min(1, t.charge / CFG.droneTell)
      // Squared, so most of the swell lands in the last third — it wants to
      // read as winding up, not as a slow fade.
      halo.scale.setScalar(CFG.targetRadius * (4.5 + 9 * k * k))
      halo.material.color.copy(HOT).lerp(WHITE, 0.85 * k)
      halo.material.opacity = k > 0.72 ? 0.55 + 0.45 * Math.sin(t.charge * 60) : 0.95
      t.mesh.material.emissiveIntensity = 2.2 + 8 * k * k

      const show = (k - 0.45) / 0.55
      if (show <= 0) { t.tell.visible = false; continue }
      const len = t.mesh.position.distanceTo(player.pos)
      t.tell.position.copy(t.mesh.position)
      t.tell.quaternion.setFromUnitVectors(
        _up, _los.copy(player.pos).sub(t.mesh.position).divideScalar(len || 1))
      t.tell.scale.set(1, len, 1)
      t.tell.material.opacity = 0.1 + 0.45 * show
      t.tell.visible = true
    }
  }

  // ----------------------------------------------------------------- firing

  /**
   * Where the shot would stop if the trigger went down this instant: the nearer
   * of the first drone on the line and the first bit of room. `fire` below and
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
   * `team` on every body in team mode; in a deathmatch and solo there is none,
   * and nothing is skipped.
   */
  _hittable(owner) {
    const side = this.bodies.find(b => b.id === owner)?.team
    return b => b.alive && b.id !== owner && (side == null || b.team !== side)
  }

  /**
   * The same question for any ray and any shooter: nearest drone, nearest body
   * that is not `owner` or on its side, or nearest bit of room.
   */
  traceRay(origin, dir, owner, out = _stop) {
    const hittable = this._hittable(owner)
    // Nearest target on the line...
    let best = null, bestT = Infinity
    for (const t of this.targets) {
      if (t.dead > 0) continue
      const d = raySphere(origin, dir, t.mesh.position, CFG.targetRadius)
      if (d !== null && d < bestT) { bestT = d; best = t }
    }
    let body = null
    for (const b of this.bodies) {
      if (!hittable(b)) continue
      const d = raySphere(origin, dir, b.player.pos, CFG.playerHitRadius)
      if (d !== null && d < bestT) { bestT = d; best = null; body = b }
    }

    // ...versus the nearest bit of room. Whichever is closer stops the shot.
    const wall = this.world.sweep(origin, dir, CFG.range)
    const wallT = wall ? origin.distanceTo(wall.point) : Infinity

    if ((best || body) && bestT < wallT) {
      return { target: best, body, head: !!body && headHit(origin, dir, body), surface: null, dist: bestT, point: out.copy(origin).addScaledVector(dir, bestT) }
    }
    if (wall) return { target: null, body: null, surface: wall, dist: wallT, point: out.copy(wall.point) }
    return { target: null, body: null, surface: null, dist: CFG.range, point: out.copy(origin).addScaledVector(dir, CFG.range) }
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
    if (d < 2 || _conv.dot(player.aimDir) < d * 0.5) return player.aimDir
    return _conv.divideScalar(d)
  }

  /**
   * Pull the trigger. Returns true if a round LEFT — not whether it hit, which
   * the AR genuinely cannot know yet: at 150 m its round is still 0.4 s from the
   * target. Hits arrive on this.onHit instead, and the delay is the point.
   */
  fire(player) {
    const w = this.weapon
    if (!trigger(w)) return false
    this.shots++
    if (w.locked) sfx.overheat(false)
    const origin = this.shotOrigin(player), dir = this.shotDir(player)
    // Zoomed, the body is hidden and its pose is no guide: measured, the hidden
    // muzzle wandered from above-left of the eye to a metre below it between
    // runs, and the sniper's streak came in from the top left. main.js hands
    // over a fixed point low and right of the lens instead.
    this.shoot(origin, dir, this.drawFrom ?? player.muzzle(), w, this.localId, false)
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
    if (w.hitscan) {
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
    this._streak(muzzle, shot.point)
    if (shot.body) {
      this.fx?.spray(shot.point, dir, 1.6)
      this.onBodyImpact?.(shot.body, dir)
      if (!cosmetic) this.onBodyHit?.(owner, shot.body, w.playerDamage * (shot.head ? CFG.headshotMult : 1), w, shot.point, shot.head)
    } else if (shot.target) {
      if (cosmetic) this._pop(shot.point, 0.45)
      else this._damage(shot.target, w.damage, shot.target.mesh.position, owner)
    } else {
      // It chips whatever it lands on. The sniper's impact gets a sound because
      // it fires at most once a second; the AR's does not — eight of those a
      // second is a rattle, and the shot going off is already the sound of it.
      this._pop(shot.point, 0.4)
      sfx.pop(shot.point, 0.4)
    }
  }

  /**
   * A round connects. Drones have a pool (targetHp) so that "heavy" and "weak"
   * are claims about the same target rather than vibes: the sniper is one round,
   * the AR is three.
   *
   * Anything that survives flashes white. Without that, a non-lethal hit is
   * indistinguishable from a miss at any range worth the name, and the whole
   * texture of firing a weak gun in volume goes with it.
   */
  _damage(t, amount, at, owner = this.localId) {
    const mine = owner === this.localId
    if (mine) this.hits++
    t.hp -= amount
    const killed = t.hp <= 0
    this._pop(at, killed ? 1 : 0.45)
    sfx.pop(at, killed ? 1 : 0.45, killed ? 'blast' : 'ping')
    if (killed) {
      this.fx?.burst(t.mesh.position, 0.7)
      if (mine) this.kills++ // the reward sound is sfx.kill, via onHit(true)
      sfx.cancel(t)   // shot mid-wind-up: kill the tone with the drone
      t.dead = CFG.targetRespawn
      t.charge = 0
      t.mesh.visible = false
    } else {
      t.flash = HIT_FLASH
    }
    if (mine) this.onHit?.(killed)
    return killed
  }

  // -------------------------------------------------------- the AR's rounds

  _buildRounds() {
    // Cyan, where a drone's bolt is pink: hue alone says whose round it is.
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
    this.roundLooks = {
      AR: { head, tail, core: 0xe8fcff, trail: BEAM, alpha: 0.5, len: () => CFG.arTrail },
      PISTOL: { head: pHead, tail: pTail, core: 0xffe2b8, trail: 0xff6a1e, alpha: 0.75, len: () => CFG.pistolTrail },
    }
    this.rounds = []
    // 96, not 28: eight shooters at ten rounds a second, each round up to half
    // a second in the air, is forty live at once before anyone is trying.
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(head, new THREE.MeshBasicMaterial({
        color: 0xe8fcff, transparent: true, opacity: 1, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      const trail = new THREE.Mesh(tail, new THREE.MeshBasicMaterial({
        color: BEAM, transparent: true, opacity: 0.5, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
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
    r.mesh.material.color.setHex(look.core)
    r.trail.material.color.setHex(look.trail)
    r.trail.material.opacity = look.alpha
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
   * Same shape as _flyBolts (the drones' return fire) and for the same reason:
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

      let best = null, bestT = Infinity, body = null
      const hittable = this._hittable(r.owner)
      for (const t of this.targets) {
        if (t.dead > 0) continue
        const d = raySphere(r.pos, r.dir, t.mesh.position, CFG.targetRadius)
        if (d !== null && d <= step && d < bestT) { bestT = d; best = t }
      }
      for (const b of this.bodies) {
        if (!hittable(b)) continue
        const d = raySphere(r.pos, r.dir, b.player.pos, CFG.playerHitRadius)
        if (d !== null && d <= step && d < bestT) { bestT = d; best = null; body = b }
      }
      const wall = this.world.sweep(r.pos, r.dir, step)
      const wallT = wall ? r.pos.distanceTo(wall.point) : Infinity

      if ((best || body) && bestT <= wallT) {
        _hitAt.copy(r.pos).addScaledVector(r.dir, bestT)
        if (body) {
          this.fx?.spray(_hitAt, r.dir, 1)
          this.onBodyImpact?.(body, r.dir)
          const head = headHit(r.pos, r.dir, body)
          const dmg = r.w.playerDamage * (head ? CFG.headshotMult : 1)
          if (!r.cosmetic) this.onBodyHit?.(r.owner, body, dmg, r.w, _hitAt, head)
        } else if (r.cosmetic) this._pop(_hitAt, 0.45)
        else this._damage(best, r.w.damage, _hitAt, r.owner)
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

  /**
   * A zoomed round's trail while it closes on the line. It stops 1.5 m short
   * of the lens: that last stretch is where perspective turns a hairline into
   * a bar across the bottom of the view. And it is at least 6 m, because the
   * pistol's 3.5 m, nearly end-on, came out a 20 px dash under a bright dot.
   */
  _zoomTrail(r) {
    return Math.max(0.5, Math.min(Math.max(r.look.len(), 6), r.flown - 1.5))
  }

  /** Rounds that CONNECTED over rounds fired. Three AR hits are three hits. */
  get accuracy() {
    return this.shots ? Math.round((this.hits / this.shots) * 100) : 0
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
    this.beams = []
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: BEAM, transparent: true, opacity: 0, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.visible = false
      this.scene.add(m)
      this.beams.push({ mesh: m, life: 0 })
    }
    this.nextBeam = 0
  }

  _streak(from, to) {
    const b = this.beams[this.nextBeam = (this.nextBeam + 1) % this.beams.length]
    // Leaves the hand, not the navel — the shot is computed from the body
    // centre, so the two are a few degrees apart at close range. That reads as
    // a gun being held rather than as an error. It matters more here than it
    // ever did for a travelling round: a streak is a static line and you can
    // see exactly where it starts.
    b.mesh.position.copy(from)
    b.mesh.quaternion.setFromUnitVectors(_up, _mid.copy(to).sub(from).normalize())
    b.mesh.scale.set(0.6, from.distanceTo(to), 0.6)
    b.mesh.visible = true
    b.life = CFG.beamLife + CFG.sniperLinger
    // Opacity set HERE as well as in _fadeBeams, and this is not redundant: the
    // loop runs update() BEFORE fire(), so the fade never sees a streak on the
    // frame it was born and the brightest frame of the whole effect rendered at
    // whatever alpha the pool slot was left at — which for a fresh one is 0.
    // Measured: the first frame of every sniper shot was invisible.
    b.mesh.material.opacity = 0.6
  }

  // ------------------------------------------------------------------- pops

  _buildPops() {
    const geo = new THREE.SphereGeometry(1, 12, 8)
    this.pops = []
    // 12, not 6: the AR chips a wall eight times a second and each impact wants
    // its own flash, so a six-deep ring buffer eats its own tail mid-burst.
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xffd0e0, transparent: true, opacity: 0, fog: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }))
      m.visible = false
      this.scene.add(m)
      this.pops.push({ mesh: m, life: 0, size: 1 })
    }
    this.nextPop = 0
  }

  _pop(at, size = 1) {
    const p = this.pops[this.nextPop = (this.nextPop + 1) % this.pops.length]
    p.mesh.position.copy(at)
    p.mesh.visible = true
    p.size = size
    // A round chipping rock or plating (everything under a drone's death):
    // a spit of sparks and a white-hot pinprick for a tenth of a second. It
    // was a pink ball that cut into the rock face it hit and read as a flat
    // pink disc on the stone (2026-11-16, the trailer).
    const chip = size < 0.9
    p.mesh.material.color.setHex(chip ? 0xfff1dc : 0xffd0e0)
    p.life = p.max = chip ? 0.06 : CFG.popLife
    if (chip) this.fx?.chip(at, size)
  }

  _fadePops(dt) {
    for (const p of this.pops) {
      if (p.life <= 0) continue
      p.life -= dt
      const k = Math.max(0, p.life / (p.max ?? CFG.popLife))
      // Grew to six times its size until 2026-10-08, which made a wall chip a
      // 6 m pink ball that hid whatever you were shooting at. A chip is now a
      // pinprick (see _pop); a drone going up still blooms.
      if (p.size >= 0.9) {
        p.mesh.scale.setScalar(CFG.targetRadius * p.size * (1 + (1 - k) * 4))
        p.mesh.material.opacity = k * 0.9
      } else {
        p.mesh.scale.setScalar(0.03 + 0.14 * p.size * k)
        p.mesh.material.opacity = k * k
      }
      if (p.life <= 0) p.mesh.visible = false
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
      const hot = Math.min(1, Math.max(0, (b.life - linger) / Math.max(0.001, CFG.beamLife)))
      const thread = Math.min(1, Math.max(0, b.life / linger))
      // Dimmer and thinner since 2026-10-08, same two stages.
      b.mesh.material.opacity = 0.2 * thread + 0.4 * hot
      b.mesh.scale.x = b.mesh.scale.z = 0.45 + 0.25 * hot
      if (b.life <= 0) b.mesh.visible = false
    }
  }
}

const rand = (rng, h) => (rng() * 2 - 1) * h

/**
 * Does the ray pass through this body's head? The head bone when there is a
 * rig, otherwise where a head would sit on the block figure: 0.65 m up the
 * body. Bone positions are the last rendered frame's, 16 ms old, which is
 * nothing against a 0.3 m sphere.
 */
function headHit(origin, dir, body) {
  const p = body.player
  const bone = p.model?.bones?.head
  if (bone) bone.getWorldPosition(_head).addScaledVector(_hup.set(0, 1, 0).applyQuaternion(p.orient), 0.1)
  else _head.copy(p.pos).addScaledVector(_hup.set(0, 1, 0).applyQuaternion(p.orient), 0.65)
  return raySphere(origin, dir, _head, CFG.headRadius) !== null
}

/** Distance along the ray to the near surface of a sphere, or null. */
function raySphere(origin, dir, centre, radius) {
  _oc.copy(centre).sub(origin)
  const tca = _oc.dot(dir)
  if (tca < 0) return null
  const d2 = _oc.lengthSq() - tca * tca
  const r2 = radius * radius
  if (d2 > r2) return null
  const t = tca - Math.sqrt(r2 - d2)
  return t < 0 ? tca : t // inside the sphere: it's a hit at zero range
}
