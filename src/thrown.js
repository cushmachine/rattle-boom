import * as THREE from 'three'

// Light that never moves, painted once on a chart for a low look (barrel-low.js, dock-low.js): it comes from
// a point, by holes in a wall and past boxes, and thrown from a point onto a flat piece both are polygons, which is what
// a canvas is for. A few points across the light give its shadows their soft edge.

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const RAYS = [[0.62, 0.2], [-0.2, 0.62], [-0.62, -0.2], [0.2, -0.62]] // across it

/** A place on a chart `size` px each way for each piece (chart.js piece): in rows, the tallest first. */
export function pack(list, size) {
  let x = 0, y = 0, tall = 0
  for (const c of list) { c.w = Math.max(3, Math.round(2 * c.hu * c.px)); c.h = Math.max(3, Math.round(2 * c.hv * c.px)) }
  for (const c of [...list].sort((a, b) => b.h - a.h || b.w - a.w)) {
    if (x + c.w > size) { x = 0; y += tall; tall = 0 }
    Object.assign(c, { x, y }); x += c.w; tall = Math.max(tall, c.h)
  }
  if (y + tall > size) console.warn('[thrown] the chart is full', y + tall)
}

/** What of a polygon is on the near side of a plane: where f, which is straight, is over 0. */
function cut(pts, f) {
  const out = []
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], a = f(p), b = f(q); if (a > 0) out.push(p); if (a > 0 !== b > 0) out.push(p.clone().lerp(q, a / (a - b))) })
  return out
}

/** Boxes { c, h, q, lean } as shade.js has them, by their faces. */
export const facesOf = boxes => boxes.map(({ c, h, q, lean = 0 }) => {
  const s = h.x === undefined ? [h, h, h] : [h.x, h.y, h.z], P = (x, y, z) => { const p = V(x * s[0], y * s[1] + lean * z * s[2], z * s[2]); if (q) p.applyQuaternion(q); return p.add(c) }
  const faces = [0, 1, 2].flatMap(a => [-1, 1].map(e => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const v = [0, 0, 0]; v[a] = e; v[(a + 1) % 3] = i; v[(a + 2) % 3] = j; return P(...v) })))
  return { c, r: Math.max(...faces.flat().map(p => p.distanceTo(c))), faces }
})

/**
 * How much of the light gets to each px of piece `c`, white on black, on `to`: the holes thrown on it, and over them what is in the way.
 * `lamps`: [{ at, across, size, panes, boxes }], a point, two ways across it and how big it is, its holes as polygons and what could be in its way (facesOf); of several, no two light one place.
 * Each ray's is drawn alone, on `one`, and a share of it goes on: a copy of all of `one` is made each time, so it is no bigger than it need be.
 */
export function throwOn(to, one, c, lamps) {
  const { o, n, u, v } = c, r = Math.hypot(c.hu, c.hv)
  lamps = lamps.filter(({ at }) => at.clone().sub(o).dot(n) > 0.01)
  if (!lamps.length) return false
  const near = lamps.map(({ at, boxes }) => { const way = at.clone().sub(o), l2 = way.lengthSq(); return boxes.filter(b => { const k = Math.max(0, Math.min(1, b.c.clone().sub(o).dot(way) / l2)); return way.clone().multiplyScalar(k).add(o).distanceTo(b.c) < b.r + r + 1 }) })
  RAYS.forEach(([a, b], i) => {
    one.fillStyle = '#000'; one.fillRect(0, 0, c.w, c.h)
    lamps.forEach(({ at: mid, across, size, panes }, l) => {
      const sun = mid.clone().addScaledVector(across[0], a * size).addScaledVector(across[1], b * size), D = sun.clone().sub(o).dot(n), P = V(0, 0, 0)
      /** All of them in one path and wound one way, or a line of light is left where two sides of a box meet. */
      const trace = polygons => {
        one.beginPath()
        for (const pts of polygons) {
          if (pts.length < 3) continue
          const at = pts.map(p => { P.copy(p).sub(sun); P.multiplyScalar(-D / P.dot(n)).add(sun).sub(o); return [0.5 + (P.dot(u) / c.hu + 1) / 2 * (c.w - 1), 0.5 + (1 - P.dot(v) / c.hv) / 2 * (c.h - 1)] })
          if (at.reduce((s, [x, y], j) => { const [p, q] = at[(j + 1) % at.length]; return s + x * q - p * y }, 0) < 0) at.reverse()
          at.forEach(([x, y], j) => { if (j) one.lineTo(x, y); else one.moveTo(x, y) })
          one.closePath()
        }
      }
      const toward = p => D - 0.05 - p.clone().sub(o).dot(n), before = p => p.clone().sub(o).dot(n) - 0.02 // nearer it than the sun is; and not behind it
      one.save()
      trace(panes.map(p => cut(p, toward)))
      one.fillStyle = '#fff'; one.fill()
      if (lamps.length > 1) one.clip()
      trace(near[l].flatMap(b_ => b_.faces.map(f => cut(cut(f, toward), before))))
      one.fillStyle = '#000'; one.fill()
      one.restore()
    })
    to.globalAlpha = 1 / (i + 1)
    to.drawImage(one.canvas, 0, 0, c.w, c.h, c.x, c.y, c.w, c.h)
  })
  return true
}

/** Does a canvas give back what was painted on it? Firefox can be set to answer all white, or with noise. */
export function honest() {
  const c = document.createElement('canvas'), g = (c.width = 16, c.height = 8, c.getContext('2d', { willReadFrequently: true }))
  g.fillStyle = '#000'; g.fillRect(0, 0, 16, 8); g.fillStyle = '#fff'; g.fillRect(8, 0, 8, 8)
  try { return g.getImageData(0, 0, 16, 8).data.every((x, i) => i % 4 === 3 ? x === 255 : Math.abs(x - (i / 4 % 16 < 8 ? 0 : 255)) < 3) } catch { return false }
}
/**
 * The same a px at a time and without one: slower, and the same light. As getImageData has it, but for one number a px. `from(p)`: how much is let
 * by to p, and of which of the lamps, or nothing; `shade`: World's, for what is in the way.
 */
export function* asked(shade, c, from) {
  const got = new Uint8ClampedArray(c.w * c.h), p = V(0, 0, 0), q = V(0, 0, 0)
  for (let j = 0, since = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
    p.copy(c.o).addScaledVector(c.u, (i / (c.w - 1) * 2 - 1) * c.hu).addScaledVector(c.v, (1 - j / (c.h - 1) * 2) * c.hv).addScaledVector(c.n, 0.03)
    const [k, lamp] = from(p) ?? [0]
    if (k < 0.004 || q.copy(lamp.at).sub(p).dot(c.n) <= 0.01) continue
    let n = 0
    for (const [a, b] of RAYS) { q.copy(lamp.at).addScaledVector(lamp.across[0], a * lamp.size).addScaledVector(lamp.across[1], b * lamp.size).sub(p); if (shade.clear(p.x, p.y, p.z, q.x, q.y, q.z)) n++ }
    got[j * c.w + i] = 255 * k * n / RAYS.length
    if (++since % 4000 === 0) yield
  }
  return got
}
