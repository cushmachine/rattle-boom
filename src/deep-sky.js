import * as THREE from 'three'
import { mulberry32 } from './rng.js'
import { vertexShader, NOISE3, GAS } from './nebula.js'
import { painter } from './quarry-art.js'
import { fence, takeUp } from './slices.js'

// DEEP's sky on the high look (src/quarry.js), and LATTICE's, with its planet and its sun elsewhere (src/yard.js). All of it is infinitely far off,
// so none of it can be mistaken for something to land on, and all of it is
// painted once: a cube map for what is soft (the nebula, the galaxy, the dust in
// the rings' plane), one picture of the planet and its rings, as sharp as a 2x
// screen can show, and the stars as points. A frame pays one texture read for
// the sky, one more where the planet is, and a few thousand points.
//
// The quarry is in orbit a little above the rings' plane. That plane goes all
// the way round the sky, and it and the galaxy are what is seen on the side the
// nebula is not.

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const FACE = 1024                    // px to a face of the cube
const WIDE = 3072, HIGH = 1536       // px of the planet's picture
const TURN = 52 * Math.PI / 180      // and what it takes in: this far either side of the planet
const LOW = -34 * Math.PI / 180, TOP = 30 * Math.PI / 180 // and this far under and over it
export const DIST = 2.5                    // how far off the planet is, in its own radii
const OPEN = 11 * Math.PI / 180      // how far above its rings we are

/** Where everything is. `planet` and `sun`: unit directions. */
export function layout(planet, sun) {
  // The axis: tipped toward us by OPEN, and leaned so that the sun is above the rings too.
  const to = planet.clone().negate(), side = sun.clone().addScaledVector(to, -sun.dot(to)).normalize(), third = to.clone().cross(side)
  const axis = to.clone().multiplyScalar(Math.sin(OPEN)).addScaledVector(third.multiplyScalar(Math.cos(0.30)).addScaledVector(side, Math.sin(0.30)), Math.cos(OPEN)).normalize()
  const u = planet.clone().cross(axis).normalize(), w = u.clone().cross(planet).normalize()
  return { planet, sun, axis, u, w, galaxy: V(0.42, 0.62, 0.66).normalize() }
}

const FAR = /* glsl */ `
vec4 far(vec3 d) { vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0); return vec4(p.xy, p.w * 0.999999, p.w); }
`
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n'

// ------------------------------------------------------------------- the cube

const CUBE_FRAG = /* glsl */ `
uniform vec3 uCentre, uAxis, uGalaxy, uSun, uHeart;
varying vec3 vDir;
${NOISE3}
vec3 clouds(vec3 d) {
  ${GAS}
  // Graded for here, and here alone: deeper, its rose gone to violet, and black where it is thin.
  float l = dot(col, vec3(0.30, 0.45, 0.25));
  col = mix(col, vec3(0.42, 0.20, 1.0) * l * 1.6, 0.42) * vec3(0.72, 0.86, 1.0);
  return col * (0.40 + 0.60 * smoothstep(0.0, 0.22, l)) * 0.44;
}
void main() {
  vec3 d = normalize(vDir), c = clouds(d);
  float away = smoothstep(0.55, -0.25, dot(d, uCentre));      // where the nebula is not

  // The galaxy, edge on: a long glow, thicker at its heart, with dust down the middle of it.
  float h = dot(d, uGalaxy) + 0.035 * fbm(d * 2.1 + 3.0), heart = dot(d, uHeart) * 0.5 + 0.5;
  float w = mix(0.10, 0.20, pow(heart, 4.0)), glow = exp(-h * h / (w * w)) * mix(0.30, 1.0, pow(heart, 2.5));
  float lumps = 0.72 + 0.55 * fbm(d * 4.5 + 11.0) + 0.25 * fbm(d * 13.0);
  float lane = smoothstep(-0.05, 0.45, fbm(d * vec3(3.4) + 1.1 * fbm(d * 2.0 + 5.0) + 30.0) + 0.42 * exp(-h * h / (w * w * 0.10)) - 0.10);
  vec3 galaxy = mix(vec3(0.16, 0.30, 0.80), vec3(0.46, 0.40, 0.95), smoothstep(0.2, 0.95, glow * heart)) * glow * lumps;
  galaxy *= 1.0 - lane * vec3(0.90, 0.88, 0.82) * smoothstep(0.02, 0.30, glow);
  c += max(galaxy, 0.0) * 0.075 * mix(0.25, 1.0, away);

  // The dust in the rings' plane, which we are just above: bright along its edge, thinning below, and brighter toward the sun.
  float y = dot(d, uAxis), below = max(-y, 0.0);
  float band = exp(-below * 6.5) * smoothstep(0.03, -0.035, y + 0.010 * fbm(d * 3.0 + 40.0));
  float bands = 0.70 + 0.30 * snoise(vec3(1.0 / (below + 0.045), 0.0, 1.0)) * smoothstep(0.0, 0.05, below);
  float drift = 0.75 + 0.6 * fbm(d * vec3(2.2) + 70.0);
  c += vec3(0.34, 0.42, 0.90) * band * bands * drift * (0.030 + 0.08 * pow(max(dot(d, uSun), 0.0), 5.0));

  c += vec3(0.0011, 0.0016, 0.0036) * (0.6 + 0.9 * smoothstep(-0.4, 0.5, fbm(d * 1.4 + 50.0)));
  c += (fract(sin(dot(d.xy + d.zx * 1.7, vec2(1271.1, 3117.7))) * 43758.5453) - 0.5) * 0.0011;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`

// ----------------------------------------------------------------- the planet

// How its air moves, on a map of it, longitude across and latitude up: jets one
// way and the other, eddies between them, and a few storms that hold their shape.
const FLOW_FRAG = /* glsl */ `
varying vec2 vUv;
${NOISE3}
uniform vec4 uStorm[6];
// The flow runs along the level lines of this, so it neither piles up nor thins out.
float level(vec3 p) {
  float y = p.y, e = 0.0;
  float calm = smoothstep(0.97, 0.80, abs(y));
  e += 0.0200 * snoise(p * vec3(5.0, 13.0, 5.0));
  e += 0.0105 * snoise(p * vec3(11.0, 24.0, 11.0) + 7.0);
  e += 0.0030 * snoise(p * vec3(24.0, 44.0, 24.0) + 19.0);
  e += 0.0006 * snoise(p * vec3(52.0, 80.0, 52.0) + 31.0);
  e *= calm * (0.45 + 0.75 * smoothstep(-0.2, 0.6, sin(y * 21.0 + 0.6)));
  for (int i = 0; i < 6; i++) {
    vec3 c = uStorm[i].xyz, q = p - c; float r = abs(uStorm[i].w);
    q -= p * dot(q, p); q.xz *= 0.62;            // wider than they are tall
    float f = dot(q, q) / (r * r);
    e = mix(e, e * 0.15, exp(-f * 0.7)) + sign(uStorm[i].w) * r * 0.40 * exp(-f * 0.9);
  }
  return e;
}
void main() {
  float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.1415927;
  vec3 p = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  vec3 a = normalize(vec3(-sin(lon), 0.0, cos(lon))), b = cross(a, p);
  const float s = 0.002;
  float da = level(normalize(p + a * s)) - level(normalize(p - a * s)), db = level(normalize(p + b * s)) - level(normalize(p - b * s));
  float jet = 0.28 * sin(p.y * 21.0) * smoothstep(1.0, 0.75, abs(p.y));
  gl_FragColor = vec4((a * db - b * da) / (2.0 * s) + a * jet, 1.0);
}`

const PLANET_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uPlanet, uU, uW, uAxis, uSun;
uniform vec4 uStorm[6];
uniform sampler2D tFlow;
uniform ivec2 uLoops;  // not written out as numbers: a driver would unroll them, and take five times as long over it
${NOISE3}
const float R2 = 1.92;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
float o1(float x) { return 0.5 * n1(x) + 0.28 * n1(x * 2.7 + 9.0) + 0.22 * n1(x * 7.1 + 3.0); }

/** The rings at r radii: how much they hide, and how pale. px: what one pixel is there. */
vec2 rings(float r, float px) {
  float inside = smoothstep(1.24, 1.30, r) * smoothstep(R2, R2 - 0.012, r);
  if (inside <= 0.0) return vec2(0.0);
  float fine = 1.0 - smoothstep(0.004, 0.02, px), t = 0.0;
  float c = smoothstep(1.24, 1.50, r) * 0.20, b = smoothstep(1.475, 1.50, r) * smoothstep(1.725, 1.715, r), a = smoothstep(1.765, 1.775, r);
  float wave = o1(r * 40.0) * 0.6 + mix(0.5, o1(r * 190.0), fine) * 0.4;
  t = c * (0.35 + 1.0 * wave) * (1.0 - b) * (1.0 - a);
  t += b * (0.62 + 0.45 * (wave - 0.35));
  t += a * (0.40 + 0.30 * (wave - 0.4)) * (1.0 - 0.9 * smoothstep(0.004, 0.002, abs(r - 1.872)));
  t += 0.03 * inside;
  return vec2(clamp(t, 0.0, 0.93) * inside, 0.62 + 0.55 * wave - 0.18 * (1.0 - b));
}

vec3 onMap(vec3 p, float y) { return texture2D(tFlow, vec2(atan(p.z, p.x) / 6.2831853 + 0.5, asin(clamp(y, -1.0, 1.0)) / 3.1415927 + 0.5)).xyz; }

/** What colour the cloud tops are at p: carried back along the flow to the band it came out of. */
vec3 cloudTops(vec3 n) {
  vec3 p = n;
  for (int i = 0; i < uLoops.x; i++) p = normalize(p - onMap(p, p.y) * 0.008);
  float y = p.y + 0.012 * snoise(p * vec3(3.0, 9.0, 3.0));
  float band = o1(y * 9.0 + 4.3), thin = o1(y * 31.0 + 1.7), streak = snoise(vec3(p.x * 5.0, y * 70.0, p.z * 5.0)) * 0.5 + 0.5;
  float t = 0.5 + (band - 0.5) * 1.95 + (thin - 0.5) * 0.60 + (streak - 0.5) * 0.05;
  // Flat colours with a clean line between them, as it would be painted, and not a photograph.
  const float w = 0.008;
  vec3 c = vec3(0.012, 0.016, 0.075);                                                    // midnight
  c = mix(c, vec3(0.020, 0.052, 0.235), smoothstep(0.26 - w, 0.26 + w, t));              // ultramarine
  c = mix(c, vec3(0.085, 0.050, 0.300), smoothstep(0.40 - w, 0.40 + w, t));              // indigo
  c = mix(c, vec3(0.025, 0.140, 0.440), smoothstep(0.50 - w, 0.50 + w, t));              // blue
  c = mix(c, vec3(0.025, 0.250, 0.340), smoothstep(0.62 - w, 0.62 + w, t));              // teal
  c = mix(c, vec3(0.190, 0.130, 0.520), smoothstep(0.72 - w, 0.72 + w, t));              // violet
  c = mix(c, vec3(0.300, 0.420, 0.860), smoothstep(0.86 - w, 0.86 + w, t));              // ice
  c = mix(c, vec3(0.030, 0.035, 0.150) * (0.7 + 0.9 * t), smoothstep(0.70, 0.74, abs(n.y + 0.02 * snoise(n * 5.0))) * 0.75);
  c *= 0.92 + 0.16 * smoothstep(-0.02, 0.02, snoise(vec3(p.x * 3.0, y * 46.0, p.z * 3.0)));  // a second, fainter cut of each
  for (int i = 0; i < 6; i++) {
    vec3 q = n - uStorm[i].xyz; float r = abs(uStorm[i].w);
    q -= n * dot(q, n); q.xz *= 0.62;
    float f = length(q) / r + 0.05 * snoise(p * 14.0);
    // Cloud wound round it, tighter toward the middle.
    float turn = atan(dot(q, vec3(0.0, 1.0, 0.0)), dot(q, cross(vec3(0.0, 1.0, 0.0), n))), wound = smoothstep(-0.08, 0.08, snoise(vec3(cos(turn + f * 5.0) * 1.6, sin(turn + f * 5.0) * 1.6, f * 6.0 + float(i) * 9.0)));
    vec3 s = uStorm[i].w > 0.0 ? mix(vec3(0.030, 0.022, 0.150), vec3(0.120, 0.085, 0.420), wound) : mix(vec3(0.030, 0.090, 0.330), vec3(0.075, 0.180, 0.500), wound);
    c = mix(c, s, smoothstep(1.03, 0.97, f));
    c = mix(c, vec3(0.160, 0.200, 0.560), (smoothstep(1.13, 1.09, f) - smoothstep(1.03, 0.97, f)) * 0.8);
  }
  return c;
}

vec4 over(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }

vec4 look(vec3 d, float px, vec3 up, vec3 ea, vec3 eb) {
  float b = dot(d, uPlanet), cc = dot(uPlanet, uPlanet) - 1.0, q = b * b - cc;
  vec4 globe = vec4(0.0); float tP = 1e9;
  float miss = sqrt(max(dot(uPlanet, uPlanet) - b * b, 0.0)); // how near the ray goes to its middle
  vec3 limb = normalize(d * b - uPlanet);
  float day = smoothstep(-0.05, 0.55, dot(limb, uSun));
  if (q > 0.0) {
    tP = b - sqrt(q);
    vec3 n = normalize(d * tP - uPlanet);
    vec3 m = vec3(dot(n, ea), dot(n, up), dot(n, eb));
    float mu = clamp(dot(n, -d), 0.0, 1.0), s = dot(n, uSun);
    // A hard line between day and night, and two flat steps of day.
    float sun = smoothstep(0.02, 0.10, s) * (0.42 + 0.33 * smoothstep(0.24, 0.30, s) + 0.25 * smoothstep(0.3, 1.0, s));
    // The rings' shadow on it.
    float k = -dot(n, up) / dot(uSun, up);
    if (k > 0.0) sun *= 1.0 - 0.94 * rings(length(n + uSun * k), 0.004 + 0.012 * k).x;
    vec3 tops = cloudTops(m), c = tops * sun * (0.50 + 0.50 * pow(mu, 0.45));
    c += vec3(0.40, 0.66, 1.0) * pow(1.0 - mu, 6.0) * smoothstep(0.0, 0.45, s) * 0.85;
    c += tops * vec3(0.020, 0.018, 0.026) * smoothstep(0.02, -0.3, s);        // ringshine on the night
    globe = vec4(c * 0.50, 1.0);
  }
  // Its air, past the edge: thin, blue, and gone on the night side.
  float up_ = max(miss - 1.0, 0.0);
  vec4 air = vec4(vec3(0.36, 0.64, 1.0) * (0.55 * exp(-up_ * 170.0) + 0.035 * exp(-up_ * 30.0)) * day, 0.0);
  air.a = exp(-up_ * 160.0) * 0.5 * day;

  vec4 near = vec4(0.0), behind = vec4(0.0);
  float t = dot(uPlanet, up) / dot(d, up);
  if (t > 0.0) {
    vec3 at = d * t - uPlanet; float r = length(at);
    vec2 g = rings(r, px * t / max(abs(dot(d, up)), 0.05));
    if (g.x > 0.0) {
      // The planet's shadow on them, soft at its edge.
      float along = dot(at, uSun), off = length(at - uSun * along);
      float lit = along < 0.0 ? smoothstep(0.975, 1.02, off) : 1.0;
      float glow = 0.62 + 0.55 * pow(max(dot(d, uSun), 0.0), 3.0);
      vec3 c = mix(vec3(0.20, 0.13, 0.66), vec3(0.34, 0.52, 1.0), smoothstep(0.55, 1.05, g.y)) * g.y * glow * (0.006 + lit) * 0.26;
      c += vec3(0.12, 0.18, 0.50) * 0.010 * smoothstep(R2, 1.2, r);                 // planetshine
      vec4 v = vec4(c * g.x, g.x);
      if (t < tP) near = v; else behind = v;
    }
  }
  return over(near, over(globe, q > 0.0 ? behind * 0.0 : over(air, behind)));
}

vec3 dir(vec2 uv) {
  float lon = (uv.x - 0.5) * ${(2 * TURN).toFixed(6)}, lat = mix(${LOW.toFixed(6)}, ${TOP.toFixed(6)}, uv.y);
  return normalize((normalize(uPlanet) * cos(lon) + uU * sin(lon)) * cos(lat) + uW * sin(lat));
}
void main() {
  vec3 up = uAxis, ea = normalize(uPlanet - up * dot(uPlanet, up)), eb = cross(up, ea);
  const vec2 px = vec2(1.0 / ${WIDE}.0, 1.0 / ${HIGH}.0);
  vec4 c = vec4(0.0);
  for (int i = 0; i < uLoops.y; i++) c += look(dir(vUv + px * (vec2(float(i % 2), float(i / 2)) * 0.5 - 0.25)), ${(2 * TURN / WIDE).toFixed(8)}, up, ea, eb);
  c *= 0.25;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.02), min(vUv, 1.0 - vUv));
  c *= edge.x * edge.y;
  c.rgb = max(c.rgb + (h1(dot(vUv, vec2(913.7, 5171.3))) - 0.5) * 0.004 * step(0.002, c.r), 0.0);
  gl_FragColor = c;
  #include <colorspace_fragment>
}`

/**
 * Paints the sky, in pieces, onto `targets`, which are the caller's to free.
 * Returns the cube and the planet's picture. `at` is layout()'s, `centre` the nebula's.
 */
export function* skyArt(renderer, targets, at, centre) {
  const kit = painter(renderer)
  // The storms, on the planet's own frame: where, how big, violet (+) or pale (-).
  const storm = (lon, lat, r) => new THREE.Vector4(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), r)
  const uStorm = { value: [storm(3.42, 0.17, 0.088), storm(3.75, 0.52, -0.045), storm(3.93, 0.50, -0.036), storm(2.75, 0.44, -0.040), storm(3.35, -0.55, -0.048), storm(2.35, -0.52, -0.040)] }
  const v = x => ({ value: x })
  const flow = kit.shader(FLOW_FRAG, { uStorm })
  const planet = kit.shader(PLANET_FRAG, { uStorm, uLoops: v(new THREE.Vector2(56, 4)), tFlow: v(null), uPlanet: v(at.planet.clone().multiplyScalar(DIST)), uU: v(at.u), uW: v(at.w), uAxis: v(at.axis), uSun: v(at.sun) })
  const heart = V(-1, 0.1, 0.4); heart.addScaledVector(at.galaxy, -heart.dot(at.galaxy)).normalize()
  const cubeMat = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: CUBE_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uCentre: v(centre), uAxis: v(at.axis), uGalaxy: v(at.galaxy), uSun: v(at.sun), uHeart: v(heart) },
  })
  const cube = new THREE.WebGLCubeRenderTarget(FACE, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const picture = new THREE.WebGLRenderTarget(WIDE, HIGH, { colorSpace: THREE.SRGBColorSpace, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 })
  targets.push(cube, picture)
  const wind = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping })
  const scene = new THREE.Scene(), ball = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), cubeMat)
  scene.add(ball)
  try {
    renderer.setRenderTarget(cube)
    renderer.compile(scene, new THREE.Camera())
    yield* takeUp(renderer)
    const eyes = new THREE.CubeCamera(0.1, 100, cube)
    eyes.coordinateSystem = renderer.coordinateSystem
    eyes.updateCoordinateSystem()
    cube.texture.generateMipmaps = false
    renderer.initRenderTarget(cube)
    for (let i = 0; i < 6; i++) {
      if (i === 5) cube.texture.generateMipmaps = true
      renderer.setRenderTarget(cube, i)
      renderer.render(scene, eyes.children[i])
      yield fence(renderer)
    }
    kit.paint(flow, wind)
    planet.uniforms.tFlow.value = wind.texture
    yield fence(renderer)
    picture.scissorTest = true
    const parts = 12
    for (let i = 0; i < parts; i++) {
      picture.texture.generateMipmaps = i === parts - 1
      picture.scissor.set(0, i * HIGH / parts, WIDE, HIGH / parts)
      kit.paint(planet, picture)
      yield fence(renderer)
    }
    return { cube: cube.texture, picture: picture.texture }
  } finally { ball.geometry.dispose(); cubeMat.dispose(); wind.dispose(); kit.done() }
}

// ----------------------------------------------------------------- what is hung

/** The planet, the stars and the sun, to go in a scene. `uPicture` and `uSize` (px to a star) are the caller's to fill in. */
export function skyObjects(at, { uPicture, uSize }) {
  const out = []
  const add = (Kind, geo, order, params) => {
    const o = new Kind(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, ...params }))
    o.frustumCulled = false
    o.renderOrder = order
    out.push(o)
    return o
  }

  // Stars: most of them faint, more of them toward the galaxy; and in the rings' plane, far-off grit.
  const rng = mulberry32(0x57a25), pos = [], col = [], size = []
  const put = (d, r, g, b, s) => { pos.push(d.x * 10, d.y * 10, d.z * 10); col.push(r, g, b); size.push(s) }
  const dir = () => { const z = 2 * rng() - 1, a = 6.2832 * rng(), q = Math.sqrt(1 - z * z); return V(q * Math.cos(a), z, q * Math.sin(a)) }
  const heat = [[0.80, 0.66, 1], [0.92, 0.88, 1], [1, 0.98, 0.95], [0.82, 0.92, 1], [0.58, 0.76, 1]]
  for (let i = 0; i < 9000; i++) {
    const d = dir(), inBand = i > 4200
    if (inBand) d.addScaledVector(at.galaxy, -d.dot(at.galaxy) * (1 - 0.30 * rng() ** 2 - 0.05)).normalize()
    const m = rng() ** (inBand ? 9 : 6), [r, g, b] = heat[Math.min(4, (rng() * 5) | 0)], l = (inBand ? 0.07 : 0.10) + 0.72 * m
    put(d, r * l, g * l, b * l, 1.25 + 1.9 * m)
  }
  for (let i = 0; i < 2600; i++) {
    const d = dir(); d.addScaledVector(at.axis, -d.dot(at.axis)).normalize().addScaledVector(at.axis, -0.004 - 0.10 * rng() ** 2.5).normalize()
    const l = 0.05 + 0.16 * rng() ** 4
    put(d, l * 0.66, l * 0.78, l, 1.2)
  }
  const stars = new THREE.BufferGeometry()
  for (const [name, a, k] of [['position', pos, 3], ['color', col, 3], ['size', size, 1]]) stars.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
  add(THREE.Points, stars, -10, {
    uniforms: { uSize }, blending: THREE.AdditiveBlending,
    vertexShader: FAR + 'attribute vec3 color; attribute float size; uniform float uSize; varying vec3 vC; void main() { float s = size * uSize; vC = color * min(s / 1.4, 1.0); gl_PointSize = max(s, 1.4); gl_Position = far(position); }',
    fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * smoothstep(1.0, 0.25, r), 1.0);' + OUT + '}',
  })

  // The planet and its rings: a piece of a ball, wearing the picture.
  const patch = new THREE.BufferGeometry(), p = [], uv = [], idx = [], nu = 24, nv = 16
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const lon = (2 * i / nu - 1) * TURN, lat = LOW + (TOP - LOW) * j / nv
    const d = at.planet.clone().multiplyScalar(Math.cos(lon)).addScaledVector(at.u, Math.sin(lon)).multiplyScalar(Math.cos(lat)).addScaledVector(at.w, Math.sin(lat))
    p.push(d.x * 10, d.y * 10, d.z * 10); uv.push(i / nu, j / nv)
    if (i < nu && j < nv) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1) }
  }
  patch.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  patch.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  patch.setIndex(idx)
  // Its uv is worked out again at each pixel: between the corners of so coarse a mesh it would bend.
  add(THREE.Mesh, patch, -9, {
    uniforms: { uPicture, uP: { value: at.planet }, uU: { value: at.u }, uW: { value: at.w } }, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: FAR + 'varying vec3 vD; void main() { vD = position; gl_Position = far(position); }',
    fragmentShader: `uniform sampler2D uPicture; uniform vec3 uP, uU, uW; varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec2 uv = vec2(atan(dot(d, uU), dot(d, uP)) / ${(2 * TURN).toFixed(6)} + 0.5, (asin(clamp(dot(d, uW), -1.0, 1.0)) - ${LOW.toFixed(6)}) / ${(TOP - LOW).toFixed(6)});
        gl_FragColor = texture2D(uPicture, uv);${OUT}}`,
  })

  // The sun: small, far too bright to look at, and a little glare.
  const s = at.sun, r = V(0, 1, 0).cross(s).normalize(), t = s.clone().cross(r), g = new THREE.BufferGeometry(), half = 0.30
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]], q = c.map(([a, b]) => s.clone().addScaledVector(r, a * half).addScaledVector(t, b * half).multiplyScalar(10))
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.flatMap(d => d.toArray()), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(c.flat(), 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  add(THREE.Mesh, g, -8, {
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: FAR + 'varying vec2 vP; void main() { vP = uv; gl_Position = far(position); }',
    fragmentShader: `varying vec2 vP;
      void main() {
        float r = length(vP) * ${half.toFixed(2)}, e = smoothstep(1.0, 0.35, length(vP));
        float a = atan(vP.y, vP.x), rays = 0.75 + 0.25 * sin(a * 6.0 + 0.7) * sin(a * 11.0);
        vec3 c = vec3(0.90, 0.96, 1.0) * 9.0 * smoothstep(0.0125, 0.0100, r);
        c += vec3(0.66, 0.80, 1.0) * (0.00016 / (r * r + 0.00028) * rays + 0.020 * exp(-r * 13.0)) * e;
        gl_FragColor = vec4(c, 1.0);${OUT}}`,
  })
  return out
}

/**
 * The sun, the nebula and the planet as a body feels them: three soft glows, far
 * brighter than they are drawn. Only for the reflection the suits and the guns
 * wear, which is all that lights a suit: it is what makes one cold and white on
 * the sun's side, and violet or blue on the others.
 */
export function skyLights(at, centre) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uSun: { value: at.sun }, uCentre: { value: centre }, uPlanet: { value: at.planet } },
    vertexShader,
    fragmentShader: `uniform vec3 uSun, uCentre, uPlanet; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = vec3(0.70, 0.88, 1.15) * 2.6 * pow(max(dot(d, uSun), 0.0), 10.0);
        c += vec3(0.42, 0.16, 1.0) * 0.75 * pow(max(dot(d, uCentre), 0.0), 3.0) + vec3(0.08, 0.26, 1.0) * 0.60 * pow(max(dot(d, uPlanet), 0.0), 3.0);
        gl_FragColor = vec4(c + vec3(0.02, 0.05, 0.12), 1.0);
      }`,
  }))
  o.frustumCulled = false
  o.renderOrder = 1
  return o
}
