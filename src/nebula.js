import * as THREE from 'three'
import { takeUp } from './slices.js'

// DEEP's nebula (2026-11-24, Charles: "a giant, beautiful nebula taking up
// about half the sky"). Painted once on the GPU into a cube map and hung as
// the scene's background, behind the stars, the sun and the planet, which
// stay real geometry. One bake per session: the sky is the same over every
// seed, so a second DEEP, or DEEP again after another map, reuses it.
//
// The look is domain-warped noise: three octaved noises bend the coordinates
// of a fourth, which pulls smooth clouds out into filaments and folds. Indigo
// veil underneath, rose where the gas is thick, teal and gold where it is
// hottest, and dark dust lanes cut through all of it. It covers the half of
// the sky round `centre`, out to about 90 degrees, its edge torn by noise so it
// is a cloud and not a cap.
//
// sRGB storage, so the dark half-tones do not band in eight bits: WebGL 2
// encodes on write and decodes on read. 1024 a face, which on a 72 degree view
// is about 14 texels a degree: soft, which a nebula is, and the stars on top
// are points, not texels.

const SIZE = 512

export const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

/** snoise(vec3), and fbm of it. */
export const NOISE3 = /* glsl */ `
// Simplex noise in 3D: Ian McEwan and Stefan Gustavson, webgl-noise (MIT).
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) {
    s += a * snoise(p);
    p = p * 2.03 + vec3(13.1, 7.7, 3.3);
    a *= 0.5;
  }
  return s;
}
`

/** The gas in direction d, round uCentre: leaves its colour in col. DEEP's high look has it too (src/deep-sky.js). */
export const GAS = /* glsl */ `
  vec3 p = d * 1.35;
  vec3 w = vec3(fbm(p), fbm(p + vec3(5.2, 1.3, 2.8)), fbm(p + vec3(1.7, 9.2, 4.1)));
  float n = fbm(p + 1.25 * w);                // the gas, warped into filaments
  float fine = fbm(p * 2.6 + 1.6 * w + 7.0);  // the folds inside it
  float c = dot(d, uCentre);

  // The body: a few big lobes, brightest toward the middle, nothing past
  // about 95 degrees from it, its edge torn. This is what makes it one
  // nebula and not a sky of blotches.
  float extent = smoothstep(-0.2, 0.55, c + 0.35 * fbm(p * 0.8 + 21.0));
  float body = smoothstep(-0.35, 0.6, fbm(p * 0.6 + 4.0) + 0.55 * c) * extent;

  // Inside it, a soft glow and the filaments on top, and the hottest knots.
  float gas = pow(smoothstep(-0.35, 0.75, n + 0.12 * fine), 1.6);
  float lum = body * (0.22 + 0.78 * gas);
  float hot = pow(smoothstep(0.25, 0.8, n + 0.3 * fine), 3.0) * body * body;
  // Dust: dark lanes across the bright parts.
  float dust = smoothstep(0.02, 0.38, fbm(p * 2.2 + 2.4 * w + 17.0)) * smoothstep(0.08, 0.45, lum);

  vec3 veil = vec3(0.10, 0.08, 0.32);
  vec3 rose = vec3(0.86, 0.24, 0.50);
  vec3 teal = vec3(0.10, 0.62, 0.78);
  vec3 gold = vec3(1.0, 0.72, 0.45);
  vec3 col = mix(veil, rose, smoothstep(0.15, 0.6, lum + 0.25 * w.x)) * lum;
  col = mix(col, teal * lum, smoothstep(0.05, 0.6, w.y) * 0.55);
  col += gold * hot * 0.8;
  col *= 1.0 - 0.8 * dust;
`

const fragmentShader = /* glsl */ `
uniform vec3 uCentre;
varying vec3 vDir;
${NOISE3}
void main() {
  vec3 d = normalize(vDir);
${GAS}
  gl_FragColor = vec4(col * 0.8, 1.0);
}`

let baked = null

/**
 * The nebula as a cube texture, round `centre` (a unit direction). Bakes on
 * the first call and returns the same texture after that.
 */
export function nebula(renderer, centre, size) {
  for (const _ of nebulaPieces(renderer, centre, size));
  return baked
}

/** The same in pieces (src/slices.js), so its shader is built off the main thread; nebula() has it after. */
export function* nebulaPieces(renderer, centre, size = SIZE) {
  if (baked) return
  const target = new THREE.WebGLCubeRenderTarget(size, {
    colorSpace: THREE.SRGBColorSpace,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  })
  const mat = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uCentre: { value: centre.clone().normalize() } },
  })
  const sky = new THREE.Scene(), was = renderer.getRenderTarget()
  const ball = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat)
  sky.add(ball)
  try {
    renderer.setRenderTarget(target)
    renderer.compile(sky, new THREE.Camera())
    renderer.setRenderTarget(was)
    yield* takeUp(renderer)
    new THREE.CubeCamera(0.1, 100, target).update(renderer, sky)
    baked = target.texture
  } finally {
    ball.geometry.dispose()
    mat.dispose()
    if (!baked) target.dispose()
  }
}
