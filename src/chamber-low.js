import * as THREE from 'three'
import { CYAN, AMBER, canvas2d } from './world.js'
import { mulberry32 } from './rng.js'
import { AWAY, BETWEEN, CRACKS, DARK, HALF, HEART, R, fins, glow, lantern } from './core.js'

// BIG STAR on the low look: the same reactor as src/chamber.js, under the same light,
// for next to nothing. What it is lit by never moves, so all of it is painted once:
// a chart of the six walls and the core's six faces, and on the blocks a colour at
// each corner. It is drawn unlit, one material and one small tile of plate over it.

const CELL = 256, COLS = 3, ROWS = 4                 // px to a chart; six walls, then the core's six
const PX = 128                                       // of a wall's light, before it is laid over its picture
const GRID = 48                                      // and how many times across it is asked what stands in the way
const METAL = [0.080, 0.081, 0.084]                  // what the high look's plate comes to, a stride off
const neon = () => [CYAN, AMBER].map(c => new THREE.Color(c).toArray()) // world.js is not up yet as this is read
const SEEN = 2                                       // what a full chart is worth: eight bits go further on something this dark

const srgb = x => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.min(x, 1) ** (1 / 2.4) - 0.055)
const across = axis => axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1] // a core face's two sides, as core.js has them

let NEON = null
/** How much of the core shows from p, past the blocks: 0 to 1. Its light is as big as its shadows' edges are soft. */
function shows({ shade }, p, n) {
  let s = 0
  if (p.dot(n) < 0) for (let i = 0; i < 4; i++) {
    const x = (i & 1 ? 1 : -1) * R * 0.6, y = (i & 2 ? 1 : -1) * R * 0.6, z = (i === 0 || i === 3 ? 1 : -1) * R * 0.6
    if (shade.clear(p.x + n.x * 0.02, p.y + n.y * 0.02, p.z + n.z * 0.02, x - p.x, y - p.y, z - p.z, 1)) s += 0.25
  }
  return s
}

/** The light on plate at p facing n, where `s` of the core shows, by the same sums as the shader's (chamber-mat.js). */
function lit(world, back, p, n, v, s) {
  const d = p.length()
  let k = 0
  if (s) { v.copy(p).applyQuaternion(back); s *= BETWEEN + (1 - BETWEEN) * lantern(v.x, v.y, v.z); k = -s * p.dot(n) / d / (1 + d * d / (AWAY * AWAY)) }
  const end = p.z < 0 ? 0 : 1, H = world.gates[1].pos.z + 0.8, z = (end ? H + 1.5 : -H - 1.5) - p.z
  const x = Math.max(-24, Math.min(24, p.x)) - p.x, y = Math.max(-13, Math.min(13, p.y)) - p.y, d2 = x * x + y * y + z * z
  const gate = Math.max(x * n.x + y * n.y + z * n.z, 0) * Math.abs(z) / d2 * (end ? 114 : 190) / (d2 + 260), c = glow(s), near = (NEON ??= neon())[end]
  return METAL.map((m, i) => m * (c[i] * k + DARK[i] * 1.1 + near[i] * gate))
}

/** The same shapes as the high look has, in greys: k as in Chamber._wall, u from cyan's end to amber's. */
function shapes(g, k, H) {
  const S = CELL / (2 * H), X = u => (u + H) * S, Y = v => (H - v) * S
  const line = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = w * S; g.beginPath(); pts.forEach(([u, v], i) => i ? g.lineTo(X(u), Y(v)) : g.moveTo(X(u), Y(v))); g.stroke() }
  const ring = (u, v, r, w, c) => { g.strokeStyle = c; g.lineWidth = w * S; g.beginPath(); g.arc(X(u), Y(v), r * S, 0, 7); g.stroke() }
  const disc = (u, v, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(X(u), Y(v), r * S, 0, 7); g.fill() }
  const pale = '#dfe2ea', dark = '#4a4c55', rib = (p, q, w, band) => { line([p, q], 2 * (w + band), pale); line([p, q], 2 * w, dark) }
  const rng = mulberry32(0x70c05 + k)
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) { const c = 168 + 40 * rng() | 0; g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(i * CELL / 10, j * CELL / 10, CELL / 10 + 1, CELL / 10 + 1) }
  if (k > 3) { // a gate's wall: braces out to its corners, dark plate round the gate
    for (const s of [-1, 1]) for (const t of [-1, 1]) rib([s * 41, t * 28], [s * 62, t * 62], 0.7, 1.8)
    g.fillStyle = '#6a6d78'; g.fillRect(X(-39.6), Y(26.4), 79.2 * S, 52.8 * S)
    return
  }
  for (const s of [-1, 1]) rib([s * 48, -H], [s * 48, H], 0.55, 1.5)
  if (k === 0) {
    ring(0, 0, 37, 6.4, pale); ring(0, 0, 37, 1.9, dark); ring(0, 0, 17, 4.2, pale); ring(0, 0, 17, 1.4, dark)
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3, c = Math.cos(a), d = Math.sin(a); rib([c * 19.2, d * 19.2], [c * 33.7, d * 33.7], 0.5, 1.2) }
    disc(0, 0, 8.3, pale); disc(0, 0, 6.5, dark)
  } else if (k === 1) for (let i = -3; i <= 3; i++) rib([i * 11.6, -H], [i * 11.6, H], 1.35, i % 2 ? 0.8 : 1.6)
  else if (k === 2) for (const a of [-29, 0, 29]) for (const b of [-36, 0, 36]) { disc(a, b, 9.2, pale); disc(a, b, 7.2, dark) }
  else {
    for (const s of [-1, 1]) for (const t of [-1, 1]) rib([s * 8, t * 11], [s * 42.2, t * 57.6], 0.95, 2.2)
    disc(0, 0, 12.9, pale); disc(0, 0, 9.5, '#c4c6ce'); ring(0, 0, 8.8, 1.4, dark)
  }
}

/**
 * The light standing in the air over each crack: a sheet of it, spreading as it goes
 * out from the middle and gone five metres off. On both looks. It hides nobody: it is added to what is behind it.
 */
export function shafts(core) {
  const pos = [], col = [], rows = [[1, 0.070], [1.03, 0.034], [1.09, 0.008], [1.25, 0]], ends = [[0, 0], [0.12, 1], [0.88, 1], [1, 0]]
  CRACKS.forEach((list, f) => {
    const axis = f >> 1, [a, b] = across(axis), at = new THREE.Vector3()
    for (const [u0, v0, u1, v1, w0, w1] of list) for (const side of w0 > 0.35 ? [-0.8, 0.8] : [0]) { // from near each lip, so it has a thickness
      const L = Math.hypot(u1 - u0, v1 - v0), put = (j, i) => {
        const [t, e] = ends[j], [k, c] = rows[i], w = side * (w0 + (w1 - w0) * t)
        at.set(0, 0, 0).setComponent(axis, f & 1 ? HALF : -HALF).setComponent(a, u0 + (u1 - u0) * t - (v1 - v0) / L * w).setComponent(b, v0 + (v1 - v0) * t + (u1 - u0) / L * w).multiplyScalar(k).applyQuaternion(core.q)
        pos.push(at.x, at.y, at.z); col.push(...HEART.map(x => x * c * e))
      }
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) put(j + x, i + y)
    }
  })
  const g = new THREE.BufferGeometry()
  for (const [name, a] of [['position', pos], ['color', col]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3))
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false }))
}

let _tile = null
/** A plate: its joint, its edge and four bolts. Nearly white, as the chart has the colour. */
function tile() {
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

/** Paint the room World has built, and what is in it. */
export function* dressLow(world) {
  const chart = document.createElement('canvas'), g = (chart.width = COLS * CELL, chart.height = ROWS * CELL, chart.getContext('2d'))
  const [core, ...blocks] = world.blocks, back = core.q.clone().invert(), p = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3(), H = world.gates[1].pos.z + 0.8
  const map = new THREE.CanvasTexture(chart), mat = new THREE.MeshBasicMaterial({ map: tile(), lightMap: map, lightMapIntensity: Math.PI * SEEN, vertexColors: true })
  map.colorSpace = THREE.SRGBColorSpace
  mat.worn = world.envMap // the bodies' reflection: nothing here shows it, but this is where main.js looks for what to free
  map.channel = 1
  map.anisotropy = 4
  const css = (c, k = 1) => `rgb(${c.map(x => srgb(x * k / SEEN) | 0).join()})`
  const cell = i => [i % COLS, i / COLS | 0]
  /** Give a mesh its place on the chart, and its plate: `at(p)` -> [chart, u, v] -1 to 1, `size` m of plate to a tile. */
  const wear = (mesh, at, half, size, colour) => {
    const pos = mesh.geometry.attributes.position, uv = [], uv1 = [], col = []
    for (let i = 0; i < pos.count; i++) {
      const [c, a, b] = at(i, p.fromBufferAttribute(pos, i)), [x, y] = cell(c), e = 1 - 1.5 / CELL
      uv.push((a + 1) * half / size, (b + 1) * half / size)
      uv1.push((x + (a * e + 1) / 2) / COLS, 1 - (y + (1 - b * e) / 2) / ROWS)
      col.push(...colour ? colour(i) : [1, 1, 1])
    }
    for (const [name, a, k] of [['uv', uv, 2], ['uv1', uv1, 2], ['color', col, 3]]) mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
    if (mesh.material !== world._rockMat) mesh.material.dispose()
    mesh.material = mat
  }

  // The walls: their picture, and their light over it.
  const [lc, lg] = canvas2d(PX)
  for (const wall of world.surfaces.filter(s => world.roomQuads.some(q => q.wall === s))) {
    const q = world.roomQuads.find(q => q.wall === wall), axis = Math.abs(q.n.x) > 0.5 ? 0 : Math.abs(q.n.y) > 0.5 ? 1 : 2, k = axis * 2 + (q.n.getComponent(axis) < 0 ? 1 : 0)
    const [ua, va] = axis === 2 ? [0, 1] : [2, axis === 1 ? 0 : 1], [cx, cy] = cell(k)
    g.save(); g.translate(cx * CELL, cy * CELL); g.beginPath(); g.rect(0, 0, CELL, CELL); g.clip()
    shapes(g, k, H)
    const im = lg.createImageData(PX, PX), seen = new Float32Array((GRID + 1) ** 2)
    const place = (i, j) => p.set(0, 0, 0).setComponent(axis, -q.n.getComponent(axis) * H).setComponent(ua, (i * 2 - 1) * H).setComponent(va, (1 - j * 2) * H)
    for (let j = 0; j <= GRID; j++) { for (let i = 0; i <= GRID; i++) seen[j * (GRID + 1) + i] = shows(world, place(i / GRID, j / GRID), q.n); if (j % 16 === 15) yield }
    for (let j = 0; j < PX; j++) {
      for (let i = 0; i < PX; i++) {
        const x = (i + 0.5) / PX * GRID, y = (j + 0.5) / PX * GRID, a = x | 0, b = (y | 0) * (GRID + 1), k = x - a, m = y - (y | 0)
        const s = (seen[a + b] * (1 - k) + seen[a + b + 1] * k) * (1 - m) + (seen[a + b + GRID + 1] * (1 - k) + seen[a + b + GRID + 2] * k) * m
        const c = lit(world, back, place((i + 0.5) / PX, (j + 0.5) / PX), q.n, v, s), o = (j * PX + i) * 4
        for (let m = 0; m < 3; m++) im.data[o + m] = srgb(c[m] * 1.9 / SEEN) // 1.9: the greys it is laid over
        im.data[o + 3] = 255
      }
      if (j % 32 === 31) yield
    }
    lg.putImageData(im, 0, 0)
    g.globalCompositeOperation = 'multiply'
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
    g.drawImage(lc, 0, 0, CELL, CELL)
    g.globalCompositeOperation = 'source-over'
    if (axis === 2) { // what is behind a gate's sheet of light
      g.fillStyle = css((NEON ??= neon())[k & 1], 0.16)
      g.fillRect((1 - 29 / H) * CELL / 2, (1 - 18 / H) * CELL / 2, 29 / H * CELL, 18 / H * CELL)
    }
    if (axis < 2) for (const s of [-1, 1]) { // the gates' lights in the ribs
      g.fillStyle = css((NEON ??= neon())[s < 0 ? 0 : 1], 0.8)
      g.fillRect((s * 48 / H + 1) * CELL / 2 - 0.6, (1 - 11 / H) * CELL / 2, 1.2, 11 / H * CELL)
    }
    g.restore()
    wear(wall, (i, p) => [k, p.getComponent(ua) / H, p.getComponent(va) / H], H, 6.6)
  }
  yield

  // The core: dark armour, the light off its cracks, and the cracks.
  CRACKS.forEach((list, f) => {
    const [cx, cy] = cell(6 + f), S = CELL / (2 * HALF)
    g.save(); g.translate(cx * CELL, cy * CELL); g.beginPath(); g.rect(0, 0, CELL, CELL); g.clip()
    g.fillStyle = css(METAL.map((m, i) => m * DARK[i]), 0.9); g.fillRect(0, 0, CELL, CELL)
    g.globalCompositeOperation = 'lighten'
    const draw = (grow, style) => { g.fillStyle = style; for (const [u0, v0, u1, v1, w0, w1] of list) {
      const L = Math.hypot(u1 - u0, v1 - v0), t = [(u1 - u0) / L, (v1 - v0) / L], s = [-t[1], t[0]]
      const q = (u, v, w, e) => [(u + s[0] * w + t[0] * e * grow + HALF) * S, (HALF - (v + s[1] * w + t[1] * e * grow)) * S]
      g.beginPath(); g.moveTo(...q(u0, v0, w0 + grow, -1)); g.lineTo(...q(u1, v1, w1 + grow, 1)); g.lineTo(...q(u1, v1, -w1 - grow, 1)); g.lineTo(...q(u0, v0, -w0 - grow, -1)); g.fill()
    } }
    for (const [grow, k] of [[4.2, 0.012], [3, 0.020], [2, 0.034], [1.2, 0.06], [0.6, 0.10]]) draw(grow, css(HEART, k))
    g.globalCompositeOperation = 'source-over'
    draw(0, css(HEART, 0.8)); draw(-0.22, css([0.66, 0.52, 0.86]))
    g.strokeStyle = css(HEART, 0.10); // the fins across them
    for (const c of list) { const [u0, v0, u1, v1, w0, w1] = c, { each, fin } = fins(c); if (w1 < 0.35) continue; g.setLineDash([fin * S, (each - fin) * S]); g.lineDashOffset = fin / 2 * S; g.lineWidth = 2 * Math.max(w0, w1) * S; g.beginPath(); g.moveTo((u0 + HALF) * S, (HALF - v0) * S); g.lineTo((u1 + HALF) * S, (HALF - v1) * S); g.stroke() }
    g.restore()
  })
  const mesh = world.stars[0]
  const side = (i, geo) => n.fromBufferAttribute(geo.attributes.normal, i)
  wear(mesh, (i, p) => {
    p.applyQuaternion(back); side(i, mesh.geometry).applyQuaternion(back)
    const axis = Math.abs(n.x) > 0.7 ? 0 : Math.abs(n.y) > 0.7 ? 1 : 2, [a, b] = across(axis)
    return [6 + axis * 2 + (n.getComponent(axis) > 0 ? 1 : 0), p.getComponent(a) / HALF, p.getComponent(b) / HALF]
  }, HALF, 8)
  yield

  world.scene.add(shafts(core))

  // The blocks: a colour at each corner, and off the chart.
  const plain = new THREE.MeshBasicMaterial({ map: tile(), vertexColors: true }), at = new THREE.Vector3()
  for (const [no, { c, h, q }] of blocks.entries()) {
    const m = world.stars[no + 1], undo = q.clone().invert(), geo = m.geometry
    wear(m, (i, p) => {
      p.applyQuaternion(undo); side(i, geo).applyQuaternion(undo)
      const axis = Math.abs(n.x) > 0.7 ? 0 : Math.abs(n.y) > 0.7 ? 1 : 2, [a, b] = across(axis)
      return [0, p.getComponent(a) / h, p.getComponent(b) / h]
    }, h, 2 * h, i => { at.fromBufferAttribute(geo.attributes.position, i).multiplyScalar(0.98).add(c).addScaledVector(side(i, geo), h * 0.02 + 0.05); return lit(world, back, at, n, v, shows(world, at, n)).map(x => x * 1.05) })
    m.material = plain
    yield
  }
}
