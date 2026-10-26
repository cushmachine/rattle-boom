# Polish queue

Working list for the improve-loop. One defect at a time, worst first. Move
finished items to **Done** with a one-line note on what the fix actually was.
Anything found along the way gets appended to **Open**.

The bar: it should look and feel epic. Not "the test passes".

## Open

1. **`_faceAlong` still derives its turn from the aim's own projection**, so
   auto-crawl kept the singularity the crawl just lost. Begin an approach with
   the crosshair near the normal and the angle it feeds back into `aimDir` is
   noise. It cannot stall the approach, which steps along the target bearing
   rather than the aim, but it moves the crosshair on a frame the player never
   touched the mouse, which is the one thing README.md says must not happen.
   Steer it off `player.heading` instead.





2. **README's `surfaceSmooth` table is stale.** Those numbers were measured
   with the old ray probe and the old camera. On a fixed seeded 45 m route the
   default now reads 9 deg/s, not 72, and the dial barely bites until it is
   past 6. Re-measure the column or drop the table.





3. **The rig stands bladed on the ground.** The clip behind `attached` is a
    rifle idle: hips 44 degrees off the way you face, shoulders 20. The flight
    tuck squares them, but crawling and standing still read as a man walking
    slightly sideways, and `_orientBody` is aiming a body whose pelvis does not
    agree with it. Either square it the same way the tuck does, or accept it as
    a stance — it is a feel call, not a bug.





4. **Mid-flight the body is 60 px tall.** The boom runs out to 8 m and the fov
    opens 16 degrees with speed, so at cruise the figure is a thumbnail and no
    pose can read as more than a silhouette. The tuck was tuned against that —
    knees wide enough to break the outline rather than anatomically tidy — but
    if the shield posture is meant to be the thing you read, the camera should
    probably come in while flying rather than pull out.





5. **The gather before a jump has no pose.** `crouch` maps to Idle as well, so
    `crouchTime` is 0.16 s in which the figure does nothing. It is the one beat
    that should sell the launch. The blocks bent at the knees for it; the rig
    could too, on the same bones the tuck uses.





7. **From directly behind, the raise is carried by the right elbow alone.** The
    left arm is tucked under the barrel — correct — and the body hides it, so
    what actually reads is the right elbow coming up to shoulder height and the
    muzzle glow moving from hip to head. That is legible but thin. The camera
    already sits dead behind; a small `camShoulder` would earn its keep here.
    (2026-10-26: there is no raise any more — the gun is always shouldered — so
    this is now only "from behind, the gun is a block off the right shoulder".)





9. **Aiming down into the rock you are standing on leaves the gun behind.** The
    measured turn is capped at `aimTurn` (55 deg), so an aim steeply into your own
    surface — which `resolveAim` already calls "over the horizon" — leaves the
    barrel up to 65 deg off. The shot is cast from the body so it still goes
    where the crosshair is; only the drawn bolt starts off-axis.



10. **No first-person / ADS.** Hold right mouse to drop to first person down the
   barrel; release to return. Third person stays the default in both states —
   that decision is settled, see BACKLOG.md.





11. **Holding W with the crosshair pinned in world space still turns you
   round**, and now that is the only thing that does. Walk far enough over a
   convex rock and the fixed aim ends up behind you, so the heading follows it
   back — correct, since movement follows aim, but on the smallest rocks a
   quarter turn is only about 4 m, so it reads as a wide lazy oscillation
   rather than a lap. Worth knowing before anyone measures a crawl with the
   mouse untouched: net-per-window is the honest metric, not net over the run.



12. **Nothing shows where a flight will END.** The crosshair now means the shot
   in flight, correctly — but velocity is fixed at launch, so the landing point
   is knowable the whole way across and nothing draws it. A second, quieter
   marker swept along `player.vel` would tell you whether that tumble is going
   to put you on the rock you wanted. Deliberately not folded into this pass:
   one reticle, one meaning.



13. **The crosshair still lies by up to 2.9 m inside about 35 m, and the CAMERA
   is the only cure left.** The old item 19 put the offset at 1.46 m, which was
   `camHeight` alone; measured live it is 2.06 m mean and 2.70 m worst, because
   the clearance rotation swings the whole boom off the aim as well. The miss
   for a target sitting dead under the crosshair at range x, with the crosshair
   placed from range R, is h·(R − x)/(R + camDist) — which tends to h as x goes
   to 0 whatever R is, so no choice of projection range can touch the near
   field. Measured: 2.91 m at 10 m and 2.61 m at 30 m, both PAST the 2.4 m drone
   radius, so a drone dead under the crosshair at knife-fight range is missed
   outright; 2.17 m at 60 m and 0.53 m at 200 m, both inside it. The snap onto a
   drone that is on the line (see Done) cannot rescue this, because inside 35 m
   the lie is bigger than the target, so the ray never enters the drone to begin
   with. Cures, in order of honesty: a boom with no perpendicular component
   (`camHeight` → 0, or the clearance lift rotated about the aim axis rather
   than off it), or a reticle that admits it is a LINE — the shot ray projects
   to a segment on screen, and a short tick drawn along it tells the truth
   instead of picking a range. Casting the shot from the camera stays forbidden:
   see the aim-drift invariant. It is a camera call, so it wants Charles.



14. **Nothing walks any more.** The locomotion clip is now picked by real
   ground speed, and at the shipped `crawlSpeed` of 6 m/s that correctly lands on
   the Run clip for the ordinary crawl as well as for shift — 6 m/s IS a sprint,
   and Walk only comes back below about 2.5 m/s. So shift reads as *faster*
   rather than as a different gait. Making it a gait change means bringing the
   base crawl down, which is a pacing decision with a dependency: the comment on
   `droneBoltSpeed` leans on 6 m/s being enough to clear a bolt's line over a
   60 m flight, so cover is not the only out. Feel call, wants Charles.

15. **The Run clip's stride is shorter than 6 m/s wants.** With the
   timescale matched the toe still loses about 45% of the body's travel during
   ground contact at the crawl, and run mode (8.7 m/s) sits pinned at
   `strideMax` rather than the 2.24x it asks for. Cadence is the only lever a
   timescale has — a clip cannot be made to reach further — so what is left needs
   either a longer-striding run clip or two-bone IK planting the feet. Measured
   residual: 0.39 m and 0.48 m of net slide per step, against 1.20 before. At a
   genuine walking pace the same machinery gets it to 0.10 m and the toe does
   come to a stop, which is what says the method is right and the asset is short.

16. **A shoulder offset makes the boom collide MORE, not less.** `camShoulder` is
   the obvious lever on your own suit being in the way, and it was measured
   before the fade went in rather than tuned by eye. At 0.8 the worst frame does
   improve — 29.3% of the screen down to 24.6% — and the MEAN gets worse, 1.1%
   to 1.3%, because swinging the camera sideways puts it into rock on ordinary
   crawls that used to clear: "crawl W, mouse untouched" went from a boom that
   never dropped under 5.9 m to one that reached 1.7 m. And it does nothing at
   all for the crosshair's own neighbourhood, 0.6% mean either way. Left at 0.
   It may still earn its keep for the raise item above — that is a different
   argument about reading the pose — but it is not a cure for occlusion, and
   tuning it up expecting one will cost more than it buys.

17. **The ghost stacks itself.** The body fade is blended, and the rig is two
   FrontSide meshes that overlap each other constantly — arm over chest over
   thigh — so with depthWrite off a dial of 0.3 comes out nearer 0.48 through
   the torso and the figure reads brighter and more solid than the number says.
   depthWrite cannot simply go back on: the body is drawn in the transparent
   pass, and writing depth there would z-reject every drone halo, bolt and
   marker BEHIND it, which is exactly what you faded it to be able to see. A
   body-only depth prepass — draw it once with colour write off, then again with
   an equal-depth test — gives one clean layer per pixel and would let the floor
   go lower for the same legibility. Related and also still open: the fade
   leaves the body's GEOMETRIC coverage untouched at 29.3% of the frame at
   worst, so the other half of the original suggestion, swinging the boom round
   the shoulder rather than shortening it, is the only lever left on that.

18. **The thruster is invisible and undocumented.** `player.thrustLeft`
   (0..1), `player.thrustFuel` (seconds) and `player.thrusting` (0..1 this
   frame) are on the player for a HUD bar; nothing draws them yet, so the only
   cue that the budget is spent is the sound stopping. The controls list in
   README.md and the help overlay in index.html both still say WASD only
   crawls. All three files belong to other passes.

19. **The thruster's reach GROWS with the crossing, and that is what set the
   dial.** The push integrates into a permanent delta-v, so the drift is
   delta-v x flight time: 0.5 m over 80 m, 1.3 m over 165 m. The long jump —
   the one where you most want to cheat — is the one it corrects best, which is
   backwards, and it is why `thrust` had to be halved to 0.21 to keep a
   body-width miss at 165 m a miss. Anything that made the drift saturate
   instead (a lateral drag term, a displacement budget rather than a fuel one)
   would buy a stronger nudge on the short crossings for the same safety on the
   long ones. Not obviously worth the machinery; worth knowing before anyone
   turns the slider up.

21. **The jump trace line and the AR's rounds share a lane.** While attached,
   main.js draws an orange line from the body to the aim point, and an AR round
   flies straight down it. At short range the round is a bright bead sliding
   along a line that is already there, which reads fine; it is worth a look at
   whether the trace should thin or drop out while the trigger is down.

22. **A non-lethal hit only says so on the drone.** `_damage` flashes the target
   white for 0.13 s and the crosshair pips, but there is no health read on a
   drone at all — three AR rounds into one at 120 m and the only difference
   between "chipping it" and "missing" is a flash you may be looking away from.
   A hit marker that distinguishes chip from kill exists (`.hit` vs `.killed`);
   a damage read on the target does not.

23. **Overheat has no diegetic tell on the weapon itself.** It is a bar in the
   corner and a sound. The gun in the character's hands does nothing — no glow,
   no vent, no pose change — so in a third-person game the one object you are
   actually watching is silent about its own most important state.

24. **Drone return fire is still one bolt speed and one damage.** They were
   tuned against a player with one gun. Now that the player has a fast weak gun
   and a slow heavy one, whether the drones should mirror that split — or
   deliberately not — is an open design question rather than a defect.


25. **The sniper's stock sticks out behind the shoulder when carried.** The
   hand bone sits near the shoulder and the bullpup body runs 0.2 m back past
   it. Reads fine from the chase camera; an offset on the sniper's grip point
   would fix it. Not checked at all on the block figure.

26. **Remote bodies have no hit flash.** A drone flashes white when chipped;
   a remote player shows nothing on the body, only your crosshair X. Worth
   the same 0.13 s flash on the avatar's materials.

27. **The findBones log prints once per body.** Every avatar and bot logs
   "tuck matched 18/18 joints" as its rig clones. Harmless noise.

28. **Landing staring into the face still asks for a half-turn of roll.** Fly
   in at -81 deg off the face and the level is decided by a 9 deg tilt, which
   `LEVEL_DEAD` (6 deg) lets through: the camera rolls up to 170 deg about the
   aim to reach it. It is quick now (0.5 s, under 9 deg a frame) but it is
   still the whole view turning over. Whether a landing that steep should
   level at all, or widen the dead zone for landings only, is a feel call.

29. **Headless, the real render loop stalls after about 8 frames.** Same on
   `main` before WP1, swiftshader, no page error. Measure with the stepped
   driver (`tools/step.js`), never against `BR.onFrame` timing.
32. **Stale player-damage numbers in config.js.** The player-vs-player block
   says the AR is "a 15-round kill, 1.4 s held"; at arPlayerDamage 20 it is
   5 rounds, 0.4 s. README said 15 too (fixed there 2026-10-23).

35. **Corner's gate lamps blow a nearby rock out to white.** The lamp is 30 m
   out from the gate at the cube's 1400, and in a 28 m tube a star can sit 10 m
   from it. Scaling the lamp with the gate (tried 2026-10-23, 440) did not fix
   the hotspot and took the amber arm's colour with it, so it stays. Nearer the
   gate, or stars kept clear of it, are the next things to try. Cutting the
   lamp's range to armLen (2026-10-23, against light through the walls) did not
   touch it either.

36. **The crosshair and the jump can disagree about what is in the way.** The
   camera sits behind and above the body, so from a wall the crosshair can be
   on the far wall while a rock is on the body's own straight line to it, and
   the jump lands on the rock. Seen in Corner's narrow arms; not new.

38. **Nothing says which side you are on when you spawn.** In Team mode your
   side shows as the lit half of the HUD's score line, on the board, and as
   the colour of your teammates' tags, but there is no "YOU ARE CYAN" moment
   on joining or at a round start. Your own figure is not tinted either.
40. **A bot moved to the other side carries on where it is.** `_balance` moves
   bots between sides mid-life; the bot changes colour and targets at once,
   but stays deep in what is now enemy ground until its next death.
41. **A teammate's halo is always on and 3.2 m across.** Additive, so a friend
   standing between you and a fight puts a glow over it. Not seen to matter in
   the screenshots; worth a look in play before anyone shrinks it.
42. **An AR round past about 100 m is only its trail now.** With the tip halo
   gone (Done, 2026-10-23) nothing at the head survives distance: the slug is
   under a pixel and the 9 m trail is a faint hair. Crisp up close, which was
   the ask; if far rounds get lost in play, `arTrail` and the trail's 0.5
   opacity are the dials, not a sprite.
44. **Corner's rim bars hide the body as it rolls over a rim.** The neon bar
   on an arm's mouth stands out of the rim into the room, and the camera,
   behind and above, sees the figure go behind it for the middle of the roll
   (screenshot 2026-10-23, crawling over a rim with the seams work). Brief and
   readable, but it is the one moment of a crossing you cannot see yourself.

## Done

- **The gun swung with the run and took over the arm** (2026-10-26, Charles:
  "held in such a weird unnatural way … preferable would be some kind of
  Rainbow Six-style stance where the figure is just always in the firing
  position"; was 6, 8 and 30). A bone mask now: after `mixer.update()`,
  `_holdUpper` lays the standing clip's first frame back over every bone from
  the spine up (captured once at load by `upperHold` in `model.js`), with the
  spine solved against the hips so the chest is held in the BODY's frame while
  the run clip rolls the pelvis under it. Legs and hips keep the locomotion
  clips and the tuck; the tuck no longer touches the arms, and `_shoulder` is no
  longer faded out by it, so the gun is up and on the aim standing, crawling,
  running and in flight (barrel-vs-aim 0.0 deg in all four, all three guns).
  The support hand is two-bone IK (`reach`) to a `support` point each gun now
  carries, after rolling the left shoulder forward `supportReach` 25 deg:
  fingertips land 5-7 cm off the foregrip on the AR and sniper (the wrist was
  35 cm short). The pistol is two-handed at arm's length: `_pistol` pushes the
  firing hand `pistolReach` 0.3 m out along the aim, turns the wrist back onto
  it, and the left hand cups the grip. `tuckArms` is gone. Shots:
  `scratchpad/stance/grid-before.png` / `grid-after.png`, run strip
  `strip-before.png` / `strip-after.png`. Still open: the run clip's hip bob
  carries the whole steady upper body up and down about 14 cm (it reads as a
  jog, not a swing), the stance is still bladed (3), and in flight the curled
  chest leaves the support hand 30-40 cm short.

- **Nobody could choose a side** (2026-10-26, Charles: "can we make it so
  clicking a bot changes their team? also how do humans change teams or
  select team?"). The host clicks a bot's chip, anyone clicks their own, and
  the loadout has a CYAN | AMBER picker; mid-round your own switch waits for
  your next spawn. After the first hand placement the room stops rebalancing.
- **ESC mid-game was the setup screen with a red warning** (2026-10-23,
  Charles: "This feels hacky, how do you switch rooms … or maps anyway"). ESC
  in a room you have been in is now its own menu: RESUME first, a LIVE tag
  with the time left, the room on the left, changing it on the right (host:
  SWITCH NOW / NEXT ROUND / END ROUND; anyone: JOIN a code or CREATE NEW ROOM,
  in place, no reload; LEAVE ROOM). Switching maps used to mean waiting for 25
  kills, which nobody reached. Rounds are five minutes now, VICTORY / DEFEAT /
  DRAW at the end.
- **Zoomed, your own tracers were invisible** (2026-10-23, after the tip glow
  went). A zoomed round leaves the eye straight down the view: trail end-on,
  slug under a pixel. Now drawn from a point low and right of the lens
  (`Combat.drawFrom`, main.js) and closed onto the true line by 40 m or the
  crosshair point, trail stopping 1.5 m short of the lens; hits never move.
  The sniper's zoomed streak starts there too (the hidden body's muzzle
  wandered, top left one run, a metre low the next), and the pistol's nose
  is slimmer, since end-on it bloomed into a ball.
- **The front door is rooms first** (2026-10-23, Charles: "add a callsign and
  create room. THEN pick a map ... deprecate play solo"). Landing is callsign,
  CREATE ROOM, JOIN. The room screen carries the game and map, which are the
  host's (`settings`, protocol 5: at once before START, at the next round
  after), and AI pilots are how you play alone. A map change rebuilds the
  arena in place for everyone (`setArena`), so the backdrop is always the room
  you are in. The class is a full-screen LOADOUT pick before your first spawn,
  then `C` and a small pill on the death screen. PLAY SOLO lives on behind
  `?solo`. The look is the same column, bar and type.
- **The start screen overflows short windows** (was 33, 2026-10-23). The
  column was centred with `place-content: center`, which pushes the top of
  anything taller than the window off-screen where it cannot be scrolled to.
  Now a scrolling flexbox with `margin: auto`, plus a tighter layout under
  640 px tall: 1280 x 500 holds the whole column with no scroll.
- **The start screen was disordered** (2026-10-23, Charles). One column in
  the order you decide things (callsign, game, map, class, then Create room /
  Play solo / Join), every row a label in a fixed gutter and a control. The
  segmented pickers draw one border on the track and 1 px gaps for dividers,
  so the lit button's outline is never cut by its neighbour. The intro is one
  line; the class blurb moved under the class row. CLICK TO ENTER and the
  seed line went: buttons go in, and the seed is in the HUD and the tuner.
- **A game ran behind the menu** (2026-10-23, Charles). Solo started on page
  load and the drones killed you while you picked a class. Now nothing runs
  against you until you go in: the arena is a backdrop (an orbit round your
  body, drones drifting, Combat handed no player), and in a room your body is
  not sent until you go in. ESC pauses solo; a room cannot pause and the
  lobby says so in red over BACK TO THE FIGHT.
- **No way to change class in the game** (2026-10-23, Charles). `C` cycles the
  class for your next life, solo and in a room (same `{ t: 'cls' }`); the HUD
  says MARKSMAN next life beside the guns and the death screen says what `C`
  does. Applies at the next spawn, never mid-life; solo now queues too.
- **Bots stall round Corner's corners** (was 34, 2026-10-23). Fell out of
  crawling over seams and rims: a bot's blocked jump at a star in another arm
  now crawls over the rim and launches, the way the player's does.
  `resolveAim`'s round-the-corner rule went with it. Scripted, 126 of 150
  wall-to-star jumps behind the wall launch (median 1.2 s), 106 land on the
  star.
- **SPACE at a star deep in another of Corner's arms timed out** (2026-10-23,
  same day it appeared). On a wall the auto-crawl no longer has the flat 5 s
  `approachTimeout`: it keeps going while it closes 1 m a second on the
  target and stops the moment it does not (a dead end), or within 2 m of it
  (arrived). Arm-to-arm star jumps: 24 of 150 timed out, now 150 of 150
  launch (median 1.3 s, max 11.6 s). A star under you keeps the 5 s.

- **The smallest turned cubes read as dice** (was 43, 2026-10-23). Charles:
  do the 6 m cubes. `rockMin` 2 -> 3 on Compact and Big Star, so no turned cube
  is under 6 m across; Corner's were already 7+.
- **The pistol sounds and looks like the AR** (was 31, 2026-10-23). Its own
  synthesised report, `sfx.pistol` / `shotAt('PISTOL')`: a dry highpass crack,
  a 1.8 kHz bark, a 170 -> 44 Hz punch and the slide 40 ms on, gone in 0.2 s.
  Its own round: a stubby fat slug with a short orange trail (`pistolTrail`
  3.5 m), swapped onto the shared pool in `_launchRound` by weapon name, so
  bots and remote players fire the same one.
- **AR rounds read as blobs.** The 0.8 m additive halo sprite on the round's
  head, which bloom spread into a soft ball; removed, so a round is the slug
  and its trail and nothing else. Hit flashes and the sniper are untouched.
- **Corner's home stars were two most of the time** (was 39). `homeStars`
  tops its own arm up to k (three on Corner) from the side's other stars,
  nearest its gate first; twelve seeds now read 3/3, none nearer the enemy.
- **Teams review, room server** (2026-10-23). A refilled room's retirement
  alarm no longer ends a live round; the room's own messages (`roster`,
  `round`, `welcome`, `left`, `reload`) are dropped from clients, and a `hit`
  must come from its shooter's owner; host order breaks join ties on the id,
  which made check-teams' 4v4 flaky; a bot `_balance` moves starts its row at
  0/0. All in tools/check-teams.mjs.

- **Review fixes after maps, classes and teams** (2026-10-23). A hello carries
  `PROTOCOL` and any other build is told to reload; Corner's walls are one mesh
  per connected piece (21, not 15 planes), so the jump sweep no longer skips a
  far wall on your own plane; the env cubemap paints the gates where they are
  and Corner's lamps stop at armLen; `randomInside` stops double-drawing the
  junction; Marksman bots no longer fire the pistol into a lockout (the guard
  was the AR's 0.9); a sphere-fallback spawn clears the landing settle.
- **README still said drones are small "against a 264 m room"** (was 37). Now
  "a 132 m room or a 100 m arm".

- **Landing took two seconds to stop turning** (2026-10-23). Two causes, not
  one. The body rolled onto the face on `surfaceSmooth`, the edge dial: 1.67 s
  median to within 2 deg. Then the camera's level roll, capped at `rollLevel`'s
  92 deg/s, spent another second or more turning the view up to 170 deg round
  the aim, because the level it was chasing (bodyUp squared to the aim) swung
  as the body came down. Now the body settles on a clock (`landSettle` 0.3 s,
  smoothstep, `_settleLanding`), and the camera levels against the face itself
  on the same clock, stretched so it never passes 540 deg/s, with the carry
  paused while it does and `camRotSmooth` boosted to 40. 20 scripted landings
  per map, `tools/land.mjs`, Blocks / Compact, seed deadbeef:

  | | before | after |
  |---|---|---|
  | settled (cam < 10 deg/s, body < 2 deg), median | 2.30 / 2.32 s | 0.38 / 0.35 s |
  | settled, p90 | 3.32 / 3.00 s | 0.55 / 0.50 s |
  | worst single frame | 1.7 deg | 8.9 deg |
  | aim drift 1 s after touchdown, hands off | 0.000 deg | 0.000 deg |
  | aim elevation within 2 deg, 4 px/frame yaw, median | 0.95 / 0.93 s | 0.12 / 0.12 s |
  | crawl, worst 50 ms over the 4 biggest rocks | 75.9 / 86.9 deg/s | 75.9 / 87.0 deg/s |

  Tried and dropped: keeping the carry through the landing put the body's own
  swing on the view, 611 deg/s, 10.2 deg in one frame, sometimes the long way
  round; boosting the chase cam to 20 left a 0.13 s tail after the roll ended.

- **README stale on weapons and controls** (was 20). Rewritten with the
  multiplayer pass, 2026-09-30.

- **The world is seeded.** `src/rng.js` (mulberry32), `new World(scene, seed)`,
  `?seed=deadbeef`, a box at the top of the tuner panel and the seed on both the
  HUD and the start screen. Two streams: `world.rng` builds the room and is
  `null`ed the instant the build ends, `world.play` does respawns and drones — so
  a respawn can never change what a seed builds. Every `Math.random()` in
  `world.js`, `combat.js` and `player.js` is gone, including the ones hiding
  inside `Vector3.randomDirection()`, which the seed could not reach.
  Verified 11/11: same seed → identical rock positions, geometry AND texture;
  different seed → different; smoke, combat and aim all still green, aim drift
  still 0°. **Heads up:** `smoke.mjs` now reports `panel: sliders 77`, not 76 —
  that is the seed text box, which lives inside `#tune`. Nothing leaked.

- **Two weapons that differ in KIND, and the travel time that fixed the
  tracers.** `1` is an **AR**: a real projectile at `arBoltSpeed` 375 m/s, 34
  damage, `fireInterval` 0.12. `2` is a **SNIPER**: hitscan, 100 damage,
  `sniperInterval` 0.85. Drones grew a pool (`targetHp` 100) so that "heavy" and
  "weak" are claims about the same target — one sniper round, three AR rounds.

  375 m/s is set from the room, not from taste. A crossing drone does 12 m/s and
  is 2.4 m across, so an unled shot stops landing where the lead exceeds the
  radius: `d* = v_bolt·r / v_target = 375 × 2.4 / 12 = 75 m`, right in the middle
  of the 95 m engagement band. Measured over 40 shots a cell
  (`scratchpad/weapons.mjs`, driving `combat.update` at a fixed 1/120 with the
  render loop stopped, because swiftshader's frame rate would otherwise be the
  thing being measured):

  | | 30 m | 80 m | 150 m |
  |---|---|---|---|
  | AR, aimed at the drone | **100%** | **0%** | **0%** |
  | AR, led | 100% | **100%** | **100%** |
  | sniper, aimed at the drone | 100% | 100% | 100% |
  | sniper, led | 100% | **0%** | **0%** |

  So the split is real and it is symmetric: leading is mandatory for one gun past
  75 m and an outright error for the other. The 150 m flight is 0.40 s and the
  lead is 4.8 m. Worth knowing, because it is not obvious: the ANGULAR lead for a
  crossing target is `atan(v_target/v_bolt)` = 1.83 deg at every range — what
  changes with distance is the target's angular radius (4.6 deg at 30 m, 1.7 at
  80, 0.9 at 150), and the crossover is where the two cross.

- **"Your ballistics look terrible" — there was no projectile.** `_beam()` drew a
  cylinder that appeared instantly at full length and faded over 90 ms: a line,
  not a thing. The AR now has a real travelling round (`_launchRound` /
  `_flyRounds` in combat.js, built on the drones' own return-fire pattern) — a
  0.26 m head, a 2.6 m halo and a 9 m tapered trail, pooled 28 deep. A burst
  reads as a string of ordnance strung down the lane at different ranges, which
  is the thing a fading cylinder could never be.

  The sniper stays hitscan and got a DIFFERENT language rather than a shorter
  one: a streak in two stages, a bright fat core for `beamLife` and then a thin
  thread that hangs on for `sniperLinger` (0.30 s) while it goes out. Three
  things had to be right and each was wrong first:
  - **The first frame rendered at opacity 0.** The loop runs `update()` before
    `fire()`, so `_fadeBeams` never sees a streak on the frame it was born and it
    drew at whatever alpha the pool slot was left at. The brightest frame of
    every sniper shot was invisible. `_streak` now sets it itself.
  - **Tapering thin-with-distance made it a blade.** Perspective already widens
    the near end; a taper that agrees with it produces a cone aimed at your own
    face. It is tapered the other way now — 0.045 m at the muzzle, 0.14 at the
    far end — which partly cancels perspective and leaves something nearer a line
    of even thickness.
  - **The lingering thread was sub-pixel.** At 110 m a 0.075 m radius comes out
    under half a pixel wide, and a line under a pixel is not a faint line, it is
    no line. The far radius is a floor set by pixels, not by taste.

  Honest verdict on the pair: the AR is plainly better than what it replaced —
  it is several objects in transit and you can watch one go. The sniper is
  better too but by less; the core frame is stronger than the old beam and the
  thread is the new part, and at 110 m broadside the thread is faint even now.
  Screenshots read, not just numbers: down the barrel and broadside, both guns,
  in flight and on impact.

- **Overheat, not a flat cooldown.** Heat per round, shed per second, locked out
  at 1 until it falls back to `heatReset` (0.35 — hysteresis, because releasing
  at the ceiling buys a round per frame up there). Each weapon carries its own
  heat and both shed whether stowed or not, which makes a swap the way out of a
  lockout and is the mechanical argument for carrying two.

  THE trap, and it cost a measurement: rounds-to-lock is **not** `1/heatRate`,
  because the gun cools the whole time you fire. Held down, heat climbs at
  `heatRate/interval − coolRate`. The first cut of `arHeat` (0.075) measured 43
  rounds and 5.3 s before it locked — fourteen drones' worth, no decision at all.
  At 0.095: **23 rounds, 2.8 s, then 1.54 s locked out**, sustainable rate 4.4/s
  against 8.3 with the trigger held, so discipline is worth 1.9x.

  On the sniper it is very nearly irrelevant, which is the right answer for a gun
  whose limit is already its rate: **9 rounds over 6.9 s** of firing as fast as it
  will go, and nine sniper rounds is nine dead drones. There is still a ceiling
  for a panic, and it is not a special case in the code.

  HUD: a 6 px heat bar under vitals, matched to the thrust bar, amber → red →
  blinking white-on-red with the weapon name greyed at lockout. Placed ABOVE the
  thrust block, because thrust is hidden while attached and anything under it
  walks up and down the corner every time you jump.

- **Swapping is `1`/`2` and the mouse wheel.** `Q`/`E` are roll and `SHIFT` is
  run, so the digits and the wheel are what is left that never asks the left hand
  to let go of anything. The wheel accumulates to a 40-unit threshold rather than
  reading the sign of one event: a mouse notch is 100–120 deltaY but a trackpad
  flick is a burst of small ones, and per-event cycling turns one swipe into six
  swaps. A swap also floors the new gun's cooldown at `fireInterval`, or the
  wheel is a rate-of-fire exploit — two intervals, interleaved.

- **The shot origin is now in one place.** `combat.shotOrigin(player)` and
  `combat.shotDir(player)`, asked by `trace()`, the hitscan and the AR's launch
  alike. Still the body and still ignoring nothing, which is what keeps the
  shoot-through-your-own-rock exploit closed — the body is seated exactly
  `playerRadius` off a convex hull, so an outward aim cannot touch the host at
  any range, and a round launched from there inherits that for free. Whether it
  should come from the camera instead is Charles' open question; when it is
  answered, those two lines are what change.

- **`fire()` stopped claiming to know whether it hit.** It cannot: at 150 m the
  AR's round is 0.4 s from the target when the call returns. It reports that a
  round LEFT, and hits arrive on `combat.onHit(killed)`, which main.js wires to
  the crosshair flash. The delay is the AR's character rather than a defect —
  you watch the round go and find out. `combat.hits` is now rounds that
  CONNECTED and `combat.kills` is drones dead, which stopped being one number
  the moment drones got a health pool; the HUD prints both.


- **A very weak wrist thruster in flight.** WASD now pushes you along the
  SCREEN's own axes while airborne (`_thrust`/`_screen` in player.js) — the
  camera's frame, not the body's, because the body tumbles. `thrust` 0.21 m/s^2
  for a `thrustBudget` of 1.5 s, refilled only on landing: 0.315 m/s of
  delta-v, 0.53 degrees of bend on a 34 m/s launch. Measured: 0.52 m of lateral
  displacement across an 80 m gap, under a third of a body width and 4% of an
  average rock's radius; +-15 ms of arrival time if you turn the body and spend
  the whole burn along the flight line instead. The dial was set by the test
  that decides it, not by feel: aim one body width wide of a rock at 70, 100,
  130 and 165 m and burn everything straight at it — it still misses all four,
  by 1.6/1.5/1.3/0.7 m. At twice this it HIT at 130 and 165, so it was halved.
  The budget is doing real work: without it even this feeble a push integrates
  into a steer, and 1.5 s against the 2.35 s an 80 m gap takes is the part that
  keeps the commit. Thrust is applied BEFORE the landing sweep reads the
  velocity, so the sweep still rays exactly the step it is about to take:
  0 pass-throughs over 22 thrusting jumps, and 0 at 400x the strength (168
  m/s^2 for 6 s), worst seat error 0 m. Aim drift still 0.00 deg, body still
  0 frames off screen over 802 thrusting frames. `src/audio.js` gained a
  `thrust(level)` hiss — one looping source built like the room tone and ridden
  by gain, never a voice per burn, because a sound tapped a hundred times a
  crossing is exactly the pattern that once pinned 26 voices.

- **Nothing hid the body when the boom was cut short.** Crawl in among crowded
  rocks, or aim so the boom collides, and the sweep pulls the camera to about a
  metre. The figure holds its place in frame — that was the previous pass's whole
  point — and at that range holding its place means filling a third of the screen
  down one side. MEASURED, not eyeballed: the body is rendered alone into a
  render target twice, once over black and once over white, and the difference is
  exactly (1 − alpha) per pixel whatever its colour or lighting is, so
  overlapping layers count the way the eye sees them. Over seven scenarios of
  real play the fraction of the frame the body blocks went from 1.1% mean /
  29.3% worst to 0.8% / 14.1%. It fades with the boom below `bodyFadeAt` (3.6 m)
  and stops at `bodyFadeMin` (0.3), NOT at 0, and that floor is the whole
  design: this game asks you to present your legs and the soles are the armour,
  so which way your own body points is information you are meant to have, and a
  character that disappears trades one blind spot for a worse one. Nothing moved:
  geometric coverage is 29.3% worst before AND after, and frame.mjs still reads
  0 of 1305 frames off screen. Two things were tried and rejected with a picture
  rather than an opinion. Hashed alpha (`material.alphaHash`) is the textbook
  answer and keeps every surviving pixel's real shading, but at 0.3 it dissolves
  the figure into speckle with no silhouette and no pose — it fails the one thing
  the fade is not allowed to cost. And `camShoulder`, which is now an Open item
  because the measurement went the wrong way.

- **Aiming into your own rock was a dead trigger with no cue.** The bolt dies on
  the stone you are gripping — correct, and previously unannounced: the HUD line
  in that state is about the JUMP, and the only hint at the gun was the crosshair
  sitting down at your own feet. The reticle has a `blocked` state now, in the
  marker's existing language: the arms go grey, which is already what the marker
  means by "nothing there", and break in the middle, so the line visibly does not
  get through. No colour, no glow, no motion — this is a state you crawl through
  every time you look down, not an alarm. It is driven off `Combat.trace()`'s own
  answer, the surface the bolt actually stops on, and NOT off the aim angle, and
  the difference is measurable rather than theoretical: over ten dips on one
  rock, an aim 7 to 9 degrees under the horizon is "over the horizon" for the
  jump while the shot still clears the stone and flies 131 m, and the crosshair
  correctly stays whole through that band and breaks only at 10 degrees, where
  the bolt really does die 5 m out. The class tracked the real stop in 10 of 10.
  One gotcha worth the line: the halo is a `drop-shadow`, not a `box-shadow` —
  drop-shadow follows the alpha of what is drawn so the break stays a break,
  where box-shadow blurs the whole 22 px border box and fills it back in with a
  smudge. Without some halo the thin grey cross is invisible, because the thing
  it is most often drawn over is your own lit suit.

- **Legs were too splayed in the jump tuck.** `tuckSplay` 34 → 20. The splay was
  also STEALING from the tuck: it turns the thigh sideways before the hip flexes,
  so the lift afterwards goes partly round the leg's own length. Narrowing it
  moved the knees 54% further forward (0.115 m to 0.177) and higher with it, and
  brought the soles from 1.24 m apart on a 1.7 m figure to 0.95 — a frog to a
  brace. It cannot go much under 14: the whole reason there is a splay is that a
  leg tucked straight up is hidden by your own back from the chase camera.

- **The rifle was only shouldered while you were firing.** There is now a
  `pose.carry` weight — `carryAim` 0.5 of the same shouldered pose whenever you
  are moving, eased both ways at `carrySmooth`. The two are combined by taking
  the LOUDER, never the sum: they are one pose at two weights, and adding them
  folds the elbow twice and pushes the measured barrel correction past its
  `aimTurn` cap. Measured: standing still the barrel sits 84 deg off the aim with
  the muzzle 0.30 m BELOW the body centre; moving, 46 deg and 0.64 m above it;
  moving and firing, 0.0 deg. Still faded out by the tuck weight, so flight is
  untouched. At carry weight the gun sits across the chest at port arms rather
  than on the aim, which is the correct thing for a man who is not shooting.

- **No run mode.** Hold either shift: `runSpeed` 1.5x the crawl, applied as a
  multiplier so retuning the pace keeps a sprint the same fraction faster. The
  rig's unused Run clip now backs a `running` state, and which locomotion clip
  plays is decided by ground speed — the handover is the GEOMETRIC mean of the
  two clips' own speeds, because twice too fast and half too slow are equally
  wrong — with shift forcing the run clip outright. Two traps on the way: the
  clip choice must be keyed off the ACTION, because `clipAction` hands back the
  same object for two states sharing a clip, and resetting it on a state change
  restarts the clip from frame 0, which was popping the Idle every time you
  gathered for a jump.

- **Foot slide.** The mixer timescale is now ground speed divided by the speed
  the clip was AUTHORED for, and the ground speed is measured from metres
  actually covered in `_step`, not from `CFG.crawlSpeed` — the hull projection is
  1-Lipschitz, so a step into a ridge comes back short, and a timescale off the
  dial would skate exactly there. The clip speeds are measured, not guessed
  (`scratchpad/clipspeed.mjs`): how fast the clip drags a planted foot backwards
  in body space, `walkClipSpeed` 1.60 and `runClipSpeed` 3.9. Sample the TOE
  base, not the ankle — a run lands on the ball of the foot and the ankle travels
  right through contact, so an ankle sample reports "never planted" however well
  the clip is timed, and that one mistake cost three passes of wrong numbers.
  Net slide during ground contact: 1.20 m/step → 0.39 at the crawl, 0.48
  running, and 0.10 at a true walking pace where the toe genuinely stops
  (0.01 m/s). `strideMin`/`strideMax` clamp it, because past about 2.5x the legs
  are a windmill whatever the speedometer says.

- **A shot "over the horizon" went through the rock you were standing on.**
  `Combat.fire` swept with `player.host` as the ignore, so your own rock could
  not stop your own bolt: stand on one, aim down through your feet and whatever
  is on the far side dies — 12 of 12 tries, with the drone 35 to 57 m away. That
  ignore is right on the JUMP path, where a launch grazing your own surface has
  to be allowed to clear it (`_launch` has a 0.15 s window for the same reason),
  and simply wrong for a bullet, so the shot sweeps with NOTHING ignored now.
  What makes that safe at point-blank — the thing you would expect to break — is
  geometry, not a fudge factor: the body is seated exactly `playerRadius` off the
  nearest point of a CONVEX hull, and a convex body lies entirely behind the
  supporting plane at that point, so an aim with a non-negative component along
  the seat normal cannot touch your own rock at ANY range, and one that dips into
  it by sin(a) cannot be stopped nearer than `playerRadius`/sin(a). Measured over
  40 spawns: 0 of 1600 outward aims stopped on the host; dips of 0.001 to 0.05
  never stopped on it inside 2 km; a dip of 0.1 stopped no nearer than 9.00 m;
  straight down the normal, 0.90 m — which is the shot at your own feet you
  actually asked for. So no skin, no epsilon, no new dial. After: 0 of 12
  through-the-rock shots connect and the bolt dies on your own stone, 12 of 12
  grazing shots still connect. The jump sweep is untouched and still ignores the
  host, and the 60 m ghost point still exists for `player.target`.

- **The crosshair was exact at one range only, and it was the far one.** It was
  placed from the JUMP point — the surface the sweep lands on, usually a wall
  100 to 200 m back — while the thing you are shooting at is 20 to 90 m away, so
  a drone sitting dead under it was 2.17 m off the shot line at 60 m. Both halves
  are one call now: `Combat.trace()` answers "where does this shot stop", drones
  included, `fire()` pulls the trigger with it, and `resolveAim` hands the same
  point to the crosshair as `aim.shot` — so the marker cannot disagree with the
  gun. The jump keeps its own separate point, because `requestJump` copies that
  into `player.target` and a drone must never get into it. Putting drones in the
  trace is what makes it right where it matters: the instant the ray is inside a
  drone's radius — the instant the shot would kill it — the stop IS the drone,
  and the crosshair is dead on it at whatever range that is. Measured 0.14 m
  worst over 10 cases, against 2.17 m before. A fixed reference range was
  considered and rejected with the arithmetic: the miss at range x for a
  crosshair placed at R is h·(R − x)/(R + camDist), so R = 60 m would leave a
  drone on the far wall 3.8 m off the line, past the 2.4 m radius — a guaranteed
  miss on every long shot, where placing it at the true stop bounds the error by
  h at every range. Over the horizon the crosshair now sits where the bolt dies
  on your own rock instead of on the 60 m ghost point, which closes the old
  0.6–47 px gap between the marker and the bolt. Reticle vs projected stop: 0 px
  crawling 45 m over 50 edges, 0.02 px over 772 frames of flight, and 56 of 60
  drones parked under the crosshair mid-jump died (the 4 were rocks in the way).
  What is left is the camera's own offset, now item 19 in Open with numbers.

- **Every bolt that HIT was drawn the wrong length.** `fire()` handed `_beam` the
  same scratch vector `_beam` does its own maths in, so by the time it measured
  the beam the endpoint had been overwritten with a unit direction and the drawn
  bolt came out as long as the muzzle's distance from the world origin. Only on
  a hit; a miss passed `wall.point` and was fine, which is why it survived. Found
  while photographing a blocked shot. Now 46.4 m to a drone 49 m out, 7.3 m to
  your own rock at 7.3 m.

- **In-flight shots didn't connect: the crosshair was frozen.** `main.js`
  resolved the aim only while attached, so from launch to landing `updateMarker`
  had no mark, returned early, and left the crosshair's inline `left`/`top`
  exactly where the last frame on the ground had put them — a stale screen
  position the tumbling body then flew out from under. Measured 273 px out, and
  *every* frame of every flight more than 20 px out. Firing at a drone sitting
  under that crosshair: 0 of 20, with the ray missing the drone's centre by 7 to
  96 metres. The fix is that the crosshair and the ring answer different
  questions and are now placed from different things: the crosshair from
  `resolveAim()`, which runs in all four states, because `Combat.fire` casts from
  `player.pos` along `player.aimDir` and that ray exists whenever the trigger
  does; the ring from the jump, which exists only attached or committed. So
  there is no ring in flight — the aim cannot steer a velocity that was set at
  launch, and a ring on the aim point would be promising a landing. The same
  split fixes the commit: the green ring stays on the rock you are going to
  while the crosshair follows the gun. After: 0.0 px in flight over 60 jumps,
  and 20 of 20 drones under the crosshair died, the ray never more than 1.64 m
  off centre against a 2.4 m target. `locked` deliberately stayed with the jump
  rather than the shot — every shot lands on something in a closed room, so off
  the shot it would simply burn the whole way across a flight.

- **Landing marker floated off the surface.** Now a depth-tested,
  polygon-offset decal sized in world metres, so it foreshortens onto the facet
  it lands on. Constant screen size is kept only past 26 m, capped at 2.6x and
  at 0.62 of the host rock's radius — uncapped growth puts a far ring outside
  the rock's silhouette, which reads as floating all over again. "Over the
  horizon" is the one state that still billboards, because there is genuinely
  no surface under it.
- **A drone charging behind you was invisible.** An incoming-fire arc now fills
  on the outer compass ring over the 0.85 s tell and pops on release. White for
  incoming, pink for damage taken. Live: 271 of 271 charging frames lit an arc,
  105 of them from behind you.

- **The gun didn't raise when you fire.** `_shoulder` in `player.js` now lays a
  shouldered pose on both arm chains, the neck/head and the right clavicle after
  `mixer.update()`, weighted by `pose.aim` — up at `aimRise` 16/s, held
  `aimHold` 0.45 s past the last shot, back down at `aimFall` 3.2/s, so it snaps
  up and sags back. The half that matters is MEASURED, not dialled: the Idle clip
  holds the barrel 85 degrees off the aim, nearly at the ground, over a rig that
  stands bladed, and the aim is a free world vector — no fixed angles can land it.
  So the static deltas only make the shape, then the barrel's real direction is
  walked off the bone chain and the residual is rotated out 62/38 between chest
  and firing shoulder, which composes with the blade instead of squaring it away
  first. Barrel-vs-aim goes 85 deg to 0.0 at full weight, monotonically. Order is
  load-bearing the same way the tuck's is, for a subtler reason: the gun is
  pointed down the finger bones, so the barrel IS the forearm — close the elbow
  first and the shoulder's flare is then a rotation about the axis the barrel
  already lies on, which opens the elbow out to the side for free. Flare first and
  it swings the muzzle out with it. The bolt followed for nothing: `muzzle()` is a
  real world point, and the beam base measures 0.0000 m from it with the gun up,
  0.45 m above the body centre instead of 0.31 below. Sliders: `aimElbow`,
  `aimFlare`, `aimShoulder`, `aimBrace`, `aimSupport`, `aimCross`, `aimReach`,
  `aimHead`, `aimTurn`, `aimRise`, `aimFall`, `aimHold`.

- **The flight pose was gone.** The rig has no fall clip, so `flying` fell
  through to Idle and the figure sailed through space standing up. It is now
  posed on the bones at runtime — no new asset, nobody's Adobe login. `_tuck`
  in `player.js` lays deltas on 16 of the rig's 49 bones (hips, spine x3, neck,
  head, both legs to the ankles, both arms), scaled by the same `tuck` weight
  the blocks used, so it still eases in over `poseSmooth` at launch and out on
  landing. THE gotcha, and it costs an hour if you miss it: `mixer.update()`
  rewrites every animated bone, so the pose has to go on AFTER it — before, it
  vanishes silently on the same frame. Three things were not obvious. Joints
  turn about the BODY's axes, not their own, because a Mixamo bone's local axes
  are whatever the FBX conversion left. The knees have to be splayed BEFORE
  they are lifted: lift first and the thigh already points down the travel
  line, so opening it afterwards only spins the leg about its own length — and
  without the splay, from a camera sitting directly behind you, your own back
  hides both legs and the pose may as well not be there. And the clip
  underneath is a bladed rifle idle, hips 44 degrees off the way you face, so
  the tuck came out wrung round to one side until the pose squared the pelvis
  and chest first — measured live off the hip and shoulder joints, so a rig
  that already stands square gets nothing done to it. Sliders: `tuckHip`,
  `tuckKnee`, `tuckCurl`, `tuckSplay`, `tuckAnkle`, `tuckArms`, all degrees.

- **The camera did not end up behind you.** It framed the AIM, not the body:
  it looked at a point 140 m down the aim FROM the player, so the figure was
  only incidentally in shot, and anything that moved the camera off the boom
  took it out of frame — chiefly the clearance lift, which translated the
  camera up the surface normal from about 14 degrees of pitch on. The body owns
  the frame now: every camera offset is a fraction of the boom, so the figure
  holds its place when a rock cuts the boom to a metre, and the clearance lift
  is a rotation that carries the view axis with it, capped, eased and split with
  the crosshair by the new `camLookGive` slider. Body off screen across
  crawling, looking about, jumping and landing: 443 of 1295 frames down to 0.
  `_launch` now turns the body to face the jump as well — in flight the aim
  rides the body, so pushing off along the old crawl heading threw the view
  sideways at the top of every jump and landed you with the aim 73 degrees off
  the new face, which is exactly how the camera ended up in front of the
  figure; landings all rest at REST_PITCH now. Two more fell out of it: the
  reticle was placed from LAST frame's camera matrix (4 px out at rest, 45 with
  the horizon rolling, now 0), and taking the nearer of the two clearance
  rotations reversed sign where the carried roll passes square to the body —
  379 deg/s of involuntary camera until it was made to go the same way round
  every time. Beware reading `aim.mjs`'s "crosshair drifted" as a regression:
  that line measures the view AXIS, which is now deliberately up to 32 degrees
  off the aim. The aim still drifts 0, and the reticle sits on the shot.

- **The crawl heading reversed where you looked up the normal.** There is now a
  carried `player.heading`: rotated each frame by whatever rotation the surface
  just made — the camera's roll trick — and steered toward the aim's tangential
  projection only as far as that projection is worth trusting, which is not at
  all within 6 degrees of the normal, rate-capped out to 25, and exactly past
  that, so the case that always worked stays lag-free. Hands off the mouse over
  the biggest rock, 120 frames of W: net travel per 20 frames went from 1.60 m
  of a 5.91 m path to 4.60 m of 5.99 m at 2 degrees off the normal, and dead up
  the normal from frozen solid — the old guard returned before moving at all —
  to 4.74 m of 5.99 m. Heading reversals over the same run: 93 frames in 120
  down to 2. `_orientBody` read the same projection and span the figure on the
  spot for the same reason; it faces the heading now.
- **Crossing an edge jumped the body.** `snapToSurface` ray-probed for the
  surface, and a ray answers a different question either side of an edge. It
  now projects onto the rock's convex hull and stands off by `playerRadius`,
  which is continuous and cannot move you further than the step you asked for.
  Worst single crawl frame over the sharpest rock: 7.2x the intended step
  (2.17 m where 0.30 was asked) down to 1.00x, and 0 frames over 1.2x in 1800.
  The trap is the inside test: the nearest point on an edge ties two
  triangles, and deciding "am I inside" from the winning triangle's own normal
  puts a 1.6 m step straight back in. Test it against every face plane.
- **Character model was a pile of blocks.** Rigged Mixamo "vanguard" now loads
  from `assets/player.glb`. `modelScale: 0.93`, `modelYaw: 0`, `modelLift: -0.9`.
  Clips: attached→Idle, crawling→Walk, flying→Idle. The default `modelYaw` of
  `Math.PI` was wrong — the rig faces -Z. Verify facing numerically against
  `player.fwd`, never by eye: at chase-cam distance a back and a chest look
  identical.
- **Character floated above the surface** — foot gap now measures 0.000 at both
  stance extremes. Folded into the model fix. *(Confirm by eye next playtest.)*
- **The gun was invisible.** Not paint — scale. It was being divided by
  `modelScale` alone, but the Mixamo hand bone carries a world scale of 0.01,
  so the gun shrank to 4 mm and `muzzle()` returned a meaningless point. Now
  undoes the bone's full world scale and points the barrel down the finger
  bones rather than across the palm. Gun is 0.56 m; hits land.

## Rules for the loop

- Fix ONE item per pass. Verify it with a screenshot you actually look at, not
  just a number.
- Keep `smoke.mjs` and `combat.mjs` green. If a fix breaks them, the fix is wrong.
- Never regress the two load-bearing invariants in README.md: aim must not
  drift when crossing edges, and the camera's roll must stay *carried* rather
  than recomputed.
- Append anything new you notice to **Open** rather than fixing it inline.
- `combat.mjs`'s "fire at a target → missed" line used to be a false alarm: the
  test took the first live drone and fired blind, so a rock in the way read as a
  broken gun. It picks a drone `combat.trace()` says the shot actually reaches
  now — and respawns you up to 20 times looking for one — so that line failing
  is real. It had to change: a shot is stopped by the rock you are STANDING on
  as well now, which made the old coin flip much worse.
