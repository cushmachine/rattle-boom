# Tools & Verification Scripts

Helper scripts used to build, serve, test, and prototype Rattle Boom.

## Build & Dev

- `build.mjs` — Production bundler (`npm run build`): esbuild JS/CSS minification + hashing, optional `ffmpeg` MP3 SFX transcoding, asset/license copying, and Cloudflare `_headers` generation.
- `serve.mjs` — Zero-dependency static dev server (`npm start`, binds `127.0.0.1:8123`).

## Automated Checks

### Worker / Protocol Tests (Node 22+, against `npm run dev`)
- `check-classes.mjs` — Verifies class selection, `PROTOCOL` rejection, and room hello/welcome handshake.
- `check-teams.mjs` — Verifies the AI pilots a new room starts with, team balancing, host settings debounce, map switching, and round lifecycle.
- `check-plays.mjs` — Starts its own `wrangler dev` on the production config, joins and leaves two rooms, and checks each play-stats log line's fields (no IP, no name).
- `round-check.mjs` — Headless browser (`PLAYWRIGHT_DIR`), builds and starts its own `wrangler dev` with 8 s rounds: the pointer lock held through the break, number-key vote and ENTER, ESC to the menu and a protected drop-in, and DISCONNECTED in the menu. Then the arena the room settles before a round: the vote, late votes and settings, START NOW, SWITCH NOW, joining, leaving and emptying in between, and that the page swaps in the one it built off screen.
- `a11y-check.mjs` — Headless browser (`PLAYWRIGHT_DIR`), builds and starts its own `wrangler dev` (25 s rounds, `PORT` default 8812, or `URL=`): every control on every screen (landing, dialogs, first join, room as host and guest, team room, loadout, pause, vote, drop-in, touch HUD and settings, rotate notice, tuning panel) is a real button, input or link, with a unique `data-testid` (listed in `docs/TESTIDS.md`, which it checks), a name with no hidden text, and `aria-pressed` that matches what is lit, one pressed in each choice that is always made. Then the outside agent's path by testids and plain clicks: landing, CREATE ROOM, BIG STAR, START, a loadout, in play (and again with keys 1, 2, 3), and Space, Enter and Tab in play press nothing. No pointer lock stand-in.
- `class-sim.mjs` — Headless weapon/class TTK and balance simulation.

### Asset Checks (Node 22+, no browser; runs in CI)
- `asset-check.mjs` — Verifies every pilot model clip's tracks end together, so a loop never plays its stride and then stands still.

### Graphics Checks (Node 22+, no browser; runs in CI)
- `gfx-check.mjs` — Verifies when the high look steps its pixel ratio down on a slow machine (`src/gfx.js`): never for a blip or in the menu, back up only to undo a step that did not help, which is then the last.
- `shade-check.mjs` — Verifies how much sun and neon falls on a body on DEEP, LATTICE, BIG STAR and CORNER, on either look (`src/shade.js`, `src/core.js`, `src/lamps.js`): lit, shadowed, either side of an edge, against walking the ray, the easing, a light that is a place, that no place on CORNER is lit by two lamps, and that guns get their own colours back.

### Headless Browser Checks (requires Playwright via `PLAYWRIGHT_DIR`, against `npm start`)
- `avatar-check.mjs` — Verifies how other players' bodies are drawn: hidden and unshootable after 3 s without a snapshot, never drawn between death spot and spawn, and reset at a round start or new arena.
- `maps-check.mjs` — Tests wall landings, seam/rim crawling, 40,000-sample seat continuity, map-specific sightlines/bounds, and ordered map-switch determinism (`ONLY=<map>` filters to one map).
- `land.mjs` — Measures landing settle times and camera roll rates.
- `camera-check.mjs` — Measures where the chase camera ends up on all eight maps, seeded and with nothing rendered: standing, crawling in taps and landing within a few metres of a crease, rim, corner or star edge, looking every way (steeply up too), plus a control set mid-wall. Per frame: the camera outside the room or in a solid, a near-plane corner so, the share of view rays that start behind a wall and that never get into the room, the pilot off screen, and how far the camera moves and turns a frame. `--json` keeps every frame; `--against <old.json>` compares with another build's, frame for frame. About a minute; exits 1 if any frame is out.
- `nan-check.mjs` — Verifies that no pixel of any map is NaN or infinite, on both looks, on the GPU: one is a black screen, through the bloom. Draws every map from `CAMERAS` seeded cameras (300; `ONLY=`, `LOOKS=`, `SEED=`), in and near gates, corners, lamps and surfaces, through a scope, and through the game's own camera, reads the float buffer back, reads the baked reflections too, and names the map, look and camera of each. Run it with a few thousand after touching any shader: on the code that had the fault, LATTICE's showed in 1 camera of 130.
- `passives-check.mjs` — Verifies class passives (SPOTTER, QUIET, LUNGE) and UI metadata.
- `pose-check.mjs` — Verifies every gun lies on the aim at every pitch, standing and walking, the aim cap, and that the walk keeps striding.
- `ragdoll-check.mjs` — Verifies the limp corpse: every joint thrown off the death pose and settled afloat, joint limits, determinism, 50 ms steps, cost, rigless bodies, disposal, and no kill flash on the corpse's guns.
- `shotgun-check.mjs` — Verifies shotgun pellet cone, hit zones, and range falloff, and that hits are drawn on the body with no streak running back past the muzzle. Also the trigger on every gun: a click shorter than a frame fires once, one in the last 0.2 s of a cooldown fires when it ends.
- `suits-check.mjs` — Verifies that a pilot's suit is still lit right after the maps have changed under it: DEEP, a bare map and DEEP again on both looks, LATTICE and BIG STAR the same, plain and CYAN, the corpse too; TORUS, bare, TORUS; BLOCKS on low, bare, BLOCKS; and a body whose guns have not loaded.
- `stone-check.mjs` — Verifies sniper stone geometry, eye clearance, and wall push-out.
- `step.js` — Shared stepping helpers for headless checks.

## Playtest Driver

`playtest.mjs` lets an agent that knows nothing about the code play the game: keys, mouse, screenshots (1600×900), and what the HUD says. It needs `PLAYWRIGHT_DIR` and a running game, with long rounds so a session is one round:

```bash
npm run build && npx wrangler dev --port 8911 --var ROUND_SECONDS:1800
node tools/playtest.mjs start --url http://localhost:8911 --map blocks --bots --out /tmp/pt
node tools/playtest.mjs controls --out /tmp/pt
node tools/playtest.mjs do 'shot before; move 0 -250 400; tap space, burst jump 4 300' --out /tmp/pt
node tools/playtest.mjs stop --out /tmp/pt
```

One `do` is one whole move, as the game runs on between calls: `;` in turn, `&` side by side, `,` chained inside one side. With `--players 2`, `B:` before a step is the second player, and `stage 30` puts B about 30 m off in A's view (a stage hand, not a move; local games only). The head of the file lists every step and option. Each `do` reports the screen, health, weapon, kills and deaths, what came and went on the HUD since the last call, screenshot paths, page errors, and frame times (which include the hitch of a screenshot). No sound, and CAPS LOCK shows nothing: use `controls`.

## Prototyping Sketches & Trailer Utilities

- `lane-sketch.*`, `deep-sketch.*`, `torus-sketch.*`, `fog-sketch.*`, `sketch-kit.*` — Standalone interactive Three.js sketches used while designing map geometry and fog curves.
- `trailer/` — Deterministic virtual-clock camera capture, gun inspector (`gunview.html`), and edit/mix scripts used to shoot the game trailer.
