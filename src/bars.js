// The light of TORUS: what its corner bars give, and its gates and bands. The walls take it from here
// (src/station-mat.js) and so do the pilots, on both looks (src/shade.js), by the same numbers and off the same
// bars (World's `edges`). No three in here: it runs in Node.
//
// A bar is a long straight line of light. Past a few metres it dies faster than one should: at the honest rate four
// of them washed the whole tube one flat cyan. So the corners of the tube are lit, and the middle of the tread, the
// hub and the windows, nine metres and more from any bar, are not.

/** How far out of its corner a bar stands, m; what is added to d², so that nothing divides by none; and how fast it dies. */
export const STANDS = 0.26, NEAR = 0.03, DIES = 0.035
/** What a line without an end gives what is square to it, d2 = d² off. */
export const line = d2 => Math.sqrt(d2) / ((d2 + NEAR) * (1 + d2 * DIES))
/** What a lit tile or a gate's frame gives, a m from its edge: [strength, 1/m², the floor], and from where to where it gives out. */
export const PANEL = [1.5, 0.8, 0.9], ENDS = [16, 2]
/** How strong they are, for a wall: the bars, and the panels. */
export const NEON = 9, ACCENT = 4

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
export const panel = a => PANEL[0] / (a * a * PANEL[1] + PANEL[2]) * (1 - ease(ENDS[1], ENDS[0], a))

/** A pilot is out of the light where a bar's worth of it (NEON is 1) is FAINT, and full in it at FULL: some 9 m from a bar, and 3. */
export const FAINT = 0.055, FULL = 0.26
export const shows = e => ease(FAINT, FULL, e)

const SOME = 0.003     // less than this is nothing, and no ray is sent after it
const SPREAD = 7       // m along a bar for each m up a body, so that one behind a cube has some of a long bar
const GATE = 4, BAND = 2 // how much more light a gate has for who stands before it than its frame for the wall beside it, and a band
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z

/**
 * A length of bar, a to b, as one of shade.js's `strips`. Its share of an endless line is how much of the view it takes up: so lengths
 * end to end make one line, with no step where one gives over to the next, and a pilot gets a corner's light round it.
 */
export function bar(a, b) {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, L = Math.hypot(x, y, z), t = { x: x / L, y: y / L, z: z / L }
  const along = p => (p.x - a.x) * t.x + (p.y - a.y) * t.y + (p.z - a.z) * t.z
  return {
    gives(p) {
      const s = along(p), dx = p.x - a.x, dy = p.y - a.y, dz = p.z - a.z, d2 = Math.max(dx * dx + dy * dy + dz * dz - s * s, 1e-6)
      const k = line(d2) * 0.5 * (s / Math.sqrt(s * s + d2) + (L - s) / Math.sqrt((L - s) ** 2 + d2))
      return k > SOME ? k - SOME : 0
    },
    /** Where on it a body asks after, `up` m from its middle. */
    from(p, up, to) { const s = Math.max(0.2, Math.min(L - 0.2, along(p) + up * SPREAD)); to.x = a.x + t.x * s; to.y = a.y + t.y * s; to.z = a.z + t.z * s },
  }
}

/** A flat lit panel: its middle, two ways along it (unit), half as long each way, its colour, and how much more than a wall beside it one before it gets. */
export function tile(c, u, v, hu, hv, color, power) {
  const put = (p, up, to) => {
    const d = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z }, i = Math.max(-hu, Math.min(hu, dot(d, u) + up)), j = Math.max(-hv, Math.min(hv, dot(d, v) + up))
    to.x = c.x + u.x * i + v.x * j; to.y = c.y + u.y * i + v.y * j; to.z = c.z + u.z * i + v.z * j
  }
  const at = { x: 0, y: 0, z: 0 }
  return {
    color,
    gives(p) { put(p, 0, at); const k = panel(Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z)) * ACCENT / NEON * power; return k > SOME ? k - SOME : 0 },
    from: put,
  }
}

/**
 * All that lights a pilot on TORUS, the same on both looks: a bar for each of `edges` ([a, b], World's), the gates ({ normal, color, w, h }, cyan's
 * first), and the bands of light opposite each spoke, across the tread and up both sides to the windows (station.js _bands, station-low.js).
 */
export function strung({ Ri, Ro, W, Y }, edges, gates) {
  const out = edges.map(([a, b]) => bar(a, b)), up = { x: 0, y: 1, z: 0 }, in_ = Ri + 0.6 * W
  const at = (r, R, y) => ({ x: r.x * R, y, z: r.z * R }), round = r => ({ x: -r.z, y: 0, z: r.x })
  for (const { normal: n, color, w, h } of gates) out.push(tile(at(n, -Ro, 0), round(n), up, w / 2, h / 2, color, GATE))
  for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const r = { x, y: 0, z }, { color } = gates[dot(r, gates[0].normal) < 0 ? 0 : 1] // of the gate on its half of the ring
    out.push(tile(at(r, Ro, 0), round(r), up, 1.5, Y, color, BAND))
    for (const y of [-Y, Y]) out.push(tile(at(r, (in_ + Ro) / 2, y), round(r), r, 1.5, (Ro - in_) / 2, color, BAND))
  }
  return out
}
