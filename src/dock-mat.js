import * as THREE from 'three'
import { VERT } from './yard-mat.js'
import { roomFrag } from './room-mat.js'
import { MILLED, byMatter, v3 } from './barrel-mat.js'
import { CYAN, AMBER } from './world.js'
import { AIR, AIRY, BACK, BORE, CHAMFER, DARK, DEEP, EDGE, FACE, GUARD, HALO, HOLD, HOT, L, LIT, LOCKS, MATTER, OFF, RAKE, RINGS, SEAM, SIZE, STRONG, THICK, THICKER, WASH, WITHIN } from './locks.js'

// How AIRLOCK's docks are lit (src/dock.js): by the lock between them (src/locks.js), five square
// beams to a bay and what shines on its own armour, and next to nothing else. It is worked out here,
// at every pixel, with the shadows of the cargo and the beams themselves standing in the air. How the
// plate is drawn, and what is let into it, is room-mat.js's.

const n2 = x => x.toFixed(2), n4 = x => x.toFixed(4), of = byMatter(MATTER)

/**
 * The five beams of a bay as the eye sees them in the air: how far a look from c to p goes in each, by how thick it is there. A
 * beam has flat sides that all run to one point, so it is where a look comes in by the last of them and goes out by the first. What
 * the great block before the gate keeps dark is a beam from the same point, and is taken off. How thick it is at a depth h from that point goes as the light on
 * a wall there does, h to the power -1.5 (locks.js), and all of that from a depth a to a depth b has an answer: 2 / (sqrt(ab) (sqrt(a) + sqrt(b))) a metre.
 */
export const HAZE = /* glsl */ `
float cut(vec4 a, vec4 b, vec2 h, float from) { // of the way from one to the other, how much has all four over 0 and is past the start of it, by how thin it is there
  vec4 t = a / (a - b + vec4(lessThan(abs(a - b), vec4(1e-5))) * 1e-4);
  vec4 lo = mix(vec4(0.0), t, vec4(lessThan(a, vec4(0.0)))), hi = mix(vec4(1.0), t, vec4(lessThan(b, vec4(0.0))));
  if (any(lessThan(max(a, b), vec4(0.0)))) return 0.0;
  float d = h.y - h.x, m = (from - h.x) / (abs(d) < 1e-4 ? 1e-4 : d), s = max(max(lo.x, lo.y), max(lo.z, lo.w)), e = min(min(hi.x, hi.y), min(hi.z, hi.w));
  if (h.x < from) { if (h.y < from) return 0.0; s = max(s, m); } else if (h.y < from) e = min(e, m);
  if (e <= s) return 0.0;
  vec2 at = sqrt(max(h.x + d * vec2(s, e), 1.0) * ${n4(1 / DEEP)});
  return (e - s) * 2.0 / (at.x * at.y * (at.x + at.y));
}
float beams(vec3 c, vec3 p, float side) {
  const float WIDE = ${n2(BORE * (1 + (L - FACE) / DEEP))}; // half of one at the far wall
  vec2 h = vec2(c.z, p.z) * side + ${n2(DEEP - FACE)}, k = h * ${n4(BORE / DEEP)}, lo = min(c.xy, p.xy), hi = max(c.xy, p.xy); float s = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 to = vec2((i & 1) == 0 ? -1.0 : 1.0, i < 2 ? 1.0 : -1.0), m = max(lo * to, hi * to);
    if (min(m.x, m.y) < ${n2(OFF)} - WIDE) continue; // it never comes near that corner
    vec2 a = c.xy - to * ${n2(OFF)}, b = p.xy - to * ${n2(OFF)};
    s += cut(vec4(k.x - a, k.x + a), vec4(k.y - b, k.y + b), h, ${n2(DEEP)});
  }
  if (max(max(lo.x, lo.y), max(-hi.x, -hi.y)) > WIDE) return s;
  vec2 g = h * ${n4(GUARD.h / (GUARD.at - GUARD.h + DEEP - FACE))};
  return s + cut(vec4(k.x - c.xy, k.x + c.xy), vec4(k.y - p.xy, k.y + p.xy), h, ${n2(DEEP)}) - cut(vec4(g.x - c.xy, g.x + c.xy), vec4(g.y - p.xy, g.y + p.xy), h, ${n2(GUARD.at - GUARD.h + DEEP - FACE)});
}
/** From an eye at c to p, m of beam it goes through. In a corridor it is the bay you look out on that has them, and that goes over as you leave. */
float haze(vec3 c, vec3 p) {
  float w = smoothstep(${n2(FACE - 5)}, ${n2(FACE)}, abs(c.z)), here = c.z < 0.0 ? -1.0 : 1.0, there = p.z < 0.0 ? -1.0 : 1.0, s = 0.0;
  if (w > 0.0) s += w * beams(c, p, here);
  if (w < 1.0) s += (1.0 - w) * beams(c, p, there);
  return ${n2(THICK)} * (1.0 - exp(-clamp(s * min(distance(c, p), 400.0) * ${n4(1 / THICK)}, 0.0, 20.0))); // and down the whole of one it is no thicker than that
}
`

const frag = cubes => roomFrag({
  light: HAZE + /* glsl */ `
uniform vec4 uCube[${cubes}], uCarry; uniform vec3 uLit, uHot, uEdge, uSteel, uNeon[2], uAir; uniform vec2 uGate; uniform float uZoom;
// The dark as what this is made of takes it, and how it takes the light.
#ifdef ST_STENCIL
vec3 dark() { return vec3(${n4(DARK.reduce((a, b) => a + b) / 3)}); }
vec3 sunned() { return vec3(1.0); }
#else
vec3 dark() { return ${of(([dim]) => dim.map((x, i) => x * DARK[i]))}; }
vec3 sunned() { return ${of(m => m[1])}; }
#endif
float S, K, open_, halo_, in_, hot_; vec3 Q; // how much of a beam gets here, its strength, the first again out of what is let in; what the lock puts on its own face; whether it is in a corridor; how near the mouth it came from, 1 at it; and the way to the light

/** locks.js shows(), gain(), inside() and halo(), and the cargo. */
void lock(vec3 p, vec3 g) {
  float side = p.z < 0.0 ? -1.0 : 1.0, t = abs(p.z) - ${n2(FACE)}; vec2 q = abs(p.xy), c = min(q.x, q.y) > ${n2(OFF / 2)} ? (step(0.0, p.xy) * 2.0 - 1.0) * ${n2(OFF)} : vec2(0.0);
  S = K = open_ = halo_ = in_ = hot_ = 0.0; far_ = 1.0;
  if (t < -0.05) { // in a corridor: its rings
    in_ = S = open_ = 1.0; K = 0.42;
    for (int i = -1; i < 2; i++) { float d = (p.z - float(i) * ${n2(RINGS[2])}) * ${n4(1 / 1.7)}; K += 0.62 / (1.0 + d * d); }
    Q = vec3(c - p.xy, ${n2(-RINGS[2] * 0.42)} * sin(p.z * ${n4(2 * Math.PI / RINGS[2])})); Q /= max(length(Q), 0.5); // to the nearest of them, and half way between two to neither: no line where one takes over
    return;
  }
  if (t < 0.35 && g.z * side > 0.5) { // on its own face
    vec2 m = max(min(abs(q), abs(q - ${n2(OFF)})) - ${n2(BORE)}, 0.0), n = max(abs(q - ${n2(OFF)}) - ${n2(BORE)}, 0.0), o = max(q - ${n2(BORE)}, 0.0);
    float d = min(length(n), length(o)), r = max(abs(length(q) - ${n2(SEAM.r)}) - ${n2(SEAM.w)}, 0.0);
    float a = max(1.0 - d * ${n4(1 / HALO.mouth)}, 0.0), b = max(1.0 - r * ${n4(1 / HALO.seam)}, 0.0);
    halo_ = ${n4(HALO.power)} * max(a * a, 0.7 * b * b);
  }
  Q = vec3(c, side * ${n2(FACE - DEEP)}) - p; far_ = max(length(Q), 1.0); Q /= far_;
  if (vSec.x < -0.5 || dot(Q, g) <= 0.0) return; // told that none gets here, or its back is to it
  float w = 0.02 + ${n4(SIZE / DEEP)} * max(t, 0.0) + px * 0.7; vec2 a = abs(p.xy - c);
  a = ${n2(BORE)} + ${n4(BORE / DEEP)} * t - a; float cut_ = (a.x + a.y - ${n4(CHAMFER)} * (1.0 + ${n4(1 / DEEP)} * t)) * 0.7071;
  a = smoothstep(-w, w, a); S = a.x * a.y * smoothstep(-w, w, cut_);
  if (S < 0.004) { S = 0.0; return; }
  uint who = uint(vSec.x);
  for (int n = 0; n < 4; n++) {
    int j = int(who & 63u) - 1; who >>= 6u;
    if (j < 0) break;
    vec3 v = p - uCube[j].xyz; float by = dot(v, Q), ball = uCube[j].w * 1.74 + 1.5;
    if (dot(v, v) - by * by < ball * ball) S *= past(v, Q, uCube[j].w, ${n4(SIZE)});
    if (S < 0.004) { S = 0.0; return; }
  }
  t = ${n2(DEEP)} / (${n2(DEEP)} + max(t, 0.0)); hot_ = t * sqrt(t); K = ${n2(STRONG)} * hot_; open_ = S;
}
/** Out of what is let in again, up to its bars. */
float back() { S = open_; return 1.0; }
/** How much light, all told, a face turned to g has: 1 in a beam. */
float lit_(vec3 g) { return min(S * mix(smoothstep(0.0, 0.10, dot(g, Q)), 1.0, in_) + halo_ * 2.4, 1.0); }

vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  vec3 e = vec3(0.0), spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), away = 1.0 - nv, away3 = away * away * away, side = p.z < 0.0 ? -1.0 : 1.0;
  F += (1.0 - F) * 0.35 * away3 * away * away * (1.0 - rough);
  if (S > 0.003) {
    float face = max(dot(g, Q), 0.0), cos_ = mix(face, clamp(dot(n, Q), 0.0, 1.0), 0.25 + 0.75 * smoothstep(0.0, 0.5, face)); // along a wall every scratch would throw a streak
    vec3 light = mix(uEdge, mix(uLit, uHot, hot_), smoothstep(0.10, 0.95, S)) * S * K * sunned();
    if (in_ > 0.5) light *= ${n2(WITHIN)} * ao; else light *= pow(max(face, 0.02), ${n2(RAKE - 1)}) * smoothstep(0.0, 0.05, face); // raked as it is, but a beam on a wall is a beam
#ifdef ST_STENCIL
    light = vec3(dot(light, vec3(0.4, 0.5, 0.1))); // paint keeps its own colour: under this light cyan would be green
#endif
    e = light * cos_;
    spec = mix(light, vec3(dot(light, vec3(0.3, 0.6, 0.1))), 0.25) * F * glint(n, Q, rough) * mix(0.07, 0.035, in_) * smoothstep(0.0, 0.06, face);
  }
  e += mix(uEdge, uHot, smoothstep(0.02, 0.4, halo_)) * halo_ * ao * (0.55 + 0.45 * dot(n, g));
  // What the far wall sends back up the bay, on what looks that way: it is how the lock's own armour has a shape.
  e += ao * (dark() * (0.62 + 0.30 * max(n.z * side, 0.0) + 0.16 * n.y * n.y + 0.22 * nv) + ${v3(BACK)} * max(n.z * side, 0.0));
  spec += dark() * F * (0.30 + 0.75 * away3) * (1.0 - 0.5 * rough);
  float near_ = abs(p.z) - ${n2(L - 52)};
  if (near_ > 0.0) { // a gate lights its own bay
    int end = p.z < 0.0 ? 0 : 1;
    vec3 at = vec3(clamp(p.xy, -uGate, uGate), side * ${n2(L + 1.5)}) - p; float d2 = max(dot(at, at), 1e-4), l = sqrt(d2), k = smoothstep(0.0, 30.0, near_) * ao;
    e += uNeon[end] * (end == 0 ? ${n2(WASH[0])} : ${n2(WASH[1])}) * max(dot(n, at) / l, 0.0) * step(0.0, dot(g, at)) * abs(at.z) / l * 95.0 / (d2 + 130.0) * k;
    spec += uNeon[end] * F * pow(clamp(dot(r, at) / l, 0.0, 1.0), mix(26.0, 5.0, rough)) * 34.0 / (d2 + 110.0) * k;
  }
  vec3 mine = uCarry.xyz - p; float m2 = max(dot(mine, mine), 1e-4);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}
`,
  begin: `lock(vW + g * 0.012, g); float s = 1.0;
  vec3 neon = vVar.w > 1.5 ? uLit * 0.40 : uNeon[vW.z < 0.0 ? 0 : 1]; // the lock's own, or by where it is, as a gate's frame is told of no colour`,
  lip: 'S *= lip(vec3(dot(Q, T), dot(Q, B), dot(Q, g))); halo_ *= 0.4;',
  near: 'max(dist * uZoom * 1.4, min(dist, 3.6))',
  grain: 'mix(uZoom < 0.8 ? 0.4 : 1.0, 0.35, max(S, min(halo_ * 2.4, 1.0)))', // as clean as it is bright: mottled, green light is moss, and through a scope it is cloth
  over: 'back(), vec3(0.0)',
  paint: `#ifdef ST_WALL
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.98, 1.0, 1.04), smoothstep(0.004, 0.035, c.r - c.b)); // no ochre, the gates' amber apart
#endif`,
  more: `float lit = lit_(g), still = 1.0 - lit;
#ifdef ST_STENCIL
    still *= step(vVar.z, 0.0);
#else
    if (lit > 0.01) { // what has run along it, in patches: in the dark there is nothing to see it by
      const vec2 k = vec2(0.013, 0.23);
      float run = textureGrad(uGrain, vLoc.xy * k + vVar.w, wx * k, wy * k).a;
      // No patches, then, but one plate is duller than the next, and more polished; and what stands up from it is worn bright at its edges.
      float worn = smoothstep(0.10, 0.42, length(slope)) * smoothstep(0.30, 0.62, gN.a), deal = fract(vVar.w * 7.31), one_ = fract(vVar.w * 3.77);
      rough = mix(rough, clamp(kA.b + vVar.y - 0.10 + 0.26 * (deal - 0.5) - 0.20 * worn, 0.16, 1.0), 0.85 * lit);
      c = mix(c, c * (0.86 + 0.28 * one_) * (0.45 + 0.55 * stAo) * (1.0 + 0.9 * worn) + 0.018 * worn, lit);
      c *= mix(1.0, (1.0 - 0.08 * smoothstep(0.52, 0.80, run) * smoothstep(0.46, 0.66, gF.a)) / ((0.62 + 0.76 * gF.a) * (0.86 + 0.28 * gN.a)), lit);
    }
    float rim_ = 0.0;
    if (vLoc.z < -5e-4) { float f = clamp(max(fine.x, fine.y) * 0.75, 1e-5, 10.0), w = max(0.05, f); rim_ = (1.0 - smoothstep(w - f, w + f, -vLoc.z)) * min(1.0, 0.05 / w) * still; }
#endif`,
  calm: 'still * mix(0.35, 1.0, smoothstep(3.0, 10.0, dist))',
  glow: `
#ifdef ST_STENCIL
    vec3(0.95, 1.0, 1.05) * vVar.z * (1.0 - lit) // the marks give back what light there is: in the dark they are still read
#else
    neon * vVar.z + dark() * rim_ * 2.2
#endif
    `,
  air: `${MILLED}
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - ${n4(HOLD[0])}, 0.0) * ${n2(HOLD[1])}; // plate well under a suit
  col = mix(col, uAir, 1.0 - exp(-min(dist, 400.0) * ${THICKER})) + uLit * haze(cameraPosition, vW) * ${n4(AIR)};`,
})

/** Everything the docks are built of, or with `paint` the marks on it. `cubes`: how many throw a shadow. */
export function dockMaterial(uniforms, cubes, paint = false) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag(cubes), uniforms, defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1, ST_WEAR: 'vec2(dot(vW, normalize(vT)), dot(vW, normalize(vB))) * 0.11' },
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  })
  mat.station = uniforms // where Station.bake puts the art
  return mat
}

/** What it is lit by, as the shader reads it. `blocks`: World's, all of them square to the bay. */
export function dockUniforms(gate, blocks) {
  const v = value => ({ value }), rgb = c => v(new THREE.Color(...c))
  return {
    uCube: v(blocks.map(({ c, h }) => new THREE.Vector4(c.x, c.y, c.z, h))),
    uLit: rgb(LIT), uHot: rgb(HOT), uEdge: rgb(EDGE), uZoom: v(1), uSteel: rgb([0.76, 0.76, 0.76]), uAir: rgb(AIRY), uNeon: v([CYAN, AMBER].map(c => new THREE.Color(c))), uGate: v(new THREE.Vector2(gate.w / 2, gate.h / 2)),
  }
}
