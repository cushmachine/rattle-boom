import * as THREE from 'three'
import { DIES, ENDS, NEAR, PANEL, STANDS } from './bars.js'

// How the station's surfaces are lit (src/station.js): three's own standard
// material, with four things put in by hand.
//
//   neon      the corner bars, worked out rather than lamped. Each is a long
//             straight line of light, and what a line gives a point is one
//             divide, so four of them cost less than one point light and the
//             light count never moves. It goes through the bumped normal, so an
//             edge that faces a bar picks it up.
//   room      a reflection taken from a cube map is the reflection as seen from
//             where the map was taken, which on a flat wall slides about like a
//             sticker. The tube is simple enough to intersect (two planes and two
//             cylinders, or a box in a spoke), so each ray is followed to the
//             wall it would hit and the map is asked about THAT point.
//   haze      three's fog, but coloured by which gate's half it is in.
//   sun       none. The directional lights stand in for a room's glow on every
//             other map, and in here they came through the hull.

/** Neon as a tube set in a corner: full strength along its middle, a little less where it meets the walls. */
export function tubeMaterial(mat) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec2 vAcross;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAcross = position.xy;')
    sh.fragmentShader = 'varying vec2 vAcross;\n' + sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.02, 0.40, min(abs(vAcross.x), abs(vAcross.y))));')
  }
}

/** Shared by every station material, so a frame sets each once. */
export const shared = {
  uNeon: { value: new THREE.Color() },
  uHazeA: { value: new THREE.Color() },   // cyan's half
  uHazeB: { value: new THREE.Color() },   // amber's
  uAmber: { value: new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2) }, // which way amber's gate is
  uTime: { value: 0 },
  uMark: { value: 0 },                    // how far a pilot stands out of the haze (model.js)
  uPlanetAt: { value: new THREE.Vector3() }, // DEEP's: which way its planet and its nebula are, for the suits (model.js)
  uNebulaAt: { value: new THREE.Vector3() },
}

const ROOM = /* glsl */ `
uniform vec3 uProbe;
uniform vec4 uTube;   // ring: inner, outer radius, half height, 0. Spoke: half width, reach, half height, 1 along x or 2 along z
varying vec3 vW;
vec3 stHit(vec3 p, vec3 r) {
  float y = abs(r.y) < 1e-4 ? 1e-4 : r.y;
  float t = ((y > 0.0 ? uTube.z : -uTube.z) - p.y) / y;
  if (uTube.w < 0.5) {
    float a = dot(r.xz, r.xz) + 1e-6, b = dot(p.xz, r.xz), k = dot(p.xz, p.xz);
    float q = b * b - a * (k - uTube.y * uTube.y);
    t = min(t, (sqrt(max(q, 0.0)) - b) / a);
    q = b * b - a * (k - uTube.x * uTube.x);
    if (q > 0.0 && b < 0.0) t = min(t, max((-b - sqrt(q)) / a, 0.0));
  } else {
    vec2 h = uTube.w < 1.5 ? uTube.yx : uTube.xy;
    vec2 d = vec2(abs(r.x) < 1e-4 ? 1e-4 : r.x, abs(r.z) < 1e-4 ? 1e-4 : r.z);
    vec2 s = (sign(d) * h - p.xz) / d;
    t = min(t, min(s.x, s.y));
  }
  return p + r * max(t, 0.0);
}
`
export const NEON = /* glsl */ `
uniform vec3 uNeon;
// c: where, across the tube. n: which way it faces, across the tube. The bars
// stand a hand proud of the corner, which is what lets one light the wall it is on.
// The numbers are bars.js's, which the pilots are lit by too.
float stBar(vec2 n, vec2 d) { float q = dot(d, d); return max(dot(n, d), 0.0) / ((q + ${NEAR}) * (1.0 + q * ${DIES})); }
float stNeon(vec2 c, vec2 n, vec3 box) {
  vec2 a = vec2(box.x + ${STANDS}, box.y - ${STANDS}); float b = box.z - ${STANDS}, e = 0.0;
  vec2 d;
  d = vec2(a.x, b) - c;  e += stBar(n, d);
  d = vec2(a.x, -b) - c; e += stBar(n, d);
  d = vec2(a.y, b) - c;  e += stBar(n, d);
  d = vec2(a.y, -b) - c; e += stBar(n, d);
  return e;
}
`
export const HAZE = /* glsl */ `
uniform vec3 uHazeA, uHazeB; uniform vec2 uAmber;
vec3 stHaze(vec3 p) { return mix(uHazeA, uHazeB, smoothstep(-0.55, 0.55, dot(mix(cameraPosition.xz, p.xz, 0.6), uAmber) / 58.0)); }
`

const VERT_PARS = /* glsl */ `
attribute vec4 aTan;
varying vec3 vW, vT, vB; varying vec2 vS;
#if defined(ST_WALL) || defined(ST_STENCIL)
  attribute vec4 aSec, aLoc, aVar;
  varying vec4 vSec, vLoc, vVar;
#endif
#ifdef ST_ROCK
  attribute vec4 aLoc;
  varying vec4 vLoc;
#endif
#ifdef ST_HALL
  varying vec2 vFlat;   // across the wall it is on, m
#endif
`
const VERT = /* glsl */ `
vW = (modelMatrix * vec4(position, 1.0)).xyz;
vS = uv;
vT = (modelViewMatrix * vec4(aTan.xyz, 0.0)).xyz;
vB = cross(vNormal, vT) * aTan.w;
#if defined(ST_WALL) || defined(ST_STENCIL)
  vSec = aSec; vLoc = aLoc; vVar = aVar;
#endif
#ifdef ST_HALL
{
  vec3 n = abs(mat3(modelMatrix) * normal);
  vFlat = n.x > max(n.y, n.z) ? vW.zy : n.y > n.z ? vW.xz : vW.xy;
}
#endif
#ifdef ST_ROCK
  vLoc = aLoc;
#endif
`

export const SLOPE = /* glsl */ `
float stAo = 1.0;
// Slopes are kept as square roots: eight bits then go where a polished plate
// needs them, near flat, and its reflections do not break into terraces.
vec2 stSlope(vec2 e) { e = e * 2.0 - 1.004; return e * abs(e); }
`
export const BARS = /* glsl */ `  // How much of a stretch f long at x is bar, for bars from a to b in every 1:
  // worked out, not sampled, so a grating too fine to see is an even grey.
  float stBars(float x, float a, float b, float f) {
    float w = min(b - a, 1.0); vec2 e = x - a + vec2(0.5, -0.5) * f;
    vec2 s = floor(e) * w + min(fract(e), w);
    return mix(clamp((s.x - s.y) / f, 0.0, 1.0), w, smoothstep(0.35, 0.8, f));
  }
`
const FRAG_PARS = /* glsl */ `
varying vec3 vT, vB; varying vec2 vS;
uniform sampler2D uA, uB, uGrain;
#if defined(ST_WALL) || defined(ST_STENCIL)
  uniform vec3 uAccent; uniform vec2 uAccentBox;
  varying vec4 vSec, vLoc, vVar;
#endif
#ifdef ST_ROCK
  varying vec4 vLoc;
#endif
#ifdef ST_HALL
  uniform sampler2D uLit, uDir; uniform vec3 uLamp, uAmbient, uGateA, uGateB; uniform float uGateAt, uHold;
  uniform vec4 uCarry;  // the lamp you carry: where, and how strong
  varying vec2 vFlat;
  // The air in front of a gate, lit by it: what a point of light scatters toward
  // you along the whole of the ray, which has an answer in one line.
  vec3 stGlow(vec3 to) {
    float L = length(to); vec3 d = to / L, e = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      vec3 q = cameraPosition - vec3(0.0, 0.0, i == 0 ? -uGateAt : uGateAt);
      float b = dot(q, d), h = sqrt(max(dot(q, q) - b * b, 0.0) + 190.0);
      e += (i == 0 ? uGateA : uGateB) * (atan((L + b) / h) - atan(b / h)) / h;
    }
    return e;
  }
#endif
#ifdef ST_GRATE
${BARS}#endif
${SLOPE}`

// The surface: colour, roughness, bareness, slope. LATTICE's girders wear it too (yard-mat.js).
export const SURFACE = /* glsl */ `
// Where on the close-up grain: a map whose plates are not laid to scale has its own (chamber-mat.js).
#ifndef ST_FINE
  #define ST_FINE vS * 8.0
#endif
#if defined(ST_WALL) && defined(ST_HALL)
  // BLOCKS: aSec is the paint, and how dirty; aVar as below.
  vec4 kA = texture2D(uA, vS, -0.4), kB = texture2D(uB, vS, -0.4);
  if (vVar.w < -0.5) { kA = vec4(0.502, 0.502, 0.42, 1.0); kB = vec4(0.20, 0.20, 0.20, 0.7); }
  vec4 gN = texture2D(uGrain, vS * 8.0 + vVar.w);
  vec4 gF = texture2D(uGrain, vec2(dot(vW, vec3(0.031, 0.022, 0.015)), dot(vW, vec3(-0.012, 0.029, 0.034))));
  // Grime has run a little way from the edges of each plate, and only here and there.
  float run = texture2D(uGrain, vFlat * vec2(0.17, 0.011) + vVar.w).a;
  float dirt = smoothstep(0.50, 0.85, run) * smoothstep(0.45, 0.65, gF.a) * vSec.w;
  stAo = kA.a * vLoc.w;
  diffuseColor.rgb = kB.rgb * mix(vSec.rgb, vec3(0.75), kB.a * 0.75) * vVar.x * (0.74 + 0.52 * gF.a) * (0.86 + 0.28 * gN.a) * (1.0 - 0.32 * dirt);
  metalnessFactor = kB.a;
  roughnessFactor = clamp(kA.b + vVar.y + (gF.b - 0.5) * 0.35 + (gN.b - 0.5) * 0.14 + dirt * 0.2, 0.2, 1.0);
  vec2 slope = stSlope(kA.rg) + stSlope(gN.rg) * 0.05;
#elif defined(ST_WALL)
  vec4 kA = texture2D(uA, vS, -0.4), kB = texture2D(uB, vS, -0.4);
  if (vVar.w < -0.5) { kA = vec4(0.502, 0.502, 0.36, 1.0); kB = vec4(0.052, 0.057, 0.065, 0.75); }  // a rail, a frame: plain metal
  vec4 gN = texture2D(uGrain, ST_FINE + vVar.w);
  // The same grain again, huge and off the world instead of the plate: it runs
  // on over the joints, which is what stops the plates reading as tiles.
  vec4 gF = texture2D(uGrain, vec2(dot(vW, vec3(0.061, 0.043, 0.029)), dot(vW, vec3(-0.023, 0.057, 0.067))));
  stAo = kA.a;
  diffuseColor.rgb = kB.rgb * vVar.x * (0.62 + 0.76 * gF.a) * (0.8 + 0.4 * gN.a);
  metalnessFactor = kB.a;
  roughnessFactor = clamp(kA.b + vVar.y + (gF.b - 0.5) * 0.55 + (gN.b - 0.5) * 0.16 - 0.12, 0.16, 1.0);
  vec2 slope = stSlope(kA.rg) + stSlope(gN.rg) * 0.03;
#endif
#ifdef ST_ROCK
  vec4 kA = texture2D(uA, vS), kB = texture2D(uB, vS);
  vec4 kC = texture2D(uA, vS.yx * 3.7 + 0.31);
  float rim = smoothstep(0.30, 0.0, vLoc.w - (kB.a - 0.35) * 0.5);   // chipped along the edges, not ruled
  stAo = kA.a * mix(1.0, kC.a, 0.5);
  diffuseColor.rgb = kB.rgb * vLoc.rgb * mix(1.25, 2.1, rim);
  metalnessFactor = 0.12;
  roughnessFactor = clamp(kA.b + (kC.b - 0.6) * 0.3 + 0.10, 0.45, 1.0);
  vec2 slope = (kA.rg * 2.0 - 1.0) + (kC.gr * 2.0 - 1.0) * 0.45;   // sampled with u and v swapped, so its slope is too
#endif
#if defined(ST_STENCIL) && !defined(ST_GRATE)
  vec4 kB = texture2D(uB, vS);
  #ifndef ST_WEAR
    #define ST_WEAR vW.xy * 0.31 + vW.z * 0.23
  #endif
  vec4 gN = texture2D(uGrain, ST_WEAR);
  #ifdef ST_HALL
    diffuseColor.rgb = kB.rgb * vSec.rgb;
  #else
    diffuseColor.rgb = kB.rgb * 0.62;
  #endif
  diffuseColor.a = kB.a * smoothstep(0.34, 0.52, gN.a + 0.12) * 0.72;
  if (diffuseColor.a < 0.01) discard;
#endif
#ifdef ST_STENCIL
  vec2 slope = vec2(0.0);
#endif
#ifdef ST_GRATE
{
  // vS is metres along the channel and across it. A bar has a depth, so it
  // hides more the more you look along the channel, and what you see is its side.
  const vec2 pitch = vec2(0.15, 0.25), wide = vec2(0.028, 0.022); const float deep = 0.035;
  vec3 eye = -normalize(vViewPosition); float down = max(-dot(eye, normalize(vNormal)), 0.05);
  vec2 lean = vec2(dot(eye, normalize(vT)), dot(eye, normalize(vB))) / down * deep;
  vec2 f = max(1.6 * fwidth(vS) / pitch, 1e-3), x = vS / pitch, a = (-0.5 * wide - max(lean, 0.0)) / pitch, b = (0.5 * wide - min(lean, 0.0)) / pitch, h = 0.5 * wide / pitch;
  float top = 1.0 - (1.0 - stBars(x.x, -h.x, h.x, f.x)) * (1.0 - stBars(x.y, -h.y, h.y, f.y));
  float all = 1.0 - (1.0 - stBars(x.x, a.x, b.x, f.x)) * (1.0 - stBars(x.y, a.y, b.y, f.y));
  diffuseColor = vec4(vSec.rgb * mix(0.3, 1.0, top / max(all, 1e-3)), all);
}
#endif
#ifdef ST_GLASS
  vec2 slope = vec2(0.0);
#endif
`
export const NORMAL = /* glsl */ `
#ifndef ST_GLASS
  normal = normalize(normalize(vT) * slope.x + normalize(vB) * slope.y + normal * sqrt(max(1.0 - dot(slope, slope), 0.05)));
  // Bumps finer than a pixel do not go away, they get rougher. Without this
  // every bolt across the ring twinkled.
  vec3 dnx = dFdx(normal), dny = dFdy(normal);
  float spread = clamp(0.5 * (dot(dnx, dnx) + dot(dny, dny)) - 0.004, 0.0, 0.18);
  roughnessFactor = sqrt(sqrt(min(pow(roughnessFactor, 4.0) + spread, 1.0)));
#endif
`
const LIGHT = /* glsl */ `
vec3 wN = inverseTransformDirection(geometryNormal, viewMatrix);
#ifdef ST_HALL
{
  // Every lamp and both gates, with the blocks in their way, are in a light map
  // (hall.js), and beside it which way the light mostly came, for the bumps.
  vec3 lit = texture2D(uLit, vLoc.xy).rgb, dir = texture2D(uDir, vLoc.xy).xyz;
  lit /= 1.0 + max(dot(lit, vec3(0.3, 0.5, 0.2)) - 1.2, 0.0) * uHold; // a block full in a floodlight stays concrete
  float one = length(dir) + 1e-5;
  dir /= one;
  float flat_ = dot(inverseTransformDirection(normalize(vNormal), viewMatrix), dir);
  float bend = clamp(dot(wN, dir) / max(flat_, 0.2), 0.25, 2.2);
  irradiance = uAmbient + lit * mix(1.0, bend, 0.85) + mix(uLamp, uAccent, vLoc.z) * vVar.z;
  vec3 to = uCarry.xyz - vW; float d2 = max(dot(to, to), 1e-4);
  irradiance += uLamp * max(dot(wN, to), 0.0) * uCarry.w / (sqrt(d2) * (d2 + 6.0));
}
#elif defined(ST_WALL) || defined(ST_STENCIL)
{
  irradiance = vec3(dot(irradiance, vec3(0.33))) * vec3(1.0, 1.0, 1.03) * 6.8;  // a grey working light, so the paint keeps its colour
  irradiance += uNeon * stNeon(vSec.xy, vec2(dot(wN.xz, vSec.zw), wN.y), uTube.w < 0.5 ? uTube.xyz : vec3(-uTube.x, uTube.x, uTube.z));
  float s = vLoc.y - abs(vLoc.x);                       // the lit seam at the panel's end
  irradiance += uNeon * 0.20 / (s * s * 2.2 + 0.32);
  vec2 q = abs(vLoc.zw) - uAccentBox;                   // the band or the gate let into this stretch
  float a = length(max(q, 0.0));
  irradiance += uAccent * (${PANEL[0]} / (a * a * ${PANEL[1]} + ${PANEL[2]}) * smoothstep(${ENDS[0]}.0, ${ENDS[1]}.0, a) + vVar.z);
}
#endif
#ifdef ST_ROCK
{
  float a = max(length(vW.xz), 1e-3);
  irradiance = mix(irradiance, vec3(dot(irradiance, vec3(0.33))), 0.6) * 0.7;
  irradiance += uNeon * 1.3 * stNeon(vec2(a, vW.y), vec2(dot(wN.xz, vW.xz) / a, wN.y), uTube.xyz);
}
#endif
#ifndef ST_STENCIL
{
  vec3 fill = textureCubeUV(envMap, stHit(vW, wN) - uProbe, 1.0).rgb;
  iblIrradiance += PI * mix(fill, vec3(dot(fill, vec3(0.3, 0.5, 0.2))), 0.35) * 0.42;
  vec3 wR = reflect(normalize(vW - cameraPosition), wN);
  vec3 at = stHit(vW, wR);
  // What is close to the plate is sharp in it, what is far is smeared.
  float near = clamp(distance(at, vW) / max(distance(at, uProbe), 1.0), 0.35, 1.0);
  radiance += textureCubeUV(envMap, at - uProbe, material.roughness * mix(1.0, near, 0.7)).rgb * envMapIntensity;
}
#endif
`
const OCCLUDE = /* glsl */ `
  reflectedLight.indirectDiffuse *= stAo;
  reflectedLight.directDiffuse *= mix(1.0, stAo, 0.6);
  #ifdef ST_WALL
    reflectedLight.directSpecular *= stAo * 0.12;   // the gates' lamps are a point, and gates are not
  #endif
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), stAo, material.roughness);
`
// Before the tone mapping and the encoding, which happen here when there is no
// composer to do them (main.js): both are about light, not about screen values.
const FOG = /* glsl */ `
#include <opaque_fragment>
{
  // Nothing on a wall may reach the bloom's threshold (main.js): a tube caught
  // full in the polish is a highlight, not a lamp.
  float l = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor.rgb /= 1.0 + max(l - 0.30, 0.0) * 1.5;
}
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, stHaze(vW)
  #ifdef ST_GLASS
    * 0.0
  #endif
  , smoothstep(fogNear, fogFar, vFogDepth));
#endif
#ifdef ST_HALL
  gl_FragColor.rgb += stGlow(vW - cameraPosition)
  #if defined(ST_STENCIL) && !defined(ST_GRATE)
    * 0.0
  #endif
  ;
#endif
`

/**
 * One of the station's materials. `kind` is WALL, ROCK, GLASS, STENCIL or GRATE
 * (a stencil too, but for what is on it);
 * `uniforms` are the material's own, on top of the shared ones. Its textures live
 * in `mat.station`, not on the material: they are the station's to free. `hall`
 * is BLOCKS's version: painted, and lit off a light map instead of by its neon.
 */
export function stationMaterial(kind, uniforms, params = {}, hall = false) {
  const mat = new THREE.MeshStandardMaterial(params)
  mat.station = { ...shared, ...uniforms }
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, mat.station)
    const flag = `#define ST_${kind}\n${kind === 'GRATE' ? '#define ST_STENCIL\n' : ''}${hall ? '#define ST_HALL\n' : ''}`
    sh.vertexShader = flag + VERT_PARS + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT)
    let f = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + ROOM + NEON + HAZE + FRAG_PARS)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + SURFACE)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <lights_fragment_maps>', LIGHT)
      .replace('#include <aomap_fragment>', OCCLUDE)
      .replace('#include <opaque_fragment>', FOG)
      .replace('#include <fog_fragment>', '')
    if (kind !== 'ROCK') f = f.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('( NUM_DIR_LIGHTS > 0 )', '( 0 > 0 )'))
    // The light map has the gates in it, and the lamp you carry is uCarry.
    if (hall) f = f.replace('( NUM_POINT_LIGHTS > 0 )', '( 0 > 0 )')
    sh.fragmentShader = flag + f
  }
  mat.customProgramCacheKey = () => 'station-' + kind + hall
  return mat
}
