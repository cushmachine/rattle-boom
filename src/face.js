import { Frame } from './yard.js'
import { sheetUv } from './station.js'
import { SHEET } from './station-art.js'

// What lies on a flat piece of a closed room, or of a block in it: plates, strips,
// rings, and trenches and wells that are one quad each and only look cut in
// (room-mat.js). BIG STAR (chamber.js), CORNER (metro.js), LANE (barrel.js) and AIRLOCK (dock.js) are built of these. A Face
// keeps a list of what is on it, so nothing is laid across anything.

export const UP = 0.03              // m that what is laid over the plates stands off them
export const ROUND = 72             // sides to a ring, whatever it is made of: two of them side by side must not cross
export const WELL = 40              // and to a well
export const FITTINGS = ['tag', 'grip', 'port', 'grid']

/** A Frame that finds out for itself what stands in the light of what is put on it. */
export class Lit extends Frame {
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
export class Face {
  /** `o`: its middle, two sides, which way it looks. `who(points)`: the cubes in its light. `core`: which face of the core it is. */
  constructor(room, sheet, over, { o, u, v, n, who, core = -1 }) { Object.assign(this, { room, parts: room.parts, sheet, over, o, u, v, n, who, core, full: [] }) }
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
   * `near`: it is a bare plate, and up close the shader has seams and rivets for it, on a grid of so many metres by so many.
   * `rim`: how far each corner is from an edge that catches a little light (LANE). It goes where `near` does, under nothing, and past a sliver's
   * edge it may be anything (MSAA) and be taken for that: hence a 1 and not a 0 for the other side of the grid, which is divided by.
   */
  part(name, c, { turn = 0, flip = false, cut = 1, tone = 1, rough = 0, h = 0, over = h > 0, span: [s0, s1] = [0, 1], id = this.room.rng(), near = 0, rim = null } = {}) {
    const [cx, cy] = near || [0, 0]
    const [A, B, C, D] = sheetUv(this.parts[name], turn, flip, cut), mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
    const uv = [mix(A, B, s0), mix(A, B, s1), mix(D, C, s1), mix(D, C, s0)]
    this._put(over ? this.over : this.sheet, c.map(([a, b]) => this.at(a, b, h)), uv, 0, c.map(([a, b], i) => rim ? [a, b, -rim[i] - 1e-3, 1] : [a, b, cx, cy]), [tone, rough, 0, id])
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
    const L = Math.hypot(x1 - x0, y1 - y0), t = [(x1 - x0) / L, (y1 - y0) / L], s = [-t[1], t[0]], long = this.parts[name][2] / this.parts[name][3] * w, n = Math.max(1, Math.round(L / long)), cut = Math.min(1, L / n / long)
    const q = (d, e) => [x0 + t[0] * d + s[0] * e, y0 + t[1] * d + s[1] * e]
    this.full.push({ a: q(0, off + w / 2), b: q(L, off + w / 2), w: w / 2 })
    for (let i = 0; i < n; i++) { const [a, b] = [L * i / n, L * (i + 1) / n]; this.part(name, [q(a, off), q(b, off), q(b, off + w), q(a, off + w)], { h: UP, ...o, cut }) }
  }

  /** Something is laid from r0 to r1 out from c, over so much of a turn. */
  _round(c, r0, r1, from, turn) {
    if (turn > 6.28) return this.full.push({ c, r0, r1 })
    const n = Math.ceil(turn * 6), q = i => { const a = from + turn * i / n; return [c[0] + Math.cos(a) * (r0 + r1) / 2, c[1] + Math.sin(a) * (r0 + r1) / 2] }
    for (let i = 0; i < n; i++) this.full.push({ a: q(i), b: q(i + 1), w: (r1 - r0) / 2 + 0.05 })
  }

  /** The same round a ring, r to r + w out from the middle c, in n pieces of so many `sides` between them. `arc`: from which angle, and how much of a turn. */
  hoop(name, c, r, w, n, o = {}, sides = ROUND, [from, turn] = [0, 1]) {
    const q = (k, e) => { const a = from + k / sides * 2 * Math.PI; return [c[0] + Math.cos(a) * e, c[1] + Math.sin(a) * e] }, cut = Math.min(1, 2 * Math.PI * turn * r / n / (4 * w)), m = sides * turn / n
    this._round(c, r * Math.cos(Math.PI / sides), r + w, from, turn * 2 * Math.PI)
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

  /** The same over four corners of its own, [along, across] each; `at` puts them on the face, w is half its width. */
  slot(c, at, w, { deep = 0.8, pitch = 1.65, fin = 0.16, glow = 0, lamp = 0, h = UP } = {}) {
    this._put(this.over, c.map(([d, e]) => this.at(...at(d, e), h)), c.map(([d, e]) => [d / SHEET, e / SHEET]), 1, c.map(([d, e]) => [d, e, w, deep]), [pitch, fin, glow, lamp])
  }

  /** And round a ring, from angle a0 to a1. */
  moat([cx, cy], r, w, a0, a1, { deep = 0.8, pitch = 1.65, fin = 0.16, glow = 0, lamp = 0, h = UP } = {}) {
    const n = Math.max(4, Math.round((a1 - a0) / (2 * Math.PI) * ROUND)), L = r * (a1 - a0), each = L / Math.round(L / pitch)
    this._round([cx, cy], r - w, r + w, a0, a1 - a0)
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

  /** A trench down a line between two heavy bands. */
  rib(p, q, w, band, o, tone = 1.15) {
    this.trench(p, q, w, w, o)
    for (const s of [-1, 1]) this.run('band', s < 0 ? q : p, s < 0 ? p : q, w, band, { tone })
  }

  /** A band down each side of a face, and its cut corner. `size`: half its side, or half of each, [along u, along v]. */
  edges(size, w, cut, tone, name = 'band') {
    for (const s of [-1, 1]) for (const turned of [false, true]) {
      // How far off the middle this side of it is, and half as long as it is.
      const [h, l] = Array.isArray(size) ? turned ? size : [size[1], size[0]] : [size, size], g = l - cut, e = h - cut
      const Q = (x, y) => turned ? [y, x] : [x, y], len = 4 * w, n = Math.max(1, Math.round(2 * g / len)), T = turned ? 1 : 0
      for (let i = 0; i < n; i++) {
        const [x0, x1] = [-g + 2 * g * i / n, -g + 2 * g * (i + 1) / n]
        // Mitred where two meet.
        const m0 = i === 0 ? w - cut : 0, m1 = i === n - 1 ? w - cut : 0
        this.part(name, [Q(x0, s * e), Q(x1, s * e), Q(x1 - m1, s * (h - w)), Q(x0 + m0, s * (h - w))], { tone, turn: 0, cut: Math.min(1, 2 * g / n / len), rim: this.room.rims ? [0, 0, w - cut, w - cut] : null })
      }
      const slant = this.n.clone().add((turned ? this.u : this.v).clone().multiplyScalar(s)).normalize(), p = (x, y, d) => this.at(...Q(x, y), d)
      const pts = [p(-g, s * e, 0), p(g, s * e, 0), p(g, s * (h - cut / 2), -cut / 2), p(-g, s * (h - cut / 2), -cut / 2)], sec = [...this.core < 0 ? this.who(pts) : [0, 0], 0, this.core]
      if (cut) this.sheet.plain(pts, slant, () => ({ sec, loc: turned ? [s * h, 0, 0, 0] : [0, s * h, 0, 0] }))
    }
  }

  /**
   * Plates over nx by ny bays from (x0, y0), each sx by sy m: most of them one great slab, or four with nothing
   * on them. What is on the rest is put only where nothing else is, so this comes last. `open(x, y)`: a bay to leave.
   * `bare`: next to nothing on any, for what pilots are looked for against.
   */
  plates([x0, y0], [nx, ny], [sx, sy], open = () => false, bare = false) {
    const { rng } = this.room, rx = sx / 2, ry = sy / 2, near = [sx / 8, sy / 8]
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const a = x0 + i * sx, b = y0 + j * sy, x = rng(), tone = 0.80 + 0.36 * rng(), o = () => ({ tone: tone * (0.94 + 0.12 * rng()), rough: (rng() - 0.5) * 0.14, turn: rng() * 4 | 0, flip: rng() < 0.5, near })
      if (open(a, b)) continue
      // A weld runs all over a lapped one, so nothing goes on it: `free` says which quarters may have something.
      const free = [0, 0, 0, 0], slab = (ks, only, ...box) => { const plain = rng() < 0.7 || only; this.rect(plain ? 'slab' : 'lap', ...box, o()); for (const k of ks) free[k] = plain }
      if (x < 0.42) slab([0, 1, 2, 3], false, a, b, a + sx, b + sy)
      else {
        const odd = x > 0.72 && !bare ? rng() * 4 | 0 : -1
        for (let k = 0; k < 4; k++) {
          const c = a + (k & 1) * rx, d = b + (k >> 1) * ry, y = rng(), flush = k === odd && y < 0.65 && this.clear(c, d, c + rx, d + ry)
          if (!flush) { slab([k], k === odd, c, d, c + rx, d + ry); if (k === odd) this.fit('hatch', c + rx * 0.72, d + ry * 0.30, rx * 0.4, rx * 0.4, { tone }); continue }
          this.fill(c, d, c + rx, d + ry)
          if (y < 0.45) for (const z of [0, 1]) this.rect('louvre', c, d + z * ry / 2, c + rx, d + (z + 1) * ry / 2, { ...o(), near: 0, turn: 0 })
          else this.rect('boss', c, d, c + rx, d + ry, { ...o(), near: 0 })
        }
      }
      // By a seam here and there, something for a hand.
      for (let k = 0; k < 4; k++) if (rng() < (bare ? 0.12 : 0.4) && free[k]) this.fit(FITTINGS[rng() * 4 | 0], a + (k & 1) * rx + 1.05, b + (k >> 1) * ry + (rng() < 0.5 ? 1.05 : ry - 1.05), 0.82, 0.82, { tone: tone * 1.1 })
    }
  }
}

/** An inside corner from a to b, filled as far as a body cannot get; x and y are the ways out of it. `lit`: neon down the middle of it. */
export function cove(sheet, a, b, x, y, parts, who, lit = null) {
  const L = b.clone().sub(a), len = L.length()
  L.normalize()
  const n = x.clone().add(y).normalize(), t = x.clone().sub(y).normalize(), parts_ = Math.round(len / 6), step = len / parts_
  const P = (s, w, d) => a.clone().addScaledVector(L, s).addScaledVector(t, w).addScaledVector(n, d)
  for (let i = 0; i < parts_; i++) {
    const [s0, s1] = [i * step, (i + 1) * step], at = () => ({ sec: [...who([P(s0, 0, 1), P(s1, 0, 1)]), 0, -1], loc: [0, 0, 0, 0] })
    for (const s of [-1, 1]) sheet.quad([P(s0, s * 0.16, 0.5), P(s1, s * 0.16, 0.5), P(s1, s * 0.52, 0.5), P(s0, s * 0.52, 0.5)], n, sheetUv(parts.keel, 0, false), at, [1, 0, lit ? 0.3 : 0, 0.5])
    sheet.plain([P(s0, -0.16, 0.42), P(s1, -0.16, 0.42), P(s1, 0.16, 0.42), P(s0, 0.16, 0.42)], n, at)
    lit?.quad([P(s0 + 0.25, -0.08, 0.44), P(s1 - 0.25, -0.08, 0.44), P(s1 - 0.25, 0.08, 0.44), P(s0 + 0.25, 0.08, 0.44)], n)
  }
}
