import * as THREE from 'three'
import { CFG } from './config.js'
import { randomDir } from './rng.js'
import { sfx } from './audio.js'
import { buildGun } from './guns.js'
import { installPose } from './pose.js'

const UP = new THREE.Vector3(0, 1, 0)
const FWD = new THREE.Vector3(0, 0, -1)
const RIGHT = new THREE.Vector3(1, 0, 0)
const HALF_PI = Math.PI / 2

// Land looking slightly up. At zero pitch the crosshair rests on the rock
// you are already standing on, which is never somewhere you can jump to.
const REST_PITCH = 0.2
// How far from a face's middle a spawn may land, as a fraction of the way to
// where the random probe hit (player.spawn). 0.6 keeps a body at least 40% of
// the face's half-width in from the edge, and still spreads two spawns apart.
const SPAWN_SPREAD = 0.6

const MOVE_KEYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD']

// An auto-crawl over the walls must close this many metres on its target every
// window or it gives up (_approach). At approach speed a window is 6.8 m of
// crawl, so this only trips on a crawl that is going nowhere.
const APPROACH_WINDOW = 1   // s
const APPROACH_GAIN = 1     // m

// The crawl heading's contract with the aim. The aim's tangential projection is
// sin(angle off the normal) long, so DEAD and TRUST are 6 and 25 degrees off the
// normal: inside 6 the projection is shorter than one frame of normal wobble and
// its direction is noise, so ignore it entirely. Between 6 and 25 it is worth
// something but not everything, so the turn is capped: TURN is fast enough to
// keep up with a mouse flick and still under 35 degrees at the 20 ms floor dt is
// clamped to, so noise can jitter the heading there but never reverse it, which
// is what a stall is made of. Past 25 the projection is solid and the heading
// tracks the aim exactly — the case that always worked, and must stay lag-free.
const HEADING_DEAD = 0.10
const HEADING_TRUST = 0.42
const HEADING_TURN = 12  // rad/s

// Scratch for _thrust/_screen. Called once a frame on one player; reused rather
// than allocated so the flight path stays garbage-free.
const _thRight = new THREE.Vector3()
const _thUp = new THREE.Vector3()
const PITCH_MAX = 85 * Math.PI / 180   // aim above the face you grip (see _look)
const PITCH_MIN = -88 * Math.PI / 180  // and into it
const _thPush = new THREE.Vector3()
const _landQ = new THREE.Quaternion()   // _settleLanding scratch
const _wl = new THREE.Vector3()          // _wallLanding scratch
const _landTurn = new THREE.Quaternion()

/**
 * Four states:
 *
 *   attached  crawling prone, feet (well, belly) on a surface
 *   approach  auto-crawling to an edge because the target is over the horizon
 *   crouch    gathered, about to launch
 *   flying    ballistic, free 6DOF body rotation, legs tucked forward
 */
export class Player {
  constructor(world) {
    this.world = world
    this.passive = null // a class passive (combat.js CLASSES); LUNGE boosts the jump, set by main.js and bots.js
    this.pos = new THREE.Vector3()
    this.orient = new THREE.Quaternion()
    this.vel = new THREE.Vector3()

    this.mode = 'flying'
    this.host = null
    this.normal = UP.clone()   // exact surface normal — physics uses this
    this.bodyUp = UP.clone()   // lagged copy — orientation and camera use this
    // A landing's own settle, apart from the edge lerp: seconds since touchdown
    // (null when none is running) and the attitude it started from. Local only,
    // never on the wire; camera.js reads landT to time its own level roll.
    this.landT = null
    this.landFrom = UP.clone()

    // Where you are looking, in WORLD space. Deliberately not derived from the
    // body: crossing an edge rolls bodyUp, and if aim rode on that, every edge
    // would knock a lined-up shot off target. The horizon banks; the crosshair
    // does not move.
    this.aimDir = new THREE.Vector3(0, 0, -1)
    // Where the shot actually goes, when that is not quite the aim: the local
    // player's rounds converge on the crosshair (Combat.shotDir), and the gun is
    // drawn pointing there. Null for everyone else.
    this.shotAim = null

    this.target = new THREE.Vector3()  // committed jump point
    this.targetNormal = null
    this.timer = 0

    this.ignore = null         // surface to skip in the sweep just after a jump
    this.ignoreT = 0

    // Which way W goes, in WORLD space, carried frame to frame rather than
    // re-derived from the aim. See _settleHeading.
    this.heading = FWD.clone()
    this.headingN = UP.clone() // the normal it was last squared against

    this.pose = { prone: 0, crouch: 0, tuck: 1, aim: 0, carry: 0, stand: 0 }
    // Seconds the rifle stays shouldered after the trigger comes up. Held at
    // full while you fire, so a burst can't pump the shoulder between rounds.
    this.aimHold = 0
    this.recoil = 0
    this.impactSpeed = 0
    this.crawlPhase = 0
    this.crawling = false
    this.running = false       // shift, and actually getting somewhere with it
    // Metres the surface actually gave us this frame, and the smoothed speed
    // that falls out of it. The locomotion clip's timescale rides on this, not
    // on CFG.crawlSpeed — see _poseModel.
    this.stepped = 0
    this.groundSpeed = 0
    this.rollCmd = 0           // -1/0/+1 from Q/E this frame; see update()

    // --- the wrist thruster. What the HUD and the plume in main.js read. ---
    this.thrusting = 0         // 0..1, how much of THIS frame went on thrust
    this.thrustDir = new THREE.Vector3() // world direction of the push, when thrusting

    // The camera, for the thruster's frame. main.js may hand it over
    // (player.cam = camera); see _screen for what happens until it does.
    this.cam = null

    this.mesh = buildBody()
    this.weaponName = 'AR'     // which gun is out; the pose differs for the pistol
    this.model = null // set by attachModel() if a rigged .glb is present
  }

  get up()    { return UP.clone().applyQuaternion(this.orient) }
  get fwd()   { return FWD.clone().applyQuaternion(this.orient) }
  get right() { return RIGHT.clone().applyQuaternion(this.orient) }
  get grounded() { return this.mode !== 'flying' }


  /**
   * Show the named gun ('AR' | 'SNIPER' | 'PISTOL' | 'SHOTGUN') and move the muzzle to its
   * tip. The models are swapped, not the hand: gunRoot stays where model.js
   * put it.
   */
  setWeapon(name) {
    const { guns } = this.mesh.userData
    if (!guns?.[name]) return
    for (const [k, g] of Object.entries(guns)) g.root.visible = k === name
    this.mesh.userData.gun = guns[name].tip
    this.mesh.userData.support = guns[name].support
    this.mesh.userData.butt = guns[name].butt // only a gun held in the shoulder has one
    this.weaponName = name
  }

  /** Subtle third-person weapon kickback on shot (decayed in _pose). */
  kick(amount = 1) {
    this.recoil = Math.min(1.5, this.recoil + amount)
  }

  /** World position of the gun's tip — where a bolt should appear to come from. */
  muzzle(out = new THREE.Vector3()) {
    return this.mesh.userData.gun.getWorldPosition(out)
  }

  update(dt, input) {
    if (this.ignoreT > 0 && (this.ignoreT -= dt) <= 0) this.ignore = null
    this.crawling = false
    this.running = false
    this.stepped = 0
    // Cleared here, not in _thrust: only _fly calls _thrust, so anything else
    // would leave the last airborne frame's value — and the sound — standing.
    this.thrusting = 0

    // The twist Q/E are asking for this frame, read once. Flying, _fly spends it
    // on the body. Attached, there is nothing left of the body to spend it on —
    // bodyUp is the face normal — so camera.js spends it on its carried up, and
    // camera.js is never handed the input.
    this.rollCmd = (input.held('KeyE') ? 1 : 0) - (input.held('KeyQ') ? 1 : 0)

    // Before anything reads it: _crawl moves along it and _orientBody faces
    // down it. A frame of mouse latency on the movement basis is invisible;
    // a heading that flips sign is not.
    if (this.grounded) this._settleHeading(dt)

    switch (this.mode) {
      case 'attached': this._crawl(dt, input); break
      case 'approach': this._approach(dt, input); break
      case 'crouch':   this._crouch(dt, input); break
      default:         this._fly(dt, input)
    }

    if (this.grounded) {
      this._settleUp(dt)
      this._orientBody()
    }
    this._pose(dt, input)
    // Only YOUR thruster is a sound in your head. A bot or a remote body is
    // local === false and must not hiss in your ears from across the room.
    if (this.local !== false) sfx.thrust(this.thrusting) // rides to 0 on its own, so silence is free

    this.mesh.position.copy(this.pos)
    this.mesh.quaternion.copy(this.orient)
  }

  // ------------------------------------------------------------- orientation

  /**
   * A face normal changes in one step when you cross an edge — 60 degrees or
   * more, instantly. Rolling the body onto the new one over a fraction of a
   * second is the whole difference between a lurch and a lean. Physics keeps
   * using the exact normal; only what you look through is lagged.
   */
  _settleUp(dt) {
    if (this.landT !== null) return this._settleLanding(dt)
    this.bodyUp.lerp(this.normal, 1 - Math.exp(-CFG.surfaceSmooth * dt))
    if (this.bodyUp.lengthSq() < 1e-6) this.bodyUp.copy(this.normal) // near-antipodal
    this.bodyUp.normalize()
    alignUp(this.orient, this.bodyUp)
  }

  /**
   * Touchdown, settled on a clock instead of the edge lerp (2026-10-23).
   *
   * You arrive in your flight attitude, typically 90 deg off the face and up to
   * 130 (flying AT the face puts the body's up square to it). surfaceSmooth was
   * tuned for edges, where the hull projection already arcs each frame down to
   * 18 deg, and on a landing it took 1.6 s median to bring the body within 2 deg
   * — measured over 20 scripted landings on Blocks, tools/land.mjs. Mouse yaw is
   * about bodyUp, so for all of that the crosshair swept a tilted arc: the aim's
   * elevation wandered for 0.95 s median under constant yaw. At 0.3 s here,
   * 0.27 and 0.12.
   *
   * A landing is an event you chose and see coming, like a cut, not the
   * involuntary roll of crawling over an edge that the 90-120 deg/s comfort figure
   * was measured for. So it gets a smoothstep over CFG.landSettle: eases in, so
   * no first-frame jolt (a plain exponential at a rate this fast puts 18 deg on
   * the first frame), and ends exactly, with no tail. The target is the LIVE
   * normal, so an edge arc crawled into during the settle is followed, and edges
   * themselves never come through here: only _attach starts one.
   */
  _settleLanding(dt) {
    this.landT += dt
    const s = CFG.landSettle > 0 ? Math.min(1, this.landT / CFG.landSettle) : 1
    _landQ.setFromUnitVectors(this.landFrom, this.normal)
    _landTurn.identity().slerp(_landQ, s * s * (3 - 2 * s))
    this.bodyUp.copy(this.landFrom).applyQuaternion(_landTurn).normalize()
    if (s >= 1) this.landT = null
    alignUp(this.orient, this.bodyUp)
  }

  /**
   * The crawl's forward. Carried across frames and rotated by whatever rotation
   * the surface just made — the same trick the camera plays with its roll, for
   * the same reason. Projecting the aim onto the surface fresh each frame has a
   * singularity where the aim lines up with the normal: the projection goes to
   * nothing and all that is left in it is the normal's own wobble, so the
   * direction flipped sign frame to frame and W walked one step out, one step
   * back, forever.
   */
  _settleHeading(dt) {
    const n = this.normal

    // Carry, don't recompute. This is what takes the heading over an edge with
    // you instead of leaving it pointing off into space.
    this.heading.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(this.headingN, n)
    )
    this.headingN.copy(n)

    const flat = this.aimDir.clone().projectOnPlane(n)
    const lean = flat.length() // sin of the angle between the aim and the normal
    if (lean > HEADING_DEAD) {
      flat.divideScalar(lean)
      // A signed angle about the normal, not a lerp toward flat: pitching the
      // crosshair up over the vertical and down the far side really does reverse
      // your forward, and a lerp collapses on antipodes.
      const ang = Math.atan2(this.heading.clone().cross(flat).dot(n), this.heading.dot(flat))
      const cap = lean >= HEADING_TRUST ? Math.abs(ang) : HEADING_TURN * dt
      this.heading.applyAxisAngle(n, Math.sign(ang) * Math.min(Math.abs(ang), cap))
    }

    // Square it against the true normal every frame. The carry only tracks whole
    // rotations of the normal, and seating round an edge swings the normal on an
    // arc that leaves the heading tilted a little out of the tangent plane.
    this.heading.projectOnPlane(n)
    if (this.heading.lengthSq() < 1e-8) this.heading.copy(anyTangent(n))
    this.heading.normalize()
  }

  /** Point the carried heading wherever the aim points now. Landing and spawning. */
  _seedHeading() {
    const flat = this.aimDir.clone().projectOnPlane(this.normal)
    this.heading.copy(flat.lengthSq() > 1e-6 ? flat.normalize() : anyTangent(this.normal))
    this.headingN.copy(this.normal)
  }

  /** Mouse moves the world-space aim. Yaw about the surface up, pitch about aim x up. */
  _look(dt, input) {
    // Nothing to do without input — and crucially, never "correct" the aim on
    // a frame the player didn't ask for. Rolling onto a new face must not move
    // the crosshair.
    if (!input.dx && !input.dy) return

    const up = this.bodyUp
    // Yaw is about up, so it can't change how high you're looking.
    const lift = this.aimDir.dot(up)
    this.aimDir.applyQuaternion(
      new THREE.Quaternion().setFromAxisAngle(up, -input.dx * CFG.mouseSens)
    )

    // Pitch about aim x up, which rotates toward up for a positive angle. It
    // STOPS short of straight up and straight down. There was no stop ("a body
    // in free fall"), and that had a trap in it: past vertical this axis flips,
    // so pushing on carries the aim back to vertical, where the axis is zero
    // and pitch does nothing at all — and yaw is about up, so it cannot help
    // either. One hard flick up and you were locked staring up the normal with
    // the camera inside your rock. In flight there is no stop; this is the
    // attached look only.
    const right = new THREE.Vector3().crossVectors(this.aimDir, up)
    if (right.lengthSq() > 1e-6) {
      const elev = Math.asin(Math.max(-1, Math.min(1, this.aimDir.dot(up))))
      const turn = Math.max(PITCH_MIN - elev, Math.min(PITCH_MAX - elev, -input.dy * CFG.mouseSens))
      this.aimDir.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(right.normalize(), turn))
    }
    this.aimDir.normalize()
  }

  /**
   * The body follows the heading: stand on bodyUp, face the way you walk. It
   * used to face the aim's own tangential projection and so inherited that
   * projection's singularity — look up the normal and the figure spun on the
   * spot as fast as the normal wobbled.
   */
  _orientBody() {
    // The heading is square to the exact normal and bodyUp lags it, so this
    // projection is not a no-op while the body is rolling onto a new face.
    const f = this.heading.clone().projectOnPlane(this.bodyUp)
    if (f.lengthSq() < 1e-6) return // mid-roll onto a sheer face: keep the facing
    f.normalize()
    const right = new THREE.Vector3().crossVectors(f, this.bodyUp).normalize()
    this.orient.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(right, this.bodyUp, f.negate())
    )
  }

  /** Turn on the spot toward a tangential bearing, at a limited rate. */
  _faceAlong(bearing, dt) {
    const up = this.bodyUp
    const f = this.aimDir.clone().projectOnPlane(up)
    const b = bearing.clone().projectOnPlane(up)
    if (f.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return
    f.normalize(); b.normalize()

    const ang = Math.atan2(f.clone().cross(b).dot(up), f.dot(b))
    const step = Math.sign(ang) * Math.min(Math.abs(ang), CFG.turnRate * dt)
    this.aimDir.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(up, step)).normalize()
  }

  // ---------------------------------------------------------------- crawling

  /** Move along a tangent and re-seat on the surface. False if it ran out. */
  _step(dir, dist) {
    const snap = this.world.snapToSurface(
      this.host, this.pos.clone().addScaledVector(dir, dist), this.normal
    )
    if (!snap) return false
    // A sniper stone's wall stops the crawl (World.clearWalls): slide along it
    // where you meet it at an angle, stop where you meet it square.
    if (!this.world.clearWalls(this.host, snap)) return false
    // What the surface GAVE us, which is not what we asked for: the hull
    // projection is 1-Lipschitz, so a step into a ridge comes back short. The
    // clip timescale reads this, and a timescale taken off CFG.crawlSpeed
    // instead would put the skate straight back wherever the surface turns.
    this.stepped += snap.pos.distanceTo(this.pos)
    this.pos.copy(snap.pos)
    this.normal.copy(snap.normal)
    // The walls are one surface (World._seatInRoom): crawl over a seam or a
    // rim and the wall under you is a different mesh. A star never changes.
    this.host = snap.object
    this.crawling = true
    this.crawlPhase += dist
    return true
  }

  _crawl(dt, input) {
    this._look(dt, input)

    const f = this.heading // unit and already square to the normal
    const r = new THREE.Vector3().crossVectors(f, this.normal)
    if (r.lengthSq() < 1e-6) return
    r.normalize()

    const move = new THREE.Vector3()
    if (input.held('KeyW')) move.add(f)
    if (input.held('KeyS')) move.sub(f)
    if (input.held('KeyD')) move.add(r)
    if (input.held('KeyA')) move.sub(r)
    if (move.lengthSq() === 0) return

    // Running is the default and shift walks. One multiplier on top of the
    // crawl dial rather than a second speed, so whatever pace the game is tuned
    // to, a sprint stays the same fraction faster than it. Only claimed once the step actually landed —
    // "running" while pinned against a ridge is a lie the legs would tell.
    const fast = input.running
    if (!this._step(move.normalize(), CFG.crawlSpeed * (fast ? CFG.runSpeed : 1) * dt)) return
    this.running = fast
  }

  /**
   * Auto-crawl to where the committed target clears the horizon. This is what
   * turns "you cannot jump there" from a wall into a manoeuvre.
   */
  _approach(dt, input) {
    if (MOVE_KEYS.some(k => input.held(k))) return this._abort() // player takes over
    this._look(dt, input)

    const to = this.target.clone().sub(this.pos)
    const dist = to.length()
    if (dist < 0.001) return this._abort()

    this.timer += dt
    if (this.host.userData.convex) {
      if (this.timer > CFG.approachTimeout) return this._abort()
    } else if (dist < 2) {
      return this._abort() // crawled onto the very wall it was on: arrived
    } else if (this.timer >= this.progT) {
      // On a wall the edge can be a whole arm away: from deep in one of
      // Corner's arms to a star in another is 30-60 m of crawl, and a flat 5 s
      // gave up on 24 of 150 of them halfway (2026-10-23). So a wall keeps
      // going for as long as it is closing on the target, and stops the
      // moment it is not, which is what a dead end looks like.
      if (dist > this.progD - APPROACH_GAIN) return this._abort()
      this.progD = dist
      this.progT = this.timer + APPROACH_WINDOW
    }
    const dir = to.divideScalar(dist)

    if (dir.dot(this.normal) >= 0.06) return this._beginCrouch() // over the edge

    const bearing = dir.clone().projectOnPlane(this.normal)
    if (bearing.lengthSq() < 1e-6) return this._abort()
    bearing.normalize()

    this._faceAlong(bearing, dt)
    // A single failed step just means this frame found no surface — turn and
    // try again next one. Only the timeout gives up.
    this._step(bearing, CFG.crawlSpeed * CFG.approachSpeed * dt)
  }

  // --------------------------------------------------------------- launching

  /** SPACE. Commits to a point; presses during a commit cancel it. */
  requestJump(aim) {
    if (this.mode === 'approach' || this.mode === 'crouch') return this._abort()
    if (this.mode !== 'attached' || !aim) return

    this.target.copy(aim.point)
    this.targetNormal = aim.normal ? aim.normal.clone() : null
    this.timer = 0
    this.progD = Infinity
    this.progT = APPROACH_WINDOW
    if (aim.blocked) this.mode = 'approach'
    else this._beginCrouch()
  }

  _abort() {
    this.mode = 'attached'
    this.timer = 0
  }

  _beginCrouch() {
    this.mode = 'crouch'
    this.timer = 0
  }

  _crouch(dt, input) {
    this._look(dt, input)
    if ((this.timer += dt) >= CFG.crouchTime) this._launch()
  }

  /** LUNGE: the launch multiplier, read live. */
  get _boost() { return this.passive === 'LUNGE' ? CFG.lungeBoost : 1 }

  _launch() {
    const dir = this.target.clone().sub(this.pos)
    if (dir.lengthSq() < 1e-8) return this._abort()
    dir.normalize()
    const into = dir.dot(this.normal)
    if (into < -0.1) return this._abort() // never got clear; give the wheel back

    // A grazing shot along your own surface only needs a nudge to clear it.
    if (into < 0.05) dir.addScaledVector(this.normal, 0.05 - into).normalize()

    // Push off FACING the jump. In flight the body is the reference and the aim
    // rides it, so leaving the body lying along its crawl heading threw the aim
    // — and the whole view with it — sideways at the top of every jump, and
    // then landed you with the aim at whatever angle that left against the new
    // face. That is most of how the camera ended up in front of the figure.
    // Minimal rotation, so the roll you launch with is the roll you fly with.
    this.orient.premultiply(
      new THREE.Quaternion().setFromUnitVectors(this.fwd, dir)
    ).normalize()

    this.vel.copy(dir).multiplyScalar(CFG.jumpSpeed * this._boost)
    this.pos.addScaledVector(this.normal, 0.2)
    this.ignore = this.host
    this.ignoreT = 0.15
    this.host = null
    this.mode = 'flying'
  }

  // ----------------------------------------------------------------- flight

  _fly(dt, input) {
    // Multiply on the RIGHT = rotate in body space. That is what makes this
    // true 6DOF with no gimbal lock and no world "up" sneaking back in.
    const g = CFG.flightTurnGain * CFG.mouseSens
    this.orient.multiply(new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-input.dy * g, -input.dx * g, this.rollCmd * CFG.rollSpeed * dt, 'XYZ')
    )).normalize()

    // Keep the lagged up glued to the body while airborne, so a landing
    // settles from the attitude you actually arrived in.
    this.bodyUp.copy(this.up)
    this.aimDir.copy(this.fwd) // tumbling: the body is the reference, aim rides it

    // BEFORE the sweep below reads the velocity, which is the whole of why a
    // thrusting player cannot tunnel: the sweep rays along the velocity for
    // exactly the distance that velocity is about to cover, so however the
    // thruster bent it, the ray covers the step. See _thrust.
    this._thrust(dt, input)

    const dist = this.vel.length() * dt
    if (dist <= 0) return

    const dir = this.vel.clone().normalize()
    const hit = this.world.sweep(this.pos, dir, dist + CFG.playerRadius, this.ignore)
    if (hit) this._attach(hit)
    else this.pos.addScaledVector(dir, dist)
  }

  /**
   * The screen's own right and up. It has to be the CAMERA's frame and not the
   * body's: you tumble in flight, and "W pushes me along my own spine" is
   * unreadable while you are upside down, where "W pushes me up the screen" is
   * not.
   *
   * In flight the two frames very nearly coincide — the camera looks down the
   * body's forward and its carried up settles onto the body's own, measured 0.0
   * deg apart over an ordinary jump — so most of the time this buys nothing.
   * What it buys is the case that is NOT ordinary: launch with a Q/E cant still
   * on and the carried roll takes the camera up to 12 deg off the body for the
   * second it takes rollLevel to settle, and the camera is the one that is
   * right. It is also insurance. The day the camera stops riding the body in
   * flight — an ADS, a fixed-up chase cam — body-relative thrust silently
   * becomes nonsense and this does not.
   *
   * main.js does not hand us the camera, so it comes off the dev handle: the
   * same belt-and-braces audio.js already uses for the listener, and for the
   * same reason — going mono, or here going body-relative, is worse than one
   * ugly lookup. Set player.cam and this uses that instead. With no camera at
   * all the body's frame stands in rather than the thruster going dead.
   *
   * One frame stale by construction, because updateCamera runs after
   * player.update. A frame of latency on a movement basis is invisible — the
   * same trade _settleHeading makes — and it costs 3 deg of aim on the push,
   * 9 deg on the launch frame, where the camera has not yet swung round onto
   * the direction _launch just threw the body.
   */
  _screen(right, up) {
    const cam = this.cam ?? globalThis.BR?.camera ?? null
    if (!cam?.matrixWorld) { right.copy(this.right); up.copy(this.up); return }
    const m = cam.matrixWorld.elements // columns are the basis; three looks down -Z
    right.set(m[0], m[1], m[2]).normalize()
    up.set(m[4], m[5], m[6]).normalize()
  }

  /**
   * WASD in flight: a very weak wrist thruster (POLISH.md, Done). Weak is
   * the entire specification — enough to fix a jump you misjudged or to put half
   * a body behind cover on the way in, nowhere near enough to fly. The test it
   * has to keep failing is turning a clean miss into a hit on a distant rock:
   * aiming a jump is a real skill here and the commit is what makes it one. At
   * the shipped dial a whole burn is 0.52 m across an 80 m gap. That is under a
   * third of a body width, and it is meant to feel like it is barely there.
   *
   * Two axes, not three. They span the SCREEN plane, which is square to the view
   * and not to the velocity — so with the body pointed down its flight line the
   * thruster is purely lateral and cannot buy speed, and spending it along the
   * line costs you turning the body off the line to do it. That falls out of the
   * mapping rather than being a rule, which is the kind of constraint this game
   * likes.
   *
   * There used to be a fuel budget, a second and a half per jump, so that a
   * held key could not integrate into a steer. It went on 2026-10-07: the
   * playtest wanted to thrust for as long as you are in the air, and the
   * strength is now set with that in mind (config.js).
   */
  _thrust(dt, input) {
    if (CFG.thrust <= 0) return

    this._screen(_thRight, _thUp)
    _thPush.set(0, 0, 0)
    // W/S push up and down the screen as A/D push across it (thrustWS). Off
    // from 2026-10-08, because W was held out of habit at the jump and pushed
    // the flight off target; on every map again from 2026-11-24, counting
    // only a press made in the air: a key still held from the crawl at the
    // launch does nothing until it has been let go. Q/E roll.
    if (CFG.thrustWS) {
      const arm = this._wsArm ??= { w: !input.held('KeyW'), s: !input.held('KeyS') }
      if (!input.held('KeyW')) arm.w = true
      if (!input.held('KeyS')) arm.s = true
      if (arm.w && input.held('KeyW')) _thPush.add(_thUp)
      if (arm.s && input.held('KeyS')) _thPush.sub(_thUp)
    }
    if (input.held('KeyD')) _thPush.add(_thRight)
    if (input.held('KeyA')) _thPush.sub(_thRight)
    if (_thPush.lengthSq() < 1e-8) return // nothing held, or W and S cancelling
    _thPush.normalize() // so a diagonal is a diagonal, not 41% more thruster

    // boost squared: steer reach per crossing is unchanged (config.js thrust, 2026-11-24)
    this.vel.addScaledVector(_thPush, CFG.thrust * this._boost ** 2 * dt)
    this.thrustDir.copy(_thPush)
    this.thrusting = 1
  }

  _attach(hit) {
    this._wsArm = null // the next flight's W and S start unarmed (_thrust)
    // A sniper stone's wall is never landed on: you grab the stone it stands
    // on, at the nearest place on it clear of the wall, and failing that one
    // of its spawn points.
    if (hit.object.userData.stone) hit = this._wallLanding(hit)
    this.host = hit.object
    this.normal.copy(hit.normal)
    this.pos.copy(hit.point).addScaledVector(this.normal, CFG.playerRadius)
    // Land in a seam and you are seated on its fillet now, not on the next
    // crawl frame, where it was a half-metre hop (World._seatInRoom).
    if (!this.host.userData.convex) {
      const s = this.world.snapToSurface(this.host, this.pos, this.normal)
      this.pos.copy(s.pos); this.normal.copy(s.normal); this.host = s.object
    }
    this.impactSpeed = this.vel.length()
    this.vel.set(0, 0, 0)
    this.mode = 'attached'
    // bodyUp is left where flight put it, so _settleLanding rolls you down onto
    // the face. AIM IS KEPT: you land looking exactly where you were looking.
    //
    // It used to be lifted to just above the horizon whenever it pointed into
    // the face — which is nearly every landing, because you fly at the rock you
    // are landing on. That yanked the aim 100-114 deg in one frame and the
    // camera then swung after it for half a second (measured 2026-10-08: the
    // view kept turning 59-83 deg after touchdown with no input), which read as
    // the camera dragging the crosshair around. Looking into your own rock is
    // harmless now — the boom sits above you looking down, and the crosshair
    // says the shot is blocked — so the only thing left to prevent is landing
    // dead on the vertical, where _look's pitch axis vanishes. Clamp to its
    // limits, keeping the heading.
    const elev = Math.asin(Math.max(-1, Math.min(1, this.aimDir.dot(this.normal))))
    if (elev < PITCH_MIN + 0.05 || elev > PITCH_MAX - 0.05) {
      const flat = this.aimDir.clone().addScaledVector(this.normal, -Math.sin(elev))
      const heading = flat.lengthSq() > 1e-6 ? flat.normalize() : anyTangent(this.normal)
      const e = Math.max(PITCH_MIN + 0.05, Math.min(PITCH_MAX - 0.05, elev))
      this.aimDir.copy(heading).multiplyScalar(Math.cos(e)).addScaledVector(this.normal, Math.sin(e)).normalize()
    }
    this._seedHeading() // however you were tumbling is the way you set off
    // Spawns come through here too, which is harmless: the camera warps on a
    // teleport, and spawn() has already stood bodyUp on the face.
    this.landFrom.copy(this.bodyUp)
    this.landT = 0
  }

  /** A flight into a wall, as a landing on its stone (see _attach). */
  _wallLanding(hit) {
    const stone = hit.object.userData.stone, w = this.world, R = CFG.playerRadius
    const land = s => ({ object: stone, point: s.pos.clone().addScaledVector(s.normal, -R), normal: s.normal.clone() })
    // Into a face of the wall: the nearest place on the stone clear of it.
    let s = w.snapToSurface(stone, hit.point.clone().addScaledVector(hit.normal, R), hit.normal)
    if (w.clearWalls(stone, s)) return land(s)
    // Onto its top, where the nearest place is under it: step down onto the
    // floor behind it, the side a sniper belongs on.
    const box = hit.object.userData.box
    const back = hit.point.clone().addScaledVector(box.ax[1], R)
    const z = _wl.copy(back).sub(box.c).dot(box.ax[2])
    back.addScaledVector(box.ax[2], -(z + box.h.z + CFG.wallBody + 0.05))
    s = w.snapToSurface(stone, back, box.ax[1])
    if (w.clearWalls(stone, s)) return land(s)
    // Nothing near is clear: the nearest of its spawn points.
    const sp = stone.userData.spawns.reduce((a, b) => a.point.distanceTo(hit.point) < b.point.distanceTo(hit.point) ? a : b)
    return { object: stone, point: sp.point.clone(), normal: sp.normal.clone() }
  }

  /**
   * Stand on `star`. `centred` puts you in the middle of the face (the start
   * screens, where the body is the picture); otherwise anywhere in its middle
   * part, so two bodies spawning on one rock at once do not stand in each other.
   */
  spawn(star, { centred = false } = {}) {
    // A sniper stone has its own spawn points, on its floor: dropped anywhere
    // on the hull you could land inside a wall or under the slab.
    const sp = star.userData.spawns
    const pick = sp?.length ? sp[(this.world.play() * sp.length) | 0] : null
    const n = pick ? pick.normal.clone() : randomDir(this.world.play, new THREE.Vector3())
    const from = pick
      ? pick.point.clone().addScaledVector(n, 3)
      : star.position.clone().addScaledVector(n, star.userData.radius * 1.8)
    let hit = pick
      ? this.world.sweep(from, n.clone().negate(), 6)
      : this.world.sweepOn(star, from, n.clone().negate(), star.userData.radius * 2.5)

    // A random probe lands anywhere on a face, the edge included, and a body
    // on the edge hangs half off the rock (2026-12-16, Charles: it "looks
    // buggy" on the start screen). Pull the point in toward the face's middle
    // and come down on it again.
    const mid = !pick && hit?.object === star ? this.world.faceCentre(star, hit.point, hit.normal) : null
    if (mid) {
      const at = mid.lerp(hit.point, centred ? 0 : SPAWN_SPREAD).addScaledVector(hit.normal, 2)
      hit = this.world.sweepOn(star, at, hit.normal.clone().negate(), 4) ?? hit
    }

    this.vel.set(0, 0, 0)
    this.impactSpeed = 0
    this.orient.identity()
    this.bodyUp.copy(n)
    // On a stone's floor, facing its wall: you spawn looking down the lane.
    const tan = pick ? pick.face.clone().projectOnPlane(n).normalize() : anyTangent(n)
    this.aimDir.copy(tan).multiplyScalar(Math.cos(REST_PITCH))
      .addScaledVector(n, Math.sin(REST_PITCH)).normalize()
    this.timer = 0
    this.landT = null // _attach starts a settle; the fallback has none to finish
    this._restPose()

    if (hit && hit.object === star) {
      this._attach(hit)
      // Stand on the face you actually came down on. The probe's direction is
      // random, and a cube's face can be up to ~55 deg off it near a corner:
      // the rest aim above it was then anything from 17 deg into the rock to
      // 66 deg up (the gun held over the head on the start screen), and the
      // body rolled onto the face for a second after every spawn.
      this._restOn(tan)
      return
    }

    // Sphere fallback. Never leave a spawn in 'flying' with no velocity —
    // that is a stuck player with no way out but another respawn.
    this.host = star
    this.normal.copy(n)
    this.pos.copy(star.position).addScaledVector(n, star.userData.radius + CFG.playerRadius)
    alignUp(this.orient, this.normal)
    this._seedHeading()
    this.mode = 'attached'
  }

  /**
   * A spawn is a teleport, so the body is standing the moment it is there: not
   * unfolding out of whatever the last life, or the constructor's tuck, left
   * it in. That unfolding played on the start screen whenever the rig loaded
   * faster than the pose eased (2026-12-16).
   */
  _restPose() {
    Object.assign(this.pose, { prone: CFG.stance, crouch: 0, tuck: 0, aim: 0, carry: 0, stand: 1 })
    this.aimHold = 0
    const m = this.model, idle = m?.actions.attached
    if (idle && m.current !== 'attached') {
      m.mixer.stopAllAction()
      idle.reset().play()
      m.current = 'attached'
    }
  }

  /**
   * A spawn's rest, against the face it is seated on: the aim REST_PITCH above
   * it along `tan` (or any heading, if `tan` runs into the face), the body
   * already standing on it, and no landing settle to play out.
   */
  _restOn(tan) {
    const n = this.normal
    const t = tan.clone().projectOnPlane(n)
    if (t.lengthSq() < 1e-6) t.copy(anyTangent(n)); else t.normalize()
    this.aimDir.copy(t).multiplyScalar(Math.cos(REST_PITCH)).addScaledVector(n, Math.sin(REST_PITCH)).normalize()
    this.bodyUp.copy(n)
    this.landFrom.copy(n)
    this.landT = null
    alignUp(this.orient, n)
    this._seedHeading()
  }

  // ------------------------------------------------------------------ posing

  _pose(dt, input) {
    const wp = this.mode === 'flying' || this.mode === 'crouch' ? 0 : CFG.stance
    const wc = this.mode === 'crouch' ? 1 : 0
    const wt = this.mode === 'flying' ? 1 : 0
    const k = 1 - Math.exp(-CFG.poseSmooth * dt)
    this.pose.prone += (wp - this.pose.prone) * k
    this.pose.crouch += (wc - this.pose.crouch) * k
    this.pose.tuck += (wt - this.pose.tuck) * k

    // The aim weight rides its own two rates rather than poseSmooth, because the
    // asymmetry IS the feel: the rifle snaps up on the trigger and sags back to
    // low ready over most of a second once the hold runs out.
    this.aimHold = input?.firing ? CFG.aimHold : Math.max(0, this.aimHold - dt)
    const up = this.aimHold > 0
    this.pose.aim += ((up ? 1 : 0) - this.pose.aim) *
      (1 - Math.exp(-(up ? CFG.aimRise : CFG.aimFall) * dt))

    // The carry: a fraction of the same shouldered pose, worn whenever you are
    // moving, trigger or no trigger. Standing still at low ready reads as idle;
    // a man crossing open ground has the rifle up. Its own rate, not poseSmooth
    // — the stance weights have to keep up with a launch, and a rifle that comes
    // up that fast is a twitch rather than a carry.
    const carry = (this.crawling && this.mode !== 'flying') ? CFG.carryAim : 0
    this.pose.carry += (carry - this.pose.carry) * (1 - Math.exp(-CFG.carrySmooth * dt))

    // The rifleman's stance (pose.js _stance): standing on a surface, the gather
    // before a jump included. The walk and run clips own the legs while you
    // move, the tuck in flight. A straight ramp, eased where it is read, not an
    // exponential: that one takes a fifth of its whole way in the first frame,
    // and with the feet 20 cm apart a fifth is a visible hop.
    const stand = this.mode !== 'flying' && !this.crawling ? 1 : 0, ramp = dt / Math.max(CFG.stanceTime, 1e-3)
    this.pose.stand = Math.max(this.pose.stand - ramp, Math.min(this.pose.stand + ramp, stand))

    // Blocks and bones ride the same weights, so the tuck eases in at launch
    // and out on landing either way.
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil * Math.exp(-22 * dt) - 0.01 * dt)
      const g = this.mesh.userData.guns?.[this.weaponName]
      if (g?.root) {
        if (g.baseZ === undefined) g.baseZ = g.root.position.z
        g.root.position.z = g.baseZ + this.recoil * 0.065
      }
    }
    if (this.model) return this._poseModel(dt)

    const { pose, legs, armL, armR } = this.mesh.userData
    const { prone, crouch, tuck } = this.pose

    // Prone is the body laid along its own forward: +Y goes to -Z, belly down.
    pose.rotation.x = -HALF_PI * prone - 0.55 * crouch
    pose.position.y = -0.5 * prone - 0.28 * crouch
    legs.rotation.x = HALF_PI * tuck + 1.25 * crouch

    // Paddle the arms while crawling. Without it prone movement reads as the
    // body being dragged along on a rail.
    const swing = this.crawling ? Math.sin(this.crawlPhase * 2.4) * 0.75 * prone : 0
    armL.rotation.x = -0.4 * prone - 0.7 * crouch + swing
    armR.rotation.x = -0.4 * prone - 0.7 * crouch - swing
  }
}

installPose(Player)

/** Rotate `q` so its local +Y lands on `n`, disturbing the heading as little as possible. */
function alignUp(q, n) {
  const cur = UP.clone().applyQuaternion(q)
  return q.premultiply(new THREE.Quaternion().setFromUnitVectors(cur, n)).normalize()
}

/** Any unit vector perpendicular to n. Used to pick a starting heading. */
function anyTangent(n) {
  const seed = Math.abs(n.y) < 0.9 ? UP : RIGHT
  return new THREE.Vector3().crossVectors(n, seed).normalize()
}

/**
 * mesh ──── pose ──── torso / head / visor
 *   │         ├────── armL, armR   (shoulder pivots, so they can paddle)
 *   │         └────── legs         (hip pivot, so they can tuck forward)
 *   └ position + orientation
 */
function buildBody() {
  const root = new THREE.Group()
  const pose = new THREE.Group()
  root.add(pose)

  const suit = new THREE.MeshStandardMaterial({ color: 0xcfd9e6, roughness: 0.6, metalness: 0.1 })
  const armor = new THREE.MeshStandardMaterial({ color: 0xff9b2f, roughness: 0.5, metalness: 0.2 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a2330, roughness: 0.4 })

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.48, 4, 12), suit)
  torso.position.y = 0.12
  pose.add(torso)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), suit)
  head.position.y = 0.62
  pose.add(head)

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.06), dark)
  visor.position.set(0, 0.63, -0.16)
  pose.add(visor)

  const arms = {}
  for (const [key, s] of [['armL', -1], ['armR', 1]]) {
    const pivot = new THREE.Group()
    pivot.position.set(s * 0.29, 0.3, 0)
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 3, 8), suit)
    limb.position.y = -0.2
    limb.rotation.z = s * 0.2
    pivot.add(limb)
    pose.add(pivot)
    arms[key] = pivot
  }

  // Held on the body rather than in the paddling hand, so the bolt leaves the
  // same place whether you're crawling or falling. All four guns live in here
  // and setWeapon() shows one; gunRoot is what model.js moves into the right hand.
  const gun = new THREE.Group()
  gun.position.set(0.3, 0.12, -0.3)
  const guns = { AR: buildGun('AR'), SNIPER: buildGun('SNIPER'), PISTOL: buildGun('PISTOL'), SHOTGUN: buildGun('SHOTGUN') }
  for (const [k, g] of Object.entries(guns)) { gun.add(g.root); g.root.visible = k === 'AR' }
  pose.add(gun)

  const legs = new THREE.Group()
  legs.position.y = -0.16
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.44, 4, 10), armor)
    leg.position.set(s * 0.145, -0.36, 0)
    legs.add(leg)
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.28), armor)
    boot.position.set(s * 0.145, -0.64, -0.03)
    legs.add(boot)
  }
  pose.add(legs)

  root.userData = { pose, legs, gun: guns.AR.tip, support: guns.AR.support, gunRoot: gun, guns, ...arms }
  return root
}
