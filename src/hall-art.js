import { Pen, tools, cutBox, disc, shape, U, NOISE } from './station-art.js'

// What BLOCKS's hall is made of (src/hall.js), painted by station-art.js: a
// sheet of big calm plates and the fittings that go along the ribs, a tile of
// cast concrete, and stencils tall enough to be read across the room. All of it
// is a neutral grey: what colour a thing is painted comes with the wall.

/** [x, y, w, h] in units on the sheet, y down, and how many metres long each is drawn to be. */
export const PIECES = {
  slab: { box: [0, 0, 4, 4], long: 8.8 }, panel: { box: [4, 0, 4, 2], long: 8.8 },
  node: { box: [4, 2, 2, 2], long: 3.2 }, cap: { box: [6, 2, 2, 2], long: 1.4 },
  edgeA: { box: [0, 4, 8, 1], long: 10 }, edgeB: { box: [0, 5, 8, 1], long: 10 },
  beam: { box: [0, 6, 4, 1], long: 5 }, armour: { box: [4, 6, 4, 1], long: 3.2 },
  tray: { box: [0, 7, 4, 0.5], long: 8 }, side: { box: [0, 7.5, 4, 0.5], long: 6.4 },
  plain: { box: [4, 7, 4, 1], long: 6.4 },
}

const DEEP = 22, GROOVE = 78, PLATE = 128, UP = 156, HIGH = 192
const INK = { base: '#9b9c9d', dark: '#5d5f61', pale: '#b9babb', black: '#1c1d1e', steel: '#c9cbcd' }

function drawHall(p) {
  p.fill(cutBox(0, 0, 8 * U, 8 * U), GROOVE, { r: 0.75, m: 0.2, c: INK.black })
  const { plate, bolt, bolts, slats, label } = tools(p)
  const at = (k, e = 7) => { const [x, y, w, h] = PIECES[k].box; return [x * U + e, y * U + e, w * U - 2 * e, h * U - 2 * e] }
  const sheet = (x, y, w, h, o) => plate(x, y, w, h, { c: INK.base, r: 0.56, m: 0.12, ...o })

  { // the calm one: a slab, its weld, and nothing in the middle
    const [x, y, w, h] = at('slab', 5)
    sheet(x, y, w, h, { cut: 14, edge: 8 })
    bolts(x + 26, y + 26, w - 52, h - 52, 2, 0, 8)
    bolts(x + 26, y + 90, w - 52, h - 180, 2, 0, 5)
    bolts(x + 90, y + 26, w - 180, h - 52, 2, 0, 5)
  }
  { // two plates lapped, half as tall
    const [x, y, w, h] = at('panel', 5)
    sheet(x, y, w, h, { cut: 14, edge: 8 })
    sheet(x + w * 0.62, y + 10, w * 0.38 - 10, h - 20, { from: PLATE, to: PLATE + 14, cut: 10, edge: 6 })
    for (let i = 0; i < 8; i++) bolt(x + w * 0.62 + 22, y + 40 + i * (h - 80) / 7, 5, PLATE + 14)
    bolts(x + 26, y + 26, w - 52, h - 52, 2, 0, 8)
  }
  { // where two ribs cross: a bolted cover
    const [x, y, w, h] = at('node', 4), a = x + w / 2, b = y + h / 2
    plate(x, y, w, h, { cut: 40, edge: 8, c: INK.base, r: 0.45, m: 0.5 })
    plate(x + 60, y + 60, w - 120, h - 120, { from: PLATE, to: GROOVE, cut: 70, edge: 6, c: INK.black, r: 0.7 })
    plate(x + 72, y + 72, w - 144, h - 144, { from: GROOVE, to: UP, cut: 62, edge: 9, c: INK.dark, r: 0.45, m: 0.5 })
    for (let i = 0; i < 8; i++) bolt(a + Math.cos((i + 0.5) * Math.PI / 4) * 128, b + Math.sin((i + 0.5) * Math.PI / 4) * 128, 11, UP)
    for (let i = 0; i < 6; i++) p.fill(disc(a, b, 62 - i * 1.5), UP - i * 12, { r: 0.5, m: 0.6, c: INK.black })
    bolts(x + 30, y + 30, w - 60, h - 60, 2, 0, 12); bolts(x + 30, y + 120, w - 60, h - 240, 2, 0, 9); bolts(x + 120, y + 30, w - 240, h - 60, 2, 0, 9)
  }
  { // the armour on a block's corner
    const [x, y, w, h] = at('cap', 3)
    plate(x, y, w, h, { edge: 12, r: 0.42, m: 0.9, c: INK.pale })
    for (const [a, b] of [[0.26, 0.26], [0.74, 0.26], [0.74, 0.74], [0.26, 0.74]]) bolt(x + w * a, y + h * b, 26)
    p.fill(cutBox(x + w / 2 - 70, y + h / 2 - 8, 140, 16), PLATE + 14, { r: 0.35, m: 1 })
  }
  // The band round a bay, where the detail lives. Its length runs with the rib.
  for (const [k, vents, hatch] of [['edgeA', [0.06, 0.70], 0.40], ['edgeB', [0.33], 0.82]]) {
    const [x, y, w, h] = at(k, 4)
    let from = 0
    for (const to of k === 'edgeA' ? [0.28, 0.62, 1] : [0.22, 0.75, 1]) { // three lengths, butted
      sheet(x + w * from, y, w * (to - from) - 6, h, { cut: 12, edge: 7, c: INK.base, r: 0.5, m: 0.3 })
      bolts(x + w * from + 26, y + 24, w * (to - from) - 58, h - 48, Math.round((to - from) * 18), 0, 6)
      from = to
    }
    for (const f of vents) slats(x + w * f, y + 62, 330, h - 124, 13, true)
    const a = x + w * hatch
    plate(a, y + 46, 300, h - 92, { from: PLATE, to: GROOVE, cut: 28, edge: 5, c: INK.black, r: 0.7 })
    plate(a + 9, y + 55, 282, h - 110, { from: GROOVE, to: UP, cut: 24, edge: 7, c: INK.dark, r: 0.45, m: 0.4 })
    p.fill(cutBox(a + 226, y + h / 2 - 26, 16, 52, 5), HIGH, { r: 0.28, m: 1, c: INK.steel })
    label(x + w * (k === 'edgeA' ? 0.52 : 0.60), y + 96)
    // A conduit let into it, clamped.
    const c0 = x + w * (k === 'edgeA' ? 0.86 : 0.05), cw = w * 0.13
    plate(c0, y + 84, cw, 78, { from: PLATE, to: DEEP + 20, edge: 5, c: INK.black, r: 0.8 })
    for (const [o, d] of [[8, 34], [48, 22]]) for (let i = 0; i < d; i++) { const q = (i + 0.5) / d * 2 - 1; p.fill(cutBox(c0 + 5, y + 84 + o + i, cw - 10, 1.5), GROOVE + Math.sqrt(1 - q * q) * d * 1.6, { r: 0.4, m: 0.5, c: o === 8 ? INK.pale : INK.dark }) }
    for (const f of [0.25, 0.75]) plate(c0 + cw * f - 14, y + 74, 28, 98, { from: PLATE, to: HIGH, cut: 6, edge: 5, c: INK.dark })
  }
  { // the rib itself: a flanged beam, riveted, lightened
    const [x, y, w, h] = at('beam', 0)
    plate(x, y + 4, w, h - 8, { edge: 9, c: INK.base, r: 0.42, m: 0.45 })
    plate(x, y + 62, w, h - 124, { from: PLATE, to: GROOVE + 14, edge: 9, c: INK.dark, r: 0.5, m: 0.4 })
    for (let i = 0; i < 4; i++) {
      const a = x + 48 + i * 256
      plate(a, y + 82, 160, h - 164, { from: GROOVE + 14, to: DEEP, cut: 40, edge: 8, c: INK.black, r: 0.8 })
      plate(x + i * 256 - 14, y + 62, 28, h - 124, { from: GROOVE, to: PLATE - 6, edge: 6, c: INK.base, r: 0.45, m: 0.45 })
    }
    for (let i = 0; i < 16; i++) for (const yy of [y + 34, y + h - 34]) bolt(x + 32 + i * 64, yy, 8)
  }
  { // steel along a block's edge
    const [x, y, w, h] = at('armour', 0)
    plate(x + 2, y + 2, w - 4, h - 4, { edge: 10, r: 0.42, m: 0.9, c: INK.pale })
    p.fill(cutBox(x, y + h * 0.64, w, 9), PLATE - 22, { r: 0.6, m: 0.6, c: INK.dark })
    for (let i = 0; i < 5; i++) bolt(x + w * (i + 0.5) / 5, y + h * 0.36, 17)
  }
  { // what runs in the channel beside a rib
    const [x, y, w, h] = at('tray', 0)
    plate(x, y, w, h, { to: GROOVE - 34, edge: 4, c: INK.black, r: 0.8, m: 0.3 })
    let yy = y + 12
    for (const [d, c, r] of [[40, INK.pale, 0.35], [20, INK.dark, 0.5], [30, INK.steel, 0.3]]) {
      for (let i = 0; i < d; i++) { const q = (i + 0.5) / d * 2 - 1; p.fill(cutBox(x, yy + i, w, 1.5), GROOVE - 30 + Math.sqrt(1 - q * q) * d * 1.9, { r, m: 0.6, c }) }
      yy += d + 6
    }
    for (const s of [0.1, 0.43, 0.76]) plate(x + w * s, y + 5, 30, h - 10, { from: PLATE, to: HIGH + 14, cut: 6, edge: 5, c: INK.dark })
  }
  { // the channel's walls: stiffeners
    const [x, y, w, h] = at('side', 0)
    plate(x, y, w, h, { to: GROOVE + 10, edge: 4, c: INK.dark, r: 0.6, m: 0.3 })
    for (let i = 0; i < 8; i++) plate(x + i * 128 + 8, y + 6, 26, h - 12, { from: GROOVE, to: PLATE + 20, edge: 6, c: INK.base, r: 0.5, m: 0.4 })
  }
  { // bare sheet
    const [x, y, w, h] = at('plain', 0)
    plate(x, y, w, h, { edge: 6, c: INK.base, r: 0.5, m: 0.4 })
    bolts(x + 60, y + 30, w - 120, h - 60, 6, 0, 8)
  }
}

/** Metres to the tile of concrete, and to the boards it was cast in. */
export const CAST = 8
// Its height: boards, tie holes, blowholes, and where it has spalled.
const CAST_HEIGHT = NOISE + /* glsl */ `
float height(vec2 u) {
  vec2 b = u * vec2(2.0, 4.0), f = abs(fract(b) - 0.5);
  float board = hash(floor(b) + 3.0);
  float h = 0.50 + 0.022 * board + 0.05 * fbm(u * 5.0, vec2(5.0)) + 0.012 * vn(u * vec2(14.0, 420.0), vec2(14.0, 420.0));
  h -= 0.045 * smoothstep(0.494, 0.499, max(f.x, f.y + 0.001));                              // the joints between boards
  vec2 q = (abs(fract(b) - 0.5) - vec2(0.36, 0.28)) / vec2(2.0, 4.0) * ${CAST.toFixed(1)};    // metres from a tie hole
  h -= 0.16 * smoothstep(0.075, 0.055, length(q));
  float pit = vn(u * 190.0, vec2(190.0));
  h -= 0.035 * smoothstep(0.90, 0.97, pit) * smoothstep(0.42, 0.62, fbm(u * 7.0 + 9.0, vec2(7.0)));
  // Spalled: the face gone, and the stones in the mix showing.
  float sp = fbm(u * 9.0 + 21.0, vec2(9.0)) + 0.25 * fbm(u * 50.0, vec2(50.0)) + 0.10 * smoothstep(0.36, 0.5, max(f.x, f.y));
  float gone = smoothstep(0.80, 0.815, sp);
  h -= gone * (0.09 - 0.045 * vn(u * 120.0, vec2(120.0)) - 0.03 * vn(u * 53.0, vec2(53.0)));
  // Cracks, few and long.
  float c = abs(fbm(u * 3.0 + 60.0, vec2(3.0)) - 0.5);
  h -= 0.05 * smoothstep(0.0022, 0.0, c) * smoothstep(0.45, 0.6, fbm(u * 4.0 + 33.0, vec2(4.0)));
  return h;
}
void main() { gl_FragColor = vec4(height(vUv), 0.0, 0.0, 1.0); }`

// PASS 0: slope (as the plating keeps it), roughness, occlusion. PASS 1: colour, bareness (none).
const CAST_FRAG = NOISE + /* glsl */ `
uniform int uPass;
uniform sampler2D tHeight;
float height(vec2 u) { return textureLod(tHeight, u, 0.0).r; }
void main() {
  vec2 e = vec2(1.0 / 1024.0, 0.0), f = e * 9.0;
  float h = height(vUv);
  float round_ = 0.25 * (height(vUv + f.xy) + height(vUv - f.xy) + height(vUv + f.yx) + height(vUv - f.yx));
  float ao = clamp(1.0 - max(0.0, round_ - h) * 7.0, 0.2, 1.0), broke = smoothstep(0.462, 0.44, h);
  float cloud = fbm(vUv * 3.0 + 7.0, vec2(3.0)), fine = fbm(vUv * 110.0, vec2(110.0));
  // Water has run down it from the joints.
  float run = fbm(vUv * vec2(24.0, 3.0), vec2(24.0, 3.0)) * smoothstep(0.42, 0.7, fbm(vUv * 3.0 + 11.0, vec2(3.0)));
  if (uPass == 0) {
    vec2 d = vec2(height(vUv + e.xy) - height(vUv - e.xy), height(vUv + e.yx) - height(vUv - e.yx));
    vec3 n = normalize(vec3(-d * 512.0 * 0.05, 1.0));
    gl_FragColor = vec4(sign(n.xy) * sqrt(abs(n.xy)) * 0.5 + 0.502, clamp(0.74 + (cloud - 0.5) * 0.5 - run * 0.25 + broke * 0.1, 0.4, 1.0), ao);
  } else {
    vec2 b = floor(vUv * vec2(2.0, 4.0));
    vec3 c = vec3(0.40, 0.395, 0.38) * (0.82 + 0.36 * cloud) * (0.93 + 0.14 * hash(b + 3.0)) * (0.86 + 0.28 * fine);
    c *= 1.0 - 0.28 * smoothstep(0.25, 0.6, run);
    c = mix(c, vec3(0.42, 0.40, 0.37) * (0.55 + 0.9 * vn(vUv * 120.0, vec2(120.0))), broke * 0.7);
    c = mix(c, vec3(0.24, 0.13, 0.07), smoothstep(0.62, 0.78, fbm(vUv * vec2(30.0, 5.0) + 60.0, vec2(30.0, 5.0))) * 0.35);  // rust out of the ties
    gl_FragColor = vec4(c * mix(0.45, 1.0, ao), 0.0);
  }
  #include <colorspace_fragment>
}`

/** Stencils: sixteen numbers, eight across, then a row of tape and one of arrows. White, for the wall to tint. */
const MARKS = { cols: 8, rows: 4, tape: 2, long: 8, wide: 0.5 }
function drawMarks() {
  const W = 2048, H = 1024, c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d'), k = W / 8
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center'
  g.font = `700 ${k * 0.98}px "Arial Narrow", Arial, sans-serif`
  for (let i = 0; i < 16; i++) {
    const x = (i % 8) * k, y = ((i / 8) | 0) * k
    g.save(); g.translate(x + k / 2, y + k * 0.54); g.scale(0.86, 1.12)
    g.fillText(String(i + 1).padStart(2, '0'), 0, 0)
    g.restore()
    for (const s of [0.30, 0.72]) g.clearRect(x + k * s - 5, y, 10, k)  // the stencil's bridges
  }
  for (let x = -k; x < W + k; x += 256) shape([[x, 3 * k - 6], [x + 128, 3 * k - 6], [x + 128 + k, 2 * k + 6], [x + k, 2 * k + 6]])(g), g.fill()
  for (let i = 0; i < 8; i++) for (const o of [0, 90]) { const x = i * k + 16 + o, y = 3 * k + 28, h = k - 56; shape([[x, y], [x + 44, y], [x + 124, y + h / 2], [x + 44, y + h], [x, y + h], [x + 80, y + h / 2]])(g); g.fill() }
  return c
}

export const HALL_ART = { kit: drawHall, height: CAST_HEIGHT, stone: CAST_FRAG, stencils: drawMarks, marks: MARKS }
