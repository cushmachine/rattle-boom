// Helpers shared by the trailer plan generators (v5/plans.mjs, v6/): vector
// maths, camera tracks and the gameplay-take plan. No side effects on import.

export const FPS = 60

// ------------------------------------------------------------------ vectors
export const add = (...vs) => vs.reduce((a, b) => a.map((x, i) => x + b[i]))
export const sub = (a, b) => a.map((x, i) => x - b[i])
export const mul = (a, k) => a.map(x => x * k)
export const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = a => mul(a, 1 / Math.hypot(...a))
export const lerp = (a, b, k) => typeof a === 'number' ? a + (b - a) * k : a.map((x, i) => x + (b[i] - x) * k)
export const clamp01 = x => Math.min(1, Math.max(0, x))
export const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x) }
export const r3 = a => a.map(x => Math.round(x * 1000) / 1000)
export const rad = d => d * Math.PI / 180
/** Point at distance r, azimuth az (deg, +x toward +z) and elevation el (deg) round c. */
export const sph = (c, r, az, el) => add(c, mul([Math.cos(rad(el)) * Math.cos(rad(az)), Math.sin(rad(el)), Math.cos(rad(el)) * Math.sin(rad(az))], r))

/**
 * A camera track: c(t) gives { pos, look, up?, roll? (deg) } for t in seconds;
 * sampled every 1/30 s into a path with no easing. Roll turns the up about the
 * line of sight, positive tipping the top of the frame to the right.
 */
export function track(dur, c, { fov } = {}) {
  const n = Math.max(2, Math.round(dur * 30)), points = [], looks = [], ups = []
  for (let i = 0; i <= n; i++) {
    const { pos, look, up = [0, 1, 0], roll = 0 } = c(i / n * dur)
    const f = norm(sub(look, pos)), u = norm(sub(up, mul(f, dot(up, f)))), right = cross(f, u)
    points.push(r3(pos)); looks.push(r3(look)); ups.push(r3(add(mul(u, Math.cos(rad(roll))), mul(right, Math.sin(rad(roll))))))
  }
  return { type: 'path', dur, ease: false, points, looks, ups, ...(fov ? { fov } : {}) }
}

/** Distance travelled by t under a speed curve v(t), by the midpoint rule. */
export const travelled = (v, t) => { const h = 1 / 240; let s = 0; for (let x = 0; x < t; x += h) s += v(Math.min(t, x + h / 2)) * Math.min(h, t - x); return s }

/** Output frames to look at while iterating: first, quarters, last. */
export const quarters = n => [0, Math.round(n / 4), Math.round(n / 2), Math.round(3 * n / 4), n - 1]

// ------------------------------------------------------------------ gameplay
// A gameplay take is the pilot's own eyes, the game's camera and the game's own
// HUD (cine.fly, SHOTS.gamecam 'me', take.gamehud), played through the game's
// input by a script that handles the mouse like a hand. A key moment lands on
// the bar's third beat, output frame 56.
export const BEAT3 = 56
/** The pilot's (or a puppet's) program frame whose input is drawn on output frame i of a take that starts at `at`. */
export const pin = (at, i) => at + 3 + i
/** Unit vector across face F (c, n) toward a point. */
export const along = (F, to) => { const v = sub(to, F.c); return norm(sub(v, mul(F.n, dot(v, F.n)))) }
/** Eight in the fight, four a side, classes mixed; marks and puppets come off these. */
export const FIGHT = { count: 8, teams: [0, 1, 0, 1, 0, 1, 0, 1], classes: ['assault', 'assault', 'marksman', 'marksman', 'breacher', 'breacher', 'assault', 'marksman'] }

/**
 * One gameplay plan: `out` is where it renders, `T` and `frames` its slot, `at`
 * the sim frame it starts on; cls/team/body/program the pilot's, cast/place/
 * puppets/setup the world's.
 */
export const playPlan = ({ map, out, scale, name, T, frames, at, cls, team = 0, body = false, program, cast, place, puppets, setup, stills, cfg }) => ({
  seed: 7, map, out, scale, cast, setup, place, puppets,
  pilot: { cls, team, body, program },
  takes: [{
    name, T, at, frames, dir: out, gamehud: true, cfg,
    shot: { type: 'gamecam', subject: 'me' }, stills: stills ?? [0, 28, BEAT3, 84, frames - 1],
  }],
})
