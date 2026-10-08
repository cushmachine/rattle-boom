import { CFG } from './config.js'

// Arenas. A map is the handful of numbers the world is built from; the seed
// still decides where every rock goes inside it, so a (map, seed) pair names
// one arena. A room picks its map when it is first opened and the server keeps
// it with the seed (server/worker.js), so everyone who joins builds the same
// room. Solo plays whatever the menu has selected, or ?map=.
//
// CLASSIC is the original 264 m cube, kept exactly. COMPACT (2026-10-08) is the
// same cube at half the side, from the playtest: hitting someone across the
// big room "still feels like trying to hit a pinhead in motion". Rocks are
// smaller (a body still has to be able to crawl one) and fewer, and the gaps
// between them tighter, so it stays a field of rocks rather than a pile.

export const MAPS = {
  // TIGHT (2026-10-08): "even smaller, with a few more obstacles". A third of
  // Classic's side, more rocks than Compact and closer together, so most
  // fights are inside 40 m and there is always something to duck behind.
  tight: {
    label: 'TIGHT',
    roomHalf: 44, fieldRadius: 31, starCount: 22,
    rockMin: 3, rockMax: 8, rockGap: 5,
    droneSpawnMin: 15, droneSpawnMax: 40,
  },
  compact: {
    label: 'COMPACT',
    roomHalf: 66, fieldRadius: 48, starCount: 18,
    rockMin: 3.5, rockMax: 11, rockGap: 7,
    droneSpawnMin: 22, droneSpawnMax: 60,
  },
  classic: {
    label: 'CLASSIC',
    roomHalf: 132, fieldRadius: 95, starCount: 26,
    rockMin: 5, rockMax: 18, rockGap: 11,
    droneSpawnMin: 45, droneSpawnMax: 120,
  },
}
export const DEFAULT_MAP = 'tight'

const KEY = 'rattleboom.map'
const valid = m => Object.hasOwn(MAPS, m)

/** Write a map's numbers into CFG, before the World is built. Returns its key. */
export function applyMap(name) {
  const key = valid(name) ? name : DEFAULT_MAP
  const { label, ...nums } = MAPS[key]
  Object.assign(CFG, nums)
  return key
}

export function mapFromLocation() {
  const m = new URLSearchParams(location.search).get('map')
  return valid(m) ? m : null
}

export function savedMap() {
  try { const m = localStorage.getItem(KEY); return valid(m) ? m : DEFAULT_MAP } catch { return DEFAULT_MAP }
}

export function saveMap(m) {
  try { if (valid(m)) localStorage.setItem(KEY, m) } catch {}
}
