import * as THREE from 'three'
import { CFG } from './config.js'
import { sfx } from './audio.js'

// Warm pink is the one hue nothing else in the room uses, so a target never
// gets lost against the cyan plating or the grey rock.
const HOT = new THREE.Color(0xff3d6e)
const BEAM = 0xa8f6ff

const _oc = new THREE.Vector3()
const _mid = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _los = new THREE.Vector3()   // drone -> you. Kept off _oc: raySphere owns that
const _bp = new THREE.Vector3()
const _stop = new THREE.Vector3()  // where a shot ends. Kept off _mid: _beam owns that
const WHITE = new THREE.Color(0xffffff)

/** Soft radial dot. Billboarded and additive, so a target reads at any range. */
function glowTexture() {
  const N = 128
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.25, 'rgba(255,140,180,0.75)')
  g.addColorStop(1, 'rgba(255,60,110,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, N, N)
  return new THREE.CanvasTexture(c)
}

export class Combat {
  constructor(scene, world) {
    this.scene = scene
    this.world = world
    this.targets = []
    this.shots = 0
    this.hits = 0
    this.cooldown = 0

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
    this._buildTells()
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
      }
      this._respawn(t)
      this.scene.add(mesh)
      this.targets.push(t)
    }
  }

  _respawn(t) {
    const H = CFG.roomHalf - 12
    // Keep them out of the rocks at spawn; they'll bounce off after that.
    for (let tries = 0; tries < 40; tries++) {
      const p = new THREE.Vector3(rand(H), rand(H), rand(H))
      if (this.world.stars.some(s => p.distanceTo(s.position) < s.userData.radius + 8)) continue
      t.mesh.position.copy(p)
      break
    }
    t.vel.randomDirection().multiplyScalar(CFG.targetSpeed * (0.6 + Math.random() * 0.8))
    t.spin.set(rand(1.4), rand(1.4), rand(1.4))
    t.mesh.visible = true
    t.dead = 0
    t.charge = 0
    sfx.cancel(t)   // it may have died mid-wind-up; the tone must not outlive it
    // A drone that pops back in your face and fires the same frame is a hit you
    // could not have read. Give every fresh one most of a reload of grace.
    t.reload = CFG.droneReload * (0.6 + Math.random() * 0.7)
  }

  update(dt, player = null) {
    const H = CFG.roomHalf - CFG.targetRadius
    for (const t of this.targets) {
      if (t.dead > 0) {
        if ((t.dead -= dt) <= 0) this._respawn(t)
        continue
      }

      const p = t.mesh.position
      p.addScaledVector(t.vel, dt)

      // Walls.
      for (const axis of ['x', 'y', 'z']) {
        if (Math.abs(p[axis]) > H) {
          p[axis] = Math.sign(p[axis]) * H
          t.vel[axis] *= -1
        }
      }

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
    for (const t of this.targets) t.mesh.children[1].material.opacity = pulse

    this.cooldown = Math.max(0, this.cooldown - dt)
    this._fadeBeams(dt)
    this._fadePops(dt)

    // Return fire runs after the drift, so a drone's line of sight is tested
    // from where it actually is this frame.
    if (player) {
      sfx.tick()   // listener rides the camera; master follows the sliders live
      const m = player.mode
      if (this._mode !== m) {
        // vel is set once at launch and never changes, so it reads the same at
        // both ends of the jump — which is what gives the landing its weight.
        if (m === 'flying') sfx.launch(player.vel.length())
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
  hurt(amount, from) {
    if (this.down) return
    this.hp = Math.max(0, this.hp - amount)
    this.taken += amount
    this.sinceHit = 0
    sfx.damage(from, Math.min(1.4, amount / Math.max(1, CFG.droneDamage)))
    this.onDamage?.(from)
    if (this.hp <= 0) { this.down = true; this.downFor = 0 }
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
        t.reload = CFG.droneReload * (0.7 + Math.random() * 0.6)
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
        // a drone stays white-hot for the rest of the session.
        if (t.tell.visible) t.tell.visible = false
        halo.scale.setScalar(CFG.targetRadius * 4.5)
        halo.material.color.copy(HOT)
        t.mesh.material.emissiveIntensity = 2.2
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
    const origin = player.pos
    const dir = player.aimDir

    // Nearest target on the line...
    let best = null, bestT = Infinity
    for (const t of this.targets) {
      if (t.dead > 0) continue
      const d = raySphere(origin, dir, t.mesh.position, CFG.targetRadius)
      if (d !== null && d < bestT) { bestT = d; best = t }
    }

    // ...versus the nearest bit of room. Whichever is closer stops the shot.
    const wall = this.world.sweep(origin, dir, CFG.range)
    const wallT = wall ? origin.distanceTo(wall.point) : Infinity

    if (best && bestT < wallT) {
      return { target: best, surface: null, dist: bestT, point: out.copy(origin).addScaledVector(dir, bestT) }
    }
    if (wall) return { target: null, surface: wall, dist: wallT, point: out.copy(wall.point) }
    return { target: null, surface: null, dist: CFG.range, point: out.copy(origin).addScaledVector(dir, CFG.range) }
  }

  /** Hitscan along the player's own aim. Returns true if a target died. */
  fire(player) {
    if (this.cooldown > 0) return false
    this.cooldown = CFG.fireInterval
    this.shots++
    sfx.laser()

    const shot = this.trace(player)
    // _beam mutates a scratch vector of its own, so hand it the trace's point
    // and not a shared one: aliasing the two is what made the drawn bolt on a
    // HIT come out the length of the muzzle's distance from the world origin.
    this._beam(player, shot.point)
    if (!shot.target) return false

    const best = shot.target
    this.hits++
    this._pop(best.mesh.position)
    sfx.pop(best.mesh.position)
    sfx.hit()
    sfx.cancel(best)   // shot mid-wind-up: kill the tone with the drone
    best.dead = CFG.targetRespawn
    best.mesh.visible = false
    return true
  }

  get accuracy() {
    return this.shots ? Math.round((this.hits / this.shots) * 100) : 0
  }

  // ------------------------------------------------------------------ beams

  _buildBeams() {
    // A pool: firing allocates nothing, so a long burst can't stutter.
    const geo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true)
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

  _beam(player, to) {
    const b = this.beams[this.nextBeam = (this.nextBeam + 1) % this.beams.length]
    // Leaves the hand, not the navel — the shot is computed from the body
    // centre, so the two are a few degrees apart at close range. That reads as
    // a gun being held rather than as an error.
    const from = player.muzzle()
    b.mesh.position.copy(from)
    b.mesh.quaternion.setFromUnitVectors(_up, _mid.copy(to).sub(from).normalize())
    b.mesh.scale.set(1, from.distanceTo(to), 1)
    b.mesh.visible = true
    b.life = CFG.beamLife
  }

  // ------------------------------------------------------------------- pops

  _buildPops() {
    const geo = new THREE.SphereGeometry(1, 12, 8)
    this.pops = []
    for (let i = 0; i < 6; i++) {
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
    p.life = CFG.popLife
  }

  _fadePops(dt) {
    for (const p of this.pops) {
      if (p.life <= 0) continue
      p.life -= dt
      const k = Math.max(0, p.life / CFG.popLife)
      p.mesh.scale.setScalar(CFG.targetRadius * p.size * (1 + (1 - k) * 5))
      p.mesh.material.opacity = k * 0.9
      if (p.life <= 0) p.mesh.visible = false
    }
  }

  _fadeBeams(dt) {
    for (const b of this.beams) {
      if (b.life <= 0) continue
      b.life -= dt
      const k = Math.max(0, b.life / CFG.beamLife)
      b.mesh.material.opacity = k
      if (b.life <= 0) b.mesh.visible = false
    }
  }
}

const rand = h => (Math.random() * 2 - 1) * h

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
