/**
 * Seeded randomness, so an arena can be rebuilt exactly.
 *
 * Every room used to come out of a bare Math.random(), which meant the bug you
 * just hit was gone the moment you reloaded — you could never look at the same
 * rock twice. A seed fixes that, and it is also the first thing multiplayer
 * needs: the host sends four bytes and every client builds the same field.
 *
 * mulberry32. 32 bits of state, one multiply-xor round. Not cryptographic and
 * does not need to be — it is fast, it has no structure you can see at this
 * scale, and every operation is uint32, so the STREAM is bit-identical on any
 * engine.
 *
 * The geometry built from that stream is not equally portable: Math.cos, sqrt's
 * fine but cbrt and the trig are allowed to differ in the last bit between
 * browsers, so two engines can end up with rocks a nanometre apart. Harmless
 * for play, fatal for lockstep. If cross-engine exactness ever matters, send
 * the rock table rather than the seed.
 */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Eight hex digits — short enough to read off the HUD and type back in. */
export const formatSeed = s => (s >>> 0).toString(16).padStart(8, '0')

/** Whatever formatSeed printed, read back. Null if it is not a number at all. */
export function parseSeed(text) {
  const n = parseInt(String(text).trim(), 16)
  return Number.isFinite(n) ? n >>> 0 : null
}

export const randomSeed = () => (Math.random() * 4294967296) >>> 0

/** `?seed=1a2b3c4d` if the URL carries one, otherwise a room nobody has seen. */
export function seedFromLocation() {
  const q = new URLSearchParams(location.search).get('seed')
  const given = q ? parseSeed(q) : null
  return given ?? randomSeed()
}

/**
 * A uniform point on the unit sphere, written out because Vector3's own
 * randomDirection() reaches into Math.random() inside three, where the seed
 * cannot follow it. Same inverse-transform method, same distribution.
 */
export function randomDir(rng, out) {
  const u = rng() * 2 - 1
  const th = rng() * Math.PI * 2
  const s = Math.sqrt(1 - u * u)
  return out.set(Math.cos(th) * s, u, Math.sin(th) * s)
}
