# Rattle Boom

A zero-gravity, 6-DOF third-person arena shooter in the browser. Crawl across floating cubes and station walls, point at another surface, launch across the void, and fight in Deathmatch or Team rooms with friends or AI pilots.

**Play live:** [rattleboom.com](https://rattleboom.com)

![Rattle Boom](og.png)

---

## Features

- **True 6-DOF null-g movement:** Crawl continuously around cube edges, room seams, and rims with no gimbal lock and no world-up singularity (`src/world.js`, `src/camera.js`). Aim stays locked in world space while your horizon rolls smoothly onto new surfaces.
- **3 classes & 4 weapons:**
  - **Assault (`AR` + Pistol):** 490 m/s projectile rifle (`10 rounds/s`). Passive **SPOTTER** — hitting an enemy reveals them to your whole side for 4 s.
  - **Marksman (`Sniper` + Pistol):** Instant hitscan rail (`0.85 s` interval, 1-shot headshot). Passive **QUIET** — firing never reveals your tag/glow.
  - **Breacher (`Shotgun` + Pistol):** 10-pellet tight cone (`12–46 m` falloff). Passive **LUNGE** — launches 25% faster.
- **8 arenas:**
  - **BLOCKS** — Axis-aligned cubes inside a 116 m room.
  - **BIG STAR** — A 40 m tilted central block ringed by orbiting cover.
  - **CORNER** — Three-arm square tube meeting at a central junction; no arm sees down another.
  - **LANE** — 250 m ribbed sniper corridor with dual keeps and a two-faced center nest.
  - **DEEP** — Open-space asteroid field over a banded planet and nebula; miss a jump and drift into the void.
  - **TORUS** — 24-panel circular ring station with two crossing spokes and window bands onto deep space.
  - **AIRLOCK** — Two docking bays divided by a 28 m bulkhead pierced by five tight 12 m corridors (one center bore + four wall-flush corner ducts).
  - **LATTICE** — Open-space `3×3×3` orbital girder web with zone-lit frames (cyan / white equator / amber), a glowing octahedral center hub, and 8 bay cubes.
- **Instant multiplayer rooms:** Create a 5-letter room code, share the invite link, mix humans and AI pilots (up to 8 bodies per room), play 3-minute rounds with end-of-round map voting, powered by a single Cloudflare Worker + Durable Object (`server/worker.js`).
- **Zero-framework client:** Vanilla ES modules + vendored Three.js r169 (`vendor/three/`), procedural rock/plating textures, HDR neon bloom, and hybrid Web Audio synth + CC0 samples.

---

## Controls

| Input | Action |
|---|---|
| `WASD` | Crawl on surface / wrist-thruster nudge in flight |
| `Shift` | Walk (hold) |
| `Space` | Jump along crosshair (auto-crawls over an edge if aiming past the horizon) |
| `Q` / `E` | Roll view |
| `Mouse` | Aim |
| `LMB` | Fire |
| `RMB` | Zoom (ADS) |
| `1` / `2` / `Wheel` | Switch weapon |
| `C` | Queue class change for next life |
| `Tab` | Scoreboard |
| `Esc` | Menu |
| `Caps Lock` | Controls overlay |

---

## Local Development

**Prerequisites:** Node.js `>= 22` (and optional `ffmpeg` for MP3 audio transcoding during production builds).

### Static dev server (solo play, zero build step)

```bash
npm start
# → http://127.0.0.1:8123
```

Serves raw `src/` directly via ES modules and import maps. Useful query parameters during local dev:
- `?map=<key>&seed=<hex>` — jump straight into a specific map and deterministic seed (`blocks`, `bigstar`, `corner`, `lane`, `deep`, `torus`, `airlock`, `lattice`).
- `?tune` — enables the live tuning drawer (`T` key, localhost/solo only).
- `?stone=1` — spawns a test sniper stone (localhost only).

### Full multiplayer dev (Worker + Durable Objects)

```bash
npm install
npm run dev
# Builds dist/ and starts Wrangler on http://localhost:8787
```

### Production build

```bash
npm run build
```

Bundles and minifies `src/` + `vendor/three/` with `esbuild`, minifies `styles.css`, transcodes SFX to 128 kbps MP3 (when `ffmpeg` is installed; falls back to copying raw WAV/OGG otherwise), copies runtime assets and font licenses into `dist/`, and writes Cloudflare Static Assets `_headers`.

---

## Self-Hosting on Cloudflare Workers

Rattle Boom deploys as a single Cloudflare Worker serving static assets from `dist/` plus Durable Object rooms at `/room/<code>`:

```bash
npm install
npx wrangler login
npm run deploy
```

By default, [wrangler.jsonc](wrangler.jsonc) deploys to your `*.workers.dev` subdomain (`workers_dev: true`), and [server/worker.js](server/worker.js) allows same-origin WebSocket upgrades automatically.

Optional configuration:
- **Custom origins:** Set `ALLOWED_ORIGINS` (comma-separated origins or hostnames) as a Worker variable if your frontend connects from a different host.
- **Disable feedback widget in forks:** Build with `FEEDBACK_HOSTS="" npm run build` to omit the optional Clish feedback widget and tighten the generated CSP.
- **Custom domain:** Add your own `routes` entry in `wrangler.jsonc` (see `wrangler.production.jsonc` for an example) and update the `og:url` / `og:image` meta tags in `index.html`.
- **Short test rounds:** Pass `--var ROUND_SECONDS:15` to `wrangler dev`.

---

## Project Layout

```text
src/            Client ES modules (world, player, pose, camera, combat, bots, audio, net, match, fx, lobby, maps, map-art)
server/         Cloudflare Worker + Room Durable Object relay (worker.js)
assets/         3D weapon GLBs, fonts (SIL OFL 1.1), sound samples (CC0), and provenance SOURCES.md files
vendor/three/   Three.js r169 (MIT) + minimal addon closure
tools/          Build script, local dev server, headless Playwright/Worker verification suites, map sketches
docs/           Deep-dive architecture notes (ARCHITECTURE.md)
```

For an in-depth look at how zero-g surface projection, carried camera roll, shader warmup, and the multiplayer protocol work, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Credits & Third-Party Licenses

Source code is licensed under the [MIT License](LICENSE). Third-party libraries and creative assets retain their original licenses — see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for the complete inventory, including:

- **Engine:** [three.js](https://threejs.org/) r169 (MIT)
- **Pilot Model (CC BY 4.0):** [Stylized Sci-Fi Soldier](https://sketchfab.com/3d-models/stylized-sci-fi-soldier-animated-9e19e517429c4077b800273890186456) by [Jungle Jim](https://sketchfab.com/jungle_jim) (decimated & WebP-compressed for web)
- **3D Weapons (CC BY 4.0):** AR-181, RL0N-25, Absolute 357 by [Frostoise](https://sketchfab.com/Frostoise); SCi-Fi Shotgun by [LesikStory](https://sketchfab.com/LesikStory) (textures resized/WebP-compressed for web)
- **Fonts (SIL OFL 1.1):** [Tektur](https://fonts.google.com/specimen/Tektur) by Adam Jagosz; [Chakra Petch](https://fonts.google.com/specimen/Chakra+Petch) by Cadson Demak
- **Sound Effects (CC0):** Freesound contributors and [Kenney](https://kenney.nl/) Sci-Fi Sounds (see [assets/sfx/SOURCES.md](assets/sfx/SOURCES.md))

---

## Contributing & Security

- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
- To report a security issue or review the multiplayer trust model, see [SECURITY.md](SECURITY.md).
