// The lamps of CORNER: where each is, what it lights, and what gets to a place. Both
// looks draw from here and the pilots are lit from here (src/shade.js), by the same
// lamps as the wall behind them. No three in here: it runs in Node.
//
// A tunnel's lamp is a batten across one of its walls, sunk between two cheeks, so what
// it gives is a slab: a pool on the wall opposite, a wedge on each wall between, both
// with an edge, and next to nothing beside it. Four to a tunnel, 20 m apart, each on
// another wall than the last, and the dark between is as long as the light. Amber's are
// cyan's with x and z changed about, so neither side has more to hide in. In the hall
// it is one great ring in the floor, and its light goes up into the third tunnel, where
// all the lamps but half of one are out.

export const J = 22, A = 14, E = 102     // half the hall, half a tunnel's width, and its end: maps.js corner's
export const STEP = 20                   // from a lamp to the next, m, and from a rib to the next, which stand between them
export const LONG = 7                    // half a batten
const CHEEK = 0.9                        // half as far as from one cheek to the other
const LEAN = 0.24                        // how fast what gets past them widens
const RING = { r: 10, at: -7.5, lean: 0.47 }

// What it all gives, linear: nearly white in the light, green where it gives out, and
// in the dark an indigo, so lit and unlit differ in hue.
export const LIT = [2.3, 5.3, 4.35], EDGE = [0.15, 3.6, 2.9], DARK = [0.080, 0.150, 0.315], LAMP = 0xdffff2
export const FAN = { r: 9.4, color: [0.36, 0.47, 0.86] } // what stands behind the fan at the end of the third
export const ROOM_LIGHT = 0.5            // how big a batten is, for the edges of shadows, m

/** A tunnel's own way of counting, metres from the middle of the hall along it and two across, and the world's: cyan's on x, amber's on z, the third on y. */
export const world = (line, [a, u, v]) => line === 0 ? [a, u, v] : line === 1 ? [v, u, a] : [u, a, v]
/** Which one a point is in; 3, the hall. */
export const lineAt = (x, y, z) => x > J + 0.02 ? 0 : z > J + 0.02 ? 1 : y > J + 0.02 ? 2 : 3
/** Which wall each lamp is on: 1 is across u, 2 across v; and which side. */
export const SIDES = [[1, 1], [2, 1], [1, 1], [2, -1]]
/** Those of the third that are on: which, how much of it, off its middle. */
const LEFT = { 2: { off: 3.6, long: 3.0, power: 0.75 } }

/**
 * { line, i, on, c, n, t, long, power, reach, lean, open, size }: the middle of its mouth, which way it
 * looks, along its tunnel; half its length, or for the ring less than nothing, its radius.
 */
export const LAMPS = [
  ...[0, 1, 2].flatMap(line => SIDES.map(([axis, s], i) => {
    const v = [0, 0, 0], left = line === 2 ? LEFT[i] : { off: 0, long: LONG, power: 1 }, c = [J + STEP * (i + 0.5), 0, 0]
    v[axis] = -s; c[axis] = s * A; c[3 - axis] = left?.off ?? 0
    return { line, i, on: !!left, c: world(line, c), n: world(line, v), t: world(line, [1, 0, 0]), long: left?.long ?? LONG, power: left?.power ?? 0, reach: 13, lean: LEAN, open: CHEEK, size: ROOM_LIGHT }
  })),
  { line: 3, i: 0, on: true, c: [RING.at, -J, RING.at], n: [0, 1, 0], t: [1, 0, 0], long: -RING.r, power: 1.0, reach: 26, lean: RING.lean, open: 0.7, size: 2.4 },
]
/** What the shader and the pilots are told of: a lamp that is out gives nothing. */
export const ON = LAMPS.filter(l => l.on)

/** How far off the ring its light begins to give out, and where it has: a third of the way up the last tunnel. */
export const GONE = [38, 74]

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** How wide the edge of what a lamp gives is, h off it: the shader has the same (metro-mat.js). */
export const soft = h => 0.10 + 0.022 * h

/**
 * What a lamp has for a point: `s`, how much of it shows past its cheeks, 0 to 1; `gain`, its strength there; and
 * `to`, the way to the nearest of it. No cubes in the way yet. `blur`: m its edge is softer than it is, for a coarse chart.
 */
export function gives(l, x, y, z, blur = 0) {
  if (l.line < 3 && lineAt(x, y, z) !== l.line) return null // round the lip of its tunnel
  const { c, n, t } = l, r = [x - c[0], y - c[1], z - c[2]], h = r[0] * n[0] + r[1] * n[1] + r[2] * n[2]
  if (h <= 0.02) return null
  let q, off
  if (l.long < 0) {
    const a = r.map((k, i) => k - n[i] * h), rho = Math.hypot(...a)
    q = c.map((k, i) => k - a[i] / Math.max(rho, 1e-3) * l.long); off = rho + l.long
  } else {
    const u = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]
    const d = Math.max(-l.long, Math.min(l.long, r[0] * u[0] + r[1] * u[1] + r[2] * u[2]))
    q = c.map((k, i) => k + u[i] * d); off = Math.abs(r[0] * t[0] + r[1] * t[1] + r[2] * t[2])
  }
  const w = soft(h) + blur, s = 1 - ease(-w, w, off - l.open - l.lean * h)
  if (s <= 0) return null
  const to = [q[0] - x, q[1] - y, q[2] - z], d2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, d = Math.sqrt(d2)
  return { s, gain: l.power / (1 + d2 / (l.reach * l.reach)) * (l.long < 0 ? 1 - ease(...GONE, h) : 1), to: to.map(k => k / d) }
}

/** The colour of a lamp's light where s of it gets to: what the shader works out too. */
export const glow = s => { const k = ease(0.15, 0.95, s); return EDGE.map((e, i) => e + (LIT[i] - e) * k) }

/** How well lit a pilot there is by one: in a pool wholly, and up the third tunnel less and less. */
export const falls = (l, x, y, z) => { const g = gives(l, x, y, z); return g ? g.s * Math.min(1, g.gain * 4.5) : 0 }

/** The signal strips in the ribs of a side's tunnel, in its colour: where one is, on both of the walls across v, on either look. */
export const STRIPS = [0, 1].flatMap(line => [1, 2, 3].flatMap(i => [-1, 1].map(s => ({ line, a: world(line, [J + STEP * i, -2.2, s * (A - 0.1)]), b: world(line, [J + STEP * i, 2.2, s * (A - 0.1)]), n: world(line, [0, 0, -s]) }))))
