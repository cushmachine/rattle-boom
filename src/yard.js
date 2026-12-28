import * as THREE from 'three'
import { CFG } from './config.js'
import { mulberry32 } from './rng.js'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { Sheet, Flat, V, sheetUv } from './station.js'
import { MODULES, SHEET, YARD_ART, stationArt } from './station-art.js'
import { Quarry, axisOf } from './quarry.js'
import { frameMaterial } from './yard-mat.js'

// LATTICE, dressed (the high look, src/gfx.js): a shipyard's frame in orbit, over
// the planet DEEP is over. World._lattice still builds the girders everything
// lands on, crawls round and shoots, and they are not drawn. What is drawn is laid
// over them: TORUS's plating under DEEP's one sun.
//
// The rocks in the bays, the gates and the sky are the quarry's (src/quarry.js),
// and so is the light map the rocks are lit off, with the girders in the way as
// well. The frame's own shadows are in its shader (yard-mat.js).
//
// A girder is SPAN metres clear between two joints and seven square. Each of its
// faces is dealt out the same way: a heavy sleeve at each joint, a fitting with a
// light in it round the middle, and bays of plate between ribs, with a chord down
// each edge. What stands up stands PROUD; everything else is cut in, no wider than
// a stride, or fills an inside corner too tight for a body to get into.

const PROUD = 0.05
const EDGE = 0.10                   // m off each corner of a girder
const WEB = 2.6                     // half the width between the chords
const SLEEVE = 2.4, FITTING = 1.1   // how long a joint's sleeve is, and half the fitting
const WELD = 0.52                   // how far the fillet in an inside corner runs up each side: all a ball of 0.9 m leaves
const DEEP = 0.42                   // a channel's depth
const NAME = 2.3                    // how tall a joint's name is on the girders that go into it
const HUB = 0xe4f1ff
const FLOOR = [0x131c34, 0x2c3f63].map(c => new THREE.Color(c)) // the darkest a rock is here, its dark and its pale
const bands = () => [CYAN, 0xe8f6ff, AMBER] // world.js is not up yet as this is read
const WHO = 8                       // boxes a piece of plate can be told of

const pick = (rng, list) => list[(rng() * list.length) | 0]

/** A Sheet (station.js), about a middle of its own and with what is a direction or a code kept small. */
export class Frame extends Sheet {
  constructor(middle) { super(); this.middle = middle }
  geometry() {
    const g = new THREE.BufferGeometry(), { x, y, z } = this.middle, pos = this.pos
    for (let i = 0; i < pos.length; i += 3) { pos[i] -= x; pos[i + 1] -= y; pos[i + 2] -= z }
    const small = a => new THREE.BufferAttribute(new Int8Array(a.map(x => Math.round(x * 127))), 4, true)
    const nrm = []
    for (let i = 0; i < this.nrm.length; i += 3) nrm.push(this.nrm[i], this.nrm[i + 1], this.nrm[i + 2], 0)
    g.setAttribute('normal', small(nrm)); g.setAttribute('aTan', small(this.tan))
    for (const [name, a, n] of [['position', pos, 3], ['uv', this.uv, 2], ['aSec', this.sec, 4], ['aLoc', this.loc, 4], ['aVar', this.vary, 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n))
    return g
  }
}

export class Yard extends Quarry {
  constructor(world, sky) {
    super(world, sky, 4)
    this.drawn = YARD_ART
    this.deal = mulberry32(0x9a4d) // the plating's own stream
    const v = value => ({ value }), B = CFG.latBeam, S = CFG.latStep
    // The home rocks hang close before the gates here: amber is held down, or theirs is brown.
    this.light.uGateA.value.multiplyScalar(0.75); this.light.uGateB.value.multiplyScalar(0.5)
    Object.assign(this, { S, B, L: (S - 2 * B) / 2 }) // L: half a span
    this.plating = {
      ...this.light,
      uBeam: v(world.beams.map(b => b.c)), uBeamH: v(world.beams.map(b => b.h)), uCube: v(null), uTurn: v(null), uSunIn: v(null),
      uNeon: v(bands().map(c => new THREE.Color(c))), uSunColor: v(this.light.uSunColor.value.clone().multiplyScalar(1.35)), uHub: v(new THREE.Color(HUB).multiplyScalar(2)), uFrame: v(new THREE.Vector4(S, B, 26 * 17 / Math.PI, 0.0047)),
      uSteel: v(new THREE.Color(0.46, 0.53, 0.66)),
      uAmbient: v(new THREE.Color(0.36, 0.47, 0.74).multiplyScalar(0.50)), uPlanetColor: v(this.light.uPlanetColor.value.clone().multiplyScalar(0.6)), uNebulaColor: v(this.light.uNebulaColor.value.clone().multiplyScalar(0.6)),
      uA: v(null), uB: v(null), uGrain: v(null), uEnv: v(null),
    }
    this.painted = { ...this.plating, uB: v(null), uSteel: v(new THREE.Color(0.8, 0.8, 0.8)) }
    this.lit = [new Flat(), new Flat(), new Flat(), new Flat()] // cyan, white, amber, and the hub
  }

  /** The rocks are in, so what throws a shadow on what is known: the frame itself. */
  *close() {
    yield* super.close()
    const { blocks, sky, S } = this, { uCube, uTurn, uSunIn } = this.plating
    uCube.value = blocks.map(b => new THREE.Vector4(b.c.x, b.c.y, b.c.z, b.h))
    uTurn.value = blocks.map(b => new THREE.Vector4(-b.q.x, -b.q.y, -b.q.z, b.q.w))
    uSunIn.value = blocks.map(b => sky.sun.clone().applyQuaternion(b.q.clone().invert()))
    const casters = { beams: this.world.beams.length, cubes: blocks.length }
    const mat = frameMaterial(this.plating, casters), show = sheet => {
      const m = new THREE.Mesh(sheet.geometry(), mat)
      m.position.copy(sheet.middle)
      this.scene.add(m)
      return m
    }
    const grid = [-S, 0, S], ends = new Map() // a joint -> the sheet of some girder at it
    for (let run = 0; run < 3; run++) for (const a of grid) for (const b of grid) for (const m of [-S / 2, S / 2]) {
      const c = V(0, 0, 0).setComponent(run, m).setComponent((run + 1) % 3, a).setComponent((run + 2) % 3, b)
      const sheet = new Frame(c)
      for (const k of [(run + 1) % 3, (run + 2) % 3]) for (const s of [-1, 1]) this._face(sheet, run, k, s, c)
      yield
      for (const e of [-1, 1]) {
        const j = c.clone(); j.setComponent(run, m + e * S / 2)
        const key = j.toArray().join()
        if (!ends.has(key)) { ends.set(key, 1); this._joint(sheet, j) }
      }
      show(sheet)
      yield
    }
    show(this._hub())
    this.stencils.middle = V(0, 0, 0)
    this.scene.add(new THREE.Mesh(Frame.prototype.geometry.call(this.stencils), frameMaterial(this.painted, casters, true)))
    this.lit.forEach((f, i) => this.scene.add(new THREE.Mesh(f.geometry(), neonMaterial(bands()[i] ?? HUB, i === 1 ? 0.80 : i === 3 ? 0.88 : 1))))
    this.lit = this.stencils = null
  }

  /** Between bright girders the darkest stones read as holes in the sky: none goes under a dark blue. */
  cutFrom([dark, pale, stain, mix, vein]) {
    const up = (c, low) => new THREE.Color(Math.max(c.r, low.r), Math.max(c.g, low.g), Math.max(c.b, low.b))
    return [up(dark, FLOOR[0]), up(pale, FLOOR[1]), up(stain, FLOOR[0]), mix, vein]
  }

  // --------------------------------------------------------------- the shadows

  /**
   * Which boxes could come between the sun and a flat piece with these corners,
   * facing n: two numbers with four in each, as the shader takes them apart. Asked
   * of a few points on it, each with a metre to spare.
   */
  _who(corners, n) {
    const { sun } = this.sky, none = [0, 0]
    if (n.dot(sun) <= 0) return none
    const { beams } = this.world, pts = [], N = 4, near = []
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const [a, b] = [i / N, j / N]
      pts.push(V(0, 0, 0).addScaledVector(corners[0], (1 - a) * (1 - b)).addScaledVector(corners[1], a * (1 - b)).addScaledVector(corners[2], a * b).addScaledVector(corners[3], (1 - a) * b))
    }
    const inv = [1 / sun.x, 1 / sun.y, 1 / sun.z], k = [0, 1, 2].find(i => Math.abs(n.getComponent(i)) > 0.99)
    for (let i = 0; i < beams.length; i++) {
      const { c, h } = beams[i]
      // Nor a cut corner by the girder it is cut off: it lies in that one's box, and nothing of it is there.
      if (corners.every(p => [0, 1, 2].every(a => Math.abs(p.getComponent(a) - c.getComponent(a)) < h.getComponent(a) + 0.01))) continue
      // Not over it at all: what it is on, and what that runs into.
      if (k !== undefined && n.getComponent(k) * (c.getComponent(k) - corners[0].getComponent(k)) + h.getComponent(k) < 0.2) continue
      let some = 0, all = 0, first = 1e9
      for (const p of pts) for (const spare of [1, -0.4]) {
        let lo = -1e9, hi = 1e9
        for (let a = 0; a < 3; a++) {
          const q = p.getComponent(a) - c.getComponent(a), w = h.getComponent(a) + spare, x = (-w - q) * inv[a], y = (w - q) * inv[a]
          lo = Math.max(lo, Math.min(x, y)); hi = Math.min(hi, Math.max(x, y))
        }
        if (hi > Math.max(lo, 0)) { if (spare > 0) { some++; first = Math.min(first, lo) } else all++ }
      }
      if (all === pts.length) return [i + 1, 0] // dark all over: no need to ask further
      if (some) near.push([first, i + 1])
    }
    this.blocks.forEach(({ c, h }, i) => {
      let hit = false, first = 1e9
      for (const p of pts) {
        const to = c.clone().sub(p), t = to.dot(sun)
        if (t > 0 && to.addScaledVector(sun, -t).length() < h * 1.74 + 1) { hit = true; first = Math.min(first, t) }
      }
      if (hit) near.push([first, beams.length + i + 1])
    })
    near.sort((a, b) => a[0] - b[0])
    this.most = Math.max(this.most ?? 0, near.length)
    const code = l => l.reduce((v, [, i], j) => v + i * 64 ** j, 0)
    return [code(near.slice(0, 4)), code(near.slice(4, WHO))]
  }

  /**
   * What the shader is told on a piece of plate, and on what is cut into it or stands
   * a few cm off it. Where the plate has its back to the sun its own girder is in the
   * way of all of that, whichever way each bit faces, so none of it is lit. `run`:
   * the way its girder goes, or -1 where no fitting is near, or -2 less it on a corner, which only wears the bands. `seam(p)`: metres to an
   * inside corner.
   */
  _told(corners, n, { run = -1, face = 0, zone = 0, seam = () => 99 } = {}) {
    const who = this._who(corners, n), sunny = n.dot(this.sky.sun) > 0
    return (lit = 1, open = 1) => p => ({ sec: [...who, run, face], loc: [sunny ? lit : 0, zone, seam(p), open] })
  }

  // ---------------------------------------------------------------- the girders

  /** Is there a girder out of the joint at j, that way? */
  _runs(j, k, s) { return Math.abs(j.getComponent(k) + s * this.S) < this.S + 1 }

  /** One face of a span: it runs along axis `run` through c, and looks along s of axis k. */
  _face(sheet, run, k, s, c) {
    const { S, B, L, deal } = this
    const along = axisOf(run), n = axisOf(k).multiplyScalar(s), u = n.clone().cross(along)
    const P = (a, b, h = 0) => c.clone().addScaledVector(along, a).addScaledVector(u, b).addScaledVector(n, B + h)
    const inside = [-1, 1].map(e => this._runs(c.clone().addScaledVector(along, e * S / 2), k, s))
    const zone = c.z < -B ? 0 : c.z > B ? 2 : 1
    const seam = p => { const a = p.clone().sub(c).dot(along); return Math.min(inside[0] ? L + a : 99, inside[1] ? L - a : 99) }
    const told = (a0, a1, z = zone) => this._told([P(a0, -B), P(a1, -B), P(a1, B), P(a0, B)], n, { run, face: k * 2 + (s > 0 ? 1 : 0), zone: z, seam })
    const o = { sheet, P, n, u, along, told, run }

    // The hub's own: the girders that meet at the middle, and which end of each is there.
    const core = c.lengthSq() < S * S / 4 + 1 ? -Math.sign(c.getComponent(run)) : 0
    const bay = (L - SLEEVE - FITTING) / 3
    for (const e of [-1, 1]) {
      const x = i => e * (FITTING + i * bay), plain = deal() < 0.5 ? 0 : 1
      for (let i = 0; i < 3; i++) {
        // What a bay is says which way the girder goes and which layer it is in: gate to gate has a channel
        // down it, an upright has ribs, one across has its layer's own pieces. One bay in two is a bare slab,
        // and so is the last before each joint, which has the joint's name on it.
        const own = core === e && i > 0
        this._bay(o, x(i), x(i + 1), own ? 'core' : i === 2 ? 'slab' : run === 2 ? 'channel' : i === plain ? 'slab' : run === 1 ? 'ribs' : 'layer', zone)
        if (i === 2 && !own) this._number(this._joinNo(c.clone().addScaledVector(along, e * S / 2)), P((x(2) + x(3)) / 2 + e * 0.1, 0, 0.006), this._up(n, c), n, NAME, told(x(2), x(3))())
      }
      for (let i = 1; i < 3; i++) this._strap(o, x(i) - 0.25, x(i) + 0.25, 4)
      this._sleeve(o, e, inside[e > 0 ? 1 : 0] && run < k)
    }
    this._fitting(o, this.lit[zone])
  }

  /** A module of the sheet over a0 to a1 along and b0 to b1 across, h up. `turn`: its length goes across. */
  _tile({ sheet, P, n }, at, name, a0, a1, b0, b1, h = 0, turn = false, cut = 1) {
    const { deal } = this
    sheet.quad([P(a0, b0, h), P(a1, b0, h), P(a1, b1, h), P(a0, b1, h)], n, sheetUv(MODULES[name], (turn ? 1 : 0) + (deal() < 0.5 ? 2 : 0), deal() < 0.5, cut), at, [0.80 + 0.40 * deal(), (deal() - 0.5) * 0.2, 0, deal()])
  }

  /** What is between two ribs: the chords, their cut corner, and what `kind` says. */
  _bay(o, a0, a1, kind, layer) {
    if (a0 > a1) [a0, a1] = [a1, a0]
    const { sheet, P, n, u, told, run } = o, { B, deal } = this, core = kind === 'core', tell = told(a0, a1, core ? 1 : undefined), at = tell(), mid = (a0 + a1) / 2
    const flat = B - EDGE
    for (const s of [-1, 1]) for (const [x, y] of [[a0, mid], [mid, a1]]) this._tile(o, at, 'trim', x, y, s > 0 ? WEB : -flat, s > 0 ? flat : -WEB, 0, false, 0.75)
    const slant = n.clone().add(u).normalize(), edge = [P(a0, flat), P(a1, flat), P(a1, B, -EDGE), P(a0, B, -EDGE)]
    sheet.plain(edge, slant, this._told(edge, slant, { run: -2 - run })())
    if (core) return this._cell(o, a0, a1, tell)
    const row = list => { for (const s of [-1, 0]) this._tile(o, at, pick(deal, list), a0, a1, s * WEB, (s + 1) * WEB) }
    if (kind === 'slab') return this._tile(o, at, 'big', a0, a1, -WEB, WEB)
    if (kind === 'ribs') return row(['ribs'])
    if (kind === 'layer') {
      if (layer < 2) return row(layer ? ['twin'] : ['hatch', 'vent'])
      for (const p of [[a0, mid], [mid, a1]]) for (const s of [-1, 0]) this._tile(o, at, 'brace', ...p, s * WEB, (s + 1) * WEB)
      return
    }
    const w = 0.65
    for (const s of [-1, 1]) this._tile(o, at, 'vent', a0, a1, s > 0 ? w : -WEB, s > 0 ? WEB : -w)
    this._channel(o, a0, a1, w, DEEP, tell, 'pipes')
  }

  /**
   * A channel w either side of the middle and `deep`. Its lips keep the sun off some
   * of its floor and its walls, and as the sun stays where it is, how much is known
   * here: each is cut in two along the edge of that shadow.
   */
  _channel(o, a0, a1, w, deep, tell, floor, glow = 0) {
    const { sheet, P, n, u, along } = o, { sun } = this.sky, up = n.dot(sun), over = up > 0 ? deep * u.dot(sun) / up : 0
    const lo = Math.min(w, Math.max(-w, -w - over)), hi = Math.max(-w, Math.min(w, w - over)), v = b => (b + w) / (2 * w) // lit from lo to hi
    for (const [b0, b1, lit] of [[-w, lo, 0], [lo, hi, 1], [hi, w, 0]]) {
      if (b1 - b0 < 0.01) continue
      const pts = [P(a0, b0, -deep), P(a1, b0, -deep), P(a1, b1, -deep), P(a0, b1, -deep)], at = tell(lit, 0.8)
      if (!floor) { sheet.plain(pts, n, at, glow); continue }
      const [x, y, wide, tall] = MODULES[floor]
      sheet.quad(pts, n, sheetUv([x, y + tall * (1 - v(b1)), wide, tall * (v(b1) - v(b0))], 0, false), at, [1, 0, glow, 0.5])
    }
    for (const s of [-1, 1]) {
      const f = u.clone().multiplyScalar(-s), to = f.dot(sun), down = up > 0 && to > 0 ? Math.min(deep, 2 * w * up / to) : deep // lit this far down
      for (const [h0, h1, lit] of [[0, down, 1], [down, deep, 0]]) if (h1 - h0 > 0.01) sheet.plain([P(a0, s * w, -h0), P(a1, s * w, -h0), P(a1, s * w, -h1), P(a0, s * w, -h1)], f, tell(lit, 0.7), glow)
    }
    // An end is shaded from the side the sun comes over, deeper the further from it: the edge runs down from that corner.
    const side = u.dot(sun), slope = up / Math.max(Math.abs(side), 1e-3), far = Math.min(2 * w, deep / slope), low = far * slope
    for (const [a, s] of [[a0, 1], [a1, -1]]) {
      const f = along.clone().multiplyScalar(s)
      const piece = (lit, ...pts) => sheet.quad(pts.map(([x, h]) => P(a, Math.sign(side) * (w - x), -h)), f, pts.map(([x, h]) => [(a + x) / SHEET, h / SHEET]), tell(lit, 0.7), [1, 0, glow, -1])
      if (up <= 0 || f.dot(sun) <= 0) { piece(0, [0, 0], [2 * w, 0], [2 * w, deep], [0, deep]); continue }
      const half = [far / 2, low / 2]
      piece(1, [far, 0], [0, 0], half, [far, low])
      piece(0, [0, low], [0, 0], half, [far, low])
      if (2 * w - far > 0.01) piece(1, [far, 0], [2 * w, 0], [2 * w, deep], [far, deep])
      if (deep - low > 0.01) piece(0, [0, low], [2 * w, low], [2 * w, deep], [0, deep])
    }
  }

  /** A band across the face from a0 to a1, PROUD, its top out of `n` pieces of trim, and its sides closed. */
  _strap(o, a0, a1, n) {
    const E = this.B + PROUD, at = o.told(a0, a1)()
    for (let i = 0; i < n; i++) this._tile(o, at, 'trim', a0, a1, -E + 2 * E * i / n, -E + 2 * E * (i + 1) / n, PROUD, true, Math.min(1, 2 * E / n / (a1 - a0) / 4))
    this._sides(o, a0, a1, at)
  }

  /** The two edges of something PROUD across the face, down past the girder's cut corners. */
  _sides({ sheet, P, along, n }, a0, a1, at) {
    const E = this.B + PROUD
    for (const [a, s] of [[a0, -1], [a1, 1]]) sheet.plain([P(a, -E, PROUD), P(a, E, PROUD), P(a + s * 0.02, E, -EDGE - 0.02), P(a + s * 0.02, -E, -EDGE - 0.02)], along.clone().multiplyScalar(s), at)
  }

  /** Where a girder goes into a joint: three heavy plates, tape, and in an inside corner a fillet. */
  _sleeve(o, e, weld) {
    const { sheet, P, n, along, told } = o, { L, B, deal } = this, E = B + PROUD
    const [a0, a1] = e > 0 ? [L - SLEEVE, L] : [-L, SLEEVE - L], at = told(a0, a1)(), side = pick(deal, ['brace', 'port', 'port'])
    for (let i = 0; i < 3; i++) this._tile(o, at, i === 1 ? 'port' : side, a0, a1, -E + 2 * E * i / 3, -E + 2 * E * (i + 1) / 3, PROUD)
    this._sides(o, a0, a1, at)
    if (!weld) return
    const f = n.clone().addScaledVector(along, -e).normalize(), w = WELD + PROUD
    for (let i = 0; i < 2; i++) {
      const [b0, b1] = [(i - 1) * E, i * E], q = [P(e * (L - w), b0, PROUD), P(e * (L - w), b1, PROUD), P(e * L, b1, w), P(e * L, b0, w)]
      const t = this._told(q, f, {})(1, 0.62)
      sheet.quad(q, f, sheetUv(MODULES.trim, 0, false), t, [0.9, 0, 0, deal()])
    }
  }

  /** Round the middle of a girder: a collar with a slot across it, and a tube of light in the slot, held by clamps. */
  _fitting(o, lit) {
    const { sheet, P, n, u, along, told } = o, { B } = this, E = B + PROUD, slot = 0.22, reach = 2.3, down = 0.20, tell = told(-FITTING, FITTING), at = tell()
    for (const s of [-1, 1]) for (const i of [-1, 0]) this._tile(o, at, 'trim', s > 0 ? slot : -FITTING, s > 0 ? FITTING : -slot, i * E, (i + 1) * E, PROUD, true)
    this._sides(o, -FITTING, FITTING, at)
    for (const s of [-1, 1]) {
      sheet.plain([P(-slot, s * reach, PROUD), P(slot, s * reach, PROUD), P(slot, s * E, PROUD), P(-slot, s * E, PROUD)], n, at)
      const dark = tell(0, 0.8)
      sheet.plain([P(s * slot, -reach, PROUD), P(s * slot, reach, PROUD), P(s * slot, reach, -down), P(s * slot, -reach, -down)], along.clone().multiplyScalar(-s), dark, 0.55)
      sheet.plain([P(-slot, s * reach, PROUD), P(slot, s * reach, PROUD), P(slot, s * reach, -down), P(-slot, s * reach, -down)], u.clone().multiplyScalar(-s), dark, 0.3)
      sheet.plain([P(0, -reach, -down), P(0, reach, -down), P(s * slot, reach, -down), P(s * slot, -reach, -down)], n, dark, 0.5)
    }
    const held = [-reach, -0.78, 0.78, reach]
    for (let i = 0; i < 3; i++) {
      const [b0, b1] = [held[i] + (i ? 0.13 : 0.06), held[i + 1] - (i < 2 ? 0.13 : 0.06)]
      lit.quad([P(-0.11, b0, -0.05), P(0.11, b0, -0.05), P(0.11, b1, -0.05), P(-0.11, b1, -0.05)], n)
      if (i) sheet.block(P(0, held[i], -0.08), [along, u, n], [slot, 0.12, 0.12], at)
    }
  }

  // ----------------------------------------------------------------- the joints

  /** Which name a joint has: its layer, then its place across it. */
  _joinNo(j) { return [j.z, -j.y, j.x].reduce((v, x) => v * 3 + Math.round(x / this.S) + 1, 0) }
  /** Which way up it is written on a face that looks along n. */
  _up(n, at) { return Math.abs(n.y) > 0.5 ? V(0, 0, -Math.sign(at.z || 1)) : V(0, 1, 0) }

  /** Where girders meet: a cap on each side none comes out of, with the joint's name on it. */
  _joint(sheet, j) {
    const { B } = this, E = B + PROUD, w = E - 0.95
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      if (this._runs(j, k, s)) continue
      const n = axisOf(k).multiplyScalar(s), along = axisOf((k + 1) % 3), u = n.clone().cross(along)
      const P = (a, b, h = 0) => j.clone().addScaledVector(along, a).addScaledVector(u, b).addScaledVector(n, B + h)
      const at = this._told([P(-B, -B), P(B, -B), P(B, B), P(-B, B)], n)(), o = { sheet, P, n }
      this._tile(o, at, 'big', -w, w, -w, w, PROUD)
      for (const e of [-1, 1]) for (const i of [-1, 0]) {
        this._tile(o, at, 'trim', i * E, (i + 1) * E, e > 0 ? w : -E, e > 0 ? E : -w, PROUD, false, 0.93)
        this._tile(o, at, 'trim', e > 0 ? w : -E, e > 0 ? E : -w, i * w, (i + 1) * w, PROUD, true, 0.68)
      }
      this._number(this._joinNo(j), P(0, 0, PROUD + 0.006), this._up(n, j), n, 3.4, at)
    }
  }

  // -------------------------------------------------------------------- the hub

  /** The reactor's cells: a deep channel in each girder where it leaves the middle, and lit panes down it. */
  _cell(o, a0, a1, tell) {
    const { sheet, P, n, along, u } = o, { deal } = this, at = tell(), w = 0.60
    for (const s of [-1, 1]) this._tile(o, at, 'ribs', a0, a1, s > 0 ? w : -WEB, s > 0 ? WEB : -w)
    this._channel(o, a0, a1, w, 0.34, tell, null, 0.6)
    const n_ = 4, long = (a1 - a0 - 0.5) / n_
    for (let i = 0; i < n_; i++) {
      const x = a0 + 0.25 + i * long
      this.lit[3].quad([P(x + 0.10, -0.42, -0.30), P(x + long - 0.10, -0.42, -0.30), P(x + long - 0.10, 0.42, -0.30), P(x + 0.10, 0.42, -0.30)], n)
      if (i) sheet.block(P(x, 0, -0.12), [along, u, n], [0.07, w, 0.14], at)
    }
  }

  /**
   * The cage round the middle, about where the bare map's is: twelve struts from
   * girder to girder, lit inside and out. And in each corner between three girders,
   * a lens. Like the bare one, it is only to be looked at: you fly through it.
   */
  _hub() {
    const { B } = this, sheet = new Frame(V(0, 0, 0)), lit = this.lit[3], R = 13
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const x = axisOf((k + 1) % 3).multiplyScalar(s), y = axisOf((k + 2) % 3).multiplyScalar(t), z = axisOf(k)
      const a = x.clone().multiplyScalar(R).addScaledVector(y, B - 0.1), b = y.clone().multiplyScalar(R).addScaledVector(x, B - 0.1)
      const d = b.clone().sub(a), len = d.length(), out = x.clone().add(y).normalize(), mid = a.clone().add(b).multiplyScalar(0.5)
      d.normalize()
      const block = (c, h) => {
        const ax = [d, z, out]
        for (let i = 0; i < 3; i++) for (const e of [1, -1]) {
          const n = ax[i].clone().multiplyScalar(e), [p, q] = [ax[(i + 1) % 3], ax[(i + 2) % 3]], [hp, hq] = [h[(i + 1) % 3], h[(i + 2) % 3]]
          const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([f, g]) => c.clone().addScaledVector(n, h[i]).addScaledVector(p, f * hp).addScaledVector(q, g * hq))
          sheet.plain(pts, n, this._told(pts, n)())
        }
      }
      for (const e of [-1, 1]) {
        block(mid.clone().addScaledVector(z, e * 0.40), [len / 2, 0.10, 0.27])
        block(mid.clone().addScaledVector(d, e * (len / 2 - 0.45)), [0.55, 0.85, 0.42])
      }
      block(mid, [len / 2, 0.32, 0.12])
      const n = 7, long = (len - 2.2) / n
      for (let i = 0; i < n; i++) {
        const c = mid.clone().addScaledVector(d, (i - (n - 1) / 2) * long)
        if (i) block(c.clone().addScaledVector(d, -long / 2), [0.09, 0.32, 0.22])
        for (const g of [-1, 1]) lit.quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([f, h]) => c.clone().addScaledVector(d, f * (long / 2 - 0.16)).addScaledVector(z, h * 0.25).addScaledVector(out, g * 0.13)), out.clone().multiplyScalar(g))
      }
    }
    // The corner between three girders is no place for a body: a cut across it 1.1 m up each.
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const n = V(x, y, z).normalize(), c = V(x, y, z).multiplyScalar(B + PROUD), leg = 1.05
      const tri = (l, h) => [V(x * l, 0, 0), V(0, y * l, 0), V(0, 0, z * l)].map(p => p.add(c).addScaledVector(n, h))
      const [p, q, r] = tri(leg, 0), told = this._told([p, q, r, r], n)()
      sheet.quad([p, q, r, r.clone().lerp(p, 0.5)], n, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], told, [1, 0, 0, -1])
      const m = p.clone().add(q).add(r).divideScalar(3), [i, j, l] = [p, q, r].map(v => v.clone().lerp(m, 0.22).addScaledVector(n, 0.02))
      lit.quad([i, j, l, l.clone().lerp(i, 0.5)], n)
    }
    return sheet
  }

  // ------------------------------------------------------------------- its paint

  _parts(renderer) {
    const self = this
    return [(function* () {
      const art = self.art = yield* stationArt(renderer, self.drawn)
      for (const u of [self.plating, self.painted]) { u.uA.value = art.kitA; u.uGrain.value = art.grain }
      self.plating.uB.value = art.kitB
      self.painted.uB.value = art.stencil
    })()]
  }

  *bake(renderer) {
    yield* super.bake(renderer)
    this.plating.uEnv.value = this.env
  }

  dispose() {
    super.dispose()
    this.art?.dispose()
  }
}
