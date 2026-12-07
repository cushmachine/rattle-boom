// Isometric tactical schematics for each map (src/maps.js), rendered as crisp
// inline SVGs from each arena's actual 3D geometry so players can tell what
// every map plays like at a glance — both in the room picker and the next-map
// vote screen.

import { MAPS } from './maps.js'

const CYAN = '#2fd8ff'
const AMBER = '#ffa42e'
let svgUid = 0

// ----------------------------------------------------------------- 3D helpers

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const norm = a => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

function rotXYZ(p, rx, ry, rz) {
  let [x, y, z] = p
  if (rx) {
    const c = Math.cos(rx), s = Math.sin(rx)
    ;[y, z] = [y * c - z * s, y * s + z * c]
  }
  if (ry) {
    const c = Math.cos(ry), s = Math.sin(ry)
    ;[x, z] = [x * c + z * s, -x * s + z * c]
  }
  if (rz) {
    const c = Math.cos(rz), s = Math.sin(rz)
    ;[x, y] = [x * c - y * s, x * s + y * c]
  }
  return [x, y, z]
}

/** Orthographic camera basis from azimuth (yaw) and elevation (pitch). */
function makeCam(azDeg, elDeg, zoom, cx = 80, cy = 48) {
  const az = azDeg * Math.PI / 180
  const el = elDeg * Math.PI / 180
  const fwd = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]
  const right = norm(cross([0, 1, 0], fwd))
  const up = cross(fwd, right)
  return {
    fwd,
    proj: p => [cx + dot(p, right) * zoom, cy - dot(p, up) * zoom],
    depth: p => dot(p, fwd),
  }
}

const f1 = n => Math.round(n * 10) / 10
const pts = list => list.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ')

// Key light from upper-left-front so every 3D rock has crisp light/mid/shadow faces.
const LIGHT = norm([-0.45, 0.78, 0.42])

function shade(n, palette = ['#2a425e', '#4f749c', '#82acd6']) {
  const l = dot(n, LIGHT)
  if (l > 0.35) return palette[2]
  if (l > -0.15) return palette[1]
  return palette[0]
}

/** Build the 6 faces of an oriented box [hx, hy, hz] at `c`, rotated by `rot`. */
function boxFaces(c, h, rot = [0, 0, 0]) {
  const [hx, hy, hz] = Array.isArray(h) ? h : [h, h, h]
  const [rx, ry, rz] = rot
  const xform = p => add(c, rotXYZ(p, rx, ry, rz))
  const dirs = [
    [[1, 0, 0], [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]],
    [[-1, 0, 0], [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]]],
    [[0, 1, 0], [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]],
    [[0, -1, 0], [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]],
    [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
    [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
  ]
  return dirs.map(([n, vs]) => ({
    n: norm(rotXYZ(n, rx, ry, rz)),
    vs: vs.map(xform),
  }))
}

/** Draw a solid 3D box (backface culled) with directional face shading. */
function solidBoxSvg(cam, c, h, rot = [0, 0, 0], { palette, stroke = '#a9d0f0', strokeOp = 0.28, sw = 0.65 } = {}) {
  const faces = boxFaces(c, h, rot)
    .filter(f => dot(f.n, cam.fwd) > 0)
    .map(f => ({
      ...f,
      z: f.vs.reduce((s, v) => s + cam.depth(v), 0) / 4,
    }))
    .sort((a, b) => a.z - b.z)
  return faces.map(f =>
    `<polygon points="${pts(f.vs.map(cam.proj))}" fill="${shade(f.n, palette)}" stroke="${stroke}" stroke-opacity="${strokeOp}" stroke-width="${sw}" stroke-linejoin="round"/>`
  ).join('')
}

/**
 * Draw a hollow room box split into `back` (back interior walls + rear edges)
 * and `front` (translucent foreground wireframe edges), so interior blocks and
 * gates layer accurately inside it.
 */
function roomBoxParts(cam, min, max, { skipFaces = new Set(), wallOp = 0.45 } = {}) {
  const [x0, y0, z0] = min
  const [x1, y1, z1] = max
  const defs = [
    { key: '-x', n: [1, 0, 0], vs: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]] },
    { key: '+x', n: [-1, 0, 0], vs: [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]] },
    { key: '-y', n: [0, 1, 0], vs: [[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]] },
    { key: '+y', n: [0, -1, 0], vs: [[x0, y1, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1]] },
    { key: '-z', n: [0, 0, 1], vs: [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]] },
    { key: '+z', n: [0, 0, -1], vs: [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]] },
  ]
  const back = []
  const front = []
  for (const d of defs) {
    if (skipFaces.has(d.key)) continue
    const inward = dot(d.n, cam.fwd) > 0 // interior face points toward camera -> back wall!
    const p = pts(d.vs.map(cam.proj))
    if (inward) {
      const shadeHex = d.key === '-y' ? '#122238' : d.key === '-z' || d.key === '-x' ? '#0e1b2e' : '#0b1626'
      back.push(`<polygon points="${p}" fill="${shadeHex}" fill-opacity="${wallOp}" stroke="#274669" stroke-width="0.85" stroke-linejoin="round"/>`)
    } else {
      front.push(`<polygon points="${p}" fill="none" stroke="${CYAN}" stroke-opacity="0.34" stroke-width="0.8" stroke-linejoin="round"/>`)
    }
  }
  return { back: back.join(''), front: front.join('') }
}

/** A glowing rectangular gate doorway on an axis-aligned or custom frame. */
function gateSvg(cam, center, uVec, vVec, w, h, color, { fillOp = 0.24, sw = 1.4 } = {}) {
  const hw = w / 2, hh = h / 2
  const vs = [
    add(center, add(scale(uVec, -hw), scale(vVec, -hh))),
    add(center, add(scale(uVec, hw), scale(vVec, -hh))),
    add(center, add(scale(uVec, hw), scale(vVec, hh))),
    add(center, add(scale(uVec, -hw), scale(vVec, hh))),
  ]
  return `<polygon points="${pts(vs.map(cam.proj))}" fill="${color}" fill-opacity="${fillOp}" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>`
}

/** Sort solid objects back-to-front by center depth and render them. */
function renderSolids(cam, items) {
  return [...items]
    .sort((a, b) => cam.depth(a.c) - cam.depth(b.c))
    .map(it => solidBoxSvg(cam, it.c, it.h, it.r, it.opt))
    .join('')
}

function wrapSvg(body, defs = '') {
  return `<svg class="mapsvg" viewBox="0 0 160 96" aria-hidden="true">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`
}

// ------------------------------------------------------------ map schematics

/** BLOCKS: cube room filled with neat axis-aligned blocks. */
function drawBlocks() {
  const cam = makeCam(52, 23, 0.50, 80, 48)
  const H = MAPS.blocks.roomHalf
  const room = roomBoxParts(cam, [-H, -H, -H], [H, H, H])
  const farGate = gateSvg(cam, [0, 0, -H + 0.5], [1, 0, 0], [0, 1, 0], 50, 32, CYAN)
  const nearGate = gateSvg(cam, [0, 0, H - 0.5], [1, 0, 0], [0, 1, 0], 50, 32, AMBER, { fillOp: 0.12 })
  const cubes = [
    { c: [-30, -24, -28], h: 8 },
    { c: [26, 22, -26], h: 8.5 },
    { c: [-20, 26, -6], h: 7 },
    { c: [30, -22, -2], h: 7.5 },
    { c: [0, 0, -24], h: 6.5 },
    { c: [-30, 0, 18], h: 8 },
    { c: [6, -28, 22], h: 7 },
    { c: [28, 22, 24], h: 7 },
    { c: [-4, 20, 28], h: 6.5 },
    { c: [-10, -8, 4], h: 7.5 },
    { c: [16, 4, 6], h: 6.5 },
  ]
  return wrapSvg(room.back + farGate + renderSolids(cam, cubes) + room.front + nearGate)
}

/** BIG STAR: one giant tilted star dead center between the gates, ringed by small ones. */
function drawBigStar() {
  const cam = makeCam(52, 23, 0.44, 80, 48)
  const H = MAPS.bigstar.roomHalf
  const room = roomBoxParts(cam, [-H, -H, -H], [H, H, H])
  const farGate = gateSvg(cam, [0, 0, -H + 0.5], [1, 0, 0], [0, 1, 0], 54, 34, CYAN)
  const nearGate = gateSvg(cam, [0, 0, H - 0.5], [1, 0, 0], [0, 1, 0], 54, 34, AMBER, { fillOp: 0.12 })
  const cubes = [
    // Massive central blocker (from MAPS.bigstar.bigCentre)
    { c: [0, 0, 0], h: MAPS.bigstar.bigCentre, r: [0.42, 0.68, 0.28], opt: { palette: ['#355578', '#5c85b0', '#96c0e8'], strokeOp: 0.52, sw: 0.9 } },
    // Orbiting medium & small stars
    { c: [-40, 24, -30], h: 5.4, r: [0.5, 0.4, 0.7] },
    { c: [40, -24, -28], h: 5.4, r: [0.3, 0.8, 0.4] },
    { c: [36, 32, -10], h: 4.5, r: [0.7, 0.2, 0.6] },
    { c: [-38, -30, 12], h: 5.2, r: [0.6, 0.7, 0.2] },
    { c: [42, 8, 26], h: 4.8, r: [0.4, 0.5, 0.9] },
    { c: [-30, 34, 28], h: 4.5, r: [0.8, 0.3, 0.5] },
    { c: [12, -40, 22], h: 4.5, r: [0.2, 0.6, 0.8] },
    { c: [-42, -2, -10], h: 4.0, r: [0.5, 0.9, 0.3] },
  ]
  return wrapSvg(room.back + farGate + renderSolids(cam, cubes) + room.front + nearGate)
}

/** CORNER: 3-arm isometric tube (+X cyan, +Z amber, +Y open top arm) meeting at a junction. */
function drawCorner() {
  const cam = makeCam(45, 24, 0.58, 80, 62)
  const J = MAPS.corner.junctionHalf, A = MAPS.corner.armHalf, E = J + MAPS.corner.armLen
  // Draw the 3 arms + central junction, omitting shared mouth faces
  const junc = roomBoxParts(cam, [-J, -J, -J], [J, J, J], { wallOp: 0.5 })
  const armY = roomBoxParts(cam, [-A, J, -A], [A, E, A], { skipFaces: new Set(['-y']), wallOp: 0.48 })
  const armX = roomBoxParts(cam, [J, -A, -A], [E, A, A], { skipFaces: new Set(['-x']), wallOp: 0.48 })
  const armZ = roomBoxParts(cam, [-A, -A, J], [A, A, E], { skipFaces: new Set(['-z']), wallOp: 0.48 })

  const cyanGate = gateSvg(cam, [E - 0.5, 0, 0], [0, 0, 1], [0, 1, 0], 18, 12, CYAN, { fillOp: 0.32 })
  const amberGate = gateSvg(cam, [0, 0, E - 0.5], [1, 0, 0], [0, 1, 0], 18, 12, AMBER, { fillOp: 0.32 })

  const cubes = [
    { c: [0, 44, 0], h: 4.8, r: [0.4, 0.7, 0.3] },
    { c: [2, 72, -2], h: 4.4, r: [0.7, 0.3, 0.6] },
    { c: [46, 2, -2], h: 4.8, r: [0.5, 0.4, 0.8] },
    { c: [74, -2, 2], h: 4.4, r: [0.3, 0.8, 0.5] },
    { c: [-2, 2, 46], h: 4.8, r: [0.6, 0.5, 0.3] },
    { c: [2, -2, 74], h: 4.4, r: [0.4, 0.9, 0.2] },
    { c: [-3, -3, -3], h: 5.5, r: [0.5, 0.6, 0.4] },
  ]
  return wrapSvg(
    junc.back + armY.back + armX.back + armZ.back +
    renderSolids(cam, cubes) +
    junc.front + armY.front + armX.front + armZ.front +
    cyanGate + amberGate
  )
}

/** LANE: long ribbed sniper corridor with keeps at each end and a center nest. */
function drawLane() {
  const cam = makeCam(68, 20, 0.58, 80, 48)
  const W = MAPS.lane.laneHalfW, L = MAPS.lane.laneHalfL
  const room = roomBoxParts(cam, [-W, -W, -L], [W, W, L], { wallOp: 0.45 })
  const farGate = gateSvg(cam, [0, 0, -L + 0.5], [1, 0, 0], [0, 1, 0], 22, 14, CYAN, { fillOp: 0.34 })
  const nearGate = gateSvg(cam, [0, 0, L - 0.5], [1, 0, 0], [0, 1, 0], 22, 14, AMBER, { fillOp: 0.22 })

  const ribRing = z => {
    const p = [[-W, -W, z], [W, -W, z], [W, W, z], [-W, W, z]].map(cam.proj)
    return `<polygon points="${pts(p)}" fill="none" stroke="${CYAN}" stroke-opacity="0.45" stroke-width="0.9"/>`
  }
  const ribs = MAPS.lane.laneRibs.map(ribRing).join('')

  // End sniper keeps (rings of slabs), double-faced center slab, and stepping cubes
  const solids = [
    // Center two-faced nest
    { c: [0, 0, 0], h: [7, 4, 6], opt: { palette: ['#3b6188', '#6290be', '#9bc6ef'], strokeOp: 0.5 } },
    // Cyan keep stones (far left)
    { c: [-16, 10, -96], h: [4, 5, 5] },
    { c: [16, -10, -96], h: [4, 5, 5] },
    { c: [0, -18, -86], h: [6, 3.5, 5] },
    { c: [0, 18, -86], h: [6, 3.5, 5] },
    // Amber keep stones (near right)
    { c: [-16, -10, 96], h: [4, 5, 5] },
    { c: [16, 10, 96], h: [4, 5, 5] },
    { c: [0, 18, 86], h: [6, 3.5, 5] },
    { c: [0, -18, 86], h: [6, 3.5, 5] },
    // Zigzagging stepping cubes down the lane
    { c: [13, -12, -58], h: 4.5 },
    { c: [-14, 9, -46], h: 4.2 },
    { c: [12, 12, -24], h: 4.5 },
    { c: [-12, -10, -26], h: 4.5 },
    { c: [12, 10, 26], h: 4.5 },
    { c: [-12, -12, 24], h: 4.5 },
    { c: [14, -9, 46], h: 4.2 },
    { c: [-13, 12, 58], h: 4.5 },
  ]
  return wrapSvg(room.back + farGate + ribs + renderSolids(cam, solids) + room.front + nearGate)
}

/** DEEP: open space — no walls, planet arc + starfield + dashed drift boundary + asteroid cluster. */
function drawDeep() {
  const cam = makeCam(72, 18, 0.58, 80, 46)
  const defs = `
    <radialGradient id="dp-neb" cx="78%" cy="22%" r="55%">
      <stop offset="0%" stop-color="#9a6ad0" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#9a6ad0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="dp-pln" cx="50%" cy="10%" r="80%">
      <stop offset="0%" stop-color="#c99364" stop-opacity="0.55"/>
      <stop offset="55%" stop-color="#6e4a34" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#1c1522" stop-opacity="0.1"/>
    </radialGradient>`
  // Stars & nebula backdrop + curved planet horizon below
  const stars = [
    [14, 14, 0.9], [28, 9, 0.7], [46, 17, 1.1], [68, 10, 0.8], [94, 12, 0.7],
    [118, 16, 1.1], [142, 11, 0.9], [148, 28, 0.7], [18, 34, 0.7], [136, 42, 0.8],
    [24, 62, 0.8], [144, 66, 0.9], [108, 24, 0.7], [56, 74, 0.7], [122, 74, 0.8],
  ].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#dceaff" fill-opacity="0.65"/>`).join('')

  const bg = `<rect width="160" height="96" fill="url(#dp-neb)"/>` +
    stars +
    `<ellipse cx="80" cy="126" rx="92" ry="44" fill="url(#dp-pln)" stroke="#d8a274" stroke-opacity="0.32" stroke-width="0.9"/>` +
    // Dashed open-void boundary ("miss a jump and drift out")
    `<ellipse cx="80" cy="46" rx="68" ry="34" fill="none" stroke="#ff5478" stroke-opacity="0.38" stroke-width="0.9" stroke-dasharray="3 3"/>`

  const farGate = gateSvg(cam, [0, 0, -104], [1, 0, 0], [0, 1, 0], 26, 17, CYAN, { fillOp: 0.28 })
  const nearGate = gateSvg(cam, [0, 0, 104], [1, 0, 0], [0, 1, 0], 26, 17, AMBER, { fillOp: 0.28 })

  // Mirrored home rocks + dense asteroid cluster in the core
  const half = [
    { c: [0, 0, -76], h: 8.5, r: [0.3, 0.5, 0.2] },
    { c: [-20, 14, -46], h: 5.5, r: [0.7, 0.3, 0.6] },
    { c: [22, -12, -40], h: 5.0, r: [0.4, 0.8, 0.3] },
    { c: [-8, -16, -26], h: 6.2, r: [0.6, 0.2, 0.7] },
    { c: [14, 16, -20], h: 5.5, r: [0.2, 0.7, 0.5] },
    { c: [-26, -4, -14], h: 4.8, r: [0.8, 0.5, 0.2] },
    { c: [4, -4, -8], h: 6.5, r: [0.5, 0.6, 0.4] },
    { c: [24, 6, -4], h: 4.5, r: [0.3, 0.4, 0.9] },
  ]
  const rocks = [
    ...half,
    ...half.map(k => ({ c: [k.c[0], -k.c[1], -k.c[2]], h: k.h, r: [k.r[0] + 0.4, -k.r[1], k.r[2]] })),
  ]
  return wrapSvg(bg + farGate + renderSolids(cam, rocks) + nearGate, defs)
}

/** TORUS: 24-panel circular ring station with two crossing spokes through the center. */
function drawTorus() {
  const cam = makeCam(24, 48, 0.71, 80, 49)
  const t = MAPS.torus
  const N = t.wheelPanels, Ri = t.wheelRadius - t.wheelWidth / 2, Ro = t.wheelRadius + t.wheelWidth / 2
  const Y = t.wheelHeight / 2, S = t.wheelSpokeH / 2, sw = 6.5

  const ringPts = (R, y) => Array.from({ length: N }, (_, k) => {
    const a = (2 * Math.PI * k) / N
    return cam.proj([Math.cos(a) * R, y, Math.sin(a) * R])
  })

  const botOut = ringPts(Ro, -Y), botIn = ringPts(Ri, -Y)
  const topOut = ringPts(Ro, Y), topIn = ringPts(Ri, Y)
  const midTop = ringPts((Ri + Ro) / 2, Y)

  // Annulus path (outer clockwise + inner counter-clockwise with evenodd fill)
  const annulus = (out, inn) =>
    `M ${pts(out)} Z M ${pts([...inn].reverse())} Z`

  // Shaded vertical wall skirt on the outer & inner ring walls
  const walls = []
  for (let k = 0; k < N; k++) {
    const n = (k + 1) % N
    const midA = (2 * Math.PI * (k + 0.5)) / N
    // Outer wall facing camera
    if (dot([Math.cos(midA), 0, Math.sin(midA)], cam.fwd) > 0) {
      walls.push(`<polygon points="${pts([botOut[k], botOut[n], topOut[n], topOut[k]])}" fill="#14263d" stroke="#2c4d70" stroke-width="0.45"/>`)
    }
    // Inner hub wall facing camera (opposite normal)
    if (dot([-Math.cos(midA), 0, -Math.sin(midA)], cam.fwd) > 0) {
      walls.push(`<polygon points="${pts([botIn[k], botIn[n], topIn[n], topIn[k]])}" fill="#1d3654" stroke="#345b82" stroke-width="0.45"/>`)
    }
  }

  // Two crossing spokes along X and Z inside the ring
  const spokes = [
    solidBoxSvg(cam, [0, 0, 0], [Ri + 1, S, sw], [0, 0, 0], { palette: ['#1d344e', '#2d4e73', '#3f6a96'], stroke: CYAN, strokeOp: 0.35, sw: 0.7 }),
    solidBoxSvg(cam, [0, 0, 0], [sw, S, Ri + 1], [0, 0, 0], { palette: ['#1d344e', '#2d4e73', '#3f6a96'], stroke: CYAN, strokeOp: 0.35, sw: 0.7 }),
  ].join('')

  // Small cubes dotted inside the ring
  const cubes = [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.35, 3.9, 4.5, 5.15, 5.75].map((a, i) => ({
    c: [Math.cos(a) * 57, 0, Math.sin(a) * 57],
    h: 3.0,
    r: [0.4 * i, 0.7 * i, 0.3 * i],
  }))

  // Gates on the outer tread at -135 deg (cyan) and +45 deg (amber)
  const treadGate = (deg, color) => {
    const a = deg * Math.PI / 180
    const c = [Math.cos(a) * (Ro - 1), 0, Math.sin(a) * (Ro - 1)]
    const tan = [-Math.sin(a), 0, Math.cos(a)]
    return gateSvg(cam, c, tan, [0, 1, 0], 17, 13, color, { fillOp: 0.4, sw: 1.6 })
  }

  const floor = `<path d="${annulus(botOut, botIn)}" fill="#0d1a2c" fill-opacity="0.72" fill-rule="evenodd" stroke="#243e5c" stroke-width="0.7"/>`
  const roof = `<path d="${annulus(topOut, topIn)}" fill="#1b324e" fill-opacity="0.34" fill-rule="evenodd" stroke="${CYAN}" stroke-opacity="0.45" stroke-width="0.85"/>`
  const windowBand = `<polygon points="${pts(midTop)}" fill="none" stroke="${CYAN}" stroke-opacity="0.22" stroke-width="0.8" stroke-dasharray="2.5 2"/>`

  return wrapSvg(
    floor +
    spokes +
    walls.join('') +
    renderSolids(cam, cubes) +
    roof +
    windowBand +
    treadGate(-135, CYAN) +
    treadGate(45, AMBER)
  )
}

/** AIRLOCK: two docking bays joined through a thick bulkhead by 1 center corridor + 4 wall-flush corner ducts. */
function drawAirlock() {
  const cam = makeCam(62, 22, 0.66, 80, 48)
  const a = MAPS.airlock
  const W = a.airHalfW, L = a.airBayL + a.airBulk, B = a.airBulk, C = a.airCore, V = a.airVent, A = a.airVentAt
  const flush = A + V >= W
  const I = A - V

  const bay0 = roomBoxParts(cam, [-W, -W, -L], [W, W, -B], { skipFaces: new Set(['+z']), wallOp: 0.44 })
  const bay1 = roomBoxParts(cam, [-W, -W, B], [W, W, L], { skipFaces: new Set(['-z']), wallOp: 0.44 })

  const farGate = gateSvg(cam, [0, 0, -L + 0.5], [1, 0, 0], [0, 1, 0], 34, 22, CYAN, { fillOp: 0.32 })
  const nearGate = gateSvg(cam, [0, 0, L - 0.5], [1, 0, 0], [0, 1, 0], 34, 22, AMBER, { fillOp: 0.2 })

  // Bulkhead slab in the middle (z = -B..+B) with 5 square tunnel cutouts
  const rectPts = (cx, cy, h, z) => [
    [cx - h, cy - h, z], [cx + h, cy - h, z], [cx + h, cy + h, z], [cx - h, cy + h, z],
  ].map(cam.proj)
  const crossPts = z => [
    [-I, -W, z], [I, -W, z], [I, -I, z], [W, -I, z], [W, I, z], [I, I, z],
    [I, W, z], [-I, W, z], [-I, I, z], [-W, I, z], [-W, -I, z], [-I, -I, z],
  ].map(cam.proj)
  const holePath = (cx, cy, h, z) => `M ${pts([...rectPts(cx, cy, h, z)].reverse())} Z`
  const holes = [[0, 0, C], [-A, -A, V], [A, -A, V], [-A, A, V], [A, A, V]]

  const bulkheadFace = (z, fill, op, stroke) => {
    const outer = `M ${pts(flush ? crossPts(z) : rectPts(0, 0, W, z))} Z`
    const cutouts = (flush ? [[0, 0, C]] : holes).map(([cx, cy, h]) => holePath(cx, cy, h, z)).join(' ')
    return `<path d="${outer} ${cutouts}" fill="${fill}" fill-opacity="${op}" fill-rule="evenodd" stroke="${stroke}" stroke-width="0.85" stroke-linejoin="round"/>`
  }

  // Tunnel walls & glowing rims for the 5 passages connecting z = -B and z = +B
  const ducts = holes.map(([cx, cy, h]) => {
    const a = rectPts(cx, cy, h, -B), b = rectPts(cx, cy, h, B)
    const rails = a.map((p, i) => `<line x1="${f1(p[0])}" y1="${f1(p[1])}" x2="${f1(b[i][0])}" y2="${f1(b[i][1])}" stroke="${CYAN}" stroke-opacity="0.55" stroke-width="0.75"/>`).join('')
    const rim0 = `<polygon points="${pts(a)}" fill="#060b14" fill-opacity="0.35" stroke="${CYAN}" stroke-opacity="0.72" stroke-width="0.85"/>`
    const rim1 = `<polygon points="${pts(b)}" fill="none" stroke="${CYAN}" stroke-opacity="0.85" stroke-width="0.9"/>`
    return rim0 + rails + rim1
  }).join('')

  // Outer perimeter rails of the bulkhead
  const b0 = rectPts(0, 0, W, -B), b1 = rectPts(0, 0, W, B)
  const bulkSides = b0.map((p, i) => `<line x1="${f1(p[0])}" y1="${f1(p[1])}" x2="${f1(b1[i][0])}" y2="${f1(b1[i][1])}" stroke="#3a638c" stroke-width="0.8"/>`).join('')

  const bay0Cubes = [
    { c: [0, 0, -(L - 22)], h: 5.5 },
    { c: [-22, 18, -38], h: 4.5 },
    { c: [22, -16, -32], h: 4.8 },
    { c: [-18, -20, -54], h: 4.2 },
    { c: [20, 20, -50], h: 4.5 },
  ]
  const bay1Cubes = bay0Cubes.map(k => ({ c: [k.c[0], -k.c[1], -k.c[2]], h: k.h }))

  return wrapSvg(
    bay0.back + farGate + renderSolids(cam, bay0Cubes) + bay0.front +
    bulkheadFace(-B, '#18304a', 0.62, '#3b648c') +
    bulkSides + ducts +
    bulkheadFace(B, '#1d3957', 0.56, CYAN) +
    bay1.back + renderSolids(cam, bay1Cubes) + bay1.front + nearGate
  )
}

/** LATTICE: open-space 3x3x3 orbital girder web over the planet, with bay cubes & floating gates. */
function drawLattice() {
  const cam = makeCam(65, 22, 0.51, 80, 46)
  const defs = `
    <radialGradient id="lt-neb" cx="80%" cy="18%" r="52%">
      <stop offset="0%" stop-color="#9a6ad0" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#9a6ad0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="lt-pln" cx="50%" cy="10%" r="80%">
      <stop offset="0%" stop-color="#c99364" stop-opacity="0.5"/>
      <stop offset="55%" stop-color="#6e4a34" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#1c1522" stop-opacity="0.08"/>
    </radialGradient>`
  const stars = [
    [12, 12, 0.9], [28, 8, 0.7], [46, 15, 1.0], [116, 11, 0.9], [140, 14, 1.0],
    [150, 30, 0.7], [16, 36, 0.7], [144, 52, 0.8], [20, 66, 0.8], [134, 68, 0.9],
  ].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#dceaff" fill-opacity="0.6"/>`).join('')

  const bg = `<rect width="160" height="96" fill="url(#lt-neb)"/>` +
    stars +
    `<ellipse cx="80" cy="128" rx="92" ry="42" fill="url(#lt-pln)" stroke="#d8a274" stroke-opacity="0.28" stroke-width="0.85"/>`

  const S = MAPS.lattice.latStep, B = MAPS.lattice.latBeam, span = (S - B * 2) / 2
  const zoneStroke = z => z < -B ? CYAN : z > B ? AMBER : '#e8f6ff'
  const beamOpt = z => ({ palette: ['#1b334e', '#2f537a', '#4d7aa8'], stroke: zoneStroke(z), strokeOp: 0.62, sw: 0.58 })
  const nodeOpt = z => ({ palette: ['#213e5e', '#3a6591', '#6395c4'], stroke: zoneStroke(z), strokeOp: 0.72, sw: 0.62 })
  const cubeOpt = { palette: ['#355578', '#5c85b0', '#96c0e8'], stroke: '#cce6ff', strokeOp: 0.45, sw: 0.6 }

  const solids = []
  const coords = [-S, 0, S]
  // 27 structural junction nodes, color-coded by Z zone (cyan / white equator / amber)
  for (const x of coords) for (const y of coords) for (const z of coords) {
    solids.push({ c: [x, y, z], h: B, opt: nodeOpt(z) })
  }
  // 54 connecting struts between adjacent nodes
  const mids = [-S / 2, S / 2]
  for (const a of coords) for (const b of coords) for (const m of mids) {
    solids.push({ c: [m, a, b], h: [span, B, B], opt: beamOpt(b) })
    solids.push({ c: [a, m, b], h: [B, span, B], opt: beamOpt(b) })
    solids.push({ c: [a, b, m], h: [B, B, span], opt: beamOpt(m) })
  }
  // 8 bay cubes + 2 home anchor cubes
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    solids.push({ c: [sx * S / 2, sy * S / 2, sz * S / 2], h: 4.5, r: [0.45, 0.65, 0.3], opt: cubeOpt })
  }
  solids.push({ c: [0, 0, -64], h: 5.8, opt: cubeOpt })
  solids.push({ c: [0, 0, 64], h: 5.8, opt: cubeOpt })

  // Glowing octahedral center hub diamond at (0, 0, 0)
  const R = 13
  const hubPairs = []
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    hubPairs.push([[sx * R, 0, 0], [0, sy * R, 0]])
    hubPairs.push([[sx * R, 0, 0], [0, 0, sy * R]])
    hubPairs.push([[0, sx * R, 0], [0, 0, sy * R]])
  }
  const hub = hubPairs.map(([p0, p1]) => {
    const [x0, y0] = cam.proj(p0), [x1, y1] = cam.proj(p1)
    return `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="#fff3d6" stroke-opacity="0.9" stroke-width="0.95"/>`
  }).join('')

  const farGate = gateSvg(cam, [0, 0, -78], [1, 0, 0], [0, 1, 0], 26, 17, CYAN, { fillOp: 0.3 })
  const nearGate = gateSvg(cam, [0, 0, 78], [1, 0, 0], [0, 1, 0], 26, 17, AMBER, { fillOp: 0.25 })

  return wrapSvg(bg + farGate + renderSolids(cam, solids) + hub + nearGate, defs)
}

const BUILDERS = {
  blocks: drawBlocks,
  bigstar: drawBigStar,
  corner: drawCorner,
  lane: drawLane,
  deep: drawDeep,
  torus: drawTorus,
  airlock: drawAirlock,
  lattice: drawLattice,
}

export const MAP_HINTS = {
  blocks: 'aligned cubes',
  bigstar: 'giant centre block',
  corner: '3-arm corner tube',
  lane: 'long sniper lane',
  deep: 'open space void',
  torus: 'ring & spokes',
  airlock: '2 bays · 5 ducts',
  lattice: 'orbital girder web',
}

const cache = new Map()

/** Cached inline SVG schematic for a map key, with unique <defs> IDs per instance. */
export function mapSvg(key) {
  if (!cache.has(key)) cache.set(key, (BUILDERS[key] ?? drawBlocks)())
  const raw = cache.get(key)
  if (!raw.includes('<defs>')) return raw
  const tag = ++svgUid
  return raw.replace(/\b(dp|lt)-(neb|pln)\b/g, `$1-$2-${tag}`)
}
