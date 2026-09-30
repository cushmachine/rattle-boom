# Backlog

Open questions, wishes and known bugs. The framing question is **does free
orientation feel good** — nothing else is worth building until that's answered.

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
  hand — it's a slider.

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

- Crawling off the end of a **wall** just stops you — walls are flat planes
  and still use the ray probe, which simply misses past the edge, so you can't
  crawl around the room's inner corner. Jump instead. Fine for now, wrong
  eventually.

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

- Lasers + leg armor + death/respawn
- Flash-freeze: head/chest kill, limbs impair
- Frozen bodies as pushable cover
- Netcode. Ballistic movement predicts unusually well — trajectories are
  deterministic once launched, which is a real advantage over run-and-gun.
- Gate mode

## Multiplayer — 4v4, rooms you invite friends to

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
before the weapons feel fair.

### The lesson worth keeping

Check a new feature against the constraints already written down in this file.
The thruster's cost was recorded here before the thruster existed.
