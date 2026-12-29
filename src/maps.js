import { CFG } from './config.js'
import { choice } from './prefs.js'

// Arenas. A map is the handful of numbers the world is built from; the seed
// still decides where every star goes inside it, and which way each one is
// turned, so a (map, seed) pair names one arena. A room picks its map when it
// is first opened and the server keeps it with the seed (server/worker.js), so
// everyone who joins builds the same room. Off a room (the landing's
// backdrop, the dev tools) it is ?map=, or the last map this browser picked.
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

/**
 * LANE's stones and cubes (World.addStone, CFG.cubes), for a lane W across and
 * L long. Cyan's half is written out; amber's is cyan's turned half a turn
 * about the x axis, (x, y, z) -> (x, -y, -z), which is what makes the centre
 * fair: its two floors are each other turned the same way, so each side's
 * forward nest looks at the same keep the other's does.
 *
 *   keep    eight stones. Six in a ring round the axis, floors 18 m out and
 *           facing IN (a gap shows you only what is above your wall's top,
 *           and the lane is inward of you), alternately 40 and 26 m off the
 *           end wall so neighbours never touch. Two behind them, 12 m either
 *           side of the gate. Every wall faces down the lane.
 *   centre  one slab, a floor on each big face, back to back: the top one's
 *           wall faces amber (cyan's forward nest), the bottom one's cyan.
 *           Kept small, 11 m across and about 11 end-on with its walls, so
 *           it does not stand in front of the far keep.
 *   cubes   four a side, zigzagged so no two line up with a keep; no hop on
 *           the way in is longer than about 28 m, 1.6 s in the air.
 */
function laneLayout(W, L) {
  const ring = 18
  const cyan = []
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 2 + k * Math.PI / 3, c = Math.cos(a), s = Math.sin(a)
    cyan.push({ at: [ring * c, ring * s, -(L - (k % 2 ? 26 : 40))], n: [-c, -s, 0], f: [0, 0, 1] })
  }
  for (const side of [-1, 1]) cyan.push({ at: [side * 12, 0, -(L - 12)], n: [-side, 0, 0], f: [0, 0, 1] })
  const turn = v => [v[0], -v[1], -v[2]]
  const amber = cyan.map(st => ({ ...st, at: turn(st.at), n: turn(st.n), f: turn(st.f) }))
  // Smaller than a keep stone (2026-11-23, Charles: at 17 x 19 m end-on it
  // "blocks most of the view to the far keep"): 11 m wide, 8 deep, 3 thick,
  // narrower gaps. `at` is half its thickness up, so it is centred on the axis.
  const centre = { at: [0, 1.5, 0], n: [0, 1, 0], f: [0, 0, 1], wallW: 8, wing: 1.5, d: 8, t: 3, rise: 1.2, gap: 2, pier: 1.2, two: true }
  const half = [[0.42, -0.42, -0.50, 4], [-0.47, 0.30, -0.46, 3.5], [0.45, 0.40, -0.24, 4], [-0.40, -0.35, -0.27, 4]]
    .map(([x, y, z, h]) => [x * W, y * W, z * L, h])
  return {
    stones: [...cyan, ...amber, centre],
    cubes: [...half, ...half.map(([x, y, z, h]) => [...turn([x, y, z]), h])],
  }
}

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
    hall: true,             // what it is dressed as on the high look (src/hall.js)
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
    chamber: true,            // what it is dressed as: a reactor, the big star its core (src/chamber.js; src/chamber-low.js on the low look)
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
    metro: true,              // what it is dressed as: where three tunnels meet (src/metro.js, src/lamps.js; src/metro-low.js on the low look)
  },
  // LANE (2026-11-22): the long-sightline map, agreed in tools/lane-sketch.html.
  // A 60 m square tube, 250 m gate to gate. Nothing is seeded: a keep of
  // sniper stones at each end, a two-faced nest in the middle, cubes to hop
  // between, and a rib round the walls at four stations. See laneLayout.
  lane: {
    label: 'LANE',
    room: 'lane', laneHalfW: 30, laneHalfL: 125, laneRibs: [-70, -35, 35, 70],
    roomHalf: 125,            // the bounding half-extent
    starCount: 0,
    ...laneLayout(30, 125),
    barrel: true,             // what it is dressed as: the barrel of an orbital railgun (src/barrel.js, src/slots.js; src/barrel-low.js on the low look)
  },
  // DEEP (2026-11-24): the first map with no walls, agreed in
  // tools/deep-sketch.html. An asteroid field in open space, 180 m between
  // two home rocks with the gates hanging past them, a planet under it and
  // nothing round it: miss a jump and you drift out past deepMargin and are
  // lost. Seeded like the other maps, but in pairs: amber's half is cyan's
  // turned half a turn about the x axis, as on LANE (World._stars).
  deep: {
    label: 'DEEP',
    room: 'deep', deepField: [61, 43, 90], deepMargin: 25, deepHome: 9,
    roomHalf: 115,            // the bounding half-extent, deepField z + deepMargin
    starCount: 36, rockTilt: true, rockMin: 3, rockMax: 7, rockGap: 6,
  },
  // TORUS (2026-11-24): inside a wheel, agreed in tools/torus-sketch.html. A
  // ring of square tube 22 m across and 18 along the axis, its middle 58 m
  // out (the sketch's 75 / 28 / 24 played about 30% too big: Charles, the
  // same day), built of 24 flat panels (every crease 15 deg, crawled like any seam),
  // with a window band round both side walls onto the stars and DEEP's nebula.
  // The floor curves up ahead of you, so the ring is its own cover: the tread
  // sees about a quarter of the way round, and the gates, half a turn apart,
  // never see each other. Two spokes cross at the middle, x between the
  // gates, so the middle is a third way round and not a shortcut down a lane.
  // Amber's half is cyan's turned half a turn about the axis (World._stars).
  torus: {
    label: 'TORUS',
    room: 'torus', wheelRadius: 58, wheelWidth: 22, wheelHeight: 18, wheelPanels: 24, wheelSpokeH: 11,
    wheelGate: -0.75 * Math.PI,  // cyan at -135 deg, on the -z side; amber at +45
    roomHalf: 69,             // the bounding half-extent, wheelRadius + wheelWidth / 2
    starCount: 16, rockTilt: true, rockMin: 2.2, rockMax: 3.5, rockGap: 5,
  },
  // AIRLOCK (2026-12-04): two 84 m square docking bays separated by a 28 m
  // armored bulkhead pierced by five matching 12 m square corridors — one
  // center bore and four corner flank ducts flush with the outer bay walls.
  // Symmetric mirrored cubes in each bay, with a guard cube in front of each
  // gate so neither side can spawn-snipe straight down the center corridor.
  airlock: {
    label: 'AIRLOCK',
    room: 'airlock', airHalfW: 42, airBayL: 60, airBulk: 14, airCore: 6, airVent: 6, airVentAt: 36,
    roomHalf: 74,             // the bounding half-extent, airBayL + airBulk
    starCount: 12, rockMin: 3.5, rockMax: 5.5, rockGap: 6,
    dock: true,               // what it is dressed as: two docks, and the lock between them that lights both (src/dock.js, src/locks.js; src/dock-low.js on the low look)
  },
  // LATTICE (2026-12-05): an open-space 3x3x3 orbital girder skeleton over
  // DEEP's planet and nebula. Every beam is 7 m square on a 44 m grid (37 m
  // open windows), joined through roomBoundary(..., true) so you can spider-
  // crawl seamlessly around every beam and across every 3-way junction, with a
  // floating cube centered in each of the 8 cubic bays and a home anchor rock
  // before each gate. Miss off the outside and you drift into the void.
  lattice: {
    label: 'LATTICE',
    room: 'lattice', latStep: 44, latBeam: 3.5, latGateZ: 78, latField: [74, 74, 96],
    roomHalf: 96,             // the bounding half-extent
    starCount: 0,
  },
}
export const DEFAULT_MAP = 'blocks'

const pref = choice('rattleboom.map', MAPS, DEFAULT_MAP, { classic: 'bigstar', compact: 'blocks' })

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

/**
 * Run `fn` with another map's numbers in CFG, and put back what was there: for
 * building the next arena while this one is still being played (src/ahead.js).
 */
export function withMap(name, fn) {
  const was = Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, CFG[k]]))
  applyMap(name)
  try { return fn() } finally { Object.assign(CFG, was) }
}

export const mapFromLocation = () => pref.fromLocation('map')
export const savedMap = pref.saved
export const saveMap = pref.save
/** A key from anywhere (the room, a message): itself if it is a map, else the default. */
export const resolveMap = pref.resolve
