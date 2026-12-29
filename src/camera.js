import * as THREE from 'three'
import { CFG } from './config.js'

export const MIN_REACH = 1.1   // never end up inside the player's own head
const SKIN = 0.45       // stand-off so the near plane doesn't clip the rock
const FOCUS = 140       // far enough that the boom's own swing barely turns the view
// How far the lens keeps square off a wall its own line meets: the near
// plane's corners are 0.18 m from it at the plain fov.
const NEAR_CLEAR = 0.2
// But never more than this far back along the line: met at a graze, the wall
// can end long before it would be that near, and holding off its plane pulled
// a crawl's camera in by 6 m for a wall it was nowhere near. Also how far past
// the lens lensRoom looks, so a wall coming into the sweep starts at no pull.
const NEAR_PAD = 1.5

/**
 * How much of a line from the body the lens can have: up to `len`, but kept
 * NEAR_CLEAR square off the first thing the line meets. Square, not along the
 * line: a wall met at a slant is a long way down the line from being clear.
 */
function lensRoom(world, from, dir, len) {
  const hit = world.sweep(from, dir, len + NEAR_PAD)
  if (!hit) return len
  const back = Math.min(NEAR_PAD, NEAR_CLEAR / Math.max(1e-3, -hit.normal.dot(dir)))
  return Math.min(len, Math.max(0, hit.point.distanceTo(from) - back))
}

// The boom refuses to point into the surface you are gripping: it rotates up
// until the camera clears the FACE by MIN_CLEAR — the face, not the body, which
// floats playerRadius above it; measuring from the body lifted the boom while
// you were still looking level and dropped the figure to the bottom of the
// frame at rest. LIFT_CAP stops the swing where no rotation can win — aim up
// your own normal and the camera would have to come out under the rock — and
// past it the sweep pulls the boom in short instead.
//
// CFG.camLookGive is how much of that lift the view direction is allowed to keep
// — the one dial here worth arguing with, so it has a slider. Every degree of it
// drops the body a degree further down frame and brings the crosshair a degree
// back toward the middle. At the default 8 the body bottoms out 22 deg below the
// view axis (boots at 29) and the crosshair tops out 32 above, both inside a
// 36 deg half-frame. Measured, not guessed — scratchpad/angles.mjs prints the
// pair against pitch.
const MIN_CLEAR = 1.0
// Was 0.70 (40 deg), and past it the camera went INTO the rock: aiming 70 deg
// or more up off your face put the lens inside the stone (measured 2026-10-07),
// which with no pitch stop was easy to end up in and read as a stuck camera.
// Aim straight up the normal needs about 81 deg of swing to clear, and the aim
// now stops at 85 deg (player.js _look), so 86 always wins.
const LIFT_CAP = 1.5

const _camUp = new THREE.Vector3()
const _upState = new THREE.Vector3(0, 1, 0) // the carried roll, across frames
const _prevUp = new THREE.Vector3(0, 1, 0)
const _delta = new THREE.Quaternion()
const _right = new THREE.Vector3()
const _axis = new THREE.Vector3()
const _tgt = new THREE.Vector3()
const _prevPos = new THREE.Vector3()
const _view = new THREE.Vector3()
const _viewUp = new THREE.Vector3()
const _off = new THREE.Vector3()
const _want = new THREE.Vector3()
const _anchor = new THREE.Vector3()
const _focus = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()

// Eased boom length, kept across frames so collision doesn't pop.
let reach = CFG.camDist
// Eased boom lift, likewise: see below for why it cannot be applied raw.
let lifted = 0
// First frame of all, so the spawn below is treated as the teleport it is.
let fresh = true
// The landing level roll: player.landT last frame (a fresh landing restarts
// it), seconds into the roll or null, its length, and its eased progress.
let landSeen = null
let landClock = null
let landDur = 0
let landS = 0
// The chase camera's own eased pose, kept apart from the camera because zoom
// blends the camera away from it: the boom carries on easing underneath, so
// letting go of the zoom lands back on a chase cam that is already caught up.
const tpPos = new THREE.Vector3()
const tpQuat = new THREE.Quaternion()
const _eye = new THREE.Vector3()
const _fpQuat = new THREE.Quaternion()
// The lens without zoom, eased toward the flight boost. Zoom divides it after.
let fovBase = CFG.fov

/**
 * How long the boom actually is this frame, after the sweep cut it and the ease
 * caught up. main.js fades the body with it (see fadeBody), because how much of
 * the screen your own suit covers is a function of this and nothing else.
 *
 * Read it, don't recompute it from camera.position.distanceTo(player.pos): the
 * camera also carries camPosSmooth lag and the height/shoulder offsets, so that
 * distance disagrees with the boom by up to half a metre exactly when the boom
 * is moving, which is when the fade is.
 */
export function boomReach() { return reach }

/** Snap the camera on the next updateCamera() call (spawn, arena switch, deploy). */
export function resetCamera() {
  fresh = true
  landSeen = null
  landClock = null
}

// The horizon settles back level with the surface when nobody is rolling. Its
// contract with the aim is the crawl heading's, for the same reason: bodyUp
// square to the aim is sin(angle between) long, so inside LEVEL_DEAD the target
// direction is noise and the settle stops rather than spinning on the spot.
const LEVEL_DEAD = 0.10   // 6 deg off the normal
const LEVEL_EASE = 2.5    // 1/s, proportional term so it eases out at the end

// A LANDING levels on a clock instead (2026-10-23), alongside the body's own
// landing settle (player.js _settleLanding), and with its own timing because it
// was the bigger half of the wait. Measured over 20 scripted landings on Blocks
// (tools/land.mjs): with the body already settling in 0.27 s the camera still
// took 1.4 s median, 2.8 p90, to stop turning (now 0.38 and 0.55, the body and
// this together). Fly in looking down at the face and the level you land in
// can be 170 deg round the aim from the one you arrived with, and at
// rollLevel's 92 deg/s that was two seconds of the view slowly turning over
// while you tried to shoot. Same final horizon as before;
// it just gets there in landSettle, stretched only so far as keeps the roll
// under LAND_ROLL at its peak (a smoothstep peaks at 1.5x its average).
const LAND_ROLL = 540 * Math.PI / 180   // rad/s peak: 9 deg a frame at 60 Hz
// The chase cam's rotation smoothing while that runs. At camRotSmooth's 7
// (tau 0.14 s) the view went on turning 0.27 s after the roll had finished; 20
// left 0.13 s; 40 (tau 0.025) leaves 0.05. A const, not a slider: it only
// exists to keep up with landSettle.
const LAND_ROT = 40
const LAND_TAIL = 0.15    // s the boost outlives the roll, so the slow dial
                          // takes back over a pose that has caught up

/**
 * Chase cam built on the player's world-space aim, not on their body.
 *
 * That split is the whole point. Crossing an edge rolls the body onto a new
 * face; the camera's UP follows, so the horizon banks. Its look DIRECTION does
 * not, so a shot you had lined up is still lined up on the other side of the
 * edge. There is no world "up" anywhere in here — the player's own surface is
 * the only reference, which is the bet the design is making.
 *
 * THE FRAMING RULE: the body holds one fixed place in frame — camHeight/camDist
 * below the view axis, camShoulder/camDist to the side — in every state, and
 * the aim gets whatever is left over. It used to be the other way round: the
 * camera looked at a point 140 m down the aim FROM THE BODY, so the body was
 * only incidentally in shot, and anything that moved the camera off the boom
 * slid it out of frame. Two things did, constantly: the old clearance lift
 * translated the camera up the surface normal, and a rock in the way cut the
 * boom short. Measured over crawling, looking around and landing, the figure
 * was off screen in 31% of frames and 92% of crawling ones.
 *
 * It holds now because every offset is expressed in the camera's own basis and
 * SCALES WITH THE BOOM, so the direction from camera to body doesn't care how
 * long the boom is; and because the clearance lift rotates the view axis along
 * with the boom instead of sliding the camera off it.
 *
 * Which way the body FACES is none of the camera's business: it faces the
 * carried crawl heading, which can be a long way off the aim, and the shot is
 * composed the same either way.
 */
export function updateCamera(camera, player, world, dt, zoom = null) {
  const aim = player.aimDir

  // A spawn or a respawn TELEPORTS the body, and nothing tells the camera: it is
  // seeded once, 6 m back down the aim, which on a rock is about a metre UNDER
  // the face. Every rock material is FrontSide, so from in there you look
  // straight through the rock and the floor is simply not drawn — "no floor
  // until you move", because moving is what finally eases the camera out, ten
  // frames later. So resolve a teleport frame with no easing at all: the lift,
  // the boom's collision pull-in, the position and the orientation all land on
  // their solved values at once. dt is clamped to 50 ms and jumpSpeed is the
  // fastest you can legitimately travel, so 5 m in one frame is a teleport and
  // nothing else.
  const warped = fresh || _prevPos.distanceTo(player.pos) > 5
  _prevPos.copy(player.pos)
  fresh = false

  // Roll is CARRIED, not recomputed. Rotate the camera's up by exactly the
  // rotation the surface just made, then nudge it back square to the aim.
  //
  // Deriving it fresh from bodyUp each frame looks equivalent and isn't: it
  // has a singularity wherever the aim lines up with the surface normal, and
  // crossing an edge walks straight into it. The up vector flips and the whole
  // view snaps over. Carrying it has no such point.
  //
  // Except while a landing levels (below), which owns the roll outright. The
  // body's own swing onto the face is up to 130 deg about whatever axis it
  // happens to be, and carried into a 0.3 s landing it rolled the view at 611
  // deg/s — 10 deg in one frame — sometimes the long way round to a level that
  // was nearer the other way. The carry is there for crawling, frame to frame;
  // a landing is one known rotation to one known level, and the level roll
  // below takes it the short way. Nothing is recomputed: it still turns the
  // carried up, about the aim, by a share of what is left.
  const landed = player.landT !== null && (landSeen === null || player.landT < landSeen)
  landSeen = player.landT
  if (landed) { landClock = 0; landDur = -1; landS = 0 }
  if (warped || !player.grounded || player.rollCmd) landClock = null
  else if (landClock !== null) landClock += dt
  const leveling = landClock !== null && landS < 1

  _delta.setFromUnitVectors(_prevUp, player.bodyUp)
  _prevUp.copy(player.bodyUp)
  if (!leveling) _upState.applyQuaternion(_delta)

  // Q/E while you are gripping a surface. The face has spoken for every axis of
  // the body already — bodyUp IS the normal — so the twist goes on the camera's
  // carried up instead: one more rotation, about the AIM axis. That axis is the
  // whole trick. Rotating about the aim cannot move the aim, so the horizon goes
  // round as far as you like and the crosshair stays on the same rock. And it is
  // ADDED to the carry rather than recomputed from anything, so the surface's
  // rotation and yours simply compose: a twist you set survives a crawl over an
  // edge, which is the case a recomputed up would snap on.
  //
  // The BODY stays planted, deliberately. It is seated by projecting onto the
  // host's convex hull and standing off playerRadius along the normal, so rolling
  // the figure about an axis that lies along the face buries a shoulder in the
  // rock, and _orientBody/_settleHeading would spend every frame undoing it. You
  // are gripping with your hands and turning your head: the figure holding still
  // against the face is the cue that says you have not let go.
  if (warped) {
    // Teleported: there is no previous frame to carry from, so take the body's
    // frame outright. A cut is the one place recomputing is right — the carry's
    // singularity is about what happens frame to frame, and there is no frame to
    // frame here. You come back level with whatever you are lying on.
    _upState.copy(player.bodyUp)
  } else if (player.grounded && player.rollCmd) {
    _upState.applyAxisAngle(aim, player.rollCmd * CFG.rollSpeed * dt)
  } else if (leveling) {
    // Landing: level against the face itself, not the still-rolling bodyUp —
    // that target swings round the aim as the body comes down (it flipped 160
    // deg in 0.1 s on a steep landing) where the face's does not. Each frame
    // takes the eased share of what is LEFT, so a mouse move or an edge along
    // the way is absorbed and it still ends on the level.
    _tgt.copy(player.normal).addScaledVector(aim, -player.normal.dot(aim))
    let a = 0
    if (_tgt.lengthSq() > LEVEL_DEAD * LEVEL_DEAD) {
      _tgt.normalize()
      a = Math.atan2(_axis.crossVectors(_upState, _tgt).dot(aim), _upState.dot(_tgt))
    }
    if (landDur < 0) landDur = Math.max(CFG.landSettle, 1.5 * Math.abs(a) / LAND_ROLL)
    const u = landDur > 0 ? Math.min(1, landClock / landDur) : 1
    const s = u * u * (3 - 2 * u)
    // Capped at the same peak, which hands off never reaches. Crawl over an
    // edge mid-roll and the target jumps; near the end the share is nearly all
    // of it, which put 11.8 deg on one frame. Whatever the cap holds back is
    // left to rollLevel once the clock runs out.
    const turn = a * (s - landS) / (1 - landS)
    const cap = LAND_ROLL * dt
    if (turn) _upState.applyAxisAngle(aim, Math.max(-cap, Math.min(cap, turn)))
    landS = s
  } else if (CFG.rollLevel > 0) {
    // Hands off Q/E, so the horizon settles back level with the frame the body
    // is in: the face you are gripping, or in flight the body itself.
    //
    // A landing needs this. You arrive in the attitude you were tumbling in —
    // deliberately — and the carried up keeps it, so WITHOUT this you crawl away
    // with the rock standing on its side and no input of yours ever puts it
    // back: measured 121 deg off the face after one ordinary jump, which is
    // exactly the "camera not staying level with my shoulders" report. It is also
    // what makes the roll above safe to hand out, because a twist you asked for
    // and a cant a landing gave you are the SAME quantity in here — one
    // mechanism puts both right, and the roll costs nothing but the seconds you
    // hold the key.
    _tgt.copy(player.bodyUp).addScaledVector(aim, -player.bodyUp.dot(aim))
    if (_tgt.lengthSq() > LEVEL_DEAD * LEVEL_DEAD) {
      _tgt.normalize()
      const a = Math.atan2(_axis.crossVectors(_upState, _tgt).dot(aim), _upState.dot(_tgt))
      // Rate-capped so it can never snap, proportional near the end so it eases
      // out instead of stopping dead. At the default that is 92 deg/s of
      // involuntary camera at worst — under where people start to complain — and
      // a 120 deg cant is gone in about 1.3 s.
      const rate = Math.min(LEVEL_EASE * Math.abs(a), CFG.rollLevel)
      if (a) _upState.applyAxisAngle(aim, Math.sign(a) * Math.min(Math.abs(a), rate * dt))
    }
  }

  _camUp.copy(_upState).addScaledVector(aim, -_upState.dot(aim))
  if (_camUp.lengthSq() < 1e-8) {
    // The aim swung onto the roll axis itself. Any square vector will do.
    _camUp.crossVectors(aim, player.bodyUp)
    if (_camUp.lengthSq() < 1e-8) {
      // Axis-selection fallback: never collinear with aim (unlike (z, x, y) on cube diagonals).
      _camUp.set(Math.abs(aim.y) < 0.9 ? 0 : 1, Math.abs(aim.y) < 0.9 ? 1 : 0, 0).cross(aim)
    }
  }
  _camUp.normalize()
  _upState.copy(_camUp)

  _right.crossVectors(aim, _camUp).normalize()

  // Height and shoulder as fractions of the boom, which is what makes them a
  // place in the frame rather than a distance in the world.
  const h = CFG.camHeight / CFG.camDist
  const s = CFG.camShoulder / CFG.camDist

  // How far to swing the boom up out of the surface. It all happens in the
  // (aim, _camUp) plane: boom(a) = -cos(a)·aim + sin(a)·camUp with the height
  // offset square to it, so the camera's height over the face comes out as
  // A·cos(a) + B·sin(a), and the smallest lift that clears is one atan2 and one
  // acos away. Rotating is the point — the old code translated the camera up the
  // normal instead, which bought the same clearance and cost the frame.
  let lift = 0
  if (player.grounded) {
    const up = player.bodyUp
    const A = -aim.dot(up) + h * _camUp.dot(up)
    const B = _camUp.dot(up) + h * aim.dot(up)
    const need = (MIN_CLEAR - CFG.playerRadius) / CFG.camDist - s * _right.dot(up)
    const R = Math.hypot(A, B)
    if (A < need && R > 1e-6) {
      const phi = Math.atan2(B, A)
      // acos of a clamped ratio also covers "no angle clears it at all", where
      // the best available is the top of the circle.
      const c = Math.acos(Math.max(-1, Math.min(1, need / R)))
      // The smallest lift that clears, always counted the same way round the
      // circle. Taking the NEARER of the two directions instead reverses where
      // the carried roll passes square to the body — which is exactly what
      // crawling under a fixed aim walks through — and the boom snapped 80 deg
      // in one frame: 379 deg/s of involuntary camera, against 9 before.
      let a = phi - c
      if (a < 0) a = phi + c < 0 ? a + 2 * Math.PI : 0
      lift = Math.min(a, LIFT_CAP)
    }
  }

  // Ease into it. The lift is camera rotation like any other, and its target
  // moves as fast as bodyUp does — a sharp edge under a fast surfaceSmooth threw
  // 137 deg/s of it, well past where people start to complain. Both the boom and
  // the view axis are built from the eased value, so the body's place in frame is
  // exactly as fixed as it was; only the clearance arrives a frame or two late,
  // and the sweep is already there for that.
  const rotK = landClock !== null ? Math.max(CFG.camRotSmooth, LAND_ROT) : CFG.camRotSmooth
  lifted = warped ? lift : lifted + (lift - lifted) * (1 - Math.exp(-rotK * dt))

  const look = Math.max(0, lifted - CFG.camLookGive)
  const cl = Math.cos(lifted), sl = Math.sin(lifted)
  const ck = Math.cos(look), sk = Math.sin(look)

  _view.copy(aim).multiplyScalar(ck).addScaledVector(_camUp, -sk).normalize()
  _viewUp.copy(aim).multiplyScalar(sk).addScaledVector(_camUp, ck).normalize()
  _off.copy(aim).multiplyScalar(h * sl - cl)
    .addScaledVector(_camUp, sl + h * cl)
    .addScaledVector(_right, s)

  const span = _off.length()
  const nominal = span * CFG.camDist
  _off.divideScalar(span)

  // Measure the clear line from a little above the body — a ray from the centre
  // of a player lying flat starts inside the stand-off and finds the rock at
  // once — but hang the camera off the body itself, so the body keeps its place
  // in frame even when a rock cuts the boom to a metre.
  _anchor.copy(player.pos).addScaledVector(player.bodyUp, 0.4)

  let free = nominal
  const blocked = world.sweep(_anchor, _off, nominal + SKIN)
  if (blocked) {
    free = Math.min(nominal, Math.max(MIN_REACH, blocked.point.distanceTo(_anchor) - SKIN))
  }
  // That line is not the camera's, though: it runs 0.4 m off it, and in a
  // crease, where bodyUp leans away from the next wall, it passes that wall by
  // while the camera's own line goes through. Met at a slant, as a wall beside
  // you is, SKIN along the boom is next to nothing square to it, and the camera
  // stood behind the wall with half the frame black (tools/camera-check.mjs:
  // 3-7% of frames near creases on every closed map). So the camera's own line
  // is held clear too (lensRoom). That only ever shortens the boom, and only
  // where the line above left the lens through a wall or within NEAR_CLEAR of
  // one. Not held to MIN_REACH: the body fades below it, and a wall can't.
  free = lensRoom(world, player.pos, _off, free)

  // Pull IN quickly, ease back OUT slowly. Instant pull-in avoided clipping
  // but popped the view every time new geometry entered the boom; 40 ms is
  // fast enough that a clip never lasts more than a frame or two.
  const rate = free < reach ? 25 : 4
  reach = warped ? free : reach + (free - reach) * (1 - Math.exp(-rate * dt))
  _want.copy(player.pos).addScaledVector(_off, reach)

  if (warped) tpPos.copy(_want)
  else tpPos.lerp(_want, 1 - Math.exp(-CFG.camPosSmooth * dt))

  // Point down the view axis from wherever the camera actually ended up. The old
  // code looked at a spot 140 m down the aim FROM THE BODY, and that is what tied
  // the frame to the boom: move the camera off the boom by any means and the
  // figure slid. A direction that never asks where the camera is cannot.
  _focus.copy(tpPos).addScaledVector(_view, FOCUS)
  _m.lookAt(tpPos, _focus, _viewUp)
  _q.setFromRotationMatrix(_m)
  if (warped) tpQuat.copy(_q)
  else tpQuat.slerp(_q, 1 - Math.exp(-rotK * dt))
  // The boost outlives the roll by LAND_TAIL, so the eased pose has caught up
  // before the slower dial takes back over.
  if (landClock !== null && landS >= 1 && landClock >= landDur + LAND_TAIL) landClock = null

  // RIGHT-CLICK ZOOM. `ads` is 0 at the hip and 1 at the eye, already eased by
  // main.js. At the eye the camera sits in the head and looks EXACTLY down the
  // aim, with no lag and no lift: the boom's smoothing is what makes a chase
  // cam pleasant and an optic sway, and the lift exists to keep a body in frame
  // that is not drawn up here. Up is the chase cam's carried up, so the horizon
  // does not turn as you raise the gun.
  const ads = zoom?.ads ?? 0
  if (ads > 0) {
    // Keep the eye inside the room so aiming down near a corner doesn't clip
    // the 0.1 m near plane through a FrontSide wall.
    const eyeHit = world.sweep(player.pos, _camUp, CFG.adsEye + 0.15)
    const eyeDist = eyeHit ? Math.max(0, eyeHit.point.distanceTo(player.pos) - 0.15) : CFG.adsEye
    _eye.copy(player.pos).addScaledVector(_camUp, eyeDist)
    _focus.copy(_eye).add(aim)
    _m.lookAt(_eye, _focus, _camUp)
    _fpQuat.setFromRotationMatrix(_m)
    // The camera reaches the eye well before the lens has finished narrowing.
    // Blend both at the same rate and the zoom is already 2x while the lens is
    // still behind your own head, which then fills the screen.
    const at = Math.min(1, ads * 2.5)
    camera.position.lerpVectors(tpPos, _eye, at)
    camera.quaternion.slerpQuaternions(tpQuat, _fpQuat, at)
  } else {
    camera.position.copy(tpPos)
    camera.quaternion.copy(tpQuat)
  }

  // Everything that projects a world point onto the screen — the crosshair, the
  // marker's on-screen size — runs before the renderer does, and the renderer is
  // what normally refreshes these two. Without them the reticle is placed with
  // LAST frame's camera: 4 px out while the view is still, 45 while it rolls.
  camera.updateMatrixWorld()
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert()

  // Widening the lens with speed is most of what sells a jump as fast. Not
  // through an optic, though: zoomed, the base is the plain fov.
  const t = Math.min(1, player.vel.length() / Math.max(1, CFG.jumpSpeed))
  const targetFov = CFG.fov + CFG.fovFlightBoost * t
  fovBase = warped ? targetFov : fovBase + (targetFov - fovBase) * (1 - Math.exp(-5 * dt))
  const base = fovBase + (CFG.fov - fovBase) * ads
  // Magnification is the half-angle's tangent divided, eased in log space so
  // 1x to 8x feels even rather than all happening at the end.
  const mag = Math.pow(Math.max(1, zoom?.mag ?? 1), ads)
  const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(base) / 2) / mag)
  const fov = THREE.MathUtils.radToDeg(2 * half)
  if (Math.abs(camera.fov - fov) > 1e-3) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }
}
