// The light of AIRLOCK: where it comes from, what lets it out, and how much gets to a place. Both
// looks draw from here and the pilots are lit from here (src/shade.js), so a wall and whoever
// stands before it are in the light or out of it together. No three in here: it runs in Node.
//
// The bulkhead is the light. Its five corridors are a lock that scours what goes through it, ringed with lamps, and
// what they give comes out of both mouths of each as a square beam with an edge, five to a bay. A beam comes
// from a point as far behind its mouth as DEEP says, so it widens as it goes, and what stands in it throws its
// shadow away from the lock. By the far wall they are five squares, as on a die, and still do not touch: no
// place has light of two, and the shader asks after one. Amber's bay is cyan's turned half a turn about x, and so are they.

/** maps.js airlock's: half a bay's width; the bulkhead's face and the far wall, m from the middle; half a corridor, and how far off the axis the four in the corners are. */
export const W = 42, FACE = 14, L = 74, BORE = 6, OFF = 36
/** The corridors by number: where each is. The same at both its ends. */
export const LOCKS = [[-OFF, OFF], [OFF, OFF], [-OFF, -OFF], [OFF, -OFF], [0, 0]]
/** How far behind its mouth a beam's point is, m, and how big it is. */
export const DEEP = 34, SIZE = 0.62
/** What the fillets in a corridor's edges take off the corners of its beam, m along each side. */
export const CHAMFER = 0.71
/** The rings of lamps in a corridor: how far from its middle. */
export const RINGS = [-9.4, 0, 9.4]
/** The door the bore goes through: the seam round it, m from the axis, where light leaks out between its bolts, and half the seam. */
export const SEAM = { r: 25, w: 0.5, bolts: 12 }
/** The great block before each gate, that stands in the middle beam: maps.js's guard. How far off the middle, and half its side. */
export const GUARD = { at: 52, h: 5.5 }

// What it gives, linear. HOT at its mouth, LIT far down it, EDGE where it gives out, DARK out of it, LAMP the tubes themselves.
export const HOT = [1.42, 2.28, 0.42], LIT = [0.76, 1.94, 0.22], EDGE = [0.40, 1.75, 0.02], DARK = [0.176, 0.126, 0.250], LAMP = 0xc4ff48
/** What holds lit plate well under a suit: from where, and how hard. */
export const HOLD = [0.085, 3.6]
/** What the lit far wall sends back up a dock: on what looks that way, the lock's own face before all, it takes the plum out of the dark and leaves gunmetal. */
export const BACK = [0.022, 0.062, 0.015]
/** What things are made of, as [how it takes the dark, how it takes the light]: the bays' plate, the bulkhead's armour, the cargo, the inside of the corridors. */
export const HULL = 0, ARMOUR = 1, CARGO = 2, INSIDE = 3
export const MATTER = [[[1, 1, 1], [1, 1, 1]], [[1.12, 1.16, 1.02], [1, 1, 1]], [[1.28, 1.34, 1.12], [0.70, 0.68, 0.74]], [[1, 1, 1], [1.20, 1.10, 1.45]]]
/** Of a gate's light, cyan's and amber's, on its own bay: amber thin over grey is brown. */
export const WASH = [0.74, 0.40]
/** It glances along the four long walls, and there it would be faint: this much of a cosine, for plate. */
export const RAKE = 0.45

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** How strong a beam is on plate, t m from its mouth: at it, STRONG, and from there by how far it is from its point, to the power 1.5, which has an exact answer in the air too (dock-mat.js cut). */
export const STRONG = 1.9
const spread = t => (DEEP / (DEEP + t)) ** 1.5

/** Which beam a place in a bay could be in: the middle of its corridor. Between the squares runs |x| or |y| = OFF / 2, however far on. */
export const lane = (x, y) => Math.min(Math.abs(x), Math.abs(y)) > OFF / 2 ? [x < 0 ? -OFF : OFF, y < 0 ? -OFF : OFF] : [0, 0]
/** Where the light of that beam comes from. */
export const source = ([cx, cy], z) => [cx, cy, (z < 0 ? 1 : -1) * (DEEP - FACE)]
/** How much of a beam shows at a place in a bay, 0 to 1: the shader has the same (dock-mat.js). `blur`: m its edge is softer than it is. */
export function shows(x, y, z, blur = 0) {
  const t = Math.abs(z) - FACE
  if (t < 0) return 0
  const [cx, cy] = lane(x, y), w = 0.02 + SIZE * t / DEEP + blur
  const k = 1 + t / DEEP, a = BORE * k - Math.abs(x - cx), b = BORE * k - Math.abs(y - cy)
  return ease(-w, w, a) * ease(-w, w, b) * ease(-w, w, (a + b - CHAMFER * k) * Math.SQRT1_2)
}
const out = z => Math.max(Math.abs(z) - FACE, 0)
/** Its strength there, on plate; on a pilot, who loses less of it, or far down the dock one in the light would be one in the dark; and its colour. */
export const gain = z => STRONG * spread(out(z))
export const onPilot = z => 0.80 + 0.20 * spread(out(z))
export const tint = z => { const k = spread(out(z)); return LIT.map((x, i) => x + (HOT[i] - x) * k) }
/** Is a place in a corridor? */
export const within = (x, y, z) => Math.abs(z) < FACE

/** What the pilots are lit by (shade.js `lights`): a beam each way out of each corridor; and inside one, all of it. */
export const BEAMS = LOCKS.flatMap(at => [-1, 1].map(s => ({
  c: { x: at[0], y: at[1], z: -s * (DEEP - FACE) },
  /** In a corridor its light comes from both ways, and at the middle from neither: past that it is another beam's, and nothing jumps. */
  even: (x, y, z) => within(x, y, z) ? ease(0, 6, Math.abs(z)) : 1,
  out(x, y, z) {
    if (Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) > BORE * (1 + (L - FACE) / DEEP) + 1.5) return 0
    if (within(x, y, z)) return s * z >= 0 ? 1 : 0
    if (s * z < 0) return 0
    const [cx, cy] = lane(x, y)
    return cx === at[0] && cy === at[1] ? shows(x, y, z) * onPilot(z) : 0
  },
})))

/** The light on a corridor's own walls, by how far along it is: brightest at its rings. */
export const inside = z => { let k = 0.42; for (const r of RINGS) k += 0.62 / (1 + ((z - r) / 1.7) ** 2); return k }
/** What the lock puts on its own face: round each mouth, and along the seam of the door. 0 off it. */
export const HALO = { mouth: 5.5, seam: 3.6, power: 0.62 }
export function halo(x, y) {
  let k = 0
  for (const [cx, cy] of LOCKS) { const d = Math.hypot(Math.max(Math.abs(x - cx) - BORE, 0), Math.max(Math.abs(y - cy) - BORE, 0)); if (d < HALO.mouth) k = Math.max(k, (1 - d / HALO.mouth) ** 2) }
  const r = Math.max(Math.abs(Math.hypot(x, y) - SEAM.r) - SEAM.w, 0)
  return HALO.power * Math.max(k, r < HALO.seam ? 0.7 * (1 - r / HALO.seam) ** 2 : 0)
}
/** The same as plate has it. */
export const WITHIN = 0.41
/** What a metre of a beam sends you, and how many metres of it there are to be seen at the most; and the air out of them, and how fast a metre of it takes a thing's place. */
export const AIR = 0.0009, THICK = 22, AIRY = [0.0085, 0.0070, 0.0165], THICKER = 0.0026
