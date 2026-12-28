import { tools, cutBox, disc, U } from './station-art.js'

// What BIG STAR's reactor is made of (src/chamber.js), painted by station-art.js:
// slabs with next to nothing on them, which is most of it, and the few things a
// crew would have to do with, a hatch, a lifting eye, a louvre, and four small ones.
// Heavier than TORUS's plating, and grey: what colour it has is the light's.

/** [x, y, w, h] in units on the sheet, y down. */
export const PARTS = {
  slab: [0, 0, 4, 4], lap: [4, 0, 4, 4],
  hatch: [0, 4, 2, 2], boss: [2, 4, 2, 2], louvre: [4, 4, 4, 2],
  band: [0, 6, 4, 1], chord: [4, 6, 4, 1], keel: [4, 7, 4, 1],
  tag: [0, 7, 1, 1], grip: [1, 7, 1, 1], port: [2, 7, 1, 1], grid: [3, 7, 1, 1],
}
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#53555a', dark: '#34363a', pale: '#767a80', black: '#161719', steel: '#979ca2', bone: '#9b9c97' }

/** The small things, a forearm across: a maker's plate, a grip let in, a socket under its cap, a breather. CORNER's too. */
export function drawFittings(p, at) {
  const { plate, bolt, bolts, slats } = tools(p)
  const small = (k, c = INK.dark) => { const [x, y, w, h] = at(k); plate(x, y, w, h, { cut: 26, edge: 6, r: 0.42, c }); bolts(x + 24, y + 24, w - 48, h - 48, 2, 0, 8); return [x, y, w, h] }
  {
    const [x, y, w, h] = small('tag')
    plate(x + 34, y + 58, w - 68, h - 116, { from: PLATE, to: PLATE + 10, cut: 8, edge: 4, r: 0.5, m: 0.1, c: INK.bone })
    for (let i = 0; i < 5; i++) p.ink(cutBox(x + 46, y + 72 + i * 20, [78, 60, 84, 46, 70][i], 9), INK.black)
    for (let i = 0; i < 8; i++) p.ink(cutBox(x + 146 + i * 6, y + 72, 2 + i % 3, 88), INK.black)
  }
  {
    const [x, y, w, h] = small('grip')
    plate(x + 46, y + 62, w - 92, h - 124, { from: PLATE, to: DEEP, cut: 22, edge: 9, r: 0.7, m: 0.3, c: INK.black })
    plate(x + 58, y + h / 2 - 15, w - 116, 30, { from: PLATE - 10, to: HIGH, cut: 8, edge: 7, r: 0.28, m: 0.95, c: INK.steel })
  }
  {
    const [x, y, w, h] = small('port'), a = x + w / 2, b = y + h / 2
    for (let i = 0; i < 9; i++) p.fill(disc(a, b, 78 - i * 1.5), PLATE + i * 6, { r: 0.34, m: 0.8, c: INK.pale })
    for (let i = 0; i < 8; i++) p.fill(disc(a, b, 52 - i * 1.5), UP - i * 12, { r: 0.6, m: 0.4, c: INK.black })
    for (let i = 0; i < 6; i++) bolt(a + Math.cos(i * Math.PI / 3) * 66, b + Math.sin(i * Math.PI / 3) * 66, 5, UP + 20)
  }
  {
    const [x, y, w, h] = small('grid')
    slats(x + 42, y + 48, w - 84, h - 96, 6)
  }
}

function drawChamber(p) {
  p.fill(cutBox(0, 0, 8 * U, 8 * U), GROOVE, { r: 0.74, m: 0.2, c: INK.black })
  const { plate, bolt, bolts, slats } = tools(p)
  const at = k => { const [x, y, w, h] = PARTS[k]; return [x * U + 6, y * U + 6, w * U - 12, h * U - 12] }
  { // a casting: its edge, one long shallow step, a bolt in each corner
    const [x, y, w, h] = at('slab')
    plate(x, y, w, h, { cut: 30, edge: 9, r: 0.46, c: INK.base })
    plate(x + 70, y + 70, w - 140, h - 140, { from: PLATE, to: PLATE + 12, cut: 90, edge: 10, r: 0.42, c: INK.base })
    bolts(x + 34, y + 34, w - 68, h - 68, 2, 0, 13)
  }
  { // two of them lapped on a slant, with the weld between
    const [x, y, w, h] = at('lap')
    plate(x, y, w, h, { cut: 30, edge: 9, r: 0.48, c: INK.base })
    for (const [g, s, l] of [[p.h, `rgb(${PLATE - 26},180,60)`, 16], [p.c, INK.black, 14], [p.h, `rgb(${PLATE + 8},110,190)`, 5]]) {
      g.strokeStyle = s; g.lineWidth = l
      g.beginPath(); g.moveTo(x + 40, y + h * 0.66); g.lineTo(x + w * 0.42, y + h * 0.66); g.lineTo(x + w * 0.60, y + h * 0.42); g.lineTo(x + w - 40, y + h * 0.42); g.stroke()
    }
    bolts(x + 34, y + 34, w - 68, h - 68, 2, 0, 13)
  }
  { // a way in, a pilot's size
    const [x, y, w, h] = at('hatch')
    plate(x, y, w, h, { cut: 40, edge: 8, r: 0.45, c: INK.dark })
    plate(x + 62, y + 44, w - 124, h - 88, { from: PLATE, to: GROOVE - 14, cut: 66, edge: 6, r: 0.7, c: INK.black })
    plate(x + 78, y + 60, w - 156, h - 120, { from: GROOVE, to: UP, cut: 54, edge: 10, r: 0.38, c: INK.pale })
    plate(x + 140, y + 130, w - 280, h - 260, { from: UP, to: PLATE, cut: 26, edge: 8, r: 0.5, c: INK.dark })
    for (const s of [0.2, 0.74]) p.fill(cutBox(x + 92, y + h * s, 20, 40, 5), HIGH, { r: 0.25, m: 1, c: INK.steel })
    bolts(x + 28, y + 28, w - 56, h - 56, 2, 0, 9)
  }
  { // a lifting eye: a ring let into a boss
    const [x, y, w, h] = at('boss'), a = x + w / 2, b = y + h / 2
    plate(x, y, w, h, { cut: 30, edge: 9, r: 0.44, c: INK.base })
    for (let i = 0; i < 12; i++) p.fill(disc(a, b, 178 - i * 1.6), PLATE + i * 3.4, { r: 0.38, m: 0.7, c: INK.pale })
    for (let i = 0; i < 10; i++) p.fill(disc(a, b, 126 - i * 1.4), UP + 10 - i * 5, { r: 0.5, m: 0.5, c: INK.dark })
    plate(a - 104, b - 26, 208, 52, { from: PLATE - 4, to: HIGH, cut: 14, edge: 8, r: 0.3, m: 0.9, c: INK.base })
    for (let i = 0; i < 8; i++) bolt(a + Math.cos((i + 0.5) * Math.PI / 4) * 152, b + Math.sin((i + 0.5) * Math.PI / 4) * 152, 9, UP)
  }
  { // breathing slots
    const [x, y, w, h] = at('louvre')
    plate(x, y, w, h, { cut: 30, edge: 8, r: 0.5, c: INK.dark })
    slats(x + 60, y + 56, w - 120, h - 112, 9)
    bolts(x + 28, y + 28, w - 56, h - 56, 5, 0, 8)
  }
  { // what frames things: a flat heavy strip, bolted in pairs, with a bevel each side
    const [x, y, w, h] = at('band')
    plate(x - 6, y, w + 12, h, { edge: 14, r: 0.40, m: 0.7, c: INK.pale })
    for (let i = 0; i < 4; i++) for (const s of [0, 40]) for (const yy of [y + 46, y + h - 46]) bolt(x + 110 + i * 256 + s, yy, 9)
    p.fill(cutBox(x + w / 2 - 5, y, 10, h), GROOVE, { r: 0.7, m: 0.3, c: INK.black })
  }
  { // the same, dark and with a bead down it
    const [x, y, w, h] = at('chord')
    plate(x - 6, y, w + 12, h, { edge: 10, r: 0.42, m: 0.7, c: INK.dark })
    plate(x - 6, y + 92, w + 12, h - 184, { from: PLATE, to: UP + 12, edge: 16, r: 0.34, m: 0.75, c: INK.base })
    for (let i = 0; i < 6; i++) for (const yy of [y + 42, y + h - 42]) bolt(x + 80 + i * 171, yy, 7)
  }
  drawFittings(p, at)
  { // a plain dark strip
    const [x, y, w, h] = at('keel')
    plate(x - 6, y, w + 12, h, { edge: 8, r: 0.44, m: 0.7, c: INK.dark })
  }
}

// The four long walls' numbers, a head tall each on the sheet; the blocks', two figures and a rule; and
// the tape, in bone and black. Rows of 128 px, as Station._number and _tape count them.
const MARKS = { cols: 6, rows: 8, tape: 7, long: 12, wide: 1 }
/** Of a wall's number on that sheet: across, and up from the bottom. */
export const FIGURE = { w: 384 / 1536, v0: 0.5, v1: 1 }
/** Where the blocks' begin, as _number counts. */
export const FIRST = 24
const NUMBERS = 18
function drawMarks() {
  const c = document.createElement('canvas'), W = c.width = 1536, H = c.height = 128 * MARKS.rows, g = c.getContext('2d')
  g.fillStyle = '#dcdcd4'; g.textBaseline = 'middle'; g.textAlign = 'center'
  g.font = '700 560px "Arial Narrow", Arial, sans-serif'
  for (let i = 0; i < 4; i++) {
    g.fillText(String(i + 1), 384 * i + 192, 268, 330)
    g.globalCompositeOperation = 'destination-out' // the ties of a stencil
    g.fillRect(384 * i, 250, 384, 14)
    g.globalCompositeOperation = 'source-over'
  }
  g.font = '700 125px "Arial Narrow", Arial, sans-serif'
  for (let i = 0; i < NUMBERS; i++) {
    const x = (i % 6) * 256, y = 512 + ((i / 6) | 0) * 128
    g.fillText(String(i + 5).padStart(2, '0'), x + 128, y + 66)
    g.fillRect(x + 208, y + 18, 10, 92); g.fillRect(x + 38, y + 18, 10, 92)
  }
  const y = 128 * MARKS.tape
  g.save(); g.beginPath(); g.rect(0, y + 4, W, 120); g.clip()
  g.fillRect(0, y, W, 128); g.fillStyle = '#121315'
  for (let x = -128; x < W + 128; x += 128) { g.beginPath(); g.moveTo(x, y + 128); g.lineTo(x + 64, y + 128); g.lineTo(x + 192, y); g.lineTo(x + 128, y); g.fill() }
  g.restore()
  return c
}
export const CHAMBER_ART = { kit: drawChamber, stencils: drawMarks, marks: MARKS }
