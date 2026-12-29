import { tools, cutBox, disc, shape, U } from './station-art.js'
import { drawFittings } from './chamber-art.js'

// What CORNER's tunnels are made of (src/metro.js), painted by station-art.js: cast
// lining, most of it with next to nothing on it, the steel that holds it, shutters and
// cable runs; and what its freight is cased in. All of it grey: colour is the lamps',
// and the paint on the signs.

/** [x, y, w, h] in units on the sheet, y down. The names BIG STAR's sheet has too are what Face.plates deals. */
export const PARTS = {
  slab: [0, 0, 4, 4], lap: [4, 0, 4, 4],
  hatch: [0, 4, 2, 2], boss: [2, 4, 2, 2], louvre: [4, 4, 4, 1], shutter: [4, 5, 4, 1],
  band: [0, 6, 4, 1], chord: [4, 6, 4, 1], cable: [4, 7, 2, 1], keel: [6, 7, 2, 1],
  tag: [0, 7, 1, 1], grip: [1, 7, 1, 1], port: [2, 7, 1, 1], grid: [3, 7, 1, 1],
}
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#57595c', dark: '#35373a', pale: '#7a7d80', black: '#151618', steel: '#979ca0', cast: '#626362' }

function drawMetro(p) {
  p.fill(cutBox(0, 0, 8 * U, 8 * U), GROOVE, { r: 0.8, m: 0.1, c: INK.black })
  const { plate, bolt, bolts, slats } = tools(p)
  const at = k => { const [x, y, w, h] = PARTS[k]; return [x * U + 6, y * U + 6, w * U - 12, h * U - 12] }
  { // a cast segment: its flange, a sunk field, and the four sockets it was lifted by
    const [x, y, w, h] = at('slab')
    plate(x, y, w, h, { cut: 18, edge: 8, r: 0.66, m: 0.05, c: INK.cast })
    plate(x + 58, y + 58, w - 116, h - 116, { from: PLATE, to: PLATE - 16, cut: 26, edge: 12, r: 0.72, m: 0.03, c: INK.cast })
    for (const a of [0.24, 0.76]) for (const b of [0.24, 0.76]) { p.fill(disc(x + w * a, y + h * b, 17), PLATE - 34, { r: 0.8, m: 0.1, c: INK.dark }); p.fill(disc(x + w * a, y + h * b, 9), DEEP + 30, { r: 0.8, m: 0.1, c: INK.black }) }
  }
  { // the same, bolted to its neighbours through pockets down two sides
    const [x, y, w, h] = at('lap')
    plate(x, y, w, h, { cut: 18, edge: 8, r: 0.64, m: 0.05, c: INK.cast })
    plate(x + 150, y + 40, w - 300, h - 80, { from: PLATE, to: PLATE - 16, cut: 26, edge: 12, r: 0.7, m: 0.03, c: INK.cast })
    for (const s of [0, 1]) for (let i = 0; i < 2; i++) {
      const a = x + (s ? w - 122 : 30), b = y + 190 + i * (h - 380 - 110)
      plate(a, b, 92, 110, { from: PLATE, to: PLATE - 52, cut: 14, edge: 9, r: 0.7, m: 0.2, c: INK.dark })
      bolt(a + 46, b + 55, 19, PLATE - 52)
    }
  }
  { // a door into the wall, a pilot's size
    const [x, y, w, h] = at('hatch')
    plate(x, y, w, h, { cut: 20, edge: 8, r: 0.5, c: INK.dark })
    plate(x + 50, y + 40, w - 100, h - 80, { from: PLATE, to: GROOVE - 14, cut: 12, edge: 6, r: 0.7, c: INK.black })
    plate(x + 62, y + 52, w - 124, h - 104, { from: GROOVE, to: UP - 8, cut: 10, edge: 7, r: 0.42, c: INK.base })
    for (const s of [0.32, 0.5]) plate(x + 100, y + h * s, w - 200, 34, { from: UP - 8, to: PLATE - 10, cut: 8, edge: 5, r: 0.5, c: INK.dark })
    p.fill(cutBox(x + w - 130, y + h * 0.66, 24, 90, 8), HIGH, { r: 0.25, m: 1, c: INK.steel })
  }
  { // a boss: a lifting eye in a cast block, a socket in a wall
    const [x, y, w, h] = at('boss'), a = x + w / 2, b = y + h / 2
    plate(x, y, w, h, { cut: 40, edge: 9, r: 0.5, c: INK.base })
    plate(a - 170, b - 170, 340, 340, { from: PLATE, to: GROOVE - 20, cut: 60, edge: 12, r: 0.62, c: INK.dark })
    plate(a - 150, b - 32, 300, 64, { from: GROOVE - 20, to: HIGH - 10, cut: 18, edge: 12, r: 0.32, m: 0.9, c: INK.pale })
    bolts(x + 40, y + 40, w - 80, h - 80, 2, 0, 15)
  }
  for (const k of ['louvre', 'shutter']) { // slots to breathe through; and a roller shutter, down
    const [x, y, w, h] = at(k)
    if (k === 'louvre') { plate(x, y, w, h, { cut: 14, edge: 7, r: 0.5, c: INK.dark }); slats(x + 44, y + 34, w - 88, h - 68, 5); continue }
    plate(x - 6, y - 6, w + 12, h + 12, { edge: 4, r: 0.55, c: INK.dark })
    for (let i = 0; i < 4; i++) for (let j = 0; j < 10; j++) { const s = (h + 12) / 4; p.fill(cutBox(x - 6, y - 6 + i * s + j * 2.6, w + 12, s - j * 5.2 - 3), GROOVE + 12 + Math.sqrt(1 - (1 - j / 10) ** 2) * 70, { r: 0.46, m: 0.6, c: INK.base }) }
  }
  { // what frames things: a flat heavy strip, bolted in pairs, with a bevel each side
    const [x, y, w, h] = at('band')
    plate(x - 6, y, w + 12, h, { edge: 14, r: 0.42, m: 0.65, c: INK.pale })
    for (let i = 0; i < 4; i++) for (const s of [0, 40]) for (const yy of [y + 46, y + h - 46]) bolt(x + 110 + i * 256 + s, yy, 9)
    p.fill(cutBox(x + w / 2 - 5, y, 10, h), GROOVE, { r: 0.7, m: 0.3, c: INK.black })
  }
  { // a rail: its foot, and its head worn bright
    const [x, y, w, h] = at('chord')
    plate(x - 6, y, w + 12, h, { edge: 10, r: 0.55, m: 0.6, c: INK.dark })
    plate(x - 6, y + 88, w + 12, h - 176, { from: PLATE, to: HIGH, edge: 18, r: 0.24, m: 0.95, c: INK.steel })
    for (let i = 0; i < 4; i++) for (const yy of [y + 44, y + h - 44]) bolt(x + 128 + i * 256, yy, 13)
  }
  { // four cables in a tray, and a cleat over them
    const [x, y, w, h] = at('cable')
    plate(x - 6, y, w + 12, h, { to: GROOVE - 40, edge: 6, r: 0.75, m: 0.3, c: INK.black })
    let yy = y + 20
    for (const [d, c, r] of [[54, INK.dark, 0.5], [40, INK.pale, 0.42], [40, INK.dark, 0.5], [54, INK.base, 0.45]]) {
      for (let i = 0; i < d; i++) { const q = (i + 0.5) / d * 2 - 1; p.fill(cutBox(x - 6, yy + i, w + 12, 1.5), GROOVE - 34 + Math.sqrt(1 - q * q) * d * 1.9, { r, m: 0.3, c }) }
      yy += d + 6
    }
    plate(x + w * 0.4, y + 6, 60, h - 12, { from: PLATE, to: HIGH + 10, cut: 8, edge: 6, r: 0.4, c: INK.dark })
  }
  drawFittings(p, at)
  { // a plain dark strip
    const [x, y, w, h] = at('keel')
    plate(x - 6, y, w + 12, h, { edge: 8, r: 0.46, m: 0.6, c: INK.dark })
  }
}

// The signs: the three lines' numbers and their arrows, each in its line's colour, a
// closed mark and stripes; then the freight's numbers; then tape. Rows of 128 px, as
// Station._number and _tape count them.
const MARKS = { cols: 6, rows: 12, tape: 11, long: 12, wide: 1 }
export const PAINT = ['#3cc4ea', '#ff8c22', '#c9c6cc'] // cyan's, amber's, and the line that goes nowhere
/** Where a big one is on that sheet, [u0, v0, u1, v1]: `kind` 0 a number, 1 an arrow, 2 a stretch of stripe. */
export const sign = (line, kind) => kind === 2 ? [0.78, 1 - (672 + line * 154) / 1536, 0.97, 1 - (544 + line * 154) / 1536] : [line / 4, 1 - (kind + 1) / 3, (line + 1) / 4, 1 - kind / 3]
export const SHUT = [0.75, 2 / 3, 1, 1]
/**
 * The paint on a wall, on either look: [which, x, y, w, h, way]. Half its width and height; `way`: for an arrow, which way along the
 * wall it points, [u, v]; a number stands up along v. x is from the hall for a tunnel's side `s`, and from the middle for the hall's walls,
 * round the mouth of a line, or with nothing on them: there `line` is the one its v = -6 goes to. A stripe, long and thin, is laid along its way.
 */
export function signsOn(kind, line, s = 1) {
  if (kind === 'side') return [
    [sign(line, 0), 10, line === 2 ? 5 : -5.4, 2.3, 3.1],
    ...line === 2 ? [[SHUT, 10, -3, 2.2, 2.2]] : (s < 0 ? [[30, -6]] : [[10, 3.4], [50, -6]]).map(([x, y]) => [sign(line, 1), x, y, 2.0, 2.7, [1, 0]]),
  ]
  if (kind === 'mouth') return [-1, 1].flatMap(e => [[sign(line, 0), e * 18.6, 3.2, 2.4, 3.3], line === 2 ? [SHUT, e * 18.6, -4.4, 2, 2] : [sign(line, 1), e * 18.6, -4.4, 2, 2.7, [-e, 0]]]) // both toward it
  return [
    [sign(line, 2), 4.15, -10.6, 17.15, 0.5, [1, 0]], [sign(line, 0), -8, -4.4, 3.7, 5.0], [sign(line, 1), 2.4, -4.4, 3.2, 4.3, [1, 0]],
    [sign(2, 2), 14, 12.15, 9.15, 0.5, [0, 1]], [sign(2, 0), 8, 6.6, 2.5, 3.4], [sign(2, 1), 8, 14.4, 2.4, 3.2, [0, 1]],
  ]
}
/** Where the freight's numbers begin, as _number counts. */
export const FIRST = 48
export const NUMBERS = 18
function drawMarks(size = 1536) {
  const c = document.createElement('canvas'), W = 1536, H = 128 * MARKS.rows, g = (c.width = c.height = size, c.getContext('2d'))
  g.scale(size / W, size / H)
  g.textBaseline = 'middle'; g.textAlign = 'center'
  const cutAcross = (x, y, w, h) => { g.globalCompositeOperation = 'destination-out'; g.fillRect(x, y, w, h); g.globalCompositeOperation = 'source-over' }
  for (let i = 0; i < 3; i++) {
    const x = 384 * i
    g.fillStyle = PAINT[i]
    g.font = '700 560px "Arial Narrow", Arial, sans-serif'
    g.fillText(String(i + 1), x + 192, 268, 330)
    cutAcross(x, 250, 384, 14) // the ties of a stencil
    for (const [d, w] of [[0, 96], [140, 96]]) shape([[x + 20 + d, 552], [x + 20 + d + w, 552], [x + 176 + d + w * 0.35, 768], [x + 20 + d + w, 984], [x + 20 + d, 984], [x + 80 + d + w * 0.35, 768]])(g), g.fill()
    g.fillRect(1152, 528 + i * 154, 384, 160)
  }
  // Shut: a ring with a bar through it.
  g.fillStyle = PAINT[2]; g.strokeStyle = PAINT[2]; g.lineWidth = 52
  g.beginPath(); g.arc(1344, 256, 150, 0, 7); g.stroke()
  g.save(); g.translate(1344, 256); g.rotate(-Math.PI / 4); g.fillRect(-150, -26, 300, 52); g.restore()
  g.fillStyle = '#cfd2cc'; g.font = '700 125px "Arial Narrow", Arial, sans-serif'
  for (let i = 0; i < NUMBERS; i++) {
    const x = (i % 6) * 256, y = 1024 + ((i / 6) | 0) * 128
    g.fillText(String(i + 11), x + 128, y + 66)
    g.fillRect(x + 208, y + 18, 10, 92); g.fillRect(x + 38, y + 18, 10, 92)
  }
  const y = 128 * MARKS.tape
  g.save(); g.beginPath(); g.rect(0, y + 4, W, 120); g.clip()
  g.fillRect(0, y, W, 128); g.fillStyle = '#121315'
  for (let x = -128; x < W + 128; x += 128) { g.beginPath(); g.moveTo(x, y + 128); g.lineTo(x + 64, y + 128); g.lineTo(x + 192, y); g.lineTo(x + 128, y); g.fill() }
  g.restore()
  return c
}
export const METRO_ART = { kit: drawMetro, stencils: drawMarks, marks: MARKS }
