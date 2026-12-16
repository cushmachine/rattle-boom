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
- **Bot ownership:** The first human into a room with no humans and no bots gets 3 AI pilots; after that the host sets the count. The room host simulates all AI pilots (`src/bots.js`) and broadcasts their state inside batched `s` packets. If the host leaves, the server elects the next human and transfers bot ownership seamlessly.
- **Origin & DoS defenses:** WebSocket upgrade and same-origin (`allowedOrigin`) checks run in the Worker entrypoint before waking any Durable Object, and un-greeted WebSockets are evicted after `HELLO_TIMEOUT` (`10 s`) so idle connections cannot squat room slots or prevent room retirement.
- **Play stats:** On each join and leave the server records the room code, map, mode, class, country, human and bot counts, seconds in the room and whether the player got a body (`Room._play`), with no IP and no name. It goes to the Worker logs everywhere and to Analytics Engine (`PLAYS`) only on the production config.

---

## 5. Rendering, Post-Processing & Shader Warmup

- **HDR Bloom:** `EffectComposer` + `RenderPass` + `UnrealBloomPass` (threshold `0.95`, MSAA render target) + `OutputPass`. Neon bars, gates, panel seams, and weapon tracers use unlit HDR linear colors (`> 1.0`) so only emissive geometry blooms.
- **Per-material IBL:** Room walls skip `scene.environment` (which would compile `USE_ENVMAP` into full-screen wall shaders); only rocks, weapons, and suits sample the procedural cube `envMap`.
- **First-draw freeze mitigation (`src/main.js`, `src/fx.js`):** WebGL/Metal stalls when compiling new material + blend + render-target pipelines on first draw. Whenever a body finishes loading (`bodyReady` in `src/model.js`), the client uploads textures, compiles every material off the frame, and pre-renders an offscreen warmup copy with every weapon and corpse state against the composer's buffer.

---

## 6. Console Dev Handle

In local dev (or offline solo play), `window.BR` exposes `{ player, world, camera, scene, renderer, input, CFG, net, match, dt, started, wantClass }` for inspection and headless verification scripts (`tools/`).
