import * as THREE from 'three'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { mulberry32 } from './rng.js'
import { Station, Flat, V, PROBE, fieldMaterial, GATE_K } from './station.js'
import { shared } from './station-mat.js'
import { rockMaterial, markMaterial, TUBES } from './quarry-mat.js'
import { quarryArt, LAYER, MARKS } from './quarry-art.js'
import { layout, skyArt, skyObjects, skyLights } from './deep-sky.js'
import { compileEach, fence, reflector, takeUp } from './slices.js'

// DEEP, dressed (the high look, src/gfx.js): a quarry in orbit. The rocks you
// land on are perfect cubes, so what is drawn is what would be: blocks cut out of
// asteroids. Some faces are sawn, some split along a row of drill holes, some
// raw, and every edge is broken. Breaking takes away and never adds: a chip goes
// in from the edge, half a metre at the most, and the flat of a face lies exactly
// where you stand and are shot.
//
// Nothing here moves and there is one sun, so its light is worked out once into
// a light map, the blocks in each other's way (quarry-mat.js says what is in it).
// What the sun does not reach is a deep blue, a shape and no more, and drawn by its edges: the
// nebula's violet, the planet's blue, and the neon a third of the blocks carry.

const PX = 96                       // of the light map, to a face
const COLS = 4                      // blocks across it, six faces each. The last of the last row is no block: the gates' light
const LAMP = 0xd4e6ff
export const SUN_AT = [1.0, 0.0047] // how strong, and how wide (its sine): the shadows' soft edge

// What the blocks are cut from: dark and pale of it, its stain, [stain, grains, half a vein's width in m], the vein.
const STONE = {
  slate:    [0x121826, 0x3a4862, 0x0d1424, [0.45, 0.10, 0], 0],
  ash:      [0x1c2534, 0x586a88, 0x172133, [0.25, 0.35, 0], 0],
  basalt:   [0x080b13, 0x1b2436, 0x05060d, [0.30, 0.20, 0], 0],
  indigo:   [0x131229, 0x343060, 0x0c0b22, [0.60, 0.10, 0], 0],
  graphite: [0x0c111b, 0x28344c, 0x070a12, [0.75, 0.70, 0], 0],
  iced:     [0x111c2d, 0x385072, 0x0c1728, [0.25, 0.20, 0.42], 0x6fa8f4],
  ore:      [0x0f1522, 0x2f3e5e, 0x090e1a, [0.40, 0.45, 0.50], 0x070d1c],
}
const DEAL = ['slate', 'indigo', 'ash', 'iced', 'basalt', 'graphite', 'slate', 'ore', 'ash', 'indigo', 'basalt', 'slate', 'iced', 'graphite', 'ash', 'ore', 'indigo', 'slate', 'basalt']
for (const k in STONE) STONE[k] = STONE[k].map(c => typeof c === 'number' ? new THREE.Color(c) : c)

/** The stone of the k-th pair of blocks: on the low look too (quarry-low.js), so each is the same rock on both. */
export const stoneOf = k => STONE[DEAL[k % DEAL.length]]

/** How much of the lamp you carry the rock gets. */
export const CARRY = 8

/**
 * What lights the quarry, on either look (quarry-low.js has the low one): one cool sun, the planet's blue and the
 * nebula's violet, the open sky, the gates (uGateAt: how far off they are), and the lamp you carry.
 */
export function skyLight({ sun, planet }, nebula) {
  const v = value => ({ value })
  return {
    uCarry: v(new THREE.Vector4()), uLamp: v(new THREE.Color(LAMP).lerp(new THREE.Color(0xffffff), 0.3)), uFade: v(new THREE.Vector2(140, 700)),
    uSun: v(sun), uSunColor: v(new THREE.Color(0.74, 0.88, 1.08).multiplyScalar(1.9)),
    uPlanetDir: v(planet), uPlanetColor: v(new THREE.Color(0.16, 0.36, 0.95).multiplyScalar(0.55)),
    uNebulaDir: v(nebula), uNebulaColor: v(new THREE.Color(0.52, 0.22, 0.95).multiplyScalar(0.55)),
    uAmbient: v(new THREE.Color(0.36, 0.47, 0.74)),
    uGateA: v(new THREE.Color(CYAN).multiplyScalar(3.0)), uGateB: v(new THREE.Color(AMBER).multiplyScalar(2.25)), uGateAt: v(0),
  }
}

export const axisOf = i => V(0, 0, 0).setComponent(i, 1)
const across = axis => [axis === 0 ? V(0, 0, 1) : V(1, 0, 0), axis === 1 ? V(0, 0, 1) : V(0, 1, 0)] // a face's two sides, as the shader has them

/** Triangles, each with what quarry-mat.js reads at a corner. */
class Cut {
  constructor() { this.pos = []; this.nrm = []; this.face = [] }
  tri(a, b, c, out, face) {
    const n = b.clone().sub(a).cross(c.clone().sub(a))
    if (n.lengthSq() < 1e-12) return
    if (n.dot(out) < 0) { [b, c] = [c, b]; n.negate() }
    n.normalize()
    for (const p of [a, b, c]) { this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x * 127, n.y * 127, n.z * 127, 0); this.face.push(...face) }
  }
  quad(p, out, face) { this.tri(p[0], p[1], p[2], out, face); this.tri(p[0], p[2], p[3], out, face) }
  /** A box: middle, three axes, half sizes; `skip`: the side that is against something. */
  box(c, ax, h, face, skip) {
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
      if (skip && skip[0] === i && skip[1] === s) continue
      const u = ax[(i + 1) % 3], v = ax[(i + 2) % 3], n = ax[i].clone().multiplyScalar(s)
      const at = (a, b) => c.clone().addScaledVector(n, h[i]).addScaledVector(u, a * h[(i + 1) % 3]).addScaledVector(v, b * h[(i + 2) % 3])
      this.quad([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], n, face)
    }
  }
  /** A box square to the axes with its edges taken off, `b` of them (`bz` along z): each side told which way it faces. */
  bevelled(c, h, b, [, layer, lie, w]) {
    const at = (x, y, z, i) => c.clone().add(V(...[x, y, z].map((s, j) => s * (h[j] - (j === i ? 0 : b[j])))))
    const S = [1, -1]
    for (const x of S) for (const y of S) for (const z of S) this.tri(at(x, y, z, 0), at(x, y, z, 1), at(x, y, z, 2), V(x, y, z), [x > 0 ? 1 : 0, layer, lie, w])
    for (let i = 0; i < 3; i++) for (const s of S) {
      const j = (i + 1) % 3, k = (i + 2) % 3, p = (a, b_, f) => { const q = [0, 0, 0]; q[i] = s; q[j] = a; q[k] = b_; return at(...q, f) }
      const out = axisOf(i).multiplyScalar(s)
      this.quad([p(-1, -1, i), p(1, -1, i), p(1, 1, i), p(-1, 1, i)], out, [i * 2 + (s > 0 ? 1 : 0), layer, lie, w])
      for (const a of S) this.quad([p(a, -1, i), p(a, 1, i), p(a, 1, j), p(a, -1, j)], out.clone().addScaledVector(axisOf(j), a), [i * 2 + (s > 0 ? 1 : 0), layer, lie, w])
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    const n = new THREE.BufferAttribute(new Int8Array(this.nrm), 4, true)
    g.setAttribute('normal', n)
    g.setAttribute('aFace', new THREE.BufferAttribute(new Uint8Array(this.face), 4))
    return g
  }
}

export class Quarry extends Station {
  /** `rows`: of the light map, two or more, and even. */
  constructor(world, sky, rows = 10) {
    super(world, null, { haze: [[0.011, 0.015, 0.024], [0.011, 0.015, 0.024]] })
    this.sky = layout(sky.planet, sky.sun)
    this.nebula = sky.nebula
    this.heaven = null    // the sky, once it is painted: the scene's background (main.js applySky)
    this.shapes = []      // the pairs' blocks
    this.blocks = world.blocks // { c, h, q }, which World adds to
    this.rows = rows
    this.wiring = mulberry32(0xd33b) // the neon's own stream, so that it moves nothing else
    this.numbers = { pos: [], nrm: [], uv: [], lit: [] }
    const v = value => ({ value })
    this.light = {
      uLit: v(null), uA: v(null), uB: v(null), uGrain: v(null), uMarks: v(null),
      uMap: v(new THREE.Vector4(1 / (COLS * 6), 1 / rows, (PX - 1) / PX, 0)),
      ...skyLight(this.sky, sky.nebula),
    }
    const c = () => v(new THREE.Color())
    this.own = { uHalf: v(1), uSeed: v(0), uChart: v(new THREE.Vector2()), uDark: c(), uPale: c(), uStain: c(), uVeinColor: c(), uGlow: c(), uNeon: c(), uTubes: v(0), uTubeA: v(_tubes), uTubeB: v(_tubes), uVein: v(new THREE.Vector4()), uMix: v(new THREE.Vector3()) }
    this.rock = rockMaterial(this.light, this.own)
    Object.assign(this.wears, { uPlanetAt: this.sky.planet, uNebulaAt: sky.nebula })
    this.tubes = []       // the neon, for what it puts on a body (World.shade)
  }

  /** A mesh in the quarry's one material, with a block's numbers put in as it is drawn. */
  _mesh(geo, set) {
    const m = new THREE.Mesh(geo, this.rock), { own, rock } = this
    m.onBeforeRender = () => {
      for (const k in set) { const u = own[k]; if (u.value.copy) u.value.copy(set[k]); else u.value = set[k] }
      rock.uniformsNeedUpdate = true
    }
    return m
  }

  // ---------------------------------------------------------------- the blocks

  /** `mesh` is the cube the game collides with, `h` its half side, `turn` how it lies. A twin is the same block. */
  stone(mesh, h, turn) {
    turn ??= new THREE.Quaternion()
    const no = this.blocks.length
    const { geo, set, marks, tubes } = this.shapes[no >> 1] ??= this._cut(h, no >> 1), chart = new THREE.Vector2(no % COLS * 6, no / COLS | 0)
    // Its neon is the colour of the gate on its half of the field, so a twin's is the other's.
    const neon = new THREE.Color(mesh.position.z < 0 ? CYAN : AMBER), end = e => Array.from({ length: TUBES }, (_, i) => tubes[i] ? tubes[i][e].clone().applyQuaternion(turn).add(mesh.position) : _tubes[i])
    const look = this._mesh(geo, { ...set, uChart: chart, uNeon: neon, uTubes: tubes.length, uTubeA: end(0), uTubeB: end(1) })
    look.quaternion.copy(turn)
    mesh.add(look)
    for (const [a, b, n] of tubes) this.tubes.push({ a: a.clone().applyQuaternion(turn).add(mesh.position), b: b.clone().applyQuaternion(turn).add(mesh.position), n: n.clone().applyQuaternion(turn), color: neon })
    for (const { f, u, w, s } of marks) this._stencil(no, mesh.position, turn, h, chart, f, u, w, s)
  }

  /** What a stone looks like on this map. */
  cutFrom(stone) { return stone }

  /** One pair's block: its stone, its faces, its broken edges and what is bolted to it. */
  _cut(h, k) {
    const rng = this.rng, cut = new Cut(), [dark, pale, stain, mix, vein] = this.cutFrom(stoneOf(k))
    // Two or three faces sawn, one or two drilled, the rest split. Opposite faces off one saw.
    const how = [0, 0, 0, 0, 0, 0], saw = rng() * 3 | 0, drill = (saw + 1 + (rng() * 2 | 0)) % 3
    how[saw * 2] = how[saw * 2 + 1] = LAYER.sawn
    how[drill * 2 + (rng() < 0.5 ? 1 : 0)] = LAYER.drilled
    if (rng() < 0.35) how[(3 - saw - drill) * 2] = rng() < 0.5 ? LAYER.sawn : LAYER.drilled
    const lie = how.map(() => (rng() * 8 | 0))
    const face = (f, layer = how[f], w = 0) => [f, layer, lie[f], w]
    const normal = f => axisOf(f >> 1).multiplyScalar(f & 1 ? 1 : -1)

    // How far each corner is gone, and then each edge: a line of wear, and bites out of it.
    const big = Math.min(1, h / 6), corner = {}
    for (const key of ['000', '001', '010', '011', '100', '101', '110', '111']) corner[key] = [0, 1, 2].map(() => (0.16 + 0.50 * rng() ** 1.4) * (0.6 + 0.5 * big))
    const at = (c, i) => corner[c][i]
    const rows = {}, ends = {}, M = 3
    for (let c = 0; c < 3; c++) for (const sa of [0, 1]) for (const sb of [0, 1]) {
      const [a, b] = [0, 1, 2].filter(i => i !== c), fa = a * 2 + sa, fb = b * 2 + sb
      const A = axisOf(a).multiplyScalar(sa ? 1 : -1), B = axisOf(b).multiplyScalar(sb ? 1 : -1), C = axisOf(c)
      const key = s => { const q = [0, 0, 0]; q[a] = sa; q[b] = sb; q[c] = s; return q.join('') }
      const [c0, c1] = [key(0), key(1)], raw = 0.55 + 0.45 * ((how[fa] !== LAYER.sawn) + (how[fb] !== LAYER.sawn)) // a sawn edge keeps its line better
      const N = Math.round(2 * h / 0.26), bites = []
      for (let i = 0, n = Math.round(h * (0.8 + 0.7 * rng()) * raw) + 1; i < n; i++) {
        const wide = 0.18 + 1.25 * rng() ** 2.2, deep = Math.min(0.60, wide * (0.32 + 0.40 * rng())) * (0.7 + 0.5 * big)
        bites.push({ s: (rng() * 2 - 1) * h, wide, a: deep * (0.55 + 0.9 * rng()), b: deep * (0.55 + 0.9 * rng()), hollow: rng() * 0.5 - 0.32 })
      }
      const ph = [rng() * 9, rng() * 9, rng() * 9, rng() * 9]
      const line = []
      for (let i = 0; i <= N; i++) {
        const s = (i / N * 2 - 1) * h + (i && i < N ? (rng() - 0.5) * 0.16 : 0)
        const wear = (0.045 + 0.05 * raw) * (1 + 0.6 * Math.sin(s * 1.7 + ph[0]) * Math.sin(s * 0.6 + ph[1]))
        let la = wear * (0.7 + 0.8 * rng()), lb = wear * (0.7 + 0.8 * rng()), hollow = 0.12
        for (const t of bites) {
          const x = Math.abs(s - t.s) / t.wide
          if (x >= 1) continue
          const e = Math.sqrt(1 - x * x) * (0.82 + 0.36 * rng())
          if (t.a * e > la) { la = t.a * e; hollow = t.hollow }
          lb = Math.max(lb, t.b * e)
        }
        // A corner's bite runs a little way along each edge into it.
        for (const [q, d] of [[c0, h + s], [c1, h - s]]) {
          const f = Math.max(0, 1 - d / 0.9) ** 1.5
          la = Math.max(la, at(q, b) * f * (i && i < N ? 0.8 + 0.4 * rng() : 1)); lb = Math.max(lb, at(q, a) * f * (i && i < N ? 0.8 + 0.4 * rng() : 1))
        }
        if (i === 0) { la = at(c0, b); lb = at(c0, a) }
        if (i === N) { la = at(c1, b); lb = at(c1, a) }
        line.push([s, Math.min(la, 0.72), Math.min(lb, 0.72), hollow])
      }
      // Each end stops short by as much as the corner takes from this side of it.
      const e0 = at(c0, c), e1 = at(c1, c), grid = []
      for (const [i, [s, la, lb, hollow]] of line.entries()) {
        const z = -h + e0 + (s + h) / (2 * h) * (2 * h - e0 - e1), pts = []
        for (let j = 0; j <= M; j++) {
          const t = j / M, jig = j && j < M ? 1 : 0, span = Math.min(la, lb)
          const out = (hollow * 4 * t * (1 - t) + jig * (rng() - 0.5) * 0.22) * span
          pts.push(C.clone().multiplyScalar(z + jig * (i && i < N ? (rng() - 0.5) * 0.12 : 0)).addScaledVector(A, h - lb * t + out * 0.7).addScaledVector(B, h - la * (1 - t) + out * 0.7))
        }
        // Row 0 is on A's face, `la` in from the edge; row M on B's.
        grid.push(pts)
      }
      const out = A.clone().add(B)
      for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
        const f = j < M / 2 ? fa : fb, [p, q, r, s] = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]], what = face(f, LAYER.raw, Math.min(255, 90 + 420 * Math.max(line[i][1], line[i][2])))
        if ((i + j) % 2) { cut.tri(p, q, r, out, what); cut.tri(p, r, s, out, what) } else { cut.tri(p, q, s, out, what); cut.tri(q, r, s, out, what) }
      }
      ;(rows[fa] ??= []).push(grid.map(g => g[0]))
      ;(rows[fb] ??= []).push(grid.map(g => g[M]))
      ;(ends[c0] ??= []).push([fa, grid[0]]); (ends[c1] ??= []).push([fa, grid[N]])
    }
    // A corner: what the three edges leave open there.
    for (const q in ends) {
      const out = V(...[...q].map(x => x === '1' ? 1 : -1)), all = ends[q].flatMap(([, p]) => p), mid = all.reduce((m, p) => m.add(p), V(0, 0, 0)).divideScalar(all.length).addScaledVector(out, 0.012)
      for (const [f, p] of ends[q]) for (let j = 0; j < M; j++) cut.tri(p[j], p[j + 1], mid, out, face(f, LAYER.raw, 230))
    }
    // The flats: from the middle of each face out to its broken outline.
    for (let f = 0; f < 6; f++) {
      const n = normal(f), mid = n.clone().multiplyScalar(h)
      for (const l of rows[f]) for (let i = 0; i + 1 < l.length; i++) cut.tri(mid, l[i], l[i + 1], n, face(f))
    }
    const { marks, tubes } = this._fittings(cut, h, k, how, normal)
    const tilt = V(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize()
    return {
      geo: cut.geometry(), marks, tubes,
      set: { uHalf: h, uSeed: k * 0.137 + 0.05, uDark: dark, uPale: pale, uStain: stain, uMix: V(...mix), uVeinColor: vein || dark, uVein: new THREE.Vector4(tilt.x, tilt.y, tilt.z, (rng() - 0.5) * h * 0.7), uGlow: new THREE.Color(0) },
    }
  }

  /** What the crew has left on a block: a strap, an anchor, bolts, a lamp, its number, and on a third of them neon. Few, and 5 cm proud at the most. `tubes`: what the neon shines from, end to end, and which way its face looks. */
  _fittings(cut, h, k, how, normal) {
    const rng = this.rng, frame = f => { const [u, w] = across(f >> 1); return { n: normal(f), u, w } }
    const steel = (f, paint = false) => [f, paint ? 5 : LAYER.steel, rng() * 8 | 0, 0]
    const on = (f, u, w, d = 0) => { const q = frame(f); return q.n.clone().multiplyScalar(h + d).addScaledVector(q.u, u).addScaledVector(q.w, w) }
    // A plate against the rock, `t` thick.
    const plate = (f, u, w, a, b, t, paint, up = 0) => { const q = frame(f); cut.box(on(f, u, w, up + t / 2), [q.n, q.u, q.w], [t / 2, a, b], steel(f, paint), [0, -1]) }
    const bolt = (f, u, w, s = 0.05) => { const q = frame(f), r = Math.SQRT1_2; cut.box(on(f, u, w, 0.034), [q.n, q.u.clone().multiplyScalar(r).addScaledVector(q.w, r), q.w.clone().multiplyScalar(r).addScaledVector(q.u, -r)], [0.014, s, s], steel(f), [0, -1]) }
    const sawn = how.findIndex(x => x === LAYER.sawn), marks = [], tubes = []
    // Lit glass, a to each side of u and b of w, let in between what stands `up` high round it.
    const glass = (f, u, w, a, b, up) => { const q = frame(f); cut.box(on(f, u, w, up), [q.n, q.u, q.w], [0.003, a, b], [f, 6, 0, 0], [0, -1]) }
    const shines = (f, from, to) => tubes.push([on(f, ...from, 0.30), on(f, ...to, 0.30), normal(f)])

    if (k % 5 === 1 && h > 3.4) { // a strap round it, with a shoe over each edge it crosses and a tube let into it between them
      const c = (sawn >> 1), [a, b] = [0, 1, 2].filter(i => i !== c), s = (0.35 + 0.2 * rng()) * h * (rng() < 0.5 ? 1 : -1)
      for (const [x, y] of [[a, b], [b, a]]) for (const e of [0, 1]) {
        const f = x * 2 + e, q = frame(f), long = q.u.getComponent(y) ? [h + 0.02, 0.17] : [0.17, h + 0.02], uw = q.u.getComponent(y) ? [0, s] : [s, 0]
        plate(f, ...uw, ...long, 0.022)
        const run = q.u.getComponent(y) ? (d, a, b) => [0, s + d, a, b] : (d, a, b) => [s + d, 0, b, a], reach = h - 1.0
        for (const d of [-0.215, 0.215]) plate(f, ...run(d, reach + 0.12, 0.085), 0.046)
        glass(f, ...run(0, reach, 0.085), 0.030)
        shines(f, ...[-reach, reach].map(t => q.u.getComponent(y) ? [t, s] : [s, t]))
        for (const g of [-1, 1]) {
          const mid = g * (h - 0.40), size = q.u.getComponent(y) ? [0.45, 0.27] : [0.27, 0.45], o = q.u.getComponent(y) ? [mid, s] : [s, mid]
          plate(f, ...o, ...size, 0.045)
          for (const m of [-1, 1]) q.u.getComponent(y) ? bolt(f, mid - g * 0.25, s + m * 0.19) : bolt(f, s + m * 0.19, mid - g * 0.25)
        }
      }
    }
    if (k % 4 === 0) { // an anchor: what a tug takes hold of
      const f = sawn ^ 1, [u, w] = [(rng() - 0.5) * h * 0.7, (rng() - 0.5) * h * 0.7], r = Math.min(1.1, h * 0.24)
      plate(f, u, w, r, r, 0.02, true)
      plate(f, u, w, r * 0.62, r * 0.62, 0.02, false, 0.02)
      plate(f, u, w, r * 0.5, r * 0.10, 0.012, false, 0.038)
      for (const a of [-1, 1]) for (const b of [-1, 1]) bolt(f, u + a * r * 0.8, w + b * r * 0.8, 0.07)
    }
    if (k % 5 === 3) { // a lit column on two faces across from each other: a dark socket, and panes in it
      const wire = this.wiring, a = (wire() * 3 | 0) * 2, up = wire() < 0.5, side = (wire() - 0.5) * h * 0.8, n = Math.max(3, Math.round(h * 0.8)), pane = 0.40, L = n * (pane + 0.05) + 0.12
      for (const f of [a, a + 1]) {
        const run = up ? (t, a, b, d = 0) => [side + d, t, b, a] : (t, a, b, d = 0) => [t, side + d, a, b]
        plate(f, ...run(0, L, 0.32), 0.018)
        for (const d of [-0.26, 0.26]) plate(f, ...run(0, L + 0.06, 0.06, d), 0.046)
        for (const t of [-1, 1]) { plate(f, ...run(t * (L + 0.10), 0.12, 0.38), 0.046); bolt(f, ...run(t * (L + 0.10), 0, 0, 0.24).slice(0, 2)); bolt(f, ...run(t * (L + 0.10), 0, 0, -0.24).slice(0, 2)) }
        for (let i = 0; i < n; i++) glass(f, ...run((2 * i + 1 - n) * (pane + 0.05), pane, 0.13), 0.028)
        shines(f, run(-L, 0, 0).slice(0, 2), run(L, 0, 0).slice(0, 2))
      }
    }
    if (k % 3 === 2) { // rock bolts, a short row across a split face
      const f = how.findIndex(x => x !== LAYER.sawn), n = 3, w = (rng() - 0.5) * h
      for (let i = 0; i < n; i++) { const u = (i - 1) * h * 0.5; plate(f, u, w, 0.20, 0.20, 0.022); bolt(f, u, w, 0.075) }
    }
    if (k % 4 === 2) { // a marker lamp, near a corner
      const f = sawn, u = (rng() < 0.5 ? -1 : 1) * (h - 1.0), w = (rng() < 0.5 ? -1 : 1) * (h - 1.0), q = frame(f)
      plate(f, u, w, 0.20, 0.12, 0.045)
      cut.box(on(f, u, w, 0.049), [q.n, q.u, q.w], [0.003, 0.12, 0.05], [f, 4, 0, 0], [0, -1])
    }
    if (k % 2 === 0 || h > 6) marks.push({ f: sawn, u: -0.42 * h * (rng() < 0.5 ? 1 : -1), w: 0.42 * h, s: Math.min(2.4, h * 0.42) })
    return { marks, tubes }
  }

  /** Block number `no`, s metres tall, on its face f. */
  _stencil(no, at, turn, h, chart, f, u, w, s) {
    const n = axisOf(f >> 1).multiplyScalar(f & 1 ? 1 : -1), [U, B] = across(f >> 1), right = B.clone().cross(n), { cols, rows } = MARKS, o = this.numbers, wn = n.clone().applyQuaternion(turn)
    const x = no % cols, y = no / cols | 0, c = n.clone().multiplyScalar(h + 0.008).addScaledVector(U, u).addScaledVector(B, w)
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [c.clone().addScaledVector(right, a * s).addScaledVector(B, b * s / 2), [(x + (a + 1) / 2) / cols, 1 - (y + (1 - b) / 2) / rows]])
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [p, uv] = pts[i], q = p.clone().applyQuaternion(turn).add(at), f_ = t => (THREE.MathUtils.clamp(t / h, -1, 1) * 0.5 * (PX - 1) / PX + 0.5)
      o.pos.push(q.x, q.y, q.z); o.nrm.push(wn.x, wn.y, wn.z); o.uv.push(...uv)
      o.lit.push((chart.x + f + f_(p.dot(U))) / (COLS * 6), (chart.y + f_(p.dot(B))) / this.rows)
    }
  }

  // ----------------------------------------------------------------- the gates

  /** World._gates' two, where they were and as big, but built: a frame you could dock with, a lit border let into it, a sheet of light. */
  *gates(gates) {
    const { w: W, h: H } = this.gate = gates[0] // both are one size
    this.light.uGateAt.value = Math.abs(gates[0].pos.z)
    const cut = new Cut(), z = V(0, 0, 1), lit = new Flat(), rng = this.rng
    const box = (cx, cy, cz, a, b, c, w = 0, kind = LAYER.steel, cut_ = 0.08) => cut.bevelled(V(cx, cy, cz), [a, b, c], Array.isArray(cut_) ? cut_ : [cut_, cut_, cut_], [5, kind, rng() * 4 << 1, w])
    const hw = W / 2, hh = H / 2, D = -1.5 // the frame's middle, behind the gate's own plane
    for (const s of [-1, 1]) {
      // The outer beam, a slimmer one inside it, the border let in between them, and the ribs across all three.
      box(0, s * (hh + 0.75), D, hw + 0.4, 0.45, 1.25, 20, 3, 0.16); box(0, s * (hh - 0.95), D, hw - 0.7, 0.25, 0.9, 150)
      box(s * (hw + 0.75), 0, D, 0.45, hh + 0.4, 1.25, 20, 3, 0.16); box(s * (hw - 0.95), 0, D, 0.25, hh - 0.7, 0.9, 150)
      box(0, s * hh, D - 0.5, hw + 0.4, 0.72, 0.5, 200); box(s * hw, 0, D - 0.5, 0.72, hh + 0.4, 0.5, 200)
      for (let i = -3; i <= 3; i++) box(i * hw / 3.5, s * (hh - 0.02), D + 0.15, 0.17, 1.10, 1.25, 60, 3, 0.05)
      for (let i = -2; i <= 2; i++) box(s * (hw - 0.02), i * hh / 2.5, D + 0.15, 1.10, 0.17, 1.25, 60, 3, 0.05)
      // A conduit run along the outside, clamped.
      box(0, s * (hh + 1.36), D + 0.45, hw - 1.6, 0.11, 0.11, 0, 3, 0.04); box(0, s * (hh + 1.36), D - 0.1, hw - 1.6, 0.16, 0.16, 0, 3, 0.06)
      for (let i = -4; i <= 4; i++) box(i * hw / 5, s * (hh + 1.34), D + 0.15, 0.13, 0.26, 0.62, 0, 3, 0.05)
      for (const t of [-1, 1]) { // its corners: a cut-cornered housing, its cover, and a thruster out of each side
        const X = s * (hw + 0.30), Y = t * (hh + 0.30)
        box(X, Y, D, 1.70, 1.70, 1.55, 14, 3, [0.62, 0.62, 0.14])
        box(X, Y, D + 1.58, 1.10, 1.10, 0.10, 14, 3, [0.42, 0.42, 0.05]); box(X, Y, D + 1.70, 0.26, 0.26, 0.06, 0, 6, [0.11, 0.11, 0.03])
        for (const [a, b] of [[1, 0], [0, 1]]) {
          const o = d => [X + a * s * d, Y + b * t * d]
          box(...o(1.75), D, a ? 0.25 : 0.62, b ? 0.25 : 0.62, 0.70, 0, 3, 0.12); box(...o(2.05), D, a ? 0.18 : 0.36, b ? 0.18 : 0.36, 0.42, 0, 3, [a ? 0.03 : 0.16, b ? 0.03 : 0.16, 0.18])
        }
      }
      // Trim: a thin line down the front of the outer beam, and one down its outside.
      for (const [a, b] of [[0.07, 0], [0, 0.07]]) {
        const line = (c, u, half) => lit.quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => c.clone().addScaledVector(u, i * half).add(V(a * j, a ? 0 : b * j, 0))), z)
        a ? line(V(s * (hw + 0.75), 0, D + 1.262), V(0, 1, 0), hh - 1.7) : line(V(0, s * (hh + 0.75), D + 1.262), V(1, 0, 0), hw - 1.7)
      }
      // The border: a strip each side, broken where a rib crosses it.
      const strip = (from, to, along) => {
        const p = (a, b) => along ? V(a, s * hh + b, D + 0.35) : V(s * hw + b, a, D + 0.35)
        lit.quad([p(from, -0.42), p(to, -0.42), p(to, 0.42), p(from, 0.42)], z)
      }
      for (let i = -3; i < 3; i++) strip(i * hw / 3.5 + 0.28, (i + 1) * hw / 3.5 - 0.28, true)
      for (let i = -2; i < 2; i++) strip(i * hh / 2.5 + 0.28, (i + 1) * hh / 2.5 - 0.28, false)
    }
    const geo = cut.geometry(), border = lit.geometry(), sheet = new THREE.PlaneGeometry(W - 2.2, H - 2.2)
    for (const { pos, normal, color } of gates) {
      const g = new THREE.Group(), field = new THREE.Mesh(sheet, fieldMaterial(color, (W - 2.2) / GATE_K.deep, (H - 2.2) / GATE_K.deep, { through: true }))
      g.position.copy(pos)
      g.quaternion.setFromUnitVectors(z, normal)
      field.position.z = D
      const lamp = new THREE.PointLight(color, 1400, 300, 2) // for what is not the quarry's: guns
      lamp.position.z = 30
      g.add(this._mesh(geo, {
        uHalf: 1e4, uSeed: 0, uChart: new THREE.Vector2((COLS - 1) * 6, this.rows - 1), uMix: V(0, 0, 0), uVein: new THREE.Vector4(), uGlow: new THREE.Color(color).multiplyScalar(3.0), uNeon: new THREE.Color(color), uTubes: 0,
        uDark: _none, uPale: _none, uStain: _none, uVeinColor: _none,
      }), new THREE.Mesh(border, neonMaterial(color)), field, lamp)
      this.scene.add(g)
    }
    yield
    this._dust()
    this.up = skyObjects(this.sky, { uPicture: this.uPicture = { value: null }, uSize: this.uStar = { value: 1 } })
    this.scene.add(...this.up)
  }

  // ----------------------------------------------------------------- the light

  /**
   * The light map: a texel a point on a face, and in it how much of the sun, of
   * cyan's gate, of amber's and of the open sky it can see. Two rows of blocks a
   * piece. The gates are square-rooted: eight bits then go where they are faint.
   */
  *_lightMap(renderer) {
    const { w: W, h: H } = this.gate, ROWS = this.rows, beams = this.world.beams
    const n = this.blocks.length, pos = [], at = [], nrm = [], who = []
    for (let i = 0; i < COLS * ROWS; i++) for (let f = 0; f < 6; f++) {
      const b = this.blocks[i], [U, W_] = across(f >> 1), N = axisOf(f >> 1).multiplyScalar(f & 1 ? 1 : -1), out = PX / (PX - 1)
      for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        pos.push((i % COLS * 6 + f + x) / (COLS * 6) * 2 - 1, ((i / COLS | 0) + y) / ROWS * 2 - 1, 0)
        const p = b ? N.clone().multiplyScalar(b.h).addScaledVector(U, (2 * x - 1) * out * b.h).addScaledVector(W_, (2 * y - 1) * out * b.h).applyQuaternion(b.q).add(b.c) : N, w = b ? N.clone().applyQuaternion(b.q) : N
        at.push(p.x, p.y, p.z); nrm.push(w.x, w.y, w.z); who.push(b ? i : -1)
      }
    }
    const geo = new THREE.BufferGeometry()
    for (const [name, a, k] of [['position', pos, 3], ['at', at, 3], ['normal', nrm, 3], ['who', who, 1]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
    const { sun } = this.sky, t1 = V(0, 1, 0).cross(sun).normalize(), t2 = sun.clone().cross(t1)
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, side: THREE.DoubleSide,
      uniforms: {
        uBox: { value: this.blocks.map(b => new THREE.Vector4(b.c.x, b.c.y, b.c.z, b.h)) }, uTurn: { value: this.blocks.map(b => new THREE.Vector4(-b.q.x, -b.q.y, -b.q.z, b.q.w)) },
        uSun: { value: sun }, uT1: { value: t1 }, uT2: { value: t2 }, uGateAt: { value: this.light.uGateAt.value - 1.5 },
        ...beams.length && { uBeam: { value: beams.map(b => b.c) }, uBeamH: { value: beams.map(b => b.h) } },
      },
      vertexShader: 'in vec3 at; in float who; out vec3 vP; flat out vec3 vN; flat out float vI; void main() { vP = at; vN = normal; vI = who; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        in vec3 vP; flat in vec3 vN; flat in float vI; out vec4 o;
        uniform vec4 uBox[${n}], uTurn[${n}]; uniform vec3 uSun, uT1, uT2; uniform float uGateAt;
        ${beams.length ? `uniform vec3 uBeam[${beams.length}], uBeamH[${beams.length}];` : ''}
        vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        // Does anything but the block it is on stand between here and there?
        float clear(vec3 to) {
          float l2 = dot(to, to);
          for (int i = 0; i < ${n}; i++) {
            if (float(i) == vI) continue;
            vec3 c = uBox[i].xyz - vP; float h = uBox[i].w, k = clamp(dot(c, to) / l2, 0.0, 1.0); vec3 near = c - to * k;
            if (dot(near, near) > 3.0 * h * h) continue;
            vec3 p = turn(uTurn[i], -c), inv = 1.0 / (turn(uTurn[i], to) + vec3(1e-6));
            vec3 a = (-h - p) * inv, b = (h - p) * inv, lo = min(a, b), hi = max(a, b);
            float n = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
            if (f > max(n, 0.0) && n < 1.0) return 0.0;
          }${beams.length ? `
          vec3 inv = 1.0 / (to + vec3(1e-6));
          for (int i = 0; i < ${beams.length}; i++) {
            vec3 p = vP - uBeam[i], a = (-uBeamH[i] - p) * inv, b = (uBeamH[i] - p) * inv, lo = min(a, b), hi = max(a, b);
            float n = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
            if (f > max(n, 0.0) && n < 1.0) return 0.0;
          }` : ''}
          return 1.0;
        }
        float gate(float z) {
          float e = 0.0;
          for (int i = 0; i < 6; i++) {
            vec3 to = vec3((float(i % 3) - 1.0) * ${(W / 3).toFixed(3)}, (float(i / 3) - 0.5) * ${(H / 2).toFixed(3)}, z) - vP;
            float d2 = dot(to, to), l = sqrt(d2), s = dot(vN, to) / l, g = to.z * sign(z) / l;
            if (s > 0.0 && g > 0.0) e += s * g * ${(W * H / 6 / Math.PI).toFixed(4)} / (d2 + 8.0) * clear(to);
          }
          return sqrt(clamp(e, 0.0, 1.0));
        }
        void main() {
          if (vI < -0.5) { o = vec4(1.0, 0.0, 0.0, 1.0); return; }
          float s = 0.0;
          for (int i = 0; i < 16; i++) {
            float r = sqrt((float(i) + 0.5) / 16.0) * ${SUN_AT[1]}, a = float(i) * 2.39996;
            s += clear((uSun + uT1 * r * cos(a) + uT2 * r * sin(a)) * 400.0);
          }
          float open = 0.0;
          for (int i = 0; i < ${n}; i++) {
            if (float(i) == vI) continue;
            vec3 c = uBox[i].xyz - vP; float d2 = dot(c, c), h = uBox[i].w;
            open += clamp(dot(vN, c) / sqrt(d2) + 0.25, 0.0, 1.0) * min(h * h * 1.5 / d2, 1.0);
          }
          o = vec4(s / 16.0, gate(-uGateAt), gate(uGateAt), exp(-open * 1.5));
        }`,
    })
    const mesh = new THREE.Mesh(geo, mat), cam = new THREE.Camera()
    mesh.frustumCulled = false
    const map = new THREE.WebGLRenderTarget(COLS * 6 * PX, ROWS * PX, { depthBuffer: false })
    this.targets.push(map)
    try {
      renderer.setRenderTarget(map)
      renderer.compile(mesh, cam)
      yield* takeUp(renderer)
      map.scissorTest = true
      for (let r = 0; r < ROWS; r += 2) {
        map.scissor.set(0, r * PX, COLS * 6 * PX, 2 * PX)
        geo.setDrawRange(r * COLS * 36, 2 * COLS * 36)
        renderer.setRenderTarget(map)
        renderer.render(mesh, cam)
        yield fence(renderer)
      }
      return map.texture
    } finally { geo.dispose(); mat.dispose() }
  }

  /** Every block is in (World.build): what could not be made before. */
  *close() {
    const o = this.numbers, marks = new THREE.BufferGeometry()
    for (const [name, a, k] of [['position', o.pos, 3], ['normal', o.nrm, 3], ['uv', o.uv, 2], ['aLit', o.lit, 2]]) marks.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
    this.scene.add(new THREE.Mesh(marks, markMaterial(this.light)))
    this.numbers = this.shapes = null
  }

  /** What else a map of its own has painted: a generator to a part, that stops first when it has asked for its programs. */
  _parts() { return [] }

  /** As Station.bake: programs, then what is painted, then the reflection, which here is the sky alone. */
  *bake(renderer) {
    // As big as the other dressed maps' are: the size is part of every suit's and gun's program.
    const size = PROBE, any = new THREE.WebGLRenderTarget(3 * size, 4 * size, { type: THREE.HalfFloatType, depthBuffer: false })
    const pmrem = reflector(renderer, size, any)
    const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.1, 300, cube), alone = new THREE.Scene(), lights = skyLights(this.sky, this.nebula)
    // Each stops first when it has asked for its programs: so all of them are asked
    // for before any is waited on, and the driver builds them side by side.
    const parts = [this._lightMap(renderer), quarryArt(renderer, this.targets), skyArt(renderer, this.targets, this.sky, this.nebula), ...this._parts(renderer)]
    try {
      for (const p of parts) { p.next(); yield }
      yield* compileEach(renderer, this.scene, any)
      yield* compileEach(renderer, this.scene, any, lights)
      yield* takeUp(renderer)
      const [light, rock, sky, ...more] = parts
      this.light.uLit.value = yield* light
      const art = yield* rock
      for (const [k, t] of [['uA', art.a], ['uB', art.b], ['uGrain', art.grain], ['uMarks', art.marks]]) this.light[k].value = t
      for (const p of more) yield* p
      const heaven = yield* sky
      this.heaven = this.scene.background = heaven.cube
      this.uPicture.value = heaven.picture
      // Its portrait, for the suits and the guns to wear, with what lights the rock in it.
      alone.background = heaven.cube
      const [, planet] = this.up, twin = new THREE.Mesh(planet.geometry, planet.material)
      twin.frustumCulled = false
      alone.add(twin, lights)
      eye.update(renderer, alone)
      const rt = pmrem.fromCubemap(cube.texture)
      this.targets.push(rt)
      this.env = this.world.envMap = rt.texture
      this.envs = new Set([rt.texture])
    } finally { for (const p of parts) p.return(); lights.geometry.dispose(); lights.material.dispose(); pmrem.dispose(); cube.dispose(); any.dispose() }
  }

  update(dt, camera, fog, height, lamp) {
    shared.uTime.value = (shared.uTime.value + dt) % 3600
    this.dust.material.uniforms.uSize.value = height
    this.uStar.value = height / 900
    const { x, y, z } = lamp.position
    this.light.uCarry.value.set(x, y, z, lamp.intensity * CARRY)
  }

  envAt() { return this.env ?? this.world.envMap }

  dispose() { for (const t of this.targets) t.dispose() }
}
const _none = new THREE.Color(0), _tubes = Array.from({ length: TUBES }, () => V(0, 0, 0))
