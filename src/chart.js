import * as THREE from 'three'
import { canvas2d } from './world.js'
import { mulberry32 } from './rng.js'

// What the low looks of BIG STAR (chamber-low.js) and CORNER (metro-low.js) are painted with:
// their light never moves, so it is painted once on a chart, and drawn unlit, with one
// small tile of plate over it.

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
