# Gun models

All from Sketchfab, licensed
[CC Attribution 4.0](https://creativecommons.org/licenses/by/4.0/): three by
**Frostoise** (downloaded 2026-11-16) and the shotgun by **LesikStory**
(downloaded 2026-11-26). Each came as GLB with 2K textures and was re-packed for
the web with
`gltf-transform optimize --compress false --simplify false --texture-compress webp --texture-size 1024`:
geometry untouched, textures downscaled and WebP-compressed for web delivery
(102 MB → ~1.23 MB for Frostoise's three, 8.3 MB → ~0.18 MB for the shotgun).

| File | Model | In the game |
|---|---|---|
| `ar-181.glb` | [AR-181](https://sketchfab.com/3d-models/ar-181-f32fe06215434fb2a159d29343079a1e) by [Frostoise](https://sketchfab.com/Frostoise) | the Assault rifle (AR) |
| `rl0n-25.glb` | [RL0N-25](https://sketchfab.com/3d-models/rl0n-25-c54ce41b7b854834a13ef1ed42aed6ba) by [Frostoise](https://sketchfab.com/Frostoise) | the Marksman's sniper |
| `absolute-357.glb` | [Absolute 357](https://sketchfab.com/3d-models/absolute-357-0bada928716d44a08fd70ea8323013f2) by [Frostoise](https://sketchfab.com/Frostoise) | the pistol |
| `sci-fi-shotgun.glb` | [SCi-Fi Shotgun](https://sketchfab.com/3d-models/sci-fi-shotgun-d56f8beecf96449e86614f62de89df5e) by [LesikStory](https://sketchfab.com/LesikStory) | the Breacher's shotgun |

Placed in the hand by `GUN_MODELS` in `src/guns.js` (turn, length, and the
grip, muzzle and support points, and the shotgun's butt, as fractions of each
model's box). To read a new model's numbers,
`tools/trailer/gunview.html?files=<name>.glb&grid` draws it side-on with
tenths of its box marked.
