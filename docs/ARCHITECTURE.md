# Rattle Boom — Architecture Notes

Technical notes on the systems that make 6-DOF zero-g movement, camera control, deterministic arenas, and low-latency Cloudflare Durable Object rooms work cleanly in the browser.

---

## 1. Movement & Continuous Surface Seating

```text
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

### Attached (Crawling)
Your local up vector *is* the surface normal. Crawling steps in the tangent plane and re-seats the body onto the surface:

- **Convex stars (`projectOnHull`, `src/world.js`):** Rather than ray-probing (which jumps discontinuously across edges when fallback rays hit different faces), the body projects onto the nearest point on the convex hull and stands off by `playerRadius`. Projection onto a convex set is continuous and 1-Lipschitz, so a crawl frame can never move you further than requested.
- **Room walls & girders (`World._seatInRoom`, `src/world.js`):** Every axis-aligned room (cubes, Corner, Lane, Airlock, Lattice) and faceted polygon room (Torus) is seated as one unified surface from the free side: find the nearest point at least `playerRadius + seamFillet` clear of every wall quad, then step back by `seamFillet`.
  - Over a **convex rim** (arm mouth, bulkhead duct lip, Lattice girder edge), the body rolls smoothly on a `playerRadius` arc.
  - Inside a **concave seam** (room corner, girder intersection), the body swings around a `seamFillet` (`0.9 m`) arc instead of snapping 90° in one frame.
- **Flying:** Launch velocity is set once along the aim direction (`jumpSpeed = 14 m/s`, `1.25×` for Breacher LUNGE). `WASD` applies gentle screen-space wrist-thruster steering (`thrust = 2.7 m/s²`) without breaking the commit feel. Body orientation rotates in body space — true 6-DOF with no gimbal lock.
- **Landing:** You land with whatever heading you arrived on, then smoothly roll upright onto the face over `landSettle` (`0.3 s`, smoothstep) while keeping your aim untouched.

---

## 2. Keeping 6-DOF Survivable (Aim & Camera)

Two design invariants prevent motion sickness and crosshair jitter across edges:

1. **Aim does not ride on the body (`player.aimDir`):** The mouse steers a world-space aim vector directly. Crossing a 90° edge banks your horizon smoothly onto the new surface (`surfaceSmooth = 2.5`), while `aimDir` stays completely invariant — a shot lined up before an edge is still lined up on the far side.
2. **Carried camera roll & carried crawl heading (`src/camera.js`, `src/player.js`):**
   - Recomputing camera `up` from the body normal each frame creates a singularity whenever you look parallel to your surface normal (which happens constantly when crossing edges). Instead, the camera carries its previous `up` forward via minimal rotation and gently settles roll toward the body normal.
   - Similarly, the crawl forward vector (`heading`) is transported across surface normal changes rather than recomputed from `aimDir` every frame, avoiding flip-flops when looking straight up off your feet.

---

## 3. Deterministic Arenas & Map Geometry

- Every arena is defined declaratively in `src/maps.js` and built in `src/world.js` from a `(map, seed)` pair.
- `World` splits randomness into two deterministic PRNG streams (`src/rng.js`):
  - `this.rng` — consumed strictly during world generation and nulled afterward, guaranteeing every client in a room builds identical geometry regardless of join time or respawn count.
  - `this.play` — used for runtime spawn selection.
- Box-union rooms (`corner`, `lane`, `airlock`) and inverted solid-union frames (`lattice`) share `roomBoundary(cells, invert)`, which derives connected wall meshes, continuous `roomQuads`, and merged neon edge segments from one source of truth.
- `src/map-art.js` renders isometric inline SVGs directly from `MAPS` geometry for the lobby picker and end-of-round vote cards.

---

## 4. Multiplayer Architecture (`server/worker.js` & `src/net.js`)

- **Transport:** One Cloudflare Worker serves static assets from `dist/` (`ASSETS` binding) and upgrades `/room/<CODE>` WebSockets into a Hibernatable Durable Object (`Room`).
- **Trust model:** Client-authoritative relay designed for low-latency friend rooms (see [SECURITY.md](../SECURITY.md)).
  - **Server owns:** Room seed, map/mode settings, host election, player/bot roster (capped at `CAP = 8`), team balancing, 3-minute round clock, intermission map votes, and scores.
  - **Clients own:** Local physics, hit detection, and state snapshots (`s`, `fire`, `hit`, `spot`, `died`), with server-side ownership checks (`_owns`), payload size caps (`MAX_FRAME = 4096`), damage clamping (`MAX_HIT_DMG = 300`), and `PROTOCOL` version gating (`src/net.js`).
- **The break between rounds (`src/main.js`):** The pointer lock is held through it (Chrome only gives one back shortly after a click), so votes are number keys, the host's START NOW is ENTER, and whatever the mouse did is dropped at the next round. A player who freed the pointer with ESC gets a drop-in prompt at round start (or keeps the menu they had open), and until they take the pointer back they are unhurt and sent as down, which hides the body from every client, the host's bots included.
- **The next arena is settled early (`server/worker.js`):** map, mode and seed of the next round are chosen, stored as `next` and sent (`{ t: 'next', map, mode, seed, until, now }`) before the break ends: 3.5 s before (`LEAD`) where there is a vote, which it closes; as the break begins where the host's change is already waiting (SWITCH NOW, NEXT ROUND); and at once on START NOW, which then starts the round 1.5 s after (`SKIP_LEAD`), or immediately if the arena has been known that long or is not changing. The round is exactly that arena. A vote after it is dropped, a host's change after it is queued for the round after, and a joiner finds it in the `welcome`. An arena that is not changing is sent too, with the seed it has. `tools/round-check.mjs` holds the room to this. An older page ignores `next` and builds on the `round` message, as it always did, so `PROTOCOL` did not change.
- **Bot ownership:** The first human into a room with no humans and no bots gets 3 AI pilots; after that the host sets the count. The room host simulates all AI pilots (`src/bots.js`) and broadcasts their state inside batched `s` packets. If the host leaves, the server elects the next human and transfers bot ownership seamlessly.
- **Origin & DoS defenses:** WebSocket upgrade and same-origin (`allowedOrigin`) checks run in the Worker entrypoint before waking any Durable Object, and un-greeted WebSockets are evicted after `HELLO_TIMEOUT` (`10 s`) so idle connections cannot squat room slots or prevent room retirement.
- **Play stats:** On each join and leave the server records the room code, map, mode, class, country, human and bot counts, seconds in the room and whether the player got a body (`Room._play`), with no IP and no name. It goes to the Worker logs everywhere and to Analytics Engine (`PLAYS`) only on the production config.

---

## 5. Rendering, Post-Processing & Shader Warmup

- **HDR Bloom:** `EffectComposer` + `RenderPass` + `UnrealBloomPass` (threshold `0.95`, MSAA render target) + `OutputPass`. Neon bars, gates, panel seams, and weapon tracers use unlit HDR linear colors (`> 1.0`) so only emissive geometry blooms.
- **Per-material IBL:** Room walls skip `scene.environment` (which would compile `USE_ENVMAP` into full-screen wall shaders); only rocks, weapons, and suits sample the procedural cube `envMap`.
- **First-draw freeze mitigation (`src/main.js`, `src/fx.js`):** WebGL/Metal stalls when compiling new material + blend + render-target pipelines on first draw. Whenever a body finishes loading (`bodyReady` in `src/model.js`), the client uploads textures, compiles every material off the frame, and pre-renders an offscreen warmup copy with every weapon and corpse state against the composer's buffer.
- **The next arena, built off screen (`src/ahead.js`, `src/slices.js`):** on `next` the client builds the arena in a scene of its own while the old one is still up, about 8 ms a frame, and at the round `setArena` swaps it in. `World.build`, `Station.bake` and the nebula are generators that stop at every `yield`; one that yields a function waits for the driver (programs, a fence) without blocking. After what the arena needs to be right (`Ahead.built`) comes what only keeps the first frames smooth: textures up, programs taken up one at a time, everything drawn once into a 16 px target like the composer's, and copies of the bodies in the new reflection (`fx.warmAhead`). A round that comes too soon has the rest of the first part done on the spot and goes without the second; one with no `next`, or another seed, builds it all then, by the same code. What is not used is freed (`Ahead.dispose`).
  - `CFG` holds the map that is up. Each piece runs inside `withMap` (`src/maps.js`), which lends it the next map's numbers and puts the old ones back before anything else can run; `Station.wearing` does the same for the uniforms all station materials share.
  - The stage has the same seven lights as the scene (LATTICE on low brings an eighth), because the light count is part of every program.

### Graphics levels (`src/gfx.js`)

What a map's look should be, and what has been learned doing them: [MAP-LOOKS.md](MAP-LOOKS.md).

`?gfx=low|high`, else high on a desktop and low where `IS_MOBILE`. **Low** is the original look and code path. **High** changes TORUS, BLOCKS, DEEP and LATTICE: `World` builds the same walls, cubes, quads and gates, gives the collision meshes a material that is not drawn, and a `Station` draws over them. `Station` (`src/station.js`) holds what they share, the gates, stencils, dust, painting, reflections and freeing, and is all `main.js` talks to; `Wheel` (same file) is TORUS, `Hall` (`src/hall.js`) is BLOCKS, `Quarry` (`src/quarry.js`) is DEEP and `Yard` (`src/yard.js`), a `Quarry` too, is LATTICE. Nothing of a station's is in `world.surfaces` or `world.roomQuads`, it stands at most 6 cm into the crawlable space (the corners behind the neon aside), and it takes its randomness from its own fixed `mulberry32`, never from `world.rng`.

- **Plating (`src/station-art.js`):** one 12 m sheet of modules is drawn flat on a canvas (height, roughness, bareness, colour), and shaders turn it once into slope/roughness/occlusion and colour maps with mipmaps. `station.js` packs each wall out of the modules, turned, flipped and shaded apart. Stone and the close-up grain are painted the same way.
- **Light (`src/station-mat.js`):** three's standard material, patched. The corner bars are worked out per pixel as lines of light instead of being lamps, so the scene's light count never changes. The directional lights are left out of the walls. Wall output is held under the bloom threshold.
- **BLOCKS (`src/hall.js`, `src/hall-art.js`):** five bays by five a wall between ribs in 80 cm channels, fittings round each bay, plain plates inside it, because that is what a pilot is seen against. Its shader is the same one with `ST_HALL` defined: painted by a colour at each vertex, and lit off a light map instead of by neon. The light map (512 x 384, walls and block faces) is drawn once in `Station.bake` (`Hall._map`), one instance a lamp, added up, with the blocks as shadow casters; a second target holds which way the light came, for the bumps. A block's face is held back where a floodlight hits it square (`HOLD`). The channels and the floodlights are covered by grating, one see-through quad each, flush with the wall you land on: its bars are worked out in the shader (`ST_GRATE`) and go to an even grey when they are too fine to see. The lamp you carry is the one light that moves, so it is a uniform (`uCarry`, set from `main.js`'s lamp each frame). `uMark` gives far suits their colour back and what the haze takes off them; it is 0 on TORUS.
- **DEEP (`src/quarry.js`, `src/quarry-mat.js`, `src/quarry-art.js`, `src/deep-sky.js`):** the cubes are drawn as blocks cut from asteroids. Each face lies exactly on the cube's; only edges and corners are broken, inward, by 0.72 m at most (`Quarry._cut`), and fittings stand 5 cm proud at most. A pair shares one geometry, and all of them one shader with a block's numbers set as it is drawn. That shader is its own, not three's: one hard, cool-white sun that never moves, and gates, times a light map (2304 x 960, a 96 px chart a face) that holds how much of the sun, each gate and the open sky a point can see. What the sun does not reach is meant to be a deep blue, dark but with a shape to land on (`uAmbient`): the planet's blue and the nebula's violet show which way a dark face lies and catch its broken edges, and amber's gate lights only what sticks up toward it, because amber spread over blue rock is brown. About a third of the blocks, more on some seeds, carry neon (`_fittings`: a tube let into a strap, or a lit column), in the colour of the gate on that block's half of the field, so a twin's is the other's. It is no light: each block's shader is told where its own lies (`uTubeA`, `uTubeB`) and works out what falls on the rock beside it. Its placing has its own random stream (`wiring`). The rock is four tiles in a texture array (split, drilled, sawn, steel). The sky is infinitely far (depth 1, no parallax) and painted once: a cube map (nebula, galaxy, ring dust), one picture of the planet and its rings, and points for stars. Its planet is not where the low look's is. The gates' light is see-through, as on low, for there is playing room behind them. Nothing here is warm but amber's own light. Suits wear a reflection of the sky alone, with the sun, the nebula and the planet far brighter in it than they are drawn (`skyLights`), as that is all a suit reflects; the lamps that light a gun are `lightOwn` in `main.js`. The reflection is 256 px like the other maps', because that size is part of every body's program. `Quarry.bake` asks for all its programs before it waits for any: with that and the 256, a cold build is ready about 2.6 s into a 3.5 s break.
- **LATTICE (`src/yard.js`, `src/yard-mat.js`):** a shipyard's frame over DEEP's planet. A `Yard` is a `Quarry` with girders: the rocks in the bays, the gates, the sky, the reflection and the rocks' light map (a smaller one, with the girders in the way as well) are DEEP's code, and the plating is TORUS's sheet (`YARD_ART`, two modules drawn again, no stone) through TORUS's own surface and bump chunks. Each of a girder's four faces is dealt the same way: a sleeve at each joint, a fitting with a tube of light in it at the middle, and three bays of plate or channel either side, between ribs. What stands up is 5 cm proud; channels are cut in; the fillets in the inside corners fill only what a body's 0.9 m ball cannot reach. The hub's cage is in the open and is flown through, as the bare one is. A cap on each outer side of a joint has its name on it, A1 to C9, A being cyan's side.
  - **Its shadows are worked out, not mapped.** All that casts is a box and the sun does not move, so `past()` gives how far the ray to the sun goes by a box's edge, and that over the sun's width is the penumbra: sharp at a joint, 40 cm soft from the next girder, on 5.6 hectares of plate, with no texture. `Yard._who` tells each piece of plate which boxes could be in its way (six at the most, eight will go), packed four to a float. Where a channel's own lips shade its floor and walls is known when it is built, and they are cut there. On a face turned from the sun, all that is cut into it or stands off it is dark: its own girder is in the way, and that is not among its casters.
  - Its sun (`YARD` in `src/world.js`) is nearly square to the line between the gates, so neither side looks into it. **On low the drawn sun is still DEEP's old one, but it is this one that lights the pilots**, or who is hidden would differ between the looks. The bands and the hub are in the same places on both, so they light a body on both too (`World.lamps`), and the shade lifts a dark body within 13 m more than on DEEP (`lift`), for the plate behind it is paler.
  - Dressed it has seven lights, the hub's being in the shader, and so shares its programs with the other maps; bare it has eight.
- **Hiding on DEEP and LATTICE (`src/shade.js`):** on TORUS and BLOCKS a suit is a mark to find, and `SHINE` in `src/model.js` brightens it with distance. On DEEP it is lit by the sun or it is not. `World` builds one `Shade` (`world.shade`) from `world.blocks`, which the Quarry draws from too, and on LATTICE `world.beams`, its girders. It casts five rays a body toward the sun, crown to boots, against the blocks' boxes, on the CPU, and eases the answer over about 0.2 s (at once for a spawn, a jump, or a body that was hidden). It also adds what the neon within 9 m and the gates put on a body, so do not stand by the lamp. The gates' frames throw no shadow, here as in the light map. Each body has a `BodyLight` (`p.light`), four uniforms its suit's materials read, so on DEEP every body has suit materials of its own (`ownSuit`); a corpse gets a copy and goes on being lit where it tumbles. The suit has its own variant there (`SUN`, program key `-sun`), warmed with the others by `Ahead` and `fx.warm`. `player.glb` has no normals, so a suit is lit as a whole and not face by face. Guns are three's material and every lamp in the scene lights them, so it is their paint, reflection and glow that are turned down (`dim`), and put back when the map goes (`undim`); the block figure that stands in for a missing model goes the same way (`dimBlocks`). A pilot in shadow is meant to be about 1.4 to 2 times what is behind them at 20 to 40 m, and one in the sun 3 or more; the one thing that depends on the viewer is a lift within 13 m, so that nobody right in front of you is lost. It is worked out from where a body is, so everyone sees them lit or hidden at the same moments, on either look; the neon is on high only. **Low hides a pilot as well as high does**, or `?gfx=low` would be a cheat: the same `Shade`, and a cheap suit variant with no reflection (`PLAIN_SUN`, key `-shade`) tuned to be as dark. Its rock shows no cast shadows and carries no neon. `tools/shade-check.mjs` checks the test itself.
- **Reflections:** `Station.bake()` takes cube maps once (on TORUS eight round the ring and four in the spokes, on BLOCKS three down the room), with the neon lit hotter than it is drawn. A wall follows its reflected ray to the wall it would hit and samples that point, so reflections stay put on flat plate. Bodies wear the nearest one (`main.js` `dressBodyEnv`), and the suit, which the model marks unlit, is lit by `armShine` in `src/model.js`.
- **Load and switching:** `Station.bake()` asks for all the programs at once and lets the driver build them off the main thread, then paints the textures and takes the reflections. Boot waits for it (`inTime`), the break takes it in pieces (`src/ahead.js`), and a map change in the lobby runs it straight through and blocks. `Station.dispose()` frees the baked textures and reflections, which `disposeArena` cannot find from the scene.
- **Too slow:** `RatioSteps` lowers the pixel ratio (2, 1.5, 1) after two slow windows running, on the dressed maps only and only while playing. A step that did not help is taken back and is the last. `tools/gfx-check.mjs` checks it.

---

## 6. Console Dev Handle

In local dev (or offline solo play), `window.BR` exposes `{ player, world, camera, scene, renderer, input, CFG, net, match, dt, started, wantClass }` for inspection and headless verification scripts (`tools/`).
