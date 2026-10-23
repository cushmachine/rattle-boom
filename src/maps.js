import { CFG } from './config.js'

// Arenas. A map is the handful of numbers the world is built from; the seed
// still decides where every rock goes inside it, so a (map, seed) pair names
// one arena. A room picks its map when it is first opened and the server keeps
// it with the seed (server/worker.js), so everyone who joins builds the same
// room. Solo plays whatever the menu has selected, or ?map=.
//
// COMPACT (2026-10-08) is the old 264 m CLASSIC cube at half the side, from
// the playtest: hitting someone across the big room "still feels like trying
// to hit a pinhead in motion". Rocks are smaller (a body still has to be able
// to crawl one) and fewer, and the gaps between them tighter, so it stays a
// field of rocks rather than a pile.
//
// CLASSIC itself was retired 2026-10-23. Its key is an alias for BIG STAR, so
// an old ?map=classic link, a saved 'classic' and a room the server opened as
// 'classic' all build the same arena on every client instead of erroring.

export const MAPS = {
  // BLOCKS (2026-10-08): the Battle Room's own stars, axis-aligned cubes of
  // 8-16 m. Tight (an 88 m room of small rocks) was "terrible": the body
  // snagged on vertices and changed surface so often the aim kept jumping.
  // Big flat faces fix both, and a room of cubes lined up with the walls reads
  // at a glance. 116 m across, between Tight and Compact.
  blocks: {
    label: 'BLOCKS',
    roomHalf: 58, fieldRadius: 40, starCount: 14,
    rockShape: 'cube', rockMin: 4, rockMax: 8, rockGap: 6,
    droneSpawnMin: 20, droneSpawnMax: 50,
  },
  compact: {
    label: 'COMPACT',
    roomHalf: 66, fieldRadius: 48, starCount: 18, rockShape: 'rock',
    rockMin: 3.5, rockMax: 11, rockGap: 7,
    droneSpawnMin: 22, droneSpawnMax: 60,
  },
  // BIG STAR (2026-10-23): Compact's room, with one big rock dead centre
  // between the gates and a few more big ones round it, so the straight line
  // from gate to gate is never open. Fewer and smaller field rocks than
  // Compact, or the big ones stop reading as big.
  bigstar: {
    label: 'BIG STAR',
    roomHalf: 66, fieldRadius: 48, starCount: 14, rockShape: 'rock',
    rockMin: 3.5, rockMax: 7, rockGap: 7,
    bigCentre: 18,            // radius of the star at the origin
    bigMin: 9, bigMax: 12,    // the others
    bigCountMin: 2, bigCountMax: 4,
    droneSpawnMin: 22, droneSpawnMax: 60,
  },
  // CORNER (2026-10-23): a tube. A junction and three square arms, along +X,
  // +Y and +Z, so no arm sees down another: from 2*armHalf past a mouth the
  // rest of every other arm is behind a wall. Gates at the ends of the +X
  // (cyan) and +Z (amber) arms; +Y is open. The walls are most of the floor
  // here, and every seam and rim stops a crawl: changing walls is a jump.
  corner: {
    label: 'CORNER',
    room: 'corner', junctionHalf: 22, armHalf: 14, armLen: 80,
    roomHalf: 102,            // the bounding half-extent, junctionHalf + armLen
    starCount: 9, rockShape: 'cube', rockMin: 3.5, rockMax: 5.5, rockGap: 5,
    droneSpawnMin: 15, droneSpawnMax: 45,
  },
}
export const DEFAULT_MAP = 'blocks'

const KEY = 'rattleboom.map'
const ALIASES = { classic: 'bigstar' }
/** A map key, with retired names resolved; null if it names nothing. */
const resolve = m => {
  const k = Object.hasOwn(ALIASES, m) ? ALIASES[m] : m
  return Object.hasOwn(MAPS, k) ? k : null
}

/** Write a map's numbers into CFG, before the World is built. Returns its key. */
export function applyMap(name) {
  const key = resolve(name) ?? DEFAULT_MAP
  const { label, ...nums } = MAPS[key]
  Object.assign(CFG, nums)
  return key
}

export function mapFromLocation() {
  return resolve(new URLSearchParams(location.search).get('map'))
}

export function savedMap() {
  try { return resolve(localStorage.getItem(KEY)) ?? DEFAULT_MAP } catch { return DEFAULT_MAP }
}

export function saveMap(m) {
  try { const k = resolve(m); if (k) localStorage.setItem(KEY, k) } catch {}
}
