import * as THREE from 'three'
import { CYAN, AMBER, canvas2d, neonMaterial } from './world.js'
import { DARKER, Laid, MIDDLE, RAIL, chartMaterial, piece, plates, signAt, srgb, worn } from './chart.js'
import { gateLines } from './barrel.js'
import { mulberry32 } from './rng.js'
import { turned } from './closed.js'
import { DOCK_ART, FIRST, NUMBERS, marksOn } from './dock-art.js'
import { DOOR, RIB, STEP } from './dock.js'
import { asked, facesOf, honest, pack, throwOn } from './thrown.js'
import { AIRY, ARMOUR, BACK, BORE, CARGO, CHAMFER, DARK, DEEP, EDGE, FACE, HOLD, HOT, HULL, INSIDE, L, LAMP, LIT, LOCKS, MATTER, OFF, RAKE, RINGS, SEAM, SIZE, THICKER, W, WASH, WITHIN, gain, halo, inside, lane, shows, source, tint } from './locks.js'

// AIRLOCK on the low look: the same docks as src/dock.js, lit by the same lock, for next to nothing. Its
// beams never move, so they are painted once on a chart (thrown.js); the shapes are flat pieces laid over that
// (chart.js). It is drawn unlit.

const CHART = 1024                                   // px of the chart, each way
const PLATE = [0.150, 0.150, 0.153]                  // what the high look's plate comes to, a stride off
const FULL = 4.2, SEEN = 0.352                       // how a chart is filled, and what a full one is worth under the plates
const AMBIENT = 0.88, LIGHT = 1.45                   // of the dark, and of the light, for what the high look's grain and seams take from them
const HEAVY = [1.42, 1.44, 1.48], RING = [0.98, 1.00, 1.04], ROD = [1.12, 1.13, 1.18], FRAME = [1.26, 1.28, 1.32]

// What it is like close by, for chart.js worn: scored, in strokes with an end to each (one line right across a wall is a smear along it), as fine as the screen shows, in two sizes.
const SCORED = { name: 'laid-dock', pars: /* glsl */ `
float deal(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float stroke(float row, float y) { y = y * 0.11 + deal(vec2(row, 7.0)) * 31.0; float i = floor(y), f = fract(y); return mix(deal(vec2(row, i)), deal(vec2(row, i + 1.0)), f * f * (3.0 - 2.0 * f)); }
float strokes(vec2 p) { float i = floor(p.x), f = fract(p.x); return mix(stroke(i, p.y), stroke(i + 1.0, p.y), f * f * (3.0 - 2.0 * f)); }
`, main: /* glsl */ `
      {
        vec2 s = vec2(dot(vAt, vec3(0.31, 0.87, 0.39)), dot(vAt, vec3(-0.50, -0.45, 0.74))); float f = max(fwidth(s.x), 1e-5), near_ = smoothstep(0.012, 0.004, f);
        vec3 out_ = cross(dFdx(vAt), dFdy(vAt)), to = cameraPosition - vAt; near_ *= smoothstep(0.12, 0.55, abs(dot(out_, to)) / max(length(out_) * length(to), 1e-12)); // along a wall any mark at all is a streak
        if (near_ > 0.0) { float size = log2(0.4 / f), k = exp2(floor(size)); outgoingLight *= 1.0 + (mix(strokes(s * k), strokes(s * k * 2.0), fract(size)) - 0.5) * 0.30 * near_; }
      }` }
// And for the walls, their plates: 7 m each, one slab, two or four, drawn here, so a joint is as sharp through a scope as off one.
const PLATED = { name: 'laid-dock-plates', pars: SCORED.pars + /* glsl */ `
float joint(float d, float w, float f) { return clamp((min(d + 0.5 * f, w) - max(d - 0.5 * f, -w)) / f, 0.0, 1.0); }
`, main: /* glsl */ `
      {
        vec2 q = vMapUv * 14.0, w = max(fwidth(q), vec2(1e-5)), c = floor(q / 7.0), g = q - (c + 0.5) * 7.0, e = 3.5 - abs(g); float h = deal(c + 3.0), f = max(w.x, w.y);
        vec2 cut = vec2(step(h, 0.62), step(0.38, h)) * step(h, 0.86), mid = mix(vec2(9.0), abs(g), cut), n = min(e, mid);
        float dark = max(max(joint(e.x, 0.045, w.x), joint(e.y, 0.045, w.y)), max(joint(mid.x, 0.028, w.x), joint(mid.y, 0.028, w.y))) * 0.86;
        dark = max(dark, smoothstep(0.34 + f, 0.34 - f, e.x + e.y) * 0.9);
        float lip = max(joint(n.x - 0.085, 0.022, w.x), joint(n.y - 0.085, 0.022, w.y));
        vec2 at = vec2(n.x - 0.42, abs(fract(q.y / 1.75) - 0.5) * 1.75); // and down the sides of some, a few studs
        float stud = step(0.55, deal(c * 1.7 + 11.0)) * smoothstep(0.10 + f, 0.10 - f, length(at)) * min(1.0, 0.10 / f);
        outgoingLight *= (0.90 + 0.20 * deal(c * 2.0 + step(0.0, g) * cut + 5.0)) * (1.0 - dark) * (1.0 + 0.30 * lip * (1.0 - dark)) * (1.0 + 0.32 * stud);
      }` + SCORED.main }

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Under the bloom, and lit plate well under a suit, as the shader has it (dock-mat.js). */
const held = c => { const k = 1 + Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] - HOLD[0], 0) * HOLD[1]; return c.map(x => x / k) }

/** What is on a plate but its edges: next to nothing, or it is seen to repeat. */
let _skin = null
function skin() {
  if (_skin) return _skin
  const n = 256, [c, g] = canvas2d(n), rng = mulberry32(12)
  g.fillStyle = '#d3d3d3'; g.fillRect(0, 0, n, n)
  for (let k = 0; k < 70; k++) { const r = 10 + rng() * 40, x = rng() * n, y = rng() * n, s = rng() < 0.5 ? '0,0,0' : '255,255,255'; for (const a of [-n, 0, n]) for (const b of [-n, 0, n]) { const f = g.createRadialGradient(x + a, y + b, 0, x + a, y + b, r); f.addColorStop(0, `rgba(${s},.05)`); f.addColorStop(1, `rgba(${s},0)`); g.fillStyle = f; g.fillRect(x + a - r, y + b - r, 2 * r, 2 * r) } }
  _skin = new THREE.CanvasTexture(c)
  Object.assign(_skin, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 4 })
  _skin.userData.shared = true
  return _skin
}

/** The light on plate at p facing n, with s of a beam, by the same sums as the shader's; `what` it is of. */
function lit(gate, ends, p, n, s, what) {
  const [dim, sunned] = MATTER[what], side = p.z < 0 ? -1 : 1, back = Math.max(n.z * side, 0), k = AMBIENT * (0.76 + 0.30 * back + 0.16 * n.y * n.y), e = DARK.map((x, i) => x * k * dim[i] + BACK[i] * back * AMBIENT)
  if (what === INSIDE) { const f = LIGHT * WITHIN * 0.51 * inside(p.z); LIT.forEach((x, i) => { e[i] += x * sunned[i] * f }); return e }
  if (s > 0) {
    const [x, y, z] = source(lane(p.x, p.y), p.z), a = x - p.x, b = y - p.y, c = z - p.z, cos = (a * n.x + b * n.y + c * n.z) / Math.hypot(a, b, c)
    if (cos > 0) { const m = ease(0.1, 0.95, s), on = tint(p.z), f = s * (what === CARGO ? 0.88 : 1) * LIGHT * gain(p.z) * Math.max(cos, 0.02) ** (RAKE + 0.1); for (let i = 0; i < 3; i++) e[i] += (EDGE[i] + (on[i] - EDGE[i]) * m) * f * sunned[i] }
  }
  if (what === ARMOUR) { const h = halo(p.x, p.y), m = ease(0.02, 0.4, h); if (h) for (let i = 0; i < 3; i++) e[i] += (EDGE[i] + (HOT[i] - EDGE[i]) * m) * h * LIGHT }
  const near = Math.abs(p.z) - (L - 52)
  if (near > 0) {
    const i = p.z < 0 ? 0 : 1, x = Math.max(-gate.w / 2, Math.min(gate.w / 2, p.x)) - p.x, y = Math.max(-gate.h / 2, Math.min(gate.h / 2, p.y)) - p.y, z = side * (L + 1.5) - p.z, d2 = x * x + y * y + z * z
    const f = Math.max(x * n.x + y * n.y + z * n.z, 0) * Math.abs(z) / d2 * 95 / (d2 + 130) * ease(0, 30, near) * WASH[i]
    ends[i].forEach((c, j) => { e[j] += c * f })
  }
  return e
}

const CUT = BORE - CHAMFER, CORNERS = [[-CUT, -BORE], [CUT, -BORE], [BORE, -CUT], [BORE, CUT], [CUT, BORE], [-CUT, BORE], [-BORE, CUT], [-BORE, -CUT]] // of a mouth
/** The five beams of a bay, as thrown.js has lamps. */
const lampsBy = blocks => [-1, 1].map(s => {
  const boxes = facesOf(blocks.filter(b => b.c.z * s > 0))
  return LOCKS.map(([x, y]) => ({ at: V(...source([x, y], s)), across: [V(1, 0, 0), V(0, 1, 0)], size: SIZE, boxes, panes: [CORNERS.map(([i, j]) => V(x + i, y + j, s * FACE))] }))
})

/**
 * The beams standing in the air: a sheet each way down the middle of each. Added to what is behind it, and faint: it hides nobody. Being
 * a sheet, it goes to nothing where you look along it, and as you come near. (On the high look every pixel works out what of a beam it looks through.)
 */
function sheets() {
  const pos = [], air = [], far = 46, wide = t => BORE * (1 + t / DEEP)
  for (const side of [-1, 1]) for (const [x, y] of LOCKS) for (const way of [0, 1]) {
    const at = (e, t) => { const q = [x, y, side * (FACE + t)], k = Math.max(-W, Math.min(W, q[way] + e * wide(t))); q[way] = k; return q }
    for (let i = 0; i < 4; i++) { // in four, or the way across it bends over the slant
      const [a, b] = [i, i + 1].map(j => j / 2 - 1), c = [[a, 0], [b, 0], [b, far], [a, far]]
      for (const j of [0, 1, 2, 0, 2, 3]) { pos.push(...at(...c[j])); air.push(...c[j], way) }
    }
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a] of [['position', pos], ['aAir', air]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3))
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uLit: { value: new THREE.Color(...LIT).multiplyScalar(0.0085) } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: 'attribute vec3 aAir; varying vec3 vAir, vW; void main() { vAir = aAir; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uLit; varying vec3 vAir, vW;
      void main() {
        vec3 to = cameraPosition - vW; float d = max(length(to), 1e-3), out_ = 1.0 - clamp(vAir.y * ${(1 / far).toFixed(4)}, 0.0, 1.0);
        float k = out_ * out_ * smoothstep(1.0, 0.75, abs(vAir.x)) * smoothstep(0.05, 0.6, abs(vAir.z < 0.5 ? to.y : to.x) / d) * smoothstep(4.0, 24.0, d);
        if (k < 0.02) discard;
        gl_FragColor = vec4(uLit * k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

/** Lay the room World has built, and what is in it: all of it is drawn here, and what World made is only stood on. */
export function* dressLow(world) {
  const [chart, g] = canvas2d(CHART), [sun, big, small] = [CHART, 256, 100].map(n => { const c = document.createElement('canvas'); c.width = c.height = n; return c.getContext('2d', { willReadFrequently: true }) }), [gate] = world.gates, ends = world.gates.map(d => new THREE.Color(d.color).toArray())
  const base = new Laid(), on = new Laid(), glow = [new Laid(), new Laid()], lamp = new Laid(), paint = new Laid(), numbers = new Laid(), edge = new Laid(), carry = { value: new THREE.Vector4() }, list = [], todo = []
  let what = HULL // what is being laid is made of (locks.js MATTER)
  const put = (o, u, v, n, hu, hv, px, lay) => { const c = piece({ o, u, v, n, hu, hv, px, what }, CHART); list.push(c); todo.push(() => lay(c)) }
  const tiled = (c, pts, tone = [1, 1, 1]) => { const no = list.indexOf(c); base.poly(c, pts, tone, pts.map(([a, b]) => [a / 14 + no % 7, b / 14 + no % 5])) }, rect = (c, x0, y0, x1, y1, tone) => tiled(c, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], tone)
  const box = (l, c, x0, y0, x1, y1, tone) => l.box(c, (x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, tone)
  const both = make => [0, 1].forEach(side => make(side ? turned : v => v.clone(), side))
  const sign = (to, c, [u0, v0, u1, v1], pts, tone) => to.poly(c, pts.map(w => { w.sub(c.o); return [w.dot(c.u), w.dot(c.v)] }), tone, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
  const BRIGHT = [1.5, 1.5, 1.5], marks = (c, l, from = 0, tone = BRIGHT) => { for (const [uv, x, y, w, h, way] of l) sign(paint, c, uv, signAt(c, x - from, y, w, h, way), tone) }
  const rib = (c, p, q, w, band) => { on.strip(c, [p, q], w + band, FRAME); on.strip(c, [p, q], w, DARKER) }

  // The lock's own face, as Dock._lock has it.
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), neg = v => v.clone().negate(), D = DOOR, I = OFF - BORE
  what = ARMOUR
  both((t, side) => put(t(V(0, 0, -FACE)), t(X), t(Y), t(neg(Z)), W, W, 3, c => {
    const cells = [[-W, -I], [-I, -BORE], [-BORE, BORE], [BORE, I], [I, W]]
    for (const [i, [x0, x1]] of cells.entries()) for (const [j, [y0, y1]] of cells.entries()) if (!(i === 2 && j === 2) && !(i % 4 === 0 && j % 4 === 0)) rect(c, x0, y0, x1, y1)
    for (const s of [-1, 1]) {
      box(on, c, -BORE - 1.5, s * BORE, BORE + 1.5, s * (BORE + 1.5), HEAVY); box(on, c, s * BORE, -BORE, s * (BORE + 1.5), BORE, HEAVY)
      for (const e of [-1, 1]) { box(on, c, s * I, e * (I - 1.7), s * (I - 1.7), e * W, HEAVY); box(on, c, s * I, e * I, s * W, e * (I - 1.7), HEAVY) }
      for (const y of [-14, 0, 14]) box(on, c, s * 36.8 - 1.2, y - 4.6, s * 36.8 + 1.2, y + 4.6, ROD)
      for (const y of [-21, -7, 7, 21]) { box(on, c, s * 36.8 - 4.5, y - 2.4, s * 36.8 + 4.5, y + 2.4, HEAVY); for (const e of [-1, 1]) on.disc(c, s * 36.8 + e * 1.9, y, 0.45, DARKER) }
      box(on, c, -17, s * 38 - 1.6, 17, s * 38 + 1.6, MIDDLE)
      const { rows, tape, long } = DOCK_ART.marks, v0 = 1 - (tape + 0.95) / rows, v1 = 1 - (tape + 0.05) / rows, a = long * 2.6
      for (const [x0, x1] of [[-16.8, -16.8 + a], [-16.8 + a, 16.8]]) numbers.poly(c, [[x0, s * 38 - 1.3], [x1, s * 38 - 1.3], [x1, s * 38 + 1.3], [x0, s * 38 + 1.3]], BRIGHT, [[0, v0], [(x1 - x0) / a, v0], [(x1 - x0) / a, v1], [0, v1]])
    }
    const n = SEAM.bolts, turn = 72 / n, at = (r, k) => [Math.cos(k * STEP) * r, Math.sin(k * STEP) * r]
    on.ring(c, 0, 0, (D.hub + D.rod) / 2, (D.rod - D.hub) / 2, FRAME); on.ring(c, 0, 0, (D.hub + D.rod) / 2, 0.42, DARKER)
    for (let j = 1; j < 8; j += 2) for (let i = 0; i < 4; i++) { const q = (r, e) => at(r, j * 9 - 1.5 + i + e * 0.43), r = (D.hub + D.rod) / 2; glow[side].poly(c, [q(r - 0.15, -1), q(r + 0.15, -1), q(r + 0.15, 1), q(r - 0.15, 1)], [0.8, 0.8, 0.8]) }
    on.ring(c, 0, 0, D.ring + 0.65, 0.65, MIDDLE); on.ring(c, 0, 0, (D.ring + SEAM.r) / 2, (D.ring - SEAM.r) / 2, HEAVY); on.ring(c, 0, 0, (D.lip + SEAM.r) / 2, (SEAM.r - D.lip) / 2, FRAME); on.ring(c, 0, 0, SEAM.r, SEAM.w, DARKER)
    for (let j = 0; j < n; j++) {
      const k = (j + 0.5) * turn
      on.strip(c, [at(D.rod, k), at(D.bolt, k)], 1.1, ROD)
      on.poly(c, [at(D.bolt, k - 1), at(D.out, k - 1), at(D.out, k + 1), at(D.bolt, k + 1)], HEAVY)
      for (const r of [D.bolt + 3.2, D.out - 3.2]) on.disc(c, ...at(r, k), 0.5, DARKER)
      for (let i = 0; i < 6; i++) { const m = k + 1 + (i + 0.5) * (turn - 2) / 6, q = (r, e) => at(r, m + e * (turn - 2) / 6 * 0.42); lamp.poly(c, [q(SEAM.r - 0.15, -1), q(SEAM.r + 0.15, -1), q(SEAM.r + 0.15, 1), q(SEAM.r - 0.15, 1)], [0.72, 0.72, 0.72]) }
    }
    marks(c, marksOn('lock', side))
  }))
  // The corridors.
  what = INSIDE
  for (const [no, [x, y]] of LOCKS.entries()) for (let k = 0; k < 4; k++) {
    const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k]
    put(V(x + c * BORE, y + s * BORE, 0), neg(Z), V(-s, c, 0), V(-c, -s, 0), FACE, BORE, 3, f => {
      rect(f, -FACE, -BORE, FACE, BORE)
      for (const u of RINGS) { box(on, f, u - 1.15, -BORE, u + 1.15, BORE, RING); box(on, f, u - 0.5, -BORE, u + 0.5, BORE, DARKER); for (const v of [-1, 1]) for (const q of [-0.23, 0.23]) box(lamp, f, u + q - 0.16, v * 0.25, u + q + 0.16, v * 5.1, [1, 1, 1]) }
      for (const q of [-1, 1]) { box(on, f, q * FACE, -BORE, q * (FACE - 1.1), BORE, FRAME); for (let i = 0; i < 4; i++) box(on, f, q * (10.85 + i * 0.5), -BORE, q * (11.1 + i * 0.5), BORE, MIDDLE) }
      marks(f, marksOn('inside', 0, no, k), 0, [1.12, 1.12, 1.12]) // here it is lit from all round, and as white as elsewhere it would be the brightest thing there
    })
  }
  // The docks' long walls, each as it is on high; u is from the middle of the wall there, so what is counted from the bulkhead is 30 less.
  what = HULL
  const H = (L - FACE) / 2, M = -(FACE + L) / 2
  const frame = (c, u, v0, v1, side) => { const lean = side ? 5 : 0, at = v => [u - H + lean * (Math.abs(v) / W - 0.5) * 2, v], bent = side && v0 < 0 && v1 > 0; for (const [a, b] of bent ? [[v0, -5.1], [5.1, v1]] : [[v0, v1]]) rib(c, at(a), at(b), 0.6, 1.3); for (const [a, b] of bent ? [[-9, -5.1], [5.1, 9]] : v0 < 0 && v1 > 0 ? [[-4, 4]] : v0 > 0 ? [[v0, v0 + 5]] : [[v1 - 5, v1]]) { const m = Math.round((b - a) / 1.6); for (let i = 0; i < m; i++) { const q = e => at(a + (b - a) * (i + 0.5 + e * 0.42) / m); glow[side].poly(c, [[q(-1)[0] - 0.15, q(-1)[1]], [q(-1)[0] + 0.15, q(-1)[1]], [q(1)[0] + 0.15, q(1)[1]], [q(1)[0] - 0.15, q(1)[1]]], [0.8, 0.8, 0.8]) } } if (bent) { const x = at(0)[0]; box(on, c, x - 2.3, -4.6, x + 2.3, 4.6, FRAME); for (const e of [-1, 1]) on.disc(c, x, e * 1.9, 0.45, DARKER) } }
  both((t, side) => {
    const wall = (o, v, n, lay) => put(t(o), t(neg(Z)), t(v), t(n), H, W, 3, c => { rect(c, -H, -W, H, W); lay(c) })
    wall(V(W, 0, M), Y, neg(X), c => {
      for (const s of [-1, 1]) { box(on, c, -23.2, s * 24, 23.2, s * 26.2, FRAME); box(on, c, s * 21, -24, s * 23.2, 24, FRAME) }
      if (side) { box(on, c, -0.7, -24, 0.7, 24, DARKER) } else for (const s of [-1, 1]) for (let i = 0; i < 9; i++) box(on, c, -21, s * (13 + i * 11 / 9), 21, s * (13 + (i + 0.72) * 11 / 9), MIDDLE)
      marks(c, marksOn('dock', side, W), H, [1, 1, 1])
    })
    wall(V(-W, 0, M), Y, X, c => {
      for (const v of [-17, 17]) {
        box(on, c, 2 - H, v - 1.4, 58 - H, v + 1.4, DARKER); box(on, c, 2 - H, v - 1.1, 58 - H, v + 0.2, FRAME); box(on, c, 2 - H, v + 0.45, 58 - H, v + 1.15, RAIL)
        if (!side) for (const u of [18, 42]) { const y = v + (v < 0 ? 8.5 : -8.5); on.disc(c, u - H, y, 5.5, FRAME); on.disc(c, u - H, y, 4.2, DARKER); for (let i = -2; i < 3; i++) on.box(c, u - H, y + i * 1.4, Math.sqrt(17.6 - (i * 1.4) ** 2), 0.09, MIDDLE) }
      }
      frame(c, 30, -W, -19, side); frame(c, 30, 19, W, side); marks(c, marksOn('dock', side, -W), H)
    })
    wall(V(0, -W, M), X, Y, c => {
      for (const v of [-14, 14]) { box(on, c, 1 - H, v - 2.9, H - 1, v + 2.9, RAIL); box(on, c, 1 - H, v - 1.3, H - 1, v + 1.3, DARKER); for (let u = 2; u < 59; u += 2) box(on, c, u - H - 0.25, v - 1.3, u - H + 0.25, v + 1.3, MIDDLE) }
      for (const u of [15, 45]) for (const s of [-1, 1]) { box(on, c, u - H - 2.3, s * 6 - 4.6, u - H + 2.3, s * 6 + 4.6, FRAME); for (const e of [-1, 1]) on.disc(c, u - H, s * 6 + e * 1.9, 0.45, DARKER) }
      marks(c, marksOn('dock', side, 0), H)
    })
    wall(V(0, W, M), X, neg(Y), c => { for (const u of [15, 30, 45]) frame(c, u, -W, W, side); marks(c, marksOn('dock', side, 1), H) })
    put(t(V(0, 0, -L)), t(X), t(Y), t(Z), W, W, 3, c => {
      rect(c, -W, -W, W, W)
      const [a, b] = [gate.w / 2 + 3.2, gate.h / 2 + 3.2]
      if (side) for (const s of [-1, 1]) for (const e of [-1, 1]) rib(c, [s * a, e * b], [s * RIB, e * RIB], 0.8, 1.5)
      else { on.ring(c, 0, 0, 30.1, 2.5, FRAME); on.ring(c, 0, 0, 30.1, 0.7, DARKER) }
      on.box(c, 0, 0, a, b, FRAME); on.box(c, 0, 0, a - 2.2, b - 2.2, DARKER); on.box(c, 0, 0, a - 4.9, b - 4.9, [0.10, 0.10, 0.12])
    })
  })
  // And the cargo.
  what = CARGO
  for (const [no, { c: mid, h }] of world.blocks.entries()) for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const i = no >> 1, t = no % 2 ? turned : v => v, e = a => V(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0), n = t(e(axis).multiplyScalar(s))
    put(n.clone().multiplyScalar(h).add(mid), t(axis === 0 ? e(2) : e(0)), t(axis === 1 ? e(2) : e(1)), n, h, h, 3.6, c => {
      const kind = i ? 1 + i % 2 : 0, w = [1.2, 0.8, 0.6][kind], g_ = h - w
      rect(c, -h, -h, h, h, [0.86, 0.86, 0.86])
      for (const q of [-1, 1]) { on.poly(c, [[-h, q * h], [h, q * h], [g_, q * g_], [-g_, q * g_]], FRAME); on.poly(c, [[q * h, -h], [q * h, h], [q * g_, g_], [q * g_, -g_]], RAIL) }
      for (const [p, q] of [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]]) { const a = -(q[1] - p[1]) / 2 / h * 0.07, b = (q[0] - p[0]) / 2 / h * 0.07; edge.poly(c, [p, q, [q[0] + a, q[1] + b], [p[0] + a, p[1] + b]], [1, 1, 1]) }
      if (kind === 0) {
        box(on, c, -g_, -0.05, g_, 0.05, DARKER); box(on, c, -0.05, -g_, 0.05, g_, DARKER)
        if (axis === 2) { on.box(c, 0, 0, g_ / 2, g_ / 2, FRAME); on.disc(c, 0, 0, g_ * 0.31, DARKER); for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) on.box(c, a * g_ * 0.27, b * g_ * 0.27, g_ * (a ? 0.13 : 0.09), g_ * (b ? 0.13 : 0.09), HEAVY); on.disc(c, 0, 0, g_ * 0.11, HEAVY) }
      } else if (kind === 1) {
        if (axis === 0) { on.disc(c, 0, 0, g_ * 0.94, HEAVY); on.disc(c, 0, 0, g_ * 0.72, DARKER); on.disc(c, 0, 0, g_ * 0.64, RAIL); on.disc(c, 0, 0, g_ * 0.24, DARKER); on.disc(c, 0, 0, g_ * 0.13, HEAVY) }
        else for (const x of [-0.5, 0.5]) box(on, c, x * g_ - 0.55, -g_, x * g_ + 0.55, g_, FRAME)
      } else {
        box(on, c, -g_, -0.5, g_, 0.5, MIDDLE); box(on, c, -0.5, -g_, 0.5, g_, MIDDLE)
        if (axis === 1) { const { cols, rows } = DOCK_ART.marks, id = FIRST + i * 2 % NUMBERS, a = id % cols, b = id / cols | 0, m = g_ / 2 + 0.25; sign(numbers, c, [a / cols, 1 - (b + 1) / rows, (a + 1) / cols, 1 - b / rows], signAt(c, m, m, g_ * 0.42, g_ * 0.21), BRIGHT) }
      }
    })
  }
  pack(list, CHART)
  yield
  for (const [i, f] of todo.entries()) { f(); if (i % 16 === 15) yield }

  // The light: a px at a time, once it is known how much of a beam each has.
  const lamps = lampsBy(world.blocks), p = V(0, 0, 0), read = honest()
  sun.fillStyle = '#000'; sun.fillRect(0, 0, CHART, CHART)
  let since = 0
  for (const c of list) {
    const mine = lamps[c.o.z < 0 ? 0 : 1], dull = c.what === INSIDE || c.what === ARMOUR, some = !dull && read && throwOn(sun, c.w > 100 || c.h > 100 ? big : small, c, mine), im = g.createImageData(c.w, c.h)
    const s = some ? sun.getImageData(c.x, c.y, c.w, c.h).data : dull || read ? null : yield* asked(world.shade, c, p => { const at = lane(p.x, p.y); return [shows(p.x, p.y, p.z), mine[LOCKS.findIndex(l => l[0] === at[0] && l[1] === at[1])]] }), step = read ? 4 : 1
    if (c.w * c.h > 2e4) yield
    for (let j = 0; j < c.h; j++) {
      for (let i = 0; i < c.w; i++) {
        const k = (j * c.w + i) * 4, e = held(lit(gate, ends, p.copy(c.o).addScaledVector(c.u, (i / (c.w - 1) * 2 - 1) * c.hu).addScaledVector(c.v, (1 - j / (c.h - 1) * 2) * c.hv), c.n, s ? s[k / 4 * step] / 255 : 0, c.what).map((x, m) => x * PLATE[m]))
        for (let m = 0; m < 3; m++) im.data[k + m] = srgb(e[m] * FULL)
        im.data[k + 3] = 255
      }
      if (c.w > 150 && j % 20 === 19) yield
    }
    g.putImageData(im, c.x, c.y)
    if ((since += c.w * c.h) > 5000) { since = 0; yield }
  }
  sun.canvas.width = big.canvas.width = 1 // done with

  const air = [AIRY, THICKER, SCORED], mat = worn(chartMaterial(chart, SEEN, skin()), carry, 0, [AIRY, THICKER, PLATED]), { lightMap } = mat
  Object.assign(lightMap, { generateMipmaps: false, minFilter: THREE.LinearFilter })
  mat.worn = world.envMap // the bodies' reflection: nothing here shows it, but this is where main.js looks for what to free
  const hidden = new THREE.MeshBasicMaterial({ visible: false }), old = new Set()
  for (const o of world.surfaces) { if (o.material !== world._rockMat) old.add(o.material); o.material = hidden; for (const line of [...o.children]) { line.geometry.dispose(); o.remove(line) } }
  for (const m of old) m.dispose()
  yield
  const flat = k => ({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }), sheet = new THREE.CanvasTexture(DOCK_ART.stencils(CHART))
  Object.assign(sheet, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
  yield
  const over = (map, self, k, o) => Object.assign(worn(new THREE.MeshBasicMaterial({ map, lightMap, lightMapIntensity: Math.PI * SEEN, vertexColors: true, ...o }), carry, self, air), flat(k)), shine = (hex, k) => Object.assign(neonMaterial(hex, k), { vertexColors: true }, flat(4))
  const meshes = [base.mesh(mat, 0)]
  yield
  meshes.push(
    on.mesh(over(plates(), 0, 2), 1), edge.mesh(over(plates(), 0.016, 3), 1),
    paint.mesh(over(sheet, 0.10, 4, { transparent: true }), 0), numbers.mesh(over(sheet, 0.02, 4, { transparent: true }), 0),
    lamp.mesh(shine(LAMP, 0.8), 2), ...glow.map((l, i) => l.mesh(shine([CYAN, AMBER][i], 1), 2)), sheets(), ...gateLines(W, L),
  )
  yield
  world.scene.add(...meshes)
  world.carry = l => carry.value.set(l.position.x, l.position.y, l.position.z, l.intensity * 0.03)
}
