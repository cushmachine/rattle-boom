import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { armTint, armShine } from './model.js'
import { BodyLight, dim, undim } from './shade.js'
import { CFG } from './config.js'
import { flex, yawOf, rotIn, TUCK_FWD, TUCK_UP } from './pose.js'

// What a hit and a kill LOOK like on a body (2026-10-08).
//
// The playtest: kills were "not that satisfying". What the CS and CoD writing
// keeps coming back to is that the target has to visibly react to every round
// and that a kill ends in a physical finale, not a disappearance. Before this
// a body hit was a pink sphere swelling to six metres (which hid the hit it
// was marking) and a kill hid the body on the spot. So:
//
//   spray  — every round that lands on a body throws hot sparks back toward the
//            shooter and a few dark droplets out the far side, which then
//            drift, because nothing falls in here.
//   corpse — a kill copies the body exactly as it was, hands it the killing
//            shot's momentum and lets it tumble away, flashing white, then
//            fading out. (It burst in a big spray until the next playtest.)
//            Since 2026-12-07 it goes limp on the way: see LIMP.
//
// Everything is pooled: an AR burst into a body is ten sprays a second.

const SPARKS = 768
const DROPS = 320
const MISTS = 64
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _v = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _np = new THREE.Vector3() // neck position and up, for the headless leak
const _nu = new THREE.Vector3()
const _hide = new THREE.Matrix4().makeScale(0, 0, 0)
const _Y = new THREE.Vector3(0, 1, 0)

/** A soft round puff, white so a material's colour tints it. */
function puffTexture() {
  const N = 64
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')
  const r = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
  r.addColorStop(0, 'rgba(255,255,255,0.95)')
  r.addColorStop(0.45, 'rgba(255,255,255,0.45)')
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, N, N)
  return new THREE.CanvasTexture(c)
}

/** A random unit vector within `spread` radians of `axis`. */
function cone(out, axis, spread, rng = Math.random) {
  const z = Math.cos(spread) + (1 - Math.cos(spread)) * rng()
  const t = rng() * Math.PI * 2
  const r = Math.sqrt(Math.max(0, 1 - z * z))
  // Any basis square to the axis.
  _a.set(Math.abs(axis.x) < 0.9 ? 1 : 0, Math.abs(axis.x) < 0.9 ? 0 : 1, 0).cross(axis).normalize()
  _b.crossVectors(axis, _a)
  return out.copy(axis).multiplyScalar(z).addScaledVector(_a, r * Math.cos(t)).addScaledVector(_b, r * Math.sin(t))
}

const AHEAD = '/ahead' // on the key of a corpse copy that has not been drawn yet (warmAhead)

/** Every gun model under a cloned body visible (guns.js names their holders `<kind>-model`). */
function showGuns(root) {
  root.traverse(o => { if (/-model$/.test(o.name)) { for (let p = o; p && p !== root; p = p.parent) p.visible = true } })
}

// The limp body (2026-12-07, Charles: "the stiffness of the body model makes
// it look not that good"). The kill throws the body out of the pose it died
// in — head and neck whipped along the shot, the spine bent with it, arms and
// legs left behind by the shove and by the sudden spin — and then every joint
// springs, a little past, into the posture a body takes when nothing holds it
// up (FLOAT, drawn anew for each body). One damped spring per joint, no
// physics library: a spring is all the eye reads, and twenty of them cost
// nothing.
//
//   end   the joint the segment runs to: what the shot and the spin push on.
//         null is the crown of the head, a hand's fingers or a foot's toes
//   k     stiffness, times CFG.limpStiff squared; damping keeps CFG.limpDamp
//   kick  how far the segment's end is thrown along the shove (+) or left
//         behind by it (-), per CFG.limpKick
//   lag   how much of the body's sudden spin the segment misses
//   lim   degrees it may stray from its posture; for a hinge, [least, most]
//         bend, so a knee or an elbow never bends the wrong way. Each corpse's
//         posture strays up to a seventh of it at random, so no two hang alike
//
// The wrists are a touch firmer than the elbows. The tumble flings a hand out
// hardest of anything (it is turned as if a forearm long), and an elbow rests
// at whatever roll its forearm died with: once the support hand held the
// handguard palm up (pose.js _brace, 2026-12-08), a hand at 0.9 was still 14
// degrees out a second and a half into the spin.
const LIMP = [
  // role     end       k     kick   lag   lim
  ['spine',  'spine1',  1.6,  0.25,  0,    30],
  ['spine1', 'spine2',  1.6,  0.25,  0,    30],
  ['spine2', 'neck',    1.6,  0.25,  0,    30],
  ['neck',   'head',    1,    0.6,   0,    45],
  ['head',   null,      0.8,  0.5,   0,    45],
  ['shldL',  'armL',    1.6, -0.2,   0.1,  20],
  ['armL',   'foreL',   1,   -0.8,   0.3,  110],
  ['foreL',  'handL',   0.9, -0.7,   0.1,  [2, 145]],
  ['handL',  null,      1.15, -0.5,  0.1,  60],
  ['shldR',  'armR',    1.6, -0.2,   0.1,  20],
  ['armR',   'foreR',   1,   -0.8,   0.3,  110],
  ['foreR',  'handR',   0.9, -0.7,   0.1,  [2, 145]],
  ['handR',  null,      1.15, -0.5,  0.1,  60],
  ['hipL',   'kneeL',   1.2, -0.5,   0.3,  70],
  ['kneeL',  'footL',   1,   -0.5,   0.1,  [2, 150]],
  ['footL',  null,      0.9, -0.3,   0.1,  40],
  ['hipR',   'kneeR',   1.2, -0.5,   0.3,  70],
  ['kneeR',  'footR',   1,   -0.5,   0.1,  [2, 150]],
  ['footR',  null,      0.9, -0.3,   0.1,  40],
]
// Where it all relaxes to, in degrees: the neutral body posture astronauts
// drift into asleep (NASA's), but drawn fresh for every corpse from these
// ranges, because a single posture put every body down the same way. Laid on
// the standing clip's first frame, squared up, about the body's own axes
// (pose.js flex). The body: curl bends the spine forward (negative arches the
// back), nod the chin down, twist turns the spine about the body's up, lean
// tips it about its forward, turn swings the head about up. Each limb is drawn
// for each side on its own, so left and right differ: hip is the thigh lifted,
// splay the thigh out, ankle the toes pointed, armOut the upper arm out from
// the side, armUp the upper arm swung forward (negative: behind), both off
// the chest, wrist the hand dropped. Knee and elbow are the hinges' own bends.
const FLOAT = { curl: [-10, 35], nod: [-15, 35], twist: [-25, 25], lean: [-15, 15], turn: [-40, 40] }
const FLOAT_SIDE = {
  hip: [10, 85], splay: [0, 20], knee: [15, 120], ankle: [0, 35],
  armOut: [15, 80], armUp: [-45, 75], elbow: [20, 130], wrist: [35, 75],
}
const DEG = Math.PI / 180
const SPINE = ['spine', 'spine1', 'spine2']
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()
const _w = new THREE.Vector3() // the corpse's spin, in its own frame
const _j = new THREE.Vector3() // a bounce's shove, likewise
const _l = new THREE.Vector3()
const _c = new THREE.Vector3()
const _u = new THREE.Vector3()


/** `o`'s place in the corpse's frame. World matrices fresh; `inv` is the corpse's, inverted. */
const posIn = (o, inv, out) => out.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv)

/**
 * The bend at joint `k` between segment `u`→`k` and `k`→`e`, radians, and
 * into `out` the axis it bends about (unnormalised; zero when straight) and
 * into `seg` the segment `u`→`k`, both in the frame of `k`'s parent: the frame
 * a rotation of `k` is made in. `m` is the corpse, `inv` as posIn.
 */
function bendAt(u, k, e, m, inv, out, seg) {
  const a = posIn(u, inv, _u), b = posIn(k, inv, _l), c = posIn(e, inv, _c)
  rotIn(k.parent, m, _qa).invert()
  c.sub(b).applyQuaternion(_qa)
  b.sub(a).applyQuaternion(_qa)
  seg?.copy(b)
  out.crossVectors(b, c)
  return b.angleTo(c)
}

/** A hand's middle finger, a foot's toe: the far end of a bone with no joint of ours past it. */
function tipOf(b) {
  let mid = null, any = null
  b.traverse(o => {
    if (o === b || !o.isBone) return
    if (!mid && /mid(dle)?1/i.test(o.name)) mid = o
    any ??= o
  })
  return mid ?? any
}

/**
 * The posture each joint relaxes into, as local rotations: the standing
 * clip's first frame, squared up the way the tuck squares it (the clip stands
 * bladed), then this corpse's drawn posture `fv` (FLOAT) laid on with pose.js's
 * turns. Built for each corpse, as it depends on the draws, and left as it
 * found it. Also the bend axis of each hinge as that clip bends it, for a
 * knee or elbow that died dead straight and so has none of its own.
 */
function floatPose(B, byName, m, root, bones, clip, fv) {
  // Every bone the clip moves, not only ours: the pelvis and the twist bones
  // between our joints would otherwise bring the corpse's death into the
  // posture.
  const first = []
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.'), o = byName.get(t.name.slice(0, dot))
    if (o && t.name.slice(dot + 1) === 'quaternion') first.push([o, t.values])
  }
  // Put back afterwards: those, and every joint bent below whether the clip
  // moves it or not, or this corpse keeps the posture it builds.
  const kept = [...new Set([...first.map(([o]) => o), ...Object.values(B)])].filter(Boolean).map(o => [o, o.quaternion.clone()])
  // Each upper arm's line in its own frame, shoulder to elbow: fixed by the rig.
  m.updateMatrixWorld(true)
  let inv = new THREE.Matrix4().copy(m.matrixWorld).invert()
  const line = r => B[r] && B[r.replace('arm', 'fore')] &&
    posIn(B[r.replace('arm', 'fore')], inv, new THREE.Vector3()).sub(posIn(B[r], inv, _u)).applyQuaternion(rotIn(B[r], m, _qa).invert()).normalize()
  const arms = [['armL', -1, line('armL')], ['armR', 1, line('armR')]]
  for (const [o, v] of first) o.quaternion.fromArray(v)
  flex(B.hips, yawOf(B.hips, bones.hipLat, root), root, TUCK_UP)
  const chest = yawOf(B.spine2, bones.chestLat, root) / 3
  for (const r of SPINE) flex(B[r], chest, root, TUCK_UP)
  const square = rotIn(B.spine2, root, new THREE.Quaternion())

  // The head turns first, while it is upright: after the curl and the nod the
  // body's up runs out through an ear, and the same turn is a roll.
  flex(B.head, fv.turn * DEG, root, TUCK_UP)
  // The spine's three bones share each turn, as the tuck's do.
  for (const r of SPINE) {
    flex(B[r], -fv.curl * DEG / 3, root)
    flex(B[r], fv.twist * DEG / 3, root, TUCK_UP)
    flex(B[r], fv.lean * DEG / 3, root, TUCK_FWD)
  }
  flex(B.neck, -fv.nod * DEG / 2, root); flex(B.head, -fv.nod * DEG / 2, root)
  // What the curl, twist and lean did to the chest: the arms are drawn against
  // it, not the hips, or a curled back throws an arm swung behind it past
  // where a shoulder goes.
  const bent = rotIn(B.spine2, root, new THREE.Quaternion()).multiply(square.invert())
  // Out, then up, as the tuck does it and for its reason: up first and the
  // outward turn only spins the thigh about its own length.
  flex(B.hipL, fv.L.splay * DEG, root, TUCK_FWD); flex(B.hipR, -fv.R.splay * DEG, root, TUCK_FWD)
  flex(B.hipL, fv.L.hip * DEG, root); flex(B.hipR, fv.R.hip * DEG, root)
  flex(B.footL, -fv.L.ankle * DEG, root); flex(B.footR, -fv.R.ankle * DEG, root)
  // The upper arms are aimed, not turned: the clip already carries them
  // forward to its rifle, and a turn on top of that lifts them level and
  // stands the forearms straight up. The least swing onto the line keeps the
  // clip's twist, so the elbows still bend forward.
  for (const [r, side, a] of arms) {
    if (!a) continue
    const { armOut, armUp } = fv[r.slice(-1)], out = armOut * DEG, up = armUp * DEG
    const now = a.clone().applyQuaternion(rotIn(B[r], root, _qa))
    const want = _c.set(side * Math.sin(out), -Math.cos(out) * Math.cos(up), -Math.cos(out) * Math.sin(up)).applyQuaternion(bent)
    const axis = now.clone().cross(want)
    if (axis.lengthSq() > 1e-12) flex(B[r], now.angleTo(want), root, axis.normalize())
  }
  // Wrists dropped. A hand held level on its forearm is a hand holding the gun
  // on the aim: with the arms up in front, that read as a man still aiming.
  flex(B.handL, -fv.L.wrist * DEG, root); flex(B.handR, -fv.R.wrist * DEG, root)

  const f = { q: new Map(), h: new Map() }
  m.updateMatrixWorld(true)
  inv = new THREE.Matrix4().copy(m.matrixWorld).invert()
  LIMP.forEach(([r, end, , , , lim], n) => {
    const b = B[r], up = B[LIMP[n - 1]?.[0]]
    if (!b) return
    f.q.set(r, b.quaternion.clone())
    const h = new THREE.Vector3()
    if (Array.isArray(lim) && up && B[end] && bendAt(up, b, B[end], m, inv, h) > 5 * DEG) f.h.set(r, h.normalize())
  })
  for (const [o, was] of kept) o.quaternion.copy(was)
  return f
}

export class Fx {
  constructor(scene, world) {
    this.scene = scene
    this.world = world

    // Sparks: additive line segments, each a short streak along its own
    // velocity — a point sprite read as a soap bubble up close and a speck at
    // range; a streak reads as a spark at both. Faded by darkening the colour
    // (black adds nothing), so one material serves all of them.
    const sg = new THREE.BufferGeometry()
    this.sPos = new Float32Array(SPARKS * 6)
    this.sCol = new Float32Array(SPARKS * 6)
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3))
    sg.setAttribute('color', new THREE.BufferAttribute(this.sCol, 3))
    this.sparkPts = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }))
    this.sparkPts.frustumCulled = false
    scene.add(this.sparkPts)
    this.sparks = Array.from({ length: SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1 }))
    this.nextSpark = 0
    this._sparksActive = 0
    this._sparksDirty = false

    // Droplets (2026-11-16, restrained): small, matte and dark, each one
    // stretched along its own flight so it reads as a fleck of spray and not a
    // bead. They were glossy spheres up to 11 cm across — the trailer showed
    // them as a bowl of cherries round every kill. They shrink away fast.
    this.drops = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0x4a050c, emissive: 0x140103, roughness: 0.85, metalness: 0 }),
      DROPS,
    )
    this.drops.frustumCulled = false
    for (let i = 0; i < DROPS; i++) this.drops.setMatrixAt(i, _hide)
    this.drops.instanceMatrix.needsUpdate = true
    scene.add(this.drops)
    this.dropState = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, r: 0.05 }))
    this.nextDrop = 0
    this._dropsActive = 0

    // Mist: the main thing a hit shows now. A dark red puff on the exit side
    // that swells and is gone in a third of a second. Normal blending, not
    // additive: additive red vanishes against the bright walls.
    const puff = puffTexture()
    this.mists = Array.from({ length: MISTS }, () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: puff, color: 0x9a0f1c, transparent: true, opacity: 0, depthWrite: false,
      }))
      sp.visible = false
      scene.add(sp)
      return { sp, v: new THREE.Vector3(), life: 0, max: 1, r0: 0.2, r1: 0.6, a: 0.5 }
    })
    this.nextMist = 0

    this.corpses = []
  }

  /**
   * A round landing on a body. `dir` is the way the round was travelling.
   * Sparks come back off the armour toward the shooter; droplets carry on out
   * the far side.
   */
  spray(at, dir, k = 1) {
    _v.copy(dir).negate()
    const ns = Math.round(10 * k), nd = Math.round(2 * k)
    for (let i = 0; i < ns; i++) this._spark(at, cone(_s, _v, 1.1), 7 + Math.random() * 14 * Math.sqrt(k), 0.18 + Math.random() * 0.25)
    this._mist(at, dir, 1.4, 0.38, 0.26, 0.75 + 0.1 * k, 0.95)
    for (let i = 0; i < nd; i++) this._drop(at, cone(_s, dir, 0.6), 2 + Math.random() * 4, 0.35 + Math.random() * 0.3, 0.012 + Math.random() * 0.01)
  }

  /** A round chipping rock or plating: a short spit of sparks every way. */
  chip(at, k = 0.5) {
    for (let i = 0; i < Math.round(16 * k); i++) {
      _v.randomDirection()
      this._spark(at, _v, 3 + Math.random() * 9, 0.1 + Math.random() * 0.16)
    }
  }

  /** A head going: droplets mostly carried on along the shot, sparks every way. */
  gib(at, dir) {
    // A burst of mist carried on along the shot, a finer spray inside it.
    this._mist(at, dir, 2.2, 0.6, 0.3, 1.4, 1)
    this._mist(at, cone(_s, dir, 0.6), 3.2, 0.75, 0.2, 1.0, 0.9)
    for (let i = 0; i < 18; i++) this._drop(at, cone(_s, dir, 0.9), 2.5 + Math.random() * 8, 0.5 + Math.random() * 0.5, 0.012 + Math.random() * 0.012)
    for (let i = 0; i < 36; i++) {
      _v.randomDirection()
      this._spark(at, _v, 6 + Math.random() * 18, 0.25 + Math.random() * 0.4)
    }
  }

  _spark(at, dir, speed, life) {
    const s = this.sparks[this.nextSpark = (this.nextSpark + 1) % SPARKS]
    if (s.life <= 0) this._sparksActive++
    s.p.copy(at)
    s.v.copy(dir).multiplyScalar(speed)
    s.life = s.max = life
    this._sparksDirty = true
  }

  /** A puff of mist at `at`, drifting along `dir` at `speed`, from r0 to r1 m wide over `life`. */
  _mist(at, dir, speed, life, r0, r1, alpha) {
    const m = this.mists[this.nextMist = (this.nextMist + 1) % MISTS]
    m.sp.position.copy(at).addScaledVector(dir, 0.08)
    m.v.copy(dir).multiplyScalar(speed)
    m.life = m.max = life
    m.r0 = r0; m.r1 = r1; m.a = alpha
    m.sp.visible = true
  }

  _drop(at, dir, speed, life, r) {
    const d = this.dropState[this.nextDrop = (this.nextDrop + 1) % DROPS]
    if (d.life <= 0) this._dropsActive++
    d.p.copy(at)
    d.v.copy(dir).multiplyScalar(speed)
    d.life = d.max = life
    d.r = r
  }

  /**
   * The kill. `player` is the body that died, `dir` the way the killing shot
   * was going. The body is CLONED in the pose it died in — the original is
   * hidden by whoever owns it, exactly as before — and the clone is ours to
   * throw around and dispose.
   *
   * `headless`: the killing blow was a headshot (2026-10-08, by request). The
   * clone's head bone is collapsed to nothing, the head goes up in a burst of
   * droplets and sparks along the shot, and the neck keeps leaking a thin
   * stream that drifts off in zero-g as the body tumbles.
   */
  corpse(player, dir, { headless = false } = {}) {
    const made = this._clone(player)
    if (!made) return
    const { m } = made
    m.position.copy(player.mesh.position)
    m.quaternion.copy(player.mesh.quaternion)
    this.scene.add(m)
    this._throw(player, made, dir, headless)
  }

  /**
   * Compile, off the frame, the shaders a corpse of `player` will need (the
   * same materials made transparent, so new programs), and keep them: a
   * program is freed when its last material is, and the next kill would
   * build it again. Called by main.js whenever a body finishes dressing.
   * One per kind of body: its side's tint and whether it has the room's
   * reflection (only your own body does, world.js _bodyRig).
   */
  warm(player, compile) {
    if (!player.model) return []
    const env = (() => { let e = false; player.model.root.traverse(o => { if (o.material?.envMap) e = true }); return e })()
    const key = `${player.tint ? player.tint.getHexString() : 'plain'}/${env}`
    this.warmed ??= new Map()
    if (this.warmed.has(key)) return []
    const made = this._clone(player)
    if (!made) return []
    this.warmed.set(key, made) // held, never disposed: see above
    // Every gun out, not just the one in hand, on the corpse and on a plain
    // copy that shares the live body's own materials: main.js draws both
    // once, off screen, so the GPU has built what each will need.
    const live = this._clone(player, false)
    for (const m of [made.m, live.m]) showGuns(m)
    compile(made.m, this.scene)
    return [made.m, live.m]
  }

  /**
   * warm() for an arena still being built (src/ahead.js), into `store`: a map of
   * its own, that becomes the one above when the arena goes up. `dress` puts the
   * new reflection on a copy; so the plain copy needs materials of its own too,
   * held as long, or the bodies would find its programs gone when they change.
   * Until drawnAhead() they count for that alone, and warm() still does its own.
   */
  warmAhead(player, dress, store) {
    if (!player.model) return []
    const key = `${player.tint ? player.tint.getHexString() : 'plain'}/true` // a dressed body always has one
    if (store.has(key + AHEAD)) return []
    const made = this._clone(player)
    if (!made) return []
    const live = this._clone(player, true, false)
    for (const { m } of [made, live]) { dress(m); showGuns(m) }
    store.set(key + AHEAD, made)
    store.set(key + '/live', live)
    return [made.m, live.m]
  }

  /** Every copy in `store` has been drawn: warm() need not. */
  drawnAhead(store) {
    for (const [key, w] of [...store]) if (key.endsWith(AHEAD)) { store.delete(key); store.set(key.slice(0, -AHEAD.length), w) }
  }

  /** One of the corpse copies warm() holds on to. */
  isWarmCorpse(o) { return [...(this.warmed?.values() ?? [])].some(w => w.m === o) }

  /** Free warmed corpse clones on arena switch so old envMaps aren't retained. */
  disposeWarm(store = this.warmed) {
    if (!store) return
    for (const w of store.values()) {
      for (const mt of w.mats) mt.dispose()
      w.m.traverse(o => o.skeleton?.dispose())
    }
    store.clear()
  }

  /** Replace a retiring arena's reflections on any live tumbling corpses. */
  swapEnv(retiring, newEnv) {
    for (const c of this.corpses) {
      for (const mt of c.mats) {
        if (mt.envMap && retiring(mt.envMap)) mt.envMap = newEnv
        if (mt.sunlit || (mt.shine && retiring(mt.shine.value))) armShine(mt, null)
        undim(mt)
      }
      c.light = null
    }
  }

  /** The body's copy, posed as it is, with materials of its own, transparent (`clear`). */
  _clone(player, own = true, clear = own) {
    const src = player.mesh
    if (!src) return null
    // Object3D.copy deep-copies userData through JSON.stringify, and the body's
    // userData holds the guns themselves (player.js buildBody), so every kill
    // serialised three gun models, textures and all, through toDataURL: a
    // frame of a quarter second once the guns were textured (2026-11-16). The
    // corpse needs none of it; set it aside for the clone.
    const ud = src.userData
    src.userData = {}
    let m
    try { m = cloneSkinned(src) } finally { src.userData = ud }
    m.visible = true
    const mats = [], light = own && player.light ? new BodyLight().copy(player.light) : null // on DEEP and LATTICE: falling on it alone from here on
    // The guns' materials, which the kill flash leaves alone (update): the
    // clone still holds the live body's own until they are copied below.
    const gunMats = new Set(), gun = new Set()
    ud.gunRoot?.traverse(o => { if (o.material) for (const mt of [o.material].flat()) gunMats.add(mt) })
    const drop = []
    m.traverse(o => {
      if (o.isSprite || o.isLight) { drop.push(o); return }
      // Reset SELF layer so a corpse cloned from the local player during ADS
      // stays visible on the default camera layer.
      o.layers.set(0)
      // Visibility is left exactly as cloned. The body still carries the old
      // block figure, hidden once the rig loads; forcing every part visible
      // here brought it back on every corpse (playtest, 2026-10-08). Only the
      // root is switched on, above, because its owner hides it on death.
      if (o.material && own) {
        o.material = [o.material].flat().map(mt => {
          const c = mt.clone()
          // clone() drops onBeforeCompile: give the corpse its own uniform copy
          // so a team swap on the live player never recolours a flying corpse.
          if (mt.userData.tint) armTint(c, { value: mt.userData.tint.value.clone() })
          if (mt.shine || mt.sunlit) armShine(c, mt.shine?.value ?? null, mt.sunlit ? light : null)
          if (mt.day) { c.day = mt.day; dim(c, light) }
          mats.push(c)
          if (gunMats.has(mt)) gun.add(c)
          return c
        })
        if (o.material.length === 1) o.material = o.material[0]
      }
    })
    for (const o of drop) o.parent?.remove(o)
    for (const c of mats) {
      // What the flash fades back to; a material without one does not flash.
      if (c.emissive && !gun.has(c)) { c.userData.em = c.emissive.clone(); c.userData.ei = c.emissiveIntensity ?? 1 }
      if (clear) c.transparent = true
    }
    return { m, mats, light }
  }

  _throw(player, { m, mats, light }, dir, headless) {
    let neck = null
    if (headless) {
      m.updateMatrixWorld(true)
      // Found by the SOURCE rig's own bone names, whatever converter named them.
      const bones = player.model?.bones
      const head = bones?.head && m.getObjectByName(bones.head.name)
      neck = (bones?.neck && m.getObjectByName(bones.neck.name)) || head || null
      const at = new THREE.Vector3()
      if (head) { head.getWorldPosition(at); head.scale.setScalar(0.001) }
      else at.copy(m.position).addScaledVector(_s.set(0, 1, 0).applyQuaternion(m.quaternion), 0.65)
      this.gib(at, dir)
    }
    // Shoved along the shot, spun about an axis square to it: hit high, turn
    // over backwards. 7 m/s is a third of a second to clear its own length.
    const axis = new THREE.Vector3().crossVectors(dir, _a.randomDirection()).normalize()
    const spin = 6 + Math.random() * 4
    this.corpses.push({
      mesh: m, mats, light,
      vel: dir.clone().multiplyScalar(7),
      axis, spin, life: 2.4, max: 2.4, neck, leak: 0,
      limp: this._limp(player, m, dir, axis, spin),
    })
  }

  /**
   * The limp body's springs (LIMP), one per joint the rig has, wound from the
   * pose it died in toward its drawn posture (FLOAT) with the kill's shove and
   * spin already in them. Null for a body with no rig: the block figure tumbles stiff.
   * Each joint `{ bone, ... }`: hinges carry their bend `t` and
   * its target `tT`, the rest the target `T` and their rotation off it `r`,
   * which comes to rest at this corpse's scatter `b`.
   */
  _limp(player, m, dir, axis, spin) {
    // The same draws for every kill, rig or none: the trailer seeds the stream.
    // The posture this body comes to rest in (FLOAT), then per joint: how hard
    // the shot takes it, and which way its posture strays. None of it reads
    // the kill's shove or spin, so a body thrown nothing rests in the same pose.
    const draw = ([lo, hi]) => lo + (hi - lo) * Math.random()
    const fv = { L: {}, R: {} }
    for (const k in FLOAT) fv[k] = draw(FLOAT[k])
    for (const side of ['L', 'R']) {
      for (const k in FLOAT_SIDE) fv[side][k] = draw(FLOAT_SIDE[k])
    }
    const luck = LIMP.map(() => [0.6 + 0.8 * Math.random(), 2 * Math.random() - 1, 2 * Math.PI * Math.random()])
    const bones = player.model?.bones
    if (!bones?.hips?.isBone) return null
    const byName = new Map()
    m.traverse(o => { if (o.isBone) byName.set(o.name, o) })
    const B = {}
    for (const r of ['hips', ...LIMP.map(e => e[0])]) if (bones[r]?.isBone) B[r] = byName.get(bones[r].name)
    let root = B.hips
    while (root.parent && root.parent !== m) root = root.parent
    const clip = player.model.actions?.attached?.getClip()
    const fl = clip ? floatPose(B, byName, m, root, bones, clip, fv) : null
    m.updateMatrixWorld(true)
    const inv = new THREE.Matrix4().copy(m.matrixWorld).invert()

    _qb.copy(m.quaternion).invert()
    const shove = _j.copy(dir).applyQuaternion(_qb)
    _w.copy(axis).applyQuaternion(_qb).multiplyScalar(spin)
    const J = [], index = new Map()
    LIMP.forEach(([role, end, k, kick, lag, lim], n) => {
      const bone = B[role]
      if (!bone) return
      let pd = -1
      for (let o = bone.parent; o && o !== m && pd < 0; o = o.parent) pd = index.get(o) ?? -1
      const P = rotIn(bone.parent, m, new THREE.Quaternion())
      const j = {
        bone, pd, kick, k, sk: Math.sqrt(k), hinge: Array.isArray(lim),
        q0: bone.quaternion.clone(), Q: rotIn(bone, m, new THREE.Quaternion()),
        // Rotation from the driven joint above (or the corpse) down to this
        // one's parent, and where this joint sits in that joint's frame:
        // both fixed, as nothing between them moves.
        C: pd < 0 ? P.clone() : P.clone().premultiply(_qa.copy(J[pd].Q).invert()),
        p: posIn(bone, inv, new THREE.Vector3()), o: new THREE.Vector3(),
        a: null, len: 0, f: new THREE.Vector3(),
      }
      if (pd >= 0) j.o.subVectors(j.p, J[pd].p).applyQuaternion(_qa)
      // The segment the shot and the spin push on.
      if (role === 'head' && bones.headUp) { j.a = bones.headUp.clone(); j.len = 0.22 }
      else {
        const e = end ? B[end] : tipOf(bone)
        if (e) {
          const s = posIn(e, inv, new THREE.Vector3()).sub(j.p)
          j.len = s.length()
          if (j.len > 1e-3) j.a = s.applyQuaternion(_qa.copy(j.Q).invert()).normalize()
        }
      }
      if (j.hinge) {
        // A hinge bends one way about one axis: its bend as it died, its
        // own axis if it died bent, else the clip's, else the body's right.
        const knee = role.startsWith('knee'), up = B[LIMP[n - 1][0]], u = new THREE.Vector3()
        j.h = new THREE.Vector3()
        let t0 = up && B[end] ? bendAt(up, bone, B[end], m, inv, j.h, u) : 0
        const sense = fl?.h.get(role)
        if (t0 > 10 * DEG) {
          j.h.normalize()
          if (sense && j.h.dot(sense) < 0) { j.h.negate(); t0 = -t0 } // died bent backwards
        } else {
          const cross = j.h.clone()
          if (sense) j.h.copy(sense)
          else j.h.set(knee ? -1 : 1, 0, 0).applyQuaternion(rotIn(bone.parent, root, _qa).invert())
          if (u.lengthSq() > 1e-12) j.h.addScaledVector(u.normalize(), -j.h.dot(u))
          j.h.normalize()
          if (cross.dot(j.h) < 0) t0 = -t0
        }
        j.t0 = t0
        j.lo = lim[0] * DEG; j.hi = lim[1] * DEG
        j.t = Math.min(j.hi, Math.max(j.lo, t0))
        j.tT = fv[role.slice(-1)][knee ? 'knee' : 'elbow'] * DEG
      } else {
        j.T = fl?.q.get(role) ?? j.q0
        // Off its posture, as a rotation vector in its parent's frame.
        _qa.copy(j.T).invert().premultiply(j.q0)
        if (_qa.w < 0) _qa.set(-_qa.x, -_qa.y, -_qa.z, -_qa.w)
        const s = Math.hypot(_qa.x, _qa.y, _qa.z), ang = 2 * Math.atan2(s, _qa.w)
        j.r = new THREE.Vector3(_qa.x, _qa.y, _qa.z).multiplyScalar(s > 1e-9 ? ang / s : 2)
        j.max = Math.max(ang, lim * DEG)
        const [, z, turn] = luck[n], across = Math.sqrt(1 - z * z)
        j.b = new THREE.Vector3(across * Math.cos(turn), across * Math.sin(turn), z).multiplyScalar(lim * DEG / 7)
        j.v = new THREE.Vector3()
      }
      // The kill: the segment's end thrown along the shot or left behind by
      // it, and the spin the body took on all at once, which a loose limb
      // only catches up with.
      _c.set(0, 0, 0)
      if (j.a) _c.crossVectors(_l.copy(j.a).applyQuaternion(j.Q), shove).multiplyScalar(kick * luck[n][0] * CFG.limpKick)
      _c.addScaledVector(_w, -lag).applyQuaternion(P.invert())
      if (j.hinge) j.w = _c.dot(j.h); else j.v.copy(_c)
      index.set(bone, J.length)
      J.push(j)
    })
    return J.length ? J : null
  }

  /**
   * One frame of the limp body. `jolt`: the corpse's change of velocity off a
   * rock this frame, world frame, or null.
   */
  _sway(c, dt, jolt) {
    const J = c.limp
    const kk = CFG.limpStiff * CFG.limpStiff, cd = 2 * CFG.limpDamp * CFG.limpStiff
    _qb.copy(c.mesh.quaternion).invert()
    _w.copy(c.axis).applyQuaternion(_qb).multiplyScalar(c.spin)
    const w2 = _w.lengthSq()
    jolt?.applyQuaternion(_qb)
    for (const j of J) {
      // This frame's rotation and place of each joint in the corpse's frame,
      // parent first, so its children build on it.
      const pj = j.pd >= 0 ? J[j.pd] : null
      if (pj) { _qa.multiplyQuaternions(pj.Q, j.C); j.p.copy(j.o).applyQuaternion(pj.Q).add(pj.p) } else _qa.copy(j.C)
      j.Q.multiplyQuaternions(_qa, j.bone.quaternion)
      j.f.set(0, 0, 0)
      if (!j.a) continue
      _l.copy(j.a).applyQuaternion(j.Q)
      _qa.invert()
      // Flung out by the spin: the segment's middle pushed off the spin axis.
      // Turned as if no shorter than a forearm: a collarbone or a hand swings
      // the limb past it too, and judged by its own few centimetres it flaps.
      // No spin to fling with if the axis came out zero (_throw: a random
      // direction square to the shot, and once in a long while it is the shot).
      if (w2 > 1e-6) {
        _c.copy(j.p).addScaledVector(_l, j.len / 2)
        _c.addScaledVector(_w, -_c.dot(_w) / w2)
        j.f.crossVectors(_l, _c).multiplyScalar(w2 * CFG.limpSpin / Math.max(j.len, 0.25)).applyQuaternion(_qa)
      }
      // Off a rock, every limb carries on a moment after the body has turned.
      if (jolt) {
        _c.crossVectors(_l, jolt).multiplyScalar(-Math.abs(j.kick) * CFG.limpKick / 7).applyQuaternion(_qa)
        if (j.hinge) j.w += _c.dot(j.h); else j.v.add(_c)
      }
    }
    // Sub-stepped: main.js lets a slow frame run to 50 ms, and a spring this
    // stiff stepped that coarsely gains energy instead of losing it.
    const n = Math.max(1, Math.ceil(dt * 120 - 1e-9)), h = dt / n
    for (let s = 0; s < n; s++) {
      for (const j of J) {
        const kj = kk * j.k, cj = cd * j.sk
        if (j.hinge) {
          j.w += (j.f.dot(j.h) - kj * (j.t - j.tT) - cj * j.w) * h
          j.t += j.w * h
          if (j.t < j.lo) { j.t = j.lo; if (j.w < 0) j.w = 0 } else if (j.t > j.hi) { j.t = j.hi; if (j.w > 0) j.w = 0 }
          continue
        }
        j.v.multiplyScalar(1 - cj * h).addScaledVector(j.r, -kj * h).addScaledVector(j.b, kj * h).addScaledVector(j.f, h)
        j.r.addScaledVector(j.v, h)
        const a = j.r.length()
        if (a > j.max) {
          j.r.multiplyScalar(j.max / a)
          const out = j.v.dot(j.r) / (j.max * j.max)
          if (out > 0) j.v.addScaledVector(j.r, -out)
        }
      }
    }
    for (const j of J) {
      if (j.hinge) { j.bone.quaternion.setFromAxisAngle(j.h, j.t - j.t0).multiply(j.q0); continue }
      const a = j.r.length()
      if (a > 1e-9) _qa.setFromAxisAngle(_l.copy(j.r).divideScalar(a), a); else _qa.identity()
      j.bone.quaternion.multiplyQuaternions(_qa, j.T)
    }
  }

  update(dt) {
    // sparks (skip loop + 36 KB GPU upload when completely idle)
    if (this._sparksActive > 0 || this._sparksDirty) {
      let alive = 0
      for (let n = 0; n < SPARKS; n++) {
        const s = this.sparks[n]
        if (s.life <= 0) continue
        const i = n * 6
        s.life -= dt
        if (s.life <= 0) {
          this.sCol.fill(0, i, i + 6)
          continue
        }
        alive++
        s.p.addScaledVector(s.v, dt)
        s.v.multiplyScalar(Math.exp(-3 * dt))
        const k = s.life / s.max
        // Head where it is, tail where it was 40 ms ago: length is speed.
        this.sPos[i] = s.p.x; this.sPos[i + 1] = s.p.y; this.sPos[i + 2] = s.p.z
        this.sPos[i + 3] = s.p.x - s.v.x * 0.04; this.sPos[i + 4] = s.p.y - s.v.y * 0.04; this.sPos[i + 5] = s.p.z - s.v.z * 0.04
        // White hot, cooling through amber to nothing; the tail a step cooler.
        const r = k * 2, g = k * k * 1.6, b = k * k * k * 1.1
        this.sCol[i] = r; this.sCol[i + 1] = g; this.sCol[i + 2] = b
        this.sCol[i + 3] = r * 0.5; this.sCol[i + 4] = g * 0.3; this.sCol[i + 5] = b * 0.2
      }
      this._sparksActive = alive
      this._sparksDirty = false
      this.sparkPts.geometry.attributes.position.needsUpdate = true
      this.sparkPts.geometry.attributes.color.needsUpdate = true
    }

    // droplets: straight lines, no gravity, shrinking away, each drawn long
    // along its own velocity (skip loop + 20 KB GPU upload when idle)
    if (this._dropsActive > 0) {
      let alive = 0
      for (let n = 0; n < DROPS; n++) {
        const d = this.dropState[n]
        if (d.life <= 0) continue
        d.life -= dt
        if (d.life <= 0) {
          this.drops.setMatrixAt(n, _hide)
          continue
        }
        alive++
        d.p.addScaledVector(d.v, dt)
        d.v.multiplyScalar(Math.exp(-1.2 * dt))
        const k = Math.min(1, (d.life / d.max) * 2)
        const sp = d.v.length()
        if (sp > 1e-3) _q.setFromUnitVectors(_Y, _a.copy(d.v).divideScalar(sp)); else _q.identity()
        _m.compose(d.p, _q, _s.set(d.r * k, d.r * k * Math.min(4, 1 + sp * 0.35), d.r * k))
        this.drops.setMatrixAt(n, _m)
      }
      this._dropsActive = alive
      this.drops.instanceMatrix.needsUpdate = true
    }

    // mist: swells, drifts, slows, thins out
    for (const m of this.mists) {
      if (m.life <= 0) continue
      m.life -= dt
      if (m.life <= 0) { m.sp.visible = false; continue }
      m.sp.position.addScaledVector(m.v, dt)
      m.v.multiplyScalar(Math.exp(-4 * dt))
      const u = 1 - m.life / m.max
      const grow = 1 - (1 - u) * (1 - u)
      m.sp.scale.setScalar(m.r0 + (m.r1 - m.r0) * grow)
      m.sp.material.opacity = m.a * Math.min(1, u * 8) * (1 - u) * (1 - u)
    }

    // corpses
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i]
      c.life -= dt
      const m = c.mesh
      // Off a rock rather than through it.
      const step = c.vel.length() * dt
      let jolt = null
      if (step > 1e-4) {
        const hit = this.world.sweep(m.position, _v.copy(c.vel).normalize(), step + 0.6)
        if (hit) {
          _j.copy(c.vel)
          c.vel.reflect(hit.normal).multiplyScalar(0.5)
          jolt = _j.subVectors(c.vel, _j)
        }
      }
      m.position.addScaledVector(c.vel, dt)
      m.quaternion.premultiply(_q.setFromAxisAngle(c.axis, c.spin * dt))
      c.spin *= Math.exp(-0.5 * dt)
      // Posed before anything below reads a bone's place (the neck's leak).
      if (c.limp) this._sway(c, dt, jolt)
      // Headless: the neck leaks while the body is still bright, carried along
      // with the corpse and squirting out along the neck, slowing as it goes.
      if (c.neck && c.life > 0.7) {
        c.leak += dt * 18 * Math.min(1, c.life / c.max * 1.6)
        if (c.leak >= 1) {
          // Own scratch: cone() overwrites _a and _b.
          c.neck.getWorldPosition(_np)
          c.neck.getWorldQuaternion(_q)
          _nu.set(0, 1, 0).applyQuaternion(_q)
          for (; c.leak >= 1; c.leak--) {
            cone(_s, _nu, 0.35)
            _v.copy(_s).multiplyScalar(1.5 + Math.random() * 1.5).add(c.vel)
            const sp = _v.length()
            this._drop(_np, _v.divideScalar(Math.max(sp, 1e-3)), sp, 0.5 + Math.random() * 0.4, 0.009 + Math.random() * 0.007)
          }
        }
      }
      const age = c.max - c.life
      // A white flash that dies in a quarter second, then it tumbles on at
      // full strength and fades out over its last 0.7 s. It used to burst into
      // sparks and droplets at the end; playtest: "the ragdoll does most of the
      // work", the burst was unnecessary.
      // The flash is the body's, never the gun's (_clone): it lit the guns'
      // emissive to flat white, the dead pilot's rifle a white blank for a
      // quarter second, over a second in the trailer's slow motion
      // (2026-12-08). Today's pilot is unlit (player.glb, KHR_materials_unlit:
      // no emissive), so on it nothing flashes at all.
      const flash = Math.max(0, 1 - age / 0.25)
      const fade = Math.min(1, c.life / 0.7)
      for (const mt of c.mats) {
        if (mt.userData.em) {
          mt.emissive.setRGB(1, 1, 1).lerp(mt.userData.em, 1 - flash)
          mt.emissiveIntensity = mt.userData.ei + flash * 2.5
        }
        mt.opacity = fade
      }
      if (c.life <= 0) {
        this.scene.remove(m)
        for (const mt of c.mats) mt.dispose()
        // The clone's skeleton is its own, and so is the bone texture the GPU
        // holds for it: freed, or one leaks every kill.
        m.traverse(o => o.skeleton?.dispose())
        this.corpses.splice(i, 1)
      }
    }
  }
}
