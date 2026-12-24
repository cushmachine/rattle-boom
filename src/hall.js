import * as THREE from 'three'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { Station, Sheet, Flat, sheetUv, V, PROUD } from './station.js'
import { shared } from './station-mat.js'
import { HALL_ART, PIECES, CAST } from './hall-art.js'
import { CFG } from './config.js'

// BLOCKS, dressed (the high look, src/gfx.js): an industrial hall 116 m across.
// World._room still builds the cube you land on, crawl and shoot, undrawn, and
// this is drawn over it, as TORUS's plating is (src/station.js).
//
// Its size is told in steps. A wall is five bays by five, between ribs that run
// down channels let into it, 80 cm deep. Round each bay goes a band of fittings,
// and inside that are a few big plates with nothing on them: that is what a
// pilot across the room is seen against, so it stays plain.
//
// The walls and the blocks are lit by a light map, drawn once: every lamp and
// both gates, with the blocks in the way. So the lamps throw pools, the blocks
// throw shadows, and a pixel pays two texture reads for all of it.

/**
 * The four looks up for choosing, on ?look= until one is. A whole one is this
 * table's row, so taking the scaffolding out is deleting three rows and _asked.
 *
 *   lamp, cove    the light: the lamps in the walls, and the bars in the corners
 *   flood         the banks of floodlights' power; 0 is off
 *   strip, bar    the power of the strips in the channels, and of the corner bars
 *   lit, run      how many of the strips are working, 0-1, and how many bars in five
 *   ambient, gloss  light from nowhere, and how polished it all is
 *   haze, far     the air, linear, and how far off it is all you see, m
 *   wall, rib, deep, accent   paint: the plates, the ribs and bands, the channels, a few bays
 *   cast, armour, mark        the blocks, their steel, and the stencils
 */
const LOOKS = {
  white: {
    lamp: 0xe9f2ff, cove: 0xe9f2ff, flood: 1, strip: 0.6, bar: 0.4, lit: 0.45, run: 3,
    ambient: [0.07, 0.075, 0.08], gloss: 0.04, haze: [0.022, 0.025, 0.028], far: 330,
    wall: 0x969da3, rib: 0x5f666d, deep: 0x3a3e43, accent: 0x54705f, cast: 0x9b9a97, armour: 0x7d848c, mark: 0x9a9f9f,
  },
  violet: {
    lamp: 0x8a3dff, cove: 0xff2fd0, flood: 0, strip: 1.1, bar: 1.2, lit: 0.6, run: 3,
    ambient: [0.09, 0.085, 0.13], gloss: 0.24, haze: [0.020, 0.009, 0.036], far: 300,
    wall: 0x4d4b56, rib: 0x35333d, deep: 0x232129, accent: 0x6b6676, cast: 0x716f7a, armour: 0x5c5a66, mark: 0x8a8399,
  },
  green: {
    lamp: 0x8dff4a, cove: 0xb8ff3a, flood: 0.3, strip: 1.1, bar: 0.0, lit: 0.4, run: 0,
    ambient: [0.08, 0.11, 0.05], gloss: 0, haze: [0.020, 0.040, 0.008], far: 230,
    wall: 0x7c8068, rib: 0x55583f, deep: 0x33352a, accent: 0x8c8a4a, cast: 0xa9a893, armour: 0x6a6a55, mark: 0x8f9270,
  },
  crimson: {
    lamp: 0xff1c08, cove: 0xff1c08, flood: 0, strip: 1.3, bar: 2.4, lit: 0.16, run: 1,
    ambient: [0.09, 0.075, 0.075], gloss: 0.08, haze: [0.026, 0.004, 0.004], far: 260,
    wall: 0x6f6c6b, rib: 0x454241, deep: 0x2a2726, accent: 0x9a938c, cast: 0x9f9a96, armour: 0x605c5a, mark: 0x8f8780,
  },
}
const _asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('look')
const LOOK = LOOKS[_asked] ?? LOOKS.white

const RIB = 1.6           // half a channel's width, m
const DEEP = 0.8          // and its depth
const BAND = 1.2          // the fittings round a bay
const WALL_PX = 128, FACE_PX = 16, MAP_W = 512, MAP_H = 384 // the light map: a wall, a block's face, the whole
const tint = hex => new THREE.Color(hex).toArray()

export class Hall extends Station {
  constructor(world) {
    const pale = hex => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.3) // what it lights is not quite so pure as it is
    const lamp = pale(LOOK.lamp), haze = LOOK.haze
    const toward = (hex, k) => new THREE.Color(hex).multiplyScalar(k).toArray().map((c, i) => c + haze[i])
    super(world, HALL_ART, {
      near: 6, far: LOOK.far, haze: [toward(CYAN, 0.02), toward(AMBER, 0.02)],
      hemi: lamp.clone().lerp(new THREE.Color(0x9fb0c4), 0.5), key: lamp.clone().lerp(new THREE.Color(0xffffff), 0.5), rim: lamp, rimLight: 0.6,
    })
    shared.uAmber.value.set(0, 1) // amber's gate is on +z
    const H = this.H = CFG.roomHalf
    this.grid = [-0.6, -0.2, 0.2, 0.6].map(f => f * H)   // where the ribs run
    // Three pieces of room, one at each gate and the middle, each with a
    // reflection of its own for what is in it.
    const tube = new THREE.Vector4(H, H, H, 1)
    for (const z of [-0.6 * H, 0, 0.6 * H]) this.probes.push({ pos: V(0, 0, z), tube, mats: [], env: null })
    this.sheets = this.probes.map(() => new Sheet())
    this.on = new Flat(); this.off = new Flat(); this.coves = new Flat()
    this.charts = []      // { x, y, px, c, U, V, n }: a flat piece of the light map
    this.lamps = []       // { p, n, color, power, beam, soft }
    this.blocks = []      // { c, h }
    this.paint_ = Object.fromEntries(['wall', 'rib', 'deep', 'accent', 'cast', 'armour', 'mark'].map(k => [k, tint(LOOK[k])]))
    const u = v => ({ value: v })
    this.cove = pale(LOOK.cove)
    this.lit = {
      uLit: u(null), uDir: u(null), uLamp: u(lamp), uAmbient: u(new THREE.Color(...LOOK.ambient)), uGateAt: u(H),
      uGateA: u(new THREE.Color(CYAN).multiplyScalar(0.30)), uGateB: u(new THREE.Color(AMBER).multiplyScalar(0.26)),
    }
  }

  // ---------------------------------------------------------------- the pieces

  /** A flat piece of the light map: its middle, its two half sides, its normal. Returns point -> uv on it. */
  _chart(c, U, W, n) {
    const i = this.charts.length, wall = i < 6, px = wall ? WALL_PX : FACE_PX, k = i - 6
    const x = wall ? (i % 3) * px : (k % 32) * px, y = wall ? ((i / 3) | 0) * px : 2 * WALL_PX + ((k / 32) | 0) * px
    this.charts.push({ x, y, px, c, U, W, n })
    const lu = U.lengthSq(), lw = W.lengthSq(), d = V(0, 0, 0)
    const f = t => 0.5 + (THREE.MathUtils.clamp(t, -1, 1) * 0.5 + 0.5) * (px - 1)
    return p => { d.copy(p).sub(c); return [(x + f(d.dot(U) / lu)) / MAP_W, (y + f(d.dot(W) / lw)) / MAP_H] }
  }

  /** What the shader is told at a point: its paint, how dirty, where its light is, whose glow (0 the lamps', 1 the gate's), how shut in. */
  _at(uv, paint, { dirt = 0.5, gate = 0, open = 1 } = {}) {
    const at = { sec: [...this.paint_[paint], dirt], loc: [0, 0, gate, open] } // read at once, so one will do for every point
    return p => { [at.loc[0], at.loc[1]] = uv(p); return at }
  }

  // ----------------------------------------------------------------- the walls

  /** The six walls, and the bars in their corners. `edges`: the corners World lights. */
  build(edges) {
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) this._wall(axis, s)
    for (const e of edges) this._cove(...e)
    this._dust()
  }

  _wall(axis, s) {
    const { H, rng, grid } = this
    const n = V(0, 0, 0).setComponent(axis, -s), U = axis === 0 ? V(0, 0, 1) : V(1, 0, 0), W = axis === 1 ? V(0, 0, 1) : V(0, 1, 0)
    const c = n.clone().multiplyScalar(-H)
    const uv = this._chart(c, U.clone().multiplyScalar(H), W.clone().multiplyScalar(H), n)
    const P = (u, v, d = 0) => c.clone().addScaledVector(U, u).addScaledVector(W, v).addScaledVector(n, -d)
    const sheet = (u, v) => this.sheets[axis === 2 ? 1 + s : ((z = P(u, v).z) => z < grid[1] ? 0 : z > grid[2] ? 2 : 1)()]
    const at = (paint, o) => this._at(uv, paint, o)
    const gated = axis === 2, G = 0.6 * H - RIB // a gate has the nine middle bays to itself

    // One piece from the sheet, over a rectangle d deep.
    const lay = (name, u0, v0, u1, v1, paint, o = {}) => {
      const { d = 0, turn = 0, tone = 0.90 + 0.2 * rng(), glow = 0, flip = rng() < 0.5 } = o
      this._lay(sheet((u0 + u1) / 2, (v0 + v1) / 2), PIECES[name].box, [P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d)], n, turn, flip, at(paint, o), [tone, (rng() - 0.5) * 0.12 - LOOK.gloss, glow, rng()])
    }
    // A strip of pieces end to end along u (or v), as many as fit best.
    const run = (name, a, b, w0, w1, across, paint, o = {}) => {
      const count = Math.max(1, Math.round((b - a) / PIECES[name].long)), step = (b - a) / count
      for (let i = 0; i < count; i++) {
        const [x0, x1] = [a + i * step, a + (i + 1) * step]
        if (across) lay(name, w0, x0, w1, x1, paint, { ...o, turn: 1 })
        else lay(name, x0, w0, x1, w1, paint, o)
      }
    }

    // The bays: a band of fittings round big plain plates.
    const stops = [-H, ...grid, H], spans = stops.slice(1).map((b, i) => [stops[i] + RIB, b - RIB])
    const marked = new Set([(rng() * 25) | 0, (rng() * 25) | 0, (rng() * 25) | 0])
    spans.forEach(([v0, v1], j) => spans.forEach(([u0, u1], i) => {
      if (gated && i % 4 && j % 4) return
      const paint = marked.has(j * 5 + i) ? 'accent' : 'wall'
      const e = () => rng() < 0.5 ? 'edgeA' : 'edgeB'
      for (const [a, b] of [[v0, v0 + BAND], [v1 - BAND, v1]]) run(e(), u0, u1, a, b, false, 'rib')
      for (const [a, b] of [[u0, u0 + BAND], [u1 - BAND, u1]]) run(e(), v0 + BAND, v1 - BAND, a, b, true, 'rib')
      const [a0, a1, b0, b1] = [u0 + BAND, u1 - BAND, v0 + BAND, v1 - BAND], am = (a0 + a1) / 2, bm = (b0 + b1) / 2
      const tone = 0.92 + 0.16 * rng(), o = () => ({ tone: tone * (0.97 + 0.06 * rng()), dirt: 0.8 })
      if (rng() < 0.6) for (const [x0, x1] of [[a0, am], [am, a1]]) for (const [y0, y1] of [[b0, bm], [bm, b1]]) lay('slab', x0, y0, x1, y1, paint, o())
      else for (const [y0, y1] of [[b0, bm], [bm, b1]]) lay('panel', a0, y0, a1, y1, paint, o())
      if (paint === 'accent' || rng() < 0.05) this._number((j * 5 + i) % 16, P(a0 + 2.6, b1 - 3.2, -0.02), W, n, 4, at('mark'))
    }))

    // The ribs, in channels, along u and along v.
    grid.forEach((g, line) => spans.forEach(([a, b], i) => {
      if (gated && (line === 1 || line === 2) && i % 4) return
      for (const across of [false, true]) this._rib({ run, P, n, at, sheet }, g, a, b, across, across === (axis === 1) && rng() < LOOK.lit)
    }))
    // Where they cross.
    for (const u of grid) for (const v of grid) {
      if (gated && Math.abs(u) < G && Math.abs(v) < G) continue
      if (Math.abs(u) > G && Math.abs(v) > G) this._bank(P, n, U, W, u, v, sheet(u, v), at)
      else lay('node', u - RIB, v - RIB, u + RIB, v + RIB, 'rib', { tone: 1 })
    }
    // The outer edge of the wall, where the channels stop.
    for (const e of [-1, 1]) {
      const [w0, w1] = e < 0 ? [-H, -H + RIB] : [H - RIB, H]
      run('beam', -H, H, w0, w1, false, 'rib', { tone: 0.9 })
      run('beam', -H + RIB, H - RIB, w0, w1, true, 'rib', { tone: 0.9 })
    }
    if (gated) this._surround({ run, lay }, G)
  }

  _lay(sheet, box, pts, n, turn, flip, at, vary) { sheet.quad(pts, n, sheetUv(box, turn, flip), at, vary) }

  /** A length of rib from a to b, in its channel at g: the beam flush with the wall, a trench either side. */
  _rib({ run, P, n, at, sheet }, g, a, b, across, lit) {
    const w = 0.6, Q = (x, y, d) => across ? P(g + y, x, d) : P(x, g + y, d)
    const S = across ? sheet(g, (a + b) / 2) : sheet((a + b) / 2, g), rng = this.rng
    run('beam', a, b, g - w, g + w, across, 'rib', { tone: 1.05 })
    const lamps = Math.round((b - a) / 5), step = (b - a) / lamps, side = across ? 1 : -1
    for (const s of [-1, 1]) {
      const glow = lit && s === side ? LOOK.strip : 0, paint = glow ? 'wall' : 'deep' // white inside, as a light fitting is
      run('tray', a, b, ...[g + s * w, g + s * RIB].sort((x, y) => x - y), across, paint, { d: DEEP, open: 0.55, glow: glow * 4 })
      // The trench's two walls, facing each other.
      for (const [y, f] of [[s * w, s], [s * RIB, -s]]) {
        const nn = Q(0, f, 0).sub(Q(0, 0, 0)), count = Math.round((b - a) / PIECES.side.long)
        for (let i = 0; i < count; i++) {
          const x0 = a + (b - a) * i / count, x1 = a + (b - a) * (i + 1) / count
          this._lay(S, PIECES.side.box, [Q(x0, y, DEEP), Q(x1, y, DEEP), Q(x1, y, 0), Q(x0, y, 0)], nn, 0, rng() < 0.5, at(paint, { open: 0.6 }), [1, 0, glow * 4, rng()])
        }
      }
      const axes = [Q(1, 0, 0).sub(Q(0, 0, 0)), Q(0, 1, 0).sub(Q(0, 0, 0)), n]
      for (let i = 0; i < lamps; i++) {
        S.block(Q(a + i * step, s * 1.1, 0.13), axes, [0.16, 0.5, 0.1], at('rib'), glow)
        if (s !== side) continue
        const x = a + (i + 0.5) * step, L = step / 2 - 0.55
        S.block(Q(x, s * 1.1, DEEP - 0.12), axes, [L + 0.12, 0.2, 0.12], at('deep'), glow)
        const out = lit && rng() > 0.08 ? this.on : this.off
        out.quad([Q(x - L, s * 1.1 - 0.11, DEEP - 0.26), Q(x + L, s * 1.1 - 0.11, DEEP - 0.26), Q(x + L, s * 1.1 + 0.11, DEEP - 0.26), Q(x - L, s * 1.1 + 0.11, DEEP - 0.26)], n)
        if (out === this.on && i % 2 === 0) this.lamps.push({ p: Q(x, s * 1.1, -0.8), n, color: this.lit.uLamp.value, power: 260 * LOOK.strip, beam: 1, soft: 5 })
      }
    }
  }

  /** Four floodlights in a recess where two ribs cross, aimed across the room. */
  _bank(P, n, U, W, u, v, sheet, at) {
    const { rng } = this, r = 1.25, on = rng() < LOOK.flood * 0.6, glow = on ? 0.8 * LOOK.flood : 0
    const steel = at('rib'), pit = at('deep', { open: 0.6 })
    for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]].map((q, i, all) => [q, all[(i + 1) % 4]])) {
      const at_ = (q, k, d) => P(u + q[0] * k, v + q[1] * k, d)
      sheet.plain([at_(a, RIB, 0), at_(b, RIB, 0), at_(b, r, 0), at_(a, r, 0)], n, steel)
      const inward = U.clone().multiplyScalar(-(a[0] + b[0]) / 2).addScaledVector(W, -(a[1] + b[1]) / 2)
      sheet.plain([at_(a, r, 0), at_(b, r, 0), at_(b, r, 0.6), at_(a, r, 0.6)], inward, pit, glow)
    }
    sheet.plain([P(u - r, v - r, 0.6), P(u + r, v - r, 0.6), P(u + r, v + r, 0.6), P(u - r, v + r, 0.6)], n, pit, glow)
    for (const s of [0, 1]) sheet.block(P(u, v, 0.3), [U, W, n], s ? [0.07, r, 0.16] : [r, 0.07, 0.16], steel, glow * 0.3)
    // Somewhere on the far wall, nearer its middle than this one is.
    const aim = P(u * (0.2 + 0.5 * rng()), v * (0.2 + 0.5 * rng()), -2 * this.H).sub(P(u, v)).normalize()
    const power = 84000 * LOOK.flood * (0.5 + rng())
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const c = (a, b) => P(u + x * 0.62 + a * 0.44, v + y * 0.62 + b * 0.44, 0.45), lit = on && rng() > 0.12
      ;(lit ? this.on : this.off).quad([c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)], n)
      if (lit) this.lamps.push({ p: P(u + x * 0.62, v + y * 0.62, -0.1), n: aim, color: this.lit.uLamp.value, power, beam: 110, soft: 60000 })
    }
  }

  /** The bar in a corner of the room, in a housing across it, clamped. */
  _cove(a, b) {
    const L = b.clone().sub(a), len = L.length(), mid = a.clone().add(b).multiplyScalar(0.5)
    L.normalize()
    const [x, y] = [0, 1, 2].filter(i => Math.abs(L.getComponent(i)) < 0.5).map(i => V(0, 0, 0).setComponent(i, -Math.sign(mid.getComponent(i))))
    const n = x.clone().add(y).normalize(), t = x.clone().sub(y).normalize()
    const uv = () => { const w = this.charts[2 * [0, 1, 2].find(i => x.getComponent(i)) + (x.dot(mid) < 0 ? 1 : 0)]; return [(w.x + w.px / 2) / MAP_W, (w.y + w.px / 2) / MAP_H] }
    // Its own light, for want of a chart: the middle of the wall it leans on.
    const steel = this._at(uv, 'rib', { open: 0.45 }), pit = this._at(uv, 'deep', { open: 0.4 }), rng = this.rng
    const P = (s, w, d) => a.clone().addScaledVector(L, s).addScaledVector(t, w).addScaledVector(n, d)
    const count = 20, step = len / count
    for (let i = 0; i < count; i++) {
      const s0 = i * step, s1 = s0 + step, m = (s0 + s1) / 2, z = P(m, 0, 0).z
      const sheet = this.sheets[z < this.grid[1] ? 0 : z > this.grid[2] ? 2 : 1]
      const lit = Math.abs(i % 5 - 2) < LOOK.run / 2, glow = lit ? 2.5 * LOOK.bar : 0 // dark where a rib comes in
      for (const s of [-1, 1]) {
        this._lay(sheet, PIECES.side.box, [P(s0, s * 0.2, 0.5), P(s1, s * 0.2, 0.5), P(s1, s * 0.52, 0.5), P(s0, s * 0.52, 0.5)], n, 0, false, steel, [1, 0, glow * 0.06, rng()])
        sheet.plain([P(s0, s * 0.2, 0.5), P(s1, s * 0.2, 0.5), P(s1, s * 0.2, 0.3), P(s0, s * 0.2, 0.3)], t.clone().multiplyScalar(-s), pit, glow)
      }
      sheet.plain([P(s0, -0.2, 0.3), P(s1, -0.2, 0.3), P(s1, 0.2, 0.3), P(s0, 0.2, 0.3)], n, pit, glow)
      sheet.block(P(s0, 0, 0.42), [L, t, n], [0.14, 0.5, 0.13], steel, glow * 0.1)
      ;(lit ? this.coves : this.off).quad([P(s0 + 0.3, -0.1, 0.36), P(s1 - 0.3, -0.1, 0.36), P(s1 - 0.3, 0.1, 0.36), P(s0 + 0.3, 0.1, 0.36)], n)
      if (lit) this.lamps.push({ p: P(m, 0, 1), n, color: this.cove, power: 260 * LOOK.bar, beam: 1, soft: 6 })
    }
  }

  /** The wall round a gate: heavy plate, and everything on it points in. */
  _surround({ run, lay }, G) {
    const { w, h } = GATE, k = GATE.k, f = 0.5 * k // to the outside of the gate's frame
    for (const e of [-1, 1]) {
      const span = (a, b) => e < 0 ? [-b, -a] : [a, b]
      // Above and below: two rows of plate and a band of fittings between it and the rib.
      run('edgeA', -G, G, ...span(G - BAND, G), false, 'rib')
      run('edgeB', -G, G, ...span(h + f, h + f + BAND), false, 'rib')
      const [v0, v1] = span(h + f + BAND, G - BAND)
      for (let i = 0; i < 4; i++) for (const [y0, y1] of [[v0, (v0 + v1) / 2], [(v0 + v1) / 2, v1]]) lay('panel', -G + i * G / 2, y0, -G + (i + 1) * G / 2, y1, 'accent', { dirt: 0.8 })
      // Either side.
      const [u0, u1] = span(w + f, G)
      run('edgeB', -h - f, h + f, u0, u1, true, 'rib')
    }
  }

  gates(gates) {
    for (const { pos, normal, color } of gates) {
      const end = pos.z < 0 ? 0 : 2, k = GATE.k, r = normal.clone().negate(), t = V(1, 0, 0), c = r.clone().multiplyScalar(this.H)
      const chart = this.charts[4 + end / 2]
      const uv = p => [(chart.x + 0.5 + (p.x / this.H * 0.5 + 0.5) * (WALL_PX - 1)) / MAP_W, (chart.y + 0.5 + (p.y / this.H * 0.5 + 0.5) * (WALL_PX - 1)) / MAP_H]
      this.probes[end].accent = new THREE.Color(color).multiplyScalar(1.6)
      this._gate(this.sheets[end], this._at(uv, 'rib', { gate: 1 }), (d, x, y) => c.clone().addScaledVector(r, d * k).addScaledVector(t, x * k).setY(y * k), r, t, GATE.w / k, GATE.h / k, color, k, PROUD)
      const glow = new THREE.Color(color)
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
        this.lamps.push({ p: V((i / 2.5 - 1) * GATE.w * 0.85, (j / 1.5 - 1) * GATE.h * 0.8, pos.z).addScaledVector(normal, 1.6), n: normal, color: glow, power: 120, beam: 1, soft: 30 })
      }
    }
    this._finish()
  }

  /**
   * The walls' geometry is in. They all wear the reflection taken in the middle:
   * two of them meeting at a rib was a step in the light. The blocks and the
   * bodies wear the nearest.
   */
  _finish() {
    this.probes.forEach((p, i) => {
      this.scene.add(new THREE.Mesh(this.sheets[i].geometry(), this._wear('WALL', this.probes[1], p.accent)))
      p.steel = this._wear('WALL', p)
      p.cast = this._wear('WALL', p, null, {}, true)
    })
    const c = k => neonMaterial(LOOK[k], 0.84), dead = neonMaterial(0x23262a) // 0.84: white stays under the bloom's threshold
    for (const [flat, mat] of [[this.on, c('lamp')], [this.off, dead], [this.coves, c('cove')]]) if (flat.pos.length) this.scene.add(new THREE.Mesh(flat.geometry(), mat))
    this.marks = this._wear('STENCIL', this.probes[1], null, { transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), this.marks))
    this.sheets = this.on = this.off = this.coves = null
  }

  _wear(kind, probe, accent, params, stone) {
    return this._mat(kind, probe, { ...this.lit, uAccent: { value: accent ?? new THREE.Color(0) } }, params, stone, true)
  }

  // ---------------------------------------------------------------- the blocks

  /**
   * What a cube looks like: `mesh` is the one the game collides with, `h` its
   * half side. A block of cast concrete, steel along its edges and over its
   * corners, a number on three of its faces.
   */
  stone(mesh, h) {
    const probe = this.probes[this._piece(mesh.position.z)], no = this.blocks.length, rng = this.rng
    this.blocks.push({ c: mesh.position, h })
    const cast = new Sheet(), steel = new Sheet()
    this.stencils = new Sheet()
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const n = V(0, 0, 0).setComponent(axis, s), U = axis === 0 ? V(0, 0, 1) : V(1, 0, 0), W = axis === 1 ? V(0, 0, 1) : V(0, 1, 0)
      const uv = this._chart(n.clone().multiplyScalar(h).add(mesh.position), U.clone().multiplyScalar(h), W.clone().multiplyScalar(h), n), g = V(0, 0, 0)
      const lit = p => uv(g.copy(p).add(mesh.position))
      const P = (u, v, d = 0) => n.clone().multiplyScalar(h + d).addScaledVector(U, u).addScaledVector(W, v)
      const o = [(rng() * 4 | 0) / 2, (rng() * 4 | 0) / 4], q = h / CAST
      cast.quad([P(-h, -h), P(h, -h), P(h, h), P(-h, h)], n, [[o[0] - q, o[1] - q], [o[0] + q, o[1] - q], [o[0] + q, o[1] + q], [o[0] - q, o[1] + q]], this._at(lit, 'cast', { dirt: 0.7 }), [0.9 + 0.2 * rng(), 0, 0, rng()])
      const worn = this._at(lit, 'armour', { dirt: 0.6 }), w = 0.55, top = 0.035, e = h + top, count = Math.round(2 * h / PIECES.armour.long)
      for (const k of [-1, 1]) for (const across of [false, true]) {
        const Q = (x, y, d) => across ? P(y, x, d) : P(x, y, d)
        for (let i = 0; i < count; i++) {
          const x0 = -e + 2 * e * i / count, x1 = -e + 2 * e * (i + 1) / count
          this._lay(steel, PIECES.armour.box, [Q(x0, k * (e - w), top), Q(x1, k * (e - w), top), Q(x1, k * e, top), Q(x0, k * e, top)], n, k < 0 ? 2 : 0, false, worn, [0.85 + 0.3 * rng(), 0, 0, rng()])
        }
        steel.plain([Q(-e, k * (e - w), 0), Q(e, k * (e - w), 0), Q(e, k * (e - w), top), Q(-e, k * (e - w), top)], Q(0, -k, 0).sub(Q(0, 0, 0)), worn)
      }
      const f = h + 0.055, r = 1.3
      for (const x of [-1, 1]) for (const y of [-1, 1]) this._lay(steel, PIECES.cap.box, [P(x * f, y * f, 0.055), P(x * (f - r), y * f, 0.055), P(x * (f - r), y * (f - r), 0.055), P(x * f, y * (f - r), 0.055)], n, 0, false, worn, [0.9 + 0.2 * rng(), 0, 0, rng()])
      if ((axis + (s > 0 ? 1 : 0)) % 2) this._number(no, P(-0.5 * h, 0.5 * h, 0.01), W, n, h * 0.6, this._at(lit, 'mark'))
    }
    for (const [sheet, mat] of [[cast, probe.cast], [steel, probe.steel], [this.stencils, this.marks]]) mesh.add(new THREE.Mesh(sheet.geometry(), mat))
    this.stencils = null
    this.moving.push(mesh)
  }

  // ----------------------------------------------------------------- the light

  ready(renderer) {
    this._map(renderer)
    return super.ready(renderer)
  }

  light(renderer, arena) {
    if (!this.paint) this.ready(renderer)
    this.bake()
    super.light(renderer, arena)
  }

  /**
   * The light map, made ready to draw: bake() does it. One instance a lamp, each
   * the whole map over again and added to what is there, so any number of lamps
   * is one draw call. Into two targets: how much light, and how much from where.
   */
  _map(renderer) {
    const geo = new THREE.InstancedBufferGeometry(), pos = [], at = [], nrm = []
    for (const { x, y, px, c, U, W, n } of this.charts) {
      const out = px / (px - 1) // from the middles of the edge texels to their edges
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        pos.push((x + (i + 1) / 2 * px) / MAP_W * 2 - 1, (y + (j + 1) / 2 * px) / MAP_H * 2 - 1, 0)
        const p = c.clone().addScaledVector(U, i * out).addScaledVector(W, j * out)
        at.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z)
      }
    }
    for (const [name, a] of [['position', pos], ['at', at], ['normal', nrm]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(a, 3))
    const each = (name, k, f) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(this.lamps.flatMap(f)), k))
    each('lampAt', 4, l => [l.p.x, l.p.y, l.p.z, l.soft]); each('lampTo', 4, l => [l.n.x, l.n.y, l.n.z, l.beam])
    each('lampColor', 3, l => [l.color.r * l.power, l.color.g * l.power, l.color.b * l.power])
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      uniforms: { uBlock: { value: this.blocks.map(b => new THREE.Vector4(b.c.x, b.c.y, b.c.z, b.h)) } },
      vertexShader: /* glsl */ `
        in vec3 at; in vec4 lampAt, lampTo; in vec3 lampColor;
        out vec3 vP; flat out vec3 vN, vC; flat out vec4 vL, vD;
        void main() { vP = at; vN = normal; vL = lampAt; vD = lampTo; vC = lampColor; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        in vec3 vP; flat in vec3 vN, vC; flat in vec4 vL, vD;
        uniform vec4 uBlock[${this.blocks.length}];
        layout(location = 0) out vec4 oLit; layout(location = 1) out vec4 oDir;
        void main() {
          vec3 to = vL.xyz - vP; float d2 = dot(to, to); vec3 dir = to / sqrt(d2);
          float e = max(dot(vN, dir), 0.0) * pow(max(dot(vD.xyz, -dir), 0.0), vD.w) / (d2 + vL.w);
          vec3 p = vP + vN * 0.05, inv = 1.0 / (to + vec3(1e-5));
          for (int i = 0; i < ${this.blocks.length}; i++) {
            vec3 a = (uBlock[i].xyz - uBlock[i].w - p) * inv, b = (uBlock[i].xyz + uBlock[i].w - p) * inv, lo = min(a, b), hi = max(a, b);
            float n = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
            if (f > max(n, 0.0) && n < 1.0) e = 0.0;
          }
          oLit = vec4(vC * e, 1.0); oDir = vec4(dir * dot(vC, vec3(0.3, 0.5, 0.2)) * e, 1.0);
        }`,
    })
    const mesh = new THREE.Mesh(geo, mat), cam = new THREE.Camera()
    mesh.frustumCulled = false
    const map = new THREE.WebGLRenderTarget(MAP_W, MAP_H, { count: 2, type: THREE.HalfFloatType, depthBuffer: false })
    this.targets.push(map)
    this.lit.uLit.value = map.textures[0]; this.lit.uDir.value = map.textures[1]
    const into = f => { const was = renderer.getRenderTarget(); renderer.setRenderTarget(map); f(); renderer.setRenderTarget(was) }
    into(() => renderer.compile(mesh, cam))
    this.bake = () => { into(() => { renderer.clear(); renderer.render(mesh, cam) }); geo.dispose(); mat.dispose() }
  }

  /** Which of the three pieces z is in. */
  _piece(z) { return z < this.grid[1] ? 0 : z > this.grid[2] ? 2 : 1 }

  envAt(p) { return this.probes[this._piece(p.z)].env }
}

// Half a gate across and up, as World._room says, and the size of its fittings: TORUS's are 1.
const GATE = { w: 29, h: 18, k: 2.2 }
