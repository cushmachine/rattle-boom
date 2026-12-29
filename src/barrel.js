import * as THREE from 'three'
import { CFG } from './config.js'
import { mulberry32 } from './rng.js'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { Flat, Station, V } from './station.js'
import { Frame } from './yard.js'
import { axisOf } from './quarry.js'
import { FITTINGS, Face, Lit, cove } from './face.js'
import { BARREL_ART, FIRST, PARTS, marksOn } from './barrel-art.js'
import { MANY, THROUGH, barrelMaterial, barrelUniforms, whoTexture } from './barrel-mat.js'
import { PAPER, signAt } from './chart.js'
import { AIR, COIL, GUN, HULL, L, LEAN, LIT, PANE, RIB, RIBS, SILL, SLOTS, SUN, TALL, THICK, W, through } from './slots.js'

// LANE, dressed (the high look, src/gfx.js): the barrel of a railgun in orbit, a mass
// driver as big as a street. World._room and World._stones still build what you land on, crawl, stand behind and
// shoot, undrawn, and all of this is laid over it, as on CORNER.
//
// It is lit by the sun, off a mirror that stands beside the middle of it, through slots down one side
// (src/slots.js): long bars across the bore, with true shade between. The four ribs are its coils; a pair of
// rails goes the length of floor and roof; the keeps are its bastions and the nest its breech block. Cyan's half is written out and
// amber's is the same turned half a turn about x, so there is one of each thing below for the two.

export const WOUND = 4.4, HOOP = 0.6           // m of winding on the walls either side of a coil, and the band that holds its edge
export const HELD = RIB.half + WOUND + HOOP    // so far from a coil's middle its fittings go
export const RAIL = { slot: 1.5, rail: 1.4 }   // half the slot between the rails, m, and a rail
export const BED = RAIL.slot + RAIL.rail
export const FRAME = 0.7                       // round a slot
export const ENDS = 0.6                        // m the fillets take of a wall's edge
export const turned = v => V(v.x, -v.y, -v.z)
/** The bays between the coils, from the middle to cyan's gate: metres off the middle, and whether each end is against a coil. */
export const BAYS = [[0, RIBS[0] - RIB.half, false, true], [RIBS[0] + RIB.half, RIBS[1] - RIB.half, true, true], [RIBS[1] + RIB.half, L, true, false]]

/** For what shines a few cm before something: at the far end, through a scope, the two are at one depth. */
const NEARER = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }
const UNLIT = { quad() {} } // the lines in those fillets are gateLines()

export class Barrel extends Station {
  constructor(world) {
    const lit = new THREE.Color(0xf2f6f4)
    super(world, BARREL_ART, { near: 60, far: 620, haze: [AIR, AIR], hemi: new THREE.Color(0x35506a), key: lit, rim: lit, rimLight: 0.5 })
    this.parts = PARTS
    this.rims = true      // the edges of slabs catch a little light (Face.edges)
    Object.assign(this.wears, { uPlanetAt: V(0, 0, 0), uNebulaAt: V(1, 0, 0) })
    for (const z of [-88, 0, 88]) this.probes.push({ pos: V(0, 6 * Math.sign(z), z), mats: [], env: null })
    this.cubes = []       // { c, h }
  }

  /** The walls wait until it is known what stands in their light (close). */
  *build() { this._dust() }
  *gates(gates) { this.doors = gates }
  stone(mesh, h) { this.cubes.push({ c: mesh.position, h }) }

  // ---------------------------------------------------------------- its shadows

  /**
   * What the shader is told of a piece with these corners: which boxes could be between it and the sun, as where
   * they are on the list and how many; or -1, if none of the sun gets to it at all. A box is left out if the piece lies along one of its
   * faces, or beyond it, on the side the sun is.
   */
  _who(pts) {
    const [a, b, c = b, d = a] = pts, N = Math.min(9, Math.max(3, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(d), b.distanceTo(c)) / 1.3) + 1)), at = []
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const u = i / (N - 1), v = j / (N - 1), p = V(0, 0, 0).addScaledVector(a, (1 - u) * (1 - v)).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v).addScaledVector(d, (1 - u) * v)
      if (through(p.x, p.y, p.z, 2.6) > 0) at.push(p)
    }
    if (!at.length) return [-1, 0]
    const mid = pts.reduce((m, p) => m.add(p), V(0, 0, 0)).divideScalar(pts.length), r = Math.max(...pts.map(p => p.distanceTo(mid))), way = V(0, 0, 0), near = []
    for (const [i, x] of this.casters.entries()) {
      // Is it anywhere by the way there?
      way.copy(this.sun).sub(mid); const l2 = way.lengthSq(), k = Math.max(0, Math.min(1, V(0, 0, 0).copy(x.c).sub(mid).dot(way) / l2))
      if (way.multiplyScalar(k).add(mid).distanceTo(x.c) > x.r + r + 0.5) continue
      const own = pts.map(x.into), sun = x.sun, h = x.h.toArray()
      if ([0, 1, 2].some(m => [-1, 1].some(s => s * sun[m] > h[m] && own.every(p => s * p[m] > h[m] - 0.15)))) continue // and its cut corners are its faces too
      let some = 0, all = 0
      for (const q of at) {
        const p = x.into(q)
        for (const spare of [0.48, -0.25]) {
          let lo = 0, hi = 1
          for (let m = 0; m < 3; m++) { const w = h[m] + spare, e = sun[m] - p[m] || 1e-9, s = (-w - p[m]) / e, t = (w - p[m]) / e; lo = Math.max(lo, Math.min(s, t)); hi = Math.min(hi, Math.max(s, t)) }
          if (hi > lo) { if (spare > 0) some++; else all++ }
        }
      }
      if (all === at.length) return [-1, 0]
      if (some) near.push([some, i])
    }
    if (!near.length) return [0, 0]
    // What hides the most of it is asked first. Many pieces have the same few in their way.
    const list = near.sort((p, q) => q[0] - p[0]).slice(0, MANY).map(([, i]) => i), key = list.join()
    if (!this.lists.has(key)) { this.lists.set(key, this.list.length); this.list.push(...list) }
    this.most = Math.max(this.most ?? 0, near.length)
    return [this.lists.get(key), list.length]
  }

  /** The stones and the cubes are in. */
  *close() {
    const { world } = this, sun = this.sun = V(...SUN.at)
    this.casters = world.casters().map(b => {
      const h = b.h.x === undefined ? V(b.h, b.h, b.h) : b.h, back = b.q?.clone().invert(), lean = b.lean ?? 0, q = V(0, 0, 0)
      const into = p => { q.copy(p).sub(b.c); if (back) q.applyQuaternion(back); return [q.x, q.y - lean * q.z, q.z] }
      return { c: b.c, h, r: h.length() + Math.abs(lean) * h.z, into, sun: into(sun) }
    })
    const v = value => ({ value }), black = () => ({ uA: v(null), uB: v(null), uGrain: v(null) })
    this.light = { ...barrelUniforms(this.doors[0], world.casters()), uCarry: v(new THREE.Vector4()) }
    Object.assign(this, { list: [], lists: new Map() })
    const make = (kind, paint) => { const m = barrelMaterial({ ...this.light, ...black() }, paint); m.userData.kind = kind; this.mats.push(m); return m }
    const mat = make('WALL', false), laid = make('WALL', false) // one program: the second is for what lies over the first
    Object.assign(laid, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const show = (sheet, m, order) => { if (!sheet.pos.length) return; const o = new THREE.Mesh(sheet.geometry(), m); o.position.copy(sheet.middle); o.renderOrder = order; this.scene.add(o) }
    const who = p => this._who(p)
    this.stencils = new Lit(V(0, 0, 0), who)
    /** Pieces of it, dealt the same each time off `key`: `put` is given a Face to lay for each it names. */
    const sheets = function* (key, middle, order, what, put) {
      const sheet = new Lit(middle, who), over = new Frame(middle)
      this.rng = mulberry32(0x1a4e + key)
      yield* put((o, u, v_, n) => new Face(this, sheet, over, { o, u, v: v_, n, who, core: -1 - what }))
      show(over, laid, order); yield
      show(sheet, mat, order + 1); yield
    }.bind(this)
    /** The same for both teams: `put(face, side)`, where a face is given as cyan has it. */
    const both = function* (key, order, at, what, put) { for (const side of [0, 1]) { const t = side ? turned : v_ => v_; yield* sheets(key, t(at), order, what, face => put((o, u, v_, n) => face(t(o), t(u), t(v_), t(n)), side)) } }

    // What hides something goes first, so that a card which shades in order works nothing out twice.
    for (const [i, slab] of world.stones.entries()) yield* sheets(100 + i % 8, slab.position.clone(), -6, GUN, function* (face) { this._stone(face, slab.userData.frame, i) }.bind(this))
    for (const [i, { c, h }] of this.cubes.slice(0, this.cubes.length / 2).entries()) yield* both(200 + i, -6, c, GUN, function* (face) { this._cube(face, c, h, i) }.bind(this)) // cyan's; amber's four are those, turned
    for (const [i, r] of RIBS.entries()) yield* both(300 + i, -4, V(0, 0, -r), COIL, function* (face) { this._coil(face, r, i) }.bind(this))
    const slotted = (face, ...how) => this._slotted(face(V(W, 0, 0), V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0)), ...how), wide = HELD - RIB.half
    for (const [i, bay] of BAYS.entries()) yield* both(400 + i, -2, V(0, 0, -(bay[0] + bay[1]) / 2), HULL, function* (face, side) { // its four walls
      const out = V(0, 0, -1)
      this._far(face(V(-W, 0, 0), out, V(0, 1, 0), V(1, 0, 0)), bay, side); yield
      for (const s of [-1, 1]) { this._floor(face(V(0, s * W, 0), out, V(-s, 0, 0), V(0, -s, 0)), bay, side); yield }
      if (i) slotted(face, -bay[1], -bay[0], bay[3] ? wide : ENDS, wide, SLOTS.filter(l => -l.at > bay[0] - 8 && -l.at < bay[1]))
      yield
    }.bind(this))
    yield* sheets(440, V(0, 0, 0), -2, HULL, function* (face) { slotted(face, -BAYS[0][1], BAYS[0][1], wide, wide, SLOTS.filter(l => Math.abs(l.at) < BAYS[0][1])) }) // the middle one is one wall
    yield* both(500, -2, V(0, 0, -L), HULL, function* (face, side) { this._gateWall(face(V(0, 0, -L), V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)), side) }.bind(this))
    const fillets = new Frame(V(0, 0, 0))
    yield* this._coves(fillets); show(fillets, mat, -2)
    this.scene.add(...gateLines())
    yield
    yield
    const seen = [lightInAir(), planet(), ...mirror()]
    this.moving.push(...seen)
    this.scene.add(...seen, net())
    yield
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), make('STENCIL', true)))
    this.light.uWho.value = whoTexture(this.list)
    this.targets.push(this.light.uBox.value, this.light.uWho.value) // to be freed with them
    this.stencils = this.casters = this.lists = this.list = null
  }

  // ---------------------------------------------------------------- the walls

  /** What is wound on a wall on one side of a coil, from `d` off its core, away along `s`: turns of conductor between clamps, and a band. */
  _wound(f, d, s) {
    const [a, b] = s > 0 ? [d, d + WOUND] : [d - WOUND, d], n = 7, step = 2 * (W - ENDS) / n, held = 1.7, wall = f.core
    f.core = -1 - COIL
    for (let i = 0; i <= n; i++) {
      const y = -(W - ENDS) + i * step
      if (i < n) f.part('coil', [[a, y + held / 2], [b, y + held / 2], [b, y + step - held / 2], [a, y + step - held / 2]], { turn: 1, tone: 2.0 })
      const [y0, y1] = [Math.max(y - held / 2, -W), Math.min(y + held / 2, W)]
      f.part('clamp', [[a, y0], [b, y0], [b, y1], [a, y1]], { tone: 1.7, cut: 1 })
    }
    f.fill(Math.min(a, b), -W, Math.max(a, b), W)
    const e = s > 0 ? b : a - HOOP
    f.run('band', [e, W], [e, -W], 0, HOOP, { tone: 1.7, h: 0 })
    f.core = wall
  }

  // Nothing much is on what is round a gate (the bay with no coil at its far end): it is what whoever holds it is looked for against.

  /** The wall opposite the slots: the bars lie on this one, so there is nothing much on it but the metres. */
  _far(f, [d0, d1, in_, out], side) {
    const [a, b] = this._ends(f, d0, d1, in_, out)
    this._marks(f, marksOn('far', side).filter(m => m[1] > d0 && m[1] < d1))
    const n = Math.round((b - a) / 8.6)
    f.plates([a, -W], [n, 7], [(b - a) / n, 2 * W / 7], undefined, !out)
  }
  _ends(f, d0, d1, in_, out) {
    if (in_) this._wound(f, d0, 1)
    if (out) this._wound(f, d1, -1)
    return [d0 + (in_ ? HELD - RIB.half : 0), d1 - (out ? HELD - RIB.half : 0)]
  }

  /** Floor and roof: the rails down the middle of each. */
  _floor(f, [d0, d1, in_, out], side) {
    const [a, b] = this._ends(f, d0, d1, in_, out), n = Math.round((b - a) / 8.6)
    f.trench([a, 0], [b, 0], RAIL.slot, RAIL.slot, { deep: 1.0, pitch: 2.2, fin: 0.5 })
    for (const s of [-1, 1]) f.run('chord', [a, 0], [b, 0], s < 0 ? -BED : RAIL.slot, RAIL.rail, { tone: 1.25 })
    this._marks(f, marksOn('floor', side).filter(m => m[1] > d0 && m[1] < d1))
    for (const s of [-1, 1]) f.plates([a, s < 0 ? -W : BED], [n, 3], [(b - a) / n, (W - BED) / 3], undefined, !out)
  }

  /** The wall with slots in it, from a0 to a1 along z; `wound0`, `wound1`: what of each end is taken. Everything between them leans as they do. */
  _slotted(f, a0, a1, wound0, wound1, slots) {
    if (wound0 > 1) this._wound(f, a0, 1)
    if (wound1 > 1) this._wound(f, a1, -1)
    const { rng } = this, top = TALL + FRAME, l = slots.map(s => s).sort((p, q) => p.at - q.at), from = wound0 > 1 ? a0 + wound0 : a0, to = wound1 > 1 ? a1 - wound1 : a1
    const lean = b => LEAN * b, straight = x => () => x, by = (s, e) => b => s.at + lean(b) + e * (s.half + FRAME)
    // Plates over what is between two edges, each given by where it is at a height.
    const fill = (p, q, b0, b1, rows) => {
      for (let j = 0; j < rows; j++) {
        const [y0, y1] = [b0 + (b1 - b0) * j / rows, b0 + (b1 - b0) * (j + 1) / rows], wide = (q(y0) - p(y0) + q(y1) - p(y1)) / 2, n = Math.max(1, Math.round(wide / 7))
        for (let i = 0; i < n; i++) {
          const x = (y, k) => p(y) + (q(y) - p(y)) * k / n, r = rng()
          this.near = [wide / n / 4, (y1 - y0) / 4]
          f.part(wide / n > 4 && r > 0.75 ? 'lap' : 'slab', [[x(y0, i), y0], [x(y0, i + 1), y0], [x(y1, i + 1), y1], [x(y1, i), y1]], { tone: 0.80 + 0.36 * rng(), rough: (rng() - 0.5) * 0.14, turn: 2 * (rng() * 2 | 0), near: this.near })
        }
      }
    }
    const edges = [straight(from), ...l.flatMap(s => [by(s, -1), by(s, 1)]), straight(to)]
    for (let i = 0; i < edges.length; i += 2) fill(edges[i], edges[i + 1], -top, top, 6)
    for (const s of [-1, 1]) fill(straight(from), straight(to), s < 0 ? -W : top, s < 0 ? -top : W, 1)
    for (const s of l) {
      const x = (b, e, k = s.half) => s.at + lean(b) + e * k, strip = (p, q, b0, b1, o) => f.part('band', [[p(b0), b0], [q(b0), b0], [q(b1), b1], [p(b1), b1]], { tone: 1.2, ...o })
      const n = 2 * Math.round(TALL / PANE)
      for (let i = 0; i < n; i++) {
        const [b0, b1] = [(i - n / 2) * PANE, (i + 1 - n / 2) * PANE], in0 = b0 + SILL, in1 = b1 - SILL
        for (const e of [-1, 1]) strip(b => x(b, e) + Math.min(e, 0) * FRAME, b => x(b, e) + Math.max(e, 0) * FRAME, b0, b1, { turn: 1, cut: 1 })
        strip(b => x(b, -1), b => x(b, 1), i ? b0 - SILL : b0, in0, { cut: 1 })
        if (i === n - 1) strip(b => x(b, -1), b => x(b, 1), in1, b1, { cut: 1 })
        this._reveal(f, [[x(in0, -1), in0], [x(in0, 1), in0], [x(in1, 1), in1], [x(in1, -1), in1]])
      }
      for (const e of [-1, 1]) strip(b => x(b, -1) - FRAME, b => x(b, 1) + FRAME, e < 0 ? -top : TALL, e < 0 ? -TALL : top, { cut: 1 })
    }
  }

  _reveal(f, c) {
    for (const [pts, n] of reveal(c.map(p => f.at(...p)))) f.sheet.plain(pts, n, () => ({ sec: [-1, 0, 0, -1], loc: [0, 0, 0, 0] }))
  }

  /** The paint on a wall. It is faintly bright: how far you are has to be read in the dark. A long one is cut up, so that each part knows what is in its light. */
  _marks(f, list) {
    for (const [[u0, v0, u1, v1], x, y, w, h, way] of list) {
      const [a, b] = way?.[1] ? [h, w] : [w, h], n = w > 2 ? 4 : 1
      f.fill(x - a, y - b, x + a, y + b)
      for (let i = 0; i < n; i++) { const [p, q] = [i, i + 1].map(k => u0 + (u1 - u0) * k / n); this.stencils.quad(signAt(f, x, y, w, h, way, [i / n, (i + 1) / n]), f.n, [[p, v0], [q, v0], [q, v1], [p, v1]], null, [1, 0, 0.13, 0]) }
    }
  }

  // ---------------------------------------------------------------- the coils

  /** Coil `r` metres out: its core stands 3 m in, wound on both its faces, clamped, and lit in a slot round its inside: one length to a side on the inner, two on the outer. */
  _coil(face, r, no) {
    const I = W - RIB.deep, z = -r, H = RIB.half
    for (let k = 0; k < 4; k++) {
      const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k], n = V(-c, -s, 0), along = V(-s, c, 0)
      { // its inside: a trench round it between two bands
        const f = face(n.clone().multiplyScalar(-I).setZ(z), along, V(0, 0, 1), n), w = 0.42, on = no ? [[-13.5, -6.5], [6.5, 13.5]] : [[-4.5, 4.5]]
        const stops = [-I, ...on.flat(), I]
        for (let i = 0; i + 1 < stops.length; i++) f.trench([stops[i], 0], [stops[i + 1], 0], w, w, { deep: i % 2 ? 0.25 : 0.6, pitch: i % 2 ? 1.75 : 1.5, glow: i % 2 ? 0.75 : 0, h: 0 })
        for (const e of [-1, 1]) f.run('band', [-I, 0], [I, 0], e < 0 ? -H : w, H - w, { tone: 2.0, h: 0 })
      }
      for (const e of [-1, 1]) { // and its two faces, mitred where they meet
        const f = face(V(0, 0, z + e * H), along, n, V(0, 0, e)), y = d => -W + d, at = (x, d) => [x, y(d)], turns = 1.9, m = 6
        const ring = (name, d0, d1, o) => { for (let i = 0; i < m; i++) { const q = (i_, d) => (W - d) * (2 * i_ / m - 1); f.part(name, [at(q(i, d0), d0), at(q(i + 1, d0), d0), at(q(i + 1, d1), d1), at(q(i, d1), d1)], { cut: 1, ...o }) } }
        ring('band', RIB.deep - 0.55, RIB.deep, { tone: 2.0 })
        ring('coil', RIB.deep - 0.55 - turns, RIB.deep - 0.55, { tone: 2.0, turn: 0 })
        ring('keel', 0, RIB.deep - 0.55 - turns, { tone: 0.9 })
      }
    }
  }

  // ----------------------------------------------------------------- the ends

  _gateWall(f, side) {
    const { normal, color, w, h } = this.doors[side], K = 1.3, r = normal.clone().negate(), t = V(1, 0, 0), c = r.clone().multiplyScalar(L), [hw, hh] = [w / 2, h / 2], [a, b] = [hw + 0.5 * K, hh + 0.5 * K]
    for (const s of [-1, 1]) {
      f.run('band', [-a, s * b], [a, s * b], s < 0 ? -1.4 : 0, 1.4, { tone: 1.25 }); f.run('band', [s * a, -b - 1.4], [s * a, b + 1.4], s < 0 ? 0 : -1.4, 1.4, { tone: 1.25 })
      for (const e of [-1, 1]) f.rib([s * (a + 1.8), e * (b + 1.8)], [s * 28.6, e * 28.6], 0.6, 1.1, { deep: 0.7 }) // braces, out to its corners
    }
    for (const s of [-1, 1]) {
      f.plates([-W, s < 0 ? -W : b], [7, 3], [2 * W / 7, (W - b) / 3], undefined, true)
      f.plates([s < 0 ? -W : a, -b], [3, 2], [(W - a) / 3, b], undefined, true)
    }
    const pane = this._gate(f.sheet, undefined, (d, x, y) => c.clone().addScaledVector(r, d * K).addScaledVector(t, x * K).setY(y * K), r, t, hw / K, hh / K, color, K, 0.05)
    Object.assign(pane.material, NEARER)
  }

  // ------------------------------------------------------- what stands in the bore

  /** A stone (World.addStone): a wedge of gunmetal with a floor or two, and on each a wall to shoot from. */
  _stone(face, { u, n, f, at, d, t, W: w, wallW, rise, two, wallT, floors }, no) {
    const hw = w / 2, hd = d / 2, tone = 0.86, P = (a, b, c) => at.clone().addScaledVector(u, a).addScaledVector(n, b).addScaledVector(f, c)
    const slope = x => rise * (x + hd) / d
    const plain = (F, x0, y0, x1, y1, nx, ny, o) => { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) F.rect('slab', x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny, x0 + (x1 - x0) * (i + 1) / nx, y0 + (y1 - y0) * (j + 1) / ny, { tone: tone * (0.9 + 0.2 * this.rng()), turn: this.rng() * 4 | 0, near: [(x1 - x0) / nx / 4, (y1 - y0) / ny / 4], ...o }) }
    // Its two ends.
    for (const s of [-1, 1]) {
      const F = face(P(s * hw, 0, 0), f.clone(), n.clone(), u.clone().multiplyScalar(s)), lo = x => two ? slope(x) - t - rise : -t, m = 3, b = 0.6
      const run = (name, p, q, x0, x1, o) => F.part(name, [[x0, p(x0)], [x1, p(x1)], [x1, q(x1)], [x0, q(x0)]], o)
      for (let i = 0; i < m; i++) {
        const [x0, x1] = [-hd + d * i / m, -hd + d * (i + 1) / m]
        run('band', x => slope(x) - b, slope, x0, x1, { tone: 1.2, turn: 0, rim: [b, b, 0, 0] })
        run('band', lo, x => lo(x) + b, x0, x1, { tone: 1.0, turn: 0, rim: [0, 0, b, b] })
        run(i === 1 ? 'louvre' : 'slab', x => lo(x) + b, x => slope(x) - b, x0, x1, { tone, turn: 0 })
      }
    }
    if (!two) {
      const B = face(P(0, -t / 2, -hd), u.clone(), n.clone(), f.clone().negate()), g = 0.55
      B.edges([hw, t / 2], g, 0, 1.15); plain(B, -hw + g, -t / 2 + g, hw - g, t / 2 - g, 3, 1)
      const U = face(P(0, -t, 0), u.clone(), f.clone(), n.clone().negate())
      U.edges([hw, hd], 0.8, 0, 1.1)
      U.rib([0, -hd + 0.8], [0, hd - 0.8], 0.55, 0.9, { deep: 0.7 })
      plain(U, -hw + 0.8, -hd + 0.8, hw - 0.8, hd - 0.8, 2, 2)
    }
    for (const { frame: [fu, fn, ff], off, spans, sill, top } of floors) {
      const Q = (a, b, c) => at.clone().addScaledVector(fu, a).addScaledVector(fn, b).addScaledVector(ff, c), len = Math.hypot(d, rise), up = ff.clone().multiplyScalar(d).addScaledVector(fn, rise).divideScalar(len), look = fn.clone().multiplyScalar(d).addScaledVector(ff, -rise).divideScalar(len)
      const fl = x => off + slope(x), back = hd - wallT, g = 0.7
      // The floor: nothing on it to be mistaken for a man, or to hide one.
      const F = face(Q(0, off + rise / 2, 0), fu.clone(), up, look), hl = len / 2
      F.edges([hw, hl], g, 0, 1.15)
      F.fill(-wallW / 2, hl - wallT * len / d - 0.1, wallW / 2, hl)
      if (!two) { this._number(FIRST + no % 8, F.at(0, -hl * 0.42, PAPER), up.clone(), look, 2.6); F.fill(-2.6, -hl * 0.42 - 1.4, 2.6, -hl * 0.42 + 1.4) }
      F.plates([-hw + g, -hl + g], [2, 2], [hw - g, hl - g])
      // Its front, and the wall over it, which is flush with it.
      const A = face(Q(0, 0, hd), fu.clone(), fn.clone(), ff), low = off - t, high = off + rise, mid = (low + high) / 2
      const front = face(Q(0, mid, hd), fu.clone(), fn.clone(), ff)
      front.edges([hw, (high - low) / 2], 0.6, 0, 1.15)
      plain(front, -hw + 0.6, -(high - low) / 2 + 0.6, hw - 0.6, (high - low) / 2 - 0.6, 3, 1)
      const B = face(Q(0, 0, back), fu.clone(), fn.clone(), ff.clone().negate()), T = face(Q(0, 0, hd - wallT / 2), fu.clone(), ff.clone(), fn.clone())
      A.rect('band', -wallW / 2, high, wallW / 2, sill, { tone: 1.1, turn: 0, rim: [sill - high, sill - high, 0, 0] }); B.rect('band', -wallW / 2, fl(back), wallW / 2, sill, { tone: 1.05, turn: 0, rim: [sill - fl(back), sill - fl(back), 0, 0] })
      for (const [a, b, h] of spans) {
        T.o.copy(Q(0, h, hd - wallT / 2))
        T.rect('band', a, -wallT / 2, b, wallT / 2, { tone: h === top ? 1.15 : 1.35, turn: 0, cut: Math.min(1, (b - a) / 4 / wallT), rim: [wallT, wallT, 0, 0] })
        if (h !== top) continue
        for (const X of [A, B]) X.rect('keel', a, sill, b, h, { tone: 1.7, turn: 0, cut: 1, rim: [h - sill, h - sill, 0, 0] })
        for (const [x, s] of [[a, -1], [b, 1]]) {
          const S = face(Q(x, 0, 0), ff.clone(), fn.clone(), fu.clone().multiplyScalar(s)), outer = Math.abs(x) > wallW / 2 - 0.01
          S.part('keel', [[back, outer ? fl(back) : sill], [hd, outer ? fl(hd) : sill], [hd, h], [back, h]], { tone: 1.3, turn: 1, cut: 1 })
        }
      }
    }
  }

  /** What there is to hop between: the gun's own capacitors, hung in it. Fins on two sides, a slot down the ends, a screw plug on the rest. */
  _cube(face, c, h, i) {
    const w = 0.8, g = h - w
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const n = axisOf(axis).multiplyScalar(s), u = axis === 0 ? V(0, 0, 1) : V(1, 0, 0), v = axis === 1 ? V(0, 0, 1) : V(0, 1, 0), tone = 0.8 + 0.14 * this.rng()
      const f = face(n.clone().multiplyScalar(h).add(c), u, v, n)
      f.edges(h, w, 0.14, 1.05)
      if (axis === 0) for (let k = 0; k < 4; k++) f.rect('louvre', -g, -g + g * k / 2, g, -g + g * (k + 1) / 2, { tone, turn: 0 })
      else if (axis === 1) { f.rect('slab', -g, -g, g, g, { tone, turn: 0, near: [g / 4, g / 4] }); f.fit('boss', 0, 0, g * 0.9, g * 0.9, { tone: 1 }) }
      else {
        for (const e of [0, 1]) f.rect('slab', e ? 0 : -g, -g, e ? g : 0, g, { tone, turn: 0, near: [g / 4, g / 4] })
        f.rib([0, -g], [0, g], 0.5, 0.7, { deep: 0.6, pitch: 1.1, fin: 0.14 }, 1.1)
      }
      if (axis) for (const e of [-1, 1]) f.fit(FITTINGS[(i + axis) % 4], e * (g - 0.7), -g + 0.7, 0.7, 0.7, { tone })
    }
  }

  /** The inside corners, filled as far as a body cannot get; round each gate's wall they are lit in its colour. */
  *_coves(sheet) {
    const who = p => this._who(p), put = (a, b, x, y, on) => { for (const side of [0, 1]) { const t = side ? turned : v => v; cove(sheet, t(a), t(b), t(x), t(y), PARTS, who, on ? UNLIT : null) } }
    for (const [d0, d1] of BAYS) for (const x of [-1, 1]) for (const y of [-1, 1]) { put(V(x * W, y * W, -d0), V(x * W, y * W, -d1), V(-x, 0, 0), V(0, -y, 0)); yield }
    for (const s of [-1, 1]) {
      put(V(s * W, -W, -L), V(s * W, W, -L), V(-s, 0, 0), V(0, 0, 1), true)
      put(V(-W, s * W, -L), V(W, s * W, -L), V(0, -s, 0), V(0, 0, 1), true)
      yield
    }
  }

  // ----------------------------------------------------------------- the light

  update(dt, camera, fog, height, lamp) {
    super.update(dt, camera, fog, height)
    const { x, y, z } = lamp.position
    this.light.uCarry.value.set(x, y, z, lamp.intensity * 3)
    this.light.uZoom.value = Math.min(1, Math.tan(camera.fov * Math.PI / 360) / Math.tan(CFG.fov * Math.PI / 360)) // 1 at the hip
  }

  envAt(p) { return this.probes[p.z < -44 ? 0 : p.z > 44 ? 2 : 1].env }
}

/** The four sides of a hole through the hull with these corners, each along the light, so it is only ever its inside edge that is in the way: [corners, which way it looks]. */
export function reveal(in_) {
  const out = in_.map(p => p.clone().addScaledVector(V(...SUN.at).sub(p), THICK / (SUN.at[0] - W))), m = in_.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(4)
  return in_.map((p, i) => {
    const j = (i + 1) % 4, n = in_[j].clone().sub(p).cross(out[i].clone().sub(p)).normalize()
    if (n.dot(m.clone().sub(p)) < 0) n.negate()
    return [[p, in_[j], out[j], out[i]], n]
  })
}

const attrs = (g, list) => { for (const [name, a, k] of list) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k)); return g }
const WORLD = 'varying vec3 vW, vN; void main() { vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'

/**
 * The line of light round each gate's wall, in the corner's fillet, on both looks: lengths of 5.7 m with a gap of half a metre. It is one long
 * strip a side, never less than 1.5 px wide on the screen: further off than that it goes fainter and not narrower, or it falls
 * to bits and crawls. The gaps are worked out, and fill as they get too small to see.
 */
export function gateLines() {
  const HALF = 0.08, IN = 0.44, step = 6, px = { value: new THREE.Vector2(1, 1) }
  return [CYAN, AMBER].map((color, side) => {
    const pos = [], off = [], way = [], t = side ? turned : v => v
    for (const s of [-1, 1]) for (const up of [0, 1]) {
      const a = up ? V(s * W, -W, -L) : V(-W, s * W, -L), l = up ? V(0, 1, 0) : V(1, 0, 0), x = up ? V(-s, 0, 0) : V(0, -s, 0), z = V(0, 0, 1)
      const n = x.clone().add(z).normalize(), e = x.clone().sub(z).normalize(), P = (d, k) => [t(a.clone().addScaledVector(l, d).addScaledVector(n, IN)), t(e.clone().multiplyScalar(k * HALF)), d]
      const q = [P(0.25, -1), P(2 * W - 0.25, -1), P(2 * W - 0.25, 1), P(0.25, 1)], flat = t(l.clone())
      for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i][0].toArray()); off.push(...q[i][1].toArray()); way.push(...flat.toArray(), q[i][2]) }
    }
    const m = neonMaterial(color, 0.8)
    Object.assign(m, NEARER, { transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })
    m.onBeforeCompile = sh => {
      sh.uniforms.uPx = px
      sh.vertexShader = 'attribute vec3 aOff; attribute vec4 aWay; uniform vec2 uPx; varying float vStrong, vAlong;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        {
          // In px, from the middle of the line: how far off its side is, square to the way it runs.
          mat4 vp = projectionMatrix * modelViewMatrix; vec4 mid = gl_Position, edge = vp * vec4(position + aOff, 1.0), on = vp * vec4(position + aWay.xyz * 0.5, 1.0);
          vStrong = 1.0; vAlong = aWay.w; gl_Position = edge;
          if (mid.w > 0.5 && edge.w > 0.5 && on.w > 0.5) {
            vec2 c = mid.xy / mid.w, run = (on.xy / on.w - c) * uPx, d = (edge.xy / edge.w - c) * uPx; float l = length(run);
            if (l > 1e-4) {
              vec2 across = vec2(-run.y, run.x) / l; float w = dot(d, across);
              if (abs(w) < 0.75) { gl_Position = vec4((c + across * (w < 0.0 ? -0.75 : 0.75) / uPx) * mid.w, mid.zw); vStrong = pow(abs(w) / 0.75, 0.7); }
            }
          }
        }`)
      sh.fragmentShader = 'varying float vStrong, vAlong;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        { float f = max(fwidth(vAlong), 1e-3), k = abs(fract(vAlong / ${step.toFixed(1)}) - 0.5) * ${step.toFixed(1)}; // m from the middle of a length
          diffuseColor.a *= vStrong * mix(1.0 - smoothstep(-0.5, 0.5, (k - ${(step / 2 - 0.25).toFixed(2)}) / f), ${((step - 0.5) / step).toFixed(3)}, smoothstep(0.35, 1.0, f)); }`)
    }
    m.customProgramCacheKey = () => 'gate-line'
    const mesh = new THREE.Mesh(attrs(new THREE.BufferGeometry(), [['position', pos, 3], ['aOff', off, 3], ['aWay', way, 4]]), m)
    mesh.onBeforeRender = r => { const to = r.getRenderTarget(); if (to) px.value.set(to.width / 2, to.height / 2); else r.getDrawingBufferSize(px.value).multiplyScalar(0.5) }
    return Object.assign(mesh, { renderOrder: 1 })
  })
}

/**
 * The light standing in the air, on both looks: a sheet down the middle of what each slot lets in, sills and all. Added to what is
 * behind it, and faint: it hides nobody. Being a sheet, it goes to nothing where you look along it, and as you come near.
 */
export function lightInAir() {
  const pos = [], nrm = [], sun = V(...SUN.at), n = V(0, 0, 0)
  for (const { at } of SLOTS) {
    if (Math.abs(at) > 80) continue // these light a corner each
    const p = (y, x) => V(W, y, at + LEAN * y).sub(sun).multiplyScalar((SUN.at[0] - x) / (SUN.at[0] - W)).add(sun) // through the slot at that height, and on to x
    const wide = SUN.at[0] - (SUN.at[0] - W) * W / TALL, k = (SUN.at[0] - W) / (SUN.at[0] + W) * W
    const l = [p(-TALL, W), p(-TALL, wide), p(-k, -W), p(k, -W), p(TALL, wide), p(TALL, W)]
    n.copy(l[5]).sub(l[0]).cross(l[2].clone().sub(l[0])).normalize()
    for (let i = 1; i + 1 < l.length; i++) for (const q of [l[0], l[i], l[i + 1]]) { pos.push(q.x, q.y, q.z); nrm.push(n.x, n.y, n.z) }
  }
  return new THREE.Mesh(attrs(new THREE.BufferGeometry(), [['position', pos, 3], ['normal', nrm, 3]]), new THREE.ShaderMaterial({
    uniforms: { uLit: { value: new THREE.Color(...LIT).multiplyScalar(0.0042) } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: WORLD, fragmentShader: /* glsl */ `
      uniform vec3 uLit; varying vec3 vW, vN;
      ${THROUGH}
      void main() {
        vec3 to = cameraPosition - vW; float d = max(length(to), 1e-3);
        float out_ = clamp(vW.x / ${(2 * W).toFixed(1)} + 0.5, 0.0, 1.0), up = abs(vW.y) * ${(SUN.at[0] - W).toFixed(1)} / (SUN_AT.x - vW.x); // strongest a little way in, and gone before its own ends
        float k = (0.05 + 0.95 * out_ * out_) * smoothstep(${W.toFixed(1)}, ${(W - 16).toFixed(1)}, vW.x) * smoothstep(${TALL.toFixed(1)}, ${(TALL * 0.55).toFixed(1)}, up) * smoothstep(0.03, 0.45, abs(dot(to / d, normalize(vN)))) * smoothstep(4.0, 34.0, d) * smoothstep(150.0, 40.0, d);
        if (k < 0.002) discard; // most of it: only then is it asked what the slots let by
        k *= through(vW, 0.6);
        gl_FragColor = vec4(uLit * k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

/** What you land on over a slot, on both looks: a net of wire, seen from close by. */
export function net() {
  const flat = new Flat(), n = V(-1, 0, 0)
  for (const { at, half } of SLOTS) flat.quad([[-TALL, -1], [-TALL, 1], [TALL, 1], [TALL, -1]].map(([y, e]) => V(W - 0.02, y, at + LEAN * y + e * half)), n)
  const g = flat.geometry()
  return Object.assign(new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec2 q = vec2(vW.z - ${LEAN.toFixed(3)} * vW.y, vW.y) / 0.82, f = max(fwidth(q), vec2(1e-4)), x = abs(fract(q + 0.5) - 0.5), w = vec2(0.018) + f * 0.6;
        vec2 on = smoothstep(w + f * 0.5, w - f * 0.5, x) * min(vec2(1.0), vec2(0.036) / max(f, vec2(0.036)));
        float a = max(on.x, on.y) * smoothstep(60.0, 8.0, distance(cameraPosition, vW));
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.020, 0.030, 0.042), a * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })), { renderOrder: 1 })
}

/**
 * What the slots look out on, on both looks: the night side of a world, dead in front of them, with the sun behind it, so all there is of
 * day is a thin ring; that is why there has to be a mirror. Cities on it. Like the light it is the same to both ends of the barrel.
 */
export function planet() {
  const far = 1100 // m: it goes with you, so it might be any, but for how far a camera sees
  const m = new THREE.Mesh(new THREE.CircleGeometry(4 * far, 48), new THREE.ShaderMaterial({
    depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec2 vP; void main() { vP = position.xy / ${(far * Math.tan(37 * Math.PI / 180)).toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
      float fbm(vec2 p) { return 0.5 * noise(p) + 0.28 * noise(p * 2.1 + 7.3) + 0.15 * noise(p * 4.3 + 1.9) + 0.07 * noise(p * 8.7 + 3.1); }
      void main() {
        float r = length(vP), px = max(fwidth(r), 1e-5), in_ = smoothstep(1.0 + px, 1.0 - px, r), z = sqrt(max(1.0 - r * r, 0.0)), up = max(r - 1.0, 0.0);
        vec2 q = vP * (1.35 - 0.35 * z) + 4.0;                              // drawn round the ball
        float land = smoothstep(0.47, 0.53, fbm(q * 3.4)), cloud = smoothstep(0.48, 0.78, fbm(q * vec2(4.6, 9.0) + 1.7 * fbm(q * 5.0)));
        vec3 c = mix(vec3(0.0070, 0.0170, 0.0330), vec3(0.0150, 0.0280, 0.0430), land) + vec3(0.026, 0.042, 0.066) * cloud;
        // Its cities: roads between them on a warped grid, and a grain of lights that is thick where they are.
        float town = smoothstep(0.42, 0.66, fbm(q * 7.0 + 20.0)) * land * (1.0 - 0.6 * cloud);
        vec2 w = q * 26.0 + 1.8 * vec2(noise(q * 11.0), noise(q * 11.0 + 9.0)), e = abs(fract(w) - 0.5), f = max(fwidth(w), vec2(1e-3)), g = q * 620.0;
        float road = max(smoothstep(f.x * 1.2, 0.0, 0.5 - e.x), smoothstep(f.y * 1.2, 0.0, 0.5 - e.y)), dots = smoothstep(0.42, 0.10, length(fract(g) - 0.5)) * step(0.72, hash(floor(g)));
        c += vec3(0.56, 0.78, 0.92) * town * town * (0.035 + 0.12 * road + 0.34 * mix(dots, 0.10, smoothstep(0.25, 0.8, max(fwidth(g.x), fwidth(g.y))))) * z;
        // Day, all the way round: the edge of its air.
        float ring = exp(-min(up * 85.0, 30.0)) * (1.0 - in_) + exp(-min((1.0 - min(r, 1.0)) * 26.0, 30.0)) * 0.55 * in_;
        c += (vec3(0.70, 0.90, 1.0) * ring * ring + vec3(0.36, 0.20, 0.55) * ring * 0.5 + vec3(0.05, 0.05, 0.12) * exp(-min(up * 9.0, 30.0)) * (1.0 - in_)) * 0.75;
        if (in_ < 1.0) c += (1.0 - in_) * vec3(0.0050, 0.0088, 0.0185) * (0.35 + 1.1 * fbm(vP * 1.7 + 11.0)); // and space is not quite black, or a slot from the side is a hole
        gl_FragColor = vec4(c, in_);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  m.rotation.y = -Math.PI / 2
  m.renderOrder = -5
  m.frustumCulled = false
  m.onBeforeRender = (_, __, camera) => { m.position.setFromMatrixPosition(camera.matrixWorld).x += far; m.updateMatrixWorld() }
  return m
}

/** The mirror, on both looks: a ring of dark leaves on spokes, and in the middle of it the sun, which is the one thing here brighter than the bloom asks. */
export function mirror() {
  const at = V(...SUN.at), dark = new Flat(), edge = new Flat(), n = V(-1, 0, 0), P = (r, a, x = 0) => V(at.x + x, Math.sin(a) * r, Math.cos(a) * r)
  const N = 12, step = 2 * Math.PI / N
  for (let i = 0; i < N; i++) {
    const a = i * step, g = 0.045
    dark.quad([P(5.2, a + g * 2, 0.6), P(12, a + g, 2.2), P(12, a + step - g, 2.2), P(5.2, a + step - g * 2, 0.6)], n)
    edge.quad([P(5.0, a + g * 2, 0.5), P(5.2, a + g * 2, 0.5), P(5.2, a + step - g * 2, 0.5), P(5.0, a + step - g * 2, 0.5)], n)
    if (i % 3 === 0) dark.quad([P(0.7, a - 0.12, 0.5), P(5.2, a - 0.02, 0.6), P(5.2, a + 0.02, 0.6), P(0.7, a + 0.12, 0.5)], n)
  }
  const plain = (flat, c) => { const m = new THREE.Mesh(flat.geometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), fog: false, side: THREE.DoubleSide })); return m }
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    // It faces you, wherever you are.
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; vec4 c = viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); gl_Position = projectionMatrix * (c + vec4(position.xy, 0.0, 0.0)); }',
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        float r = length(vP), a = atan(vP.y, abs(vP.x) < 1e-4 ? 1e-4 : vP.x), rays = 0.72 + 0.28 * sin(a * 6.0 + 0.5) * sin(a * 10.0);
        vec3 c = vec3(0.95, 1.0, 0.97) * 9.0 * smoothstep(0.72, 0.60, r) + vec3(0.80, 0.92, 0.96) * (0.9 / (r * r * 1.6 + 1.0) * rays + 0.10 * exp(-min(r, 40.0) * 0.32)) * smoothstep(13.0, 5.0, r);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  glare.position.copy(at)
  glare.frustumCulled = false
  return [plain(dark, [0.030, 0.042, 0.055]), plain(edge, [0.55, 0.62, 0.62]), glare]
}
