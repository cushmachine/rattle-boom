import * as THREE from 'three'
import { TILE, GRAIN } from './quarry-art.js'

// How DEEP's blocks, their fittings and the gates' frames are lit (src/quarry.js).
// A shader of its own and not three's: there is one sun, it never moves, and
// what stands in its way never does either, so all three asks of a light is in
// one texel of a light map: how much of the sun gets here, how much of each gate,
// and how much of the sky. The rest is which way a thing faces. The bumps are lit
// by the real sun and not by an average, which is what makes rock read as rock.

/** Lengths of neon to a block, at the most. */
export const TUBES = 4

const VERT = /* glsl */ `
attribute vec4 aFace;   // which side of the block, what it is made of, how the tile lies on it, and (rock) broken edge or (steel) glow
uniform float uHalf, uSeed; uniform vec2 uChart; uniform vec4 uMap;
varying vec3 vW, vN, vT, vB, vL; varying vec2 vUv, vLit; varying vec4 vWhat;
const vec3 X = vec3(1.0, 0.0, 0.0), Y = vec3(0.0, 1.0, 0.0), Z = vec3(0.0, 0.0, 1.0);
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  mat3 m = mat3(modelMatrix);
  float axis = floor(aFace.x * 0.5);
  vec3 U = axis < 0.5 ? Z : X, W = axis > 0.5 && axis < 1.5 ? Z : Y;
  vec2 q = vec2(dot(position, U), dot(position, W));
  vLit = (uChart + vec2(aFace.x, 0.0) + 0.5 + clamp(q / uHalf, -1.0, 1.0) * 0.5 * uMap.z) * uMap.xy;
  vec3 T = U, B = W;
  if (mod(aFace.z, 2.0) > 0.5) { T = W; B = -U; }
  vUv = vec2(dot(position, T), dot(position, B)) / ${TILE.toFixed(1)} + fract(vec2(0.379, 0.617) * (aFace.x + floor(aFace.z * 0.5) + uSeed * 7.0)) * vec2(step(aFace.y, 0.5) + step(1.5, aFace.y), 1.0);
  vW = w.xyz; vN = m * normal; vT = m * T; vB = m * B; vL = position; vWhat = vec4(aFace.y, aFace.w / 255.0, 0.0, 0.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}`

export const LIGHT = /* glsl */ `
uniform vec3 uSun, uSunColor, uPlanetDir, uPlanetColor, uNebulaDir, uNebulaColor, uAmbient, uGateA, uGateB, uLamp; uniform float uGateAt; uniform vec4 uCarry; uniform vec2 uFade;
varying vec3 vW, vN;

/** The way to a gate's middle. */
vec3 toward(float z) { vec3 v = vec3(0.0, 0.0, z) - vW; return v / max(length(v), 1e-3); }
// Everything that falls on a point facing n, its surface facing g. m: how much of the sun, of each gate (its
// square root) and of the open sky gets to it. micro: how much the bumps themselves shade it.
vec3 fall(vec3 n, vec3 g, float ao, float micro, vec4 m, out float sun) {
  float face = dot(g, uSun);
  sun = max(dot(n, uSun), 0.0) * smoothstep(0.0, 0.10, face) * m.r * micro;
  vec3 e = uSunColor * sun;
  float open = m.a * ao;
  // The planet and the nebula are big and faint: they say which way a dark face lies, and light it only enough to land on.
  float p = max(dot(n, uPlanetDir) * 0.85 + 0.15, 0.0), k = max(dot(n, uNebulaDir) * 0.85 + 0.15, 0.0);
  e += (uPlanetColor * p * p + uNebulaColor * k * k) * 0.55 * open;
  e += uAmbient * open;
  vec3 a = toward(-uGateAt), b = toward(uGateAt);
  // A gate's light is on what sticks up toward it, and not a wash: amber spread over blue rock is brown.
  float ga = clamp(dot(n, a) / max(dot(g, a), 0.25), 0.0, 1.8), gb = clamp(dot(n, b) / max(dot(g, b), 0.25), 0.0, 1.8);
  e += (uGateA * m.g * m.g * ga * ga * ga * 0.55 + uGateB * m.b * m.b * gb * gb * gb * gb * 0.16) * ao;
  vec3 to = uCarry.xyz - vW; float d2 = max(dot(to, to), 1e-4);
  return e + uLamp * max(dot(n, to), 0.0) * uCarry.w / (sqrt(d2) * (d2 + 6.0));
}
vec3 done(vec3 c, float knee, float hold) {
  // Under the bloom's threshold (main.js), and a good way under a pilot's white, however square to the sun.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c /= 1.0 + max(l - knee, 0.0) * hold;
  return c * (1.0 - smoothstep(uFade.x, uFade.y, distance(vW, cameraPosition)) * 0.9);
}
`

const PARS = LIGHT + 'uniform sampler2D uLit; varying vec2 vLit;\n'

const FRAG = PARS + /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uA, uB; uniform sampler2D uGrain;
uniform vec3 uDark, uPale, uStain, uVeinColor, uGlow, uNeon, uTubeA[${TUBES}], uTubeB[${TUBES}]; uniform float uTubes; uniform vec4 uVein; uniform vec3 uMix; uniform float uSeed;
varying vec3 vT, vB, vL; varying vec2 vUv; varying vec4 vWhat;
void main() {
  vec3 g = normalize(vN), eye = normalize(cameraPosition - vW);
  float kind = floor(vWhat.x + 0.5);
  if (kind > 3.5 && kind < 4.5) { gl_FragColor = vec4(uLamp * 0.74, 1.0); }   // a marker lamp's face
  else if (kind > 5.5) {   // neon: plain and flat, and under the bloom's threshold
    gl_FragColor = vec4(mix(uNeon, vec3(1.0), 0.05) * 0.95, 1.0);
  }
  else {
  bool steel = kind > 2.5; float layer = min(kind, 3.0);
  vec4 A = texture(uA, vec3(vUv, layer)), B = texture(uB, vec3(vUv, layer));
  vec4 G = texture2D(uGrain, vUv * ${(TILE / GRAIN).toFixed(4)});
  // The same soft noise, huge, and off the block and not its faces: it runs on over the edges.
  float big = texture2D(uGrain, vec2(dot(vL, vec3(0.012, 0.021, 0.009)), dot(vL, vec3(-0.031, 0.060, 0.047))) + uSeed).b;
  float mid = texture2D(uGrain, vec2(dot(vL, vec3(0.101, 0.053, -0.067)), dot(vL, vec3(-0.059, 0.097, 0.083))) + uSeed * 1.7).b;
  float close = 1.0 - smoothstep(6.0, 34.0, distance(vW, cameraPosition));
  vec2 slope = (A.rg - 0.502) * 2.0 * (steel ? 0.8 : 1.25) + (G.rg - 0.502) * (steel ? 0.25 : 0.9) * close;
  vec3 n = normalize(g + normalize(vT) * slope.x + normalize(vB) * slope.y);
  float ao = A.a, chip = vWhat.y, rough = A.b;
  vec3 c; float shine = 0.04, spark = 0.0;
  if (steel) {
    c = (kind > 4.5 ? vec3(0.115, 0.150, 0.200) : vec3(0.013, 0.016, 0.022)) * (0.45 + 1.1 * B.r) * (0.70 + 0.6 * mid);
    shine = 0.22; rough = clamp(rough + (mid - 0.5) * 0.3, 0.3, 0.9);
  } else {
    float t = clamp((big - 0.5) * 1.05 + (mid - 0.5) * 0.18 + (B.r - 0.5) * 1.05 + 0.40 + (G.b - 0.5) * 0.30 * close, 0.0, 1.0);
    c = mix(uDark, uPale, t);
    c = mix(c, uStain * (0.55 + 0.7 * B.r), clamp(B.b * 0.40 + (big * 0.6 + mid * 0.4 - 0.45) * 1.7, 0.0, 1.0) * uMix.x);
    c = mix(c, uPale * 1.35, B.g * uMix.y);
    // Sawn rock is clean and a little dusty; a fresh break is paler than the skin space has given the rest.
    float sawn = step(1.5, kind);
    c = mix(c, uPale * (0.72 + 0.42 * B.r), sawn * 0.25);
    c *= 1.0 + 0.42 * smoothstep(0.15, 0.9, chip) * (0.6 + 0.8 * G.b);
    c *= 0.55 + 0.75 * smoothstep(0.30, 0.68, mid * 0.6 + big * 0.4);   // patches a few metres across, which hide the tile
    // A vein, right through the block: where a bent sheet cuts whatever face this is.
    float v = abs(dot(vL, uVein.xyz) - uVein.w + (big - 0.5) * 5.5 + (mid - 0.5) * 1.5 + (B.a - 0.5) * 0.5);
    float vein = smoothstep(1.0, 0.35, v / (uMix.z * (0.25 + 1.5 * mid) + 1e-4)) * step(1e-3, uMix.z);
    c = mix(c, uVeinColor * (0.7 + 0.5 * B.r), vein * 0.85);
    rough = mix(rough, 0.42, vein); shine = mix(shine, 0.16, vein);
    spark = G.a * close * (0.10 + vein);
    c *= mix(1.0, 0.55 + 0.45 * ao, 0.8);
  }
  // Relief throws a little shadow of its own: is the rock higher a hand's width toward the sun?
  vec2 sunward = vec2(dot(vT, uSun), dot(vB, uSun));
  float up = texture(uB, vec3(vUv + sunward * 0.016, layer)).a - B.a;
  float micro = steel ? 1.0 : clamp(1.0 - max(up, 0.0) * 3.4 * (1.15 - dot(g, uSun)), 0.25, 1.0);
  float sun;
  vec4 lit = texture2D(uLit, vLit);
  vec3 e = fall(n, g, ao, micro, lit, sun);
  vec3 h = eye + uSun; h /= max(length(h), 1e-4); float nh = max(dot(n, h), 0.0), a2 = rough * rough * rough * rough, dd = nh * nh * (a2 - 1.0) + 1.0;
  vec3 spec = uSunColor * sun * (shine * a2 / (dd * dd) * (steel ? 0.10 : 0.30) + spark * pow(nh, 24.0) * 1.2);
  // The nebula and the planet, caught at the edge of what turns away.
  float rim = pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 4.0) * ao;
  vec3 r = reflect(-eye, n);
  spec += (uNebulaColor * max(dot(r, uNebulaDir), 0.0) + uPlanetColor * max(dot(r, uPlanetDir), 0.0)) * rim * (0.30 + shine);
  if (steel) e += uGlow * chip * chip;
  else {
    // A broken edge catches what the flat beside it does not: it is how a block in the dark is drawn.
    float edge = smoothstep(0.30, 0.75, chip) * ao * mix(0.35, 1.0, lit.a);
    spec += (uNebulaColor * pow(max(dot(n, uNebulaDir), 0.0), 2.0) + uPlanetColor * pow(max(dot(n, uPlanetDir), 0.0), 2.0)) * edge * 0.20;
    spec += uPlanetColor * edge * 0.026;
  }
  // The gates in what is smooth enough to show them.
  vec3 a = toward(-uGateAt), b = toward(uGateAt);
  float tight = mix(26.0, 5.0, rough), sheen = shine * (steel ? 1.6 : 2.2) * ao;
  spec += (uGateA * lit.g * lit.g * pow(max(dot(r, a), 0.0), tight) + uGateB * lit.b * lit.b * pow(max(dot(r, b), 0.0), tight) * (steel ? 1.0 : 0.3)) * sheen;
  // Its own neon, along the rock it is let into.
  for (int i = 0; i < ${TUBES}; i++) {
    if (float(i) >= uTubes) break;
    vec3 A_ = uTubeA[i], ab = uTubeB[i] - A_, to = A_ + ab * clamp(dot(vW - A_, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0) - vW;
    float l2 = dot(to, to) + 0.02, l = sqrt(l2);
    e += uNeon * max(dot(n, to), 0.0) * step(0.0, dot(g, to)) / l2 * 2.6 * ao;
    spec += uNeon * pow(max(dot(r, to) / l, 0.0), tight) / (1.0 + l2) * sheen * 1.6;
  }
  gl_FragColor = vec4(done(c * e + spec, 0.085, 3.0), 1.0);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

// Paint on the rock: the same light, on a stencil worn through where the rock is high.
const MARK_VERT = /* glsl */ `
attribute vec2 aLit; varying vec3 vW, vN; varying vec2 vUv, vLit;
void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; vUv = uv; vLit = aLit; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`
const MARK_FRAG = PARS + /* glsl */ `
uniform sampler2D uMarks, uGrain; varying vec2 vUv;
void main() {
  vec3 g = normalize(vN); float sun;
  float worn = texture2D(uGrain, vW.xy * 0.19 + vW.z * 0.11).b * 0.6 + texture2D(uGrain, vW.yz * 0.71 + vW.x * 0.43).b * 0.4;
  float a = texture2D(uMarks, vUv).a * smoothstep(0.24, 0.44, worn) * 0.80;
  if (a < 0.01) discard;
  gl_FragColor = vec4(done(vec3(0.40, 0.46, 0.54) * fall(g, g, 1.0, 1.0, texture2D(uLit, vLit), sun), 0.085, 3.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** `shared`: the uniforms all of the quarry has in common. `own`: a block's, set as each is drawn. */
export const rockMaterial = (shared, own) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, ...own } })
export const markMaterial = shared => new THREE.ShaderMaterial({
  vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, uniforms: shared, transparent: true, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
})
