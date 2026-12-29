import * as THREE from 'three'
import { CYAN, AMBER, canvas2d, neonMaterial } from './world.js'
import { DARKER, Laid, MIDDLE, PALE, PAPER, RAIL, chartMaterial, piece, plates, signAt, srgb, worn } from './chart.js'
import { BARREL_ART, FIRST, marksOn } from './barrel-art.js'
import { BAYS, BED, ENDS, FRAME, HELD, HOOP, RAIL as TRACK, WOUND, gateLines, lightInAir, mirror, net, planet, reveal, turned } from './barrel.js'
import { AIR, COIL, DARK, EDGE, GUN, HULL, L, LEAN, LIT, MATTER, PANE, RAKE, RIB, RIBS, SILL, SLOTS, SUN, TALL, THICKER, W, WASH, through } from './slots.js'

// LANE on the low look: the same barrel as src/barrel.js, under the same sun, for next to nothing. The
// bars it throws never move, so they are painted once on a chart: a slot is a polygon and what stands
// in its way are boxes, and thrown from a point onto a flat piece those are polygons too, which is what a canvas is for. A few
// points across the sun give them their soft edge. The shapes are flat pieces laid over that (chart.js). It is drawn unlit.

const SIZE = 1024                                    // px of the chart, each way
const PLATE = [0.150, 0.156, 0.166]                  // what the high look's plate comes to, a stride off
const FULL = 4.2, SEEN = 0.352                       // how a chart is filled, and what a full one is worth under the plates
const AMBIENT = 0.64, SUNLIT = 0.78                  // of the dark, and of the sun, for what the high look's grain and seams take from them
const RAYS = [[0.62, 0.2], [-0.2, 0.62], [-0.62, -0.2], [0.2, -0.62]] // across the sun

const STEEL = [1.5, 1.52, 1.56], WIRE = [1.25, 1.28, 1.32] // the coils, as paler plate than the rest
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Under the bloom, and lit plate well under a suit, as the shader has it (barrel-mat.js). */
const held = c => { const k = 1 + Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] - 0.12, 0) * 2; return c.map(x => x / k) }

/** A place on the chart for each piece: in rows, the tallest first. */
function pack(list) {
  let x = 0, y = 0, tall = 0
  for (const c of list) { c.w = Math.max(3, Math.round(2 * c.hu * c.px)); c.h = Math.max(3, Math.round(2 * c.hv * c.px)) }
  for (const c of [...list].sort((a, b) => b.h - a.h || b.w - a.w)) {
    if (x + c.w > SIZE) { x = 0; y += tall; tall = 0 }
    Object.assign(c, { x, y }); x += c.w; tall = Math.max(tall, c.h)
  }
  if (y + tall > SIZE) console.warn('[barrel-low] the chart is full', y + tall)
}

/** What of a polygon is on the near side of a plane: where f, which is straight, is over 0. */
function cut(pts, f) {
  const out = []
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], a = f(p), b = f(q); if (a > 0) out.push(p); if (a > 0 !== b > 0) out.push(p.clone().lerp(q, a / (a - b))) })
  return out
}

/** The slots' panes and the boxes' faces, as polygons. */
function shadows(casters) {
  const panes = SLOTS.flatMap(({ at, half }) => Array.from({ length: 2 * Math.round(TALL / PANE) }, (_, i) => {
    const y0 = i * PANE - TALL + SILL, y1 = (i + 1) * PANE - TALL - SILL
    return [[y0, -1], [y0, 1], [y1, 1], [y1, -1]].map(([y, e]) => V(W, y, at + LEAN * y + e * half))
  }))
  const boxes = casters.map(({ c, h, q, lean = 0 }) => {
    const s = h.x === undefined ? [h, h, h] : [h.x, h.y, h.z], P = (x, y, z) => { const p = V(x * s[0], y * s[1] + lean * z * s[2], z * s[2]); if (q) p.applyQuaternion(q); return p.add(c) }
    const faces = [0, 1, 2].flatMap(a => [-1, 1].map(e => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const v = [0, 0, 0]; v[a] = e; v[(a + 1) % 3] = i; v[(a + 2) % 3] = j; return P(...v) })))
    return { c, r: Math.max(...faces.flat().map(p => p.distanceTo(c))), faces }
  })
  return { panes, boxes }
}

/**
 * How much of the sun gets to each px of piece `c`, white on black, on `to`: the slots thrown on it, and over them what is in the way.
 * Each ray's is drawn alone, on `one`, and a share of it goes on: a copy of all of `one` is made each time, so it is no bigger than it need be.
 */
function throwOn(to, one, c, { panes, boxes }) {
  const { o, n, u, v } = c, mid = V(...SUN.at), way = mid.clone().sub(o)
  if (way.dot(n) <= 0.01) return false
  const r = Math.hypot(c.hu, c.hv), l2 = way.lengthSq(), near = boxes.filter(b => { const k = Math.max(0, Math.min(1, b.c.clone().sub(o).dot(way) / l2)); return way.clone().multiplyScalar(k).add(o).distanceTo(b.c) < b.r + r + 1 })
  RAYS.forEach(([a, b], i) => {
    const sun = mid.clone().add(V(0, a * SUN.size, b * SUN.size)), D = sun.clone().sub(o).dot(n), P = V(0, 0, 0)
    /** All of them in one path and wound one way, or a line of light is left where two sides of a box meet. */
    const fill = (colour, polygons) => {
      one.beginPath()
      for (const pts of polygons) {
        if (pts.length < 3) continue
        const at = pts.map(p => { P.copy(p).sub(sun); P.multiplyScalar(-D / P.dot(n)).add(sun).sub(o); return [0.5 + (P.dot(u) / c.hu + 1) / 2 * (c.w - 1), 0.5 + (1 - P.dot(v) / c.hv) / 2 * (c.h - 1)] })
        if (at.reduce((s, [x, y], j) => { const [p, q] = at[(j + 1) % at.length]; return s + x * q - p * y }, 0) < 0) at.reverse()
        at.forEach(([x, y], j) => { if (j) one.lineTo(x, y); else one.moveTo(x, y) })
        one.closePath()
      }
      one.fillStyle = colour; one.fill()
    }
    const toward = p => D - 0.05 - p.clone().sub(o).dot(n), before = p => p.clone().sub(o).dot(n) - 0.02 // nearer it than the sun is; and not behind it
    one.fillStyle = '#000'; one.fillRect(0, 0, c.w, c.h)
    fill('#fff', panes.map(p => cut(p, toward)))
    fill('#000', near.flatMap(b_ => b_.faces.map(f => cut(cut(f, toward), before))))
    to.globalAlpha = 1 / (i + 1)
    to.drawImage(one.canvas, 0, 0, c.w, c.h, c.x, c.y, c.w, c.h)
  })
  return true
}

/** Does a canvas give back what was painted on it? Firefox can be set to answer all white, or with noise. */
function honest() {
  const c = document.createElement('canvas'), g = (c.width = 16, c.height = 8, c.getContext('2d', { willReadFrequently: true }))
  g.fillStyle = '#000'; g.fillRect(0, 0, 16, 8); g.fillStyle = '#fff'; g.fillRect(8, 0, 8, 8)
  try { return g.getImageData(0, 0, 16, 8).data.every((x, i) => i % 4 === 3 ? x === 255 : Math.abs(x - (i / 4 % 16 < 8 ? 0 : 255)) < 3) } catch { return false }
}
/** The same a px at a time and without one: slower, and the same light. As getImageData has it, but for one number a px. */
function* asked(shade, c) {
  const got = new Uint8ClampedArray(c.w * c.h), p = V(0, 0, 0), [x, y, z] = SUN.at
  if ((x - c.o.x) * c.n.x + (y - c.o.y) * c.n.y + (z - c.o.z) * c.n.z <= 0.01) return got
  for (let j = 0, since = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
    p.copy(c.o).addScaledVector(c.u, (i / (c.w - 1) * 2 - 1) * c.hu).addScaledVector(c.v, (1 - j / (c.h - 1) * 2) * c.hv).addScaledVector(c.n, 0.03)
    const k = through(p.x, p.y, p.z)
    if (k < 0.004) continue
    let n = 0
    for (const [a, b] of RAYS) if (shade.clear(p.x, p.y, p.z, x - p.x, y + a * SUN.size - p.y, z + b * SUN.size - p.z)) n++
    got[j * c.w + i] = 255 * k * n / RAYS.length
    if (++since % 4000 === 0) yield
  }
  return got
}

/** The light on plate at p facing n, with s of the sun, by the same sums as the shader's; `what` it is of. */
function lit(gate, ends, p, n, s, [dim, sunned]) {
  const k = AMBIENT * (0.76 + 0.38 * Math.max(-n.x, 0) + 0.16 * n.y * n.y), e = DARK.map((x, i) => x * k * dim[i])
  if (s > 0) {
    const x = SUN.at[0] - p.x, y = SUN.at[1] - p.y, z = SUN.at[2] - p.z, cos = (x * n.x + y * n.y + z * n.z) / Math.hypot(x, y, z)
    if (cos > 0) { const m = ease(0.1, 0.9, s), f = s * SUNLIT * Math.max(cos, 0.02) ** RAKE; for (let i = 0; i < 3; i++) e[i] += (EDGE[i] + (LIT[i] - EDGE[i]) * m) * f * sunned[i] }
  }
  const in_ = Math.abs(p.z) - (L - 60)
  if (in_ > 0) {
    const i = p.z < 0 ? 0 : 1, x = Math.max(-gate.w / 2, Math.min(gate.w / 2, p.x)) - p.x, y = Math.max(-gate.h / 2, Math.min(gate.h / 2, p.y)) - p.y, z = (i ? 1 : -1) * (L + 1.5) - p.z, d2 = x * x + y * y + z * z
    const f = Math.max(x * n.x + y * n.y + z * n.z, 0) * Math.abs(z) / d2 * 95 / (d2 + 130) * ease(0, 24, in_) * WASH[i]
    ends[i].forEach((c, j) => { e[j] += c * f })
  }
  return e
}

/** Lay the room World has built, and what is in it: all of it is drawn here, and what World made is only stood on. */
export function* dressLow(world) {
  const [chart, g] = canvas2d(SIZE), [sun, big, small] = [SIZE, SIZE, 100].map(n => { const c = document.createElement('canvas'); c.width = c.height = n; return c.getContext('2d', { willReadFrequently: true }) }), [gate] = world.gates, ends = world.gates.map(d => new THREE.Color(d.color).toArray())
  const base = new Laid(), on = new Laid(), glow = [new Laid(), new Laid()], paint = new Laid(), edge = new Laid(), carry = { value: new THREE.Vector4() }, list = [], todo = []
  /** A flat piece, its middle, two sides, which way it looks, half as long and wide, px to a metre; and what lies on it, once it has its place. */
  let what = HULL // what is being laid is made of (slots.js MATTER)
  const put = (o, u, v, n, hu, hv, px, lay) => { const c = piece({ o, u, v, n, hu, hv, px, what }, SIZE); list.push(c); todo.push(() => lay(c)) }
  const all = (c, tone = [1, 1, 1]) => tiled(c, [[-c.hu, -c.hv], [c.hu, -c.hv], [c.hu, c.hv], [-c.hu, c.hv]], tone)
  const tiled = (c, pts, tone = [1, 1, 1]) => base.poly(c, pts, tone, pts.map(([a, b]) => [a / 10, b / 9.333]))
  const box = (l, c, x0, y0, x1, y1, tone) => l.box(c, (x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, tone)
  /** A line where a slab ends, that catches a little of the dark's own light: from p to q, `w` wide on its side of it. */
  const brim = (c, [x0, y0], [x1, y1], w = 0.07) => { const l = Math.hypot(x1 - x0, y1 - y0), a = -(y1 - y0) / l * w, b = (x1 - x0) / l * w; edge.poly(c, [[x0, y0], [x1, y1], [x1 + a, y1 + b], [x0 + a, y0 + b]], [1, 1, 1]) }
  const round = (c, pts) => pts.forEach((p, i) => brim(c, p, pts[(i + 1) % pts.length]))
  const both = make => [0, 1].forEach(side => make(side ? turned : v => v.clone(), side))

  // What is wound round a coil, on a wall, from x0 to x1 along it.
  const wound = (c, x0, s) => {
    const x1 = x0 + s * WOUND
    for (let i = 0; i < 4; i++) box(on, c, x0 + s * (i + 0.18) * WOUND / 4, -W, x0 + s * (i + 0.82) * WOUND / 4, W, i % 2 ? WIRE : STEEL), box(on, c, x0 + s * (i + 0.82) * WOUND / 4, -W, x0 + s * (i + 1.18) * WOUND / 4, W, DARKER)
    const step = 2 * (W - ENDS) / 7
    for (let i = 0; i <= 7; i++) box(on, c, x0, -(W - ENDS) + i * step - 0.85, x1, -(W - ENDS) + i * step + 0.85, STEEL)
    box(on, c, x1, -W, x1 + s * HOOP, W, STEEL)
  }
  const bays = (c, f) => { for (const [d0, d1, in_, out] of BAYS) { if (in_) wound(c, f(d0), Math.sign(f(d1) - f(d0))); if (out) wound(c, f(d1), Math.sign(f(d0) - f(d1))) } }
  const sign = (c, [u0, v0, u1, v1], pts, tone) => paint.poly(c, pts.map(w => { w.sub(c.o); return [w.dot(c.u), w.dot(c.v)] }), tone, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
  // The walls. Each runs the whole length; cyan's marks on it, and amber's turned.
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), neg = v => v.clone().negate()
  const marks = (c, wall, face) => both((t, side) => { const f = face(t, side); for (const [uv, x, y, w, h, way] of marksOn(wall, side)) sign(c, uv, signAt(f, x, y, w, h, way), [1.5, 1.5, 1.5]) })
  const stand = (o, u, v, n) => ({ at: (a, b, h) => o.clone().addScaledVector(u, a).addScaledVector(v, b).addScaledVector(n, h), u, v, n })
  put(V(-W, 0, 0), neg(Z), Y.clone(), X.clone(), L, W, 3, c => { all(c); for (const s of [-1, 1]) bays(c, d => s * d); marks(c, 'far', t => stand(c.o, t(neg(Z)), t(Y), X)) })
  // Floor and roof: as Barrel.close gives them, cyan's half of one being amber's half of the other.
  for (const s of [-1, 1]) put(V(0, s * W, 0), neg(Z), V(-s, 0, 0), V(0, -s, 0), L, W, 3, c => {
    all(c)
    for (const e of [-1, 1]) {
      bays(c, d => e * d)
      for (const [d0, d1, in_, out] of BAYS) { const [a, b] = [e * (d0 + (in_ ? HELD - RIB.half : 0)), e * (d1 - (out ? HELD - RIB.half : 0))]; box(on, c, a, -BED, b, BED, RAIL); box(on, c, a, -TRACK.slot, b, TRACK.slot, DARKER); for (let i = 1; i < Math.abs(b - a) / 2.2; i++) { const x = a + Math.sign(b - a) * i * 2.2; box(on, c, x - 0.25, -TRACK.slot, x + 0.25, TRACK.slot, MIDDLE) } }
    }
    marks(c, 'floor', (t, side) => stand(c.o, t(neg(Z)), V(side ? s : -s, 0, 0), c.n))
  })
  put(V(W, 0, 0), Z.clone(), Y.clone(), neg(X), L, W, 1, c => { // the wall with the slots in it: no sun on it, and the holes are holes
    const top = TALL + FRAME, l = [...SLOTS].sort((p, q) => p.at - q.at), x = ({ at, half }, y, e) => at + LEAN * y + e * half, edges = [null, ...l.flatMap(s => [[s, -1], [s, 1]]), null], at = (e, y, end) => e ? x(e[0], y, e[1]) : end * L
    const n = 2 * Math.round(TALL / PANE)
    for (let i = 0; i < edges.length; i += 2) tiled(c, [[at(edges[i], -TALL, -1), -TALL], [at(edges[i + 1], -TALL, 1), -TALL], [at(edges[i + 1], TALL, 1), TALL], [at(edges[i], TALL, -1), TALL]])
    for (const s of [-1, 1]) { tiled(c, [[-L, s * TALL], [L, s * TALL], [L, s * W], [-L, s * W]]); bays(c, d => s * d) }
    for (const s of l) {
      for (const e of [-1, 1]) {
        on.poly(c, [[x(s, -TALL, e), -TALL], [x(s, TALL, e), TALL], [x(s, TALL, e) + e * FRAME, TALL], [x(s, -TALL, e) + e * FRAME, -TALL]], PALE)
        on.poly(c, [[x(s, e * TALL, -1) - FRAME, e * TALL], [x(s, e * TALL, 1) + FRAME, e * TALL], [x(s, e * top, 1) + FRAME, e * top], [x(s, e * top, -1) - FRAME, e * top]], PALE)
      }
      for (let i = 0; i < n; i++) {
        const y = (i - n / 2) * PANE, y0 = y + SILL, y1 = y + PANE - SILL
        for (const [a, b] of [[i ? y - SILL : y, y0], ...i === n - 1 ? [[y1, y + PANE]] : []]) tiled(c, [[x(s, a, -1), a], [x(s, a, 1), a], [x(s, b, 1), b], [x(s, b, -1), b]], PALE)
        for (const [pts, m] of reveal([[x(s, y0, -1), y0], [x(s, y0, 1), y0], [x(s, y1, 1), y1], [x(s, y1, -1), y1]].map(p => c.at(...p)))) {
          const u = pts[1].clone().sub(pts[0]).normalize(), v = m.clone().cross(u), side = { o: pts[0], u, v, n: m, at: (a, b) => pts[0].clone().addScaledVector(u, a).addScaledVector(v, b), on: () => c.on(s.at, 0) }
          base.poly(side, pts.map(p => { const q = p.clone().sub(pts[0]); return [q.dot(u), q.dot(v)] }), m.y > 0.5 || m.y < -0.5 ? MIDDLE : DARKER)
        }
      }
    }
  })
  both((t, side) => put(t(V(0, 0, -L)), t(X), t(Y), t(Z), W, W, 3, c => {
    all(c)
    const [a, b] = [gate.w / 2 + 2.2, gate.h / 2 + 2.2]
    for (const s of [-1, 1]) for (const e of [-1, 1]) for (const [w, tone] of [[1.7, PALE], [0.6, DARKER]]) on.strip(c, [[s * a, e * b], [s * 28.6, e * 28.6]], w, tone)
    on.box(c, 0, 0, a, b, PALE); on.box(c, 0, 0, a - 1.2, b - 1.2, DARKER)
  }))
  what = COIL
  // The coils: the inside of each, lit in its side's colour, and its two faces.
  for (const [no, r] of RIBS.entries()) both((t, side) => { for (let k = 0; k < 4; k++) {
    const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k], n = V(-c, -s, 0), along = V(-s, c, 0), I = W - RIB.deep
    put(t(n.clone().multiplyScalar(-I).setZ(-r)), t(along), t(Z), t(n), I, RIB.half, 3, f => {
      all(f, STEEL); on.box(f, 0, 0, I, 0.42, DARKER)
      for (const [x0, x1] of no ? [[-13.5, -6.5], [6.5, 13.5]] : [[-4.5, 4.5]]) for (let i = 0, m = Math.round((x1 - x0) / 1.75), w = (x1 - x0) / m; i < m; i++) glow[side].box(f, x0 + (i + 0.5) * w, 0, w * 0.42, 0.15, [0.8, 0.8, 0.8])
    })
    for (const e of [-1, 1]) put(t(n.clone().multiplyScalar(-(W - RIB.deep / 2)).setZ(-r + e * RIB.half)), t(along), t(n), t(V(0, 0, e)), W, RIB.deep / 2, 3, f => {
      const ring = (l, b0, b1, tone) => { const at = b => W - RIB.deep / 2 - b; l.poly(f, [[-at(b0), b0], [at(b0), b0], [at(b1), b1], [-at(b1), b1]], tone) }
      ring(base, -1.5, 1.5, WIRE); ring(on, 0.95, 1.5, STEEL); for (let i = 0; i < 4; i++) ring(on, -0.95 + i * 0.475, -0.95 + i * 0.475 + 0.13, DARKER)
    })
  } })
  what = GUN
  // The stones, as Barrel._stone has them.
  /** What a wall to shoot from has on it, from y0 to y1 of the piece it stands on and up to its sill: a seam under each merlon, and a dark strip let into it. */
  const parapet = (c, a, b, y0, sill, y1) => {
    if (y1 > sill + 0.1) { box(on, c, a, sill - 0.05, b, sill + 0.05, DARKER); box(on, c, a + 0.35, (sill + y1) / 2 - 0.16, b - 0.35, (sill + y1) / 2 + 0.16, MIDDLE) }
    if (sill - y0 > 0.9) box(on, c, a + 0.12, y0 + 0.3, b - 0.12, y0 + 0.42, DARKER)
  }
  for (const [no, slab] of world.stones.entries()) {
    const { u, n, f, at, d, t, W: w, wallW, rise, two, wallT, floors } = slab.userData.frame, hw = w / 2, hd = d / 2, P = (a, b, c) => at.clone().addScaledVector(u, a).addScaledVector(n, b).addScaledVector(f, c), slope = x => rise * (x + hd) / d, back = hd - wallT
    const edged = (c, e) => { all(c, [0.86, 0.86, 0.86]); for (const s of [-1, 1]) { box(on, c, -c.hu, s * c.hv, c.hu, s * (c.hv - e), PALE); box(on, c, s * c.hu, -c.hv + e, s * (c.hu - e), c.hv - e, PALE) } round(c, [[-c.hu, -c.hv], [c.hu, -c.hv], [c.hu, c.hv], [-c.hu, c.hv]]) }
    for (const s of [-1, 1]) {
      const lo = x => two ? slope(x) - t - rise : -t, m = (rise + lo(-hd)) / 2, tall = (rise - lo(-hd)) / 2
      put(P(s * hw, m, 0), f.clone(), n.clone(), u.clone().multiplyScalar(s), hd, tall, 3.6, c => {
        const q = x => [x, slope(x) - m], p = x => [x, lo(x) - m], in_ = ([x, y], e) => [x, y + e]
        tiled(c, [p(-hd), p(hd), q(hd), q(-hd)], [0.86, 0.86, 0.86])
        on.poly(c, [in_(q(-hd), -0.6), in_(q(hd), -0.6), q(hd), q(-hd)], PALE); on.poly(c, [p(-hd), p(hd), in_(p(hd), 0.6), in_(p(-hd), 0.6)], RAIL)
        round(c, [p(-hd), p(hd), q(hd), q(-hd)])
        const [x0, x1] = [-hd + d / 3, hd - d / 3]
        for (let i = 0; i < 5; i++) { const k = (i + 0.5) / 5, y = x => lo(x) + 0.9 + k * (slope(x) - lo(x) - 1.8) - m; on.poly(c, [[x0, y(x0) - 0.13], [x1, y(x1) - 0.13], [x1, y(x1) + 0.13], [x0, y(x0) + 0.13]], DARKER) }
      })
    }
    if (!two) {
      put(P(0, -t / 2, -hd), u.clone(), n.clone(), neg(f), hw, t / 2, 3.6, c => edged(c, 0.55))
      put(P(0, -t, 0), u.clone(), f.clone(), neg(n), hw, hd, 3.6, c => { edged(c, 0.8); box(on, c, -1.45, -hd, 1.45, hd, PALE); box(on, c, -0.55, -hd + 0.8, 0.55, hd - 0.8, DARKER) })
    }
    for (const { frame: [fu, fn, ff], off, spans, sill, top } of floors) {
      const Q = (a, b, c) => at.clone().addScaledVector(fu, a).addScaledVector(fn, b).addScaledVector(ff, c), len = Math.hypot(d, rise), up = ff.clone().multiplyScalar(d).addScaledVector(fn, rise).divideScalar(len), look = fn.clone().multiplyScalar(d).addScaledVector(ff, -rise).divideScalar(len), hl = len / 2
      put(Q(0, off + rise / 2, 0), fu.clone(), up, look, hw, hl, 3.6, c => {
        edged(c, 0.7)
        if (two) return
        const { cols, rows } = BARREL_ART.marks, id = FIRST + no % 8, a = id % cols, b = id / cols | 0
        sign(c, [a / cols, 1 - (b + 1) / rows, (a + 1) / cols, 1 - b / rows], signAt(c, 0, -hl * 0.42, 2.6, 1.3), [1.5, 1.5, 1.5])
      })
      const low = off - t, high = off + rise, m = (low + top) / 2
      put(Q(0, m, hd), fu.clone(), fn.clone(), ff.clone(), hw, (top - low) / 2, 3.6, c => {
        tiled(c, [[-hw, low - m], [hw, low - m], [hw, high - m], [-hw, high - m]], [0.86, 0.86, 0.86])
        for (const [y0, y1] of [[low, low + 0.6], [high - 0.6, high]]) box(on, c, -hw, y0 - m, hw, y1 - m, PALE)
        for (const s of [-1, 1]) box(on, c, s * hw, low + 0.6 - m, s * (hw - 0.6), high - 0.6 - m, PALE)
        for (const [a, b, h] of spans) { box(base, c, a, high - m, b, h - m, RAIL); brim(c, [b, h - m], [a, h - m]); parapet(c, a, b, high - m, sill - m, h - m) }
        round(c, [[-hw, low - m], [hw, low - m], [hw, high - m], [-hw, high - m]])
      })
      const fl = off + slope(back), mb = (fl + top) / 2
      put(Q(0, mb, back), fu.clone(), fn.clone(), neg(ff), wallW / 2, (top - fl) / 2, 3.6, c => { for (const [a, b, h] of spans) { box(base, c, a, fl - mb, b, h - mb, RAIL); brim(c, [b, h - mb], [a, h - mb]); parapet(c, a, b, fl - mb, sill - mb, h - mb) } })
      for (const h of [sill, top]) put(Q(0, h, hd - wallT / 2), fu.clone(), ff.clone(), fn.clone(), wallW / 2, wallT / 2, 3.6, c => { for (const [a, b, k] of spans) if (k === h) { box(base, c, a, -wallT / 2, b, wallT / 2, WIRE); round(c, [[a, -wallT / 2], [b, -wallT / 2], [b, wallT / 2], [a, wallT / 2]]) } })
      for (const [a, b, h] of spans) if (h === top) for (const [x, s] of [[a, -1], [b, 1]]) {
        const y0 = Math.abs(x) > wallW / 2 - 0.01 ? fl : sill, k = (y0 + top) / 2
        put(Q(x, k, hd - wallT / 2), ff.clone(), fn.clone(), fu.clone().multiplyScalar(s), wallT / 2, (top - y0) / 2, 3.6, c => { all(c, RAIL); brim(c, [c.hu, c.hv], [-c.hu, c.hv]) })
      }
    }
  }
  // And the cubes.
  for (const { c: mid, h } of world.blocks) for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const e = a => V(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0)
    put(e(axis).multiplyScalar(s * h).add(mid), axis === 0 ? e(2) : e(0), axis === 1 ? e(2) : e(1), e(axis).multiplyScalar(s), h, h, 3.6, c => {
      const i = h - 0.8
      all(c, [0.86, 0.86, 0.86])
      for (const q of [-1, 1]) { on.poly(c, [[-h, q * h], [h, q * h], [i, q * i], [-i, q * i]], PALE); on.poly(c, [[q * h, -h], [q * h, h], [q * i, i], [q * i, -i]], RAIL) }
      round(c, [[-h, -h], [h, -h], [h, h], [-h, h]])
      if (axis === 0) for (let j = 0; j < 12; j++) on.box(c, 0, (j - 5.5) * i / 6, i * 0.94, i * 0.035, DARKER)
      else if (axis === 1) { on.box(c, 0, 0, i * 0.42, i * 0.42, MIDDLE); on.disc(c, 0, 0, i * 0.34, PALE); on.disc(c, 0, 0, i * 0.23, DARKER) }
      else { on.box(c, 0, 0, 1.2, i, PALE); on.box(c, 0, 0, 0.5, i, DARKER) }
    })
  }
  pack(list)
  yield
  for (const [i, f] of todo.entries()) { f(); if (i % 24 === 23) yield }

  // The light: a px at a time, once it is known how much of the sun each has.
  const thrown = shadows(world.casters()), p = V(0, 0, 0)
  sun.fillStyle = '#000'; sun.fillRect(0, 0, SIZE, SIZE)
  const read = honest()
  let since = 0
  for (const c of list) {
    const some = read && throwOn(sun, c.w > 100 || c.h > 100 ? big : small, c, thrown), im = g.createImageData(c.w, c.h), s = some ? sun.getImageData(c.x, c.y, c.w, c.h).data : read ? null : yield* asked(world.shade, c), step = read ? 4 : 1
    if (c.w * c.h > 2e4) yield
    for (let j = 0; j < c.h; j++) {
      for (let i = 0; i < c.w; i++) {
        const k = (j * c.w + i) * 4, e = held(lit(gate, ends, p.copy(c.o).addScaledVector(c.u, (i / (c.w - 1) * 2 - 1) * c.hu).addScaledVector(c.v, (1 - j / (c.h - 1) * 2) * c.hv), c.n, s ? s[k / 4 * step] / 255 : 0, MATTER[c.what === HULL && Math.abs(c.n.z) < 0.5 && RIBS.some(r => Math.abs(Math.abs(p.z) - r) < HELD) ? COIL : c.what]).map((x, m) => x * PLATE[m]))
        for (let m = 0; m < 3; m++) im.data[k + m] = srgb(e[m] * FULL)
        im.data[k + 3] = 255
      }
      if (c.w > 400 && j % 16 === 15) yield
    }
    g.putImageData(im, c.x, c.y)
    if ((since += c.w * c.h) > 5000) { since = 0; yield }
  }
  sun.canvas.width = big.canvas.width = 1 // done with

  const air = [AIR, THICKER], mat = worn(chartMaterial(chart, SEEN, plates()), carry, 0, air), { lightMap } = mat
  Object.assign(lightMap, { generateMipmaps: false, minFilter: THREE.LinearFilter })
  mat.worn = world.envMap // the bodies' reflection: nothing here shows it, but this is where main.js looks for what to free
  const hidden = new THREE.MeshBasicMaterial({ visible: false }), old = new Set()
  for (const o of world.surfaces) { if (o.material !== world._rockMat) old.add(o.material); o.material = hidden; for (const line of [...o.children]) { line.geometry.dispose(); o.remove(line) } }
  for (const m of old) m.dispose()
  yield
  const flat = k => ({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }), sheet = new THREE.CanvasTexture(BARREL_ART.stencils(SIZE))
  Object.assign(sheet, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
  yield
  const meshes = [base.mesh(mat, 0)]
  yield
  meshes.push(
    on.mesh(Object.assign(worn(new THREE.MeshBasicMaterial({ map: plates(), lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true }), carry, 0, air), flat(2)), 1),
    edge.mesh(Object.assign(worn(new THREE.MeshBasicMaterial({ map: plates(), lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true }), carry, 0.016, air), flat(3)), 1),
    paint.mesh(Object.assign(worn(new THREE.MeshBasicMaterial({ map: sheet, lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true, transparent: true }), carry, 0.075, air), flat(4)), 0),
    ...glow.map((l, i) => l.mesh(Object.assign(neonMaterial(0xffffff), { color: new THREE.Color([CYAN, AMBER][i]), vertexColors: true }, flat(3)), 2)),
    lightInAir(), planet(), ...mirror(), net(), ...gateLines(),
  )
  yield
  world.scene.add(...meshes)
  world.carry = lamp => carry.value.set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.intensity * 0.03)
}
