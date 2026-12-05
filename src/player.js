import * as THREE from 'three'
import { CFG } from './config.js'
import { randomDir } from './rng.js'
import { sfx } from './audio.js'
import { buildGun } from './guns.js'

const UP = new THREE.Vector3(0, 1, 0)
const FWD = new THREE.Vector3(0, 0, -1)
const RIGHT = new THREE.Vector3(1, 0, 0)
const HALF_PI = Math.PI / 2

// Land looking slightly up. At zero pitch the crosshair rests on the rock
// you are already standing on, which is never somewhere you can jump to.
const REST_PITCH = 0.2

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

    this.pose = { prone: 0, crouch: 0, tuck: 1, aim: 0, carry: 0 }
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

  spawn(star) {
    // A sniper stone has its own spawn points, on its floor: dropped anywhere
    // on the hull you could land inside a wall or under the slab.
    const sp = star.userData.spawns
    const pick = sp?.length ? sp[(this.world.play() * sp.length) | 0] : null
    const n = pick ? pick.normal.clone() : randomDir(this.world.play, new THREE.Vector3())
    const from = pick
      ? pick.point.clone().addScaledVector(n, 3)
      : star.position.clone().addScaledVector(n, star.userData.radius * 1.8)
    const hit = this.world.sweep(from, n.clone().negate(), pick ? 6 : star.userData.radius * 2.5)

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
    const want = { prone: 0, crouch: 0, tuck: 0 }
    if (this.mode === 'flying') want.tuck = 1
    else if (this.mode === 'crouch') want.crouch = 1
    else want.prone = CFG.stance // 0 upright, 1 flat on your belly

    const k = 1 - Math.exp(-CFG.poseSmooth * dt)
    for (const key of ['prone', 'crouch', 'tuck']) {
      this.pose[key] += (want[key] - this.pose[key]) * k
    }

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

// How fast the smoothed ground speed chases the real one, 1/s. Raw per-frame
// speed is jittery — frame times wobble and the hull projection shortens the odd
// step — and the timescale it feeds goes straight into the legs, so it is worth
// a tenth of a second of lag to keep the cadence steady.
const GROUND_SMOOTH = 10

/** Drive a rigged model's clips from the same states the blocks use. */
Player.prototype._poseModel = function (dt) {
  const m = this.model

  // Real ground speed, from metres actually covered. See _step.
  const raw = this.stepped / Math.max(dt, 1e-4)
  // Snapped rather than smoothed on the first frame off a standstill, or the
  // first stride of every walk plays in slow motion.
  this.groundSpeed = (this.crawling && this.groundSpeed < 0.05) ? raw
    : this.groundSpeed + (raw - this.groundSpeed) * (1 - Math.exp(-GROUND_SMOOTH * dt))

  // Which of the two locomotion clips fits the speed. Compared in LOG terms —
  // a clip played at 2x and one played at half speed are equally wrong — so the
  // handover sits at the GEOMETRIC mean of the two clips' own speeds. Holding
  // shift takes the run clip outright: if you asked to sprint you get the sprint
  // whatever the surface is letting you do about it.
  const runClip = m.actions.running && (this.running ||
    this.groundSpeed >= Math.sqrt(CFG.walkClipSpeed * CFG.runClipSpeed))
  const loco = runClip ? 'running' : 'crawling'

  const want = this.mode === 'flying' ? 'flying'
    : this.mode === 'crouch' ? 'crouch'
    : this.crawling ? loco : 'attached'

  const next = m.actions[want]
  if (next && want !== m.current) {
    // Same clip behind two states is normal — attached, crouch and flying all
    // land on Idle on a rig with no fall clip, and a one-clip rig walks and runs
    // on the same one — and `clipAction` hands back the SAME action for it. So
    // check the action, not the state name: resetting it would restart the clip
    // from frame 0, which pops every time you gather for a jump.
    const prev = m.actions[m.current]
    if (prev !== next) {
      next.reset().play()
      if (prev) prev.crossFadeTo(next, CFG.modelFade, false)
    }
    m.current = want
  }

  // THE foot-slide fix: play the clip at the rate the ground is going past, so a
  // planted foot stays planted. Clamped at both ends — past strideMax the legs
  // are a windmill whatever the speedometer says, and a few centimetres of skate
  // is cheaper to look at than that.
  // Only while actually crawling: a one-clip rig hands back the SAME action for
  // standing and walking, and this would then drag the idle down to strideMin.
  // Left alone on release, the outgoing action also winds down at the rate it was
  // last going, which reads better than collapsing mid-crossfade.
  // Keyed off the ACTION, not the state: on a one-clip rig `running` and
  // `crawling` are the same action, and a walk clip stretched against the run
  // clip's speed would be the skate all over again.
  const natural = m.actions[loco] === m.actions.crawling ? CFG.walkClipSpeed : CFG.runClipSpeed
  if (this.crawling && m.actions[loco] && natural > 0.05) {
    m.actions[loco].setEffectiveTimeScale(
      Math.min(CFG.strideMax, Math.max(CFG.strideMin, this.groundSpeed / natural)))
  }

  m.mixer.update(dt)
  // Everything below is posed AFTER the mixer, which rewrites every animated
  // bone outright (see _tuck). The order is the bone mask:
  //   legs and hips — the locomotion clip, then the flight tuck on top;
  //   spine and up  — a fixed stance (_holdUpper), then the gun put on the aim.
  // The arms never see the walk or run clip, so they cannot swing with it.
  //
  // The IK below works in world space, and update() only copies the body's
  // place onto the mesh after this returns; copy it first so the bones and the
  // aim agree about where the body is THIS frame.
  this.mesh.position.copy(this.pos)
  this.mesh.quaternion.copy(this.orient)
  this._holdUpper()
  this._standTall()
  this._tuck(this.pose.tuck)
  // The shoulder is NOT faded by the tuck any more: the tuck no longer touches
  // the arms, so the gun stays up and on the aim through a jump as well.
  //
  // Carry and trigger are the LOUDER of the two, never the sum: they are one
  // pose at two weights, and adding them would fold the elbow twice and put the
  // measured barrel correction past its own cap. So walking shoulders the rifle
  // and firing takes it the rest of the way, with no seam where they meet.
  this._shoulder(Math.max(CFG.readyAim, this.pose.carry, this.pose.aim))
  // Last, the hands and the head: built round the barrel for a gun held in the
  // shoulder, or the pistol's and the support hand's own steps for the rest.
  if (!this._brace()) {
    if (this.weaponName === 'PISTOL') this._pistol()
    this._support()
    this._gaze(CFG.headLook)
  }
}

/**
 * Up out of the clip's stoop. The Idle clip leans the chest forward over the
 * rifle; held for every frame of standing, crawling and running (the bone mask
 * above), that read as a man hunched over his boots. Drawn back about the
 * body's right axis, split down the spine so it bends rather than hinges.
 * _shoulder re-measures the barrel afterwards, so the aim is untouched.
 */
Player.prototype._standTall = function () {
  const { bones: b, root } = this.model
  if (!b?.spine || !CFG.standTall) return
  const a = CFG.standTall * Math.PI / 180
  flex(b.spine, a * 0.5, root); flex(b.spine1, a * 0.3, root); flex(b.spine2, a * 0.2, root)
}

/**
 * Eyes down the line of fire. The last thing posed: after the chest has turned
 * the barrel onto the aim, the head is wherever that turn carried it, and on
 * this rig that was pitched at the floor (2026-11-16: "looks totally hunched
 * over, like he's looking at the ground"). Measure the head's pitch against the
 * aim — head bone to the top of the skull, against the aim's own "up" — and
 * take it out at the neck and head, about the body's right axis, plus a few
 * degrees of chin-down for the cheek on the stock. Pitch only: the yaw is the
 * chest turn's, and a head yawed separately from the gun looks wrong.
 */
Player.prototype._gaze = function (w) {
  const { bones: b, root } = this.model
  if (!b?.head || !b.neck || !(w > 0.002)) return
  const top = b.head.children[0]
  if (!top) return
  _toPose.copy(this.orient).multiply(root.quaternion).invert()
  _wantDir.copy(this.shotAim ?? this.aimDir).applyQuaternion(_toPose).normalize()
  // Upright with respect to the aim: the body's up with the aim taken out of
  // it, then tipped toward the aim by the weld.
  _fix.set(0, 1, 0).addScaledVector(_wantDir, -_wantDir.y)
  if (_fix.lengthSq() < 1e-6) return // aiming straight up or down your own spine
  _fix.normalize()
  const weld = CFG.headWeld * Math.PI / 180
  _fix.multiplyScalar(Math.cos(weld)).addScaledVector(_wantDir, Math.sin(weld))
  for (let pass = 0; pass < 2; pass++) {
    // The head's up now, in the model root's space (rotations only).
    _chain.identity()
    for (let o = b.head; o && o !== root; o = o.parent) _chain.premultiply(o.quaternion)
    _barrel.copy(top.position).applyQuaternion(_chain).normalize()
    // Signed angle from it to the wanted up, about the body's right (+X).
    const a = Math.atan2(_barrel.y * _fix.z - _barrel.z * _fix.y, _barrel.y * _fix.y + _barrel.z * _fix.z) * w
    if (Math.abs(a) < 1e-4) break
    flex(b.neck, a * 0.4, root); flex(b.head, a * 0.6, root)
  }
}

/**
 * The bone mask's upper half. Lays the standing clip's first frame back over
 * every bone from the spine up (captured once at load, see upperHold in
 * model.js), so whatever the walk or run clip did to the chest and arms is
 * gone and _shoulder always starts from the same shape.
 *
 * The spine is held in the BODY's frame, not the pelvis's: its rotation is
 * solved against what the hips are doing this frame, so the chest stays put
 * while the run clip rolls and twists the pelvis underneath it. Held in the
 * pelvis's frame instead, every hip swing of the stride would be carried up
 * the chain and out of the end of the barrel. Allocation-free: copies only.
 */
Player.prototype._holdUpper = function () {
  const hold = this.model.hold
  if (!hold) return
  const { bones, quats } = hold
  for (let i = 1; i < bones.length; i++) bones[i].quaternion.copy(quats[i])
  // hips_now⁻¹ · hips_stand · spine_stand: the spine's pose in the body frame
  // equals the standing clip's, whatever the pelvis under it is doing.
  bones[0].quaternion.copy(this.model.bones.hips.quaternion).invert()
    .multiply(hold.hips).multiply(quats[0])
}

/**
 * Two hands on the pistol. _shoulder has already brought the gun up to the
 * cheek and onto the aim, rifle-fashion; this pushes the firing hand out along
 * the aim to arm's length and turns the wrist so the barrel lies on the aim
 * again. _support then brings the left hand in under the grip — an isosceles
 * pistol stance rather than a rifle held at the cheek.
 */
Player.prototype._pistol = function () {
  const b = this.model.bones
  if (!b.armR || !b.foreR) return
  const hand = this.mesh.userData.gunRoot.parent
  if (!hand?.isBone) return
  _aimW.copy(this.shotAim ?? this.aimDir).normalize()
  hand.getWorldPosition(_ikT).addScaledVector(_aimW, CFG.pistolReach)
  _pole.set(0.5, -1, 0).applyQuaternion(this.orient)
  reach(b.armR, b.foreR, hand, _ikT, _pole)
  // The wrist, last: the barrel runs down the fingers, so after the reach it
  // points along the forearm; turn the hand so it points down the aim.
  const gun = this.mesh.userData.gunRoot
  gun.updateWorldMatrix(true, false)
  _barrelW.set(0, 0, -1).transformDirection(gun.matrixWorld)
  _delta.setFromUnitVectors(_barrelW, _aimW)
  turnWorld(hand, _delta)
}

// How a gun is held in the shoulder. The directions are the GUN's own (right,
// up, down the barrel), so one set of numbers serves every aim; they are read
// off this rig by eye, with a ray behind the pad for the gap.
const POCKET_IN = 0.02    // m from the firing shoulder's joint to the butt pad: in
const POCKET_UP = 0.052   // toward the neck, up, and out in front of the joint by
const POCKET_OUT = 0.075  // the thickness of the armour on it
const CHEST_LEAN = 32 * Math.PI / 180  // the chest's own line, spine2 to neck, tipped down the barrel
const CHEST_SIDE = 6 * Math.PI / 180   // and over toward the gun
const PUMP_ROLL = 30 * Math.PI / 180   // the most the support shoulder rolls toward the hand's place
const GRIP_CURL = 25 * Math.PI / 180   // each finger joint closed round the grip and the pump

/**
 * A long gun in the shoulder (2026-11-25: the shotgun was held "in kind of a
 * funny 'shoot from the hip' way"). For any gun with a `butt` node (guns.js),
 * in place of _pistol, _support and _gaze; false, and nothing done, for a gun
 * without one or a rig short of a joint.
 *
 * _shoulder leaves the firing hand 0.2 m out to the right of the shoulder and
 * level with it. A short butt hides that; the shotgun's stuck out behind the
 * elbow. So this takes one thing from _shoulder, the line the barrel lies on —
 * the aim, or as far round to it as aimTurn let the gun come — and builds the
 * rest of the upper body on that line: chest, gun, arms, head. Built on the
 * line and not added to the stance, it is the SAME hold at every aim, standing,
 * running and in the tuck; only the waist bends to meet it.
 */
Player.prototype._brace = function () {
  const b = this.model.bones, { butt, support, gunRoot: gun } = this.mesh.userData
  const hand = gun.parent
  // No hold, no brace: curl relies on _holdUpper to reset the fingers each
  // frame, and without it they would wind up.
  if (!this.model.hold || !butt || !hand?.isBone || !b.spine1 || !b.spine2 || !b.neck || !b.head ||
    !b.armR || !b.foreR || !b.shldL || !b.armL || !b.foreL || !b.handL) return false

  // The frame. Up is the body's up, carried by the least turn that takes its
  // forward onto the barrel. The body's up with the barrel taken out of it is
  // the same thing at any ordinary aim, but it flips over where the aim passes
  // straight overhead, and the chest would go round with it.
  gun.updateWorldMatrix(true, false)
  const fwd = _bF.set(0, 0, -1).transformDirection(gun.matrixWorld)
  _ikQ.setFromUnitVectors(_ikU.copy(FWD).applyQuaternion(this.orient), fwd)
  const up = _bU.copy(UP).applyQuaternion(this.orient).applyQuaternion(_ikQ)
  const right = _bR.crossVectors(fwd, up)

  // The chest: its own line leaned into the gun, then turned about that line
  // to blade the shoulders, so both are measured and neither undoes the other.
  bonesLine(b.spine2, b.neck, _bA)
  _ikV.copy(up).multiplyScalar(Math.cos(CHEST_LEAN)).addScaledVector(fwd, Math.sin(CHEST_LEAN))
    .addScaledVector(right, Math.sin(CHEST_SIDE)).normalize()
  turnTwo(b.spine1, b.spine2, _ikQ.setFromUnitVectors(_bA, _ikV))
  bonesLine(b.spine2, b.neck, _bA)
  bonesLine(b.armL, b.armR, _ikU)
  _ikU.addScaledVector(_bA, -_ikU.dot(_bA))
  _ikV.copy(right).addScaledVector(_bA, -right.dot(_bA))
  const bladed = Math.atan2(_ikN.crossVectors(_ikU, _ikV).dot(_bA), _ikU.dot(_ikV))
  turnTwo(b.spine1, b.spine2, _ikQ.setFromAxisAngle(_bA, bladed - CFG.braceBlade * Math.PI / 180))

  // The firing hand, to where the butt lands in the pocket, elbow down and a
  // little out; then the wrist, so the gun lies square on its frame.
  bonesLine(b.armR, b.armL, _ikU)
  b.armR.getWorldPosition(_ikT).addScaledVector(_ikU, POCKET_IN)
    .addScaledVector(up, POCKET_UP).addScaledVector(fwd, POCKET_OUT)
  _ikV.copy(butt.position).add(butt.parent.position) // the pad from the hand, in the gun's frame
  _ikT.addScaledVector(right, -_ikV.x).addScaledVector(up, -_ikV.y).addScaledVector(fwd, _ikV.z)
  reach(b.armR, b.foreR, hand, _ikT, _pole.copy(right).multiplyScalar(0.45).sub(up))
  _ikQ.setFromRotationMatrix(_bM.makeBasis(right, up, _ikN.copy(fwd).negate()))
  turnHand(b.foreR, hand, _ikQ.multiply(gun.getWorldQuaternion(_ikQ2).invert()))

  // The support hand: the shoulder rolls toward its place first, then the arm
  // reaches with the elbow under the gun, and the palm and fingers close on it.
  support.getWorldPosition(_ikT)
  bonesLine(b.shldL, b.armL, _ikU)
  _ikV.subVectors(_ikT, b.shldL.getWorldPosition(_ikA)).normalize()
  const roll = Math.min(PUMP_ROLL, _ikU.angleTo(_ikV))
  _ikN.crossVectors(_ikU, _ikV)
  if (_ikN.lengthSq() > 1e-8) turnWorld(b.shldL, _ikQ.setFromAxisAngle(_ikN.normalize(), roll))
  reach(b.armL, b.foreL, b.handL, _ikT, _pole.copy(right).multiplyScalar(-0.3).sub(up))
  support.getWorldQuaternion(_ikQ).multiply(b.handL.getWorldQuaternion(_ikQ2).invert())
  turnHand(b.foreL, b.handL, _ikQ)
  // Fingers close toward the palm, a Mixamo hand's -X, from its own +Y.
  _ikQ.setFromAxisAngle(_ikN.set(0, 0, 1), GRIP_CURL)
  curl(hand, _ikQ, /thumb|index/i) // the trigger finger stays out
  curl(b.handL, _ikQ, /thumb/i)

  // The head, all three axes of it: the face (a Mixamo head's own +Z) down the
  // barrel with the chin on the stock, and the crown canted over the gun.
  const weld = CFG.headWeld * Math.PI / 180, cant = CFG.braceCant * Math.PI / 180
  const face = _ikU.copy(fwd).multiplyScalar(Math.cos(weld)).addScaledVector(up, -Math.sin(weld))
  const crown = _ikV.copy(up).multiplyScalar(Math.cos(cant)).addScaledVector(right, Math.sin(cant))
  crown.addScaledVector(face, -crown.dot(face)).normalize()
  _ikQ.setFromRotationMatrix(_bM.makeBasis(_ikN.crossVectors(crown, face), crown, face))
  turnTwo(b.neck, b.head, _ikQ.multiply(b.head.getWorldQuaternion(_ikQ2).invert()), CFG.headLook)
  return true
}

/**
 * The support hand on the gun. Two-bone IK on the left arm, reaching its
 * wrist for the gun's own support point (guns.js) — under the foregrip on a
 * long gun, under the grip on the pistol — with the elbow hinted down and out.
 * Out of reach, the arm straightens toward it and stops short; it never
 * stretches.
 */
Player.prototype._support = function () {
  const b = this.model.bones
  const grip = this.mesh.userData.support
  if (!b.armL || !b.foreL || !b.handL || !grip) return
  // The support shoulder rolls forward first, the way a shooter's does: the gun
  // is out past the right shoulder and the arm is short of it otherwise.
  if (b.shldL) flex(b.shldL, -CFG.supportReach * Math.PI / 180, this.model.root, TUCK_UP)
  grip.getWorldPosition(_ikT)
  _pole.set(-0.6, -1, 0).applyQuaternion(this.orient)
  reach(b.armL, b.foreL, b.handL, _ikT, _pole)
}

// Joints are turned about the BODY's own axes — +X right, -Z the way you are
// pointed — never about each bone's own. A Mixamo pelvis sits yawed inside the
// rig, so per-bone axes swing the two legs to different places. Shared axes
// keep the knees parallel and put them where the camera is looking.
const TUCK_RIGHT = new THREE.Vector3(1, 0, 0)
const TUCK_FWD = new THREE.Vector3(0, 0, -1)
const TUCK_UP = new THREE.Vector3(0, 1, 0)
const _chain = new THREE.Quaternion()
const _axis = new THREE.Vector3()
const _delta = new THREE.Quaternion()
const _barrel = new THREE.Vector3()
const _wantDir = new THREE.Vector3()
const _fix = new THREE.Vector3()
const _toPose = new THREE.Quaternion()
const _swing = new THREE.Quaternion()

/**
 * Curl up and present your legs, the shield posture the whole design rests on:
 * leg armor is the only health pool, so pointing your boots down the line of
 * travel IS the defence. The .glb has no fall clip to play — Mixamo wants an
 * Adobe login for one — so the pose is laid on the bones by hand.
 *
 * THE gotcha: AnimationMixer.update() writes every animated bone's rotation
 * outright, so this has to run after it. Posed first, it vanishes on the same
 * frame and leaves no trace that it ran.
 *
 * Each joint is a delta ON TOP of whatever the clip just produced, scaled by
 * `w`, so w=0 is the untouched animation and the easing comes free from the
 * same `tuck` weight the blocks used. Body-relative, not velocity-relative: in
 * flight the body is the reference and turning it is how a player aims the
 * armor, so locking the legs to the velocity would take that skill away.
 */
Player.prototype._tuck = function (w) {
  const { bones: b, root } = this.model
  if (!b || w < 0.002) return

  const D = Math.PI / 180 * w
  const hip = CFG.tuckHip * D
  const knee = CFG.tuckKnee * D
  const curl = CFG.tuckCurl * D
  const splay = CFG.tuckSplay * D
  const ankle = CFG.tuckAnkle * D
  const turn = (bone, angle, axis) => flex(bone, angle, root, axis)

  // Square up to the line of travel before anything else. The clip underneath
  // is a rifle idle: the rig stands BLADED, hips 44 degrees off the way it
  // faces and shoulders 20, which is right for standing and wrong for taking a
  // hit on both boots. Flexing on top of it wrings the tuck round to one side.
  // Measured live rather than dialled in, so a rig that already stands square
  // gets nothing done to it, and measured again after the hips move because
  // the chest rides on them.
  turn(b.hips, yawOf(b.hips, b.hipLat, root) * w, TUCK_UP)
  const chest = yawOf(b.spine2, b.chestLat, root) * w / 3
  turn(b.spine, chest, TUCK_UP); turn(b.spine1, chest, TUCK_UP); turn(b.spine2, chest, TUCK_UP)

  // Knees out to the sides FIRST, then up. Order matters and the order is the
  // whole point: flex first and the thigh is already pointing down the travel
  // line, so opening it afterwards only spins the leg about its own length.
  // Splayed first, the knees end up outside the torso, which is the only way
  // the pose reads from a camera sitting directly behind it — tucked straight
  // up, your own back hides both legs and you are back to a figure doing
  // nothing. It is also what a braced body does: you do not clamp your knees
  // together to take a hit.
  turn(b.hipL, splay, TUCK_FWD); turn(b.hipR, -splay, TUCK_FWD)
  // Thigh up is positive about the right axis; the knee closes the other way,
  // which is what flexion means.
  turn(b.hipL, hip); turn(b.hipR, hip)
  turn(b.kneeL, -knee); turn(b.kneeR, -knee)
  // Toes up, hard: it is the sole that meets the threat, and left alone the
  // boot trails off the end of the shin pointing at nothing.
  turn(b.footL, ankle); turn(b.footR, ankle)

  // Roll the spine over the knees. Split up the chain so it reads as a curl
  // and not as a hinge at the waist.
  turn(b.spine, -curl / 3); turn(b.spine1, -curl / 3); turn(b.spine2, -curl / 3)
  // ...and pick the head back up out of it, or he flies looking at his own boots.
  turn(b.neck, curl * 0.45); turn(b.head, curl * 0.45)

  // The arms are not the tuck's: the gun stays shouldered and on the aim in
  // flight as on the ground (_shoulder, after this).
}

// How much of the turn that puts the barrel on the aim is taken at the chest
// rather than at the firing shoulder. Chest-heavy on purpose: turning the torso
// carries both arms and the head round together, which is what a man tracking a
// target actually does, where all of it at the shoulder tears the support hand
// off the foregrip and leaves the head looking somewhere else.
const AIM_CHEST_SHARE = 0.62

/**
 * Shoulder the rifle and sight down it. Same machinery as _tuck — deltas laid on
 * the bones by hand, scaled by a weight, AFTER mixer.update() or they are gone
 * without a trace — and the same reason: the .glb has no aiming clip.
 *
 * The last step is MEASURED, not dialled, and that is the whole trick. The Idle
 * clip holds the gun pointing 85 degrees off the aim, nearly at the ground, and
 * holds the rig BLADED — hips 44 degrees off the way it faces. No fixed set of
 * angles can put the barrel on the aim through that, and the aim is a free
 * world-space vector anyway, so there is nothing to dial against. So the static
 * half only lifts the arms into a shouldered SHAPE; then the barrel's real
 * direction is read back off the bone chain and the residual is rotated out at
 * the chest and the shoulder. That composes with the blade rather than fighting
 * it: whatever the stance underneath is doing is already inside the measurement.
 *
 * Order is load-bearing here exactly as it is in the tuck, and for a subtler
 * reason. `flex` left-multiplies a bone's pose-space rotation, so on one chain
 * the LAST call is the OUTERMOST turn. The elbow has to close BEFORE the
 * shoulder opens: on this rig the gun is pointed down the finger bones, so the
 * barrel runs along the forearm, and once the forearm is forward the shoulder's
 * flare is a rotation about the axis the barrel is already lying on — it opens
 * the elbow out to the side and costs the aim nothing. Flare first and the flare
 * swings the muzzle out with it.
 */
Player.prototype._shoulder = function (w) {
  const { bones: b, root } = this.model
  if (!b || w < 0.002) return

  const D = Math.PI / 180 * w
  const turn = (bone, angle, axis) => flex(bone, angle, root, axis)

  // Elbows close first. This is the step that takes the muzzle off the ground.
  turn(b.foreR, CFG.aimElbow * D)
  turn(b.foreL, CFG.aimBrace * D)
  // Then they open out sideways — and this is the only part of the pose that
  // reads from a camera sitting directly behind you. An arm raised straight up
  // the front is an arm your own back hides, the same trap the tuck's knees hit.
  turn(b.armR, -CFG.aimFlare * D, TUCK_FWD)
  turn(b.armL, -CFG.aimCross * D, TUCK_FWD)
  // Firing arm carries the grip up to the chest, support arm reaches forward
  // under the barrel.
  turn(b.armR, CFG.aimShoulder * D)
  turn(b.armL, CFG.aimSupport * D)
  // Last on the support arm, so it yaws the already-folded forearm across the
  // body rather than the hanging upper arm. Without it the left hand finishes
  // half a metre to the left of a barrel that is in the RIGHT hand, and the arm
  // reads as reaching for nothing — which is worse than leaving it by his side.
  turn(b.armL, -CFG.aimReach * D, TUCK_UP)
  // Chin down behind the sights; the clavicle rides up with the elbow.
  turn(b.neck, -CFG.aimHead * D * 0.6); turn(b.head, -CFG.aimHead * D * 0.4)
  turn(b.shldR, -CFG.aimFlare * D * 0.25, TUCK_FWD)

  if (!b.spine2 || !b.armR) return

  // Where the barrel points NOW, walked up the bone chain rather than read off a
  // world matrix: same walk `flex` does, and it needs no matrix update mid-pose.
  // A rig with no hand bone to find keeps the gun on the BODY, outside the rig
  // entirely, and then this walk would run past the model root and fold the
  // body's own rotation into the answer. Nothing to correct in that case anyway.
  const gun = this.mesh.userData.gunRoot
  _chain.identity()
  let o = gun
  for (; o && o !== root; o = o.parent) _chain.premultiply(o.quaternion)
  if (o !== root) return
  _barrel.set(0, 0, -1).applyQuaternion(_chain).normalize() // the gun's own muzzle axis

  // The aim, brought into the space the TUCK_* axes live in — the model root's,
  // which is the body turned by modelYaw.
  _toPose.copy(this.orient).multiply(root.quaternion).invert()
  _wantDir.copy(this.shotAim ?? this.aimDir).applyQuaternion(_toPose).normalize()

  _swing.setFromUnitVectors(_barrel, _wantDir)
  let ang = 2 * Math.atan2(Math.hypot(_swing.x, _swing.y, _swing.z), _swing.w)
  if (ang < 1e-4) return
  _fix.set(_swing.x, _swing.y, _swing.z).normalize()
  // Capped, because the aim is free: it can sit behind you while you crawl the
  // other way, and no shoulder turns that far. Past the cap the barrel lags the
  // aim, which is honest — the shot itself is cast from the body, not the gun.
  ang = Math.min(ang, CFG.aimTurn * Math.PI / 180) * w
  turn(b.spine2, ang * AIM_CHEST_SHARE, _fix)
  turn(b.armR, ang * (1 - AIM_CHEST_SHARE), _fix)
}

/**
 * How far `bone` is turned about the body's up, judged by a lateral axis of its
 * own (hip joint to hip joint, shoulder to shoulder). Zero means square to the
 * way you are pointed. Returns the angle that cancels it.
 */
function yawOf(bone, lateral, root) {
  if (!bone || !lateral) return 0
  _chain.identity()
  for (let o = bone; o && o !== root; o = o.parent) _chain.premultiply(o.quaternion)
  _axis.copy(lateral).applyQuaternion(_chain)
  return Math.atan2(-_axis.z, -_axis.x) // the rig's left sits on -X when square
}

/**
 * Turn `bone` by `angle` about a body axis, on top of the rotation it already
 * has. The axis has to be expressed in the bone's PARENT space, so undo every
 * rotation between the model root and it — including the armature node, which
 * on a Mixamo export carries the whole Z-up-to-Y-up conversion. Doing the same
 * thing through world space gives an identical answer (the body's own rotation
 * cancels out of both ends) at the cost of a matrix update nobody needs.
 */
function flex(bone, angle, root, about = TUCK_RIGHT) {
  if (!bone || !angle) return
  _chain.identity()
  for (let o = bone.parent; o && o !== root; o = o.parent) _chain.premultiply(o.quaternion)
  _axis.copy(about).applyQuaternion(_chain.invert())
  bone.quaternion.premultiply(_delta.setFromAxisAngle(_axis, angle))
}

const _ikA = new THREE.Vector3()
const _ikB = new THREE.Vector3()
const _ikC = new THREE.Vector3()
const _ikT = new THREE.Vector3()
const _ikU = new THREE.Vector3()
const _ikV = new THREE.Vector3()
const _ikN = new THREE.Vector3()
const _pole = new THREE.Vector3()
const _aimW = new THREE.Vector3()
const _barrelW = new THREE.Vector3()
const _ikQ = new THREE.Quaternion()
const _ikQ2 = new THREE.Quaternion()
const _parentQ = new THREE.Quaternion()
const _half = new THREE.Quaternion()
// _brace: the gun's frame, the chest's own line, and the frame as a matrix.
const _bF = new THREE.Vector3()
const _bU = new THREE.Vector3()
const _bR = new THREE.Vector3()
const _bA = new THREE.Vector3()
const _bM = new THREE.Matrix4()

/**
 * Rotate `bone` by the world-space rotation `q`, on top of what it has:
 * local' = parent⁻¹ · q · parent · local.
 */
function turnWorld(bone, q) {
  bone.parent.getWorldQuaternion(_parentQ)
  bone.quaternion.premultiply(_ikQ2.copy(_parentQ).premultiply(q).premultiply(_parentQ.invert()))
}

/** The world direction from one bone to another, as a unit vector. */
function bonesLine(from, to, out) {
  return to.getWorldPosition(out).sub(from.getWorldPosition(_ikC)).normalize()
}

/**
 * Turn `lower` by the world rotation `q`, half of it done by the bone above
 * so that it bends rather than hinges. `w` is how much of `q` to do.
 */
function turnTwo(upper, lower, q, w = 1) {
  _half.identity().slerp(q, w / 2)
  turnWorld(upper, _half); turnWorld(lower, _half)
}

/**
 * Turn `hand` by the world rotation `q`, with half of q's roll about the
 * forearm done BY the forearm, as a man's is. All of it at the wrist wrings
 * the cuff like a wet towel.
 */
function turnHand(fore, hand, q) {
  const line = bonesLine(fore, hand, _ikU), s = q.w < 0 ? -1 : 1
  _half.setFromAxisAngle(line, Math.atan2(s * (q.x * line.x + q.y * line.y + q.z * line.z), s * q.w))
  turnWorld(fore, _half) // carries the hand round with it, so take it back out
  turnWorld(hand, _half.invert().premultiply(q))
}

/** Close a hand's fingers by `q` at every joint, but for the ones `open` names. */
function curl(hand, q, open) {
  for (const finger of hand.children) {
    if (!finger.isBone || open.test(finger.name)) continue
    for (let o = finger; o; o = o.children[0]) o.quaternion.premultiply(q)
  }
}

/**
 * Two-bone IK, analytic, world space: bend `fore` so shoulder-to-wrist is the
 * distance to `target`, swing `upper` so the wrist lands on it, then roll the
 * whole arm about that line so the elbow points toward `pole`. Bone lengths
 * are measured live, so it works at whatever scale the rig is at.
 */
function reach(upper, fore, hand, target, pole) {
  upper.updateWorldMatrix(true, true)
  upper.getWorldPosition(_ikA); fore.getWorldPosition(_ikB); hand.getWorldPosition(_ikC)
  const l1 = _ikA.distanceTo(_ikB), l2 = _ikB.distanceTo(_ikC)
  if (l1 < 1e-5 || l2 < 1e-5) return
  const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, _ikA.distanceTo(target)))

  // 1. The elbow. Interior angle now, and the one that spans d.
  _ikU.subVectors(_ikA, _ikB); _ikV.subVectors(_ikC, _ikB)
  _ikN.crossVectors(_ikU, _ikV)
  if (_ikN.lengthSq() < 1e-12) _ikN.crossVectors(_ikU, pole) // straight arm: bend toward the pole
  if (_ikN.lengthSq() < 1e-12) return
  _ikN.normalize()
  const now = _ikU.angleTo(_ikV)
  const want = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))))
  _ikQ.setFromAxisAngle(_ikN, want - now)
  turnWorld(fore, _ikQ)
  _ikC.sub(_ikB).applyQuaternion(_ikQ).add(_ikB) // where the wrist went

  // 2. Swing the upper arm so the wrist lands on the target...
  _ikU.subVectors(_ikC, _ikA).normalize()
  _ikV.subVectors(target, _ikA).normalize()
  _ikQ.setFromUnitVectors(_ikU, _ikV)
  _ikB.sub(_ikA).applyQuaternion(_ikQ) // the elbow, relative to the shoulder

  // 3. ...then roll about the shoulder-target line to put the elbow toward the
  // pole. Both projected flat onto the plane across that line first.
  _ikB.addScaledVector(_ikV, -_ikB.dot(_ikV))
  _ikN.copy(pole).addScaledVector(_ikV, -pole.dot(_ikV))
  if (_ikB.lengthSq() > 1e-12 && _ikN.lengthSq() > 1e-12) {
    _ikB.normalize(); _ikN.normalize()
    _ikQ.premultiply(_ikQ2.setFromUnitVectors(_ikB, _ikN))
  }
  turnWorld(upper, _ikQ)
}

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
