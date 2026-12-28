import * as THREE from 'three'
import { canvas2d } from './world.js'
import { fence, takeUp } from './slices.js'

// What the station is made of (src/station.js): one sheet of plating, a grain
// for the close-ups, a stone and a sheet of stencils.
//
// The plating is drawn as a DRAWING, flat shapes at flat heights on a canvas,
// and the graphics card works the rest out of it once: the slopes, the dirt in
// the recesses, the paint gone from the edges, the scuffs. Deriving them all
// from one height is what makes it read as metal and not as a picture of it, and
// doing it over there is what makes a 2K sheet cost a few milliseconds.
//
// The sheet is SHEET metres square, dealt in UNITs. MODULES says where each
// piece is; station.js packs a wall out of them, turned and flipped, so the same
// piece is seldom beside itself.

const UNIT = 1.5                    // m
export const SHEET = 8 * UNIT       // m across the sheet
export const N = 2048, U = N / 8           // px, and px to a unit

/** [x, y, w, h] in units, y down the canvas. */
export const MODULES = {
  big: [0, 0, 4, 4], twin: [4, 0, 4, 2], vent: [4, 2, 4, 2], hatch: [0, 4, 4, 2], ribs: [4, 4, 4, 2],
  port: [0, 6, 2, 2], brace: [2, 6, 2, 2], pipes: [4, 6, 4, 1], trim: [4, 7, 4, 1],
}

// Heights, 0-255 over 12 cm.
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 158, HIGH = 196

/** Two canvases drawn on as one: height, roughness and bareness on the first, colour on the second. */
export class Pen {
  constructor(n) {
    ;[this.hc, this.h] = canvas2d(n)
    ;[this.cc, this.c] = canvas2d(n)
  }
  fill(path, z, { r = 0.5, m = 0.5, c = null } = {}) {
    this.h.fillStyle = `rgb(${z | 0},${(r * 255) | 0},${(m * 255) | 0})`
    path(this.h); this.h.fill()
    if (c) this.ink(path, c)
  }
  /** Paint only: the shape underneath keeps its height. */
  ink(path, c) { this.c.fillStyle = c; path(this.c); this.c.fill() }
}

/** A box with its corners cut, as a path. */
export const cutBox = (x, y, w, h, k = 0) => g => {
  g.beginPath()
  g.moveTo(x + k, y); g.lineTo(x + w - k, y); g.lineTo(x + w, y + k); g.lineTo(x + w, y + h - k)
  g.lineTo(x + w - k, y + h); g.lineTo(x + k, y + h); g.lineTo(x, y + h - k); g.lineTo(x, y + k); g.closePath()
}
export const disc = (x, y, r) => g => { g.beginPath(); g.arc(x, y, r, 0, 7) }
export const shape = pts => g => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath() }

// Dark paint over steel, cold like the rest of the game, with one worn ochre.
const INK = {
  base: '#51565d', dark: '#30343a', pale: '#73787f', black: '#17191d', steel: '#8d97a3',
  ochre: '#a8651f', white: '#a9b3bd', yellow: '#b98a24',
}

/** What both maps' drawings are drawn with, on Pen p. */
export function tools(p) {
  // Raised or sunk by `to`, over a sloped edge a few pixels wide.
  const plate = (x, y, w, h, o = {}) => {
    const { from = GROOVE, to = PLATE, cut = 0, edge = 5, r = 0.42, m = 0.55, c = INK.base } = o
    for (let i = 0; i < edge; i++) {
      p.fill(cutBox(x + i, y + i, w - 2 * i, h - 2 * i, Math.max(0, cut - i * 0.4)), from + (to - from) * (i + 1) / edge, { r, m, c })
    }
  }
  const bolt = (x, y, s = 7, z = PLATE) => {
    p.fill(disc(x, y, s + 3), z - 26, { r: 0.7, m: 0.4 })
    p.fill(disc(x, y, s), z + 18, { r: 0.32, m: 0.95, c: INK.steel })
    p.fill(disc(x, y, s * 0.45), z - 4, { r: 0.6, m: 0.9 })
  }
  const bolts = (x, y, w, h, nx, ny, s, z) => {
    for (let i = 0; i < nx; i++) for (const yy of [y, y + h]) bolt(x + w * i / Math.max(1, nx - 1), yy, s, z)
    for (let i = 1; i < ny - 1; i++) for (const xx of [x, x + w]) bolt(xx, y + h * i / (ny - 1), s, z)
  }
  const slats = (x, y, w, h, n, along = false) => {
    plate(x, y, w, h, { from: PLATE, to: DEEP, edge: 4, r: 0.8, m: 0.3, c: INK.black })
    const span = (along ? w : h) - 12, step = span / n
    for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) { // each slat leans, low edge to high
      const a = 6 + i * step + k * step * 0.13, d = step * 0.15
      p.fill(along ? cutBox(x + a, y + 6, d, h - 12) : cutBox(x + 6, y + a, w - 12, d), DEEP + 22 + k * 24, { r: 0.4, m: 0.8, c: INK.dark })
    }
  }
  // A maker's plate, too small to read: these pieces come up dozens of times,
  // turned every way, and a word on one was a word on them all.
  const label = (x, y) => {
    p.ink(cutBox(x, y, 104, 44, 4), INK.white)
    for (let i = 0; i < 4; i++) p.ink(cutBox(x + 8, y + 7 + i * 9, 34 + (i * 37) % 23, 4), INK.black)
    for (let i = 0; i < 9; i++) p.ink(cutBox(x + 72 + i * 3, y + 7, 1 + i % 2, 30), INK.black)
  }
  const hazard = (x, y, w, h, s = 26) => {
    const g = p.c
    g.save(); cutBox(x, y, w, h)(g); g.clip()
    g.fillStyle = INK.yellow; g.fillRect(x, y, w, h); g.fillStyle = INK.black
    for (let i = -h; i < w + h; i += 2 * s) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + s, y + h); g.lineTo(x + i + s + h, y); g.lineTo(x + i + h, y); g.fill() }
    g.restore()
  }
  return { plate, bolt, bolts, slats, label, hazard }
}

/** The plating's drawing. Every piece ends in a groove all round, so any two sit together. */
function drawKit(p) {
  p.fill(cutBox(0, 0, N, N), GROOVE, { r: 0.72, m: 0.2, c: INK.black })

  const { plate, bolt, bolts, slats, label, hazard } = tools(p)
  const at = k => { const [x, y, w, h] = MODULES[k]; return [x * U + 7, y * U + 7, w * U - 14, h * U - 14] }

  { // one armour slab, stepped, a door in its corner
    const [x, y, w, h] = at('big')
    plate(x, y, w, h, { cut: 46, edge: 7 })
    plate(x + 60, y + 60, w - 120, h - 120, { from: PLATE, to: UP, cut: 90, edge: 9, c: INK.base, r: 0.34 })
    for (const [g, s] of [[p.h, `rgb(${PLATE - 20},190,50)`], [p.c, INK.black]]) { // a groove across it
      g.strokeStyle = s; g.lineWidth = 9
      g.beginPath(); g.moveTo(x + 60, y + 640); g.lineTo(x + 380, y + 640); g.lineTo(x + 500, y + 520); g.lineTo(x + w - 60, y + 520); g.stroke()
    }
    p.ink(shape([[x + 70, y + 650], [x + 384, y + 650], [x + 504, y + 530], [x + w - 70, y + 530], [x + w - 70, y + h - 152], [x + w - 150, y + h - 70], [x + 152, y + h - 70], [x + 70, y + h - 152]]), INK.dark)
    plate(x + 640, y + 620, 230, 230, { from: UP, to: PLATE - 10, cut: 26, edge: 6, c: INK.black, r: 0.6 })
    plate(x + 652, y + 632, 206, 206, { from: PLATE - 10, to: UP + 8, cut: 22, edge: 6, c: INK.pale, r: 0.38 })
    plate(x + 724, y + 712, 62, 46, { from: UP, to: GROOVE, edge: 5, c: INK.black })
    p.fill(cutBox(x + 730, y + 728, 50, 13, 4), HIGH, { r: 0.25, m: 1, c: INK.steel })
    bolts(x + 30, y + 58, w - 60, h - 116, 0, 8, 7)
    bolts(x + 58, y + 30, w - 116, h - 60, 8, 0, 7)
    slats(x + 130, y + 760, 230, 92, 6, true)
    p.ink(cutBox(x + 130, y + 700, 300, 12), INK.ochre)
    label(x + 130, y + 130)
  }
  { // two plates and a channel between
    const [x, y, w, h] = at('twin')
    plate(x, y, w * 0.6 - 12, h, { cut: 34, edge: 7 })
    plate(x + w * 0.6 + 12, y, w * 0.4 - 12, h, { cut: 34, edge: 7, c: INK.dark, r: 0.5 })
    plate(x + 40, y + 40, w * 0.6 - 92, h - 80, { from: PLATE, to: PLATE - 22, cut: 30, edge: 6, r: 0.36 })
    for (let i = 0; i < 4; i++) p.fill(cutBox(x + w * 0.6 - 8, y + 40 + i * 116, 16, 70, 4), UP, { r: 0.3, m: 1, c: INK.steel })
    bolts(x + w * 0.6 + 42, y + 34, w * 0.4 - 72, h - 68, 3, 4, 7)
    slats(x + w * 0.6 + 86, y + 110, w * 0.4 - 160, 110, 5)
    plate(x + w * 0.6 + 86, y + 290, w * 0.4 - 160, 110, { from: PLATE, to: UP, cut: 14, edge: 6, c: INK.base })
    label(x + 70, y + h - 110)
  }
  { // the big grille
    const [x, y, w, h] = at('vent')
    plate(x, y, w, h, { cut: 40, edge: 7, c: INK.dark })
    slats(x + 70, y + 70, w * 0.46, h - 140, 11)
    slats(x + w * 0.46 + 110, y + 70, w * 0.54 - 180, h * 0.42, 6)
    plate(x + w * 0.46 + 110, y + h * 0.62, w * 0.54 - 180, h * 0.24, { from: PLATE, to: UP, cut: 16, edge: 6, c: INK.pale })
    bolts(x + 34, y + 34, w - 68, h - 68, 6, 3, 8)
    hazard(x + w * 0.46 + 120, y + h * 0.66 + 8, w * 0.54 - 200, 26)
  }
  { // a hatch, bolted down
    const [x, y, w, h] = at('hatch')
    plate(x, y, w, h, { cut: 30, edge: 7 })
    const a = x + 90, b = y + 56, ww = w - 420, hh = h - 112
    plate(a, b, ww, hh, { from: PLATE, to: GROOVE - 10, cut: 60, edge: 6, c: INK.black, r: 0.7 })
    plate(a + 14, b + 14, ww - 28, hh - 28, { from: GROOVE, to: UP + 10, cut: 52, edge: 9, c: INK.pale, r: 0.36 })
    plate(a + 90, b + 80, ww - 180, hh - 160, { from: UP + 10, to: PLATE, cut: 30, edge: 7, c: INK.dark, r: 0.45 })
    for (const s of [0.24, 0.64]) p.fill(cutBox(a + ww * s, b + hh / 2 - 12, 70, 24, 8), HIGH, { r: 0.22, m: 1, c: INK.steel })
    bolts(a + 48, b + 42, ww - 96, hh - 84, 5, 0, 9, UP + 10)
    plate(x + w - 280, y + 70, 200, 150, { from: PLATE, to: GROOVE, cut: 12, edge: 5, c: INK.black })
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) p.fill(cutBox(x + w - 262 + i * 58, y + 90 + j * 58, 46, 46, 5), PLATE + 10, { r: 0.45, m: 0.3, c: j ? INK.dark : INK.pale })
    slats(x + w - 280, y + 280, 200, 120, 4)
    hazard(x + 24, y + 80, 36, h - 160, 22)
  }
  { // stiffened sheet
    const [x, y, w, h] = at('ribs')
    plate(x, y, w, h, { cut: 20, edge: 7, c: INK.dark, r: 0.5 })
    for (let i = 0; i < 7; i++) {
      const a = x + 60 + i * (w - 120) / 7
      plate(a, y + 50, 78, h - 100, { from: PLATE, to: HIGH - 14, cut: 24, edge: 16, c: INK.base, r: 0.36, m: 0.65 })
    }
    p.fill(cutBox(x + 40, y + h / 2 - 22, w - 80, 44), GROOVE + 10, { r: 0.6, m: 0.4, c: INK.black })
    p.fill(cutBox(x + 40, y + h / 2 - 12, w - 80, 24), PLATE + 26, { r: 0.28, m: 0.9, c: INK.steel })
    bolts(x + 28, y + 28, w - 56, h - 56, 9, 0, 6)
  }
  { // a round port, dogged shut
    const [x, y, w, h] = at('port'), a = x + w / 2, b = y + h / 2
    plate(x, y, w, h, { cut: 60, edge: 7 })
    p.fill(disc(a, b, 188), GROOVE, { r: 0.7, m: 0.4, c: INK.black })
    for (let i = 0; i < 10; i++) p.fill(disc(a, b, 178 - i * 1.4), GROOVE + i * 11, { r: 0.35, m: 0.75, c: INK.pale })
    for (let i = 0; i < 8; i++) p.fill(disc(a, b, 122 - i * 1.4), UP + 24 - i * 13, { r: 0.42, m: 0.6, c: INK.dark })
    for (let i = 0; i < 12; i++) bolt(a + Math.cos(i * Math.PI / 6) * 144, b + Math.sin(i * Math.PI / 6) * 144, 9, UP + 10)
    for (const s of [0, 1, 2]) {
      const q = s * Math.PI * 2 / 3 + 0.5, c = Math.cos(q), d = Math.sin(q)
      p.fill(shape([[a - d * 9, b + c * 9], [a + c * 96 - d * 9, b + d * 96 + c * 9], [a + c * 96 + d * 9, b + d * 96 - c * 9], [a + d * 9, b - c * 9]]), HIGH - 20, { r: 0.25, m: 1, c: INK.steel })
    }
    p.fill(disc(a, b, 26), HIGH, { r: 0.25, m: 1, c: INK.steel })
    bolts(x + 40, y + 40, w - 80, h - 80, 2, 0, 9)
  }
  { // cross-braced
    const [x, y, w, h] = at('brace')
    plate(x, y, w, h, { cut: 24, edge: 7, c: INK.base })
    const k = 44, d = 92
    for (const s of [[[k + d, k], [w - k - d, k], [w / 2, h / 2 - d / 1.6]], [[k + d, h - k], [w - k - d, h - k], [w / 2, h / 2 + d / 1.6]],
                     [[k, k + d], [k, h - k - d], [w / 2 - d / 1.6, h / 2]], [[w - k, k + d], [w - k, h - k - d], [w / 2 + d / 1.6, h / 2]]]) {
      const pts = s.map(([a, b]) => [x + a, y + b]), cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3, cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3
      for (let i = 0; i < 7; i++) p.fill(shape(pts.map(([a, b]) => [a + (cx - a) * i * 0.014, b + (cy - b) * i * 0.014])), PLATE - i * 11, { r: 0.5, m: 0.4, c: INK.dark })
    }
    bolt(x + w / 2, y + h / 2, 20); bolts(x + 34, y + 34, w - 68, h - 68, 2, 0, 9)
  }
  { // four runs of conduit in a tray, clamped
    const [x, y, w, h] = at('pipes')
    plate(x - 7, y, w + 14, h, { to: GROOVE - 34, edge: 5, c: INK.black, r: 0.75, m: 0.3 })
    let yy = y + 20
    for (const [d, c, r] of [[62, INK.pale, 0.3], [34, INK.ochre, 0.45], [34, INK.dark, 0.4], [54, INK.steel, 0.28]]) {
      for (let i = 0; i < d; i++) {
        const q = (i + 0.5) / d * 2 - 1
        p.fill(cutBox(x - 7, yy + i, w + 14, 1.5), GROOVE - 30 + Math.sqrt(1 - q * q) * d * 1.9, { r, m: 0.75, c })
      }
      yy += d + 8
    }
    for (const s of [0.12, 0.62]) {
      plate(x + w * s, y + 8, 44, h - 16, { from: PLATE, to: HIGH + 14, cut: 8, edge: 5, c: INK.dark, r: 0.4 })
      bolt(x + w * s + 22, y + 26, 7, HIGH); bolt(x + w * s + 22, y + h - 26, 7, HIGH)
    }
  }
  { // the plain strip that frames a wall, and what every rail and box is cut from
    const [x, y, w, h] = at('trim')
    plate(x - 7, y, w + 14, h, { edge: 7, c: INK.dark, r: 0.38, m: 0.7 })
    plate(x + 40, y + 60, w - 80, h - 120, { from: PLATE, to: PLATE - 30, cut: 20, edge: 6, c: INK.black, r: 0.5 })
    for (let i = 0; i < 6; i++) plate(x + 70 + i * 152, y + 82, 110, h - 164, { from: PLATE - 30, to: PLATE + 6, cut: 8, edge: 5, c: i === 2 ? INK.pale : INK.dark, r: 0.36 })
    bolts(x + 22, y + 30, w - 44, h - 60, 9, 0, 6)
  }
  return p
}

export const NOISE = /* glsl */ `
precision highp float;
varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 71.7)); }
// Value noise that repeats every per cells, so what it paints tiles.
float vn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(vec2 p, vec2 per) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * vn(p, per); p = p * 2.0 + 17.0; per *= 2.0; a *= 0.52; }
  return s;
}
`

// PASS 0: slope.xy, roughness, occlusion. PASS 1: colour, bareness.
const KIT_FRAG = NOISE + /* glsl */ `
uniform sampler2D tShape, tInk;
uniform int uPass;
const float DEPTH = 0.12, SIZE = ${SHEET.toFixed(1)}, PX = 1.0 / ${N}.0;
float swell(vec2 u) { return vn(u * 8.0, vec2(8.0)) + 0.5 * vn(u * 17.0 + 3.0, vec2(17.0)) + 0.07 * vn(u * 41.0 + 5.0, vec2(41.0)); }
float H(vec2 uv, float lod) { return textureLod(tShape, uv, lod).r; }
void main() {
  vec3 s = textureLod(tShape, vUv, 0.0).rgb;
  float h0 = s.r;
  // Dirt sits where the surface is lower than what is round it; paint goes from where it is higher.
  float low = max(0.0, H(vUv, 3.0) - h0) * 1.3 + max(0.0, H(vUv, 4.5) - h0) * 1.6 + max(0.0, H(vUv, 6.0) - h0) * 1.0;
  float ao = clamp(1.0 - low * 1.35, 0.12, 1.0);
  float edge = max(0.0, h0 - H(vUv, 2.2));
  float cloud = fbm(vUv * 9.0, vec2(9.0)), fine = fbm(vUv * 60.0 + 3.0, vec2(60.0));
  float worn = smoothstep(0.030, 0.085, edge * (0.45 + 1.1 * fine) + 0.02 * (cloud - 0.5));
  // Long scuffs, both ways across the plate, in patches.
  float scuff = smoothstep(0.72, 0.86, vn(vUv * vec2(26.0, 620.0), vec2(26.0, 620.0))) * smoothstep(0.52, 0.68, fbm(vUv * 7.0 + 40.0, vec2(7.0)));
  scuff += smoothstep(0.74, 0.88, vn(vUv * vec2(540.0, 22.0), vec2(540.0, 22.0))) * smoothstep(0.56, 0.7, fbm(vUv * 6.0 + 80.0, vec2(6.0)));
  scuff = clamp(scuff, 0.0, 1.0) * smoothstep(0.75, 0.97, ao);
  float bare = max(worn, scuff * 0.35);
  if (uPass == 0) {
    vec2 e = vec2(PX * 1.25, 0.0);
    vec2 d = vec2(H(vUv + e.xy, 0.0) - H(vUv - e.xy, 0.0), H(vUv + e.yx, 0.0) - H(vUv - e.yx, 0.0));
    vec2 w = vec2(H(vUv + e.xy * 3.0, 1.0) - H(vUv - e.xy * 3.0, 1.0), H(vUv + e.yx * 3.0, 1.0) - H(vUv - e.yx * 3.0, 1.0)) / 3.0;
    vec2 slope = mix(d, w, 0.45) * DEPTH / (2.5 * PX * SIZE);
    // Nothing this size is quite flat: a slow swell, which is what bends a reflection.
    vec2 q = vec2(0.002, 0.0);
    slope += vec2(swell(vUv + q.xy) - swell(vUv - q.xy), swell(vUv + q.yx) - swell(vUv - q.yx)) * 0.38;
    vec3 n = normalize(vec3(-slope, 1.0));
    float rough = s.g + (cloud - 0.5) * 0.36 + (fine - 0.5) * 0.1;
    rough = mix(rough, 0.3, bare * 0.8) + (1.0 - ao) * 0.3;
    gl_FragColor = vec4(sign(n.xy) * sqrt(abs(n.xy)) * 0.5 + 0.502, clamp(rough, 0.13, 0.95), ao);
  } else {
    vec3 c = texture2D(tInk, vUv).rgb;
    c *= 0.95 + 0.7 * cloud;
    c = mix(c, c * vec3(0.62, 0.52, 0.44), (1.0 - ao) * 0.55);              // grime
    c = mix(c, vec3(0.42, 0.44, 0.46) * (0.7 + 0.5 * fine), bare * 0.85);   // steel
    gl_FragColor = vec4(c, mix(s.b, 1.0, bare));
  }
  #include <colorspace_fragment>
}`

// The grain, close up: slope.xy, roughness, tone. Tiles every metre and a half.
const GRAIN_FRAG = NOISE + /* glsl */ `
float g(vec2 u) {
  return 0.55 * vn(u * vec2(10.0, 210.0), vec2(10.0, 210.0)) + 0.25 * vn(u * vec2(200.0), vec2(200.0)) + 0.6 * fbm(u * 24.0, vec2(24.0));
}
void main() {
  vec2 e = vec2(1.0 / 512.0, 0.0);
  vec2 d = vec2(g(vUv + e.xy) - g(vUv - e.xy), g(vUv + e.yx) - g(vUv - e.yx));
  float cloud = fbm(vUv * 5.0 + 9.0, vec2(5.0)), nick = smoothstep(0.78, 0.9, vn(vUv * vec2(18.0, 300.0) + 5.0, vec2(18.0, 300.0)));
  vec2 n = normalize(vec3(-d * 1.6, 1.0)).xy;
  gl_FragColor = vec4(sign(n) * sqrt(abs(n)) * 0.5 + 0.502, clamp(0.5 + (cloud - 0.5) * 1.6 - nick * 0.2, 0.0, 1.0), clamp(0.5 + (fbm(vUv * 11.0 + 31.0, vec2(11.0)) - 0.5) * 1.5 + nick * 0.2, 0.0, 1.0));
}`

export const CELLS = /* glsl */ `
// Distance to the nearest wall between cells: broken faces, with cracks along them.
vec3 cells(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p), mg, mr; float md = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = hash2(mod(i + g, per)), r = g + o - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  float e = 8.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = mg + vec2(float(x), float(y)), o = hash2(mod(i + g, per)), r = g + o - f;
    if (dot(mr - r, mr - r) > 1e-5) e = min(e, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  vec2 id = mod(i + mg, per);
  return vec3(e, dot(mr, hash2(id + 3.3) - 0.5), hash(id));
}
`

// Stone, STONE metres to the tile: its height, once, and then what follows from it.
export const STONE = 4
const HEIGHT_FRAG = NOISE + CELLS + /* glsl */ `
float height(vec2 u) {
  vec2 w = u + (vec2(fbm(u * 5.0, vec2(5.0)), fbm(u * 5.0 + 2.5, vec2(5.0))) - 0.5) * 0.22;
  vec3 a = cells(w * 4.0, vec2(4.0)), b = cells(w * 13.0 + 0.5, vec2(13.0));
  float h = 0.55 * fbm(u * 4.0, vec2(4.0));
  h += 0.75 * a.y + 0.16 * a.z;                       // slabs, each leaning its own way
  h += 0.22 * b.y + 0.05 * b.z;                       // chips
  h -= 0.05 * (1.0 - smoothstep(0.0, 0.04, a.x)) * smoothstep(0.45, 0.65, fbm(u * 6.0 + 4.0, vec2(6.0)));
  h += 0.10 * fbm(u * 40.0, vec2(40.0));
  float pit = vn(u * 46.0, vec2(46.0));
  return h - 0.05 * smoothstep(0.72, 0.9, pit);
}
void main() { gl_FragColor = vec4(height(vUv), 0.0, 0.0, 1.0); }`

// PASS 0: slope.xy, roughness, occlusion. PASS 1: colour, height.
const STONE_FRAG = NOISE + /* glsl */ `
uniform int uPass;
uniform sampler2D tHeight;
float height(vec2 u) { return textureLod(tHeight, u, 0.0).r; }
void main() {
  vec2 e = vec2(1.0 / 1024.0, 0.0);
  float h = height(vUv);
  vec2 f = e * 14.0;
  float round_ = 0.25 * (height(vUv + f.xy) + height(vUv - f.xy) + height(vUv + f.yx) + height(vUv - f.yx));
  float ao = clamp(1.0 - max(0.0, round_ - h) * 6.0, 0.25, 1.0), top = smoothstep(0.02, 0.10, h - round_);
  float cloud = fbm(vUv * 3.0 + 7.0, vec2(3.0)), fine = fbm(vUv * 90.0, vec2(90.0));
  if (uPass == 0) {
    vec2 d = vec2(height(vUv + e.xy) - height(vUv - e.xy), height(vUv + e.yx) - height(vUv - e.yx));
    vec3 n = normalize(vec3(-d * 1024.0 / 2.0 * 0.15, 1.0));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, clamp(0.62 + (cloud - 0.5) * 0.7 - top * 0.14 + (1.0 - ao) * 0.25, 0.28, 1.0), ao);
  } else {
    vec3 c = mix(vec3(0.055, 0.064, 0.080), vec3(0.17, 0.188, 0.215), clamp(cloud * 1.3 - 0.15 + (h - 0.3) * 0.7, 0.0, 1.0));
    c *= 0.75 + 0.5 * fine;
    c = mix(c, vec3(0.34, 0.36, 0.39), top * 0.4);
    c = mix(c, vec3(0.15, 0.095, 0.06), smoothstep(0.55, 0.72, fbm(vUv * 6.0 + 60.0, vec2(6.0))) * 0.35); // rust in it
    gl_FragColor = vec4(c * mix(0.6, 1.0, ao), clamp(h, 0.0, 1.0));
  }
  #include <colorspace_fragment>
}`

/**
 * Stencils: a name for each panel (TORUS's are 24 numbers), six across, then hazard tape and a row of arrows.
 * Tape is on row `tape`, `long` times as long as it is wide; a number is twice `wide` as wide as it is tall.
 */
const STENCIL = { cols: 6, rows: 6, tape: 4, long: 12, wide: 1 }
export const drawStencils = (names, { rows, tape }) => () => {
  const W = 1536, H = 128 * rows
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  const cw = W / 6, ch = H / rows
  g.fillStyle = '#c3ccd4'; g.textBaseline = 'middle'; g.textAlign = 'center'
  g.font = `700 ${ch * 0.98}px "Arial Narrow", Arial, sans-serif`
  for (let i = 0; i < names.length; i++) {
    const x = (i % 6) * cw, y = ((i / 6) | 0) * ch
    g.fillText(names[i], x + cw * 0.42, y + ch * 0.54)
    g.fillRect(x + cw * 0.72, y + ch * 0.14, 8, ch * 0.72)
    for (let k = 0; k < 9; k++) g.fillRect(x + cw * 0.78 + (k % 3) * 14, y + ch * (0.18 + 0.24 * ((k / 3) | 0)), 8, ch * 0.12)
  }
  g.save(); g.beginPath(); g.rect(0, ch * tape + 4, W, ch - 8); g.clip()
  g.fillStyle = '#c08c1e'; g.fillRect(0, ch * tape, W, ch); g.fillStyle = '#14161a'
  for (let x = -ch; x < W + ch; x += 128) { g.beginPath(); g.moveTo(x, ch * (tape + 1)); g.lineTo(x + 64, ch * (tape + 1)); g.lineTo(x + 64 + ch, ch * tape); g.lineTo(x + ch, ch * tape); g.fill() }
  g.restore()
  g.fillStyle = '#c3ccd4'
  for (let i = 0; i < 12; i++) { const x = i * 128 + 20, y = ch * (tape + 1) + 14, h = ch - 28; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 34, y); g.lineTo(x + 80, y + h / 2); g.lineTo(x + 34, y + h); g.lineTo(x, y + h); g.lineTo(x + 46, y + h / 2); g.fill() }
  return c
}

/** TORUS's art. BLOCKS's is in src/hall-art.js, painted by the same shaders. */
export const WHEEL_ART = { kit: drawKit, height: HEIGHT_FRAG, stone: STONE_FRAG, stencils: drawStencils(Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0')), STENCIL), marks: STENCIL }

// LATTICE's: the same plating and no stone. Its joints are named by layer, A on cyan's side to C on amber's, and 1 to 9 across one.
const JOINTS = { cols: 6, rows: 7, tape: 5, long: 12, wide: 1 }
/** TORUS's sheet with four pieces of it drawn again, heavier and plainer: what edges a girder, what caps a joint, and two slabs with next to nothing on them ('big' and 'vent'), which is what a pilot is best seen against. */
function drawYard(p) {
  drawKit(p)
  const { plate, bolt, bolts } = tools(p), at = k => { const [x, y, w, h] = MODULES[k]; return [x * U + 7, y * U + 7, w * U - 14, h * U - 14] }
  { // a chord: one long angle, a bead down it, and rivets in pairs
    const [x, y, w, h] = at('trim')
    p.fill(cutBox(x - 7, y - 7, w + 14, h + 14), GROOVE, { r: 0.72, m: 0.2, c: INK.black })
    plate(x - 7, y, w + 14, h, { edge: 8, c: INK.dark, r: 0.40, m: 0.7 })
    plate(x - 7, y + 96, w + 14, 66, { from: PLATE, to: UP + 14, edge: 14, c: INK.base, r: 0.34, m: 0.7 })
    for (let i = 0; i < 8; i++) for (const s of [0, 34]) for (const yy of [y + 44, y + h - 44]) bolt(x + 50 + i * 128 + s, yy, 7)
    p.fill(cutBox(x + w / 2 - 5, y, 10, h), GROOVE, { r: 0.7, m: 0.3, c: INK.black })
  }
  { // a cap: a slab with a boss in the middle of it and a fist of a bolt in each corner
    const [x, y, w, h] = at('port')
    p.fill(cutBox(x - 7, y - 7, w + 14, h + 14), GROOVE, { r: 0.72, m: 0.2, c: INK.black })
    plate(x, y, w, h, { cut: 26, edge: 8, c: INK.base, r: 0.4 })
    plate(x + 74, y + 74, w - 148, h - 148, { from: PLATE, to: UP + 10, cut: 70, edge: 14, c: INK.dark, r: 0.36 })
    plate(x + 170, y + 170, w - 340, h - 340, { from: UP + 10, to: PLATE - 20, cut: 34, edge: 9, c: INK.black, r: 0.55 })
    for (const a of [44, w - 44]) for (const b of [44, h - 44]) bolt(x + a, y + b, 19)
    bolts(x + 120, y + 100, w - 240, h - 200, 4, 0, 8, UP + 10)
  }
  for (const k of ['big', 'vent']) { // a slab: its edge, one shallow step, a bolt in each corner
    const [x, y, w, h] = at(k)
    p.fill(cutBox(x - 7, y - 7, w + 14, h + 14), GROOVE, { r: 0.72, m: 0.2, c: INK.black })
    plate(x, y, w, h, { cut: 40, edge: 7, c: INK.base, r: 0.44 })
    plate(x + 58, y + 58, w - 116, h - 116, { from: PLATE, to: PLATE + 12, cut: 56, edge: 8, c: INK.base, r: 0.40 })
    for (const a of [32, w - 32]) for (const b of [32, h - 32]) bolt(x + a, y + b, 9)
  }
  return p
}
export const YARD_ART = { kit: drawYard, stencils: drawStencils([...'ABC'].flatMap(l => Array.from({ length: 9 }, (_, i) => l + (i + 1))), JOINTS), marks: JOINTS }

const canvasTex = (c, srgb = false) => {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

/**
 * Paints it, in pieces (Station.bake): asks the driver for its programs, waits for
 * them and whatever else was asked for before it, and returns the textures, with a
 * dispose() that frees every one. Left half way, it frees them itself. `drawn` is
 * what to paint: WHEEL_ART's shape, with or without a stone.
 */
export function* stationArt(renderer, drawn) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), cam = new THREE.Camera()
  quad.frustumCulled = false
  const shader = (fragmentShader, uniforms = {}) => new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  })
  const kit = shader(KIT_FRAG, { tShape: { value: null }, tInk: { value: null }, uPass: { value: 0 } })
  const stone = drawn.stone && shader(drawn.stone, { tHeight: { value: null }, uPass: { value: 0 } })
  const grain = shader(GRAIN_FRAG), height = stone && shader(drawn.height), all = [kit, grain, height, stone].filter(Boolean)
  for (const m of all) { quad.material = m; renderer.compile(quad, cam) }

  const made = [], canvases = []
  let out = null
  const draw = (mat, size, { pass = 0, srgb = false, type = THREE.UnsignedByteType } = {}) => {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      type, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
      colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
    })
    if (mat.uniforms.uPass) mat.uniforms.uPass.value = pass
    quad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(quad, cam)
    made.push(rt)
    return rt.texture
  }
  const upload = (c, srgb) => { const t = canvasTex(c, srgb); canvases.push(t); renderer.initTexture(t); return t }
  const free = () => { for (const t of made) t.dispose() }
  try {
    yield* takeUp(renderer)
    const pen = new Pen(N), got = {}
    drawn.kit(pen)
    yield
    kit.uniforms.tShape.value = upload(pen.hc)
    yield fence(renderer)
    kit.uniforms.tInk.value = upload(pen.cc, true)
    yield fence(renderer)
    if (stone) stone.uniforms.tHeight.value = draw(height, 1024, { type: THREE.HalfFloatType })
    for (const [name, ...how] of [
      ['kitA', kit, N], ['kitB', kit, N, { pass: 1, srgb: true }], ['grain', grain, 512],
      ...stone ? [['stoneA', stone, 1024], ['stoneB', stone, 1024, { pass: 1, srgb: true }]] : [],
    ]) { yield fence(renderer); got[name] = draw(...how) }
    yield fence(renderer)
    got.stencil = canvasTex(drawn.stencils(), true)
    got.stencil.anisotropy = 8
    made.push(got.stencil)
    renderer.initTexture(got.stencil)
    if (stone) made.shift().dispose() // the stone's height
    out = got
    out.dispose = free
    return out
  } finally {
    if (!out) free()
    for (const t of canvases) t.dispose()
    for (const m of all) m.dispose()
    quad.geometry.dispose()
  }
}
