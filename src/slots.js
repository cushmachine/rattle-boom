// The light of LANE: where it comes from, what lets it in, and how much gets to a place. Both
// looks draw from here and the pilots are lit from here (src/shade.js), so a wall and whoever
// stands before it are in the light or out of it together. No three in here: it runs in Node.
//
// The map is the barrel of a railgun in orbit, and what drives it is the sun: a mirror hangs in
// space beside the middle of it and throws the sun in through slots down one side. So the light is
// a place, on the x axis. Amber's half of the map is cyan's turned half a turn about that
// axis, and a place on it is the one kind of light the turn leaves where it was: each side's keep
// has the same bars on it, slanting away from the middle, and each side has the light as far off its
// line of fire. (A sun far off would have to stand dead square to the barrel, and light no floor.)

export const W = 30, L = 125, RIBS = [35, 70]       // maps.js lane's: half its width, half its length, and the coils either way of the middle
export const RIB = { half: 1, deep: 3 }             // a coil's core, m: half as thick as it is, and how far it stands in (config.js laneRibDepth)
/** Where the mirror is, and how big the sun is in it, m. */
export const SUN = { at: [92, 0, 0], size: 0.42 }

/**
 * The slots, in the wall at x = W: each |s - at| < half, |y| < TALL, where s = z - LEAN * y, so they lean all one
 * way and half a turn about x puts every one on another. A sill crosses them every PANE m, half of one at each end. The hull is THICK there, and cut along
 * the light, so it is the inside edge alone that throws the shadow.
 */
export const LEAN = 0.16, TALL = 24.6, PANE = 8.2, SILL = 0.42, THICK = 1.9
export const SLOTS = [[6.2, 2.9], [19, 2.9], [48.4, 2.6], [56.6, 2.6], [83.4, 2.6], [107, 2.6]].flatMap(([at, half]) => [-1, 1].map(e => ({ at: e * at, half })))

// What it gives, linear. LIT in it, EDGE where it gives out, DARK out of it.
export const LIT = [1.70, 1.81, 1.77], EDGE = [1.15, 0.61, 1.5], DARK = [0.158, 0.200, 0.315]
/**
 * What things are made of, as [how it takes the dark, how it takes the sun]: the hull's plate, the gunmetal of what stands
 * in the bore, the coils' windings. Out of the light it is all that tells one from another.
 */
export const HULL = 0, GUN = 1, COIL = 2
export const MATTER = [[[0.96, 0.98, 1.16], [1, 1, 1]], [[1.34, 1.26, 1.10], [1, 1, 1]], [[0.96, 0.72, 0.76], [0.62, 0.62, 0.64]]]
/** Of a gate's light, cyan's and amber's, on its own end: amber thin over grey is brown. */
export const WASH = [0.74, 0.40]
/** The air down the bore, and how fast a metre of it takes a thing's place. */
export const AIR = [0.0098, 0.0118, 0.0205], THICKER = 0.0026
/** The light glances along floor and roof, and there a bar would be faint: this much of a cosine, for plate. */
export const RAKE = 0.6

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** How much of the light the wall lets by to a point, 0 to 1: the shader has the same (barrel-mat.js `slots`). `size`: of the sun. */
export function through(x, y, z, size = SUN.size) {
  const dx = SUN.at[0] - x, k = (W - x) / dx                 // how far along the way to it the wall is
  if (k <= 0) return 1
  const v = y * (1 - k), s = z * (1 - k) - LEAN * v, w = size * k + 0.004
  // Seen from here the wall stands at a slant: along the barrel by one angle, up it by another.
  let off = -1e9
  for (const l of SLOTS) off = Math.max(off, l.half - Math.abs(s - l.at))
  const r = Math.abs(v / PANE - Math.round(v / PANE)) * PANE
  return ease(-w, w, off / Math.sqrt(1 + LEAN * LEAN)) * (1 - ease(-w, w, SILL - r)) * ease(-w, w, TALL - Math.abs(v))
}
