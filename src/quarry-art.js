import * as THREE from 'three'
import { NOISE, CELLS } from './station-art.js'
import { fence, takeUp } from './slices.js'

// What DEEP's quarry is made of (src/quarry.js), painted once on the graphics
// card. Four surfaces, TILE metres to the tile, stacked in one texture so a
// block with all of them on it is still one draw: rock as it split, rock split
// along a row of drill holes, rock as the saw left it, and painted steel. All
// of it is tone, not colour: what stone a block is cut from comes with the block.

export const TILE = 6               // m
export const LAYER = { raw: 0, drilled: 1, sawn: 2, steel: 3 }
const SIZE = 1024, LAYERS = 4

// Heights in metres, for a tile of TILE: rock, and what a tool or a hand made. Two
// shaders, as what a driver takes over one is what a frame waits.
const ROCK_FRAG = NOISE + CELLS + /* glsl */ `
uniform float uLayer;
float rock(vec2 u) {
  vec2 w = u + (vec2(fbm(u * 4.0, vec2(4.0)), fbm(u * 4.0 + 2.5, vec2(4.0))) - 0.5) * 0.20;
  vec3 a = cells(w * 3.0, vec2(3.0)), b = cells(w * vec2(7.0, 9.0) + 0.5, vec2(7.0, 9.0)), c = cells(w * 25.0 + 0.2, vec2(25.0));
  float h = 0.34 * a.y + 0.03 * a.z;                  // big flakes, each leaning its own way
  h += 0.17 * b.y + 0.02 * b.z;
  h += 0.055 * c.y + 0.008 * c.z;
  // Where it split it stepped: the same swell, broken into ledges, and a grain that runs across it.
  float s = fbm(w * vec2(3.0, 5.0) + 3.0, vec2(3.0, 5.0)) * 11.0;
  h += 0.040 * (floor(s) + smoothstep(0.62, 1.0, fract(s)));
  h += 0.10 * abs(vn(w * vec2(5.0, 14.0) + 8.0, vec2(5.0, 14.0)) - 0.5) + 0.06 * abs(vn(w * vec2(13.0, 31.0), vec2(13.0, 31.0)) - 0.5);
  h += 0.12 * fbm(u * 9.0, vec2(9.0)) + 0.035 * fbm(u * 60.0, vec2(60.0));
  return h;
}
float height(vec2 u) {
  float all = rock(u);
  if (uLayer < 0.5) return all;
  // Half of each hole is left in the face, seven to the tile, and past the end of a hole the rock broke as it liked.
  float x = u.x * 7.0 + (vn(vec2(u.y * 3.0, floor(u.x * 7.0)), vec2(3.0, 7.0)) - 0.5) * 0.12, d = abs(fract(x) - 0.5) * 0.857, r = 0.062;
  float there = smoothstep(0.42, 0.50, vn(vec2(u.y * 3.0, floor(u.x * 7.0) + 0.5), vec2(3.0, 7.0)));
  return 0.62 * all - sqrt(max(r * r - d * d, 0.0)) * there * 1.6;
}
void main() { gl_FragColor = vec4(height(vUv), 0.0, 0.0, 1.0); }`

const MADE_FRAG = NOISE + CELLS + /* glsl */ `
uniform float uLayer;
float height(vec2 u) {
  if (uLayer < 2.5) {
    // The saw: fine ridges bowed a little, in passes that do not quite meet.
    float bow = 0.012 * sin(u.x * 6.2832) + 0.004 * sin(u.x * 18.85 + 1.0), y = u.y + bow, pass = floor(y * 5.0);
    float h = 0.0024 * vn(vec2(u.x * 3.0, y * 150.0), vec2(3.0, 150.0)) + 0.0040 * vn(vec2(u.x * 2.0, y * 52.0), vec2(2.0, 52.0));
    h += 0.010 * hash(vec2(mod(pass, 5.0), 3.0)) * smoothstep(0.0, 0.03, fract(y * 5.0)) + 0.030 * fbm(u * 6.0, vec2(6.0));
    float pit = cells(u * 61.0, vec2(61.0)).x * smoothstep(0.58, 0.76, fbm(u * 9.0 + 5.0, vec2(9.0)));
    return h - 0.012 * smoothstep(0.16, 0.44, pit) + 0.003 * fbm(u * 120.0, vec2(120.0));
  }
  // Steel: plates in courses, each with its seam, some with a hatch let into them or a row of slots, and rivets along the seams.
  vec2 g = u * vec2(4.0, 8.0); g.x += 0.5 * mod(floor(g.y), 2.0);
  vec2 id = mod(floor(g), vec2(4.0, 8.0)), q = (fract(g) - 0.5) * vec2(1.5, 0.75), e = vec2(0.75, 0.375) - abs(q);   // metres from the plate's edges
  float edge = min(e.x, e.y), pick = hash(id + 3.0), h = 0.018 * smoothstep(0.012, 0.030, edge) + 0.006 * pick;
  vec2 r = vec2(mod(q.x + 0.075, 0.15) - 0.075, e.y - 0.065);
  h += 0.007 * smoothstep(0.020, 0.012, length(r)) * step(0.08, e.x);
  if (pick > 0.62) { vec2 b = vec2(0.34, 0.17) - abs(q - vec2(0.16, 0.0)); float k = min(b.x, b.y); h += 0.020 * smoothstep(0.022, 0.034, k) - 0.024 * smoothstep(0.0, 0.012, k) * smoothstep(0.034, 0.022, k); }
  else if (pick < 0.30) { vec2 b = vec2(0.42, 0.13) - abs(q); h -= 0.035 * step(0.0, min(b.x, b.y)) * smoothstep(0.35, 0.65, abs(fract(q.x * 12.0) - 0.5) * 2.0); }
  return h + 0.0015 * fbm(u * 60.0, vec2(60.0));
}
void main() { gl_FragColor = vec4(height(vUv), 0.0, 0.0, 1.0); }`

// PASS 0: slope.xy, roughness, occlusion. PASS 1: tone, pale grains, stain, height.
const LOOK_FRAG = NOISE + /* glsl */ `
uniform float uLayer; uniform sampler2D tHeight;
float H(vec2 u) { return textureLod(tHeight, u, 0.0).r; }
// Which of a scatter of cells this is in, as a number.
float mosaic(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p); vec3 best = vec3(8.0, 0.0, 0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), id = mod(i + g, per), r = g + hash2(id) - f; float d = dot(r, r);
    if (d < best.x) best = vec3(d, id);
  }
  return hash(best.yz);
}
float ring(vec2 e) { return 0.25 * (H(vUv + e.xy) + H(vUv - e.xy) + H(vUv + e.yx) + H(vUv - e.yx)); }
void main() {
  const float px = 1.0 / ${SIZE}.0, M = ${TILE.toFixed(1)};
  vec2 e = vec2(px, 0.0);
  float h = H(vUv), near = ring(e * 5.0), wide = ring(e * 22.0);
  float sink = max(0.0, near - h) * 7.0 + max(0.0, wide - h) * 5.0, rise = max(0.0, h - near) * 6.0 + max(0.0, h - wide) * 3.5;
  if (uLayer > 1.5) { sink *= 2.4; rise *= 3.0; }
  float ao = clamp(1.0 - sink, 0.2, 1.0);
  float cloud = fbm(vUv * 4.0 + 7.0, vec2(4.0));
  #if PASS == 0
    const float r = 1.5; vec2 k = e * r, q = vec2(px * 0.75);   // a texel's step would show as a stair
    vec2 d = vec2(H(vUv + k.xy + q.yx * 0.5) + H(vUv + k.xy - q.yx * 0.5) - H(vUv - k.xy + q * 0.5) - H(vUv - k.xy - q * 0.5), H(vUv + k.yx + q * 0.5) + H(vUv + k.yx - q * 0.5) - H(vUv - k.yx + q * 0.5) - H(vUv - k.yx - q * 0.5)) / (4.0 * r * px * M);
    vec3 n = normalize(vec3(-d, 1.0));
    float rough = uLayer > 2.5 ? 0.45 + (cloud - 0.5) * 0.5 : uLayer > 1.5 ? 0.62 + (cloud - 0.5) * 0.35 : 0.84 + (cloud - 0.5) * 0.3;
    gl_FragColor = vec4(n.xy * 0.5 + 0.502, clamp(rough, 0.2, 1.0), ao);
  #else
    float fine = fbm(vUv * 70.0, vec2(70.0)), tone = 0.5 + (cloud - 0.5) * 0.55 + (fine - 0.5) * 0.45 + clamp(rise, 0.0, 1.0) * 0.30 - (1.0 - ao) * 0.35;
    // Round grains in it, as a chondrite has, of three sizes.
    float grains = 0.0;
    for (int i = 0; i < 3; i++) {
      float f = i == 0 ? 71.0 : i == 1 ? 113.0 : 181.0;
      vec2 q = vUv * f + float(i) * 0.37, o = floor(q), r = fract(q) - 0.5 - (hash2(mod(o, f)) - 0.5) * 0.5;
      grains = max(grains, smoothstep(0.24, 0.13, length(r * vec2(1.0, 0.8 + 0.5 * hash(mod(o, f) + 5.0)))) * step(i == 0 ? 0.88 : 0.72, hash(mod(o, f) + 9.1)));
    }
    // The saw leaves its lines in the tone too: they are what is seen of it from afar.
    if (uLayer > 1.5 && uLayer < 2.5) {
      float y = vUv.y + 0.012 * sin(vUv.x * 6.2832) + 0.004 * sin(vUv.x * 18.85 + 1.0);
      tone += (vn(vec2(vUv.x * 2.0, y * 40.0), vec2(2.0, 40.0)) - 0.5) * 0.15 + (hash(vec2(mod(floor(y * 5.0), 5.0), 8.0)) - 0.5) * 0.22;
      // Cut across, it shows what it is made of: crystals, light and dark.
      for (int i = 0; i < 2; i++) { float f = i == 0 ? 88.0 : 171.0; tone += (mosaic(vUv * f + 0.3, vec2(f)) - 0.5) * (i == 0 ? 0.40 : 0.30); }
    }
    float stain = smoothstep(0.48, 0.72, fbm(vUv * vec2(9.0, 3.0) + 60.0, vec2(9.0, 3.0)));
    gl_FragColor = vec4(clamp(tone, 0.0, 1.0), grains * (0.6 + 0.4 * fine), stain, clamp(0.5 + (h - wide) * 3.0, 0.0, 1.0));
  #endif
}`

// The close-up, GRAIN metres to the tile: slope.xy, tone, glitter. Its tone is
// also the big soft noise everything large is made of, read very slowly.
export const GRAIN = 1.3
const GRAIN_FRAG = NOISE + /* glsl */ `
float g(vec2 u) { return 0.5 * fbm(u * 14.0, vec2(14.0)) + 0.35 * vn(u * 90.0, vec2(90.0)) + 0.2 * vn(u * 170.0 + 3.0, vec2(170.0)); }
void main() {
  vec2 e = vec2(1.0 / 512.0, 0.0);
  vec2 d = vec2(g(vUv + e.xy) - g(vUv - e.xy), g(vUv + e.yx) - g(vUv - e.yx));
  float cloud = fbm(vUv * 5.0 + 9.0, vec2(5.0));
  gl_FragColor = vec4(normalize(vec3(-d * 3.2, 1.0)).xy * 0.5 + 0.502, clamp(0.5 + (cloud - 0.5) * 1.5, 0.0, 1.0), smoothstep(0.80, 0.95, vn(vUv * 128.0, vec2(128.0))));
}`

/** Block numbers, 01 to 40, eight across. White on nothing. */
export const MARKS = { cols: 8, rows: 5 }
function numbers() {
  const c = document.createElement('canvas')
  c.width = 1024; c.height = 320
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center'
  g.font = '700 66px "Arial Narrow", Arial, sans-serif'
  for (let i = 0; i < 40; i++) {
    const x = i % 8 * 128, y = (i >> 3) * 64
    g.fillText(String(i + 1).padStart(2, '0'), x + 50, y + 35)
    g.fillRect(x + 92, y + 10, 5, 44)
    for (let k = 0; k < 3; k++) g.fillRect(x + 102, y + 10 + k * 17, (i >> k) & 1 ? 16 : 7, 10)
  }
  return c
}

/** A quad over whatever is bound, for a shader: paint(mat, target, layer). */
export function painter(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), cam = new THREE.Camera(), all = []
  quad.frustumCulled = false
  return {
    shader(fragmentShader, uniforms = {}) {
      const m = new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      })
      all.push(m)
      quad.material = m
      renderer.compile(quad, cam)
      return m
    },
    paint(mat, target, layer) {
      quad.material = mat
      renderer.setRenderTarget(target, layer)
      renderer.render(quad, cam)
    },
    done() { quad.geometry.dispose(); for (const m of all) m.dispose() },
  }
}

/** Paints it all, in pieces, onto `targets`, which are the caller's to free. Returns { a, b, grain, marks }. */
export function* quarryArt(renderer, targets) {
  const kit = painter(renderer), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const relief = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
  const u = { uLayer: { value: 0 } }
  const rock = kit.shader(ROCK_FRAG, u), made = kit.shader(MADE_FRAG, u), tHeight = { value: relief.texture }, looks = [0, 1].map(p => kit.shader(`#define PASS ${p}\n` + LOOK_FRAG, { ...u, tHeight })), grain = kit.shader(GRAIN_FRAG)
  const opts = { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: aniso }
  try {
    const stack = () => {
      const rt = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, LAYERS, opts)
      Object.assign(rt.texture, { minFilter: opts.minFilter, magFilter: THREE.LinearFilter, wrapS: opts.wrapS, wrapT: opts.wrapT, anisotropy: aniso, generateMipmaps: true })
      renderer.initRenderTarget(rt)
      rt.texture.generateMipmaps = false // three would make them as if it were one picture: done below
      targets.push(rt)
      return rt
    }
    yield* takeUp(renderer)
    const a = stack(), b = stack()
    for (let l = 0; l < LAYERS; l++) {
      u.uLayer.value = l
      kit.paint(l < 2 ? rock : made, relief)
      for (const [p, rt] of [a, b].entries()) kit.paint(looks[p], rt, l)
      yield fence(renderer)
    }
    const gl = renderer.getContext()
    for (const rt of [a, b]) {
      renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(rt.texture).__webglTexture)
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
      renderer.state.unbindTexture()
    }
    const g = new THREE.WebGLRenderTarget(512, 512, opts)
    targets.push(g)
    kit.paint(grain, g)
    const marks = new THREE.CanvasTexture(numbers())
    marks.anisotropy = aniso
    targets.push(marks)
    renderer.initTexture(marks)
    yield fence(renderer)
    return { a: a.texture, b: b.texture, grain: g.texture, marks }
  } finally { relief.dispose(); kit.done() }
}
