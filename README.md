# Rattle Boom

A null-g third-person shooter. A closed room with a gate at either end — a
cube, or a tube of three arms — and stone cubes floating in it. Crawl a surface,
point at another, jump the gap — and shoot things on the way across.

It started as a movement test for one question, and that question still governs
every decision here:

> Does free orientation — no world "up", your body as the only reference —
> feel like flying, or does it feel like drowning?

What exists now: the movement, a rigged character, two weapons (a projectile AR
and a hitscan sniper), regenerating health, fully procedural spatial audio, and **online deathmatch**: rooms of up
to eight, humans and AI pilots, in five-minute rounds. The gates are still
scenery.

## Run it

```sh
npm start          # static server, no rooms: the landing only, for the tools/ checks → http://localhost:8123
npm run dev        # rooms too: the real Worker locally → http://localhost:8787
```

`npm run dev` needs `npm install` once (it is wrangler). Its state goes to your
temp dir on purpose: wrangler watches the assets directory, which here is the
repo root, and a room writing its SQLite file inside that directory reloads the
server on every write — two thousand reloads a minute, and every client landing
in a fresh, empty room.

Serve it, don't open `index.html` directly — ES modules (and, later, audio)
don't work over `file://`. The server walks forward a port if 8123 is busy.

Three.js is vendored into `vendor/three/`, so there's still nothing to install
— and nothing to lose when jsdelivr has a bad day. The import map in
`index.html` is what makes the bare `three` specifier resolve; it points at
those local files now. See **Deploying**.

## Maps

Seven arenas, picked by a room's host in the room (or seeded by `?map=`):

- **Blocks**, the default: a 116 m room of 14 axis-aligned cubes 8-16 m
  across (the book's stars are cubes, and big flat faces crawl cleanly).
- **Compact**: a 132 m cube with 18 cubes 6-12 m across, each turned to a
  random angle.
- **Big Star**: Compact's room with one 40 m cube dead centre, on the line
  between the gates, and up to 4 more of 9-11 m in the shell round it. 14
  smaller ones, 6-8 m, fill in. All of them turned at random. The gates never see each other.
- **Corner**: a tube. A 44 m junction with three square arms, 28 m across and
  80 m long, out along +X, +Y and +Z. The cyan gate is at the end of one arm,
  the amber at the end of another, and the third is open. Nine cubes, 7-11 m
  across and turned at random, are dealt round the arms. No arm sees down
  another: past about 22 m into an arm the rest of every other arm is behind a
  wall.
- **Lane** (2026-11-22): the long-sightline map. A 60 m square tube, 250 m
  gate to gate, and nothing seeded. At each end a keep of eight sniper stones
  (see *Sniper stones* below): six in a ring round the axis, floors facing in,
  in two staggered rows, and two either side of the gate. In the middle, one
  slab with a nest on each face, back to back: the top one's wall faces amber
  (cyan's forward nest), the bottom one's cyan. Kept small (2026-11-23), 11 m
  across and about 11 end-on with its walls: at 17 x 19 it stood in front of
  the far keep. Four cubes a side to hop
  between, zigzagged; no hop on the way in is longer than about 28 m, 1.6 s in
  the air. A rib 3 m proud runs round the four long walls at four stations,
  cover for crawling the long way. Amber's half is cyan's turned half a turn
  about the x axis, so each forward nest faces the same keep the other's does.
  Team spawns are your own keep's stones. The layout was agreed in
  `tools/lane-sketch.html` and is written out in `src/maps.js` (laneLayout).
- **Deep** (2026-11-24): open space, the first map with no walls. An
  asteroid field 180 m long, 122 wide and 86 deep: a home rock 18 m across at
  each end, with its gate hanging in space past it, and 36 rocks 6-14 m
  between, turned at random, denser in the core than at the fringe. Amber's
  half is cyan's turned half a turn about the x axis, like Lane's. The rocks
  are seeded (median hop to the nearest about 10 m; no rock is more than about
  23 m from the rest). Round it, stars, a sun, a banded planet under the
  field, and a nebula across half the sky, rose and teal with dark dust
  lanes, on the field's flank so both ends see it alike: painted once on the
  GPU into a cube map and hung as the background (`src/nebula.js`), and its
  colour is the rim light on the rock. Nothing stops a jump that misses: drift 25 m past the field's edge
  (`deepMargin`, `World.inside`) and you are **lost**, a death like any other
  (LOST on the death screen). If somebody hit you in the last 5 s
  (`lostCredit`), it is their kill; otherwise nobody's. Off the fringe a
  missed jump is lost in about a second. Agreed in `tools/deep-sketch.html`.
- **Torus** (2026-11-24): inside a wheel. A ring of square tube 22 m across
  and 18 along the axis, its middle 58 m out (the sketch's 75 m wheel played
  about 30% too big), built of 24 flat panels round: every crease is 15
  degrees, a seam on the tread (the outer wall) and a rim on the hub side,
  crawled like any other. The tread curves up ahead of you, so the ring is its
  own cover: from the tread you see 91 degrees round it, and the gates, half a
  turn apart on the tread, never see each other. Both ways round are 182 m.
  Two spokes, 12 m wide and 11 high, run along x and z and cross at the
  middle, between the gates: a third way round, a little longer, through a
  junction no bigger than the spokes. Where each spoke's axis meets the tread
  a band of light 3 m wide runs across it and up both side walls, in the
  colour of the gate whose half it is in, so you can find the spokes from
  anywhere on the ring. A window band runs round both side walls onto the
  stars and Deep's nebula. 16 cubes down the tube, cyan's half turned half a
  turn about the axis into amber's. Agreed in `tools/torus-sketch.html`.
  It is the most disorienting map, and that is the point (Charles: "i
  actually really love the disorientation").

Every star is a cube (2026-10-23; the clipped rocks are gone). Blocks keeps
them lined up with the walls; on every other map each one is turned to a
uniformly random orientation off the seed, and they are kept apart by bounding
spheres, since a turned cube's corner reaches its half-side times sqrt 3. The
turned maps' cubes are their old rock radii times 0.55: the same stone star for
star, and the same spacing (see `src/maps.js`). Crawling one is as clean as a
Blocks cube: the worst 50 ms of camera over 32 m crawls of every star on four
seeds is 92-94 deg/s on each map, Blocks 92, and no crawl stalls or slips off.

A map is a handful of numbers in `src/maps.js` (room shape and size, how many
stars, how big, how far apart, lined up or turned) written into CFG before the
world is built; the seed still places and turns every star. A room keeps the map its first player picked,
stored with its seed on the server, so everyone who joins builds the same
arena whatever their own picker says.

Classic, the original 264 m cube with 26 rocks, was retired 2026-10-23. Its
name is an alias for Big Star, so an old `?map=classic` link, a saved choice
and a room the server opened as `classic` all land in Big Star.

Every room but Torus is a union of boxes (`world.cells`), and the walls, the
neon and the gates come off its boundary: one flat mesh per wall plane. Torus
builds its walls itself (`World._wheel`), flat convex polygons at any angle,
and the crawl seats on those the same way (`nearestOn` is the only part of the
seat that knew walls were lined up with the axes). In Corner the walls
are most of what you stand on, and since 2026-10-23 a crawl goes over every
edge of them, on every map: into a seam (the floor running into a wall) you
swing round a 0.9 m fillet and carry on up the wall; over a rim (an arm's mouth)
you roll on a `playerRadius` arc onto the face beyond, the way you roll over a
star's edge. The cube rooms' twelve edges are the same code. A point behind the
wall you are on is round a corner in another arm, which is over the horizon
like any other: SPACE crawls you over the rim toward it. On a wall that crawl
has no 5 s `approachTimeout`, since the edge can be a whole arm away: it runs
while it closes on the target and stops when it does not (150 of 150 scripted
arm-to-arm star jumps launch, the longest after 11.6 s of crawl).

`tools/maps-check.mjs` checks every map headless against `npm start`: every
wall lands, a crawl from every wall quad crosses its seam or rim cleanly (no
hop, no stall, attached and inside, aim untouched, square on the next wall),
the seat never jumps, Corner's arms stay out of each
other's sight, the cubes still build six walls and twelve bars, and Deep has
no walls, a twin for every rock, nothing out of reach and a lost jump off the
fringe. On Torus the crawls run along each panel's own axes and must end flat
on the next panel, every cube has its twin, and the tread's view round the
ring is measured. It wants
playwright installed outside the repo (see its header).

### Sniper stones (2026-11-22, for LANE)

The pieces of the long-sightline map, LANE, which is being built now; its
layout was agreed in `tools/lane-sketch.html` (serve the repo and open it).
A sniper stone is a slab whose floor tilts up, 2 m over its 12 m, toward a
wall along its front edge. The wall is five boxes, two gaps between three
merlons. Walk forward and your eye rises to the gaps: pressed to the wall,
the zoomed eye is `stoneEyeClear` (0.15 m) over a gap's bottom edge, so the
head shows and the shoulders do not. At the back of the floor it is 1.3 m
under it. The slab runs 2.5 m past the wall at each end: the wings, bare
floor to launch from.

What makes it buildable is that nothing new had to learn to crawl:

- The slab is one convex block, so the crawl seats you on it with the same
  projection as on a cube (`projectOnHull`), tilt and all.
- The wall is never landed on or climbed. Its pieces are in `world.surfaces`,
  so rounds, sight lines, the camera and the bots' line-of-sight all stop at
  it. A crawl is pushed out of them (`World.clearWalls`, `CFG.wallBody`
  0.45 m): you slide along the wall, and stop where you meet it square. A
  flight into one lands you on its stone (`Player._wallLanding`), into a
  face at the nearest place clear of it, onto its top just behind it.
- You spawn on a stone's floor, back half, facing the wall, from its own
  spawn points.
- No jump into or through your own wall. At a gap the crosshair sees over
  the wall from the eye, but a jump leaves from the body, so the dot stays
  dark (`aim.ownWall`, main.js).
- Unzoomed, the round leaves from the body's centre, under the wall, and the
  crosshair breaks. Zoomed, from the eye, over it.

`World.addStone(spec)` builds one from `CFG.stones`, which Lane sets.
To try one, run `npm run dev` and open `/?stone`, then create a room: one
stone sits low over the floor wall at the cyan end of whatever map is up,
the field stars round it cleared, and you spawn on it. Only your tab builds
it (it is kept for the tab's session; `?stone=0` drops it).
`tools/stone-check.mjs` drives the real player through it headless: spawn,
crawl into the wall and along it, the eye at the back and at the wall, the
hip round, what a sniper 150 m off can see of you, the wing, and landings
into a wall's face and onto its top.

## Rules

The game was faster until 2026-10-08. Measured against other shooters, the
fight distances were normal on the smaller maps, but a jumping body crossed
your view at about 47 deg/s (3-4x any running player elsewhere), the AR took
1.5 s to kill, and glowing tags announced everyone at any range, so nothing
rewarded seeing first or staying hidden. A "Tactical" ruleset tried the
alternative beside the old "Arena" one, won outright, and became the game:

- jumps 18 m/s (was 28), crawl 4 m/s (run 6, was 6 / 9). Slowed again
  2026-11-24 to jumps 14, crawl 3 (run 4.5), and the flight thruster 4.5 ->
  2.7 m/s² so it steers no further across a crossing: a far target in a scope
  moved too many pixels a frame at browser frame rates;
- the AR kills in five rounds (20 damage, was 7), so whoever sees first wins;
- enemy name tags and glows show only for 2 s after that player fires
  (`tagReveal`), so you can hide, and firing gives you away (a Marksman's
  never do, and an Assault's hit lights one up: see Passives). And any tag or
  glow, a teammate's too, shows only while the camera has a straight line to
  the head or the body's centre (main.js hideUnseenTags, 2026-11-23): a tag is
  drawn above the head on screen, so with nothing more than the depth test a
  body tucked behind a wall's top had its name floating clear over it.

The sniper is hitscan: no travel time at all. The AR's rounds fly at 490 m/s.

## The seed

Every star in the room — where it sits, how big it is, which way it is
turned, even the grain of its texture — comes out of one 32-bit number. A
room keeps its seed on the server, so everyone in it builds the same arena:
the host sends four bytes, not a mesh. Off a room, `?seed=deadbeef` in the
URL builds that exact arena again, which is how the checks in `tools/` pin
one down.

Under the hood there are two streams off the one seed. `world.rng` builds the
room and is set to `null` the moment the build ends, so anything reaching for
it later throws instead of silently shifting the next arena. `world.play` runs
the rest — which rock you respawn on. The split is why
your tenth respawn cannot change what the same seed builds.

Seeded geometry is reproducible on one engine, not guaranteed across them:
`Math.cbrt` and the trig functions are allowed to differ in the last bit
between browsers. Harmless for play. If lockstep ever needs bit-exactness, send
the rock table rather than the seed.

## Controls

| | |
|---|---|
| `WASD` | crawl across the surface you're gripping; in flight, a weak thruster: A/D across the screen, W/S up and down it (since 2026-11-24; a key still held from the crawl when you jump counts only once you let it go). A flare burns on the far side for A/D, both sides for W/S |
| `SHIFT` | hold to walk — running (`runSpeed` times the crawl) is the default; legs and stride rate follow |
| mouse | aim (attached) / rotate your body (flying) — no pitch stop, twist any way |
| `LMB` | fire (hold for auto; the shotgun is semi-auto, one blast a pull) |
| `RMB` | hold to zoom: first person, 1.75x on the AR, 4x on the sniper, 1.4x on the pistol, 1.2x on the shotgun |
| `1` / `2` / wheel | your main / the pistol (your class decides the main) |
| `C` | swap class for your next life — Assault, Marksman and Breacher in turn; dead is the free moment |
| `TAB` | scoreboard, in a room |
| `SPACE` | jump — crawls you to the edge first if it has to |
| `Q` / `E` | roll the view, anywhere — it levels itself when you let go |
| `T` | tuning panel, only with `?tune` in the URL — frees the cursor so you can reach it |
| `ESC` | the in-game menu — RESUME, the room, the host's map and round controls, switch room; the room carries on without you |
| `CAPS LOCK` | in the game, the controls list for as long as the lock is on; the HUD's bottom-right corner shows only this key. The menus' **controls** link opens the same list |

## The start screen

Three screens, in the order you go through them (2026-10-23, second pass).
Everything is a room now: playing alone is a room with AI pilots in it.

The title is set in **Tektur** (RATTLE BOOM) over **Chakra Petch** (the line
under it), self-hosted in `assets/fonts` with their SIL OFL licences, 17 KB
for both (2026-11-17: the monospace title "lacked any character or
gravitas"). Everything else on the screens stays monospace.

1. **Landing** — your callsign (remembered, `rattleboom.name`), then
   **CREATE ROOM**, or a room code and **JOIN**. Nothing else, bar two small
   links under it, on this screen, the room's and the in-game menu:
   **controls** (the key list) and **about** (who made it and whose work is in
   it: the pilot, the guns, the sounds, three.js). Both are `<dialog>`s in
   `index.html` that open before the game has even finished loading.
2. **Room** — the code, the invite link, then the room's **game**
   (Deathmatch / Team) and **map**, the pilots, and **AI pilots − / +**. The
   host sets all of that and presses **START**; everybody else sees the same
   rows read-only and WAITING FOR THE HOST until they can **ENTER THE FIGHT**.
   A change of game or map before the start rebuilds everyone's arena on the
   spot, so the backdrop is the arena you are about to play; after the start
   it waits for the next round (see Multiplayer).
3. **Loadout** — Assault, Marksman or Breacher, once, just before your first
   spawn: three cards, your last pick lit, click one or press `1` / `2` / `3` and
   you spawn with it. After that the class is `C`, and the small pill on the death screen
   (see Classes).

Through an invite link the landing is skipped: a callsign the first time,
then the room.

**Nothing runs against you on it.** Behind the menu the arena renders, a
camera circles your body on its rock and anything in the room moves, but
Combat is not given a player, so nothing aims at you or hits you; your body
is not sent until you go in, so nobody can see or shoot it. Going in is a
spawn like any other: a fresh rock and the class you picked.

**ESC in the game** is the in-game menu (2026-10-23), not the setup screen.
A room cannot pause for one person, so **RESUME** leads, beside a quiet
LIVE · the room keeps playing tag with the round's time left. Under it, two
panels. *This room*: the code and COPY INVITE, the pilots, AI pilots for the
host. *Changing it*: the game and map — the host picks, then **SWITCH NOW**
(the round ends on its score, a four-second intermission, and the next round
is the new arena, everyone respawned into it with the class they had) or
**NEXT ROUND** (it waits for the clock); **END ROUND** ends the round now on
the same arena. Guests see the game and map read-only, with any change the
host has queued. Then **JOIN** with a code or **CREATE NEW ROOM**: either
takes you straight into that room, in place — the new room is joined first
(a bad code leaves you where you are, with the reason), then the old socket
closes cleanly, its bodies and bots go (`Match.dispose`), the arena is
rebuilt from the new room's seed and the old one freed. You arrive as a
newcomer: its setup, or ENTER THE FIGHT and the loadout if it is playing.
**LEAVE ROOM** goes back to the landing. The room's own rows are the same
elements on both screens; they move between the setup panel and the in-game
menu (`layoutRoom` in `lobby.js`).

## The crosshair

One crosshair, pinned to the middle of the screen and always the same size.
Whatever is under it is what a shot hits and where a jump goes: `resolveAim` in
`main.js` casts one ray out of the camera through the centre, and the round
flies from your body to that point (`Combat.shotDir`) while a jump heads for the
first rock along it. There is no ring on the rock any more (removed 2026-10-06).

- **centre dot lit** — you are gripping a rock and `SPACE` goes straight to the
  rock under the crosshair.
- **no dot** — open space (you'll drift until you hit a wall) or "over the
  horizon": the line passes through the rock you're on, and `SPACE` crawls you
  to the edge first, crouches and launches.
- **red dot** — on Deep, nothing under the crosshair but space and no wall
  past it: `SPACE` launches you into the dark, and you are lost.
- **a circle instead of arms** — the shotgun is out. It is the pellet cone's size
  on screen at the lens you are looking through (`shotgunRing` scales it), so it
  grows with the zoom; in third person the camera is behind you, so up close the
  pellets land tighter than the circle.
- **grey, faded arms** — the round would stop short of what is under the
  crosshair, nearly always on the lip of your own rock. Firing does nothing useful.

Hold `RMB` to zoom: the camera eases into your head and the lens narrows to the
gun's magnification (`adsZoomAR`, `adsZoomSniper`, `adsZoomPistol`, `adsZoomShotgun`), your body fades out, and the
mouse slows by the same factor so the crosshair moves the same distance across
the screen. No scope overlay and no viewmodel — the crosshair is the sight.

## Shooting and being shot

**Classes** (2026-10-23). You pick one on the loadout screen just before your
first spawn, and you carry its main on `1` and a pistol on `2`. Nobody
carries both mains.

- **Assault** — the AR and the pistol. Passive **SPOTTER**.
- **Marksman** — the sniper and the pistol. Passive **QUIET**.
- **Breacher** (2026-11-25) — the shotgun and the pistol. Passive **LUNGE**.

**Passives** (2026-11-26; Charles: "what if the sniper had a passive ability
... they don't light up"). One per class, always on, each easing that class's
own problem. All three ride systems that were already there:

- **QUIET** (Marksman): firing never lights you up. Your tag and glow stay
  dark when you shoot, with either gun, and bots do not notice you from the
  shot alone (being hit still turns them on you). The round's streak still
  draws its line back to you. The shooter's client decides it and marks its
  `fire` message `q: 1`; every other client skips the `tagReveal` stamp for it.
- **SPOTTER** (Assault): an enemy you hit shows its tag and glow for
  `spotReveal` (4 s) to you and your side. The client that detects the hit
  (match.js `_bodyHit`) sends `{ t: 'spot', id, by }`, and each client lights
  the body only if `by` is itself or a teammate, so in a Deathmatch only your
  own screen shows it. It is what finds a QUIET marksman: land one hit and they
  are lit. Display only; bots do not use it.
- **LUNGE** (Breacher): jumps launch `lungeBoost` (1.25x) faster, so less time
  in the air, where a Breacher crossing open ground is a sniper's easiest
  shot. The flight thruster is scaled by the square of it, so a jump still
  steers as far across a crossing (the same rule as the 2026-11-24 slow-down).
  Nothing on the wire: everyone else sees your positions.

After that it is `C`, any time in the game. It is for your **next life**:
it lands at your next spawn (a death, `R`, a new round) and never mid-life.
Until then the HUD says MARKSMAN next life beside the guns. Dead is the free
moment, so the death screen carries a small ASSAULT | MARKSMAN | BREACHER pill with next
life's lit, and `C` flips it. In a room the pick goes to the server as `{ t: 'cls' }` and onto the
roster, so the TAB board shows it straight away. `?class=marksman` picks from
the URL; the last pick is remembered (`rattleboom.class`).

The four guns differ in kind (see the weapons block in `config.js`):

- **AR** — a round that flies at 490 m/s, 10 a second. 5 rounds kill a
  player. Past about 75 m you lead a crossing target.
- **Sniper** — hitscan, one round every 0.85 s. 60 of a player's 100.
- **Pistol** — a round on the AR's path, 4.5 a second and heavier per
  shot: 4 rounds a player (2 to the head). It locks after 8 rounds
  held and is out for just under a second. A chunky sci-fi revolver with a
  red-dot sight, held out two-handed. Its round is its own: a short fat
  slug with an orange-hot trail, where the AR's is a long thin cyan needle,
  and its report is a dry single crack, not the AR's rattle.
- **Shotgun** — the sniper's opposite: ten hitscan pellets in a cone of 1.75
  degrees either side, one blast every 0.9 s, one blast a pull (semi-auto: holding the button
  gives no second; a pull made in the cooldown fires when it ends if the button is
  still down, a tap let go before then is lost, one made in a lockout is lost, and
  a button held through a swap or a respawn waits for a new pull), five in a row,
  as fast as it fires, before it locks (a gap over about 1 s sheds enough heat to
  keep it open). The
  pattern is fixed and only rolls, so the one-hit kill is a distance you learn
  and not a dice roll. A pellet does 28 to the **upper body** (a 0.46 m sphere
  on the chest bone, and the head sphere) and 0.30 of it to anything else; full
  out to 12 m, then falling to nothing at 46 m, where a pellet stops. One
  blast to the chest kills out to 25 m. There is
  no headshot bonus. The pellets that meet one body are summed into one hit, so
  the wire, the hit tick and the spray see one event. Ten limb pellets are 84,
  on purpose: the hit sphere is 1.1 m and mostly air, so a blast with nothing on
  the upper body never kills. One chest pellet and nine limb ones is 104, and does.
  Damage a blast, mean of 40 on the real rig (100 kills):

  | aimed at | 2 m | 6 m | 10 m | 14 m | 18 m | 22 m | 26 m | 30 m | 36 m | 44 m | 46 m | 50 m |
  |---|---|---|---|---|---|---|---|---|---|---|---|---|
  | chest | 280 | 280 | 280 | 272 | 144 | 119 | 97 | 72 | 28 | 5 | 2 | 0 |
  | body centre | 280 | 244 | 219 | 185 | 150 | 117 | 87 | 65 | 40 | 6 | 2 | 0 |
  | legs | 84 | 84 | 84 | 81 | 75 | 63 | 50 | 39 | 24 | 5 | 1 | 0 |
  | 0.5 m to the side | 115 | 147 | 150 | 140 | 117 | 90 | 66 | 44 | 23 | 5 | 1 | 0 |

  Spread down 30%, range and damage doubled on 2026-11-25, after the first
  playtest; then full damage cut from 22 m to 12 and reach from 64 m to 46, and
  the gun made semi-auto, after the second (past 20 m it was a bit op). `tools/shotgun-check.mjs` holds these lines, through the game's own
  crosshair. Dials: `shotgun*` in `config.js`.

**The shotgun is shouldered by its own pose** (`_brace` in `player.js`): butt in
the pocket of the firing shoulder, left hand on the pump, cheek on the stock,
built on the barrel's line so it is the same hold at every aim and in the tuck.
Any gun with a `butt` node (`guns.js`) gets it; `braceBlade` and `braceCant` are
its dials. It costs about 43 us a body a frame against the AR's 17.

**The models** are textured CC-BY guns from Sketchfab. Three by Frostoise
(2026-11-16): the AR-181 carbine (0.86 m), the RL0N-25 rifle for the sniper
(1.12 m) and the Absolute 357 revolver (0.30 m). The shotgun (2026-11-26) is
LesikStory's SCi-Fi Shotgun (0.95 m), picked for sitting with the other three.
All at real size in a 1.7 m pilot's hands.
They replaced boxes and cylinders built in code, which were twice the size so
they would read at 40 m and looked it up close. `GUN_MODELS` in `guns.js`
places each one by numbers read off the model (its turn, its length, and its
grip, muzzle and support points as fractions of its box, and for the shotgun
the butt, which is what `_brace` puts in the shoulder); the primitives stay
underneath as the fallback if a file fails to load. Credits and the repack
recipe: `assets/guns/SOURCES.md`.

**What you are holding** is the strip above the heat bar, bottom left: both
slots, always, `1` and `2` with the gun's name. The held one is a lit amber
block, bigger and wider than the dim one beside it, so the answer is a shape
you catch in peripheral vision rather than a word you read. It flashes white
on the swap, and goes red and blinks with the heat bar when that gun locks.

All four overheat. Nothing cools while the trigger is live; let go for a third of a
second and it vents, and a locked-out gun vents faster. The AR locks after 22
rounds held and is out for about a second, the shotgun after 5 blasts (five separate pulls, as fast as it fires) and 1.9 s. Heat is per gun, so swapping is the
other way out.

A round through the head (a 0.3 m sphere on the head bone) does double damage:
the sniper's 60 becomes 120, a one-shot kill, and the AR's 7 becomes 14. No
sound or icon of its own. A headshot KILL takes the head off: the corpse's
head bone collapses, the head goes up in a burst of red mist and fine spray
along the shot, and the neck leaks a thin stream that drifts off as the body
tumbles. Zoomed in, every shot leaves
from the eye, so what is under the crosshair is never eaten by a rock lip
between your eye and your body. It is *drawn* from low and right of the lens,
though, closing on the crosshair over its first 40 m: a round leaving the eye
flies straight down the view and is invisible end-on.

In a room, kills scroll in small at the top right, "X killed Y", at most five
lines, each fading out after five seconds.

A round that hits rock or plating spits a short spray of sparks and a white-hot
pinprick for a few frames (`_pop` in `combat.js`, `chip` in `fx.js`). It was a
pink ball, which cut into the face it hit and read as a flat pink disc on the
stone.

Every round that connects snaps an X out round the crosshair, white for a
chip and red for a kill, with a tick you can hear over the gunfire. A round
that lands on a body throws hot sparks back off the armour, a quick puff of red
mist out the far side and a few fine flecks of spray that drift (nothing falls
in here), and the body jolts. Restrained on purpose (2026-11-16): the flecks
were glossy beads up to 11 cm across and read as a bowl of cherries in the
trailer. Mist is a pool of sprites, the flecks an instanced mesh drawn long
along each one's flight (`src/fx.js`).

A kill is its own moment (`src/fx.js`, 2026-10-08). The body does not vanish: a
frozen copy of it takes the killing shot's momentum and tumbles away, flashing
white, then fades out over about 2.4 s. The
shooter hears a kill sound of its own (`sfx.kill`: a stapler-sharp transient,
a metallic ping, a sub thump and a bright ring, never dropped from the mix),
and hears it on the killing round itself: every body sends its health with its
position, so the shooter can tell a round is lethal without waiting a network
round trip for the victim to say so. The victim's client still decides; a
wrong guess brings the body back after 1.5 s.

The shot leaves your body and converges on whatever is under the crosshair, so
what you see is what you hit (over a body, on the line through the crosshair
level with its centre, not the front of the 1.1 m hit sphere: until 2026-11-25
every gun shot crossed the crosshair early and, inside 2 m, went 1.5 m low); the gun is posed along that same line. The round
is *drawn* from the gun in your hand. That's deliberate: it reads as a weapon
being held rather than as a beam from your navel.

Health is 100 and comes back on its own: 2.2 s without being hit, then
22 a second.

## Multiplayer

**Rooms, not servers.** On the landing, **CREATE ROOM** makes up a
five-letter code and puts you in it, as its host; **COPY INVITE** gives you the link. Anyone
who opens it is in the same arena — the room's seed builds the rocks. Up to
eight bodies, humans and AI pilots together; the room's host (whoever has been
there longest) adds bots with the **AI pilots − / +** control, and a human
going in to a full room bumps a bot. Only humans who have gone in count
toward the cap: one still in the lobby is on the roster and dealt a side, but
bumps no bot until going in sends `in`. The sides, though, count everyone on
the roster, so each bot added goes where it evens them up. Every
body's class is on the roster and on the TAB board; bots get theirs at random
from the three when they are added.

**The host runs the room** (protocol 5, and 6 for the clock). The game and the map are the host's:
the first hello proposes them (a `?map=` / `?mode=` link, or the creator's
last pick), and after that only the host's `settings` message changes them —
anybody else's is dropped. Before the host's `start` a change applies at
once: a fresh seed, sides dealt again if the mode changed, and every client
rebuilds its arena in place (`setArena` in `main.js`; a page reload would
empty the room for a moment, and an empty room forgets its bots and its
host). Nothing scores before `start`, so bots can fight in the backdrop
without it counting. After `start` a change is held as `pending`, shown in
the room screen as "CORNER · TEAM from the next round", and arrives with the
next round's `round` message: everyone rebuilds, then respawns into it.
SWITCH NOW is the same `settings` with `now`: the room ends the round there
and then and the short intermission brings it; END ROUND is `end`. Both are
the host's only, and at most one per two seconds. The
host is the oldest human in the room, so when the host leaves the next
oldest gets the controls, pending change and all; when the room empties it
goes back to setup.

**Timed rounds** (2026-10-23, Charles: "5 min matches with win/loss/tie will
be better than 25 kill limit"). There is no kill limit. A round runs five
minutes from START or from the last intermission, on the room's clock
(`ROUND_SECONDS` in `server/worker.js`; `--var ROUND_SECONDS:8` under
`wrangler dev`). The end time goes out with the welcome and every round, the
client corrects for its own clock off the room's `now`, and the HUD shows
the time left top middle — bigger, amber and ticking in the last 30 s. At
time the most kills win: a side's total in Team, a player's in Deathmatch;
level at the top (or nobody scoring) is a DRAW. Everyone gets their own
banner — VICTORY in their colour, DEFEAT in red, DRAW plain — with who won
and the score, the final board, eight seconds, and the next round. The
room's one alarm does three jobs and its state says which: retirement when
nobody is there, the end of an intermission when the round is over, and
the round's clock when it is running; the end time is stored with the
round, so the clock survives the room hibernating.

**Two modes**, the host's pick in the room (or seeded by `?mode=dm`,
`?mode=team`). A later joiner gets the room's whatever their own link says.

- **Deathmatch**: everybody for themselves; the most kills when the clock
  runs out wins.
- **Team**: two sides named after the gates, CYAN and AMBER. Each body is
  dealt a side when it arrives: a human joins the side with fewer humans and
  keeps it for as long as it stays, and bots join the smaller side and are
  moved over when a leave or a bot change puts the sides more than one apart.
  Humans are never moved by the room.
  **Picking sides** (2026-10-26, protocol 7): in the pilots row (setup screen
  and in-game menu) the host clicks a bot's chip to move it to the other side,
  and anybody clicks their own chip to switch — the chips you may move light
  up under the pointer with a ⇄, and a line under the row says what you can
  click. A joiner can also pick on the LOADOUT screen. Your own switch lands at
  once before you are in or before START; in a running round it waits for your
  next spawn ("AMBER next life", the chip shows → AMBER) and never happens
  mid-life. Nobody can move another human. The rule after that is simple:
  **once anybody places a side by hand, the room stops moving anyone** — new
  joiners and new bots still go to the smaller side and removed bots still
  come off the bigger one, but leaves are not rebalanced and uneven sides are
  allowed. The room forgets that when it empties, or when the host changes the
  mode and everybody is dealt again. A moved body's row starts over on its new
  side; its kills stay with the side it left. Friendly fire is off: your rounds and your crosshair
  pass straight through your own side (`combat.js`, in both body loops), and
  the room pays no kill for a teammate's death even if a client claims one.
  Each side **spawns near its own gate**: on the stars nearest it, of the ones
  nearer it than the other gate (in Corner, the ones down its own arm). The
  score is the side's total, the bigger one when the clock runs out wins,
  shown on the TAB board in two blocks with the totals
  big, and in the round-over banner in the winner's colour. Each side **wears
  its colour**: the light armour plates are dyed cyan or amber (the plate
  texture's own brightness keeps the shading and scuffs; the dark cloth stays
  dark), yours included, so you can tell who is who at a glance and at range
  (`setTint` in `model.js`, `wear` in `avatar.js`; plain kit in a Deathmatch).
  Teammates' tags
  and halos are in your colour and always on; an enemy's are in theirs and
  still only show for `tagReveal` after it fires (never for a Marksman), or
  for `spotReveal` after one of your side's Assaults hits it.

**Who decides what.** `server/worker.js` is one Durable Object per room and it
is a relay with a scoreboard, nothing more — no physics runs on it. Each client
owns its own body and says where it is twenty times a second. A shooter owns
its own hits ("favour the shooter", which answers the old lag-compensation
question in BACKLOG.md: what you saw is what you hit), and the body that was
hit applies the damage and reports its own death. The host also runs the bots
and reports theirs. If the host leaves, the next-oldest human inherits the bots
mid-fight.

That is host-authoritative trust, chosen on purpose: eight friends are not
cheating at your game. It is the first thing to revisit if rooms ever go public.

**Bots** are ordinary `Player`s driven by a fake `Input` (`src/bots.js`): the
same crawl, jump, flight and guns with the same heat, so a bot cannot do
anything you cannot. They carry their class's two guns and no other: an
Assault bot keeps the AR, a Marksman snipes past 30 m and draws the pistol
inside it, a Breacher has the shotgun out inside about 26 m of its target and the pistol
past it, and makes for rocks nearer that target, and any of them swaps when the gun in its
hands locks. Close in, the
fight in front of it wins (2026-11-16): an enemy it can see inside 8 m is its
target whoever else is shooting at it, and any enemy inside 12 m, seen or
not, puts a Marksman's pistol in its hand, so nobody stands two metres from
an enemy still aiming a rifle across the room. They react late,
aim with a wobble, fire in bursts, lead AR and pistol rounds, relocate every
few seconds, and run when they are losing.

A snapshot's weapon `w` is an index into `WEAPON_NAMES` (`AR`, `SNIPER`,
`PISTOL`, `SHOTGUN`, in `combat.js`), not into anybody's own pair: slot 1 is the AR for
one player and the sniper for the next. `tools/check-classes.mjs` checks the
class half of the protocol against a running `npm run dev`, and
`tools/check-teams.mjs` the mode and team half: the room keeping its mode, the
sides staying within one through joins, leaves and bot changes, no credit for
a teammate, and the round ending on the side's total.

**Remote bodies** (`src/avatar.js`) are Players too, minus the physics: drawn
110 ms behind the newest snapshot, blended between the two either side, and
carried along their velocity if a flying body's packets are late. They tuck,
shoulder and run with the same rig code as you. Each wears a faint halo and a
name tag, both depth-tested, so you can find a fight across the room but not
see through a rock: warm pink in a Deathmatch, the side's colour in Team.

The files: `src/net.js` (the socket), `src/match.js` (what messages mean),
`src/lobby.js` (the start screen), `src/avatar.js`, `src/bots.js`,
`server/worker.js`, `wrangler.jsonc`.

## Sound

Guns, impacts and explosions are **recordings of the real thing**: AK-47
singles for the AR, heavy rifles for the sniper, a shotgun blast with its own bass layer
and a pump for the shotgun, real bullet impacts and
ricochets, a steel shooting-gallery target under the kill sound, visceral
bullet hits for taking one yourself, and real explosions for kills. All CC0
from Freesound, one hit sliced out of each original; `assets/sfx/SOURCES.md`
links every source. Each sound is a pool of variants picked at random with a
few percent of pitch jitter, loudness-matched on load so no one file wins.
Everything else — the
pistol, hit ticks, jumps, overheat — and anything whose file fails to load is synthesised
at runtime in `src/audio.js`. `sfxSamples` in the tuner A/Bs recordings
against synth. To try other sounds, drop files in `assets/sfx/` and edit
`BANK` at the top of `audio.js`.

Every sound out in the room plays through a `PannerNode` at its own position
with the camera as listener, so it tells you *where* — and in null g,
"behind you" is most of a sphere.

The gotcha, and it is a nasty one: a source refuses `stop()` before `start()`,
and both throw *after* the voice is booked. Over 300 shots that pinned 26 voices
and silently refused 275 sounds — no error, just less and less audio until none.
There is a voice cap and a watchdog now. If sound ever fades out over a long
session, look there first.

## Character model

A rigged `.glb` at `assets/player.glb` drives the character; `src/model.js`
loads it, and with no file there it falls back to a figure built from primitives
and logs one line saying so. To swap the character, replace that one file.
Expect to adjust `modelScale`, `modelYaw` and
`modelLift` in `config.js`, and watch the console — it prints which animation
clips it matched to which state.

It wants clips whose names contain *crouch idle*, *crawl* (or *crouch walk*),
*run* and *fall*; matching is loose and case-insensitive, best guess first. A rig
with only one locomotion clip gets it for both walking and running and nothing
breaks — the stride rate still tracks your ground speed either way, which is the
part that stops the feet skating. If you swap the `.glb`, re-measure
`walkClipSpeed` and `runClipSpeed` (`scratchpad/clipspeed.mjs`): they are the
ground speeds those clips were authored at, and everything about the footfall
hangs off them.

**The stance is a bone mask.** The clips only drive the legs and hips. After
the mixer runs, everything from the spine up is laid back to the standing
clip's first frame (`_holdUpper` in `player.js`; captured once at load by
`upperHold` in `model.js`), with the spine held in the body's frame so the
chest does not ride the run clip's hip swing. On top of that, `_shoulder`
shoulders the gun and measures the barrel back onto the aim, the left arm
reaches the gun's `support` point by two-bone IK (`_support`), and the pistol
is pushed out to a two-handed stance at arm's length (`_pistol`). So the gun is
always up and on the aim — standing, crawling, running and in flight — and the
arms never swing with the stride. A rig whose spine does not hang straight off
the hips gets no mask and falls back to the clips. Dials: `aim*`,
`supportReach`, `pistolReach`.

Two more steps stop it looking hunched (2026-11-16: "like he's looking at the
ground"). Before the gun goes up, `_standTall` draws the spine back out of the
Idle clip's stoop (`standTall`, 6 degrees; the barrel is re-measured after, so
the aim is untouched). Last of all, `_gaze` measures the head's pitch against
the aim and takes it out at the neck and head, leaving `headWeld` degrees of
cheek-on-the-stock, so the eyes run down the line of fire. Spine lean went
from 10.6 to 7.4 degrees standing, and the head from looking at the floor to
8 degrees under the aim.

Where to get one:

- **[Mixamo](https://www.mixamo.com)** — free, Adobe. Rigged characters plus
  2,000+ mocap animations, which is the part that's actually hard to make.
  Start here. Caveat: Adobe stopped developing it years ago and the backend
  [briefly broke for everyone in June 2025](https://sorceress.games/blog/mixamo-alternative-auto-rig-3d-characters-in-the-browser),
  so don't build a pipeline that depends on it staying up.
- **[ORICUT Low-Poly Astronaut 001–004](https://oricutstudios.itch.io/low-poly-astronaut-001-004-rigged-animated-unrigged)**
  — $14.99 on itch.io, four rigged characters, ships `.gltf`. Best paid match
  at your budget.
- **[Studio Ochi Low Poly Astronauts](https://studioochi.com/producto/3d-low-poly-astronauts-animated-rigged/)**
  — rigged and animated, exports GLB directly.
- **[Sketchfab](https://sketchfab.com/3d-models/astronauts-low-low-poly-style-rigged-characters-dea5d2d391ff43f29fcfc2197dba68ac)**
  — ~2k-triangle rigged astronauts, Unity-humanoid skeleton.

The practical combination is a bought mesh with Mixamo animations retargeted
onto it. A loose `.glb` needs no build step here — three.js loads it directly.

With no file there, the probe leaves one 404 in the console on every load.
That's the probe, not a fault. The block figure is the fallback only: it is
hidden while the rig loads and shown again only if the rig cannot load (it
used to stand on the rock for the first moments of every load and then pop
into the soldier).

### The rig that's in there now — licence unchecked

`assets/player.glb` is three.js's own **Soldier.glb**: Mixamo's *Vanguard by
T. Choonyung*, clips `Idle` / `Run` / `TPose` / `Walk`, 2.1 MB. It matches
20/20 rig joints and holds the gun, so the model path above is no longer
theoretical.

**Its licence has not been checked for public distribution.** three.js is MIT;
the models under `examples/models` carry their own terms, and Mixamo's cover
using a character in a project rather than redistributing the raw asset.
Nobody has read either. That is fine on localhost and an open question the
moment this is served from a domain — it is also 78% of the download. Left in
place deliberately: deciding it isn't a code change.

## How the movement works

```
   attached ──┐                      point + SPACE
   (crawl)    │                            │
              ├── over the horizon? ───────┤
              │        yes                 │ no
              ▼                            ▼
          approach ──── edge cleared ──► crouch ──► flying
       (auto-crawls)                                  │
              ▲                                       │
              └──────── sweep hits a surface ─────────┘
                        (you keep your heading)
```

**Attached.** Your up *is* the surface normal. Crawling moves you in the
tangent plane, then you get re-seated on the surface. On a rock that is a
projection, not a ray: nearest point on the hull, stand off by `playerRadius`.
Rays are discontinuous across an edge — down-the-old-normal and a fallback
aimed at the rock's centre find different faces, metres apart — and that was
the crawl's worst defect. Projection onto a convex body is continuous, and
because it is 1-Lipschitz a crawl frame can never move you further than the
step you asked for.

The room's walls are seated the same way, as one surface seen from inside
(`World._seatInRoom`, 2026-10-23): find the nearest point that is
`playerRadius + seamFillet` clear of every wall, then stand off back toward
the body. On a flat wall that is the plain seat. Over a convex rim it rolls you
on a `playerRadius` arc, like a star's edge; in a concave seam it swings you
round a `seamFillet` (0.9 m) arc instead of stepping your up through 90 degrees
at once, which through `surfaceSmooth` was about 225 °/s of camera you did not
ask for. Crossing every edge of Corner at 1/60, hands off: 85 °/s peak camera
in a seam, 62 over a rim, worst frame 1.4 degrees, where a star's edge is 75-90.
The wall under you changes as you cross, and `player.host` follows it. It used
to be a straight-down ray against the one wall mesh, which missed past its
edge and stopped you dead at every seam and rim.

**Flying.** Velocity is set once at launch and never changes. Body rotation is
applied in *body space*, which is what makes it true 6DOF with no gimbal lock
and no world up sneaking back in. Your legs tuck forward so they face wherever
you're pointed. That tuck is posed procedurally across 16 joints after the
animation mixer runs — apply it before the mixer and it silently does nothing.

**Landing.** However you were tumbling is the heading you land with. That's
deliberate: how you arrive is a skill, not a reset.

What does not survive the landing is the wait. You arrive about 90 degrees off
the face, and the body rolls onto it on a clock, `landSettle` (0.3 s,
smoothstep), not on `surfaceSmooth`. The camera levels on the same clock,
stretched only so far as keeps its roll under 540 °/s. Over 20 scripted
landings a map, settled (camera under 10 °/s, body within 2 degrees) went from
2.3 s median to 0.38, p90 from 3.3 to 0.55; the aim does not move. Measure it
with `tools/land.mjs`.

## The two things that make it survivable

**Aim does not ride on the body.** `player.aimDir` is a world-space vector the
mouse steers directly. Crossing an edge rolls your *up* onto the new face, so
the horizon banks — but the aim vector is untouched, so a shot you had lined up
is still lined up on the far side of the edge. Measured: zero drift across 24
edges, hands off the mouse. Everything about the camera follows from this, and
breaking it would break the game.

**The body rolls onto a new face gradually.** A face normal changes in one step
at an edge — up to 71 degrees in a single frame. `surfaceSmooth` spreads that
over a fraction of a second. Physics keeps using the exact normal throughout;
only what you look through is lagged. Edges only: a landing has its own dial
(above), so moving this one changes crawling and nothing else.

Seating the body against the hull rather than raycasting it took a bite out of
that on its own: within `playerRadius` of an edge the nearest feature is the
edge itself, so the seat normal swings round the corner on an arc instead of
flipping. The worst single frame over the route below fell from 63 to 18
degrees. The dial still matters — the table was measured with the old probe.

Worst 50 ms burst of camera rotation over one fixed 46 m route across the
sharpest rock in the field, 19 edges, sampled inside the render loop:

| `surfaceSmooth` | camera rate |
|---|---|
| off | 387 °/s |
| 9 | 157 °/s |
| 6 | 127 °/s |
| 4 | 100 °/s |
| **2.5** (default) | **72 °/s** |
| 1.5 | 49 °/s |

Involuntary rotation past roughly 90–120 °/s is where people start to complain.
The cost of going lower is a body that visibly lags the surface it's on. The
slider is first in the tuning panel.

One more thing had to be right for that to hold: the camera's roll is **carried**,
not recomputed. Deriving "up" from the body each frame looks equivalent and
isn't — it has a singularity wherever your aim lines up with the surface
normal, which is exactly what crossing an edge walks into, and the view snaps
over. See `src/camera.js`.

The crawl heading is carried too, and for the same reason. Which way W goes
used to be the aim projected onto the surface, recomputed every frame; look up
your own normal and that projection is shorter than the normal's own wobble, so
its direction is noise. It reversed between frames and the body walked one step
out and one step back until a hand on the mouse brought the crosshair down. It
is now a vector turned by whatever rotation the surface just made, steered by
the aim only as far as the aim is worth trusting. See `_settleHeading` in
`src/player.js`.

## Deliberately absent

The gate mode, a scope overlay or viewmodel, anti-cheat, a friendly-fire
toggle or picking your own side. The gates are scenery and spawn anchors —
nothing else is wired to them. `BACKLOG.md` has what's decided
and why; `POLISH.md` is the working queue, including which wrong diagnoses have
already been ruled out with measurements so nobody re-chases them.

## Deploying

**Rooms need the Worker.** Pages cannot host a Durable Object, so the game is
now one Worker (`wrangler.jsonc`) that serves the static files from the repo
root — minus everything `.assetsignore` keeps private: docs, tools, the
server's own source, `node_modules` — and runs the rooms. `wrangler`'s
"Read N files" line counts the ignored files too; it is not uploading them.

```sh
npx wrangler login     # once, by hand
npm run deploy         # → https://rattleboom.com
```

A tab still open from before a deploy is turned away from rooms rather than
let in to build its own arena: `hello` carries `PROTOCOL` (`src/net.js`, which
the Worker imports), and any other number, or none, gets "a new version is
out, reload the page". Bump it whenever a room would build differently.

Live at **https://rattleboom.com** (and `www.`) since 2026-10-09, as custom
domains on this Worker: Cloudflare made the DNS records on the first deploy
and the domain belongs to the Worker outright. The domain is registered
through Cloudflare on the same account.

It was at `afterschoolgames.club/rattle-boom/` from 2026-10-06 and left on
2026-10-09 with a clean break, no redirect: that domain is a site with a
children's game on it, and this is a shooter with gore in it. Its card came off
that front door (the `asgc` repo) the same day.

The room socket is resolved relative to the page (`src/net.js`), so the game
still runs from any directory. Room links are made from whatever URL the page
is on, so invites work wherever it is served. `workers_dev` is off: one address
to send people to. A brand new custom domain takes a few minutes to answer
everywhere: Cloudflare's own nameservers serve it at once, but a resolver that
already looked it up and got "no such name" holds that until its TTL runs out.

### The old Pages deploy (solo only)

Cloudflare Pages. No build step — the deployable output is `index.html`, `src`,
`assets` and `vendor`. **`wrangler login` first**; it opens a browser and it is
yours to do, nothing here can do it for you.

Currently live at **https://battleroom.pages.dev** (the project predates the
rename to Rattle Boom; Pages projects cannot be renamed, so matching the name
means a new project and letting that link die).

```sh
npx wrangler login                                  # once, by hand
mkdir -p dist && cp -R index.html src assets vendor dist/
npx wrangler pages deploy dist --project-name=battleroom
```

Stage into `dist/` rather than deploying `.` — otherwise `POLISH.md`,
`BACKLOG.md` and `tools/` go public with it.

**Wrangler gotcha:** 4.142 delegates `pages` commands to Workers, and the
delegated path fails on a plain folder of assets. Creating a Pages project needs
`--force` to reach the real Pages backend. Deploys to an existing project are
fine without it.

### The trailing slash

A static host serves this page at both `/battleroom/` **and** `/battleroom`. At
the second one the browser has no idea `battleroom` is a directory, so it
resolves every relative URL against the *parent*: `src/main.js` becomes
`/src/main.js`, `assets/player.glb` becomes `/assets/player.glb`. Most of those
404s are loud. The one that isn't is the model — `attachModel` catches a failed
load by design and falls back to the block figure — so the game comes up
looking fine and you've simply lost the character. That's the one worth knowing.

Two fixes, both needed:

- **`index.html` pins a `<base>`** from a head script, when `location.pathname`
  ends in neither `/` nor `.html` — which is exactly the no-slash case and
  nothing else. Everything parsed after it resolves right, the import map
  included. Sniffed rather than hardcoded to `/battleroom/`, so the localhost
  root still works.
- **`src/model.js` resolves the `.glb` from `import.meta.url`.** The `<base>`
  covers it too, but a module that knows where it was loaded from doesn't need
  the page to be right.

One trap inside the first: the entry module is *injected* at the end of
`<body>` instead of being written as `<script type="module" src=…>`, because
the preload scanner resolves a markup `src` against the base as it stood when
it scanned — before ours existed. The real load used the fixed base and the
game booted, but every no-slash hit also left a dead `404 /src/main.js` behind.

Verified headless at `/`, `/battleroom/` and `/battleroom`: rigged soldier in
all three, `[model] … loaded` in the console, no failed requests.

### What's in `vendor/`

three r169 verbatim, from `npm pack three@0.169.0` — the same version the
jsdelivr import map used to name, so nothing about the game changed. The build,
its MIT `LICENSE`, and `addons/`: the 12 files that are the relative-import
closure of the five addons this game imports, not the whole ~5 MB
`examples/jsm` tree of loaders nobody calls. `REVISION` at the top of
`three.module.js` is the version of record; to bump, re-pack and recopy.

### First-draw freezes

Every material the room has not drawn yet compiles on the frame it first
appears, and on a Mac (Chrome's WebGL runs on Metal) that frame freezes for
100-500 ms; Metal also builds a pipeline the first time a program is drawn
with a given blend and target, which compiling ahead does not do. The
textured guns and the side colours roughly doubled the materials, and play
started to stutter (2026-11-17). So whenever a body finishes dressing (rig,
guns, side: `bodyReady` in `model.js`), `main.js` uploads every texture,
compiles the whole scene off the frame (`compileAsync`), and draws a copy of
that kind of body once, off screen, with every gun out, plus its corpse
(`fx.warm`, held so the programs are never freed). Compiled against the
composer's buffer, not the canvas: against the canvas every program came
out sRGB and tone-mapped, a near miss for all of them. Your lamp stays in the
scene and goes dark while you are dead, because a light leaving the room
changes the light count and rebuilds every lit shader.

Measured headless on an M2 Max, 8 bots fighting for 45 s: before, 3-6 frames
over 33 ms, the worst 534 ms, and the geometry count climbing from 59 to 236;
after, one frame over 33 ms at about 100-230 ms, geometry flat at about 85.

### Size

3.7 MB on disk, ~1.7 MB over the wire once Cloudflare compresses it.

| | raw | gzipped |
|---|---|---|
| `assets/player.glb` | 2.1 MB | 1.34 MB |
| `vendor/three/three.module.js` | 1.2 MB | 258 KB |
| `vendor/three/addons/` | 216 KB | 35 KB |
| `assets/guns/` (3 models) | 2.9 MB | 2.9 MB |
| `src/` | 184 KB | 53 KB |

Nothing silly, but two things to know. The character is **78% of the download**
and barely compresses — a GLB is already binary. Draco or meshopt would take a
real bite out of it if that ever matters, though it's also the file with the
licence question on it. And three ships unminified here: `three.module.min.js`
out of the same tarball is 687 KB / ~170 KB gzipped. That's 88 KB saved against
a 1.34 MB model, paid for in unreadable stack traces in a project that is
debugged from the console. Left readable on purpose.

## Dev handle

`window.BR` exposes `{ player, world, camera, scene, renderer, input, CFG }`
and `BR.dt()` from the browser console. `BR.world.seedText` is the room you are
standing in.

The sim only steps once you are in (see The start screen), and a headless
browser has no pointer lock: a test clicks through to the loadout, clicks a
card, then goes in with `BR.input.locked = true`, which is also what
`input.held()` reads. `BR.started()` says whether the first
spawn has happened, `BR.wantClass()` what the next one will be.
