import { CFG } from './config.js'
import { choice } from './prefs.js'

// Arenas. A map is the handful of numbers the world is built from; the seed
// still decides where every star goes inside it, and which way each one is
// turned, so a (map, seed) pair names one arena. A room picks its map when it
// is first opened and the server keeps it with the seed (server/worker.js), so
// everyone who joins builds the same room. Solo plays whatever the menu has
// selected, or ?map=.
//
// Every star is a cube (2026-10-23). rockMin/rockMax/big* are HALF-SIDES. Blocks
// lines them up with the walls; every other map has rockTilt, and each cube is
// turned to a random orientation off the build stream. The clipped rocks went
// because Blocks crawled so much better: big flat faces, nothing to snag on, an
// aim that is not thrown about by every facet.
//
// The tilted maps' sizes are their old rock radii times 0.55. Measured over six
// seeds, a rock of radius r held 1.29 r^3 of stone (0.61-1.94: the clipping is
// random); a cube of half-side 0.55 r holds 8 * 0.55^3 = 1.33 r^3. So each map
// keeps its mass and cover, star for star. And its corner reaches 0.55 r * sqrt 3
// = 0.95 r, just inside the sphere the rock was placed by, so the same
// bounding-sphere spacing and the same rockGap leave the same crawl gaps.
//
// COMPACT (2026-10-08) is the old 264 m CLASSIC cube at half the side, from
// the playtest: hitting someone across the big room "still feels like trying
// to hit a pinhead in motion". Stars are smaller (a body still has to be able
// to crawl one) and fewer, and the gaps between them tighter, so it stays a
// field of stars rather than a pile.
//
// CLASSIC itself was retired 2026-10-23. Its key is an alias for BIG STAR, so
// an old ?map=classic link, a saved 'classic' and a room the server opened as
// 'classic' all build the same arena on every client instead of erroring.

export const MAPS = {
  // BLOCKS (2026-10-08): axis-aligned cubes of
  // 8-16 m. Tight (an 88 m room of small rocks) was "terrible": the body
  // snagged on vertices and changed surface so often the aim kept jumping.
  // Big flat faces fix both, and a room of cubes lined up with the walls reads
  // at a glance. 116 m across, between Tight and Compact.
  blocks: {
    label: 'BLOCKS',
    roomHalf: 58, fieldRadius: 40, starCount: 14,
    rockMin: 4, rockMax: 8, rockGap: 6,
    droneSpawnMin: 20, droneSpawnMax: 50,
  },
  compact: {
    label: 'COMPACT',
    roomHalf: 66, fieldRadius: 48, starCount: 18, rockTilt: true,
    rockMin: 3, rockMax: 6, rockGap: 7,     // 6-12 m; under 6 m a turned cube reads as a die
    droneSpawnMin: 22, droneSpawnMax: 60,
  },
  // BIG STAR (2026-10-23): Compact's room, with one big star dead centre
  // between the gates and a few more big ones round it, so the straight line
  // from gate to gate is never open. Fewer and smaller field stars than
  // Compact, or the big ones stop reading as big.
  bigstar: {
    label: 'BIG STAR',
    roomHalf: 66, fieldRadius: 58, starCount: 14, rockTilt: true,
    rockMin: 3, rockMax: 4, rockGap: 7,     // 6-8 m, the same floor as Compact
    bigCentre: 20,            // half-side of the star at the origin: 40 m (was 20; Charles, 2026-10-26: twice as big)
    bigMin: 4.5, bigMax: 5.5, // the others, 9-11 m: what still fits round a 40 m centre
    bigCountMin: 2, bigCountMax: 4,
    droneSpawnMin: 22, droneSpawnMax: 60,
  },
  // CORNER (2026-10-23): a tube. A junction and three square arms, along +X,
  // +Y and +Z, so no arm sees down another: from 2*armHalf past a mouth the
  // rest of every other arm is behind a wall. Gates at the ends of the +X
  // (cyan) and +Z (amber) arms; +Y is open. The walls are most of the floor
  // here, and a crawl goes over every seam and rim (World._seatInRoom).
  // Its stars were cubes already, so they keep their sizes and only tilt.
  corner: {
    label: 'CORNER',
    room: 'corner', junctionHalf: 22, armHalf: 14, armLen: 80,
    roomHalf: 102,            // the bounding half-extent, junctionHalf + armLen
    starCount: 9, rockTilt: true, rockMin: 3.5, rockMax: 5.5, rockGap: 5,
    droneSpawnMin: 15, droneSpawnMax: 45,
  },
}
export const DEFAULT_MAP = 'blocks'

const pref = choice('rattleboom.map', MAPS, DEFAULT_MAP, { classic: 'bigstar' })

// What CFG says for every number ANY map sets, before a map has touched it.
// A room can change map in place now (main.js setArena), and a key only some
// maps set (room, rockTilt, the Corner arms, the big stars) used to survive
// into the next: CORNER then BLOCKS built the tube again for everyone already
// in the room, and real Blocks for anybody who joined after. Each apply goes
// back to these first. Taken at import, before any applyMap.
const DEFAULTS = Object.fromEntries(
  [...new Set(Object.values(MAPS).flatMap(m => Object.keys(m)))].filter(k => k !== 'label').map(k => [k, CFG[k]]))

/**
 * Write a map's numbers into CFG, before the World is built. Returns its key.
 * Applying B after A leaves CFG exactly as applying B on a fresh boot would
 * (tools/maps-check.mjs, pairs).
 */
export function applyMap(name) {
  const key = pref.resolve(name)
  const { label, ...nums } = MAPS[key]
  Object.assign(CFG, DEFAULTS, nums)
  return key
}

export const mapFromLocation = () => pref.fromLocation('map')
export const savedMap = pref.saved
export const saveMap = pref.save
/** A key from anywhere (the room, a message): itself if it is a map, else the default. */
export const resolveMap = pref.resolve
