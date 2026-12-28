import { tools, cutBox, disc, drawStencils, U } from './station-art.js'

// What BIG STAR's reactor is made of (src/chamber.js), painted by station-art.js:
// slabs with next to nothing on them, which is most of it, and the few things a
// crew would have to do with, a hatch, a lifting eye, a louvre. Heavier than
// TORUS's plating and with no ochre in it: amber is a side.

/** [x, y, w, h] in units on the sheet, y down. */
export const PARTS = {
  slab: [0, 0, 4, 4], lap: [4, 0, 4, 4],
  hatch: [0, 4, 2, 2], boss: [2, 4, 2, 2], louvre: [4, 4, 4, 2],
  band: [0, 6, 4, 1], chord: [4, 6, 4, 1], liner: [0, 7, 4, 1], keel: [4, 7, 4, 1],
}
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#4d535c', dark: '#30353d', pale: '#6f7781', black: '#15171b', steel: '#8b95a1' }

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
  { // the inside of things: ribbed, dirty
    const [x, y, w, h] = at('liner')
    plate(x - 6, y - 6, w + 12, h + 12, { to: GROOVE + 20, edge: 4, r: 0.7, m: 0.4, c: INK.black })
    for (let i = 0; i < 8; i++) plate(x + 10 + i * 128, y + 10, 100, h - 20, { from: GROOVE + 20, to: PLATE, cut: 10, edge: 7, r: 0.55, c: INK.dark })
  }
  { // a plain dark strip
    const [x, y, w, h] = at('keel')
    plate(x - 6, y, w + 12, h, { edge: 8, r: 0.44, m: 0.7, c: INK.dark })
  }
}

// The four long walls, then the blocks.
const NAMES = ['1', '2', '3', '4', ...Array.from({ length: 20 }, (_, i) => String(i + 5).padStart(2, '0'))]
const MARKS = { cols: 6, rows: 6, tape: 4, long: 12, wide: 1 }
export const CHAMBER_ART = { kit: drawChamber, stencils: drawStencils(NAMES, MARKS), marks: MARKS }
