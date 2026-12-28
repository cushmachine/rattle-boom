import * as THREE from 'three'
import { CFG } from './config.js'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { Station, Flat, V, sheetUv } from './station.js'
import { SHEET } from './station-art.js'
import { Frame } from './yard.js'
import { axisOf } from './quarry.js'
import { CHAMBER_ART, FIGURE, FIRST, PARTS } from './chamber-art.js'
import { chamberMaterial, crackTexture, lanternTexture } from './chamber-mat.js'
import { shafts } from './chamber-low.js'
import { CRACKS, DARK, FAINT, FULL, HALF, HEART, LIGHT, R, fins } from './core.js'

// BIG STAR, dressed (the high look, src/gfx.js): a reactor, and you are inside it.
// The big star is the core, black armour cracked open (src/core.js), and it is what
// lights the room: every shadow runs outward from it, and the far side of every
// block is a place to hide, the same for both teams.
//
// World._room and World._stars still build what you land on, crawl and shoot,
// undrawn, and all of this is laid over it, as in BLOCKS. The walls are told apart
// by one great shape each, big enough to be read past the core: rings, ducts, wells
// and a cross. The two at the ends belong to their gates.

const UP = 0.03                     // m that what is laid over the plates stands off them
const LAMP = 0xb98cff
const across = axis => [axis === 0 ? V(0, 0, 1) : V(1, 0, 0), axis === 1 ? V(0, 0, 1) : V(0, 1, 0)] // a core face's two sides, as core.js has them

// Half a gate across and up, as World._room says, and the size of its fittings: TORUS's are 1.
const GATE = { w: 29, h: 18, k: 2.2 }

const ROUND = 72                    // sides to a ring, whatever it is made of: two of them side by side must not cross
const WELL = 40                     // and to a well
const FITTINGS = ['tag', 'grip', 'port', 'grid']

/** A Frame that finds out for itself what stands in the light of what is put on it. */
class Lit extends Frame {
  /** `who(points)`: the cubes. */
  constructor(middle, who = null) { super(middle); this.who = who }
  quad(pts, n, uvs, at, vary) {
    if (!at) { const told = { sec: [...this.who(pts), 0, -1], loc: [0, 0, 0, 0] }; at = () => told }
    super.quad(pts, n, uvs, at, vary)
  }
}

/** Does a box on a face touch what is `full`? { c, r0, r1 }: a ring. { a, b, w }: a stretch, w either side of its line. */
function touches(x0, y0, x1, y1, { c, r0, r1, a, b, w }) {
  if (c) {
    const l = x0 - c[0], r = x1 - c[0], d = y0 - c[1], u = y1 - c[1], x = Math.max(l, -r, 0), y = Math.max(d, -u, 0), X = Math.max(-l, r), Y = Math.max(-d, u)
    return x * x + y * y < r1 * r1 && (r0 < 0 || X * X + Y * Y > r0 * r0)
  }
  // Two boxes, one of them turned: apart if they are along any of their four sides.
  const X = b[0] - a[0], Y = b[1] - a[1], L = Math.sqrt(X * X + Y * Y), tx = X / L, ty = Y / L, ax = Math.abs(tx), ay = Math.abs(ty)
  const h = (x1 - x0) / 2, v = (y1 - y0) / 2, x = (x0 + x1 - a[0] - b[0]) / 2, y = (y0 + y1 - a[1] - b[1]) / 2
  return Math.abs(x) < h + L / 2 * ax + w * ay && Math.abs(y) < v + L / 2 * ay + w * ax && Math.abs(x * tx + y * ty) < L / 2 + h * ax + v * ay && Math.abs(x * ty - y * tx) < w + h * ay + v * ax
}

/** A flat piece of the room, or of a block: where a point on it is, and what is laid there. */
class Face {
  /** `o`: its middle, two sides, which way it looks. `who(points)`: the cubes in its light. `core`: which face of the core it is. */
  constructor(room, sheet, over, { o, u, v, n, who, core = -1 }) { Object.assign(this, { room, sheet, over, o, u, v, n, who, core, full: [] }) }
  at(a, b, h = 0) { return this.o.clone().addScaledVector(this.u, a).addScaledVector(this.v, b).addScaledVector(this.n, h) }

  /** Is there nothing laid from (x0, y0) to (x1, y1), nor within `m` of it? */
  clear(x0, y0, x1, y1, m = 0.12) { return !this.full.some(o => touches(x0 - m, y0 - m, x1 + m, y1 + m, o)) }
  /** From now on there is. */
  fill(x0, y0, x1, y1) { this.full.push({ a: [x0, (y0 + y1) / 2], b: [x1, (y0 + y1) / 2], w: Math.abs(y1 - y0) / 2 }) }

  /** What the shader is told of a piece with these corners: `kind`, and a list of what is at each. */
  _put(sheet, pts, uvs, kind, locs, vary) {
    const sec = [...this.core < 0 ? this.who(pts) : [0, 0], kind, this.core]
    let i = 0
    // Sheet.quad asks point by point; which it is asking of is told by which it was given.
    sheet.quad(pts, this.n, uvs, p => ({ sec, loc: locs[i = pts.indexOf(p)] }), vary)
  }

  /**
   * A part of the sheet over four corners, [a, b] each, `h` up. `span`: how much of its length, from and to.
   * `near`: it is a bare plate, and up close the shader has seams and rivets for it.
   */
  part(name, c, { turn = 0, flip = false, cut = 1, tone = 1, rough = 0, h = 0, over = h > 0, span: [s0, s1] = [0, 1], id = this.room.rng(), near = 0 } = {}) {
    const [A, B, C, D] = sheetUv(PARTS[name], turn, flip, cut), mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
    const uv = [mix(A, B, s0), mix(A, B, s1), mix(D, C, s1), mix(D, C, s0)]
    this._put(over ? this.over : this.sheet, c.map(([a, b]) => this.at(a, b, h)), uv, 0, c.map(([a, b]) => [a, b, near, 0]), [tone, rough, 0, id])
  }
  /** One of a fitting's own, `w` by `h` round (x, y), if there is nothing there. */
  fit(name, x, y, w, h, o) {
    const box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
    if (!this.clear(...box)) return false
    this.fill(...box)
    this.rect(name, ...box, { h: UP, ...o })
    return true
  }
  rect(name, a0, b0, a1, b1, o) { this.part(name, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], o) }

  /** A run of a part along a line `mid` off which it lies `off` to one side and `w` wide, in pieces as long as they are drawn to be. */
  run(name, [x0, y0], [x1, y1], off, w, o = {}) {
    const L = Math.hypot(x1 - x0, y1 - y0), t = [(x1 - x0) / L, (y1 - y0) / L], s = [-t[1], t[0]], n = Math.max(1, Math.round(L / (4 * w))), cut = Math.min(1, L / n / (4 * w))
    const q = (d, e) => [x0 + t[0] * d + s[0] * e, y0 + t[1] * d + s[1] * e]
    this.full.push({ a: q(0, off + w / 2), b: q(L, off + w / 2), w: w / 2 })
    for (let i = 0; i < n; i++) { const [a, b] = [L * i / n, L * (i + 1) / n]; this.part(name, [q(a, off), q(b, off), q(b, off + w), q(a, off + w)], { h: UP, ...o, cut }) }
  }

  /** The same round a ring, r to r + w out from the middle c, in n pieces of so many `sides` between them. */
  hoop(name, c, r, w, n, o = {}, sides = ROUND) {
    const q = (k, e) => { const a = k / sides * 2 * Math.PI; return [c[0] + Math.cos(a) * e, c[1] + Math.sin(a) * e] }, cut = Math.min(1, 2 * Math.PI * r / n / (4 * w)), m = sides / n
    this.full.push({ c, r0: r * Math.cos(Math.PI / sides), r1: r + w })
    for (let i = 0; i < n; i++) { const id = this.room.rng(); for (let j = 0; j < m; j++) { const k = i * m + j; this.part(name, [q(k, r), q(k + 1, r), q(k + 1, r + w), q(k, r + w)], { h: UP, ...o, cut, id, span: [j / m, (j + 1) / m] }) } }
  }

  /** What is let in along a line: half as wide as w0 at one end and w1 at the other, `deep`, with fins across it every `pitch`. */
  trench([x0, y0], [x1, y1], w0, w1, { deep = 0.8, pitch = 1.65, fin = 0.16, glow = 0, lamp = 0, h = UP } = {}) {
    const L = Math.hypot(x1 - x0, y1 - y0), t = [(x1 - x0) / L, (y1 - y0) / L], s = [-t[1], t[0]], parts = Math.ceil(L / 14), each = L / Math.max(1, Math.round(L / pitch))
    this.full.push({ a: [x0, y0], b: [x1, y1], w: Math.max(w0, w1) })
    for (let i = 0; i < parts; i++) {
      const [a, b] = [L * i / parts, L * (i + 1) / parts], wide = d => w0 + (w1 - w0) * d / L, c = [[a, -wide(a)], [b, -wide(b)], [b, wide(b)], [a, wide(a)]]
      this._put(this.over, c.map(([d, e]) => this.at(x0 + t[0] * d + s[0] * e, y0 + t[1] * d + s[1] * e, h)), [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => [(i ? b : a) / SHEET, j * 2 * w0 / SHEET]), 1, c.map(([d, e]) => [d, e, wide(d), deep]), [each, fin, glow, lamp])
    }
  }

  /** And round a ring, from angle a0 to a1. */
  moat([cx, cy], r, w, a0, a1, { deep = 0.8, pitch = 1.65, fin = 0.16, glow = 0, lamp = 0, h = UP } = {}) {
    const n = Math.max(4, Math.round((a1 - a0) / (2 * Math.PI) * ROUND)), L = r * (a1 - a0), each = L / Math.round(L / pitch)
    this.full.push({ c: [cx, cy], r0: r - w, r1: r + w })
    for (let i = 0; i < n; i++) {
      const [p, q] = [a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n], c = [[p, -w], [q, -w], [q, w], [p, w]]
      this._put(this.over, c.map(([a, e]) => this.at(cx + Math.cos(a) * (r - e), cy + Math.sin(a) * (r - e), h)), c.map(([a, e]) => [a * r / SHEET, e / SHEET]), 1, c.map(([a, e]) => [(a - a0) * r, e, w, deep]), [each, fin, glow, lamp])
    }
  }

  /** A round well under a grating. Its rim is a hoop of WELL sides. */
  well([cx, cy], r, deep, { glow = 0, lamp = 0, h = UP } = {}) {
    this.full.push({ c: [cx, cy], r0: -1, r1: r })
    const n = WELL, q = k => [Math.cos(k / n * 2 * Math.PI) * r, Math.sin(k / n * 2 * Math.PI) * r]
    for (let i = 0; i < n; i += 2) {
      const c = [[0, 0], q(i), q(i + 1), q(i + 2)]
      this._put(this.over, c.map(([a, b]) => this.at(cx + a, cy + b, h)), c.map(([a, b]) => [a / SHEET, b / SHEET]), 2, c.map(([a, b]) => [a, b, r * Math.cos(Math.PI / n), deep]), [1, 0, glow, lamp])
    }
  }
}

export class Chamber extends Station {
  constructor(world) {
    const lamp = new THREE.Color(LAMP), white = new THREE.Color(0xffffff)
    super(world, CHAMBER_ART, {
      near: 30, far: 420, haze: [[0.008, 0.013, 0.018], [0.008, 0.013, 0.018]],
      hemi: new THREE.Color(0x3f5a72), key: lamp.clone().lerp(white, 0.55), rim: lamp, rimLight: 0.8,
    })
    const H = this.H = CFG.roomHalf, v = value => ({ value })
    this.wears.uAmber.set(0, 1)
    Object.assign(this.wears, { uPlanetAt: V(0, 0, 0), uNebulaAt: V(0, 0, 0) }) // neither is here
    for (const z of [-0.72 * H, 0.72 * H]) this.probes.push({ pos: V(0, 0, z), mats: [], env: null })
    this.blocks = []      // { c, h, q }, the core first
    this.lines = []       // the corners World lights
    this.tubes = []       // what else falls on a body (shade.js)
    this.cracks = crackTexture()
    this.targets.push(this.cracks)
    this.light = {
      uA: v(null), uB: v(null), uGrain: v(null), uCracks: v(this.cracks), uLantern: v(null), uCoreTurn: v(null), uCube: v(null), uTurn: v(null), uH: v(H), uCarry: v(new THREE.Vector4()),
      uFaint: v(new THREE.Color(...FAINT)), uCore: v(new THREE.Color(...LIGHT)), uFull: v(new THREE.Color(...FULL)), uHeart: v(new THREE.Color(...HEART)),
      uAmbient: v(new THREE.Color(...DARK)), uSteel: v(new THREE.Color(0.86, 0.86, 0.86)), uAir: v(new THREE.Color(0.0035, 0.0070, 0.0100)),
      uNeon: v([CYAN, AMBER].map(c => new THREE.Color(c))),
    }
  }

  /** The walls wait until it is known what stands in their light (close). */
  *build(edges) { this.lines = edges; this._dust() }
  *gates(gates) { this.doors = gates }
  stone(mesh, h, turn) { this.blocks.push({ c: mesh.position, h, q: turn.clone(), core: h === CFG.bigCentre }) }

  /** Which cubes could be between the core and a piece with these corners: two numbers, four in each. */
  _who(pts, self) {
    const c = pts.reduce((m, p) => m.add(p), V(0, 0, 0)).divideScalar(pts.length), r = Math.max(...pts.map(p => p.distanceTo(c))), far = c.length(), near = []
    this.casters.forEach(({ c: b, h }, i) => {
      if (i === self) return
      const d = b.length(), ball = h * Math.sqrt(3)
      if (d - ball > far + r) return
      const spare = Math.asin(Math.min(1, ball / d)) + Math.atan(r / far) + R * Math.max(far + r - d, 0) / d / far
      if (b.angleTo(c) < spare) near.push([d, i + 1])
    })
    near.sort((a, b) => a[0] - b[0])
    this.most = Math.max(this.most ?? 0, near.length)
    const code = l => l.reduce((v, [, i], j) => v + i * 64 ** j, 0)
    return [code(near.slice(0, 4)), code(near.slice(4, 8))]
  }

  /** The blocks are in. */
  *close() {
    this.casters = this.blocks.filter(b => !b.core)
    this.light.uCube.value = this.casters.map(b => new THREE.Vector4(b.c.x, b.c.y, b.c.z, b.h))
    this.light.uTurn.value = this.casters.map(b => new THREE.Vector4(-b.q.x, -b.q.y, -b.q.z, b.q.w))
    const core = this.blocks.find(b => b.core)
    this.light.uCoreTurn.value = new THREE.Vector4(-core.q.x, -core.q.y, -core.q.z, core.q.w)
    this.targets.push(this.light.uLantern.value = yield* lanternTexture())
    const make = (kind, paint) => { const m = chamberMaterial({ ...this.light, uA: { value: null }, uB: { value: null }, uGrain: { value: null } }, this.casters.length, paint); m.userData.kind = kind; this.mats.push(m); return m }
    const mat = make('WALL', false), laid = make('WALL', false) // one program: the second is for what lies over the first
    Object.assign(laid, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const show = (sheet, m) => { if (!sheet.pos.length) return; const o = new THREE.Mesh(sheet.geometry(), m); o.position.copy(sheet.middle); this.scene.add(o) }
    this.stencils = new Lit(V(0, 0, 0))
    this.lit = [new Flat(), new Flat()]
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const n = axisOf(axis).multiplyScalar(-s), o = n.clone().multiplyScalar(-this.H), who = p => this._who(p, -1), sheet = new Lit(o, who), over = new Frame(o)
      const u = axis === 2 ? V(1, 0, 0) : V(0, 0, 1), v = axis === 1 ? V(1, 0, 0) : V(0, 1, 0)
      const f = new Face(this, sheet, over, { o, u, v, n, who })
      this.stencils.who = who
      axis === 2 ? this._gateWall(f, this.doors[s < 0 ? 0 : 1]) : this._wall(f, axis * 2 + (s > 0 ? 1 : 0))
      show(sheet, mat); show(over, laid)
      yield
    }
    const mid = new Frame(V(0, 0, 0)), top = new Frame(V(0, 0, 0))
    yield* this._core(mid, top)
    let no = 0
    for (const [i, b] of this.casters.entries()) { this._block(mid, top, b, i, no++); yield }
    this._coves(mid)
    show(mid, mat); show(top, laid)
    const air = shafts(core)
    this.moving.push(air)
    this.scene.add(air)
    this.lit.forEach((f, i) => this.scene.add(new THREE.Mesh(f.geometry(), neonMaterial([CYAN, AMBER][i]))))
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), make('STENCIL', true)))
    this.stencils = this.lit = this.lines = null
  }

  // ----------------------------------------------------------------- the walls

  /**
   * Plates over the whole of a wall, bays of two by two: most of them one great slab, or four with nothing
   * on them. What is on the rest is put only where nothing else is, so this comes last.
   */
  _plates(f, open = () => false) {
    const { H, rng } = this, N = 10, step = 2 * H / N, r = step / 2
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const a = -H + i * step, b = -H + j * step, x = rng(), tone = 0.80 + 0.36 * rng(), o = () => ({ tone: tone * (0.94 + 0.12 * rng()), rough: (rng() - 0.5) * 0.14, turn: rng() * 4 | 0, flip: rng() < 0.5, near: 1 })
      if (open(a, b, step)) continue
      // A weld runs all over a lapped one, so nothing goes on it: `free` says which quarters may have something.
      const free = [0, 0, 0, 0], slab = (ks, only, ...box) => { const plain = rng() < 0.7 || only; f.rect(plain ? 'slab' : 'lap', ...box, o()); for (const k of ks) free[k] = plain }
      if (x < 0.42) slab([0, 1, 2, 3], false, a, b, a + step, b + step)
      else {
        const odd = x > 0.72 ? rng() * 4 | 0 : -1
        for (let k = 0; k < 4; k++) {
          const c = a + (k & 1) * r, d = b + (k >> 1) * r, y = rng(), flush = k === odd && y < 0.65 && f.clear(c, d, c + r, d + r)
          if (!flush) { slab([k], k === odd, c, d, c + r, d + r); if (k === odd) f.fit('hatch', c + r * 0.72, d + r * 0.30, r * 0.4, r * 0.4, { tone }); continue }
          f.fill(c, d, c + r, d + r)
          if (y < 0.45) for (const z of [0, 1]) f.rect('louvre', c, d + z * r / 2, c + r, d + (z + 1) * r / 2, { ...o(), near: 0, turn: 0 })
          else f.rect('boss', c, d, c + r, d + r, { ...o(), near: 0 })
        }
      }
      // By a seam here and there, something for a hand.
      for (let k = 0; k < 4; k++) if (rng() < 0.4 && free[k]) f.fit(FITTINGS[rng() * 4 | 0], a + (k & 1) * r + 1.05, b + (k >> 1) * r + (rng() < 0.5 ? 1.05 : r - 1.05), 0.82, 0.82, { tone: tone * 1.1 })
    }
  }

  /** A trench down a line between two heavy bands. */
  _rib(f, p, q, w, band, o, tone = 1.15) {
    f.trench(p, q, w, w, o)
    for (const s of [-1, 1]) f.run('band', s < 0 ? q : p, s < 0 ? p : q, w, band, { tone })
  }

  /** One of the four long walls: u runs from cyan's end to amber's. */
  _wall(f, k) {
    const { H } = this, E = H - 0.6
    // The room's own ribs, one at each end of it, a hoop round all four walls with that gate's light in the middle of each side.
    for (const [s, lamp] of [[-1, 0], [1, 1]]) {
      const x = s * 48
      for (const [a, b, glow] of [[-E, -11, 0], [-11, 11, 0.5], [11, E, 0]]) f.trench([x, a], [x, b], 0.55, 0.55, { deep: 0.6, glow, lamp })
      for (const t of [-1, 1]) f.run('band', [x, -t * E], [x, t * E], 0.55, 1.5, { tone: 1.1 })
    }
    if (k === 0) { // rings
      f.moat([0, 0], 37, 0.95, 0, 2 * Math.PI, { deep: 1.3, pitch: 3.2, fin: 0.3 })
      for (const [r, w] of [[37.95, 2.2], [33.85, 2.2]]) f.hoop('band', [0, 0], r, w, 36, { tone: 1.3 })
      f.moat([0, 0], 17, 0.7, 0, 2 * Math.PI, { deep: 1.0, pitch: 2.4, fin: 0.2 })
      f.hoop('chord', [0, 0], 17.7, 1.4, 24, { tone: 1.2 }); f.hoop('chord', [0, 0], 14.9, 1.4, 18, { tone: 1.2 })
      for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3, c = Math.cos(a), d = Math.sin(a); this._rib(f, [c * 19.2, d * 19.2], [c * 33.7, d * 33.7], 0.5, 1.2, { deep: 0.7 }) }
      f.well([0, 0], 6.5, 5); f.hoop('band', [0, 0], 6.5, 1.8, 8, { tone: 1.2 }, WELL)
    } else if (k === 1) { // ducts
      for (let i = -3; i <= 3; i++) this._rib(f, [i * 11.6, -E], [i * 11.6, E], 1.35, i % 2 ? 0.8 : 1.6, { deep: 1.7, pitch: 6.6, fin: 0.5 }, i % 2 ? 0.8 : 1.25)
    } else if (k === 2) { // wells
      for (const a of [-29, 0, 29]) for (const b of [-36, 0, 36]) {
        f.well([a, b], 7.2, 7); f.hoop('band', [a, b], 7.2, 2.0, 8, { tone: 1.25 }, WELL)
      }
    } else { // a cross
      for (const s of [-1, 1]) for (const t of [-1, 1]) this._rib(f, [s * 8, t * 11], [s * 42.2, t * 57.6], 0.95, 2.2, { deep: 1.2, pitch: 3.2, fin: 0.3 }, 1.25)
      f.hoop('band', [0, 0], 9.5, 3.4, 8, { tone: 1.3 }); f.moat([0, 0], 8.8, 0.7, 0, 2 * Math.PI, { deep: 0.9 })
    }
    // Its number, twice, a third of the way in from the ends of it: across the strip outside the ribs.
    for (const s of [-1, 1]) {
      const [x, y, w, h] = [s * 57.6, -s * 52, 4.2, 5.6], up = f.v, right = up.clone().cross(f.n), m = f.at(x, y, 0.05)
      f.fill(x - w - 0.5, y - h - 0.5, x + w + 0.5, y + h + 0.5)
      this.stencils.quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => m.clone().addScaledVector(right, a * w).addScaledVector(up, b * h)), f.n,
        [[k, 'v0'], [k + 1, 'v0'], [k + 1, 'v1'], [k, 'v1']].map(([i, v]) => [i * FIGURE.w, FIGURE[v]]))
    }
    this._plates(f)
  }

  _gateWall(f, { pos, normal, color }) {
    const { H } = this, { w, h, k } = GATE, r = normal.clone().negate(), t = V(1, 0, 0), c = r.clone().multiplyScalar(H), step = 2 * H / 10
    const out = [Math.ceil((w + 0.55 * k) / step) * step, Math.ceil((h + 0.55 * k) / step) * step]
    // Four braces from its corners to the room's.
    for (const s of [-1, 1]) for (const q of [-1, 1]) this._rib(f, [s * (out[0] + 1.5), q * (out[1] + 1.5)], [s * 62, q * 62], 0.7, 1.8, { deep: 0.9, pitch: 2.4, fin: 0.22 }, 1.2)
    this._plates(f, (a, b) => a >= -out[0] - 0.1 && a + step <= out[0] + 0.1 && b >= -out[1] - 0.1 && b + step <= out[1] + 0.1)
    this._gate(f.sheet, undefined, (d, x, y) => c.clone().addScaledVector(r, d * k).addScaledVector(t, x * k).setY(y * k), r, t, w / k, h / k, color, k, 0.05)
    // Heavy plate from the gate's frame out to the first whole bay.
    const [a, b] = [w + 0.5 * k, h + 0.5 * k]
    for (const s of [-1, 1]) {
      const lay = (x0, x1, y0, y1, turn) => { const n = Math.max(1, Math.round((turn ? y1 - y0 : x1 - x0) / 8)); for (let i = 0; i < n; i++) turn ? f.rect('chord', x0, y0 + (y1 - y0) * i / n, x1, y0 + (y1 - y0) * (i + 1) / n, { turn: 1 }) : f.rect('chord', x0 + (x1 - x0) * i / n, y0, x0 + (x1 - x0) * (i + 1) / n, y1) }
      if (out[1] > b) lay(-out[0], out[0], ...(s < 0 ? [-out[1], -b] : [b, out[1]]), false)
      if (out[0] > a) lay(...(s < 0 ? [-out[0], -a] : [a, out[0]]), -b, b, true)
    }
  }

  /** The inside corners of the room, filled as far as a body cannot get. The ones round a gate's wall carry its light. */
  _coves(sheet) {
    for (const [a, b] of this.lines) {
      const L = b.clone().sub(a), len = L.length(), mid = a.clone().add(b).multiplyScalar(0.5)
      L.normalize()
      const [x, y] = [0, 1, 2].filter(i => Math.abs(L.getComponent(i)) < 0.5).map(i => axisOf(i).multiplyScalar(-Math.sign(mid.getComponent(i))))
      const n = x.clone().add(y).normalize(), t = x.clone().sub(y).normalize(), lit = Math.abs(L.z) < 0.5, side = mid.z < 0 ? 0 : 1, parts = 22, step = len / parts
      const P = (s, w, d) => a.clone().addScaledVector(L, s).addScaledVector(t, w).addScaledVector(n, d)
      for (let i = 0; i < parts; i++) {
        const [s0, s1] = [i * step, (i + 1) * step], at = p => ({ sec: [...this._who([P(s0, 0, 1), P(s1, 0, 1)], -1), 0, -1], loc: [0, 0, 0, 0] })
        for (const s of [-1, 1]) sheet.quad([P(s0, s * 0.16, 0.5), P(s1, s * 0.16, 0.5), P(s1, s * 0.52, 0.5), P(s0, s * 0.52, 0.5)], n, sheetUv(PARTS.keel, 0, false), at, [1, 0, lit ? 0.3 : 0, 0.5])
        sheet.plain([P(s0, -0.16, 0.42), P(s1, -0.16, 0.42), P(s1, 0.16, 0.42), P(s0, 0.16, 0.42)], n, at)
        if (lit) this.lit[side].quad([P(s0 + 0.25, -0.08, 0.44), P(s1 - 0.25, -0.08, 0.44), P(s1 - 0.25, 0.08, 0.44), P(s0 + 0.25, 0.08, 0.44)], n)
      }
    }
  }

  // ------------------------------------------------------------------ the core

  _faces(sheet, over, { c, h, q }, i, core) {
    return [0, 1, 2, 3, 4, 5].map(k => {
      const turn = v => v.applyQuaternion(q), [u, v] = across(k >> 1), n = axisOf(k >> 1).multiplyScalar(k & 1 ? 1 : -1)
      return new Face(this, sheet, over, { o: turn(n.clone().multiplyScalar(h)).add(c), u: turn(u), v: turn(v), n: turn(n), who: p => this._who(p, i), core: core ? k : -1 })
    })
  }

  /** Armour, in slabs, and what it is cracked open along. */
  *_core(sheet, over) {
    const { rng } = this, b = this.blocks.find(x => x.core), rim = 1.25, cut = 0.3, F = HALF - rim, N = 5, step = 2 * F / N
    for (const [k, f] of this._faces(sheet, over, b, -1, true).entries()) {
      const bare = []
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) f.rect(rng() < 0.6 ? (bare.push([i, j]), 'slab') : 'lap', -F + i * step, -F + j * step, -F + (i + 1) * step, -F + (j + 1) * step, { tone: 0.72 + 0.3 * rng(), turn: rng() * 4 | 0, flip: rng() < 0.5 })
      this._edges(f, HALF, rim, cut, 0.9)
      for (const [i, c] of CRACKS[k].entries()) { // a hair apart in height: they taper, so where one takes up another they lap by a sliver
        const [u0, v0, u1, v1, w0, w1] = c, { each, fin } = fins(c), vent = w0 < 0.35
        f.trench([u0, v0], [u1, v1], w0, w1, { deep: vent ? 0.6 : 1.3, pitch: each, fin, glow: vent ? 0.7 : 1, lamp: 2, h: UP + 0.02 + i % 3 * 0.004 })
      }
      this._lips(f, CRACKS[k])
      for (const [i, j] of bare) for (const e of [1.1, step - 1.1]) if (rng() < 0.6) f.fit(FITTINGS[rng() * 4 | 0], -F + i * step + e, -F + j * step + (rng() < 0.5 ? 1.1 : step - 1.1), 0.82, 0.82, { tone: 0.95 })
      yield
    }
  }

  /** The lips of the cracks, thick and worn. Where two would lie over each other, or one over a crack, it is cut short: they are all at one height. */
  _lips(f, cracks) {
    const lip = c => c[4] < 0.35 ? 0.14 : 0.38
    cracks.forEach((c, i) => {
      const [u0, v0, u1, v1, w0, w1] = c, L = Math.hypot(u1 - u0, v1 - v0), t = [(u1 - u0) / L, (v1 - v0) / L], s = [-t[1], t[0]], l = lip(c)
      // As [along, across] from, and to: the two sides, and an eye's ends too.
      const strips = [-1, 1].map(e => d => [[u0 + t[0] * d + e * s[0] * (w0 + (w1 - w0) * d / L), v0 + t[1] * d + e * s[1] * (w0 + (w1 - w0) * d / L)], [e * s[0] * l, e * s[1] * l], L])
      if (w0 > 2) for (const e of [-1, 1]) strips.push(d => [[(u0 + u1) / 2 + t[0] * e * L / 2 + s[0] * (d - w0 - l), (v0 + v1) / 2 + t[1] * e * L / 2 + s[1] * (d - w0 - l)], [t[0] * e * l, t[1] * e * l], 2 * (w0 + l)])
      // Only those near it are asked about.
      const near = cracks.map((o, j) => [o, j < i ? lip(o) : 0, j]).filter(([o, , j]) => j !== i && Math.max(Math.min(o[0], o[2]) - Math.max(u0, u1), Math.min(u0, u1) - Math.max(o[0], o[2]), Math.min(o[1], o[3]) - Math.max(v0, v1), Math.min(v0, v1) - Math.max(o[1], o[3])) < 6)
      for (const at of strips) {
        const long = at(0)[2], N = Math.ceil(long / 0.03), bare = d => {
          const [p, w] = at(d)
          return near.every(([o, g]) => {
            const X = o[2] - o[0], Y = o[3] - o[1], M = Math.hypot(X, Y)
            return ![0.05, 0.5, 0.95].some(k => {
              const x = p[0] + w[0] * k - o[0], y = p[1] + w[1] * k - o[1], a = (x * X + y * Y) / M, b = Math.abs(y * X - x * Y) / M, end = o[4] > 2 ? g : 0
              return a > -end && a < M + end && b < o[4] + (o[5] - o[4]) * Math.max(0, Math.min(1, a / M)) + g
            })
          })
        }
        let from = null
        for (let k = 0; k <= N; k++) {
          const on = k < N && bare((k + 0.5) * long / N)
          if (on && from === null) from = k
          if (on || from === null) continue
          const [a, b] = [from, k].map(k => k * long / N), [p, w] = at(a), [q, x] = at(b)
          from = null
          if (b - a < 0.06) continue
          f.part('keel', [p, q, [q[0] + x[0], q[1] + x[1]], [p[0] + w[0], p[1] + w[1]]], { h: UP + i % 3 * 0.003, tone: 1.3, cut: Math.min(1, (b - a) / 8) })
          const m = l / 2, e = w.map(z => z / 2)
          f.full.push({ a: [p[0] + e[0], p[1] + e[1]], b: [q[0] + e[0], q[1] + e[1]], w: m })
        }
      }
    })
  }

  /** A band down each side of a face, and its cut corner. */
  _edges(f, h, w, cut, tone, name = 'band') {
    const g = h - cut
    for (const s of [-1, 1]) for (const turned of [false, true]) {
      const Q = (x, y) => turned ? [y, x] : [x, y], len = 4 * w, n = Math.max(1, Math.round(2 * g / len)), T = turned ? 1 : 0
      for (let i = 0; i < n; i++) {
        const [x0, x1] = [-g + 2 * g * i / n, -g + 2 * g * (i + 1) / n]
        // Mitred where two meet.
        const m0 = i === 0 ? w - cut : 0, m1 = i === n - 1 ? w - cut : 0
        f.part(name, [Q(x0, s * g), Q(x1, s * g), Q(x1 - m1, s * (h - w)), Q(x0 + m0, s * (h - w))], { tone, turn: 0, cut: Math.min(1, 2 * g / n / len) })
      }
      const slant = f.n.clone().add((turned ? f.u : f.v).clone().multiplyScalar(s)).normalize(), p = (x, y, d) => f.at(...Q(x, y), d)
      const pts = [p(-g, s * g, 0), p(g, s * g, 0), p(g, s * (h - cut / 2), -cut / 2), p(-g, s * (h - cut / 2), -cut / 2)], sec = [...f.core < 0 ? f.who(pts) : [0, 0], 0, f.core]
      f.sheet.plain(pts, slant, () => ({ sec, loc: turned ? [s * h, 0, 0, 0] : [0, s * h, 0, 0] }))
    }
  }

  // ---------------------------------------------------------------- the blocks

  /**
   * What hangs round it: casks, cased and strapped, each with its number. A third of them are cased in
   * pale ceramic. Of a cask's three pairs of sides one has a lifting eye, one, on the big ones, two
   * vents, and the last its number, so nothing is over anything.
   */
  _block(sheet, over, b, i, no) {
    const { rng } = this, { h } = b, big = h > 4.2, w = big ? 1.1 : 0.8, g = h - w, kind = no % 3, pale = no % 3 === 1
    this._faces(sheet, over, b, i, false).forEach((f, k) => {
      this.stencils.who = f.who
      this._edges(f, h, w, 0.16, pale ? 1.15 : 0.95)
      f.rect('slab', -g, -g, g, g, { tone: (pale ? 1.5 : 0.72) + 0.2 * rng(), rough: pale ? 0.12 : 0, turn: rng() * 4 | 0, near: 1 })
      const axis = k >> 1
      if (kind === axis) { const r = big ? 2.2 : 1.5; f.rect('boss', -r, -r, r, r, { h: UP, tone: 0.95 }); f.fill(-r, -r, r, r) }
      else if (axis === (kind + 1) % 3) { if (big) for (const s of [-1, 1]) this._rib(f, [s * g * 0.5, -g], [s * g * 0.5, g], 0.4, 0.4, { deep: 0.5, pitch: 1.2 }) }
      else { this._number(FIRST + no % 18, f.at(0, g * 0.28, 0.045), f.v, f.n, h * 0.62); f.fill(-h * 0.62, g * 0.28 - h * 0.31, h * 0.62, g * 0.28 + h * 0.31) }
      for (const s of [-1, 1]) if (rng() < 0.7) f.fit(FITTINGS[rng() * 4 | 0], s * (g - 0.75), -g + 0.75, 0.7, 0.7, { tone: pale ? 1.4 : 1 })
    })
  }

  // ----------------------------------------------------------------- the light

  update(dt, camera, fog, height, lamp) {
    super.update(dt, camera, fog, height)
    const { x, y, z } = lamp.position
    this.light.uCarry.value.set(x, y, z, lamp.intensity * 3)
  }

  envAt(p) { return this.probes[p.z < 0 ? 0 : 1].env }
}
