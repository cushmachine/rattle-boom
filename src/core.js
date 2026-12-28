// The core of BIG STAR: where it is cracked open, and how much of its light gets
// out to a place. Both looks draw it from here and the pilots are lit from here
// (src/shade.js), by the same number as the wall behind them (gets). No three in
// here: it runs in Node.
//
// It is the 40 m cube in the middle. Each face has an eye, a hatch blown open, and
// arms that run from it to the edges, where the next face's take them up. The rest is
// calm armour, and what stands on that, a few steps from a crack, is in the dark.

export const HALF = 20
// What it gives, for both looks: its light on what is square to it, how far off that is
// half, what the dark is, and the cracks themselves. Linear. Its light is violet at the
// edges of what it lights, nearly white in the middle, and where it hardly gets at all as
// cold as the dark: so lit and unlit differ in more than how bright they are.
export const FAINT = [4.8, 7.4, 10.8], LIGHT = [9.4, 5.0, 16.0], FULL = [11.7, 10.2, 14.9], AWAY = 46, DARK = [0.105, 0.225, 0.345], HEART = [0.52, 0.24, 1.0]
/** Where one gives way to the next, in how much of it there is. */
export const STEPS = [0.08, 0.35, 0.95]
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** The colour of its light where s of it gets to: what the shader works out too (chamber-mat.js). */
export function glow(s) {
  const a = ease(STEPS[0], STEPS[1], s), b = ease(STEPS[1], STEPS[2], s)
  return FAINT.map((f, i) => { const c = f + (LIGHT[i] - f) * a; return c + (FULL[i] - c) * b })
}
export const R = 1.9                      // how big the light is, for the edges of shadows, m
const EDGE = 18.7                         // where an arm stops, short of the armour on the cube's edge
export const EYE = 2.3                    // half an eye
const WIDE = 1.05, THIN = 0.55             // half an arm's width, at the eye and at the edge
// A face is 2 * axis + (1 if it looks up the axis); its sides are z and y, x and z, x and y.
const LEAVE = [[9, 5], [-7, 9], [-7, 5]]  // where the arms cross onto the next face, by axis
const EYES = [[1, -4], [10, 3], [0, 0], [-9, 11], [2, 9], [-9, -5]]
const SHUT = { 1: [3], 2: [0], 4: [2] }   // faces an arm short: 0 up the first side, 1 down it, 2 up the second, 3 down it
const VENTS = { 0: [-10, 11, 0], 1: [-8, -9, 1], 2: [10, -9, 0], 3: [8, -8, 1], 5: [9, 10, 1] } // middle, and which way they lie

/** Lengths of crack on a face, as [from u, from v, to u, to v, half width there, and there]: the eye first, then its arms, then vents. */
export const CRACKS = EYES.map(([eu, ev], f) => {
  const [lu, lv] = LEAVE[f >> 1], out = [[eu - EYE, ev, eu + EYE, ev, EYE, EYE]]
  for (let k = 0; k < 4; k++) {
    if (SHUT[f]?.includes(k)) continue
    const up = k < 2, s = k % 2 ? -1 : 1, [a, b, c] = up ? [eu, ev, lv] : [ev, eu, lu] // from a along; at b across, to leave at c
    const from = a + s * EYE, to = s * EDGE, wide = x => WIDE + (THIN - WIDE) * Math.abs(x - from) / Math.abs(to - from)
    const put = (x0, y0, x1, y1, w0, w1) => out.push(up ? [x0, y0, x1, y1, w0, w1] : [y0, x0, y1, x1, w0, w1])
    const mid = from + (to - from) * (0.36 + 0.1 * k), w = wide(mid), t = Math.sign(c - b)
    if (Math.abs(c - b) < 2.5 * w) { put(from, b, to, b, WIDE, THIN); continue }
    put(from, b, mid + s * w, b, WIDE, w)
    put(mid, b + t * w, mid, c - t * w, w, w)
    put(mid - s * w, c, to, c, w, THIN)
  }
  if (VENTS[f]) {
    const [u, v, turn] = VENTS[f]
    for (const d of [-1.7, 0, 1.7]) out.push(turn ? [u + d, v - 3.6, u + d, v + 3.6, 0.3, 0.3] : [u - 3.6, v + d, u + 3.6, v + d, 0.3, 0.3])
  }
  return out
})
export const MOST = Math.max(...CRACKS.map(c => c.length))

/** What the cracks of face f throw on what is `up` off it at u, v: about 1 beside one, nothing six steps off. */
export function crackLight(f, u, v, up) {
  let e = 0
  for (const [u0, v0, u1, v1, w0, w1] of CRACKS[f]) {
    const x = u1 - u0, y = v1 - v0, t = Math.max(0, Math.min(1, ((u - u0) * x + (v - v0) * y) / (x * x + y * y)))
    const du = u0 + x * t - u, dv = v0 + y * t - v, w = w0 + (w1 - w0) * t, d = Math.max(0, Math.sqrt(du * du + dv * dv) - w)
    e += w / (0.5 + d * d + up * up * 0.25)
  }
  return e
}

/** How much of all the core gives gets to a point out at x, y, z of its own frame: 1 from a few body lengths off, and right by it what its cracks throw. */
export function coreLight(x, y, z) {
  const p = [x, y, z], a = p.map(Math.abs)
  const off = Math.hypot(...a.map(q => Math.max(0, q - HALF))), all = Math.max(0, Math.min(1, (off - 2.2) / 7))
  if (all >= 1) return 1
  let e = 0
  for (let i = 0; i < 3; i++) if (a[i] > HALF) e = Math.max(e, crackLight(2 * i + (p[i] > 0 ? 1 : 0), i === 0 ? z : x, i === 1 ? z : y, a[i] - HALF))
  return Math.min(1, all * all * (3 - 2 * all) + e * 1.1)
}

/** The fins across a length of crack: one every how many metres, and how thick. */
export function fins([u0, v0, u1, v1, w0]) {
  const L = Math.hypot(u1 - u0, v1 - v0), [pitch, fin] = w0 > 2 ? [1.53, 0.26] : w0 < 0.35 ? [7.2, 0.2] : [1.7, 0.2]
  return { L, each: L / Math.max(1, Math.round(L / pitch)), fin }
}

/**
 * It is a lantern: what gets out does so by the cracks, and they are thrown on the
 * walls three times their size, square ends and all. How much goes the way of x, y, z
 * in its own frame, 0 to 1. What goes every other way too is BETWEEN.
 */
export const BETWEEN = 0.07
export const BLUR = 0.24        // half as wide as the edge of what it throws, m on its own face
const BANDS = CRACKS.map(l => l.map(([u0, v0, u1, v1, w0, w1]) => { const L = Math.hypot(u1 - u0, v1 - v0); return { u0, v0, x: (u1 - u0) / L, y: (v1 - v0) / L, L, w0, more: (w1 - w0) / L } }))
export function lantern(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z), i = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2, far = i === 0 ? ax : i === 1 ? ay : az
  const u = (i === 0 ? z : x) / far * HALF, v = (i === 1 ? z : y) / far * HALF
  let out = 9
  for (const b of BANDS[2 * i + ((i === 0 ? x : i === 1 ? y : z) > 0 ? 1 : 0)]) { // a loop a wall's every texel goes round, on low
    const t = (u - b.u0) * b.x + (v - b.v0) * b.y, s = Math.abs((v - b.v0) * b.x - (u - b.u0) * b.y)
    out = Math.min(out, Math.max(-t, t - b.L, s - b.w0 - b.more * Math.max(0, Math.min(b.L, t))))
  }
  return ease(-BLUR, BLUR, -out)
}

/** What gets to a point of the room, for a pilot there as for the plate: a dark gap is as dark for both. */
export const gets = (x, y, z) => coreLight(x, y, z) * (BETWEEN + (1 - BETWEEN) * lantern(x, y, z))
