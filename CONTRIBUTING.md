# Contributing to Rattle Boom

Thanks for your interest in contributing! Rattle Boom is intentionally lightweight — plain ES modules, vendored Three.js, no frontend framework, and a single Cloudflare Worker for multiplayer.

---

## Setup

**Requirements:** Node.js `>= 22` (optional: `ffmpeg` for MP3 audio transcoding during `npm run build`).

```bash
git clone https://github.com/cushmachine/rattle-boom.git
cd rattle-boom
npm install
```

- **Fast local iteration (solo, no build):** `npm start` → `http://127.0.0.1:8123`
- **Multiplayer dev (Worker + Durable Objects):** `npm run dev` → `http://localhost:8787`
- **Production bundle:** `npm run build` (writes to `dist/`)

---

## Verification & Checks

Before opening a pull request:

1. **Build cleanly:** `npm run build`
2. **Protocol changes:** If your change alters arena geometry, map keys, class/weapon rules, or WebSocket message formats such that two clients would disagree in the same room, bump `PROTOCOL` in `src/net.js`.
3. **Map geometry & crawling (`tools/maps-check.mjs`):** If you touch `src/maps.js` or `src/world.js`, run the headless map verification suite against `npm start` (requires Playwright in `PLAYWRIGHT_DIR`):
   ```bash
   ONLY=airlock PLAYWRIGHT_DIR=/path/to/dir node tools/maps-check.mjs http://127.0.0.1:8123
   ```
4. **Worker room & protocol checks:** Against `npm run dev` (`http://localhost:8787`), you can run:
   - `node tools/check-classes.mjs http://localhost:8787`
   - `node tools/check-teams.mjs http://localhost:8787`
   - `node tools/check-plays.mjs` (starts its own `wrangler dev`; run `npm run build` first)
   - `PLAYWRIGHT_DIR=/path/to/dir node tools/round-check.mjs` (round end to round start; builds and starts its own `wrangler dev`)

See [tools/README.md](tools/README.md) for the full list of helper scripts.

---

## Guidelines

- Keep runtime client dependencies at zero beyond `vendor/three/`.
- When adding or replacing assets under `assets/`, use **CC0**, **CC BY 4.0**, **MIT**, or **SIL OFL 1.1** licensed material only, and document provenance in the relevant `SOURCES.md` and `THIRD_PARTY_LICENSES.md`.
- Keep changes focused and test both desktop mouse/keyboard controls and `npm run build`.
