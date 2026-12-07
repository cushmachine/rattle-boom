# Third-Party Licenses & Attributions

Rattle Boom's source code is licensed under the [MIT License](LICENSE). Third-party libraries and creative assets bundled in this repository retain their respective licenses below.

---

## Libraries

### three.js (r169)
- **Location:** `vendor/three/`
- **License:** MIT License
- **License Text:** [vendor/three/LICENSE](vendor/three/LICENSE)
- **Source:** https://threejs.org/

---

## 3D Weapon Models (CC BY 4.0)

All four weapon models in `assets/guns/` are from Sketchfab and licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).

**Modifications made:** Textures were downscaled and re-encoded to WebP for web delivery; geometry is unmodified. Full details in [assets/guns/SOURCES.md](assets/guns/SOURCES.md).

- **AR-181** (`assets/guns/ar-181.glb`) by [Frostoise](https://sketchfab.com/Frostoise) — https://sketchfab.com/3d-models/ar-181-f32fe06215434fb2a159d29343079a1e
- **RL0N-25** (`assets/guns/rl0n-25.glb`) by [Frostoise](https://sketchfab.com/Frostoise) — https://sketchfab.com/3d-models/rl0n-25-c54ce41b7b854834a13ef1ed42aed6ba
- **Absolute 357** (`assets/guns/absolute-357.glb`) by [Frostoise](https://sketchfab.com/Frostoise) — https://sketchfab.com/3d-models/absolute-357-0bada928716d44a08fd70ea8323013f2
- **SCi-Fi Shotgun** (`assets/guns/sci-fi-shotgun.glb`) by [LesikStory](https://sketchfab.com/LesikStory) — https://sketchfab.com/3d-models/sci-fi-shotgun-d56f8beecf96449e86614f62de89df5e

---

## Fonts (SIL Open Font License 1.1)

- **Tektur** (`assets/fonts/tektur-800.woff2`) by Adam Jagosz — [SIL OFL 1.1](assets/fonts/OFL-Tektur.txt)
- **Chakra Petch** (`assets/fonts/chakra-petch-500.woff2`) by Cadson Demak — [SIL OFL 1.1](assets/fonts/OFL-ChakraPetch.txt)

---

## Sound Effects (CC0 1.0 Public Domain)

All 25 audio samples under `assets/sfx/` are CC0 1.0 (Public Domain), sourced from:
- **Freesound contributors:** serøutōnin--deprivəd, qubodup, mnslugger20, pushkin, craigsmith, u1769092, IdkMrGarcia, Deganoth, V-ktor, MRdeadH, hyperix6, db465, and zekybomb.
- **Kenney (Sci-Fi Sounds):** https://kenney.nl/ — [assets/sfx/LICENSE-kenney.txt](assets/sfx/LICENSE-kenney.txt)

Full per-file provenance is listed in [assets/sfx/SOURCES.md](assets/sfx/SOURCES.md). All remaining game audio is synthesized procedurally in the browser (`src/audio.js`).

---

## Character Model (CC BY 4.0)

- **Stylized Sci-Fi Soldier (animated)** (`assets/player.glb`) by [Jungle Jim](https://sketchfab.com/jungle_jim) — https://sketchfab.com/3d-models/stylized-sci-fi-soldier-animated-9e19e517429c4077b800273890186456
- **License:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
- **Modifications made:** Simplified from 510k to ~22k triangles, textures deduplicated and downscaled to 512px WebP, rotated 180° around Y to face `-Z`, walk animation trimmed to one seamless 3.03 s loop with a breathing `Idle` clip added.
