import * as THREE from 'three'
import { CFG } from './config.js'

const UP = new THREE.Vector3(0, 1, 0)
const FWD = new THREE.Vector3(0, 0, -1)
const RIGHT = new THREE.Vector3(1, 0, 0)
const D2R = Math.PI / 180
const KNEE_OUT = 0.25 // the stance's knees track out over the toes, this much of the way to the side

// Joints are turned about the BODY's own axes — +X right, -Z the way you are
// pointed — never about each bone's own. A Mixamo pelvis sits yawed inside the
// rig, so per-bone axes swing the two legs to different places. Shared axes
// keep the knees parallel and put them where the camera is looking.
const TUCK_RIGHT = new THREE.Vector3(1, 0, 0)
export const TUCK_FWD = new THREE.Vector3(0, 0, -1)
export const TUCK_UP = new THREE.Vector3(0, 1, 0)
const _chain = new THREE.Quaternion()
const _axis = new THREE.Vector3()
const _delta = new THREE.Quaternion()

/** `o`'s rotation in `root`'s space: every local rotation from `o` up to, not including, `root`. */
export function rotIn(o, root, out) {
  out.identity()
  for (let x = o; x && x !== root; x = x.parent) out.premultiply(x.quaternion)
  return out
}

/**
 * How far `bone` is turned about the body's up, judged by a lateral axis of its
 * own (hip joint to hip joint, shoulder to shoulder). Zero means square to the
 * way you are pointed. Returns the angle that cancels it.
 */
export function yawOf(bone, lateral, root) {
  if (!bone || !lateral) return 0
  _axis.copy(lateral).applyQuaternion(rotIn(bone, root, _chain))
  return Math.atan2(-_axis.z, -_axis.x) // the rig's left sits on -X when square
}

/**
 * Turn `bone` by `angle` about a body axis, on top of the rotation it already
 * has. The axis has to be expressed in the bone's PARENT space, so undo every
 * rotation between the model root and it — including the armature node, which
 * on a Mixamo export carries the whole Z-up-to-Y-up conversion. Doing the same
 * thing through world space gives an identical answer (the body's own rotation
 * cancels out of both ends) at the cost of a matrix update nobody needs.
 * Also lays the corpse's afloat posture (fx.js).
 */
export function flex(bone, angle, root, about = TUCK_RIGHT) {
  if (!bone || !angle) return
  _axis.copy(about).applyQuaternion(rotIn(bone.parent, root, _chain).invert())
  bone.quaternion.premultiply(_delta.setFromAxisAngle(_axis, angle))
}

/**
 * Procedural upper-body stance, flight tuck, gun shouldering, bracing, and
 * two-bone arm IK for rigged characters. Installed onto Player.prototype.
 */
export function installPose(Player) {
  const P = Player.prototype
// How fast the smoothed ground speed chases the real one, 1/s. Raw per-frame
// speed is jittery — frame times wobble and the hull projection shortens the odd
// step — and the timescale it feeds goes straight into the legs, so it is worth
// a tenth of a second of lag to keep the cadence steady.
const GROUND_SMOOTH = 10

/** Drive a rigged model's clips from the same states the blocks use. */
P._poseModel = function (dt) {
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
  //   legs and hips — the locomotion clip, the stance standing still, then the
  //                   flight tuck on top;
  //   spine and up  — a fixed stance (_holdUpper), then the gun put on the aim.
  // The arms never see the walk or run clip, so they cannot swing with it.
  //
  // The IK below works in world space, and update() only copies the body's
  // place onto the mesh after this returns; copy it first so the bones and the
  // aim agree about where the body is THIS frame.
  this.mesh.position.copy(this.pos)
  this.mesh.quaternion.copy(this.orient)
  this._holdUpper()
  const stand = this.pose.stand
  this._stance(stand * stand * (3 - 2 * stand))
  this._standTall()
  this._tuck(this.pose.tuck)
  // The shoulder is NOT faded by the tuck any more: the tuck no longer touches
  // the arms, so the gun stays up and on the aim through a jump as well.
  //
  // Carry and trigger are the LOUDER of the two, never the sum: they are one
  // pose at two weights, and adding them would fold the elbow twice and turn the
  // barrel past the aim. So walking shoulders the rifle and firing takes it the
  // rest of the way, with no seam where they meet.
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
P._standTall = function () {
  const { bones: b, root } = this.model
  if (!b?.spine || !CFG.standTall) return
  const a = CFG.standTall * Math.PI / 180
  flex(b.spine, a * 0.5, root); flex(b.spine1, a * 0.3, root); flex(b.spine2, a * 0.2, root)
}

/**
 * A rifleman standing his ground (2026-12-08: "locked knees, no forward
 * lean"). The Idle clip stands square and straight-legged, feet side by side
 * and three centimetres into the floor. This puts the support foot forward,
 * bends the knees, drops the hips to keep both soles on the floor, and hinges
 * the body forward at them so the chest rides out over the front foot. Laid on
 * the clip's legs at weight `w` (pose.stand, standing on a surface), so the
 * walk and run clips get the legs back as it fades.
 *
 * The hinge is the hips' and carries everything above. _brace then sets the
 * chest's line on the gun absolutely, so what the hinge moves is the chest's
 * BASE, forward, and the back straightens to meet it instead of rounding: the
 * difference from 2026-11-16's "totally hunched over, like he's looking at the
 * ground". The head stays up on the sights (_brace, _gaze); only the waist
 * leans.
 *
 * Then the legs are solved back down to the floor: each ankle to the clip's
 * footprint, moved along the stagger and lifted to stand on its sole; the hips
 * lowered as far as bends the knees by stanceKnee on average; each leg reached
 * with its knee forward over the toes; each foot turned back to the clip's so
 * the sole lies flat.
 */
P._stance = function (w) {
  const { bones: b, root } = this.model
  if (!(w > 0.002) || b.sole == null) return // a rig it cannot stand (model.js soleOf)
  for (let i = 0; i < LEG.length; i++) _legKeep[i].copy(b[LEG[i]].quaternion)
  _hipsKeep.copy(b.hips.position)

  const up = _sU.copy(UP).applyQuaternion(this.orient)
  const fwd = _sF.copy(FWD).applyQuaternion(this.orient)
  const right = _sR.copy(RIGHT).applyQuaternion(this.orient)
  b.footL.getWorldQuaternion(_soleL); b.footR.getWorldQuaternion(_soleR)
  const stand = this.pos.dot(up) - CFG.playerRadius + b.sole
  b.footL.getWorldPosition(_ankL).addScaledVector(fwd, CFG.stanceStep / 2)
  _ankL.addScaledVector(up, stand - _ankL.dot(up))
  b.footR.getWorldPosition(_ankR).addScaledVector(fwd, -CFG.stanceStep / 2)
  _ankR.addScaledVector(up, stand - _ankR.dot(up))

  // The hinge, the hips back to keep the weight between the feet, then down:
  // world moves, taken into the hips' parent's frame, whatever it turns and scales.
  flex(b.hips, -CFG.stanceLean * D2R, root)
  b.hips.parent.updateWorldMatrix(true, false)
  _m3.setFromMatrix4(_sM.copy(b.hips.parent.matrixWorld).invert())
  b.hips.position.add(_sD.copy(fwd).multiplyScalar(-CFG.stanceBack).applyMatrix3(_m3))
  const bend = (CFG.stanceKnee + CFG.stanceGather * this.pose.crouch) * D2R
  b.hips.position.add(_sD.copy(up).multiplyScalar(-(sink(b.hipL, b.kneeL, b.footL, _ankL, up, bend) +
    sink(b.hipR, b.kneeR, b.footR, _ankR, up, bend)) / 2).applyMatrix3(_m3))

  reach(b.hipL, b.kneeL, b.footL, _ankL, _pole.copy(fwd).addScaledVector(right, -KNEE_OUT))
  reach(b.hipR, b.kneeR, b.footR, _ankR, _pole.copy(fwd).addScaledVector(right, KNEE_OUT))
  turnWorld(b.footL, _soleL.multiply(b.footL.getWorldQuaternion(_ikQ).invert()))
  turnWorld(b.footR, _soleR.multiply(b.footR.getWorldQuaternion(_ikQ).invert()))

  for (let i = 0; i < LEG.length; i++) b[LEG[i]].quaternion.slerp(_legKeep[i], 1 - w)
  b.hips.position.lerp(_hipsKeep, 1 - w)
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
P._gaze = function (w) {
  const { bones: b, root } = this.model
  if (!b?.head || !b.neck || !(w > 0.002)) return
  const headUp = b.headUp ?? b.head.children[0]?.position
  if (!headUp) return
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
    _barrel.copy(headUp).applyQuaternion(rotIn(b.head, root, _chain)).normalize()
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
P._holdUpper = function () {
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
P._pistol = function () {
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
  if (b.gripR) close(b.gripR, GRIP_CURL, true)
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
const GRIP_CURL = [25 * D2R]  // each firing-hand finger joint closed round the grip
const CUP_CURL = [15 * D2R, 35 * D2R, 20 * D2R] // the pistol's support fingers, round the firing hand
// Where the support thumb points, metres off the middle knuckle in the gun's
// frame: ahead, up, and over to the near side, which is the handguard's lower
// near edge. The hand's tilt puts the thumb's root well below the gun, so that
// edge is as far up the side as it reaches.
const THUMB_AHEAD = 0.07
const THUMB_RISE = 0.02
const THUMB_SIDE = 0.05

/**
 * A long gun in the shoulder (2026-11-25: the shotgun was held "in kind of a
 * funny 'shoot from the hip' way"). For any gun with a `butt` node (guns.js),
 * in place of _pistol, _support and _gaze; false, and nothing done, for a gun
 * without one or a rig short of a joint.
 *
 * _shoulder leaves the firing hand 0.2 m out to the right of the shoulder and
 * level with it. A short butt hides that; the shotgun's stuck out behind the
 * elbow. So this takes one thing from _shoulder, the line the barrel lies on —
 * the aim, or as far off the way the body faces as aimTurn lets it — and builds the
 * rest of the upper body on that line: chest, gun, arms, head. Built on the
 * line and not added to the stance, it is the SAME hold at every aim, standing,
 * running and in the tuck; only the waist bends to meet it.
 */
P._brace = function () {
  const b = this.model.bones, { butt, support, gunRoot: gun } = this.mesh.userData
  const hand = gun.parent
  // No hold, no brace: the turns below are laid on what _holdUpper puts back
  // each frame, and without it they would wind up.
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

  // The support hand. The node is where the middle knuckle closes on the
  // handguard and how the palm lies against it (guns.js), so the hand's whole
  // turn is the node's, and the wrist goes wherever that turn puts the knuckle
  // on the node. Reaching the wrist for the node itself, palm turned by hand,
  // left it hanging under the gun, open, for every long gun (2026-12-08).
  // The shoulder rolls toward the wrist's place first, then the arm reaches
  // with the elbow under the gun, then the hand turns and the fingers close.
  // A hand short of a full finger set (model.js handGrip) has no knuckle to
  // place, and reaches its wrist for the node.
  const grip = b.gripL
  support.getWorldQuaternion(_gripQ)
  _ikT.copy(support.getWorldPosition(_gripP))
  if (grip) _ikT.sub(_ikA.copy(grip.knuckle).applyQuaternion(_gripQ.multiply(grip.turn)))
  bonesLine(b.shldL, b.armL, _ikU)
  _ikV.subVectors(_ikT, b.shldL.getWorldPosition(_ikA)).normalize()
  const roll = Math.min(PUMP_ROLL, _ikU.angleTo(_ikV))
  _ikN.crossVectors(_ikU, _ikV)
  if (_ikN.lengthSq() > 1e-8) turnWorld(b.shldL, _ikQ.setFromAxisAngle(_ikN.normalize(), roll))
  reach(b.armL, b.foreL, b.handL, _ikT, _pole.copy(right).multiplyScalar(-0.3).sub(up))
  turnHand(b.foreL, b.handL, _gripQ.multiply(b.handL.getWorldQuaternion(_ikQ2).invert()))
  if (grip) {
    close(grip, support.userData.curl, false)
    // The thumb forward and up onto the near side. Left as the bind pose has
    // it, the hand's tilt stood it up off the gun like a hitchhiker's.
    aimThumb(grip, _gripP.addScaledVector(fwd, THUMB_AHEAD).addScaledVector(up, THUMB_RISE)
      .addScaledVector(right, -THUMB_SIDE).sub(grip.thumb.getWorldPosition(_ikA)).normalize())
  }
  if (b.gripR) close(b.gripR, GRIP_CURL, true) // the trigger finger stays out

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
 * The support hand on the pistol. Two-bone IK on the left arm, reaching its
 * wrist for the gun's own support point (guns.js), cupped under the grip,
 * with the elbow hinted down and out; then the fingers close round the firing
 * hand. Out of reach, the arm straightens toward it and stops short; it never
 * stretches. A long gun only comes here when _brace cannot hold it (a rig
 * short of a joint), and its support node is the middle knuckle's place, so
 * that is where the wrist lands.
 */
P._support = function () {
  const b = this.model.bones
  const grip = this.mesh.userData.support
  if (!b.armL || !b.foreL || !b.handL || !grip) return
  // The support shoulder rolls forward first, the way a shooter's does: the gun
  // is out past the right shoulder and the arm is short of it otherwise.
  if (b.shldL) flex(b.shldL, -CFG.supportReach * Math.PI / 180, this.model.root, TUCK_UP)
  grip.getWorldPosition(_ikT)
  _pole.set(-0.6, -1, 0).applyQuaternion(this.orient)
  reach(b.armL, b.foreL, b.handL, _ikT, _pole)
  // Fingers closed round the firing hand, not splayed under it, and the thumb
  // laid forward along the frame instead of standing up off it.
  if (b.gripL) {
    close(b.gripL, CUP_CURL, false)
    this.mesh.userData.gunRoot.updateWorldMatrix(true, false)
    aimThumb(b.gripL, _ikV.set(0, 0, -1).transformDirection(this.mesh.userData.gunRoot.matrixWorld))
  }
}

const _barrel = new THREE.Vector3()
const _wantDir = new THREE.Vector3()
const _fix = new THREE.Vector3()
const _toPose = new THREE.Quaternion()
const _swing = new THREE.Quaternion()
const _front = new THREE.Vector3()
const _cut = new THREE.Quaternion()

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
P._tuck = function (w) {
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
// off the foregrip and leaves the head looking somewhere else. Split down the
// back, so it bends rather than kinks: aimed down a wall the turn is over 100
// deg, and on one bone that folded the chest in two. Turns about one axis add,
// so the barrel lands where it did.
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
P._shoulder = function (w) {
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

  if (!b.spine1 || !b.spine2 || !b.armR) return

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
  // Capped off the way the BODY faces, never off where the stance left the
  // barrel: no shoulder points a gun behind you. Past the cap the barrel stops
  // at it, on the way to the aim, which is honest — the shot itself is cast
  // from the body, not the gun. Capping the turn instead counted from the
  // clip's shouldered shape, which is a rig's own: the pilot's points the
  // barrel high, and a 55 deg turn left it 24 deg over a level aim and 64 off
  // one down a wall (2026-12-07).
  _front.copy(FWD).applyQuaternion(_swing.copy(root.quaternion).invert())
  const off = _front.angleTo(_wantDir), cap = CFG.aimTurn * Math.PI / 180
  if (off > cap) {
    _cut.identity().slerp(_swing.setFromUnitVectors(_front, _wantDir), cap / off)
    _wantDir.copy(_front).applyQuaternion(_cut)
  }

  _swing.setFromUnitVectors(_barrel, _wantDir)
  let ang = 2 * Math.atan2(Math.hypot(_swing.x, _swing.y, _swing.z), _swing.w)
  if (ang < 1e-4) return
  _fix.set(_swing.x, _swing.y, _swing.z).normalize()
  ang *= w
  turn(b.spine1, ang * AIM_CHEST_SHARE / 2, _fix)
  turn(b.spine2, ang * AIM_CHEST_SHARE / 2, _fix)
  turn(b.armR, ang * (1 - AIM_CHEST_SHARE), _fix)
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
const _gripQ = new THREE.Quaternion()
const _gripP = new THREE.Vector3()
// _stance: the legs as the clip left them, for the fade; the body's axes; the
// feet's targets and turns; a step; the hips' parent's inverse.
const LEG = ['hips', 'hipL', 'kneeL', 'footL', 'hipR', 'kneeR', 'footR']
const _legKeep = LEG.map(() => new THREE.Quaternion())
const _hipsKeep = new THREE.Vector3()
const _sU = new THREE.Vector3()
const _sF = new THREE.Vector3()
const _sR = new THREE.Vector3()
const _sD = new THREE.Vector3()
const _ankL = new THREE.Vector3()
const _ankR = new THREE.Vector3()
const _soleL = new THREE.Quaternion()
const _soleR = new THREE.Quaternion()
const _sM = new THREE.Matrix4()
const _m3 = new THREE.Matrix3()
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

/**
 * Close a hand's fingers onto its palm from the hand as modelled (their bind
 * turn): each joint turned about the hand's own curl axis (model.js handGrip)
 * by `angles[k]`, k counting joints out from the knuckle, the last angle
 * standing for any past it. The axis is the hand's, laid on every joint, which
 * holds because a finger only bends about it. Set, not added, so nothing winds
 * up whatever ran before. The thumb is left as it is, and the index finger too
 * if `trigger`.
 */
function close(grip, angles, trigger) {
  const js = grip.joints
  for (let i = 0; i < js.length; i++) {
    const j = js[i]
    if (trigger && j.index) continue
    j.bone.quaternion.copy(j.rest).premultiply(_ikQ.setFromAxisAngle(grip.curl, angles[Math.min(j.k, angles.length - 1)]))
  }
}

/**
 * How far to lower the hips for this leg to reach `target` with its knee bent
 * by `bend`: the hip-to-ankle distance a two-bone leg has at that bend, held
 * against the hip's offset from the target across `up`.
 */
function sink(hip, knee, foot, target, up, bend) {
  hip.getWorldPosition(_ikA); knee.getWorldPosition(_ikB); foot.getWorldPosition(_ikC)
  const l1 = _ikA.distanceTo(_ikB), l2 = _ikB.distanceTo(_ikC)
  const reach2 = l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(bend)
  _ikU.subVectors(_ikA, target)
  const v = _ikU.dot(up)
  return v - Math.sqrt(Math.max(0, reach2 - (_ikU.lengthSq() - v * v)))
}

/** Turn a hand's thumb, from its root, so it lies along the world direction `dir`. */
function aimThumb(grip, dir) {
  turnWorld(grip.thumb, _ikQ.setFromUnitVectors(bonesLine(grip.thumb, grip.thumbEnd, _ikU), dir))
}

/**
 * Two-bone IK, analytic, world space: bend `fore` so shoulder-to-wrist is the
 * distance to `target`, swing `upper` so the wrist lands on it, then roll the
 * whole arm about that line so the elbow points toward `pole`. Bone lengths
 * are measured live, so it works at whatever scale the rig is at.
 */
function reach(upper, fore, hand, target, pole) {
  upper.updateWorldMatrix(true, true)
  _ikA.setFromMatrixPosition(upper.matrixWorld); _ikB.setFromMatrixPosition(fore.matrixWorld); _ikC.setFromMatrixPosition(hand.matrixWorld)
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

}
