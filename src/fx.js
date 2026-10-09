import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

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
//   corpse — a kill freezes the body exactly as it was, hands it the killing
//            shot's momentum and lets it tumble away, flashing white, then
//            fading out. (It burst in a big spray until the next playtest.)
//
// Everything is pooled: an AR burst into a body is ten sprays a second.

const SPARKS = 768
const DROPS = 320
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _v = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _np = new THREE.Vector3() // neck position and up, for the headless leak
const _nu = new THREE.Vector3()
const _hide = new THREE.Matrix4().makeScale(0, 0, 0)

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

    // Droplets: lit, glossy, dark red, so they read against bright walls as
    // well as dark ones, and shrink away instead of fading.
    this.drops = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0x7a0c1e, emissive: 0x2a0208, roughness: 0.25, metalness: 0.1 }),
      DROPS,
    )
    this.drops.frustumCulled = false
    for (let i = 0; i < DROPS; i++) this.drops.setMatrixAt(i, _hide)
    scene.add(this.drops)
    this.dropState = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, r: 0.05 }))
    this.nextDrop = 0

    this.corpses = []
  }

  /**
   * A round landing on a body. `dir` is the way the round was travelling.
   * Sparks come back off the armour toward the shooter; droplets carry on out
   * the far side.
   */
  spray(at, dir, k = 1) {
    _v.copy(dir).negate()
    const ns = Math.round(10 * k), nd = Math.round(4 * k)
    for (let i = 0; i < ns; i++) this._spark(at, cone(_s, _v, 1.1), 7 + Math.random() * 14 * Math.sqrt(k), 0.18 + Math.random() * 0.25)
    for (let i = 0; i < nd; i++) this._drop(at, cone(_s, dir, 0.7), 1.5 + Math.random() * 4, 0.9 + Math.random() * 0.9, 0.035 + Math.random() * 0.04)
  }

  /** Sparks every direction at once: a drone going up. `drops` adds droplets. */
  burst(at, k = 1, drops = false) {
    for (let i = 0; i < 70 * k; i++) {
      _v.randomDirection()
      this._spark(at, _v, 5 + Math.random() * 22, 0.3 + Math.random() * 0.5)
    }
    for (let i = 0; drops && i < 26 * k; i++) {
      _v.randomDirection()
      this._drop(at, _v, 1 + Math.random() * 6, 1.4 + Math.random() * 1.4, 0.04 + Math.random() * 0.07)
    }
  }

  /** A head going: droplets mostly carried on along the shot, sparks every way. */
  gib(at, dir) {
    for (let i = 0; i < 44; i++) this._drop(at, cone(_s, dir, 0.95), 2.5 + Math.random() * 9, 1.6 + Math.random() * 1.2, 0.04 + Math.random() * 0.07)
    for (let i = 0; i < 36; i++) {
      _v.randomDirection()
      this._spark(at, _v, 6 + Math.random() * 18, 0.25 + Math.random() * 0.4)
    }
  }

  _spark(at, dir, speed, life) {
    const s = this.sparks[this.nextSpark = (this.nextSpark + 1) % SPARKS]
    s.p.copy(at)
    s.v.copy(dir).multiplyScalar(speed)
    s.life = s.max = life
  }

  _drop(at, dir, speed, life, r) {
    const d = this.dropState[this.nextDrop = (this.nextDrop + 1) % DROPS]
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
    const src = player.mesh
    if (!src) return
    const m = cloneSkinned(src)
    m.visible = true
    const mats = []
    const drop = []
    m.traverse(o => {
      if (o.isSprite || o.isLight) { drop.push(o); return }
      // Visibility is left exactly as cloned. The body still carries the old
      // block figure, hidden once the rig loads; forcing every part visible
      // here brought it back on every corpse (playtest, 2026-10-08). Only the
      // root is switched on, above, because its owner hides it on death.
      if (o.material) {
        o.material = [o.material].flat().map(mt => {
          const c = mt.clone()
          mats.push(c)
          return c
        })
        if (o.material.length === 1) o.material = o.material[0]
      }
    })
    for (const o of drop) o.parent?.remove(o)
    for (const c of mats) {
      if (c.emissive) { c.userData.em = c.emissive.clone(); c.userData.ei = c.emissiveIntensity ?? 1 }
      c.transparent = true
    }
    m.position.copy(src.position)
    m.quaternion.copy(src.quaternion)
    this.scene.add(m)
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
    this.corpses.push({
      mesh: m, mats,
      vel: dir.clone().multiplyScalar(7),
      axis, spin: 6 + Math.random() * 4, life: 2.4, max: 2.4, neck, leak: 0,
    })
  }

  update(dt) {
    // sparks
    for (let n = 0; n < SPARKS; n++) {
      const s = this.sparks[n]
      const i = n * 6
      if (s.life <= 0) { this.sCol.fill(0, i, i + 6); continue }
      s.life -= dt
      s.p.addScaledVector(s.v, dt)
      s.v.multiplyScalar(Math.exp(-3 * dt))
      const k = Math.max(0, s.life / s.max)
      // Head where it is, tail where it was 40 ms ago: length is speed.
      this.sPos[i] = s.p.x; this.sPos[i + 1] = s.p.y; this.sPos[i + 2] = s.p.z
      this.sPos[i + 3] = s.p.x - s.v.x * 0.04; this.sPos[i + 4] = s.p.y - s.v.y * 0.04; this.sPos[i + 5] = s.p.z - s.v.z * 0.04
      // White hot, cooling through amber to nothing; the tail a step cooler.
      const r = k * 2, g = k * k * 1.6, b = k * k * k * 1.1
      this.sCol[i] = r; this.sCol[i + 1] = g; this.sCol[i + 2] = b
      this.sCol[i + 3] = r * 0.5; this.sCol[i + 4] = g * 0.3; this.sCol[i + 5] = b * 0.2
    }
    this.sparkPts.geometry.attributes.position.needsUpdate = true
    this.sparkPts.geometry.attributes.color.needsUpdate = true

    // droplets: straight lines, no gravity, shrinking away
    for (let n = 0; n < DROPS; n++) {
      const d = this.dropState[n]
      if (d.life <= 0) continue
      d.life -= dt
      d.p.addScaledVector(d.v, dt)
      d.v.multiplyScalar(Math.exp(-0.6 * dt))
      const k = d.life > 0 ? Math.min(1, (d.life / d.max) * 2.5) : 0
      _m.compose(d.p, _q.identity(), _s.setScalar(d.r * k))
      this.drops.setMatrixAt(n, k > 0 ? _m : _hide)
    }
    this.drops.instanceMatrix.needsUpdate = true

    // corpses
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i]
      c.life -= dt
      const m = c.mesh
      // Off a rock rather than through it.
      const step = c.vel.length() * dt
      if (step > 1e-4) {
        const hit = this.world.sweep(m.position, _v.copy(c.vel).normalize(), step + 0.6)
        if (hit) c.vel.reflect(hit.normal).multiplyScalar(0.5)
      }
      m.position.addScaledVector(c.vel, dt)
      m.quaternion.premultiply(_q.setFromAxisAngle(c.axis, c.spin * dt))
      c.spin *= Math.exp(-0.5 * dt)
      // Headless: the neck leaks while the body is still bright, carried along
      // with the corpse and squirting out along the neck, slowing as it goes.
      if (c.neck && c.life > 0.7) {
        c.leak += dt * 28 * Math.min(1, c.life / c.max * 1.6)
        if (c.leak >= 1) {
          // Own scratch: cone() overwrites _a and _b.
          c.neck.getWorldPosition(_np)
          c.neck.getWorldQuaternion(_q)
          _nu.set(0, 1, 0).applyQuaternion(_q)
          for (; c.leak >= 1; c.leak--) {
            cone(_s, _nu, 0.35)
            _v.copy(_s).multiplyScalar(1.5 + Math.random() * 1.5).add(c.vel)
            const sp = _v.length()
            this._drop(_np, _v.divideScalar(Math.max(sp, 1e-3)), sp, 0.8 + Math.random() * 0.6, 0.025 + Math.random() * 0.025)
          }
        }
      }
      const age = c.max - c.life
      // A white flash that dies in a quarter second, then it tumbles on at
      // full strength and fades out over its last 0.7 s. It used to burst into
      // sparks and droplets at the end; playtest: "the ragdoll does most of the
      // work", the burst was unnecessary.
      const flash = Math.max(0, 1 - age / 0.25)
      const fade = Math.min(1, c.life / 0.7)
      for (const mt of c.mats) {
        if (mt.emissive) {
          mt.emissive.setRGB(1, 1, 1).lerp(mt.userData.em, 1 - flash)
          mt.emissiveIntensity = mt.userData.ei + flash * 2.5
        }
        mt.opacity = fade
      }
      if (c.life <= 0) {
        this.scene.remove(m)
        for (const mt of c.mats) mt.dispose()
        this.corpses.splice(i, 1)
      }
    }
  }
}
