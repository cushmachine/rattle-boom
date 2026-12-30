// What falls on a body on DEEP, LATTICE, BIG STAR, CORNER, LANE, AIRLOCK and TORUS (World.shade), on either look, worked out here and
// not on the GPU: how much of the sun, or of the core or the lamps, gets to it, and what the neon and the gates
// near it add. The suit's shader (model.js) and the guns' own colours take it from
// there. It is worked out from where a body is and nothing else, so a pilot is
// in the sun or out of it on everybody's screen at once.
//
// The sun does not move and neither do the blocks, so it is one question asked a
// few times a body: is there a block between here and there? No three in here:
// tools/shade-check.mjs runs it in Node.

const POINTS = [0.72, 0.36, 0, -0.36, -0.72] // up the body from its middle, m: crown to boots
const EASE = 0.07       // s: a shadow's edge is crossed in about 0.2
const JUMP = 9          // m² in a frame: placed there, not flown
const NEAR = 9          // m: how far a neon tube reaches, unless it says
const SPAN = 12         // numbers kept of a block
const GUN = 0.13        // what is left of a gun where there is no sun
const HOT = 0.35        // and of what glows on it
const TINT = 0.5        // how much of a gate's own colour is in what it gives, on TORUS

/** What one body has falling on it, and the materials that cannot ask for it themselves: its guns'. */
export class BodyLight {
  constructor() {
    this.uniforms = { uReach: { value: 1 }, uNear: { value: [0, 0, 0] }, uNearAt: { value: [0, 0, 0] }, uSunAt: { value: [0, 0, 0] }, uLift: { value: 0 }, uPlate: { value: 0 }, uDusk: { value: 1 }, uDay: { value: [1, 1, 1] }, uFar: { value: 0 } }
    this.guns = []       // standard materials, each with its `day` (dim)
    this.fresh = true    // the next word is where it is, not where it is going
    this.x = this.y = this.z = 0
  }

  copy(o) {
    const a = this.uniforms, b = o.uniforms
    a.uReach.value = b.uReach.value
    a.uLift.value = b.uLift.value
    a.uPlate.value = b.uPlate.value
    a.uDusk.value = b.uDusk.value
    a.uFar.value = b.uFar.value
    for (const k of ['uNear', 'uNearAt', 'uSunAt', 'uDay']) for (let i = 0; i < 3; i++) a[k].value[i] = b[k].value[i]
    this.fresh = o.fresh; this.x = o.x; this.y = o.y; this.z = o.z
    return this
  }

  /**
   * The guns are three's own material, lit by every lamp in the scene and by the
   * reflection, and none of those know about the shadow. So it is their paint that
   * goes dark: no new program, and all of it is put back (undim).
   */
  dimGuns() {
    const [r, g, b] = this.uniforms.uNear.value, sun = this.uniforms.uReach.value
    const k = Math.min(1, GUN + (1 - GUN) * sun + 0.5 * (0.2126 * r + 0.7152 * g + 0.0722 * b))
    for (let i = 0; i < this.guns.length; i++) {
      const m = this.guns[i], { color, env, glow } = m.day
      m.color.setRGB(color.r * k, color.g * k, color.b * k)
      m.envMapIntensity = env * k
      if (!m.userData.em) m.emissiveIntensity = glow * (HOT + (1 - HOT) * sun) // a corpse's flash is its own (fx.js)
    }
  }
}

/** Have `light` see to this standard material. */
export function dim(m, light) {
  m.day ??= { color: m.color.clone(), env: m.envMapIntensity, glow: m.emissiveIntensity }
  light.guns.push(m)
}
/** As it was made. */
export function undim(m) {
  if (!m.day) return
  m.color.copy(m.day.color)
  m.envMapIntensity = m.day.env
  if (!m.userData.em) m.emissiveIntensity = m.day.glow
  m.day = null
}

function add(e, k, c, x, y, z) {
  e[0] += c.r * k; e[1] += c.g * k; e[2] += c.b * k
  e[3] += x * k; e[4] += y * k; e[5] += z * k
  return k
}

export class Shade {
  /**
   * `sun`: which way it is. Or `core`: { c, h, q, out }, a block in the middle of things that is the light: nothing is
   * in its own shadow, and out(x, y, z) is how much of it gets out to there. Or `lights`: lamps, each { c, out }, a place
   * too, and what gets to a body is the sum of them; one that has `even(x, y, z)` says how much of its light there comes from that way, if not all. `blocks`: [{ c, h, q }], middle, half side (or three of
   * them, { x, y, z }: a beam), how it lies (nothing, if square to the axes), and `lean`: how much further up its y it is for each metre along its z.
   * `tubes`: [{ a, b, n, color, reach, power }], a length of neon and which way its
   * face looks; the last two only if it is not like the rest.
   * `gates`: [{ at, color, axis }], w by h at that far along an axis (0 x, 1 y, else z), looking at the middle.
   * Or `strips` (TORUS, src/bars.js): lengths of light, each { gives(p), from(p, up, to), color }, what p has of it if nothing is in the way, the
   * place on it that one `up` m up a body asks after, and a gate's colour; and `level`, what all of that comes to, 0 to 1.
   * `lift`: how much more than on DEEP one in the dark, right in front of you, is lit.
   * `plate`: 1 where what is behind a body is blue steel: a suit in the dark is greyer there, and one in the sun is held down.
   * `day`: what the light does to the colour of a suit in it; `dusk`: how much of a suit is left out of it, 1 as on DEEP.
   * `far`: how much brighter a suit is from 22 m on than within 5, on the low look: BLOCKS's, where a suit is a mark to find (model.js SHINE).
   */
  constructor({ sun, core = null, lights = core && [core], blocks, tubes = [], gates = [], w = 0, h = 0, lift = 0, plate = 0, day = [1, 1, 1], dusk = 1, far = 0, strips = null, level = null }) {
    if (core) blocks = [core, ...blocks]
    Object.assign(this, { sun: sun ?? { x: 0, y: 0, z: 0 }, lights, first: core ? 1 : 0, nearest: null, gates, w, h, lift, plate, day, dusk, far, strips, level, n: blocks.length })
    // A block: its middle, its reach squared for a quick no, its half sides, and the turn undone.
    this.box = new Float64Array(blocks.length * SPAN)
    blocks.forEach(({ c, h, q, lean = 0 }, i) => {
      const s = h.x === undefined ? [h, h, h] : [h.x, h.y, h.z], r2 = h.x === undefined ? 3 * h * h : h.x * h.x + (h.y + Math.abs(lean) * h.z) ** 2 + h.z * h.z
      this.box.set([c.x, c.y, c.z, r2, ...s, ...(q ? [-q.x, -q.y, -q.z, q.w] : [0, 0, 0, 1]), lean], i * SPAN)
    })
    this.tubes = tubes
    this.e = new Float64Array(6) // what is near: its light, and the way to it
    this.to = { x: 0, y: 0, z: 0 }
  }

  /** Is there nothing in the way from p to p + d? `from`: the first block that counts. */
  clear(px, py, pz, dx, dy, dz, from = 0) {
    const { box, n } = this, l2 = dx * dx + dy * dy + dz * dz
    for (let i = from * SPAN; i < n * SPAN; i += SPAN) {
      const cx = box[i] - px, cy = box[i + 1] - py, cz = box[i + 2] - pz
      const k = Math.max(0, Math.min(1, (cx * dx + cy * dy + cz * dz) / l2))
      const mx = cx - dx * k, my = cy - dy * k, mz = cz - dz * k
      if (mx * mx + my * my + mz * mz > box[i + 3]) continue
      // Into the block's own frame, where it is square to the axes.
      const x = box[i + 7], y = box[i + 8], z = box[i + 9], w = box[i + 10]
      let near = 0, far = 1
      for (let a = 0; a < 3 && near <= far; a++) {
        // Row a of the turn, on p from the middle and on d.
        let r0 = a === 0 ? 1 - 2 * (y * y + z * z) : a === 1 ? 2 * (x * y + w * z) : 2 * (x * z - w * y)
        let r1 = a === 0 ? 2 * (x * y - w * z) : a === 1 ? 1 - 2 * (x * x + z * z) : 2 * (y * z + w * x)
        let r2 = a === 0 ? 2 * (x * z + w * y) : a === 1 ? 2 * (y * z - w * x) : 1 - 2 * (x * x + y * y)
        const l = box[i + 11]
        if (a === 1 && l) { r0 -= l * 2 * (x * z - w * y); r1 -= l * 2 * (y * z + w * x); r2 -= l * (1 - 2 * (x * x + y * y)) } // less its lean times row 2
        const h = box[i + 4 + a], p = -(r0 * cx + r1 * cy + r2 * cz), inv = 1 / (r0 * dx + r1 * dy + r2 * dz || 1e-12)
        const s = (-h - p) * inv, t = (h - p) * inv
        near = Math.max(near, Math.min(s, t)); far = Math.min(far, Math.max(s, t))
      }
      if (near < far) return false
    }
    return true
  }

  /** How much of the sun gets to a body at p, stood along u: 0 to 1. */
  reach(p, ux, uy, uz) {
    const { sun, lights } = this
    if (this.strips) return this.strung(p, ux, uy, uz)
    if (lights) { // each point its own way to the middle of each
      let all = 0, most = 0
      this.nearest = lights.length > 1 ? null : lights[0]
      for (const l of lights) {
        const k = l.out(p.x, p.y, p.z), { c } = l
        if (!k) continue
        let n = 0
        for (const t of POINTS) { const x = p.x + ux * t, y = p.y + uy * t, z = p.z + uz * t; if (this.clear(x, y, z, c.x - x, c.y - y, c.z - z, this.first)) n++ }
        const got = n / POINTS.length * k
        all += got
        if (got > most) { most = got; this.nearest = l }
      }
      return Math.min(1, all)
    }
    let n = 0
    for (let i = 0; i < POINTS.length; i++) {
      const t = POINTS[i]
      if (this.clear(p.x + ux * t, p.y + uy * t, p.z + uz * t, sun.x * 500, sun.y * 500, sun.z * 500)) n++
    }
    return n / POINTS.length
  }

  /** The same where it is lengths of light that light it. Which way it comes from is the mean of them all, so that nothing flips from one to the next. */
  strung(p, ux, uy, uz) {
    const { strips, sun, to } = this
    let all = 0, x = 0, y = 0, z = 0
    for (let i = 0; i < strips.length; i++) {
      const s = strips[i], k = s.gives(p)
      s.got = 0
      if (!k) continue
      let n = 0
      for (let j = 0; j < POINTS.length; j++) {
        const t = POINTS[j], px = p.x + ux * t, py = p.y + uy * t, pz = p.z + uz * t
        s.from(p, t, to)
        if (this.clear(px, py, pz, to.x - px, to.y - py, to.z - pz)) n++
      }
      if (!n) continue
      const got = s.got = k * n / POINTS.length
      s.from(p, 0, to)
      const dx = to.x - p.x, dy = to.y - p.y, dz = to.z - p.z, by = got / (Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6)
      all += got; x += dx * by; y += dy * by; z += dz * by
    }
    if (all > 0) { sun.x = x / all; sun.y = y / all; sun.z = z / all }
    return this.level(all)
  }

  /** Into `e`: what the neon and the gates near p put on a body there, and which way that is. */
  near(p) {
    const e = this.e.fill(0)
    let sum = 0
    for (let i = 0; i < this.tubes.length; i++) {
      const { a, b, n, color, reach = NEAR, power = 1.5 } = this.tubes[i], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z
      const ax = p.x - a.x, ay = p.y - a.y, az = p.z - a.z
      const t = Math.max(0, Math.min(1, (ax * x + ay * y + az * z) / (x * x + y * y + z * z)))
      const tx = x * t - ax, ty = y * t - ay, tz = z * t - az, d2 = tx * tx + ty * ty + tz * tz
      if (d2 > reach * reach) continue
      if (n.x * tx + n.y * ty + n.z * tz > 0) continue // round the back of the face it is on
      const l = Math.sqrt(d2) + 1e-6, fade = 1 - d2 / (reach * reach)
      if (this.clear(p.x, p.y, p.z, tx, ty, tz)) sum += add(e, power / (d2 + 0.6) * fade * fade, color, tx / l, ty / l, tz / l)
    }
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i], { axis = 2 } = g, in_ = (x, half) => Math.max(-half, Math.min(half, x)) - x
      const tx = axis === 0 ? g.at - p.x : in_(p.x, this.w / 2), ty = axis === 1 ? g.at - p.y : in_(p.y, this.h / 2), tz = axis === 2 ? g.at - p.z : in_(p.z, this.w / 2)
      const d2 = tx * tx + ty * ty + tz * tz, l = Math.sqrt(d2) + 1e-6, k = 130 / (d2 + 130) * Math.abs(axis === 0 ? tx : axis === 1 ? ty : tz) / l
      if (k > 0.02 && this.clear(p.x, p.y, p.z, tx, ty, tz)) sum += add(e, k - 0.02, g.color, tx / l, ty / l, tz / l)
    }
    if (this.strips) for (const s of this.strips) if (s.color && s.got) sum += add(e, Math.min(s.got, 0.5) * TINT, s.color, this.sun.x, this.sun.y, this.sun.z)
    if (sum > 0) { e[3] /= sum; e[4] /= sum; e[5] /= sum }
  }

  /** A frame of `light`, for a body at p, turned q. One that is not `seen` has no last place to ease from. */
  fall(light, p, q, seen, dt) {
    if (!seen) { light.fresh = true; return }
    const dx = p.x - light.x, dy = p.y - light.y, dz = p.z - light.z
    const k = light.fresh || dx * dx + dy * dy + dz * dz > JUMP ? 1 : 1 - Math.exp(-dt / EASE)
    light.fresh = false
    light.x = p.x; light.y = p.y; light.z = p.z
    const { uReach, uNear, uNearAt, uSunAt, uLift, uPlate, uDusk, uDay, uFar } = light.uniforms, e = this.e
    uLift.value = this.lift; uPlate.value = this.plate; uDusk.value = this.dusk; uFar.value = this.far
    for (let i = 0; i < 3; i++) uDay.value[i] = this.day[i]
    const sun = this.reach(p, 2 * (q.x * q.y - q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z), 2 * (q.y * q.z + q.w * q.x))
    if (this.nearest) { const { c } = this.nearest, l = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) || 1; const k = this.nearest.even?.(p.x, p.y, p.z) ?? 1; this.sun.x = (c.x - p.x) / l * k; this.sun.y = (c.y - p.y) / l * k; this.sun.z = (c.z - p.z) / l * k }
    if (this.strips) { const { x, y, z } = this.sun, v = uSunAt.value; v[0] += (x - v[0]) * k; v[1] += (y - v[1]) * k; v[2] += (z - v[2]) * k }
    else if (this.nearest || !this.lights) { uSunAt.value[0] = this.sun.x; uSunAt.value[1] = this.sun.y; uSunAt.value[2] = this.sun.z } // out of them all, the last it was lit by
    this.near(p)
    uReach.value += (sun - uReach.value) * k
    for (let i = 0; i < 3; i++) {
      uNear.value[i] += (e[i] - uNear.value[i]) * k
      uNearAt.value[i] += (e[i + 3] - uNearAt.value[i]) * k
    }
    light.dimGuns()
  }
}
