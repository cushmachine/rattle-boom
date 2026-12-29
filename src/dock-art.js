import { tools, cutBox, disc, U } from './station-art.js'
import { drawFittings } from './chamber-art.js'
import { PAINT, figure } from './barrel-art.js'
import { LOCKS, W } from './locks.js'

// What AIRLOCK's docks are made of (src/dock.js), painted by station-art.js: armour laid in
// lapped plates, the rods and the bolts that shut a door as big as a house, shutters, pipes. All of it
// grey: colour is the lock's light, and the paint.

/** [x, y, w, h] in units on the sheet, y down. The names BIG STAR's sheet has too are what Face.plates deals. */
export const PARTS = {
  slab: [0, 0, 4, 4], lap: [4, 0, 4, 4],
  hatch: [0, 4, 2, 2], boss: [2, 4, 2, 2], louvre: [4, 4, 2, 1], pipe: [6, 4, 2, 1], shutter: [4, 5, 4, 1],
  band: [0, 6, 4, 1], rod: [4, 6, 4, 1], jaw: [4, 7, 2, 1], keel: [6, 7, 2, 1],
  tag: [0, 7, 1, 1], grip: [1, 7, 1, 1], port: [2, 7, 1, 1], grid: [3, 7, 1, 1],
}
const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#57595d', dark: '#33353a', pale: '#7d8083', black: '#141518', steel: '#9da1a4', cast: '#5f6165' }

function drawDock(p) {
  p.fill(cutBox(0, 0, 8 * U, 8 * U), GROOVE, { r: 0.75, m: 0.2, c: INK.black })
  const { plate, bolt, slats } = tools(p)
  const at = k => { const [x, y, w, h] = PARTS[k]; return [x * U + 6, y * U + 6, w * U - 12, h * U - 12] }
  { // a sheet of armour: a chamfer all round, and a weld a third of the way across it
    const [x, y, w, h] = at('slab')
    plate(x, y, w, h, { cut: 54, edge: 14, r: 0.5, m: 0.5, c: INK.cast })
    plate(x + w * 0.66, y + 20, 12, h - 40, { from: PLATE, to: PLATE - 16, edge: 4, r: 0.65, m: 0.4, c: INK.dark })
  }
  { // two of them, one laid half over the other and held by great square nuts
    const [x, y, w, h] = at('lap')
    plate(x, y, w, h, { cut: 54, edge: 14, r: 0.5, m: 0.5, c: INK.base })
    plate(x, y, w, h * 0.42, { from: PLATE, to: UP + 8, cut: 40, edge: 18, r: 0.44, m: 0.55, c: INK.cast })
    for (let i = 0; i < 5; i++) { const a = x + 110 + i * (w - 220) / 4; plate(a - 26, y + h * 0.34 - 26, 52, 52, { from: UP + 8, to: HIGH + 12, cut: 12, edge: 9, r: 0.36, m: 0.85, c: INK.pale }) }
  }
  { // a way through for a man, dogged shut
    const [x, y, w, h] = at('hatch')
    plate(x, y, w, h, { cut: 60, edge: 10, r: 0.48, c: INK.dark })
    plate(x + 60, y + 60, w - 120, h - 120, { from: PLATE, to: GROOVE - 14, cut: 70, edge: 8, r: 0.7, c: INK.black })
    plate(x + 78, y + 78, w - 156, h - 156, { from: GROOVE, to: UP, cut: 60, edge: 12, r: 0.42, c: INK.base })
    for (const a of [0.1, 0.9]) for (const b of [0.3, 0.7]) plate(x + w * a - 34, y + h * b - 20, 68, 40, { from: PLATE, to: HIGH, cut: 8, edge: 8, r: 0.32, m: 0.9, c: INK.pale })
    for (let i = 0; i < 6; i++) p.fill(disc(x + w / 2, y + h / 2, 62 - i * 2), UP + i * 6, { r: 0.3, m: 0.95, c: INK.steel })
    p.fill(disc(x + w / 2, y + h / 2, 38), UP - 20, { r: 0.6, m: 0.5, c: INK.dark })
  }
  { // a clamp's foot: four claws round a socket
    const [x, y, w, h] = at('boss'), a = x + w / 2, b = y + h / 2
    plate(x, y, w, h, { cut: 40, edge: 10, r: 0.5, c: INK.base })
    for (let i = 0; i < 10; i++) p.fill(disc(a, b, 150 - i * 1.6), PLATE - i * 9, { r: 0.65, m: 0.4, c: INK.black })
    for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) plate(a + i * 136 - (i ? 62 : 44), b + j * 136 - (j ? 62 : 44), i ? 124 : 88, j ? 124 : 88, { from: PLATE, to: HIGH + 8, cut: 18, edge: 12, r: 0.36, m: 0.8, c: INK.pale })
    for (let i = 0; i < 8; i++) p.fill(disc(a, b, 58 - i * 2), GROOVE + i * 9, { r: 0.35, m: 0.9, c: INK.pale })
  }
  { // breathing slots
    const [x, y, w, h] = at('louvre')
    plate(x, y, w, h, { cut: 14, edge: 7, r: 0.5, c: INK.dark }); slats(x + 34, y + 30, w - 68, h - 60, 4)
  }
  const round = (x, y, w, h, c, r, m, top) => { for (let i = 0; i < h; i += 2) { const q = (i + 1) / h * 2 - 1; p.fill(cutBox(x - 6, y + i, w + 12, 2.5), DEEP + 24 + Math.sqrt(1 - q * q) * (top - DEEP - 24), { r, m, c }) } }
  { // two pipes side by side in a tray, with a strap over them
    const [x, y, w, h] = at('pipe')
    plate(x - 6, y, w + 12, h, { to: GROOVE - 40, edge: 6, r: 0.75, m: 0.3, c: INK.black })
    round(x, y + 14, w, 122, INK.base, 0.42, 0.6, HIGH); round(x, y + 146, w, 84, INK.pale, 0.36, 0.75, UP)
    plate(x + w * 0.42, y + 4, 70, h - 8, { from: PLATE, to: HIGH + 14, cut: 8, edge: 8, r: 0.4, c: INK.dark })
  }
  { // a roller shutter, down
    const [x, y, w, h] = at('shutter'), s = (h + 12) / 3
    plate(x - 6, y - 6, w + 12, h + 12, { edge: 4, r: 0.55, c: INK.dark })
    for (let i = 0; i < 3; i++) for (let j = 0; j < 12; j++) p.fill(cutBox(x - 6, y - 6 + i * s + j * 2.6, w + 12, s - j * 5.2 - 4), GROOVE + 8 + Math.sqrt(1 - (1 - j / 12) ** 2) * 76, { r: 0.46, m: 0.6, c: INK.base })
  }
  { // what frames things: a flat heavy strip with a bevel each side, a bolt here and there
    const [x, y, w, h] = at('band')
    plate(x - 6, y, w + 12, h, { edge: 20, r: 0.42, m: 0.65, c: INK.pale })
    for (let i = 0; i < 2; i++) for (const yy of [y + 58, y + h - 58]) bolt(x + 256 + i * 512, yy, 16)
    p.fill(cutBox(x + w / 2 - 5, y, 10, h), GROOVE, { r: 0.7, m: 0.3, c: INK.black })
  }
  { // a piston's rod, as bright as it is worn, in its bed; and a gland round it
    const [x, y, w, h] = at('rod')
    plate(x - 6, y, w + 12, h, { to: GROOVE - 30, edge: 8, r: 0.7, m: 0.3, c: INK.dark })
    round(x, y + 34, w, h - 68, INK.steel, 0.2, 0.95, HIGH)
    for (const a of [0.02, 0.52]) plate(x + w * a, y + 12, 74, h - 24, { from: PLATE, to: HIGH + 16, cut: 12, edge: 12, r: 0.42, m: 0.7, c: INK.base })
  }
  { // the head of a bolt: a wedge of steel, stepped, with two sockets
    const [x, y, w, h] = at('jaw')
    plate(x, y, w, h, { cut: 30, edge: 18, to: UP, r: 0.4, m: 0.65, c: INK.pale })
    plate(x + 60, y + 40, w - 120, h - 80, { from: UP, to: HIGH + 14, cut: 18, edge: 14, r: 0.34, m: 0.8, c: INK.steel })
    for (const a of [0.3, 0.7]) p.fill(disc(x + w * a, y + h / 2, 26), GROOVE, { r: 0.7, m: 0.4, c: INK.black })
  }
  drawFittings(p, at)
  { // a plain dark strip
    const [x, y, w, h] = at('keel')
    plate(x - 6, y, w + 12, h, { edge: 8, r: 0.46, m: 0.6, c: INK.dark })
  }
}

// The marks: the corridors' numbers; then the two docks' letters, each in its side's colour, and an arrow in each; then
// the cargo's numbers, and tape. Rows of 128 px, as Station._number and _tape count them.
const MARKS = { cols: 6, rows: 12, tape: 11, long: 12, wide: 1 }
const BONE = '#d6d7d4'
/** Where one is on that sheet, [u0, v0, u1, v1]: a corridor's number; a dock's letter; an arrow in a side's colour; and plain paint, cyan, amber, bone. */
export const number = i => [i / 5, 2 / 3, (i + 1) / 5, 1]
export const letter = side => [side / 4, 1 - 1152 / 1536, (side + 1) / 4, 2 / 3]
export const arrow = side => [0.5 + side / 4, 1 - 864 / 1536, 0.75 + side / 4, 2 / 3]
export const paint = k => [0.5 + (k + 0.42) / 6, 1 - 1060 / 1536, 0.5 + (k + 0.58) / 6, 1 - 1010 / 1536]
/** Where the cargo's numbers begin, as _number counts. */
export const FIRST = 54
export const NUMBERS = 12
function drawMarks(size = 1536) {
  const c = document.createElement('canvas'), W = 1536, g = (c.width = c.height = size, c.getContext('2d'))
  g.scale(size / W, size / W)
  for (let i = 0; i < 5; i++) figure(g, String(i + 1), BONE, i * W / 5, 0, W / 5, 512)
  for (const side of [0, 1]) {
    figure(g, 'AB'[side], PAINT[side], 384 * side, 512, 384, 640)
    g.fillStyle = PAINT[side]
    const x = 768 + 384 * side, y = 512, m = y + 176
    for (const d of [0, 118]) { g.beginPath(); for (const [a, b] of [[40, 40], [130, 40], [226, 176], [130, 312], [40, 312], [136, 176]]) g.lineTo(x + d + a, y + b); g.fill() }
    g.globalCompositeOperation = 'destination-out'; g.fillRect(x, m - 5, 384, 10); g.globalCompositeOperation = 'source-over'
  }
  for (const [k, ink] of [...PAINT, BONE].entries()) { g.fillStyle = ink; g.fillRect(768 + 256 * k, 940, 256, 190) }
  for (let i = 0; i < NUMBERS; i++) {
    const x = (i % 6) * 256, y = 1152 + ((i / 6) | 0) * 128
    figure(g, String(21 + i * 7), BONE, x + 40, y - 14, 176, 156)
    g.fillStyle = BONE; g.fillRect(x + 208, y + 24, 10, 80); g.fillRect(x + 38, y + 24, 10, 80)
  }
  const y = 128 * MARKS.tape
  g.save(); g.beginPath(); g.rect(0, y + 4, W, 120); g.clip()
  g.fillStyle = '#c9cccb'; g.fillRect(0, y, W, 128); g.fillStyle = '#121315'
  for (let x = -128; x < W + 128; x += 128) { g.beginPath(); g.moveTo(x, y + 128); g.lineTo(x + 64, y + 128); g.lineTo(x + 192, y); g.lineTo(x + 128, y); g.fill() }
  g.restore()
  return c
}
export const DOCK_ART = { kit: drawDock, stencils: drawMarks, marks: MARKS }

/** Which corridor it is that cyan's end has as `no`, at an end that is cyan's turned (`side` 1). */
export const noAt = (no, side) => LOCKS.findIndex(([x, y]) => x === LOCKS[no][0] && Math.abs(y + (side ? 1 : -1) * LOCKS[no][1]) < 1e-9)
/**
 * The marks, on either look, for a flat piece as cyan's half has it; amber's is that, turned. [which, x, y, half its width, half its height, way]:
 * from the middle of what it is on, `way` as chart.js signAt has it.
 *   lock     on the bulkhead's face: the corridors' numbers, by their mouths; x is the world's
 *   inside   on wall `k` of corridor `no`: its number, and the way to one of the gates; x runs to cyan's
 *   dock     on a dock's long walls, `no` for the one it is: a letter on its great door (W), and on the others the way to its gate. x is from the bulkhead
 */
export function marksOn(kind, side, no = 0, k = 0) {
  if (kind === 'lock') return LOCKS.flatMap(([x, y], i) => i < 4 ? [[number(noAt(i, side)), x - Math.sign(x) * 12.8, y, 2.9, 4.4]] : [-1, 1].map(s => [number(4), s * 17.2, 0, 1.8, 2.7]))
  if (kind === 'inside') return k % 2 ? [[number(no), -4.7, 0, 2.0, 3.0], [arrow(0), 4.7, 0, 2.5, 2.4, [1, 0]]] : [[number(no), 4.7, 0, 2.0, 3.0], [arrow(1), -4.7, 0, 2.5, 2.4, [-1, 0]]]
  if (no !== W) return (no === 1 ? side ? [17.5, 50] : [22.5, 52.5] : no ? [8, 30, 52] : [6, 30, 54]).map(x => [arrow(side), x, 0, 3.4, 3.3, [1, 0]])
  return side ? [15, 45].map(x => [letter(1), x + 0, 0, 4.6, 7.2]) : [[letter(0), 30, 0, 6.6, 10.4]]
}
