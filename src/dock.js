import * as THREE from 'three'
import { neonMaterial } from './world.js'
import { Flat, V } from './station.js'
import { Closed, turned } from './closed.js'
import { Frame } from './yard.js'
import { axisOf } from './quarry.js'
import { FITTINGS, Face, UP, cove } from './face.js'
import { gateLines } from './barrel.js'
import { DOCK_ART, FIRST, NUMBERS, PARTS, marksOn } from './dock-art.js'
import { dockMaterial, dockUniforms } from './dock-mat.js'
import { PAPER } from './chart.js'
import { AIRY, ARMOUR, BORE, CARGO, FACE, HULL, INSIDE, L, LAMP, LOCKS, OFF, RINGS, SEAM, W, lane, shows, source } from './locks.js'

// AIRLOCK, dressed (the high look, src/gfx.js): two docks of a station, and between them the lock, a wall
// of armour as thick as a street is wide with a door in it as big as a house. World._room and World._stars still
// build what you land on, crawl and shoot, undrawn, and all of this is laid over it, as on LANE.
//
// The bulkhead is the light (src/locks.js): what goes on in its corridors comes out of both ends of them in
// square beams, and all there is in a dock throws its shadow away from it. Cyan's dock is written out and amber's is the
// same turned half a turn about x, but for what says whose it is.

const RIM = 0.6                                   // m the fillets take of a wall's edge
const LONG = L - FACE
export const RIB = 39.3                            // how far out amber's slanting ribs run on its gate's wall: their corners just clear of the fillets
const HUB = 0.42                                  // half as wide as the slot round it, m
export const DOOR = { hub: 11.56, rod: 13.8, bolt: 20.5, lip: 22.4, ring: 28.6, out: 31.6 } // m from the axis: what is on the great door, from its middle out
export const STEP = 2 * Math.PI / 72               // its rings are of so many sides (face.js ROUND)

export class Dock extends Closed {
  constructor(world) {
    const lit = new THREE.Color(0xf0f8dc)
    super(world, DOCK_ART, { near: 60, far: 420, haze: [AIRY, AIRY], hemi: new THREE.Color(0x44446e), key: lit, rim: lit, rimLight: 0.5 })
    this.parts = PARTS
    this.rims = true      // the edges of slabs catch a little light (Face.edges)
    Object.assign(this.wears, { uPlanetAt: V(0, 0, 0), uNebulaAt: V(0, 0, 1) })
    for (const z of [-40, 0, 40]) this.probes.push({ pos: V(z ? 14 : 0, 6 * Math.sign(z), z), mats: [], env: null })
    this.cubes = []       // { c, h }
  }

  stone(mesh, h) { this.cubes.push({ c: mesh.position, h }) }

  /** What the shader is told of a piece with these corners: which of the cargo could be between it and the lock, four at the most; or -1, if none of the light gets to it at all. */
  _who(pts) {
    const [a, b, c = b, d = a] = pts, N = Math.min(12, Math.max(3, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(d), b.distanceTo(c)) / 1.2) + 1)), near = new Map(), p = V(0, 0, 0)
    if (pts.every(q => Math.abs(q.z) < FACE - 0.1)) return [0, 0]
    let lit = false
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const u = i / (N - 1), v = j / (N - 1)
      p.set(0, 0, 0).addScaledVector(a, (1 - u) * (1 - v)).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v).addScaledVector(d, (1 - u) * v)
      if (!(shows(p.x, p.y, p.z, 1.3) > 0)) continue
      lit = true
      const to = source(lane(p.x, p.y), p.z), o = p.toArray()
      this.cubes.forEach(({ c: m, h }, k) => {
        if (m.z * p.z < 0) return
        let lo = 0, hi = 1
        for (let x = 0; x < 3; x++) { const w = h + 0.9, e = to[x] - o[x] || 1e-9, q = m.getComponent(x), s = (q - w - o[x]) / e, t = (q + w - o[x]) / e; lo = Math.max(lo, Math.min(s, t)); hi = Math.min(hi, Math.max(s, t)) }
        if (hi > lo) near.set(k + 1, (near.get(k + 1) ?? 0) + 1)
      })
    }
    if (!lit) return [-1, 0]
    // Not one the piece is a side of: that is dark by which way it looks.
    const own = this.cubes.findIndex(({ c: m, h }) => pts.every(q => Math.max(Math.abs(q.x - m.x), Math.abs(q.y - m.y), Math.abs(q.z - m.z)) < h + 0.2)) + 1
    near.delete(own)
    this.most = Math.max(this.most ?? 0, near.size)
    return [[...near].sort((p, q) => q[1] - p[1]).slice(0, 4).reduce((s, [k], i) => s + k * 64 ** i, 0), 0]
  }

  /** The cargo is in. */
  *close() {
    const { world } = this
    this._begin((u, paint) => dockMaterial(u, world.blocks.length, paint), dockUniforms(this.doors[0], world.blocks))
    // What hides something goes first, so that a card which shades in order works nothing out twice: before all, the lock's face, behind which is the whole of the other dock.
    const were = this.scene.children.length
    for (const [i, { c, h }] of this.cubes.filter((_, i) => i % 2 === 0).entries()) yield* this.both(200 + i, -6, c, CARGO, function* (face, side) { this._cargo(face, c, h, i, side) }.bind(this))
    this.moving.push(...this.scene.children.slice(were)) // it lies otherwise on every seed, and a suit's reflection need not
    yield* this.both(300, -8, V(0, 0, -FACE), ARMOUR, function* (face, side) { yield* this._lock(face(V(0, 0, -FACE), V(1, 0, 0), V(0, 1, 0), V(0, 0, -1)), side) }.bind(this))
    const lamps = new Flat()
    for (const [no, at] of LOCKS.entries()) yield* this.sheets(400 + no, V(...at, 0), -4, INSIDE, function* (face) { for (let k = 0; k < 4; k++) { this._corridor(face, no, at, k, lamps); yield } }.bind(this))
    yield* this.both(500, -2, V(0, 0, -(FACE + L) / 2), HULL, function* (face, side) {
      const away = V(0, 0, -1)
      this._great(face(V(W, 0, -FACE), away, V(0, 1, 0), V(-1, 0, 0)), side); yield
      this._lines(face(V(-W, 0, -FACE), away, V(0, 1, 0), V(1, 0, 0)), side); yield
      this._rails(face(V(0, -W, -FACE), away, V(1, 0, 0), V(0, 1, 0)), side); yield
      this._gantry(face(V(0, W, -FACE), away, V(1, 0, 0), V(0, -1, 0)), side); yield
    }.bind(this))
    yield* this.both(600, -2, V(0, 0, -L), HULL, function* (face, side) { this._gateWall(face(V(0, 0, -L), V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)), side) }.bind(this))
    const fillets = new Frame(V(0, 0, 0))
    yield* this._coves(fillets); this._show(fillets, this.laid, -2) // half a metre off the corner, and from the far end no nearer than the wall is: as what lies over the plates they are in front of it, and the gates' lines in front of them
    const lines = gateLines(W, L)
    for (const { material } of lines) Object.assign(material, { polygonOffsetFactor: -4, polygonOffsetUnits: -6 })
    this.scene.add(new THREE.Mesh(lamps.geometry(), Object.assign(neonMaterial(LAMP, 0.80), { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })), ...lines)
    yield
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), this.make('STENCIL', true)))
    this.stencils = null
  }

  // --------------------------------------------------------------- the lock

  /** The bulkhead's face: the door, its bolts and rods round the bore, the hinges, and the mouths. */
  *_lock(f, side) {
    const at = (r, k) => [Math.cos(k * STEP) * r, Math.sin(k * STEP) * r], D = DOOR, m = [0, 0], n = SEAM.bolts, turn = 72 / n
    this._marks(f, marksOn('lock', side))
    // The mouths.
    for (const s of [-1, 1]) {
      f.run('band', [-BORE, s * BORE], [BORE, s * BORE], s < 0 ? -1.5 : 0, 1.5, { tone: 1.35 })
      f.run('band', [s * BORE, -BORE - 1.5], [s * BORE, BORE + 1.5], s < 0 ? 0 : -1.5, 1.5, { tone: 1.35 })
      for (const e of [-1, 1]) {
        const x = s * (OFF - BORE), y = e * (OFF - BORE), end = W - RIM
        f.run('band', [x, y - e * 1.7], [x, e * end], s * e < 0 ? -1.7 : 0, 1.7, { tone: 1.35 })
        f.run('band', [x, y], [s * end, y], s * e < 0 ? 0 : -1.7, 1.7, { tone: 1.35 })
      }
    }
    // The door: from the hub out to its frame, broken by twelve bolts, and light in the seam between them.
    // Its hub, lit in four places in the colour of the dock it is seen from: but for that the lock looks the same from both.
    f.hoop('band', m, D.hub, 0.7, 12, { tone: 1.2 }); f.hoop('band', m, D.rod - 0.7, 0.7, 12, { tone: 1.2 })
    for (let j = 0; j < 8; j++) { const a = (j * 9 - (j % 2 ? 2 : 7)) * STEP, l = (j % 2 ? 4 : 14) * STEP; f.moat(m, D.hub + 0.7 + HUB, HUB, a, a + l, j % 2 ? { deep: 0.2, pitch: 1.18, fin: 0.16, glow: 0.8 } : { deep: 0.6, pitch: 1.6 }) }
    for (let j = 0; j < n; j++) {
      const k = (j + 0.5) * turn, arc = [(k + 1) * STEP, (turn - 2) / 72], o = { h: UP }, c = (r0, r1, e) => [at(r0, k - e), at(r1, k - e), at(r1, k + e), at(r0, k + e)]
      f.run('rod', at(D.rod + 0.05, k), at(D.bolt - 0.1, k), -1.1, 2.2, { tone: 1.0, ...o })
      f.part('jaw', c(D.bolt, D.out, 1), { tone: 1.5, ...o })
      f.full.push({ a: at(D.bolt, k), b: at(D.out, k), w: 2.8 })
      f.hoop('band', m, D.lip, SEAM.r - SEAM.w - D.lip, 1, { tone: 1.2 }, 72, arc)
      f.moat(m, SEAM.r, SEAM.w, arc[0], arc[0] + arc[1] * 2 * Math.PI, { deep: 0.25, pitch: 1.45, fin: 0.2, glow: 1, lamp: 2 })
      f.hoop('band', m, SEAM.r + SEAM.w, D.ring - SEAM.r - SEAM.w, 1, { tone: 1.35 }, 72, arc)
      f.hoop('keel', m, D.ring, 1.3, 1, { tone: 0.9 }, 72, arc)
      yield
    }
    for (const s of [-1, 1]) {
      // Its hinges, one side and the other; and over and under it hatching as long as a lorry.
      for (const y of [-21, -7, 7, 21]) { f.rect('jaw', s * 36.8 - 4.5, y - 2.4, s * 36.8 + 4.5, y + 2.4, { h: UP, tone: 1.1, turn: 0 }); f.fill(s * 36.8 - 4.5, y - 2.4, s * 36.8 + 4.5, y + 2.4) }
      for (const y of [-14, 0, 14]) f.run('rod', [s * 36.8, y - 4.6], [s * 36.8, y + 4.6], -1.2, 2.4, { tone: 0.9 })
      for (const e of [-1, 1]) f.fit('hatch', e * 14.6, s * 34.2, 2.7, 2.7, { tone: 1.1 }) // a man's own way in
      f.run('keel', [-17, s * 38], [17, s * 38], -1.6, 3.2, { tone: 1 })
      this._tape(f.at(-16.8, s * 38, PAPER), f.at(16.8, s * 38, PAPER), f.n, 2.6)
    }
    const cells = [[-W, -OFF + BORE], [-OFF + BORE, -BORE], [-BORE, BORE], [BORE, OFF - BORE], [OFF - BORE, W]]
    for (const [i, [x0, x1]] of cells.entries()) for (const [j, [y0, y1]] of cells.entries()) {
      if ((i === 2 && j === 2) || (i % 4 === 0 && j % 4 === 0)) continue
      const nx = Math.round((x1 - x0) / 12), ny = Math.round((y1 - y0) / 12)
      f.plates([x0, y0], [nx, ny], [(x1 - x0) / nx, (y1 - y0) / ny], undefined, true)
      yield
    }
  }

  /** One wall of a corridor: three rings of lamps, its number, and the ways out. */
  _corridor(face, no, [x, y], k, lamps) {
    const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k], e = BORE - RIM
    const f = face(V(x + c * BORE, y + s * BORE, 0), V(0, 0, -1), V(-s, c, 0), V(-c, -s, 0))
    this._marks(f, marksOn('inside', 0, no, k))
    for (const u of RINGS) {
      for (const q of [-1, 1]) f.run('band', [u, -e], [u, e], q < 0 ? -1.15 : 0.5, 0.65, { tone: 1.15 })
      f.run('keel', [u, -e], [u, e], -0.5, 1.0, { tone: 0.5 })
      for (const v of [-1, 1]) for (const q of [-0.23, 0.23]) lamps.quad([[-0.16, 0.25], [0.16, 0.25], [0.16, 5.1], [-0.16, 5.1]].map(([a, b]) => f.at(u + q + a, v * b, PAPER)), f.n)
    }
    for (const q of [-1, 1]) { f.run('band', [q * FACE, -BORE], [q * FACE, BORE], q < 0 ? -1.1 : 0, 1.1, { tone: 1.35 }); f.run('louvre', [q * 11.7, -e], [q * 11.7, e], -1.05, 2.1, { tone: 1.9 }) } // and by each mouth, what scours whoever comes in
    f.plates([-FACE, -BORE], [4, 2], [FACE / 2, BORE], undefined, true)
  }

  // --------------------------------------------------------------- the docks

  /** What holds a dock up: in cyan's square across, in amber's leaning out from a knuckle. At u, from v0 to v1. */
  _frame(f, u, v0, v1, side) {
    const lean = side ? 5 : 0, at = v => [u + lean * (Math.abs(v) / W - 0.5) * 2, v], bent = side && v0 < 0 && v1 > 0
    if (bent) { const x = at(0)[0]; f.rect('jaw', x - 2.3, -4.6, x + 2.3, 4.6, { h: UP, tone: 1.1, turn: 1 }); f.fill(x - 2.3, -4.6, x + 2.3, 4.6) }
    // Lit for a stretch at its middle, or at the end toward that, in its side's colour.
    for (const [a, b, lit] of bent ? [[v0, -9], [-9, -5.1, 1], [5.1, 9, 1], [9, v1]] : v0 < 0 && v1 > 0 ? [[v0, -4], [-4, 4, 1], [4, v1]] : v0 > 0 ? [[v0, v0 + 5, 1], [v0 + 5, v1]] : [[v0, v1 - 5], [v1 - 5, v1, 1]]) f.trench(at(a), at(b), 0.6, 0.6, lit ? { deep: 0.3, pitch: 1.6, glow: 0.8 } : { deep: 0.9, pitch: 2.1, fin: 0.3 })
    for (const [a, b] of bent ? [[v0, -5.1], [5.1, v1]] : [[v0, v1]]) for (const s of [-1, 1]) f.run('band', at(s < 0 ? b : a), at(s < 0 ? a : b), 0.6, 1.3, { tone: 1.2 })
  }

  /** The wall with the great door in it, and the dock's letter on that. */
  _great(f, side) {
    const [u0, u1, h] = [9, 51, 24]
    for (const s of [-1, 1]) {
      f.run('band', [u0 - 2.2, s * h], [u1 + 2.2, s * h], s < 0 ? -2.2 : 0, 2.2, { tone: 1.3 })
      f.run('band', [s < 0 ? u0 : u1, -h], [s < 0 ? u0 : u1, h], s < 0 ? 0 : -2.2, 2.2, { tone: 1.3 })
    }
    this._marks(f, marksOn('dock', side, W), 0.055) // so big that as bright as the rest it would be a lamp
    if (side) f.trench([30, -h], [30, h], 0.7, 0.7, { deep: 1.1, pitch: 2.0, fin: 0.3 })
    else for (const s of [-1, 1]) for (let i = 0; i < 6; i++) f.rect('shutter', u0 + (i % 2) * 21, s > 0 ? 13 + (i >> 1) * 11 / 3 : -h + (i >> 1) * 11 / 3, u0 + (i % 2 + 1) * 21, s > 0 ? 13 + ((i >> 1) + 1) * 11 / 3 : -h + ((i >> 1) + 1) * 11 / 3, { h: UP, tone: 0.95, turn: 0 })
    if (!side) for (const s of [-1, 1]) f.fill(u0, s > 0 ? 13 : -h, u1, s > 0 ? h : -13)
    f.plates([0, -W], [5, 6], [LONG / 5, 2 * W / 6])
  }

  /** Fuel: lines from the far end up to the lock, and what they are shut off by. */
  _lines(f, side) {
    this._marks(f, marksOn('dock', side, -W))
    for (const v of [-17, 17]) {
      f.run('pipe', [2, v], [58, v], -1.4, 2.8, { tone: 1.6 })
      if (!side) for (const u of [18, 42]) { f.well([u, v + (v < 0 ? 8.5 : -8.5)], 4.2, 3); f.hoop('band', [u, v + (v < 0 ? 8.5 : -8.5)], 4.2, 1.3, 8, { tone: 1.25 }, 40) }
    }
    this._frame(f, 30, -W + RIM, -19, side); this._frame(f, 30, 19, W - RIM, side)
    f.plates([0, -W], [5, 6], [LONG / 5, 2 * W / 6])
  }

  /** The crane's rails, and the clamps a ship is held by. */
  _rails(f, side) {
    this._marks(f, marksOn('dock', side, 0))
    for (const v of [-14, 14]) {
      f.trench([1, v], [LONG - 1, v], 1.3, 1.3, { deep: 1.0, pitch: 2.0, fin: 0.5 })
      for (const s of [-1, 1]) f.run('rod', [1, v], [LONG - 1, v], s < 0 ? -2.9 : 1.3, 1.6, { tone: 1.1 })
    }
    for (const u of [15, 45]) for (const s of [-1, 1]) { f.rect('jaw', u - 2.3, s * 6 - 4.6, u + 2.3, s * 6 + 4.6, { h: UP, tone: 1.0, turn: 1 }); f.fill(u - 2.3, s * 6 - 4.6, u + 2.3, s * 6 + 4.6) }
    f.plates([0, -W], [5, 6], [LONG / 5, 2 * W / 6])
  }

  /** The gantry's ribs, right across. */
  _gantry(f, side) {
    this._marks(f, marksOn('dock', side, 1))
    for (const u of [15, 30, 45]) this._frame(f, u, -W + RIM, W - RIM, side)
    f.plates([0, -W], [5, 6], [LONG / 5, 2 * W / 6])
  }

  _gateWall(f, side) {
    const { normal, color, w, h } = this.doors[side], K = 2, r = normal.clone().negate(), t = V(1, 0, 0), c = r.clone().multiplyScalar(L), [hw, hh] = [w / 2, h / 2], [a, b] = [hw + 0.5 * K, hh + 0.5 * K]
    for (const s of [-1, 1]) {
      f.run('band', [-a, s * b], [a, s * b], s < 0 ? -2.2 : 0, 2.2, { tone: 1.25 }); f.run('band', [s * a, -b - 2.2], [s * a, b + 2.2], s < 0 ? 0 : -2.2, 2.2, { tone: 1.25 })
      if (side) for (const e of [-1, 1]) f.rib([s * (a + 2.6), e * (b + 2.6)], [s * RIB, e * RIB], 0.8, 1.5, { deep: 0.9 })
    }
    if (!side) { f.hoop('band', [0, 0], 27.6, 1.8, 12, { tone: 1.2 }); f.moat([0, 0], 30.1, 0.7, 0, 2 * Math.PI, { deep: 0.9, pitch: 2.1, fin: 0.3 }); f.hoop('band', [0, 0], 30.8, 1.8, 12, { tone: 1.2 }) }
    for (const s of [-1, 1]) {
      f.plates([-W, s < 0 ? -W : b], [6, 2], [2 * W / 6, (W - b) / 2], undefined, true)
      f.plates([s < 0 ? -W : a, -b], [2, 2], [(W - a) / 2, b], undefined, true)
    }
    const pane = this._gate(f.sheet, undefined, (d, x, y) => c.clone().addScaledVector(r, d * K).addScaledVector(t, x * K).setY(y * K), r, t, hw / K, hh / K, color, K, 0.05, true)
    Object.assign(pane.material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
  }

  // --------------------------------------------------------------- the cargo

  /** What a dock is for: pressure vessels in their frames, crates strapped down, and before each gate a block of the lock's own armour. */
  _cargo(face, c, h, i, side) {
    const kind = i ? 1 + i % 2 : 0, w = [1.2, 0.8, 0.6][kind], g = h - w
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const n = axisOf(axis).multiplyScalar(s), u = axis === 0 ? V(0, 0, 1) : V(1, 0, 0), v = axis === 1 ? V(0, 0, 1) : V(0, 1, 0), tone = 0.8 + 0.14 * this.rng()
      const f = face(n.clone().multiplyScalar(h).add(c), u, v, n), slab = (x0, y0, x1, y1, o) => f.rect('slab', x0, y0, x1, y1, { tone, turn: 0, near: [(x1 - x0) / 4, (y1 - y0) / 4], ...o })
      f.edges(h, w, 0.14, 1.05)
      if (kind === 0) { // the guard
        for (const e of [0, 1]) for (const q of [0, 1]) slab(e ? 0 : -g, q ? 0 : -g, e ? g : 0, q ? g : 0)
        if (axis === 2) f.fit('boss', 0, 0, g, g, { tone: 1.1 })
      } else if (kind === 1) { // a vessel: its round ends, and straps round it
        slab(-g, -g, g, g)
        if (axis === 0) { f.hoop('band', [0, 0], g * 0.72, g * 0.22, 8, { tone: 1.3 }); f.hoop('keel', [0, 0], g * 0.64, g * 0.08, 8, { tone: 0.8 }); f.hoop('lap', [0, 0], g * 0.24, g * 0.40, 8, { tone: 1.15, turn: 0 }); f.fit('port', 0, 0, g * 0.3, g * 0.3, { tone: 1.4 }) }
        else for (const x of [-0.5, 0.5]) f.run('band', [x * g, -g], [x * g, g], -0.55, 1.1, { tone: 1.2 })
      } else { // crates, four to a side, a strap each way over them
        for (const e of [0, 1]) for (const q of [0, 1]) slab(e ? 0.5 : -g, q ? 0.5 : -g, e ? g : -0.5, q ? g : -0.5)
        for (const [p, q] of [[[-g, 0], [g, 0]], [[0, -g], [0, -0.5]], [[0, 0.5], [0, g]]]) f.run('keel', p, q, -0.5, 1, { tone: 1.6, h: 0 })
        if (axis === 1) { const z = g * 0.42; this._number(FIRST + i * 2 % NUMBERS, f.at(g / 2 + 0.25, g / 2 + 0.25, PAPER), f.v, f.n, z); f.fill(g / 2 + 0.25 - z, g / 2 + 0.25 - z / 2, g / 2 + 0.25 + z, g / 2 + 0.25 + z / 2) }
      }
      if (kind) for (const e of [-1, 1]) f.fit(FITTINGS[(i + axis) % 4], e * (g - 0.7), -g + 0.7, 0.7, 0.7, { tone })
    }
  }

  /** The inside corners, filled as far as a body cannot get. */
  *_coves(sheet) {
    const { who } = this, put = (a, b, x, y) => { for (const side of [0, 1]) { const t = side ? turned : v => v; cove(sheet, t(a), t(b), t(x), t(y), PARTS, who) } }
    for (const x of [-1, 1]) for (const y of [-1, 1]) { put(V(x * W, y * W, 0), V(x * W, y * W, -L), V(-x, 0, 0), V(0, -y, 0)); yield }
    // The corridors' own edges, but for the one of each that is the dock's; at a mouth you see the end of one, so it is stopped, flush with the lock's face.
    const I = OFF - BORE, edge = (x, y, X, Y) => {
      put(V(x, y, 0), V(x, y, -FACE), X, Y)
      for (const side of [0, 1]) {
        const t = side ? turned : v => v, n = X.clone().add(Y).normalize(), w = X.clone().sub(Y).normalize(), p = (k, d) => t(V(x, y, -FACE).addScaledVector(w, k).addScaledVector(n, d)), pts = [p(0, 0), p(0.52, 0.5), p(0, 0.5), p(-0.52, 0.5)]
        sheet.plain(pts, t(V(0, 0, -1)), () => ({ sec: [0, 0, 0, -1 - ARMOUR], loc: [0, 0, 0, 0] }))
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      edge(x * BORE, y * BORE, V(-x, 0, 0), V(0, -y, 0))
      edge(x * I, y * I, V(x, 0, 0), V(0, y, 0))
      edge(x * I, y * W, V(x, 0, 0), V(0, -y, 0))
      edge(x * W, y * I, V(-x, 0, 0), V(0, y, 0))
      yield
    }
    for (const s of [-1, 1]) {
      put(V(s * W, -W, -L), V(s * W, W, -L), V(-s, 0, 0), V(0, 0, 1)); put(V(-W, s * W, -L), V(W, s * W, -L), V(0, -s, 0), V(0, 0, 1))
      put(V(s * W, -I, -FACE), V(s * W, I, -FACE), V(-s, 0, 0), V(0, 0, -1)); put(V(-I, s * W, -FACE), V(I, s * W, -FACE), V(0, -s, 0), V(0, 0, -1))
      yield
    }
  }

  envAt(p) { return this.probes[p.z < -FACE ? 0 : p.z > FACE ? 2 : 1].env }
}
