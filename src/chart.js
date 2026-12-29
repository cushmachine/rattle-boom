import * as THREE from 'three'
import { canvas2d } from './world.js'
import { mulberry32 } from './rng.js'

// What the low looks of BIG STAR (chamber-low.js), CORNER (metro-low.js), LANE (barrel-low.js) and AIRLOCK (dock-low.js) are painted with:
// their light never moves, so it is painted once on a chart, and drawn unlit, with one
// small tile of plate over it. The last three's shapes are flat pieces laid over that (Laid),
// so their edges are as sharp as the screen is.

export const srgb = x => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.min(x, 1) ** (1 / 2.4) - 0.055)

let _tile = null
/** A plate: its joint, its edge and four bolts. Nearly white, as the chart has the colour. */
export function tile() {
  if (_tile) return _tile
  const n = 128, [c, g] = canvas2d(n), rng = mulberry32(9)
  g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, n, n)
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,255,255'},.05)`; const x = rng() * n, y = rng() * n, w = 4 + rng() * 26; g.fillRect(x, y, w, 1 + rng() * 3) }
  g.strokeStyle = '#5a5a5a'; g.lineWidth = 3; g.strokeRect(0, 0, n, n)
  g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.strokeRect(3.5, 3.5, n - 7, n - 7)
  g.fillStyle = '#8c8c8c'; for (const x of [9, n - 9]) for (const y of [9, n - 9]) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill() }
  _tile = new THREE.CanvasTexture(c)
  _tile.wrapS = _tile.wrapT = THREE.RepeatWrapping
  _tile.colorSpace = THREE.SRGBColorSpace
  _tile.anisotropy = 4
  _tile.userData.shared = true
  return _tile
}

/** What wears it. `seen`: what a full chart is worth; `plate`: the tile over it. */
export function chartMaterial(canvas, seen, plate = tile()) {
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.channel = 1
  map.anisotropy = 4
  return new THREE.MeshBasicMaterial({ map: plate, lightMap: map, lightMapIntensity: Math.PI * seen, vertexColors: true })
}

const _p = new THREE.Vector3()
/** Put a mesh World made in it: `at(i, p)` is where a corner is on the chart, and on the tile; `colour(i)` what it is tinted. */
export function lay(world, mesh, mat, at, colour = null) {
  const pos = mesh.geometry.attributes.position, uv = [], uv1 = [], col = []
  for (let i = 0; i < pos.count; i++) {
    const [x, y, u, v] = at(i, _p.fromBufferAttribute(pos, i))
    uv1.push(x, y); uv.push(u, v); col.push(...colour ? colour(i) : [1, 1, 1])
  }
  for (const [name, a, k] of [['uv', uv, 2], ['uv1', uv1, 2], ['color', col, 3]]) mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
  if (mesh.material !== world._rockMat) mesh.material.dispose()
  mesh.material = mat
}

/** A flat piece of a room and its place on a chart `wide` by `tall` px: where a and b metres from its middle is, in the world and there. */
export const piece = (c, wide, tall = wide) => Object.assign(c, {
  at: (a, b, h = 0) => c.o.clone().addScaledVector(c.u, a).addScaledVector(c.v, b).addScaledVector(c.n, h),
  on: (a, b) => [(c.x + 0.5 + (a / c.hu + 1) / 2 * (c.w - 1)) / wide, 1 - (c.y + 0.5 + (1 - b / c.hv) / 2 * (c.h - 1)) / tall],
})

export const PALE = [0.98, 1.01, 1.07], DARKER = [0.30, 0.36, 0.50], MIDDLE = [0.46, 0.48, 0.54], RAIL = [0.86, 0.89, 0.95] // of a plate: what frames, what is let in, shutters, rails

/** Flat pieces laid on what a chart has the light of, in the order they come. */
export class Laid {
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

/** Four plates, 5 m by 4.67 each, nearly white, as the chart has the colour: a joint, a flange, and the sockets it was lifted by. */
let _plates = null
export function plates() {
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

/** Off the chart; by the lamp you carry, a little more; and `self` of its own, for paint that is read in the dark. One program for all of it, and one for all that has `air`, [its colour, how fast a metre of it takes a thing's place], for three's fog. AIRLOCK's has a third, { name, pars, main }: what it is like close by, if not milled as here. */
export function worn(mat, carry, self = 0, air = null) {
  if (air) mat.fog = false
  const own = air?.[2]
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uCarry: carry, uSelf: { value: self } })
    sh.vertexShader = 'varying vec3 vAt;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = 'uniform vec4 uCarry; uniform float uSelf; varying vec3 vAt;\n' + sh.fragmentShader.replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', `vec3 outgoingLight = reflectedLight.indirectDiffuse, mine = uCarry.xyz - vAt; float m2 = dot(mine, mine);
      outgoingLight += diffuseColor.rgb * (vec3(0.72, 0.84, 1.0) * uCarry.w / (m2 + 4.0) + vec3(0.88, 1.0, 1.06) * uSelf);`)
    if (air) sh.fragmentShader = (own ? own.pars : 'float milled(float x) { float i = floor(x), f = fract(x); vec2 h = fract(vec2(i, i + 1.0) * 0.1031); h *= h + 33.33; h *= h + h; h = fract(h); return mix(h.x, h.y, f * f * (3.0 - 2.0 * f)); }\n') + sh.fragmentShader.replace('#include <opaque_fragment>', `
${own ? own.main : `      { // Close by, or through a scope, how it was milled: fine lines, as fine as the screen shows, in two sizes with a way between them (barrel-mat.js has the same).
        float line = dot(vAt, vec3(0.31, 0.87, 0.39)), f = max(fwidth(line), 1e-5), near_ = smoothstep(0.007, 0.003, f);
        if (near_ > 0.0) { float size = log2(0.4 / f), k = exp2(floor(size)); outgoingLight *= 1.0 + (mix(milled(line * k), milled(line * k * 2.0), fract(size)) - 0.5) * 0.24 * near_; }
      }`}
      outgoingLight = mix(outgoingLight, vec3(${air[0].join(', ')}), 1.0 - exp(-min(distance(cameraPosition, vAt), 400.0) * ${air[1]}));\n#include <opaque_fragment>`)
  }
  mat.customProgramCacheKey = () => own ? own.name : air ? 'laid-air' : 'laid'
  return mat
}

export const PAPER = 0.045         // m that paint and tubes stand off the plates

/** Paint on a flat piece { at, u, v, n } (face.js), its corners from the lower left as metro-art.js signsOn says it lies; `part`: from where to where along it. */
export function signAt(f, x, y, w, h, way, [t0, t1] = [0, 1]) {
  const right = way ? f.u.clone().multiplyScalar(way[0]).addScaledVector(f.v, way[1]) : f.v.clone().cross(f.n), top = way ? f.n.clone().cross(right) : f.v, m = f.at(x, y, PAPER)
  return [[t0, -1], [t1, -1], [t1, 1], [t0, 1]].map(([i, j]) => m.clone().addScaledVector(right, (2 * i - 1) * w).addScaledVector(top, j * h))
}
