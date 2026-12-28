import * as THREE from 'three'
import { SLOPE, SURFACE, NORMAL } from './station-mat.js'
import { LIGHT } from './quarry-mat.js'
import { PROBE } from './station.js'

// How LATTICE's frame is lit (src/yard.js): TORUS's plating (station-mat.js) under
// DEEP's sky (quarry-mat.js), and the frame's shadow on itself.
//
// That shadow is the picture of this map, so it is not in a light map: on five
// hectares of plate a texel would be a hand wide. It is worked out. Everything
// that casts is a box and the sun is one direction, so for a point the question is
// how far the way to the sun passes from the nearest edge of each box, which has
// an answer in a few lines, and is as sharp close up as you like and as soft from
// far off as the sun is wide. Each piece of plate is told the few boxes that could
// be in its way (Yard._who), never more than eight.

/** A Sheet's or a Frame's corners as they are, in the world's own axes. BIG STAR's too (chamber-mat.js). */
export const VERT = /* glsl */ `
attribute vec4 aTan, aSec, aLoc, aVar;
varying vec3 vW, vN, vT, vB; varying vec2 vS; varying vec4 vLoc, vVar; flat varying vec4 vSec;
void main() {
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normal; vT = aTan.xyz; vB = cross(vN, vT) * aTan.w;
  vS = uv; vSec = aSec; vLoc = aLoc; vVar = aVar;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`

/** What a box does to light from afar. soft(n): how wide the edge of a shadow is, thrown from n metres off. */
const PAST = /* glsl */ `
/** How much of the sun a box lets by: 1 all, 0 none. p from its middle, d the way to the sun, h its half sides. */
float past(vec3 p, vec3 d, vec3 h, float px) {
  vec3 inv = 1.0 / mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6))), a = (-h - p) * inv, b = (h - p) * inv, lo = min(a, b), hi = max(a, b);
  float n = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
  if (f < 0.02) return 1.0;
  vec3 e = abs(d);
  float dn = n == lo.x ? e.x : n == lo.y ? e.y : e.z, df = f == hi.x ? e.x : f == hi.y ? e.y : e.z;
  float w = soft(max(n, 0.0)) + px;
  return smoothstep(w, -w, (f - n) * dn * df / sqrt(dn * dn + df * df));
}
`

/** `beams`, `cubes`: how many of each cast. */
const frag = (beams, cubes) => LIGHT + SLOPE + /* glsl */ `
#include <cube_uv_reflection_fragment>
uniform sampler2D uA, uB, uGrain, uEnv;
uniform vec3 uBeam[${beams}], uBeamH[${beams}], uSunIn[${cubes}], uNeon[3], uHub; uniform vec3 uSteel; uniform vec4 uCube[${cubes}], uTurn[${cubes}], uFrame;
varying vec3 vT, vB; varying vec2 vS;
varying vec4 vLoc;       // how much of the sun a channel lets in, which neon, metres to the nearest inside corner, how open
varying vec4 vVar;       // as on TORUS: tone, roughness, glow, and which plate (or -1, plain metal)
flat varying vec4 vSec;  // eight things in the way, four to a number; the way its beam runs, and which way it faces

float soft(float n) { return n * uFrame.w; }
${PAST}float sunlight(vec3 p) {
  float s = 1.0, px = 0.012 + 0.6 * length(fwidth(p));
  for (int k = 0; k < 2; k++) {
    uint who = uint(k == 0 ? vSec.x : vSec.y); // whole, and up to 2^24: a half added would not fit, and round to another box
    for (int j = 0; j < 4; j++) {
      int i = int(who & 63u) - 1; who >>= 6u;
      if (i < 0) return s;
      if (i < ${beams}) s *= past(p - uBeam[i], uSun, uBeamH[i], px);
      else {
        i -= ${beams};
        vec3 q = p - uCube[i].xyz; vec4 t = uTurn[i];
        s *= past(q + 2.0 * cross(t.xyz, cross(t.xyz, q) + t.w * q), uSunIn[i], vec3(uCube[i].w), px);
      }
    }
  }
  return s;
}
vec3 axis(float i) { return vec3(i < 0.5 ? 1.0 : 0.0, i > 0.5 && i < 1.5 ? 1.0 : 0.0, i > 1.5 ? 1.0 : 0.0); }

void main() {
  vec3 g = normalize(vN), normal = g, eye = normalize(cameraPosition - vW);
  vec4 diffuseColor = vec4(1.0); float metalnessFactor = 0.0, roughnessFactor = 0.7;
  ${SURFACE}
  ${NORMAL}
  vec3 n = normal, c = diffuseColor.rgb * uSteel; float metal = metalnessFactor, rough = roughnessFactor;
  // Amber is a side out here, so TORUS's ochre pipes and yellow tape go to bare metal.
  c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b));
  // How deep a girder is, painted on it: dark bands either side of its light, one on the top deck, two on the middle, three on the lowest.
  float goes = vSec.z > -0.5 ? vSec.z : -2.0 - vSec.z;
  if (goes > -0.5 && abs(goes - 1.0) > 0.5) {
    float t = goes < 0.5 ? vW.x : vW.z, a = abs(t - (floor(t / uFrame.x) + 0.5) * uFrame.x) - 1.75, k = clamp(floor(a / 1.15), 0.0, 1.0 - floor(vW.y / uFrame.x + 0.5));
    float x = abs(a - k * 1.15 - 0.34) - 0.34, w = fwidth(t) * 0.7 + 0.01;
    #ifdef ST_WALL
      // Scuffed through to the steel, and with a thin pale line round it: paint, and not somebody's shadow.
      float on = smoothstep(w, -w, x) * (1.0 - 0.6 * smoothstep(0.88, 1.0, kB.a));
      c = mix(c, vec3(0.10, 0.12, 0.15), 0.7 * smoothstep(w, -w, abs(x - 0.08) - 0.025));
      c = mix(c, c * 0.14 + 0.002, on); metal *= 1.0 - on; rough = mix(rough, 0.85, on);
    #endif
  }
  float s = dot(g, uSun) > 0.0 ? sunlight(vW + g * 0.01) * vLoc.x : 0.0;
  // Out of the sun a pilot is hardly brighter than plate, so there the plate keeps still:
  // its pale parts come down to the rest of it, its bumps lie flatter, and it has little polish.
  float calm = 1.0 - s, tone = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(1.0, min(tone, 0.034 + 0.32 * tone) / max(tone, 1e-4), calm);
  n = normalize(mix(n, g, 0.50 * calm));
  // Under one hard light it is dirty metal and old paint: a third of what a clean one would lose to its polish.
  vec3 body = c * (1.0 - 0.35 * metal) * 1.25;
  float ao = stAo * vLoc.w, open = 1.0 - 0.62 * exp(-max(vLoc.z, 0.0) * 0.55); // past a sliver's edge (MSAA) vLoc is anything, and exp of it was a black screen
  // The gates, from their middles. What stands between is left out: it is little enough.
  vec2 gate = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 to = vec3(0.0, 0.0, i == 0 ? -uGateAt : uGateAt) - vW; float d2 = max(dot(to, to), 1e-6), l = sqrt(d2);
    gate[i] = sqrt(clamp(max(dot(g, to), 0.0) * abs(to.z) / d2 * uFrame.z / (d2 + 60.0), 0.0, 1.0));
  }
  float sun;
  vec3 e = fall(n, g, ao, 1.0, vec4(s, gate, open), sun);
  e += uSunColor * max(-dot(n, uSun), 0.0) * 0.035 * open * ao;      // off the lit faces across the bay
  e += uAmbient * vec3(0.8, 0.95, 1.0) * max(n.z, 0.0) * 0.75 * open * ao;                  // and a little on what amber attacks into, which has no sun
  e = mix(e, e * vec3(0.92, 0.97, 1.08), 1.0 - s);
  vec3 r = reflect(-eye, n);
  float tight = mix(26.0, 5.0, rough), nv = clamp(dot(n, eye), 0.0, 1.0); // a hair over 1, and pow() below has no answer
  vec3 spec = vec3(0.0), F = mix(vec3(0.04), c * 1.6, metal); F += (1.0 - F) * 0.35 * pow(1.0 - nv, 5.0) * (1.0 - rough);
  {
    vec3 h = eye + uSun; h /= max(length(h), 1e-4); float nh = max(dot(n, h), 0.0), a2 = rough * rough * rough * rough, dd = nh * nh * (a2 - 1.0) + 1.0;
    spec += uSunColor * sun * F * a2 / (dd * dd) * 0.10;
  }
  #ifndef ST_STENCIL
    spec += textureCubeUV(uEnv, r, rough).rgb * F * ao * mix(0.30, 1.0, open) * mix(0.20, 1.0, s);
  #endif
  // The fitting round the middle of its beam: a tube lying across this face.
  if (vSec.z > -0.5) {
    vec3 run = axis(vSec.z), N = axis(floor(vSec.w * 0.5)) * (mod(vSec.w, 2.0) * 2.0 - 1.0), U = cross(N, run);
    vec3 mid = mix(floor(vW / uFrame.x + 0.5) * uFrame.x, (floor(vW / uFrame.x) + 0.5) * uFrame.x, run) + N * (uFrame.y + 0.30);
    vec3 d = mid - vW; float along = clamp(-dot(d, U), -2.3, 2.3);
    vec3 to = d + U * along, neon = uNeon[int(vLoc.y + 0.5)]; float l2 = dot(to, to) + 0.05, l = sqrt(l2);
    e += neon * (max(dot(n, to), 0.0) / l2 * 1.7 + 0.10 * max(dot(n, to) / l, 0.0) / (1.0 + l2 * 0.03)) * ao;
    spec += neon * F * pow(max(dot(r, to) / l, 0.0), tight) / (1.0 + l2 * 0.35) * 3.0 * ao;
    e += neon * vVar.z;
  }
  // The hub: a lamp in each corner between its arms. Two of the eight are near enough to any point to tell.
  if (dot(vW, vW) < 3600.0) {
    vec3 q = abs(vW), at = vec3(5.0) * sign(vW + 1e-4), far = q.x < min(q.y, q.z) ? vec3(-1.0, 1.0, 1.0) : q.y < q.z ? vec3(1.0, -1.0, 1.0) : vec3(1.0, 1.0, -1.0);
    for (int i = 0; i < 2; i++) {
      vec3 to = (i == 0 ? at : at * far) - vW; float d2 = max(dot(to, to), 1e-6), l = sqrt(d2);
      e += uHub * max(dot(n, to), 0.0) / l * step(0.0, dot(g, to)) * 26.0 / (d2 + 6.0) * ao * smoothstep(60.0, 30.0, length(vW));
      spec += uHub * F * pow(max(dot(r, to) / l, 0.0), tight) * 14.0 / (d2 + 30.0) * ao;
    }
  }
  gl_FragColor = vec4(done(body * e + spec, 0.095, 3.0), diffuseColor.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** The frame's plating, or with `paint` the stencils on it. `casters`: { beams, cubes }. */
export function frameMaterial(uniforms, { beams, cubes }, paint = false) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag(beams, cubes), uniforms,
    defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1, ENVMAP_TYPE_CUBE_UV: 1, CUBEUV_TEXEL_WIDTH: 1 / (3 * PROBE), CUBEUV_TEXEL_HEIGHT: 1 / (4 * PROBE), CUBEUV_MAX_MIP: (Math.log2(4 * PROBE) - 2).toFixed(1) },
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
  })
}
