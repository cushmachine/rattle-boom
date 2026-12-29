import { tools, cutBox, disc, shape, U } from './station-art.js'
import { drawFittings } from './chamber-art.js'

// What LANE's barrel is made of (src/barrel.js), painted by station-art.js: machined
// slabs with next to nothing on them, the rails, and the coils, which are what it is for: conductor laid
// turn on turn, and the clamps that hold it down against itself. All of it grey: colour is the ends'.

/** [x, y, w, h] in units on the sheet, y down. The names BIG STAR's sheet has too are what Face.plates deals. */
export const PARTS = {
  slab: [0, 0, 4, 4], lap: [4, 0, 4, 4],
  hatch: [0, 4, 2, 2], boss: [2, 4, 2, 2], louvre: [4, 4, 4, 1], coil: [4, 5, 2, 2], clamp: [6, 5, 2, 1], keel: [6, 6, 2, 1],
  band: [0, 6, 4, 1], chord: [4, 7, 4, 1],
  tag: [0, 7, 1, 1], grip: [1, 7, 1, 1], port: [2, 7, 1, 1], grid: [3, 7, 1, 1],
}
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#575a5e', dark: '#34373b', pale: '#7c8085', black: '#141619', steel: '#9aa0a6', cast: '#5e6165' }

function drawBarrel(p) {
  p.fill(cutBox(0, 0, 8 * U, 8 * U), GROOVE, { r: 0.75, m: 0.2, c: INK.black })
  const { plate, bolt, bolts, slats } = tools(p)
  const at = k => { const [x, y, w, h] = PARTS[k]; return [x * U + 6, y * U + 6, w * U - 12, h * U - 12] }
  { // a machined slab: a step round it, and a key let in at two of its sides
    const [x, y, w, h] = at('slab')
    plate(x, y, w, h, { cut: 30, edge: 9, r: 0.5, m: 0.5, c: INK.cast })
    plate(x + 44, y + 44, w - 88, h - 88, { from: PLATE, to: PLATE + 14, cut: 60, edge: 10, r: 0.44, m: 0.45, c: INK.base })
    for (const [a, b, q, k] of [[0.5, 0.075, 150, 30], [0.5, 0.925, 150, 30]]) {
      plate(x + w * a - q / 2, y + h * b - k / 2, q, k, { from: PLATE + 14, to: GROOVE - 8, cut: 6, edge: 5, r: 0.7, m: 0.3, c: INK.black })
      plate(x + w * a - q * 0.36, y + h * b - k * 0.3, q * 0.72, k * 0.6, { from: GROOVE - 8, to: UP, cut: 4, edge: 4, r: 0.4, m: 0.8, c: INK.dark })
    }
  }
  { // two of them lapped, and bolted down the lap
    const [x, y, w, h] = at('lap')
    plate(x, y, w, h, { cut: 30, edge: 9, r: 0.5, m: 0.5, c: INK.base })
    plate(x, y, w * 0.36, h, { from: PLATE, to: UP + 6, cut: 24, edge: 14, r: 0.42, m: 0.55, c: INK.cast })
    for (let i = 0; i < 8; i++) bolt(x + w * 0.31, y + 80 + i * (h - 160) / 7, 13, UP)
    plate(x + w * 0.44, y + 60, w * 0.5, h - 120, { from: PLATE, to: PLATE - 14, cut: 30, edge: 10, r: 0.55, m: 0.4, c: INK.cast })
  }
  { // a way in, a pilot's size
    const [x, y, w, h] = at('hatch')
    plate(x, y, w, h, { cut: 34, edge: 8, r: 0.48, c: INK.dark })
    plate(x + 56, y + 40, w - 112, h - 80, { from: PLATE, to: GROOVE - 14, cut: 30, edge: 6, r: 0.7, c: INK.black })
    plate(x + 70, y + 54, w - 140, h - 108, { from: GROOVE, to: UP, cut: 24, edge: 9, r: 0.4, c: INK.base })
    for (const s of [0.28, 0.56]) plate(x + 110, y + h * s, w - 220, 60, { from: UP, to: PLATE - 6, cut: 10, edge: 6, r: 0.5, c: INK.dark })
    p.fill(cutBox(x + 96, y + h * 0.47, w - 192, 16, 6), HIGH, { r: 0.25, m: 1, c: INK.steel })
  }
  { // a breech: a screw plug in a ring, six-sided
    const [x, y, w, h] = at('boss'), a = x + w / 2, b = y + h / 2, six = r => shape(Array.from({ length: 6 }, (_, i) => [a + Math.cos(i * Math.PI / 3) * r, b + Math.sin(i * Math.PI / 3) * r]))
    plate(x, y, w, h, { cut: 40, edge: 9, r: 0.5, c: INK.base })
    p.fill(disc(a, b, 196), GROOVE - 10, { r: 0.7, m: 0.4, c: INK.black })
    for (let i = 0; i < 12; i++) p.fill(disc(a, b, 184 - i * 1.6), GROOVE + i * 8, { r: 0.4, m: 0.7, c: INK.pale })
    for (let i = 0; i < 10; i++) p.fill(six(128 - i * 1.5), UP + 6 - i * 10, { r: 0.55, m: 0.5, c: INK.dark })
    for (let i = 0; i < 8; i++) p.fill(six(64 - i * 1.5), GROOVE - 16 + i * 12, { r: 0.35, m: 0.8, c: INK.base })
  }
  { // breathing slots
    const [x, y, w, h] = at('louvre')
    plate(x, y, w, h, { cut: 14, edge: 7, r: 0.5, c: INK.dark }); slats(x + 44, y + 34, w - 88, h - 68, 4)
  }
  { // the winding: round bars side by side, a lacing over them
    const [x, y, w, h] = at('coil'), n = 5, s = (h + 12) / n
    p.fill(cutBox(x - 6, y - 6, w + 12, h + 12), DEEP, { r: 0.8, m: 0.2, c: INK.black })
    for (let i = 0; i < n; i++) for (let j = 0; j < 14; j++) { const q = j / 14; p.fill(cutBox(x - 6, y - 6 + i * s + 4 + q * (s / 2 - 4), w + 12, (s - 8) * (1 - q)), DEEP + 30 + Math.sqrt(1 - (1 - q) ** 2) * 118, { r: 0.36, m: 0.85, c: i % 2 ? INK.base : INK.pale }) }
    for (let i = 0; i < n; i++) p.fill(cutBox(x + w * 0.5 - 12, y - 6 + i * s + s * 0.2, 24, s * 0.6, 4), HIGH - 6, { r: 0.6, m: 0.3, c: INK.dark })
  }
  { // what holds it down: a yoke across the turns, ribbed, and a bolt at each corner
    const [x, y, w, h] = at('clamp')
    plate(x, y, w, h, { cut: 26, edge: 16, to: UP, r: 0.42, m: 0.6, c: INK.pale })
    for (let i = 0; i < 3; i++) plate(x + 70, y + 44 + i * 56, w - 140, 40, { from: UP, to: HIGH + 10, cut: 8, edge: 9, r: 0.38, m: 0.7, c: INK.base })
    for (const a of [38, w - 38]) for (const b of [44, h - 44]) bolt(x + a, y + b, 13, UP)
  }
  { // what frames things: a flat heavy strip, bolted in pairs, with a bevel each side
    const [x, y, w, h] = at('band')
    plate(x - 6, y, w + 12, h, { edge: 14, r: 0.4, m: 0.7, c: INK.pale })
    for (let i = 0; i < 4; i++) for (const yy of [y + 48, y + h - 48]) bolt(x + 128 + i * 256, yy, 10)
    p.fill(cutBox(x + w / 2 - 5, y, 10, h), GROOVE, { r: 0.7, m: 0.3, c: INK.black })
  }
  { // a rail: its foot, and its face worn bright by what has gone down it
    const [x, y, w, h] = at('chord')
    plate(x - 6, y, w + 12, h, { edge: 10, r: 0.5, m: 0.6, c: INK.dark })
    plate(x - 6, y + 62, w + 12, h - 124, { from: PLATE, to: HIGH, edge: 20, r: 0.2, m: 0.95, c: INK.steel })
    p.fill(cutBox(x - 6, y + h / 2 - 5, w + 12, 10), HIGH - 40, { r: 0.4, m: 0.9, c: INK.dark })
    for (let i = 0; i < 4; i++) for (const yy of [y + 32, y + h - 32]) bolt(x + 128 + i * 256, yy, 11)
  }
  drawFittings(p, at)
  { // a plain dark strip
    const [x, y, w, h] = at('keel')
    plate(x - 6, y, w + 12, h, { edge: 8, r: 0.46, m: 0.6, c: INK.dark })
  }
}

// The marks: how far it is to the middle, in metres, in the colour of the end you are nearer; then
// the stones' numbers; plain paint for the rule; tape. Rows of 128 px, as Station._number and _tape count them.
const MARKS = { cols: 6, rows: 12, tape: 11, long: 12, wide: 1 }
export const PAINT = ['#3cc4ea', '#ff8c22']
export const METRES = [20, 50, 100]
export const ROOM = 28 // px of nothing round a number: small copies of the sheet run its neighbours into it
/** Where one is on that sheet, [u0, v0, u1, v1]: which of METRES, and whose. */
export const metres = (i, side) => [i / 3, 1 - (side + 1) / 4, (i + 1) / 3, 1 - side / 4]
/** And plain paint: cyan, amber, bone. */
export const paint = k => [(k + 0.42) / 3, 1 - 9.6 / 12, (k + 0.58) / 3, 1 - 9.4 / 12] // the middle of it: a thin mark far off is drawn from a small copy, where the next colour has run in
/** Where the stones' numbers begin, as _number counts. */
export const FIRST = 36
export const NUMBERS = 18
/**
 * A figure as a stencil has it, as big as a cell of a sheet will take. Set by what it covers and not by its line, which is another in
 * every font: one that stood over its cell showed beside the next one.
 */
export function figure(g, text, ink, x, y, W, H) {
  const wide = W - 2 * ROOM, tall = H - 2 * ROOM
  g.font = '700 400px "Arial Narrow", Arial, sans-serif'
  g.textBaseline = 'alphabetic'; g.textAlign = 'center'
  const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r, actualBoundingBoxAscent: a, actualBoundingBoxDescent: d } = g.measureText(text), k = tall / (a + d), across = Math.min(k, wide / (l + r))
  g.save(); g.beginPath(); g.rect(x + ROOM - 2, y + ROOM - 2, wide + 4, tall + 4); g.clip()
  g.translate(x + W / 2, y + H / 2); g.scale(across, k)
  g.fillStyle = ink; g.fillText(text, (l - r) / 2, (a - d) / 2)
  g.restore()
  g.globalCompositeOperation = 'destination-out'; g.fillRect(x, y + H / 2 - 6, W, 13); g.globalCompositeOperation = 'source-over' // the ties
}
function drawMarks(size = 1536) {
  const c = document.createElement('canvas'), W = 1536, g = (c.width = c.height = size, c.getContext('2d'))
  g.scale(size / W, size / W)
  g.textAlign = 'center'
  for (const side of [0, 1]) for (const [i, m] of METRES.entries()) figure(g, String(m), PAINT[side], 512 * i, 384 * side, 512, 384)
  g.textBaseline = 'middle'
  g.fillStyle = '#cfd2cc'; g.font = '700 125px "Arial Narrow", Arial, sans-serif'
  for (let i = 0; i < NUMBERS; i++) {
    const x = (i % 6) * 256, y = 768 + ((i / 6) | 0) * 128
    g.fillText(String(i + 1).padStart(2, '0'), x + 128, y + 66)
    g.fillRect(x + 208, y + 18, 10, 92); g.fillRect(x + 38, y + 18, 10, 92)
  }
  for (const [k, ink] of [...PAINT, '#cfd2cc'].entries()) { g.fillStyle = ink; g.fillRect(512 * k, 1152, 512, 128) }
  const y = 128 * MARKS.tape
  g.fillStyle = '#cfd2cc'
  g.save(); g.beginPath(); g.rect(0, y + 4, W, 120); g.clip()
  g.fillRect(0, y, W, 128); g.fillStyle = '#121315'
  for (let x = -128; x < W + 128; x += 128) { g.beginPath(); g.moveTo(x, y + 128); g.lineTo(x + 64, y + 128); g.lineTo(x + 192, y); g.lineTo(x + 128, y); g.fill() }
  g.restore()
  return c
}
export const BARREL_ART = { kit: drawBarrel, stencils: drawMarks, marks: MARKS }

/**
 * The marks on the walls of cyan's half, on either look; amber's are these, turned. `wall`: 'far' faces the slots, 'floor' stands for
 * floor and roof. [which, d, b, w, h, way]: metres from the middle and off the middle line, half its width and height, and which way it
 * runs as chart.js signAt has it: along the barrel on the walls, and on floor and roof across it, its top toward the gate, as it would be on a road.
 */
export function marksOn(wall, side) {
  const rule = (b, up) => Array.from({ length: 23 }, (_, i) => 5 * (i + 1)).filter(d => RIBLESS(d)).map(d => [paint(side), d, b + up * (d % 10 ? 0.5 : 1), 0.16, d % 10 ? 0.5 : 1.0])
  if (wall === 'far') return [...METRES.map((m, i) => [metres(i, side), m, 0, 6.6, 5.0]), ...rule(-27.6, 1), ...rule(27.6, -1)]
  return METRES.flatMap((m, i) => [-1, 1].map(e => [metres(i, side), m, e * 14.5, 5.2, 6.6, [0, 1]]))
}
/** Clear of the coils and what is wound round them. */
const RIBLESS = d => [35, 70].every(r => Math.abs(d - r) > 6.2)
