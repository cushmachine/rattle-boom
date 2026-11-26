# Backlog

Open questions, wishes and known bugs. The framing question is **does free
orientation feel good** — nothing else is worth building until that's answered.

## Next up (pinned 2026-10-06)

- ~~**Right-click first-person zoom.**~~ Done 2026-10-06, to Charles's
  clarified spec: a magnified first-person view (1.75x AR, 4x sniper after the first playtest halved 3.5x / 8x), no scope
  and no viewmodel. See "The crosshair" in README.md.
- ~~**Fix the jump landing indicator.**~~ Removed instead, along with the
  orange rangefinder: one fixed CS-style crosshair in the screen centre that
  shots converge on and jumps go to. Playtest whether jumping without a ring on
  the rock still works; the centre dot lighting is the only "you can jump
  there" cue left.

- ~~**Retire empty rooms.**~~ Done 2026-10-07: an hour after the last person leaves, the room's storage is wiped (`alarm()` in server/worker.js; `RETIRE_MS` overrides the hour for tests). Original note, pinned 2026-10-06: What happens today
  (`server/worker.js`): when the last human leaves, the room drops its bots,
  scores and round and stops running. With WebSocket hibernation an empty
  Durable Object is evicted from memory and bills no compute, so nothing is
  *running*. But its storage is never deleted: five small keys (`seed`, `bots`,
  `scores`, `round`, `nextId`, a few hundred bytes) stay forever for every room
  code anyone has ever opened. Harmless at playtest scale, an unbounded pile in
  principle. Fix: when the last human leaves, set an alarm for about an hour,
  and in `alarm()`, if the room is still empty, `ctx.storage.deleteAll()`
  (which also clears the alarm). The alarm is already used for the 8 s
  intermission, so it needs to know which job it is doing: store a `retireAt`,
  or check `_humans()` first. Rejoining an old link after that gets a fresh
  room with a new seed, which is fine.

- ~~**Every obstacle a cube, at random alignments.**~~ Done 2026-10-23. Every
  star on every map is a cube (`cubeGeometry` in src/world.js; the clipped-rock
  generator is gone). Blocks keeps them lined up, every other map has
  `rockTilt` and turns each one to a uniformly random orientation off
  `world.rng`, baked into the vertices. Turned cubes are placed by bounding
  spheres of half-side * sqrt 3, Corner's at least 3 m off its arm walls by the
  same reach. Sizes are the old rock radii * 0.55 (a rock held 1.29 r^3 of stone,
  the cube holds 1.33 r^3, and its corner reaches 0.95 r, so the same gaps):
  Compact 4-12 m, Big Star 4-8 m with a 20 m centre and 10-13 m big ones,
  Corner unchanged at 7-11 m. Crawling a turned cube measures the same as a
  Blocks one (worst 50 ms 92-94 deg/s, Blocks 92; no stalls). PROTOCOL 3, since
  every non-Blocks seed builds another room. See "Maps" in README.md.
  Original note, pinned 2026-10-09: Blocks
  showed cubes crawl far better than clipped rocks (big flat faces, no
  vertices to snag on, the aim stops jumping), so try cubes on every map,
  rotated at random rather than lined up with the walls. Notes:
  `projectOnHull` treats the mesh's position as its whole transform
  ("rotation is baked in"), so a rotation has to be applied to the cube's
  vertices before `polysGeometry`, not set on the mesh. The placement test can
  no longer be the axis-aligned box check Blocks uses: fall back to bounding
  spheres (`r * sqrt 3`) or do a proper oriented-box test. Probably a
  `rockShape: 'cube'` plus a `rockTilt: true` per map, so Blocks can stay
  aligned if that turns out to read better.

- ~~**Teams.**~~ Done 2026-10-23. A room is opened in DEATHMATCH or TEAM
  (picked beside the map, kept with the room like the map and seed). Team:
  CYAN and AMBER, a side per body on the roster, humans to the side with fewer
  humans and never moved, bots to the smaller side and moved to keep it within
  one; tags and halos in the side's colour, friendlies always shown; friendly
  fire off, no toggle; the score per side, first to 25 (was 50); each side spawns near
  its own gate. Solo Team is CYAN at the cyan gate against the drones. See
  "Multiplayer" in README.md. Original note, pinned 2026-10-09: Two sides
  instead of everyone for themselves: a team per body on the roster
  (server/worker.js), a colour on the tag and halo (friendlies always
  labelled, even under tagReveal), no friendly fire (or a toggle), bots
  picking the smaller side, and the score per team. The natural home for the
  gates later.

- ~~**Game timers.**~~ Done 2026-10-23. Charles decided it: five-minute
  rounds, no kill limit, the most kills win (a side's total in Team), a level
  top is a DRAW. The room owns the clock (`ROUND_SECONDS`), sends the end time
  with the welcome and every round, and its one alarm now ends rounds as well
  as intermissions and retirement. HUD countdown top middle, loud in the last
  30 s; VICTORY / DEFEAT / DRAW banner per player. The host can also END
  ROUND or SWITCH NOW from the in-game menu. See "Timed rounds" in README.md.
  Original note, pinned 2026-10-09: rounds end on a clock as well as (or
  instead of) the 25-kill limit: a timer the server owns and sends with the
  round, shown on the HUD, and the round's alarm ending it.

- **Kill scoreboard.** Pinned 2026-10-09. Partly covered 2026-10-23: the
  round clock is on screen all round, the team totals were already in the
  HUD's score line, and every round now ends (on time) in a VICTORY / DEFEAT /
  DRAW banner with the final board, so the end of a round is no longer
  something nobody sees. Still open: the leader's score in a deathmatch, and
  a proper end-of-round board. TAB already shows kills and deaths
  per player (`_drawBoard` in match.js) and the round-over banner shows it at
  the end, but nothing on screen during play says who is winning. A small
  always-on score (your kills, the leader's, the limit or the clock; the team
  totals once there are teams), and a proper end-of-round board.
  Discoverability is the real problem: Charles had not noticed that TAB works
  or that a round-over banner exists. TAB is only mentioned in the key help,
  and the banner needs someone to reach 25 kills, which nobody does against the
  current bots. An on-screen score and a clock would make both visible.

- ~~**Classes: Assault and Marksman.**~~ Done 2026-10-23. Assault carries
  the AR, Marksman the sniper, both the pistol on 2 (34 a drone, 25 a player,
  4.5/s, locks in 8). Picked on the start screen and in a room's lobby,
  carried in `hello` and on the roster, applied at your next spawn in a room;
  bots flip a coin for theirs and a Marksman bot draws the pistol inside 30 m.
  The HUD weapon caption became a two-slot strip with the held gun lit, and
  snapshots now send `w` as an index into `WEAPON_NAMES`. See "Shooting and
  being shot" in README.md. Original note, pinned 2026-10-08: Instead of every
  player carrying two powerful mains (AR and sniper), pick a class: Assault
  carries the AR, Marksman the sniper, and both get a pistol as a backup.
  Touches: `makeWeapons()` in combat.js (one main plus the pistol), a class pick
  in the lobby (carried in `hello` and on the roster), the HUD weapon readout,
  bots picking a class each, and a pistol model in guns.js. The 1/2/wheel swap
  becomes main/pistol.

## Decided

- **Third person**, not first. Seeing your own body is the stable reference
  that keeps free orientation from being nauseating.
- **Normal regenerating health.** Hit anywhere, you take damage; stop taking
  damage for a beat and it recharges. Reversed 2026-09-28 — this replaces the
  earlier "leg armor is the only health pool" call, which made the curl-up
  shield posture *be* the health bar. That was a neater idea and a worse game:
  it made every fight about one body part.

  Knock-on: the flight tuck is now a *look*, not a mechanic. Keep it — it is
  the book's signature image and it reads well in the chase camera — but it no
  longer earns priority on gameplay grounds.

- **No flash-freeze in V1.** Head/chest = kill, limbs = impairment is the
  eventual shape, but it's additive. KISS first.
- **No drifting bodies as cover in V1.** Good mechanic, not a simple one.
- **No recoil-as-thrust.** Lasers don't push back.
- **Timed deathmatch first.** The gate-based mode ("get X players through the
  enemy gate") is the interesting one, but it's roadmap.
- **Jumps are for gaps; crawling is for rocks.** A straight line to anywhere
  else on your own convex star passes through it, so the two verbs don't
  overlap. Falls out of the geometry rather than being a rule.

## Open — decide after flying it

- **Class passives** (2026-11-26): QUIET (Marksman), SPOTTER (Assault), LUNGE
  (Breacher); README, Passives. Shipped straight to production on Charles's word
  ("lets buid it and ship it"), checked by bot matches but not yet played.
  Bots only, two of each class, four 4-minute matches on BLOCKS and LANE
  (`tools/class-sim.mjs`), kills per death before -> after: Marksman 0.69 ->
  1.00, Assault 1.23 -> 1.28, Breacher 1.12 -> 0.74. The Breacher's drop is
  QUIET's doing, not LUNGE's (with lungeBoost 1 it was no better): bots no
  longer turn on a sniper's shot, and hunting snipers is the Breacher's job.
  SPOTTER does not show in these numbers: bots do not use it. To decide once
  played: whether QUIET is too strong, SPOTTER's 4 s and whether it is worth
  having in a Deathmatch where it lights only your own screen, LUNGE's 1.25x.
- ~~**Shotgun / Breacher.**~~ Kept 2026-11-25 ("feels good to me now ... played
  some assault for contrast and they feel pretty equal"). A tap let go inside the
  0.9 s cooldown is still dropped: left as is, 2026-11-25. Its model is LesikStory's
  SCi-Fi Shotgun since 2026-11-26 (assets/guns/SOURCES.md). History: Charles, 2026-11-24:
  "sort of the anti-sniper: pretty much useless at long range, devastating to
  upper body at close range (1hk at some distance), slowish rate of fire". To
  decide once played: the one-hit distance, whether bots with it are fair, the class name, and a real
  model (it is a primitive today; Charles likes it). Playtest 1 (2026-11-25):
  sound and model great; hip hold, so shouldered (`_brace`); circle and spread
  down 30%; range and damage doubled, because point-blank clips did not kill.
  Half of that was an aiming bug on every gun (README, Shooting). Two of each
  class, seven minutes of bots a map: Breachers took 45 to 53 kills a map on the
  tight ones against 17 to 36 for the others, and tied on LANE. Playtest 2 (2026-11-25):
  a bit op past 20 m, so full damage to 12 m and nothing past 46 (was 22 and
  64); one blast a pull, no holding.

- **Stance.** Full prone was tried and cut — it puts your own boot soles in the
  middle of the screen. Now a `stance` slider, 0 upright to 1 prone, defaulting
  to 0.35 (a crouch). Where it should actually sit is a feel call, and it
  interacts with the first-person question below: a lower stance blocks more of
  the lower screen, a higher one blocks more of the horizon.

- **First person vs third. Resolved: third person everywhere.** I argued for
  auto-switching to first person while attached. Charles' counter kills it:
  without a third-person view you can't tell how much of your body is sticking
  out past cover, and in a game whose whole defensive skill is presenting your
  legs to the threat, that's the one thing you must be able to read. So third
  stays in both states. The blocking problem is still real — the levers are the
  `camShoulder` slider (in the panel, defaults to 0; try ~1.2) and a right-click
  ADS that drops to first person only while held. ADS is not built yet.

- **`surfaceSmooth`.** Crossing an edge snaps the face normal by up to 71
  degrees in a single frame. `surfaceSmooth` rolls the *body* onto the new face
  over a fraction of a second instead. Measured over one fixed 46 m route,
  19 edges, sampled inside the render loop: off = 387 deg/s, 9 = 157, 6 = 127,
  4 = 100, **2.5 (default) = 72**, 1.5 = 49. Past roughly 90-120 deg/s is where
  people complain, so the default has headroom. Going lower costs a body that
  visibly lags the surface. Open question is whether 2.5 is *too* lazy in the
  hand — it's a slider. Landings no longer go through it (2026-10-23): they
  settle on `landSettle`, 0.3 s, so this dial is edges only.

- **Flight time.** A 115 m gap at 34 m/s is 3.4 seconds of no control. Charles'
  read is that it's tense, not dead — you're scanning, and you can shoot people
  who think they have cover. Verify by flying it. If it *is* dead time, the
  levers are a denser field, a faster jump, or a weak mid-flight nudge.
- **Gate placement.** The room is now a 264 m cube with a gate on each of two
  opposite walls. They're scenery — nothing is wired to them. Whether they're
  at the right scale and distance is a question for once a mode exists.
- **Aiming while tumbling.** Untested — there's no weapon yet. Likely needs
  some stabilisation assist or it'll be miserable.
- **Bounce vs stick.** Currently you always stick. Newton says a body hitting
  rock at 34 m/s bounces. Sticking is cleaner; revisit if landings feel cheap.

## Known gaps

- Aim uses whatever the camera's crosshair finds first, so a target can pop
  between rocks as the camera settles. Fine at rest, twitchy while the camera
  is still converging after a landing.
- No fixed timestep. Physics is straight-line so it's stable, but anything
  added later that integrates forces will want one.
- Stars must stay **convex** — the crawl seats the body by projecting onto the
  hull, and both the nearest-point search and the "am I inside" test assume it.
  A concave star would break crawling.

## Later

- **A real character model.** The block figure is a placeholder and looks it.
  Drop a rigged `.glb` at `assets/player.glb` and `src/model.js` takes over —
  see the README for sources. That path is written but **untested**, because no
  model exists yet; expect to fiddle with `modelScale`, `modelYaw` and
  `modelLift`, and the console prints which clips it matched.
- **Targets are drifting drones that don't fight back.** Enough to test whether
  shooting at any angle feels right; not enough to test cover, flanking, or
  whether the leg-shield actually works. Those need something that shoots.

- ~~**Crawl round room seams.**~~ Done 2026-10-23, on every map: Charles
  played Corner and read "the edge blocks your movement" as a bug. The walls
  are seated as one surface from inside (`World._seatInRoom`): the nearest
  point `playerRadius + seamFillet` clear of every wall, then back toward the
  body. Rims roll on a `playerRadius` arc like a star's edge; seams swing round
  a 0.9 m fillet, which is the position-driven blend the 225 °/s step wanted.
  Crossing every edge of Corner hands off: 85 °/s peak camera in a seam, 62
  over a rim, worst frame 1.4 degrees, aim drift 0; Blocks' seams 55. Two
  ways of finding that point were tried and dropped, both pushing off one wall
  after another: nearest first hopped 0.2 m at the 12 saddles where an arm's
  seam runs out at its mouth, and one fixed order bumped 0.4 m at every join
  between two quads of one flat wall. It searches the creases instead.
  `resolveAim`'s round-the-corner rule went with it, and bots stopped stalling
  at rims. Original note: a concave crawl-over is a 90° contact-normal step
  that needs a fillet; the convex wrap round a rim needs a hull-like
  projection of the solid outside the room.

- Lasers + leg armor + death/respawn
- Flash-freeze: head/chest kill, limbs impair
- Frozen bodies as pushable cover
- Gate mode

## Raised 2026-10-02, from playtesting

Not started. Notes on where each one lives, so whoever picks it up starts warm.

- **Subtle footsteps.** Crawling and running are silent. Drive them off the
  stride, not a timer: `player.crawlPhase` already advances with real ground
  covered, and the Run/Walk clips have a cadence, so a step sound on each
  half-cycle stays in sync when the clip timescale changes. Quiet, low, a soft
  boot on metal/rock; a pool of 4–6 recordings with tiny variation is the one
  place variation is wanted (feet are never identical). Remote players and
  bots should step too, panned, much quieter — footsteps are information.

- ~~**Right-click: first-person zoom (ADS).**~~ Done 2026-10-06 (no viewmodel, by choice). Original note: Hold RMB to drop into first person
  down the barrel; release to go back. Was POLISH.md #10; third person stays
  the default (decided in this file). Requirements from the playtest: the gun
  is VISIBLE in first person, looks good, and is FIXED in the view — no bob,
  no sway, no drift. That means a viewmodel: the active gun from `src/guns.js`
  drawn in camera space (child of the camera, its own render pass or a
  depth-cleared layer so it never clips into rock), not the body's gun seen
  through the eyes. Also: hide/fade the body, narrower fov (more so on the
  sniper — a scope zoom), lower mouse sensitivity while held, and the shot
  still cast from the body along aimDir (the aim-drift invariant holds).

- **Maps.** Today there is one arena: a 264 m cube with two gates and a seeded
  scatter of rocks, and you can see most of it from anywhere. Make the arena a
  choice of map, picked when a room is created and carried with the room like
  the seed (`world.js` builds from it; a room's `welcome` sends it). Each map
  keeps the hard rules: every rock convex (crawl requirement), and built from
  `world.rng` so a seed still names one layout. The list so far:
  - ~~**Compact.**~~ Built 2026-10-08, the first map besides the original
    (then **Classic**, retired 2026-10-23): the same cube at half the side (132 m), 18 smaller
    rocks, tighter gaps. The plumbing is in: `src/maps.js`, a picker on the
    start screen, and the room keeps the map its first player chose, like the
    seed. New maps are an entry in `MAPS` plus whatever `world.js` needs.
  - ~~**Tight.**~~ Tried and dropped 2026-10-08: an 88 m cube of 22 small
    rocks (radius 3-8). "Terrible": the body snagged on vertices, and it
    changed surface so often the aim kept jumping. Small rocks are the
    problem, not small rooms.
  - ~~**Blocks.**~~ Built 2026-10-08 in its place, "3D Iceworld": 14
    axis-aligned cubes 8-16 m across in a 116 m room (`rockShape: 'cube'`).
    Measured: 72 m of crawling over cubes with no stalls and no abrupt face
    changes (edges are rolled over on an arc), against 4 abrupt changes on
    the rocks. The default.
  - ~~**Big rock.**~~ Built 2026-10-23 as **Big Star**: Compact's 132 m room,
    one rock of radius 18 dead centre between the gates and 2-4 of 9-12 round
    it, field rocks capped at 7 so the big ones read as big. Placed first from
    the build stream, so a seed still names one arena. Original note: the
    current room plus a large star dead centre between the two gates and 2–4
    more large ones spread out, so there is cover to fight round and the room
    cannot be read in one glance.
  - ~~**Classic.**~~ Retired 2026-10-23, Big Star in its place in the picker.
    `classic` is an alias for `bigstar` in `src/maps.js`, so old links, a
    saved choice and rooms the server opened as `classic` (its default) all
    fall back to Big Star rather than erroring.
  - ~~**Dog-leg room.**~~ Built 2026-10-23 as **Corner**: three arms, along
    +X, +Y and +Z, off a junction, gates at the ends of two, the third open.
    A room is now a union of boxes and the walls are its boundary, one flat
    mesh per plane, so the cube maps run the same code (pixel- and
    drone-path-identical to before). The convex-or-not question was answered
    by not crawling round seams at all: every seam and rim stopped a crawl, as
    the cube's edges always had, and changing walls was a jump (crawling over
    them came later the same day, see Later). Measured: 600
    of 600 deep point pairs in different arms blocked by a wall; the deepest
    two arms see into each other is 22 m past the mouth. Original note: a room
    that bends, so the two ends cannot see each other and a fight has to come
    round the corner.
  - **AWP.** Pinned for later 2026-10-23. A sniper's map, after CS's
    awp_map: long stars laid along the walls as perches, and a few scattered
    pieces of cover through the middle for the brave who want to storm the
    enemy gate. Wants the Marksman class and the gates at opposite ends.

- ~~**Thruster: stronger again, and unlimited while airborne.**~~ Done 2026-10-07: no fuel, thrust 2.5 (4.6 m of steer in 2 s, measured), louder hiss, a cyan plume opposite the push, and the HUD bar is now a burner light. Original note: At 0.8 it is
  still subtle enough to doubt it works. Drop the fuel budget entirely —
  thrust for as long as you are in the air — and raise `thrust` until it is
  plainly felt. Two things to weigh when doing it: unlimited burn integrates,
  so a long crossing can be steered a long way (the reason the budget
  existed — see config.js and POLISH.md #19); and the HUD thrust bar becomes
  meaningless, so remove it or turn it into a "burning" indicator. A visible
  jet on the wrist and a louder hiss would answer "is it working?" outright.

- **The light under the player is too bright.** The lamp that travels with the
  body (`lamp` in main.js: PointLight, intensity 12, range 20) blows the rock
  under you out to white on close faces — see the 2026-10-02 screenshot. Cut
  the intensity, shorten the range, and/or lift it further off the surface.
  Its job is only that you never lose yourself against a dark face.

- ~~**A normal crosshair.**~~ Done 2026-10-06 (see Next up). Original note: Replace the orange ring-and-ticks jump marker with a
  plain crosshair. The jump target still has to be readable somehow — the
  marker is what tells you whether SPACE lands you somewhere — so either keep
  a much quieter cue for it (a small dot on the surface, or tinting the
  crosshair) or decide the trace line alone is enough. See "Reading the
  marker" in README.md for what it currently means.

## Raised 2026-09-30, second pass

Done the same day, listed so the next pass knows they were asked for:

- ~~Drones shouldn't respawn.~~ The ask was the opposite of how it first read:
  a constant trickle of replacements made kills feel like nothing. Dead drones
  now stay dead; clearing all ten puts up RANGE CLEAR, and R warps a new wave
  in 45–120 m round you with an audible grow-in.
- ~~Hit indicator on the crosshair.~~ An X that snaps out on every connecting
  round, red and bigger on a kill, with its own tick.
- ~~Tune AR damage and cool-off.~~ Halo-style: 4 rounds a drone, 10/s, no
  shedding while firing, vents after 0.3 s, a locked gun vents 1.8x faster.
  22 rounds held to lock, ~1 s lockout. Separate damage against players (7 a
  round) — see the overheat and PvP blocks in config.js. Feel call; the
  sliders are all in the panel.
- ~~Halo 1-esque sniper model.~~ `src/guns.js`, procedural: bullpup body,
  long barrel with a slotted brake, two-bell scope. The AR got an MA5B-ish
  silhouette too so the two read apart. The sniper's stock pokes back past the
  shoulder in the carry pose.
- ~~Very satisfying sound.~~ Every gun and hit sound rebuilt in audio.js, plus
  hit markers, warp-in, frags, your own death, and other players' guns in 3D.
- ~~Multiplayer rooms, up to 8, humans or AI.~~ See README.md, Multiplayer.

## Multiplayer — rooms you invite friends to (built 2026-09-30)

What shipped: free-for-all deathmatch rooms of up to eight, humans and bots,
first to 25. Host-authoritative as planned below, and shooter-authoritative on
hits. Still open:

- **The gate mode.** Teams exist (2026-10-23) and spawn round their gates;
  a mode that is played AT the gates is the real work.
- **Lag.** Remote bodies are drawn 110 ms behind the newest snapshot, and the
  shooter decides hits against what IT saw. So at 150 ms ping you can be hit
  up to ~250 ms after reaching cover from your own point of view. Normal for
  favour-the-shooter; worth measuring before anyone calls it a bug.
- **No fixed timestep yet.** Bots run on the host's frame rate. Fine at 60 Hz,
  sloppy if a host tab is backgrounded — a hidden tab throttles its timers and
  its bots freeze for everyone. Host migration only happens when the host
  LEAVES, not when it stalls.
- **Drones are off in rooms** (add `&drones` to the URL to keep them). They are
  simulated per client, so each player would see a different ten.
- **Trust.** Any client can claim any hit. Fine among friends; the first thing
  to change if rooms go public.

### The original scoping, kept for the reasoning

Raised 2026-09-30. It was in the concept from the first conversation ("timed
deathmatch", "get X players through the enemy gate"), and it was then filed
under Later and allowed to influence nothing. Everything since has been built
single-player. That was a mistake in degree rather than in kind — feel-first was
right, and the movement genuinely did not need a network to answer its question
— but it kept being right long after it stopped being true, and the bill is
below.

### What the game's shape gives you for free

- **Ballistic flight is the cheapest thing there is to network.** A jump sets
  velocity once. "Launched from P at time T with velocity V" is enough for every
  other client to compute a four-second trajectory exactly, with no further
  traffic.
- **Bandwidth is a non-issue.** Eight players at 20 Hz is a few KB/s.
- **Hitscan is one message.** The sniper is "I fired this ray, I hit that".

### What it will actually cost

- ~~**The world is unseeded.**~~ **Done.** `src/rng.js` (mulberry32), a seed on
  `World`, `?seed=` in the URL, a box in the tuner panel. Build and play draw on
  separate streams so a respawn cannot change what a seed builds. Verified: the
  same seed gives identical rock positions, geometry and texture; a different one
  does not. The host now sends four bytes instead of a mesh.
- **The thruster undid the best property, and it was avoidable.** Before it, a
  trajectory was fully determined at launch. That advantage was written in this
  file from the start, and the thruster was still recommended and built without
  anyone weighing it. Keep the thruster — it is a better game — but know the
  trade was made blind.
- **No fixed timestep.** Already open; networked physics wants one.
- **Combat is a single-player singleton.** Health, respawn, scoring, drones and
  the HUD all assume exactly one player. This, not the transport, is where the
  time goes. Multiplayer is not a layer you add; it is a constraint you apply to
  everything already built.

### Shape to aim at

**Cloudflare Durable Objects**, one per match, WebSocket hibernation — the
project already lives on Cloudflare. "Spin up a server" becomes "click new game,
share a link", which is what people actually want; literal self-hosted binaries
and port forwarding are a worse experience and mostly a relic. ~$5/mo for the
Workers paid plan. WebRTC peer-to-peer is *more* work, not less, because it
still needs signalling.

**Host-authoritative, not server-authoritative.** Eight friends are not cheating
at your game, and it halves the work. Revisit only if it ever goes public.

Open question nobody has answered: the AR's bolt takes 0.4 s to cross 150 m, so
"did that hit" depends whose clock you ask. Needs a call on lag compensation
before the weapons feel fair. **Answered 2026-09-30: favour the shooter.** The
shooter's client flies its own rounds against what it sees and reports hits.

### The lesson worth keeping

Check a new feature against the constraints already written down in this file.
The thruster's cost was recorded here before the thruster existed.
