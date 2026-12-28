import * as THREE from 'three'
import { CYAN, AMBER, canvas2d, neonMaterial } from './world.js'
import { mulberry32 } from './rng.js'
import { Flat } from './station.js'
import { chartMaterial, lay, srgb, tile } from './chart.js'
import { METRO_ART, SHUT, sign } from './metro-art.js'
import { A, DARK, E, FAN, J, LAMP, LAMPS, LIT, ON, STEP, gives, glow, lineAt, world } from './lamps.js'

// CORNER on the low look: the same tunnels as src/metro.js, under the same lamps, for next to
// nothing. All of it is painted once: a chart of the 21 walls and the freight's faces,
// their shapes and signs and what light falls on them (src/lamps.js). It is drawn unlit.

const PX = 4, LIT_PX = 3                             // to a metre of wall, on the chart, and of its light before it is laid on that
const SIZE = 1024, BOX = 32                          // the chart, and a side of a box on it
const PLATE = [0.165, 0.168, 0.165]                  // what the high look's lining comes to, a stride off
const WASH = [0.9, 0.62, 1]                          // of what is at the end of each tunnel: amber thin over grey is brown

/** Under the bloom, and lit plate well under a suit, as the shader has it (metro-mat.js). */
const held = c => { const k = 1 + Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] - 0.075, 0) * 4; return c.map(x => x / k) }

/** The light on plate at p facing n, by the same sums as the shader's. */
function lit({ shade, gates: [{ w, h }] }, near, ends, p, n) {
  const e = DARK.map(x => x * 0.56 * (0.85 + 0.2 * n.y * n.y))
  for (const l of near) {
    const g = gives(l, p.x, p.y, p.z, 0.35)
    if (!g) continue
    const cos = g.to[0] * n.x + g.to[1] * n.y + g.to[2] * n.z
    if (cos <= 0) continue
    let s = 0
    for (const [a, b] of [[-0.9, 0.3], [-0.3, -0.9], [0.3, 0.9], [0.9, -0.3]]) { // a little bigger than it is: the chart is coarse
      const [x, y, z] = [0, 1, 2].map(i => l.c[i] + l.t[i] * l.size * a + (l.n[(i + 1) % 3] * l.t[(i + 2) % 3] - l.n[(i + 2) % 3] * l.t[(i + 1) % 3]) * l.size * b)
      if (shade.clear(p.x + n.x * 0.03, p.y + n.y * 0.03, p.z + n.z * 0.03, x - p.x, y - p.y, z - p.z)) s += g.s / 4
    }
    if (s) glow(s).forEach((c, i) => { e[i] += c * cos * s * g.gain })
  }
  const line = lineAt(p.x, p.y, p.z)
  if (line < 3) {
    const q = world(line, [p.x, p.y, p.z]), m = world(line, [n.x, n.y, n.z]), [a, b] = line === 2 ? [6.6, 6.6] : [h / 2, w / 2], in_ = (x, k) => Math.max(-k, Math.min(k, x)) - x
    const to = [E + 1.5 - q[0], in_(q[1], a), in_(q[2], b)], d2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, k = Math.max(to[0] * m[0] + to[1] * m[1] + to[2] * m[2], 0) * Math.abs(to[0]) / d2 * 95 / (d2 + 130) * WASH[line]
    ends[line].forEach((c, i) => { e[i] += c * k })
  }
  return e
}

export const PAPER = 0.045         // m that paint and tubes stand off the plates

/** The lamps' tubes, on both looks: what is lit, and what is not. Three pairs to a batten, and the ring in 24. */
export function tubes() {
  const on = new Flat(), off = new Flat(), up = PAPER + 0.01
  for (const l of LAMPS) {
    const c = new THREE.Vector3(...l.c), n = new THREE.Vector3(...l.n), t = new THREE.Vector3(...l.t), u = n.clone().cross(t), at = (a, b) => c.clone().addScaledVector(n, up).addScaledVector(t, a).addScaledVector(u, b)
    if (l.long < 0) for (let i = 0; i < 72; i++) { // eight degrees lit of every fifteen, and so on round
      const q = (k, e) => { const a = (Math.floor(i / 3) + 0.08 + (i % 3 + k) * 0.28) / 24 * 2 * Math.PI; return at(Math.cos(a) * (e - l.long), Math.sin(a) * (e - l.long)) }
      on.quad([q(0, -0.24), q(1, -0.24), q(1, 0.24), q(0, 0.24)], n)
    }
    else {
      c.setComponent([2, 1, 0].find(i => Math.abs(u.getComponent(i)) > 0.5), 0) // one that is half out is off the middle of its fitting
      const middle = u.dot(new THREE.Vector3(...l.c))
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
        const m = (k - 1) * 4.8, out = l.on && Math.abs(m - middle) < l.long ? on : off
        out.quad([at(s * 0.45 - 0.11, m - 2.2), at(s * 0.45 - 0.11, m + 2.2), at(s * 0.45 + 0.11, m + 2.2), at(s * 0.45 + 0.11, m - 2.2)], n)
      }
    }
  }
  return [[on, LAMP, 0.82], [off, 0x141a1c, 1]].map(([flat, hex, k]) => new THREE.Mesh(flat.geometry(), Object.assign(neonMaterial(hex, k), { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })))
}

/**
 * The light standing in the air under a lamp, on both looks: its two cheeks' edges, as far as it lights
 * the air, and for the ring in the hall a cone of it. Added to what is behind it, and faint: it hides nobody.
 */
export function shafts() {
  const pos = [], col = [], P = new THREE.Vector3(), rows = [[0.1, 1], [4, 0.55], [11, 0.2], [24, 0]], shade = LIT.map(x => x * 0.0042)
  const put = (p, k) => { pos.push(p.x, p.y, p.z); col.push(...shade.map(c => c * k)) }
  for (const l of ON) {
    const c = new THREE.Vector3(...l.c), n = new THREE.Vector3(...l.n), t = new THREE.Vector3(...l.t), u = n.clone().cross(t), ring = l.long < 0, sides = ring ? 48 : 5
    // Across a batten from end to end, or round the ring: how far along, and how much.
    const at = (s, i, h) => {
      if (ring) { const a = i / sides * 2 * Math.PI, r = -l.long + (l.open + l.lean * h) * s; return P.copy(c).addScaledVector(n, h).addScaledVector(t, Math.cos(a) * r).addScaledVector(u, Math.sin(a) * r) }
      return P.copy(c).addScaledVector(n, h).addScaledVector(t, (l.open + l.lean * h) * s).addScaledVector(u, (i / sides * 2 - 1) * (l.long + 0.12 * h))
    }
    const k = i => l.power * (ring ? 0.5 : i === 0 || i === sides ? 0 : 1)
    for (const s of ring ? [1] : [-1, 0, 1]) for (let i = 0; i < sides; i++) for (let j = 0; j + 1 < rows.length; j++) for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) put(at(s, i + x, rows[j + y][0]), k(i + x) * rows[j + y][1])
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a] of [['position', pos], ['color', col]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3))
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false }))
}

/**
 * Where each wall is on the chart: { x, y, w, h } px, its middle, two sides u and v and which way it looks, half as
 * long and wide in metres as `hu`, `hv`. As Metro.close lays them: a tunnel's u runs from the hall to its end.
 */
function charts() {
  const out = [], put = (kind, line, x, y, o, u, v, n, hu, hv) => out.push({ kind, line, x, y, w: 2 * hu * PX, h: 2 * hv * PX, o: new THREE.Vector3(...o), u: new THREE.Vector3(...u), v: new THREE.Vector3(...v), n: new THREE.Vector3(...n), hu, hv })
  const m = (J + E) / 2, L = (E - J) / 2
  for (const line of [0, 1, 2]) {
    for (const [i, [axis, s]] of [[1, 1], [1, -1], [2, 1], [2, -1]].entries()) {
      const o = [m, 0, 0], n = [0, 0, 0], b = [0, 0, 0]
      o[axis] = s * A; n[axis] = -s; b[3 - axis] = 1
      put(axis === 2 ? 'side' : s > 0 ? 'roof' : 'floor', line, line * 2 * L * PX, i * 2 * A * PX, world(line, o), world(line, [1, 0, 0]), world(line, b), world(line, n), L, A)
    }
    put(line === 2 ? 'fan' : 'gate', line, line * 2 * A * PX, 8 * A * PX + 4 * J * PX, world(line, [E, 0, 0]), world(line, [0, 0, 1]), world(line, [0, 1, 0]), world(line, [-1, 0, 0]), A, A)
  }
  for (const k of [0, 1, 2]) for (const [i, s] of [-1, 1].entries()) {
    const at = a => [0, 1, 2].map(x => x === a ? 1 : 0), n = at(k).map(x => -s * x)
    put(s > 0 ? 'mouth' : k === 1 ? 'hall' : 'ways', k === 0 ? s > 0 ? 0 : 1 : k === 2 ? s > 0 ? 1 : 0 : 2, (k + 3 * i) % 5 * 2 * J * PX, 8 * A * PX + ((k + 3 * i) / 5 | 0) * 2 * J * PX, at(k).map(x => s * J * x), at(k === 0 ? 2 : 0), at(k === 1 ? 2 : 1), n, J, J)
  }
  return out
}

/** The same shapes as the high look has, in greys, and its signs; and what draws its lights, which go on last. g is in metres from the wall's middle. */
function shapes(g, { kind, line, hu, hv, n, v }, rng, marks) {
  const pale = '#dcdedd', dark = '#3b3c3e', mid = '#8d8f90'
  const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x - w, y - h, 2 * w, 2 * h) }
  const line_ = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = 2 * w; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke() }
  const ring = (x, y, r, w, c, a = 0, b = 7) => { g.strokeStyle = c; g.lineWidth = 2 * w; g.beginPath(); g.arc(x, y, r, a, b); g.stroke() }
  const disc = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
  const rib = pts => { line_(pts, 1.42, pale); line_(pts, 0.42, dark) }, track = f => { f(1.95, pale); f(1.15, dark) }
  const [nx, ny] = kind === 'side' || kind === 'roof' || kind === 'floor' ? [16, 6] : kind === 'gate' || kind === 'fan' ? [6, 6] : [8, 8]
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const c = 158 + 36 * rng() | 0; g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(-hu + 2 * hu * i / nx, -hv + 2 * hv * j / ny, 2 * hu / nx + 0.1, 2 * hv / ny + 0.1) }
  const lights = [], put = (uv, x, y, w, h, turn = 0, flip = 1) => { const [u0, v0, u1, v1] = uv, S = marks.width; g.save(); g.translate(x, y); g.rotate(turn); g.scale(flip, -1); g.drawImage(marks, u0 * S, (1 - v1) * S, (u1 - u0) * S, (v1 - v0) * S, -w, -h, 2 * w, 2 * h); g.restore() }
  const colour = [CYAN, AMBER][line], lamp = f => lights.push(() => f(`#${new THREE.Color(colour).multiplyScalar(0.72).getHexString()}`))
  // Numbers are read from in front: which way that is across this wall.
  const right = v.clone().cross(n).dot(new THREE.Vector3(...[0, 1, 2].map(i => Math.abs(v.getComponent(i)) < 0.5 && Math.abs(n.getComponent(i)) < 0.5 ? 1 : 0))) > 0 ? 1 : -1
  if (nx === 16) {
    const at = d => d - hu
    box(at(0.85), 0, 0.7, hv, pale)
    if (kind === 'floor' && line < 2) track((w, c) => line_([[-hu, 0], [hu, 0]], w, c))
    for (const i of [1, 2, 3]) {
      const x = at(STEP * i)
      if (kind !== 'side') { for (const s of kind === 'floor' && line < 2 ? [-1, 1] : [0]) rib(s ? [[x, s * 2], [x, s * hv]] : [[x, -hv], [x, hv]]); continue }
      const open = [7.4, 9.6, 9.2][line]
      for (const s of [-1, 1]) rib([[x, s * open], [x, s * hv]])
      if (line === 0) { disc(x, 0, 7.4, pale); ring(x, 0, 6, 0.5, dark); disc(x, 0, 4.4, dark); lamp(c => { ring(x, 0, 6, 0.32, c, Math.PI / 2, Math.PI); ring(x, 0, 6, 0.32, c, 1.5 * Math.PI, 2 * Math.PI) }) }
      else if (line === 1) { const p = [[x - 1.2, -7.4], [x + 4.2, 0], [x - 1.2, 7.4]]; line_(p, 1.5, pale); line_(p, 0.55, dark); lamp(c => line_([[x + 1.9, -3.1], [x + 4.2, 0], [x + 1.9, 3.1]], 0.32, c)) }
      else { box(x, 0, 7, 9.2, pale); box(x, 0, 6, 8.2, mid); for (let k = 0; k < 24; k++) box(x, -8.2 + k * 16.4 / 24, 6, 0.12, dark) }
    }
    for (const l of LAMPS) if (l.line === line && new THREE.Vector3(...l.n).dot(n) > 0.5) { const x = at(world(line, l.c)[0] - J); box(x, 0, 1.85, 8.2, pale); box(x, 0, 1, 7.4, dark) }
    if (kind === 'side') {
      const x = at(STEP * 0.5), s = world(line, n.toArray())[2] < 0
      put(sign(line, 0), x, line === 2 ? 5 : -5.4, 2.3, 3.1, 0, right)
      if (line === 2) put(SHUT, x, -3, 2.2, 2.2)
      else for (const d of s ? [0.5, 2.5] : [1.5]) put(sign(line, 1), at(STEP * d), d === 0.5 ? 3.4 : -6, 2, 2.7)
    }
  } else if (kind === 'gate') { box(0, 0, 10.9, 7.8, pale); box(0, 0, 9.75, 6.6, dark); lights.push(() => box(0, 0, 9.1, 5.95, `#${new THREE.Color(colour).multiplyScalar(0.14).getHexString()}`)) }
  else if (kind === 'fan') {
    disc(0, 0, 12.9, pale); ring(0, 0, 11.6, 0.5, dark); disc(0, 0, 9.4, dark)
    lights.push(() => {
      disc(0, 0, 9.2, `#${new THREE.Color(...FAN.color).multiplyScalar(0.62).getHexString()}`)
      for (let i = 0; i < 7; i++) { const a = i / 7 * 2 * Math.PI, q = (r, d) => [Math.cos(a + d - r * 0.1) * r, Math.sin(a + d - r * 0.1) * r]; g.fillStyle = '#05070d'; g.beginPath(); g.moveTo(0, 0); for (const [r, d] of [[4.6, -0.36], [9.1, -0.2], [9.1, 0.2], [4.6, 0.36]]) g.lineTo(...q(r, d)); g.fill() }
      disc(0, 0, 1.6, '#05070d')
    })
  } else if (kind === 'mouth') {
    box(0, 0, A + 1.4, A + 1.4, pale)
    if (line < 2) track((w, c) => line_([[0, -J], [0, -A]], w, c))
    for (const s of [-1, 1]) { put(sign(line, 0), s * (A + 4.6), 3.2, 2.4, 3.3, 0, right); put(line === 2 ? SHUT : sign(line, 1), s * (A + 4.6), -4.4, 2, line === 2 ? 2 : 2.7) }
  } else if (kind === 'hall') {
    const { c, long } = LAMPS.at(-1)
    ring(c[0], c[2], -long, 2.1, pale); ring(c[0], c[2], -long, 0.6, dark); disc(c[0], c[2], 5.6, pale); disc(c[0], c[2], 4.2, dark)
    track((w, k) => ring(J, J, J, w, k, Math.PI, 1.5 * Math.PI))
  } else {
    line_([[-J, -J + 5.6], [J, -J + 5.6]], 2.1, pale); line_([[-J, -J + 5.6], [J, -J + 5.6]], 0.7, dark)
    const stripe = (l, x0, y0, x1, y1) => { const uv = sign(l, 2), turn = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0) / 2; put(uv, (x0 + x1) / 2, (y0 + y1) / 2, L, 0.5, turn) }
    stripe(line, -13, -10.6, J - 0.7, -10.6); put(sign(line, 0), -8, -4.4, 3.7, 5, 0, right); put(sign(line, 1), 2.4, -4.4, 3.2, 4.3)
    stripe(2, 14, 3, 14, J - 0.7); put(sign(2, 0), 8, 6.6, 2.5, 3.4, 0, right); put(sign(2, 1), 8, 14.4, 2.4, 3.2, Math.PI / 2)
  }
  return lights
}

/** Paint the room World has built, and what is in it. */
export function* dressLow(world_) {
  const [chart, g] = canvas2d(SIZE), [lc, lg] = canvas2d(2 * (E - J) * LIT_PX), marks = METRO_ART.stencils(), rng = mulberry32(0x70c05), p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3()
  const ends = [...world_.gates.map(d => new THREE.Color(d.color).toArray()), FAN.color], list = charts()
  yield
  /** Light over what is on the chart at x, y: w by h px of it, from px by py of its own. */
  const light = function* (x, y, w, h, px, py, at, normal, near, k = 1) {
    const im = lg.createImageData(px, py)
    for (let j = 0; j < py; j++) {
      for (let i = 0; i < px; i++) {
        const e = lit(world_, near, ends, at((i + 0.5) / px * 2 - 1, 1 - (j + 0.5) / py * 2), normal), c = held(e.map((x, m) => x * PLATE[m] * k)), o = (j * px + i) * 4
        for (let m = 0; m < 3; m++) im.data[o + m] = srgb(c[m] * 2.05) // 2.05: the greys it is laid over
        im.data[o + 3] = 255
      }
      if (j % 12 === 11) yield
    }
    lg.putImageData(im, 0, 0)
    g.globalCompositeOperation = 'multiply'
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
    g.drawImage(lc, 0, 0, px, py, x, y, w, h)
    g.globalCompositeOperation = 'source-over'
  }
  for (const c of list) {
    g.save()
    g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip()
    const metres = f => { g.save(); g.translate(c.x + c.w / 2, c.y + c.h / 2); g.scale(PX, -PX); f(); g.restore() }
    let lights
    metres(() => { lights = shapes(g, c, rng, marks) })
    const near = ON.filter(l => l.line === (c.kind === 'mouth' || c.kind === 'hall' || c.kind === 'ways' ? 3 : c.line) || (l.line === 3 && c.line === 2))
    yield* light(c.x, c.y, c.w, c.h, c.w / PX * LIT_PX, c.h / PX * LIT_PX, (a, b) => p.copy(c.o).addScaledVector(c.u, a * c.hu).addScaledVector(c.v, b * c.hv), c.n, near)
    metres(() => lights.forEach(f => f()))
    g.restore()
    yield
  }
  const mat = chartMaterial(chart, 1)
  mat.worn = world_.envMap // the bodies' reflection: nothing here shows it, but this is where main.js looks for what to free
  for (const wall of world_.surfaces.filter(s => world_.roomQuads.some(q => q.wall === s))) {
    const quads = world_.roomQuads.filter(q => q.wall === wall), c = list.find(c => c.n.dot(quads[0].n) > 0.5 && quads.every(k => [k.lo, k.hi].every(v => { q.copy(v).sub(c.o); return Math.abs(q.dot(c.n)) < 0.01 && Math.abs(q.dot(c.u)) < c.hu + 0.01 && Math.abs(q.dot(c.v)) < c.hv + 0.01 })))
    lay(world_, wall, mat, (i, p) => {
      p.sub(c.o)
      const a = p.dot(c.u), b = p.dot(c.v)
      return [(c.x + 0.5 + (a / c.hu + 1) / 2 * (c.w - 1)) / SIZE, 1 - (c.y + 0.5 + (1 - b / c.hv) / 2 * (c.h - 1)) / SIZE, a / 5, b / 4.667]
    })
  }
  yield

  // The freight: a square of the chart to each face.
  for (const [no, { c, h, q: turn }] of world_.blocks.entries()) {
    const mesh = world_.stars[no], undo = turn.clone().invert(), geo = mesh.geometry, at = k => { const f = no * 6 + k; return [f % 32 * BOX, SIZE - 2 * BOX + (f / 32 | 0) * BOX] }
    const kind = (no + (no / 3 | 0)) % 3, near = ON.filter(l => l.line === [0, 2, 1][no % 3] || (l.line === 3 && no % 3 === 1)), side = (k, m) => [0, 1, 2].filter(i => i !== k >> 1)[m]
    for (let k = 0; k < 6; k++) {
      const [x, y] = at(k), axis = k >> 1, tone = 150 + 30 * rng() + (kind === 1 ? 40 : 0) | 0
      g.fillStyle = '#c9cbcc'; g.fillRect(x, y, BOX, BOX); g.fillStyle = `rgb(${tone},${tone},${tone})`; g.fillRect(x + 2, y + 2, BOX - 4, BOX - 4)
      g.fillStyle = '#4a4b4d'
      if (kind === 0 && axis < 2) for (let i = 0; i < 7; i++) g.fillRect(x + 4 + i * 3.6, y + 3, 1.2, BOX - 6)
      else if (kind === 2 && axis === 0) for (let i = 0; i < 7; i++) g.fillRect(x + 4, y + 4 + i * 3.6, BOX - 8, 1.4)
      else if (kind === 1 && axis === 1) { g.fillStyle = '#85878a'; g.fillRect(x + 11, y + 11, 10, 10); g.fillStyle = '#2c2d2f'; g.fillRect(x + 13, y + 15, 6, 2) }
      n.set(0, 0, 0).setComponent(axis, k & 1 ? 1 : -1).applyQuaternion(turn)
      yield* light(x, y, BOX, BOX, BOX / 2, BOX / 2, (a, b) => p.set(0, 0, 0).setComponent(axis, (k & 1 ? 1 : -1) * (h + 0.02)).setComponent(side(k, 0), a * h).setComponent(side(k, 1), b * h).applyQuaternion(turn).add(c), n, near, 0.88)
    }
    lay(world_, mesh, mat, (i, p) => {
      p.applyQuaternion(undo); n.fromBufferAttribute(geo.attributes.normal, i).applyQuaternion(undo)
      const axis = Math.abs(n.x) > 0.7 ? 0 : Math.abs(n.y) > 0.7 ? 1 : 2, k = axis * 2 + (n.getComponent(axis) > 0 ? 1 : 0), [x, y] = at(k), a = p.getComponent(side(k, 0)) / h, b = p.getComponent(side(k, 1)) / h
      return [(x + 0.7 + (a + 1) / 2 * (BOX - 1.4)) / SIZE, 1 - (y + 0.7 + (1 - b) / 2 * (BOX - 1.4)) / SIZE, (a + 1) / 2, (b + 1) / 2]
    })
    yield
  }
  world_.scene.add(shafts(), ...tubes())
}
