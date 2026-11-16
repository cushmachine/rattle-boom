# Gun models

All three by **Frostoise** on Sketchfab, licensed
[CC Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Downloaded
2026-11-16 as GLB (2K textures) and re-packed for the web with
`gltf-transform optimize --compress false --simplify false --texture-compress webp --texture-size 1024`:
geometry untouched, textures cut to 1K WebP (102 MB → 2.9 MB for the three).

| File | Model | In the game |
|---|---|---|
| `ar-181.glb` | [AR-181](https://sketchfab.com/3d-models/ar-181-f32fe06215434fb2a159d29343079a1e) by [Frostoise](https://sketchfab.com/Frostoise) | the Assault rifle (AR) |
| `rl0n-25.glb` | [RL0N-25](https://sketchfab.com/3d-models/rl0n-25-c54ce41b7b854834a13ef1ed42aed6ba) by [Frostoise](https://sketchfab.com/Frostoise) | the Marksman's sniper |
| `absolute-357.glb` | [Absolute 357](https://sketchfab.com/3d-models/absolute-357-0bada928716d44a08fd70ea8323013f2) by [Frostoise](https://sketchfab.com/Frostoise) | the pistol |

Placed in the hand by `GUN_MODELS` in `src/guns.js` (turn, length, and the
grip, muzzle and support points as fractions of each model's box). To read a
new model's numbers, `tools/trailer/gunview.html?files=<name>.glb&grid` draws
it side-on with tenths of its box marked.
