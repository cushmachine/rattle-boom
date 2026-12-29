import * as THREE from 'three'
import { VERT } from './yard-mat.js'
import { roomFrag } from './room-mat.js'
import { CYAN, AMBER } from './world.js'
import { AIR, DARK, EDGE, L, LEAN, LIT, MATTER, PANE, RAKE, SILL, SLOTS, SUN, TALL, THICKER, W, WASH } from './slots.js'

// How LANE's barrel is lit (src/barrel.js): by one sun, off a mirror that stands beside the middle
// of it, through the slots of src/slots.js. It is worked out here, at every pixel: where the way
// to the mirror goes through the wall, and which of the boxes a piece of plate is told of (Barrel._who) that way
// goes by, for nothing that casts a shadow ever moves. A stone is a few boxes, one of them
// leaning, as its floor does. How the plate is drawn, and what is let into it, is room-mat.js's.

export const MANY = 10 // boxes a piece can be told of
const n2 = x => x.toFixed(2), n4 = x => x.toFixed(4)
export const v3 = c => `vec3(${c.map(n4).join(', ')})`
/** What a list (slots.js MATTER) has for a piece, by which of it that says it is (Face `core`): -1, -2, -3. */
export const byMatter = list => f => list.map(m => v3(f(m))).reduceRight((rest, c, i) => `(vSec.w > ${n2(-1.5 - i)} ? ${c} : ${rest})`)
const of = byMatter(MATTER)
const ats = [...new Set(SLOTS.map(l => Math.abs(l.at)))], half = at => SLOTS.find(l => l.at === at).half, WIDE = 256 // of the list of who is in whose way

/** slots.js through(), for a shader: how much of the sun the wall lets by to p, its edges px softer. The light in the air has it too. */
export const THROUGH = /* glsl */ `
const vec3 SUN_AT = vec3(${SUN.at.map(n2).join(', ')});
float through(vec3 p, float px) {
  float k = (${n2(W)} - p.x) / max(SUN_AT.x - p.x, 1.0);
  if (k <= 0.0) return 1.0;
  float v = p.y * (1.0 - k), s = abs(p.z * (1.0 - k) - ${n4(LEAN)} * v), w = ${n4(SUN.size)} * k + 0.004 + px * (1.0 - k);
  float off = ${ats.map(at => `${n2(half(at))} - abs(s - ${n2(at)})`).reduce((a, b) => `max(${a}, ${b})`)};
  float r = abs(fract(v / ${n2(PANE)} + 0.5) - 0.5) * ${n2(PANE)};
  return smoothstep(-w, w, off * ${n4(1 / Math.sqrt(1 + LEAN * LEAN))}) * (1.0 - smoothstep(-w, w, ${n2(SILL)} - r)) * smoothstep(-w, w, ${n2(TALL)} - abs(v));
}
`

/** Fine lines along each plate, for the last of a shader (room-mat.js `air`): AIRLOCK has it too. */
export const MILLED = /* glsl */ `
#ifdef ST_WALL
  if (vSec.z < 0.5 && (uZoom < 0.8 || dist < 4.0)) {
    // Through a scope, or with your cheek to it, how it was milled: fine lines along each plate, whatever the range as fine as the screen shows. Two sizes of
    // the same grain, one twice the other, and between them as you go: the picture's own small copies keep it from crawling.
    float size = log2(1.0 / clamp(max(fine.x, fine.y) * 360.0, 1e-4, 1e4)), at = floor(size), k = exp2(at); vec2 lie = vec2(0.22, 1.0) * k;
    float a = textureGrad(uGrain, vLoc.xy * lie + vVar.w, wx * lie, wy * lie).g, b = textureGrad(uGrain, vLoc.xy * lie * 2.0 + vVar.w, wx * lie * 2.0, wy * lie * 2.0).g;
    col *= 1.0 + (mix(a, b, size - at) - 0.502) * 0.62 * max(smoothstep(0.8, 0.4, uZoom), smoothstep(4.0, 1.5, dist));
  }
#endif
`

const FRAG = roomFrag({
  long: true,
  light: THROUGH + /* glsl */ `
uniform sampler2D uBox, uWho; // three to a box: its middle and the square of its reach, half its sides and its lean, how it is turned back; and the lists of them
uniform vec4 uCarry; uniform vec3 uLit, uEdge, uSteel, uNeon[2], uAir; uniform vec2 uGate; uniform float uZoom;
// The dark as what this is made of takes it, and how it takes the sun.
#ifdef ST_STENCIL
vec3 dark() { return ${v3(DARK)}; }
vec3 sunned() { return vec3(1.0); }
#else
vec3 dark() { return ${of(([dim]) => dim.map((x, i) => x * DARK[i]))}; }
vec3 sunned() { return ${of(m => m[1])}; }
#endif
float S, open_; vec3 Q; // how much of the sun gets here, the same out of what is let in, and the way to it

/** Of the boxes this piece is told of (from where on the list, and how many), how much they leave. They run into one another, so it is the least of them and not all of them. */
float boxes(vec3 p, vec3 d) {
  float s = 1.0; int from = int(vSec.x + 0.5), many = int(vSec.y + 0.5);
  for (int j = 0; j < ${MANY}; j++) { // to a number the compiler knows: up to how many there are it took a millisecond more
    if (j >= many) break;
    int k = from + j, i = int(texelFetch(uWho, ivec2(k % ${WIDE}, k / ${WIDE}), 0).r + 0.5);
    vec4 c = texelFetch(uBox, ivec2(0, i), 0); vec3 v = p - c.xyz; float by = dot(v, d);
    if (dot(v, v) - by * by > c.w) continue; // nowhere near
    vec4 h = texelFetch(uBox, ivec2(1, i), 0), t = texelFetch(uBox, ivec2(2, i), 0);
    vec3 q = turn(t, v), e = turn(t, d);
    q.y -= h.w * q.z; e.y -= h.w * e.z;
    s = min(s, past(q, e, h.xyz, ${n4(SUN.size)}));
    if (s < 0.004) return 0.0;
  }
  return s;
}
void sun(vec3 p, vec3 g) {
  Q = SUN_AT - p; far_ = max(length(Q), 1.0); Q /= far_;
  S = open_ = 0.0;
  if (vSec.x < -0.5 || dot(Q, g) <= 0.0) return; // told that none gets here, or its back is to it
  S = through(p, px * 0.7);
  if (S > 0.004) S *= boxes(p, Q);
  open_ = S;
}
/** Out of what is let in again, up to its bars. */
float back() { S = open_; return 1.0; }

vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  vec3 e = vec3(0.0), spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), away = 1.0 - nv, away3 = away * away * away;
  F += (1.0 - F) * 0.35 * away3 * away * away * (1.0 - rough);
  if (S > 0.003) {
    float face = dot(g, Q), cos_ = clamp(dot(n, Q), 0.0, 1.0);
    vec3 light = mix(uEdge, uLit, smoothstep(0.10, 0.90, S)) * S * sunned();
    e = light * cos_ * pow(max(face, 0.02), ${n2(RAKE - 1)}) * smoothstep(0.0, 0.06, face); // raked as it is, but a bar on the floor is a bar
    spec = light * F * glint(n, Q, rough) * 0.10 * smoothstep(0.0, 0.06, face);
  }
  // What the lit side sends back across the bore, on what looks that way: all there is on the wall the sun comes through.
  e += dark() * ao * (0.62 + 0.38 * max(-n.x, 0.0) + 0.16 * n.y * n.y + 0.22 * nv);
  spec += dark() * F * (0.30 + 0.75 * away3) * (1.0 - 0.5 * rough);
  float in_ = abs(p.z) - ${n2(L - 60)};
  if (in_ > 0.0) { // a gate lights its own end
    int end = p.z < 0.0 ? 0 : 1; float z = end == 0 ? -1.0 : 1.0;
    vec3 at = vec3(clamp(p.xy, -uGate, uGate), z * ${n2(L + 1.5)}) - p; float d2 = max(dot(at, at), 1e-4), l = sqrt(d2), k = smoothstep(0.0, 24.0, in_) * ao;
    e += uNeon[end] * (end == 0 ? ${n2(WASH[0])} : ${n2(WASH[1])}) * max(dot(n, at) / l, 0.0) * step(0.0, dot(g, at)) * abs(at.z) / l * 95.0 / (d2 + 130.0) * k;
    spec += uNeon[end] * F * pow(clamp(dot(r, at) / l, 0.0, 1.0), mix(26.0, 5.0, rough)) * 34.0 / (d2 + 110.0) * k;
  }
  vec3 mine = uCarry.xyz - p; float m2 = max(dot(mine, mine), 1e-4);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}
`,
  begin: `sun(vW + g * 0.012, g); float s = 1.0;
  vec3 neon = uNeon[vW.z < 0.0 ? 0 : 1]; // by where it is, as a gate's frame is told of no colour`,
  lip: 'S *= lip(vec3(dot(Q, T), dot(Q, B), dot(Q, g)));',
  near: 'dist * uZoom * 1.4', // through a scope it is as near as it looks: here you look through one at 40 to 200 m, and a wall there was a blur
  over: 'back(), vec3(0.0)',
  paint: `#ifdef ST_WALL
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b)); // no ochre, the gates' amber apart
#endif`,
  more: `float lit = min(S * smoothstep(0.0, 0.10, dot(g, Q)), 1.0), still = 1.0 - lit;
#ifdef ST_STENCIL
    still *= step(vVar.z, 0.0);
#else
    if (lit > 0.01) { // what has run along it, in patches: in the dark there is nothing to see it by
      const vec2 k = vec2(0.013, 0.23);
      float run = textureGrad(uGrain, vLoc.xy * k + vVar.w, wx * k, wy * k).a;
      c *= mix(1.0, (1.0 - 0.45 * smoothstep(0.46, 0.80, run) * smoothstep(0.42, 0.62, gF.a)) * (0.82 + 0.36 * gF.a), lit);
    }
    // An edge that ends against what is behind it catches a little of the dark's own light: never under a px wide, only fainter.
    float rim_ = 0.0;
    if (vLoc.z < -5e-4) { float f = clamp(max(fine.x, fine.y) * 0.75, 1e-5, 10.0), w = max(0.05, f); rim_ = (1.0 - smoothstep(w - f, w + f, -vLoc.z)) * min(1.0, 0.05 / w) * still; }
#endif`,
  calm: 'still * mix(0.35, 1.0, smoothstep(3.0, 10.0, dist))', // nobody is seen against what is this near you
  glow: `
#ifdef ST_STENCIL
    vec3(0.95, 1.0, 1.10) * vVar.z * (1.0 - lit) // the marks give back what light there is: in the dark they are still read
#else
    neon * vVar.z + dark() * rim_ * 2.2
#endif
    `,
  air: `${MILLED}  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - 0.12, 0.0) * 2.0; // plate well under a suit
  col = mix(col, uAir, 1.0 - exp(-min(dist, 400.0) * ${THICKER}));`,
})

/** Everything the barrel is built of, or with `paint` the marks on it. */
export function barrelMaterial(uniforms, paint = false) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1, ST_WEAR: 'vec2(dot(vW, normalize(vT)), dot(vW, normalize(vB))) * 0.31' },
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  })
  mat.station = uniforms // where Station.bake puts the art
  return mat
}

const table = (list, wide, tall, format) => Object.assign(new THREE.DataTexture(list, wide, tall, format, THREE.FloatType), { needsUpdate: true })
/** The lists _who has made: [box, box, ...], one after the other. */
export const whoTexture = list => { const tall = Math.ceil(list.length / WIDE) || 1, a = new Float32Array(WIDE * tall); a.set(list); return table(a, WIDE, tall, THREE.RedFormat) }

/** What it is lit by, as the shader reads it. `boxes`: [{ c, h, q, lean }], World's. */
export function barrelUniforms(gate, boxes) {
  const v = value => ({ value }), rgb = c => v(new THREE.Color(...c)), at = new Float32Array(boxes.length * 12)
  boxes.forEach(({ c, h, q, lean = 0 }, i) => { const x = h.x ?? h, y = h.y ?? h, z = h.z ?? h; at.set([c.x, c.y, c.z, (Math.hypot(x, y + Math.abs(lean) * z, z) + 0.5) ** 2, x, y, z, lean, ...(q ? [-q.x, -q.y, -q.z, q.w] : [0, 0, 0, 1])], i * 12) })
  return { uBox: v(table(at, 3, boxes.length, THREE.RGBAFormat)), uWho: v(null), uLit: rgb(LIT), uEdge: rgb(EDGE), uZoom: v(1), uSteel: rgb([0.74, 0.75, 0.76]), uAir: rgb(AIR), uNeon: v([CYAN, AMBER].map(c => new THREE.Color(c))), uGate: v(new THREE.Vector2(gate.w / 2, gate.h / 2)) }
}
