import * as THREE from 'three'
import { CFG } from './config.js'
import { CYAN, AMBER } from './world.js'
import { Station, V } from './station.js'
import { Frame } from './yard.js'
import { axisOf } from './quarry.js'
import { FITTINGS, Face, Lit, UP, WELL, cove } from './face.js'
import { FIRST, METRO_ART, NUMBERS, PARTS, SHUT, sign } from './metro-art.js'
import { lampUniforms, metroMaterial } from './metro-mat.js'
import { PAPER, shafts, tubes } from './metro-low.js'
import { A, E, FAN, GONE, J, LAMP, LAMPS, ON, STEP, world } from './lamps.js'

// CORNER, dressed (the high look, src/gfx.js): an interchange under a city, where three
// lines of one metro meet in a hall. World._room and World._stars still build what you
// land on, crawl and shoot, undrawn, and all of this is laid over it, as on BIG STAR.
//
// It is lit in pools (src/lamps.js) with true dark between. Each tunnel is told apart by
// one great shape at every rib, big enough to be read down the whole of it: cyan's by a
// round duct, amber's by a chevron that points at its gate, and the third, which goes
// nowhere, by a shutter that is down, and by the fan turning at the end of it. One track
// runs from gate to gate: down cyan's floor, over the lip, round the floor of the hall and up amber's.

const GATE_K = 1.3                 // the size of a gate's fittings: TORUS's are 1
const TRACK = { w: 1.15, rail: 0.8 } // half the slot it runs over, m, and a rail
const BED = TRACK.w + TRACK.rail
const HALL_CELL = 2 * J / 4

export class Metro extends Station {
  constructor(world_) {
    const lamp = new THREE.Color(LAMP), white = new THREE.Color(0xffffff)
    super(world_, METRO_ART, {
      near: 30, far: 380, haze: [[0.007, 0.008, 0.018], [0.007, 0.008, 0.018]],
      hemi: new THREE.Color(0x3c4470), key: lamp.clone().lerp(white, 0.4), rim: lamp, rimLight: 0.6,
    })
    this.parts = PARTS
    this.wears.uAmber.set(-Math.SQRT1_2, Math.SQRT1_2)
    Object.assign(this.wears, { uPlanetAt: V(0, 0, 0), uNebulaAt: V(0, 0, 0) }) // neither is here
    for (const line of [3, 0, 1, 2]) this.probes.push({ pos: line === 3 ? V(0, 0, 0) : V(...world(line, [J + 1.5 * STEP, 0, 0])), mats: [], env: null })
    this.blocks = []      // { c, h, q }
  }

  /** The walls wait until it is known what stands in their light (close). */
  *build() { this._dust() }
  *gates(gates) { this.doors = gates }
  stone(mesh, h, turn) { this.blocks.push({ c: mesh.position, h, q: turn.clone() }) }

  /** What the shader is told of a piece with these corners: which lamps get to it, two at the most (metro-mat.js), and which cubes could be between, up to four. */
  _who(pts, self = -1) {
    const c = pts.reduce((m, p) => m.add(p), V(0, 0, 0)).divideScalar(pts.length), r = Math.max(...pts.map(p => p.distanceTo(c))), lamps = [], near = new Set(), d = V(0, 0, 0), to = V(0, 0, 0)
    ON.forEach((l, i) => {
      if (!reaches(l, c, r)) return
      lamps.push(i + 1)
      to.fromArray(l.c); d.copy(c).sub(to); const far = d.length()
      this.blocks.forEach(({ c: b, h }, j) => {
        if (j === self) return
        const v = b.clone().sub(to), a = v.length(), ball = h * Math.sqrt(3)
        if (a - ball > far + r) return
        if (a <= ball || v.angleTo(d) < Math.asin(ball / a) + Math.atan(r / Math.max(far, 0.1)) + l.size * Math.max(far + r - a, 0) / a / Math.max(far, 0.1)) near.add(j + 1)
      })
    })
    this.most = [Math.max(this.most?.[0] ?? 0, lamps.length), Math.max(this.most?.[1] ?? 0, near.size)]
    const code = l => l.slice(0, 4).reduce((v, i, j) => v + i * 64 ** j, 0)
    return [code(lamps), code([...near])]
  }

  /** The blocks are in. */
  *close() {
    const v = value => ({ value }), black = () => ({ uA: v(null), uB: v(null), uGrain: v(null) })
    this.light = {
      ...lampUniforms(this.doors[0], [CYAN, AMBER]), uCarry: v(new THREE.Vector4()), uTime: v(0),
      uCube: v(this.blocks.map(b => new THREE.Vector4(b.c.x, b.c.y, b.c.z, b.h))), uTurn: v(this.blocks.map(b => new THREE.Vector4(-b.q.x, -b.q.y, -b.q.z, b.q.w))),
    }
    const make = (kind, paint) => { const m = metroMaterial({ ...this.light, ...black() }, this.blocks.length, paint); m.userData.kind = kind; this.mats.push(m); return m }
    const mat = make('WALL', false), laid = make('WALL', false) // one program: the second is for what lies over the first
    Object.assign(laid, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    // What hides something goes first, so that a card which shades in order works nothing out twice: the freight, what lies over the plates, those.
    const show = (sheet, m, order) => { if (!sheet.pos.length) return; const o = new THREE.Mesh(sheet.geometry(), m); o.position.copy(sheet.middle); o.renderOrder = order; this.scene.add(o) }
    this.stencils = new Lit(V(0, 0, 0))
    const who = this.stencils.who = p => this._who(p)
    /** A flat piece of it: its middle, its two sides, which way it looks; `lay` puts on it what there is. */
    const face = (o, u, v, n, lay) => {
      const at = V(...o), sheet = new Lit(at, who), over = new Frame(at)
      lay(new Face(this, sheet, over, { o: at, u: V(...u), v: V(...v), n: V(...n), who }))
      show(over, laid, -2); show(sheet, mat, -1)
    }
    // The tunnels: on each wall a runs from the hall to its end, 0 to 80 of it; b goes across.
    for (const line of [0, 1, 2]) {
      const w = (...p) => world(line, p)
      for (const [axis, s] of [[1, 1], [1, -1], [2, 1], [2, -1]]) {
        const p = [J, 0, 0], n = [0, 0, 0], b = [0, 0, 0]
        p[axis] = s * A; n[axis] = -s; b[3 - axis] = 1
        face(w(...p), w(1, 0, 0), w(...b), w(...n), f => this._tunnel(f, line, axis, s))
        yield
      }
      face(w(E, 0, 0), w(0, 0, 1), w(0, 1, 0), w(-1, 0, 0), f => line === 2 ? this._fan(f) : this._gateWall(f, line))
      yield
    }
    // The hall: three walls whole and three round a tunnel's mouth.
    for (const k of [0, 1, 2]) for (const s of [-1, 1]) {
      const u = axisOf(k === 0 ? 2 : 0).toArray(), v = axisOf(k === 1 ? 2 : 1).toArray()
      face(axisOf(k).multiplyScalar(s * J).toArray(), u, v, axisOf(k).multiplyScalar(-s).toArray(), f => s > 0 ? this._mouth(f, k) : k === 1 ? this._floor(f) : this._ways(f, k))
      yield
    }
    const mid = new Frame(V(0, 0, 0)), top = new Frame(V(0, 0, 0))
    for (const [i, b] of this.blocks.entries()) { this._block(mid, top, b, i); yield }
    show(top, laid, -4); show(mid, mat, -3)
    const fillets = new Frame(V(0, 0, 0))
    this._coves(fillets)
    show(fillets, mat, -2)
    const air = shafts()
    this.moving.push(air)
    this.scene.add(air)
    this.scene.add(...tubes())
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), make('STENCIL', true)))
    this.stencils = null
  }

  // --------------------------------------------------------------- the tunnels

  /** One wall of a tunnel: across u (axis 1: s 1 its roof, -1 its floor) or across v (axis 2, its sides). */
  _tunnel(f, line, axis, s) {
    const L = E - J, W = A - 0.6, floor = axis === 1 && s < 0 && line < 2, side = axis === 2
    // The band round its mouth, and the track over the lip.
    for (const e of floor ? [[-W, -BED], [BED, W]] : [[-W, W]]) f.run('band', [1.55, e[0]], [1.55, e[1]], 0, 1.4, { tone: 1.2 })
    if (floor) this._track(f, [0, 0], [L - 1.2, 0])
    for (const l of LAMPS) if (l.line === line && (axis === 1) === (Math.abs(world(line, l.n)[1]) > 0.5) && world(line, l.n)[axis] === -s) this._batten(f, world(line, l.c)[0] - J)
    for (const i of [1, 2, 3]) {
      const x = STEP * i, rib = (from, to, o) => f.rib([x, from], [x, to], 0.42, 1.0, { deep: 0.6, ...o }, 1.15)
      if (!side) { for (const [p, q] of floor ? [[-W, -BED - 0.05], [BED + 0.05, W]] : [[-W, W]]) rib(p, q); continue }
      if (line === 0) { // a round duct, with a turn of cyan in its rim
        f.well([x, 0], 4.4, 4); f.hoop('band', [x, 0], 4.4, 1.1, 8, { tone: 1.25 }, WELL)
        for (const k of [0, 1, 2, 3]) f.moat([x, 0], 6.0, 0.5, k * Math.PI / 2, (k + 1) * Math.PI / 2, { deep: k % 2 ? 0.2 : 0.5, glow: k % 2 ? 0.6 : 0, lamp: 0, pitch: 1.57 })
        f.hoop('band', [x, 0], 6.5, 0.9, 12, { tone: 1.1 })
        rib(-W, -7.5); rib(7.5, W)
      } else if (line === 1) { // a chevron that points to the gate, amber where it comes to its point
        for (const e of [-1, 1]) this._chevron(f, [x + 4.2, 0], [x - 1.2, e * 7.4])
        rib(-W, -9.6); rib(9.6, W)
      } else { // a shutter, down
        const [w, h] = [6.0, 8.2]
        for (let k = 0; k < 6; k++) f.rect('shutter', x - w, -h + k * h / 3, x + w, -h + (k + 1) * h / 3, { h: UP, tone: 0.8, turn: 0 })
        for (const e of [-1, 1]) { f.run('band', [x - w - 1, e < 0 ? -h : h], [x + w + 1, e < 0 ? -h : h], e < 0 ? -1 : 0, 1, { tone: 1.2 }); f.run('band', [x + e * w, -h], [x + e * w, h], e < 0 ? 0 : -1, 1, { tone: 1.2 }) }
        f.fill(x - w - 1, -h - 1, x + w + 1, h + 1)
        rib(-W, -h - 1); rib(h + 1, W)
      }
    }
    if (side) this._signs(f, line, s)
    if (side && line < 2) this._niche(f, STEP * (s < 0 ? 2.5 : 3.5) - 2.6, -11)
    // Cables, down the walls that have none of the track's: between the ribs, never across one.
    if (side || (line === 2 && s < 0)) for (let i = 0; i < 4; i++) for (const b of line === 1 ? [-11.6, 10.4] : line === 2 ? [10.6] : [11.4]) {
      const [x0, x1] = [i ? STEP * i + 1.6 : 3.2, STEP * (i + 1) - (i < 3 ? 1.6 : 0.6)]
      if (f.clear(x0, b, x1, b + 1.1)) f.run('cable', [x0, b], [x1, b], 0, 1.1, { tone: 1 })
    }
    f.plates([0, -A], [8, 3], [L / 8, 2 * A / 3])
  }

  /** The track: a slot with sleepers across it and a rail either side. */
  _track(f, p, q) {
    f.trench(p, q, TRACK.w, TRACK.w, { deep: 0.9, pitch: 1.6, fin: 0.45 })
    for (const s of [-1, 1]) f.run('chord', p, q, s < 0 ? -BED : TRACK.w, TRACK.rail, { tone: 1.25 })
  }

  /** One side of a chevron, from its point p to q: a slot between two bands, cut to meet its other side, lit amber for the first of it. */
  _chevron(f, p, q) {
    const w = 0.55, band = 0.95, L = Math.hypot(q[0] - p[0], q[1] - p[1]), t = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], s = [-t[1], t[0]]
    const at = (d, e) => [p[0] + t[0] * d + s[0] * e, p[1] + t[1] * d + s[1] * e], tip = e => -s[1] * e / t[1], m = L * 0.42
    for (const [i, [a, b, glow]] of [[-w, w, 0.6], [-w, w, 0]].entries()) f.slot([[i ? m : tip(a), a], [i ? L : m, a], [i ? L : m, b], [i ? m : tip(b), b]], at, w, { deep: glow ? 0.2 : 0.6, glow, lamp: 1, pitch: 1.4 })
    for (const [a, b] of [[-w - band, -w], [w, w + band]]) for (const i of [0, 1]) f.part('band', [at(i ? m : tip(a), a), at(i ? L : m, a), at(i ? L : m, b), at(i ? m : tip(b), b)], { h: UP, tone: 1.25 })
    f.full.push({ a: at(-1.2, 0), b: at(L, 0), w: w + band })
  }

  /** A lamp's fitting: dark cheeks either side of two rows of tubes. */
  _batten(f, x) {
    const W = 8.2
    for (const s of [-1, 1]) {
      f.run('band', [x, -W], [x, W], s < 0 ? -1.85 : 1.0, 0.85, { tone: 1.1 })
      f.run('band', [x - 1.0, s * W], [x + 1.0, s * W], s < 0 ? 0 : -0.8, 0.8, { tone: 1.1, cut: 1 })
    }
    f.run('keel', [x, 0.8 - W], [x, W - 0.8], -1.0, 2.0, { tone: 0.7 })
    f.fill(x - 1.85, -W, x + 1.85, W)
  }

  /** A service point, 6.4 by 5 m from (x, y): a door, what it is switched by, and the cables up out of it. */
  _niche(f, x, y) {
    const w = 6.4, h = 5
    f.run('band', [x, y], [x + w, y], 0, 0.6, { tone: 1.2 }); f.run('band', [x, y + h], [x + w, y + h], -0.6, 0.6, { tone: 1.2 })
    for (const e of [0, 1]) f.run('band', [x + e * w, y + 0.6], [x + e * w, y + h - 0.6], e ? 0 : -0.6, 0.6, { tone: 1.2 })
    const [a, b] = [x + 0.6, y + 0.6], put = (name, p, q, r, s, o) => f.rect(name, a + p, b + q, a + r, b + s, { h: UP, turn: 0, ...o })
    put('hatch', 0, 0, 2.4, 3.8, { tone: 1.05 })
    put('louvre', 2.4, 0, 5.2, 0.8, { tone: 1.1 }); put('louvre', 2.4, 0.8, 5.2, 1.6, { tone: 1.1 })
    for (const [i, name] of ['tag', 'grip', 'port'].entries()) put(name, 2.4 + i * 2.8 / 3, 1.6, 2.4 + (i + 1) * 2.8 / 3, 2.55, { tone: 1.25 })
    put('cable', 2.4, 2.55, 5.2, 3.8, { tone: 1.1 })
    f.fill(x - 0.1, y - 0.1, x + w + 0.1, y + h + 0.1)
  }

  /** Which line this is, where its first lamp shows it, and which way it goes. */
  _signs(f, line, s) {
    const big = STEP * 0.5, y = line === 2 ? 5.0 : -5.4
    this._sign(f, sign(line, 0), big, y, f.v, 2.3, 3.1)
    if (line === 2) this._sign(f, SHUT, big, y - 8, f.v, 2.2, 2.2)
    else for (const x of s < 0 ? [STEP * 1.5] : [STEP * 0.5, STEP * 2.5]) this._sign(f, sign(line, 1), x, x === big ? 3.4 : -6, null, 2.0, 2.7)
  }

  /** Paint from the sheet, w and h to a side, at (x, y): `up` which way its top is, or, for an arrow, none: along the tunnel. */
  _sign(f, [u0, v0, u1, v1], x, y, up, w, h, along = f.u) {
    const right = up ? up.clone().cross(f.n) : along, top = up ?? f.n.clone().cross(along), m = f.at(x, y, PAPER)
    const [a, b] = [Math.abs(right.dot(f.u)) * w + Math.abs(top.dot(f.u)) * h, Math.abs(right.dot(f.v)) * w + Math.abs(top.dot(f.v)) * h]
    f.fill(x - a, y - b, x + a, y + b)
    this.stencils.quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => m.clone().addScaledVector(right, i * w).addScaledVector(top, j * h)), f.n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
  }

  // ------------------------------------------------------------------ the ends

  _gateWall(f, line) {
    const { normal, color, w, h } = this.doors[line], k = GATE_K, r = normal.clone().negate(), t = V(...world(line, [0, 0, 1])), c = r.clone().multiplyScalar(E), [hw, hh] = [w / 2, h / 2], [a, b] = [hw + 0.5 * k, hh + 0.5 * k]
    for (const s of [-1, 1]) {
      f.run('band', [-a, s * b], [a, s * b], s < 0 ? -1.2 : 0, 1.2, { tone: 1.2 })
      f.run('band', [s * a, -b - 1.2], [s * a, b + 1.2], s < 0 ? 0 : -1.2, 1.2, { tone: 1.2 })
      f.plates([-A, s < 0 ? -A : b], [3, 1], [2 * A / 3, A - b])
      f.plates([s < 0 ? -A : a, -b], [1, 2], [A - a, b])
    }
    this._gate(f.sheet, undefined, (d, x, y) => c.clone().addScaledVector(r, d * k).addScaledVector(t, x * k).setY(y * k), r, t, hw / k, hh / k, color, k, 0.05)
  }

  /** The end of the line that goes nowhere: a fan the height of it, and what light there is comes past its blades. */
  _fan(f) {
    f.well([0, 0], FAN.r, 5, { lamp: 2, glow: 1 })
    f.hoop('band', [0, 0], FAN.r, 1.7, 8, { tone: 1.25 }, WELL)
    f.moat([0, 0], FAN.r + 2.2, 0.5, 0, 2 * Math.PI, { deep: 0.6 })
    f.hoop('band', [0, 0], FAN.r + 2.7, 0.8, 24, { tone: 1.1 })
    f.plates([-A, -A], [3, 3], [2 * A / 3, 2 * A / 3])
  }

  // ------------------------------------------------------------------ the hall

  /** The floor: the ring that lights it, and the track round from one side's tunnel to the other's. */
  _floor(f) {
    const { c, long } = LAMPS.at(-1), at = [c[0], c[2]], r = -long
    f.hoop('band', at, r - 2.1, 1.5, 12, { tone: 1.2 }); f.hoop('band', at, r + 0.6, 1.5, 18, { tone: 1.2 })
    f.moat(at, r, 0.6, 0, 2 * Math.PI, { deep: 0.4, pitch: 3.49, fin: 0.3 })
    f.well(at, 4.2, 5); f.hoop('band', at, 4.2, 1.4, 8, { tone: 1.2 }, WELL)
    f.moat([J, J], J, TRACK.w, Math.PI, 1.5 * Math.PI, { deep: 0.9, pitch: 1.6, fin: 0.45 })
    for (const e of [-BED, TRACK.w]) f.hoop('chord', [J, J], J + e, TRACK.rail, 9, { tone: 1.25 }, 72, [Math.PI, 0.25])
    f.plates([-J, -J], [4, 4], [HALL_CELL, HALL_CELL])
  }

  /** Round the mouth of a tunnel: its frame, its number, and on the lip under two of them the track. */
  _mouth(f, k) {
    const line = k === 0 ? 0 : k === 2 ? 1 : 2, O = J - 0.6, track = line < 2
    for (const s of [-1, 1]) {
      for (const [p, q] of track && s < 0 ? [[-A - 1.4, -BED - 0.05], [BED + 0.05, A + 1.4]] : [[-A - 1.4, A + 1.4]]) f.run('band', [p, s * A], [q, s * A], s < 0 ? -1.4 : 0, 1.4, { tone: 1.3 })
      f.run('band', [s * A, -A], [s * A, A], s < 0 ? 0 : -1.4, 1.4, { tone: 1.3 })
    }
    if (track) this._track(f, [0, -J + 0.6], [0, -A])
    const up = f.v
    for (const s of [-1, 1]) { this._sign(f, sign(line, 0), s * (A + 4.6), 3.2, up, 2.4, 3.3); this._sign(f, line === 2 ? SHUT : sign(line, 1), s * (A + 4.6), -4.4, up, 2.0, line === 2 ? 2.0 : 2.7) }
    // Plates round it, never behind its mouth.
    for (const s of [-1, 1]) {
      f.plates([-J, s < 0 ? -J : A], [4, 1], [HALL_CELL, J - A])
      f.plates([s < 0 ? -J : A, -A], [1, 3], [J - A, 2 * A / 3])
    }
  }

  /** A blank wall of the hall: which line is which way, in letters you read from down the tunnel it faces, with a stripe that goes there. */
  _ways(f, k) {
    const O = J - 0.7, line = k === 0 ? 1 : 0 // across it to the other side's tunnel, and up it to the third
    for (const [n, along, y] of [[line, true, -6], [2, false, 9]]) {
      const P = (d, e) => along ? [d, y + e] : [y + e, d], from = along ? -13 : 3
      const strip = (a, b, e, w) => { const m = Math.ceil((b - a) / 6); for (let i = 0; i < m; i++) { const [d0, d1] = [a + (b - a) * i / m, a + (b - a) * (i + 1) / m], p = [P(d0, e - w), P(d1, e - w), P(d1, e + w), P(d0, e + w)], [u0, v0, u1, v1] = sign(n, 2); this.stencils.quad(p.map(([x, z]) => f.at(x, z, PAPER)), f.n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) } const [p, q] = [P(a, e - w), P(b, e + w)]; f.fill(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])) }
      if (along) { strip(from, O, -4.6, 0.5); this._sign(f, sign(n, 0), -8, y + 1.6, f.v, 3.7, 5.0); this._sign(f, sign(n, 1), 2.4, y + 1.6, null, 3.2, 4.3, f.u) }
      else { strip(3, O, 5, 0.5); this._sign(f, sign(n, 0), y - 1, 6.6, f.v, 2.5, 3.4); this._sign(f, sign(n, 1), y - 1, 14.4, null, 2.4, 3.2, f.v) }
    }
    f.rib([-O, -J + 5.6], [O, -J + 5.6], 0.7, 1.4, { deep: 0.8, pitch: 2.2, fin: 0.25 }, 1.2)
    f.plates([-J, -J], [4, 4], [HALL_CELL, HALL_CELL])
  }

  // --------------------------------------------------------------- what is in it

  /** Freight, hung in the tunnels: a box with a door, a cast weight, a transformer, dealt so that each tunnel has one of each. */
  _block(sheet, over, b, i) {
    const { rng } = this, { h, c, q } = b, kind = (i + (i / 3 | 0)) % 3, w = [0.5, 0.9, 0.7][kind], g = h - w
    const turn = v => v.applyQuaternion(q), who = p => this._who(p, i)
    this.stencils.who = who
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const n = axisOf(axis).multiplyScalar(s), u = axis === 0 ? V(0, 0, 1) : V(1, 0, 0), v = axis === 1 ? V(0, 0, 1) : V(0, 1, 0)
      const f = new Face(this, sheet, over, { o: turn(n.clone().multiplyScalar(h)).add(c), u: turn(u), v: turn(v), n: turn(n), who }), tone = 0.64 + 0.20 * rng()
      f.edges(h, w, 0.14, 0.85)
      const number = (x, y, size) => { this._number(FIRST + i * 2 % NUMBERS, f.at(x, y, PAPER), f.v, f.n, size); f.fill(x - size, y - size / 2, x + size, y + size / 2) }
      if (kind === 0) { // its sides ribbed, its two ends doors
        if (axis === 2) {
          for (const e of [0, 1]) f.rect('slab', e ? 0 : -g, -g, e ? g : 0, g, { tone, turn: 0 })
          for (const x of [-0.62, -0.2, 0.2, 0.62]) f.run('keel', [x * g, -g], [x * g, g * 0.24], -0.14, 0.28, { tone: 1.5 })
          number(0, g * 0.55, h * 0.36)
        } else { const m = 4; for (let k = 0; k < m; k++) f.rect('shutter', -g + 2 * g * k / m, -g, -g + 2 * g * (k + 1) / m, g, { tone: tone * 1.05, turn: 1 }) }
      } else if (kind === 1) { // cast, and heavy: an eye to lift it by on two sides, its number on two
        f.rect('slab', -g, -g, g, g, { tone: tone * 1.25, turn: rng() * 4 | 0, near: [g / 4, g / 4] })
        if (axis === 1) { const r = Math.min(1.9, g * 0.5); f.fit('boss', 0, 0, 2 * r, 2 * r, { tone: 1 }) }
        else if (axis === 0) number(0, 0, h * 0.6)
      } else { // louvres on two sides, and slots right down the rest
        if (axis === 0) for (let k = 0; k < 4; k++) f.rect('louvre', -g, -g + g * k / 2, g, -g + g * (k + 1) / 2, { tone, turn: 0 })
        else {
          f.rect('slab', -g, -g, g, g, { tone, turn: 0 })
          if (axis === 1) for (const x of [-0.5, 0.5]) f.rib([x * g, -g], [x * g, g], 0.35, 0.5, { deep: 0.5, pitch: 0.9, fin: 0.12 }, 1.1)
          else number(0, g * 0.3, h * 0.5)
        }
      }
      if (kind !== 0) for (const e of [-1, 1]) if (rng() < 0.6) f.fit(FITTINGS[rng() * 4 | 0], e * (g - 0.7), -g + 0.7, 0.7, 0.7, { tone })
    }
    this.stencils.who = p => this._who(p)
  }

  /** The inside corners, filled as far as a body cannot get. */
  _coves(sheet) {
    const who = p => this._who(p), put = (a, b, x, y) => cove(sheet, V(...a), V(...b), V(...x), V(...y), PARTS, who)
    for (const line of [0, 1, 2]) for (const s of [-1, 1]) {
      for (const e of [-1, 1]) put(world(line, [J, s * A, e * A]), world(line, [E, s * A, e * A]), world(line, [0, -s, 0]), world(line, [0, 0, -e]))
      put(world(line, [E, s * A, -A]), world(line, [E, s * A, A]), world(line, [-1, 0, 0]), world(line, [0, -s, 0]))
      put(world(line, [E, -A, s * A]), world(line, [E, A, s * A]), world(line, [-1, 0, 0]), world(line, [0, 0, -s]))
    }
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) for (const e of [-1, 1]) {
      const [i, j] = [0, 1, 2].filter(x => x !== k), a = [0, 0, 0], x = [0, 0, 0], y = [0, 0, 0]
      a[i] = s * J; a[j] = e * J; x[i] = -s; y[j] = -e
      const b = [...a]; a[k] = -J; b[k] = J
      put(a, b, x, y)
    }
  }

  // ----------------------------------------------------------------- the light

  update(dt, camera, fog, height, lamp) {
    super.update(dt, camera, fog, height)
    const { x, y, z } = lamp.position
    this.light.uCarry.value.set(x, y, z, lamp.intensity * 3)
    this.light.uTime.value = (this.light.uTime.value + dt) % (20 * Math.PI) // whole turns of the fan
  }

  envAt(p) { return this.probes[p.x > J ? 1 : p.z > J ? 2 : p.y > J ? 3 : 0].env }
}

/** Could anything within r of c have some of a lamp? */
function reaches(l, c, r) {
  const g = V(...l.n), d = V(...l.c).sub(c).negate(), h = d.dot(g)
  if (h < -r || (l.long < 0 && h - r > GONE[1])) return false
  if (l.line < 3 && c.toArray()[l.line === 0 ? 0 : l.line === 1 ? 2 : 1] < J - 0.1) return false
  const off = l.long < 0 ? d.addScaledVector(g, -h).length() + l.long : Math.abs(d.dot(V(...l.t)))
  return off - l.open - l.lean * h < r * (1 + l.lean) + 0.8
}
