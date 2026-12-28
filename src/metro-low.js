import * as THREE from 'three'
import { CYAN, AMBER, canvas2d, neonMaterial } from './world.js'
import { mulberry32 } from './rng.js'
import { Flat } from './station.js'
import { chartMaterial, lay, srgb } from './chart.js'
import { FIRST, METRO_ART, NUMBERS, signsOn } from './metro-art.js'
import { A, AJAR, COLD, DARK, E, FAN, J, LAMP, LAMPS, LIT, ON, SOURCES, STEP, blade, gives, glow, halo, lineAt, world } from './lamps.js'

// CORNER on the low look: the same tunnels as src/metro.js, under the same lamps, for next to
// nothing. What light falls on the 21 walls and the freight's faces never moves, so it is worked out
// once (src/lamps.js) on a small chart. The shapes are flat pieces laid on the walls in one mesh, so their edges
// are as sharp as the screen is; plates and signs are two small pictures. It is drawn unlit.

const PX = 3                                         // to a metre of wall, on the chart
const SIZE = 768, BOX = 32                           // the chart, and a side of a box on it
const PLATE = [0.165, 0.168, 0.165]                  // what the high look's lining comes to, a stride off
const FULL = 2.05, SEEN = 0.72                       // how a chart is filled, and what a full one is worth under the plates
const AMBIENT = 0.8                                  // of the dark, for what the high look's polish and seams add to it
const WASH = [0.9, 0.62, 0.35]                       // of what is at the end of each tunnel: amber thin over grey is brown

/** Under the bloom, and lit plate well under a suit, as the shader has it (metro-mat.js). */
const held = c => { const k = 1 + Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] - 0.075, 0) * 4; return c.map(x => x / k) }

/** The light on plate at p facing n, by the same sums as the shader's. */
function lit({ shade, gates: [{ w, h }] }, near, ends, p, n) {
  const e = DARK.map(x => x * AMBIENT * (0.85 + 0.2 * n.y * n.y))
  for (const l of near) {
    const by = halo(l, p.x, p.y, p.z)
    if (by) (l.cold ? COLD : LIT).forEach((c, i) => { e[i] += c * by })
    const g = gives(l, p.x, p.y, p.z, 0.35)
    if (!g) continue
    const cos = g.to[0] * n.x + g.to[1] * n.y + g.to[2] * n.z
    if (cos <= 0) continue
    let s = 0
    for (const [a, b] of [[-0.9, 0.3], [-0.3, -0.9], [0.3, 0.9], [0.9, -0.3]]) { // a little bigger than it is: the chart is coarse
      const [x, y, z] = [0, 1, 2].map(i => l.c[i] + l.t[i] * l.size * a + (l.n[(i + 1) % 3] * l.t[(i + 2) % 3] - l.n[(i + 2) % 3] * l.t[(i + 1) % 3]) * l.size * b)
      if (shade.clear(p.x + n.x * 0.03, p.y + n.y * 0.03, p.z + n.z * 0.03, x - p.x, y - p.y, z - p.z)) s += g.s / 4
    }
    if (s) glow(s, l.cold).forEach((c, i) => { e[i] += c * cos * s * g.gain })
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

/** Paint on a flat piece { at, u, v, n } (face.js), its corners from the lower left as metro-art.js signsOn says it lies; `part`: from where to where along it. */
export function signAt(f, x, y, w, h, way, [t0, t1] = [0, 1]) {
  const right = way ? f.u.clone().multiplyScalar(way[0]).addScaledVector(f.v, way[1]) : f.v.clone().cross(f.n), top = way ? f.n.clone().cross(right) : f.v, m = f.at(x, y, PAPER)
  return [[t0, -1], [t1, -1], [t1, 1], [t0, 1]].map(([i, j]) => m.clone().addScaledVector(right, (2 * i - 1) * w).addScaledVector(top, j * h))
}

/** The lamps' tubes, on both looks: what is lit, and what is not. Five pairs to a batten, the ring in 24, and a thin line where a shutter stands ajar. */
export function tubes() {
  const on = new Flat(), off = new Flat(), cold = new Flat(), up = PAPER + 0.01
  for (const l of LAMPS) {
    const c = new THREE.Vector3(...l.c), n = new THREE.Vector3(...l.n), t = new THREE.Vector3(...l.t), u = n.clone().cross(t), at = (a, b) => c.clone().addScaledVector(n, up).addScaledVector(t, a).addScaledVector(u, b)
    if (l.long < 0) for (let i = 0; i < 72; i++) { // eight degrees lit of every fifteen, and so on round
      const q = (k, e) => { const a = (Math.floor(i / 3) + 0.08 + (i % 3 + k) * 0.28) / 24 * 2 * Math.PI; return at(Math.cos(a) * (e - l.long), Math.sin(a) * (e - l.long)) }
      on.quad([q(0, -0.24), q(1, -0.24), q(1, 0.24), q(0, 0.24)], n)
    }
    else if (l.ajar) for (let k = -2; k < 3; k++) cold.quad([at(-0.1, k * 4.76 - 2.2), at(-0.1, k * 4.76 + 2.2), at(0.1, k * 4.76 + 2.2), at(0.1, k * 4.76 - 2.2)], n)
    else {
      c.setComponent([2, 1, 0].find(i => Math.abs(u.getComponent(i)) > 0.5), 0) // one that is half out is off the middle of its fitting
      const middle = u.dot(new THREE.Vector3(...l.c))
      for (let k = -2; k < 3; k++) for (const s of [-1, 1]) {
        const m = k * 4.8, out = l.on && Math.abs(m - middle) < l.long ? on : off
        out.quad([at(s * 0.45 - 0.11, m - 2.2), at(s * 0.45 - 0.11, m + 2.2), at(s * 0.45 + 0.11, m + 2.2), at(s * 0.45 + 0.11, m - 2.2)], n)
      }
    }
  }
  return [[on, LAMP, 0.82], [off, 0x141a1c, 1], [cold, 0xd4deff, 0.82]].map(([flat, hex, k]) => new THREE.Mesh(flat.geometry(), Object.assign(neonMaterial(hex, k), { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })))
}

/**
 * The light standing in the air under a lamp, on both looks: a sheet down the middle of what a batten gives, as far as it lights
 * the air, and for the ring in the hall a cone. Added to what is behind it, and faint: it hides nobody. Being a sheet,
 * it goes to nothing before its own edges, where you look along it, and as you come near: air has no surface.
 */
export function shafts() {
  const pos = [], nrm = [], air = [], P = new THREE.Vector3(), rows = [0.1, 7, 18]
  for (const l of ON) {
    const c = new THREE.Vector3(...l.c), n = new THREE.Vector3(...l.n), t = new THREE.Vector3(...l.t), u = n.clone().cross(t), ring = l.long < 0, sides = ring ? 48 : 1, wide = l.long
    // Across a batten from end to end, or round the ring; how far out, and how far from its middle.
    const at = (i, h) => {
      if (ring) { const a = i / sides * 2 * Math.PI, r = -l.long + l.open + l.lean * h; return P.copy(c).addScaledVector(n, h).addScaledVector(t, Math.cos(a) * r).addScaledVector(u, Math.sin(a) * r) }
      return P.copy(c).addScaledVector(n, h).addScaledVector(u, (i * 2 - 1) * wide)
    }
    const q = new THREE.Vector3()
    for (let i = 0; i < sides; i++) for (let j = 0; j + 1 < rows.length; j++) for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      at(i + x, rows[j + y]); pos.push(P.x, P.y, P.z)
      if (ring) { const a = (i + x) / sides * 2 * Math.PI; q.copy(t).multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a)).addScaledVector(n, -l.lean) } else q.copy(t)
      nrm.push(...q.normalize().toArray())
      air.push(ring ? 0 : (x * 2 - 1) * wide / l.long, rows[j + y], l.power * (ring ? 0.6 : 2), l.cold ? 1 : 0)
    }
  }
  const g = new THREE.BufferGeometry(), colour = c => ({ value: new THREE.Color(...c).multiplyScalar(0.0042) })
  for (const [name, a, k] of [['position', pos, 3], ['normal', nrm, 3], ['aAir', air, 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uLit: colour(LIT), uCold: colour(COLD) }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: 'attribute vec4 aAir; varying vec4 vAir; varying vec3 vW, vN; void main() { vAir = aAir; vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uLit, uCold; varying vec4 vAir; varying vec3 vW, vN;
      void main() {
        vec3 to = cameraPosition - vW; float d = length(to), out_ = smoothstep(18.0, 0.0, vAir.y);
        float k = vAir.z * out_ * out_ * smoothstep(1.0, 0.45, abs(vAir.x)) * smoothstep(0.02, 0.55, abs(dot(to / max(d, 1e-3), normalize(vN)))) * smoothstep(3.0, 16.0, d);
        if (k < 0.03) discard;
        gl_FragColor = vec4(mix(uLit, uCold, vAir.w) * k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

/** A flat piece of it and its place on the chart: where a and b metres from its middle is, in the world and there. */
const piece = c => Object.assign(c, {
  at: (a, b, h = 0) => c.o.clone().addScaledVector(c.u, a).addScaledVector(c.v, b).addScaledVector(c.n, h),
  on: (a, b) => [(c.x + 0.5 + (a / c.hu + 1) / 2 * (c.w - 1)) / SIZE, 1 - (c.y + 0.5 + (1 - b / c.hv) / 2 * (c.h - 1)) / SIZE],
})

/**
 * Where each wall is on the chart: { x, y, w, h } px, its middle, two sides u and v and which way it looks, half as
 * long and wide in metres as `hu`, `hv`; where a point of it is, a and b metres from its middle, in the world and on the chart. As Metro.close lays them: a tunnel's u runs from the hall to its end.
 */
function charts() {
  const out = [], put = (kind, line, x, y, o, u, v, n, hu, hv) => out.push(piece({ kind, line, x, y, w: 2 * hu * PX, h: 2 * hv * PX, o: new THREE.Vector3(...o), u: new THREE.Vector3(...u), v: new THREE.Vector3(...v), n: new THREE.Vector3(...n), hu, hv }))
  const m = (J + E) / 2, L = (E - J) / 2
  for (const line of [0, 1, 2]) {
    for (const [i, [axis, s]] of [[1, 1], [1, -1], [2, 1], [2, -1]].entries()) {
      const o = [m, 0, 0], n = [0, 0, 0], b = [0, 0, 0]
      o[axis] = s * A; n[axis] = -s; b[3 - axis] = 1
      put(axis === 2 ? 'side' : s > 0 ? 'roof' : 'floor', line, line * 2 * L * PX, i * 2 * A * PX, world(line, o), world(line, [1, 0, 0]), world(line, b), world(line, n), L, A)
    }
    put(line === 2 ? 'fan' : 'gate', line, (2 * J + line * 2 * A) * PX, (8 * A + 2 * J) * PX, world(line, [E, 0, 0]), world(line, [0, 0, 1]), world(line, [0, 1, 0]), world(line, [-1, 0, 0]), A, A)
  }
  for (const k of [0, 1, 2]) for (const [i, s] of [-1, 1].entries()) {
    const at = a => [0, 1, 2].map(x => x === a ? 1 : 0), n = at(k).map(x => -s * x)
    put(s > 0 ? 'mouth' : k === 1 ? 'hall' : 'ways', k === 0 ? s > 0 ? 0 : 1 : k === 2 ? s > 0 ? 1 : 0 : 2, (k + 3 * i) % 5 * 2 * J * PX, 8 * A * PX + ((k + 3 * i) / 5 | 0) * 2 * J * PX, at(k).map(x => s * J * x), at(k === 0 ? 2 : 0), at(k === 1 ? 2 : 1), n, J, J)
  }
  return out
}

const PALE = [0.98, 1.01, 1.07], DARKER = [0.30, 0.36, 0.50], MIDDLE = [0.46, 0.48, 0.54], RAIL = [0.86, 0.89, 0.95] // of a plate: what frames, what is let in, shutters, rails

/** Flat pieces laid on the walls and the freight in the order they come, lit off the chart. */
class Laid {
  constructor() { Object.assign(this, { pos: [], uv: [], uv1: [], col: [] }) }
  /** A convex piece of `c`, its corners round in metres; `tone` what of a plate's colour it has; `tile`, for each corner, where on the picture: nothing for plain. */
  poly(c, pts, tone, tile = null) {
    const turned = pts.reduce((s, [x, y], i) => { const [p, q] = pts[(i + 1) % pts.length]; return s + x * q - p * y }, 0) * c.u.clone().cross(c.v).dot(c.n) < 0
    for (let i = 1; i + 1 < pts.length; i++) for (const k of turned ? [0, i + 1, i] : [0, i, i + 1]) {
      this.pos.push(...c.at(...pts[k]).toArray()); this.uv1.push(...c.on(...pts[k])); this.uv.push(...tile ? tile[k] : [0.14, 0.14]); this.col.push(...tone)
    }
  }
  box(c, x, y, w, h, tone) { this.poly(c, [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]], tone) }
  /** A strip w either side of a line, its corners mitred, and a joint across a wide one every 4 m. */
  strip(c, pts, w, tone) {
    const way = pts.slice(1).map(([x, y], i) => { const d = [x - pts[i][0], y - pts[i][1]], l = Math.hypot(...d); return [d[0] / l, d[1] / l] })
    const side = pts.map((p, i) => { const a = way[Math.max(i - 1, 0)], b = way[Math.min(i, way.length - 1)], m = [-a[1] - b[1], a[0] + b[0]], k = 2 / (m[0] ** 2 + m[1] ** 2); return [m[0] * k * w, m[1] * k * w] })
    for (let i = 0; i + 1 < pts.length; i++) { const [p, q, s, t] = [pts[i], pts[i + 1], side[i], side[i + 1]]; this.poly(c, [[p[0] - s[0], p[1] - s[1]], [q[0] - t[0], q[1] - t[1]], [q[0] + t[0], q[1] + t[1]], [p[0] + s[0], p[1] + s[1]]], tone) }
    if (w > 1.3) for (const [i, [tx, ty]] of way.entries()) {
      const [x, y] = pts[i], L = Math.hypot(pts[i + 1][0] - x, pts[i + 1][1] - y), n = Math.round(L / 4)
      for (let k = 1; k < n; k++) { const q = (d, e) => [x + tx * d - ty * e, y + ty * d + tx * e], d = L * k / n; this.poly(c, [q(d - 0.03, -w), q(d + 0.03, -w), q(d + 0.03, w), q(d - 0.03, w)], DARKER) }
    }
  }
  ring(c, x, y, r, w, tone, from = 0, to = 2 * Math.PI) {
    const n = Math.ceil((to - from) / (2 * Math.PI) * 64), q = (i, e) => { const a = from + (to - from) * i / n; return [x + Math.cos(a) * e, y + Math.sin(a) * e] }
    for (let i = 0; i < n; i++) this.poly(c, [q(i, r - w), q(i, r + w), q(i + 1, r + w), q(i + 1, r - w)], tone)
  }
  disc(c, x, y, r, tone) { this.poly(c, Array.from({ length: 48 }, (_, i) => [x + Math.cos(i / 24 * Math.PI) * r, y + Math.sin(i / 24 * Math.PI) * r]), tone) }
  mesh(mat, order) {
    const g = new THREE.BufferGeometry()
    for (const [name, a, k] of [['position', this.pos, 3], ['uv', this.uv, 2], ['uv1', this.uv1, 2], ['color', this.col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
    return Object.assign(new THREE.Mesh(g, mat), { renderOrder: order })
  }
}

/** The same shapes as the high look has, laid on wall c with `on`; its lights go to `lights`, a Laid for each colour, and those are not lit off the chart. */
function shapes(on, lights, c) {
  const { kind, line, hu, hv, n } = c, glows = lights[line]
  const rib = pts => { on.strip(c, pts, 1.42, PALE); on.strip(c, pts, 0.42, DARKER) }, track = f => { f(1.95, RAIL); f(1.15, DARKER) }
  const well = (x, y, r) => { on.disc(c, x, y, r, DARKER); for (let i = -2; i < 3; i++) { const b = i * r / 3; on.box(c, x, y + b, Math.sqrt(r * r - b * b), 0.09, MIDDLE) } }
  if (kind === 'side' || kind === 'roof' || kind === 'floor') {
    const at = d => d - hu
    on.box(c, at(0.85), 0, 0.7, hv, PALE)
    if (kind === 'floor' && line < 2) track((w, tone) => on.strip(c, [[-hu, 0], [hu, 0]], w, tone))
    for (const i of [1, 2, 3]) {
      const x = at(STEP * i)
      if (kind !== 'side') { for (const s of kind === 'floor' && line < 2 ? [-1, 1] : [0]) rib(s ? [[x, s * 2], [x, s * hv]] : [[x, -hv], [x, hv]]); continue }
      const ajar = line === 2 && i === AJAR.rib && world(2, n.toArray())[2] === -AJAR.s, open = ajar ? hv : [7.4, 9.6, 9.2][line]
      if (!ajar) for (const s of [-1, 1]) rib([[x, s * open], [x, s * hv]])
      if (line === 0) {
        on.ring(c, x, 0, 5.9, 1.5, PALE); on.ring(c, x, 0, 6, 0.5, DARKER); well(x, 0, 4.4)
        for (const s of [0.5, 1.5]) glows.ring(c, x, 0, 6, 0.32, [1, 1, 1], s * Math.PI, (s + 0.5) * Math.PI)
      } else if (line === 1) {
        const p = [[x - 1.2, -7.4], [x + 4.2, 0], [x - 1.2, 7.4]]
        on.strip(c, p, 1.5, PALE); on.strip(c, p, 0.55, DARKER)
        glows.strip(c, [[x + 1.9, -3.1], [x + 4.2, 0], [x + 1.9, 3.1]], 0.32, [1, 1, 1])
      } else {
        const from = x - (ajar ? 2 * AJAR.off - 6 : 6), h = ajar ? AJAR.long : 8.2, m = Math.round(h * 2.9)
        on.box(c, x, 0, 7, h + 1, PALE); on.box(c, x, 0, 6, h, DARKER)
        for (let k = 0; k < m; k++) on.box(c, (from + x + 6) / 2, -h + (k + 0.5) * 2 * h / m, (x + 6 - from) / 2, 0.27, MIDDLE)
      }
    }
    for (const l of LAMPS) if (l.line === line && !l.ajar && new THREE.Vector3(...l.n).dot(n) > 0.5) { const x = at(world(line, l.c)[0] - J); on.box(c, x, 0, 1.85, hv - 0.8, PALE); on.box(c, x, 0, 1, hv - 1.6, DARKER) }
  } else if (kind === 'gate') { on.box(c, 0, 0, 10.9, 7.8, PALE); glows.box(c, 0, 0, 9.75, 6.6, [0.19, 0.19, 0.19]) }
  else if (kind === 'fan') {
    on.ring(c, 0, 0, 11.15, 1.75, PALE); on.ring(c, 0, 0, 11.6, 0.5, DARKER)
    glows.disc(c, 0, 0, FAN.r, [0.62, 0.62, 0.62])
    const step = 2 * Math.PI / FAN.blades, black = [0.03, 0.03, 0.04]
    for (let i = 0; i < FAN.blades; i++) for (let k = 0; k < 6; k++) { // each as metro-mat.js has it with the clock at nothing, for that is how its shadow lies
      const q = (r, s) => { const a = (i + 0.5) * step - r * 0.10 + s * blade(r) / r; return [Math.cos(a) * r, Math.sin(a) * r] }, [r0, r1] = [1.5 + k * 1.26, 1.5 + (k + 1) * 1.26]
      glows.poly(c, [q(r0, -1), q(r1, -1), q(r1, 1), q(r0, 1)], black)
    }
    glows.disc(c, 0, 0, 1.6, black)
  } else if (kind === 'mouth') {
    for (const s of [-1, 1]) { on.box(c, 0, s * (A + 0.7), A + 1.4, 0.7, PALE); on.box(c, s * (A + 0.7), 0, 0.7, A, PALE) }
    if (line < 2) track((w, tone) => on.strip(c, [[0, -J], [0, -A]], w, tone))
  } else if (kind === 'hall') {
    const { c: [x, , z], long } = LAMPS.at(-1)
    on.ring(c, x, z, -long, 2.1, PALE); on.ring(c, x, z, -long, 0.6, DARKER); on.ring(c, x, z, 4.9, 0.7, PALE); well(x, z, 4.2)
    track((w, tone) => on.ring(c, J, J, J, w, tone, Math.PI, 1.5 * Math.PI))
  } else { on.strip(c, [[-J, -J + 5.6], [J, -J + 5.6]], 2.1, PALE); on.strip(c, [[-J, -J + 5.6], [J, -J + 5.6]], 0.7, DARKER) }
}

/** Four plates, 5 m by 4.67 each, nearly white, as the chart has the colour: a joint, a flange, and the sockets it was lifted by. */
let _plates = null
function plates() {
  if (_plates) return _plates
  const n = 256, [c, g] = canvas2d(2 * n), rng = mulberry32(9)
  for (const [i, [x, y]] of [[0, 0], [n, 0], [0, n], [n, n]].entries()) {
    const v = [214, 205, 209, 220][i]
    g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, n, n)
    for (let k = 0; k < 90; k++) { const r = 10 + rng() * 46, a = x + rng() * n, b = y + rng() * n, f = g.createRadialGradient(a, b, 0, a, b, r), s = rng() < 0.5 ? '0,0,0' : '255,255,255'; f.addColorStop(0, `rgba(${s},.03)`); f.addColorStop(1, `rgba(${s},0)`); g.save(); g.beginPath(); g.rect(x, y, n, n); g.clip(); g.fillStyle = f; g.fillRect(a - r, b - r, 2 * r, 2 * r); g.restore() }
    for (let k = 0; k < 420; k++) { g.fillStyle = `rgba(${rng() < 0.6 ? '0,0,0' : '255,255,255'},.10)`; g.fillRect(x + rng() * n, y + rng() * n, 1 + rng() * 2, 1 + rng() * 2) }
    g.strokeStyle = 'rgba(60,62,66,.55)'; g.lineWidth = 1.5; g.strokeRect(x + 15, y + 15, n - 30, n - 30)
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.strokeRect(x + 4, y + 4, n - 8, n - 8)
    g.strokeStyle = '#4c4e53'; g.lineWidth = 3; g.strokeRect(x, y, n, n)
    g.fillStyle = '#4a4c50'; for (const p of [0.24, 0.76]) for (const q of [0.24, 0.76]) { g.beginPath(); g.arc(x + p * n, y + q * n, 4.5, 0, 7); g.fill() }
  }
  _plates = new THREE.CanvasTexture(c)
  Object.assign(_plates, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
  _plates.userData.shared = true
  return _plates
}

/** Off the chart; by the lamp you carry, a little more; and `self` of its own, for the lines' paint (metro-mat.js). One program for all of it. */
function worn(mat, carry, self = 0) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uCarry: carry, uSelf: { value: self } })
    sh.vertexShader = 'varying vec3 vAt;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = 'uniform vec4 uCarry; uniform float uSelf; varying vec3 vAt;\n' + sh.fragmentShader.replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', `vec3 outgoingLight = reflectedLight.indirectDiffuse, mine = uCarry.xyz - vAt; float m2 = dot(mine, mine);
      outgoingLight += diffuseColor.rgb * (vec3(0.72, 0.84, 1.0) * uCarry.w / (m2 + 4.0) + vec3(0.88, 1.0, 1.06) * uSelf);`)
  }
  mat.customProgramCacheKey = () => 'metro-low'
  return mat
}

/** Lay the room World has built, and what is in it. */
export function* dressLow(world_) {
  const [chart, g] = canvas2d(SIZE), p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3(), rng = mulberry32(0x70c05)
  const ends = [...world_.gates.map(d => new THREE.Color(d.color).toArray()), FAN.color], list = charts()
  const on = new Laid(), lights = [new Laid(), new Laid(), new Laid()], paint = new Laid(), numbers = new Laid(), carry = { value: new THREE.Vector4() }
  yield
  /** The light on piece c, a pixel at a time. */
  const light = function* (c, near, k = 1) {
    const im = g.createImageData(c.w, c.h)
    for (let j = 0; j < c.h; j++) {
      for (let i = 0; i < c.w; i++) {
        const e = held(lit(world_, near, ends, p.copy(c.o).addScaledVector(c.u, ((i + 0.5) / c.w * 2 - 1) * c.hu).addScaledVector(c.v, (1 - (j + 0.5) / c.h * 2) * c.hv), c.n).map((x, m) => x * PLATE[m] * k)), o = (j * c.w + i) * 4
        for (let m = 0; m < 3; m++) im.data[o + m] = srgb(e[m] * FULL)
        im.data[o + 3] = 255
      }
      if (j % 12 === 11) yield
    }
    g.putImageData(im, c.x, c.y)
  }
  const sign = (to, c, [u0, v0, u1, v1], pts, tone) => { const at = pts.map(w => { q.copy(w).sub(c.o); return [q.dot(c.u), q.dot(c.v)] }); to.poly(c, at, tone, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) }
  for (const c of list) {
    const hall = c.kind === 'mouth' || c.kind === 'hall' || c.kind === 'ways'
    shapes(on, lights, c)
    for (const [uv, x, y, w, h, way] of c.kind === 'side' || c.kind === 'mouth' || c.kind === 'ways' ? signsOn(c.kind, c.line, -world(c.line, c.n.toArray())[2]) : []) sign(paint, c, uv, signAt(c, c.kind === 'side' ? x - c.hu : x, y, w, h, way), [1.5, 1.5, 1.5])
    yield* light(c, SOURCES.filter(l => l.line === (hall ? 3 : c.line) || (l.line === 3 && c.line === 2)))
    yield
  }
  // The freight: a square of the chart to each face. What light it has a share of depends on where it hangs, so it is asked of every lamp.
  const boxes = world_.blocks.map(({ c, h, q: turn }, no) => [0, 1, 2, 3, 4, 5].map(k => {
    const axis = k >> 1, s = k & 1 ? 1 : -1, turned = (...v) => new THREE.Vector3(...v).applyQuaternion(turn), f = no * 6 + k
    const nn = turned(...[0, 1, 2].map(i => i === axis ? s : 0))
    return piece({ x: f % (SIZE / BOX) * BOX, y: SIZE - 3 * BOX + (f / (SIZE / BOX) | 0) * BOX, w: BOX, h: BOX, o: nn.clone().multiplyScalar(h).add(c), u: axis === 0 ? turned(0, 0, 1) : turned(1, 0, 0), v: axis === 1 ? turned(0, 0, 1) : turned(0, 1, 0), n: nn, hu: h, hv: h })
  }))
  for (const [no, faces] of boxes.entries()) {
    const kind = (no + (no / 3 | 0)) % 3, w = [0.5, 0.9, 0.7][kind]
    for (const [k, c] of faces.entries()) {
      const axis = k >> 1, h = c.hu, i = h - w
      for (const s of [-1, 1]) { on.poly(c, [[-h, s * h], [h, s * h], [i, s * i], [-i, s * i]], PALE); on.poly(c, [[s * h, -h], [s * h, h], [s * i, i], [s * i, -i]], RAIL); for (const [x, y, a, b] of [[0, s * i, i, 0.05], [s * i, 0, 0.05, i]]) on.box(c, x, y, a, b, DARKER) }
      const number = (y, size) => {
        const { cols, rows, wide } = METRO_ART.marks, id = FIRST + no * 2 % NUMBERS, a = id % cols, b = id / cols | 0
        sign(numbers, c, [a / cols, 1 - (b + 1) / rows, (a + 1) / cols, 1 - b / rows], signAt(c, 0, y, size * wide, size / 2), [1.5, 1.5, 1.5])
      }
      if (kind === 0 && axis < 2) for (let j = 0; j < 12; j++) on.box(c, 0, (j - 5.5) * i / 6, i, i * 0.022, DARKER)
      else if (kind === 0) { on.box(c, 0, 0, 0.05, i, DARKER); for (const x of [-0.62, -0.2, 0.2, 0.62]) on.box(c, x * i, -0.38 * i, 0.14, 0.62 * i, MIDDLE); number(i * 0.55, h * 0.36) }
      else if (kind === 2 && axis === 0) for (let j = 0; j < 14; j++) on.box(c, 0, (j - 6.5) * i / 7, i * 0.94, i * 0.035, DARKER)
      else if (kind === 2 && axis === 1) for (const x of [-0.5, 0.5]) { on.box(c, x * i, 0, 0.85, i, PALE); on.box(c, x * i, 0, 0.35, i, DARKER) }
      else if (kind === 2) number(i * 0.3, h * 0.5)
      else if (axis === 1) { const r = Math.min(1.9, i * 0.5); on.box(c, 0, 0, r, r, MIDDLE); on.box(c, 0, 0, r * 0.66, r * 0.66, DARKER); on.box(c, 0, 0, r * 0.6, r * 0.13, PALE) }
      else if (axis === 0) number(0, h * 0.6)
      yield* light(c, SOURCES, 0.80 + 0.16 * rng())
    }
    yield
  }

  const mat = worn(chartMaterial(chart, SEEN, plates()), carry), lightMap = mat.lightMap
  Object.assign(lightMap, { generateMipmaps: false, minFilter: THREE.LinearFilter })
  mat.worn = world_.envMap // the bodies' reflection: nothing here shows it, but this is where main.js looks for what to free
  for (const wall of world_.surfaces.filter(s => world_.roomQuads.some(q => q.wall === s))) {
    const quads = world_.roomQuads.filter(q => q.wall === wall), c = list.find(c => c.n.dot(quads[0].n) > 0.5 && quads.every(k => [k.lo, k.hi].every(v => { q.copy(v).sub(c.o); return Math.abs(q.dot(c.n)) < 0.01 && Math.abs(q.dot(c.u)) < c.hu + 0.01 && Math.abs(q.dot(c.v)) < c.hv + 0.01 })))
    lay(world_, wall, mat, (i, p) => { p.sub(c.o); const a = p.dot(c.u), b = p.dot(c.v); return [...c.on(a, b), a / 10, b / 9.333] })
  }
  for (const [no, faces] of boxes.entries()) {
    const mesh = world_.stars[no], nrm = mesh.geometry.attributes.normal
    lay(world_, mesh, mat, (i, p) => {
      n.fromBufferAttribute(nrm, i)
      const c = faces.reduce((a, b) => b.n.dot(n) > a.n.dot(n) ? b : a), a = p.dot(c.u), b = p.dot(c.v)
      return [...c.on(a, b), a / 10, b / 9.333] // half a plate either way of its middle, or two
    })
  }
  yield
  // What lies on them goes over them in the order it was laid, all at one height, and hides nothing itself.
  const flat = k => ({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }), over = m => Object.assign(m, flat(2))
  const marks = new THREE.CanvasTexture(METRO_ART.stencils(SIZE))
  Object.assign(marks, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
  const painted = self => Object.assign(worn(new THREE.MeshBasicMaterial({ map: marks, lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true, transparent: true }), carry, self), flat(4))
  world_.scene.add(
    on.mesh(over(worn(new THREE.MeshBasicMaterial({ map: plates(), lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true }), carry)), 1),
    paint.mesh(painted(0.075), 0), numbers.mesh(painted(0), 0),
    ...lights.map((l, i) => l.mesh(Object.assign(neonMaterial(0xffffff), { color: i < 2 ? new THREE.Color([CYAN, AMBER][i]).multiplyScalar(0.72) : new THREE.Color(...FAN.color), vertexColors: true }, flat(3)), 2)),
    shafts(), ...tubes(),
  )
  world_.carry = lamp => carry.value.set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.intensity * 0.03)
}
