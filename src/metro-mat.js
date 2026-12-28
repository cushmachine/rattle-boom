import * as THREE from 'three'
import { VERT } from './yard-mat.js'
import { roomFrag } from './room-mat.js'
import { COLD, COLD_EDGE, DARK, E, EDGE, FAN, GONE, HALO, J, LIT, ON, ROOM, SOURCES } from './lamps.js'

// How CORNER's tunnels are lit (src/metro.js): by the lamps of src/lamps.js, each a
// slab of light between two cheeks, and next to nothing else. It is worked out here,
// the shadows too, for nothing that casts one or gives one moves. A piece of wall is told
// which lamps could get to it, two at the most, and which cubes could be in their way.
// How the plate is drawn, and what is let into it, is room-mat.js's.

const n1 = x => x.toFixed(1), n2 = x => x.toFixed(2)
const frag = cubes => roomFrag({
  light: /* glsl */ `
uniform vec4 uLampC[${SOURCES.length}], uLampN[${SOURCES.length}], uLampT[${SOURCES.length}], uLampK[${SOURCES.length}]; // where and how long; which way, how strong; along the tunnel, its reach; its lean, how wide it is open, how big, whether it is cold
uniform vec4 uCube[${cubes}], uTurn[${cubes}], uCarry; uniform vec3 uLit, uEdge, uCold, uColdEdge, uAmbient, uSteel, uNeon[3], uAir; uniform vec2 uGate; uniform float uTime, uZoom;
// Of the lamp that gets here, and there is never more than one (lamps.js): how much shows, how strong it is, the way to it, whether it is cold; and what those on this wall put round themselves.
float S, K, open_, cold_, halo_; vec3 Q;

/** In a tunnel's own way of counting: along it, and two across (lamps.js world). */
vec3 own(int line, vec3 v) { return line == 1 ? v.zyx : line == 2 ? v.yxz : v; }
int lineAt(vec3 p) { return p.x > ${n2(J + 0.02)} ? 0 : p.z > ${n2(J + 0.02)} ? 1 : p.y > ${n2(J + 0.02)} ? 2 : 3; }

/** The fan, seen from before it: x, how much of a blade is at a, m from its middle, its edges f soft; y, how near that is to one, m. */
vec2 blades(vec2 a, float f) {
  float l = length(a), turn_ = atan(a.y, abs(a.x) < 1e-4 ? 1e-4 : a.x) - uTime * ${FAN.turn.toFixed(2)} + l * 0.10;
  float x = abs((fract(turn_ * ${(FAN.blades / (2 * Math.PI)).toFixed(6)}) - 0.5) * ${(2 * Math.PI / FAN.blades).toFixed(6)} * l) - 0.31 * min(l, 4.6) - 0.05 * l;
  return vec2(max(smoothstep(1.55 + f, 1.55 - f, l), smoothstep(f, -f, x) * smoothstep(${n2(FAN.r - 0.35)} + f, ${n2(FAN.r - 0.35)} - f, l)), abs(x));
}

/** lamps.js gives() and halo(), and the cubes. */
void lamps(vec3 p, vec3 g) {
  S = open_ = K = cold_ = halo_ = 0.0; Q = g;
  for (int i = 0; i < 2; i++) {
    int l = int(uint(vSec.x) >> uint(i * 6) & 63u) - 1;
    if (l < 0) return;
    vec4 C = uLampC[l], N = uLampN[l], T = uLampT[l], k = uLampK[l];
    vec3 r = p - C.xyz, q = C.xyz; float h = dot(r, N.xyz), s, fall_ = 1.0;
    if (l == ${ON.length}) { // past the blades: what is there of them where the way to the lamp goes by
      float D = ${n2(FAN.back - FAN.at)} / h, f = k.z * (1.0 - D) + px * D; vec2 a = r.zx * D;
      h -= ${n1(FAN.back)}; fall_ = 1.0 - smoothstep(${n1(ROOM[0])}, ${n1(ROOM[1])}, h);
      s = fall_ > 0.0 ? (1.0 - blades(a, f).x) * smoothstep(${n2(FAN.r - 0.35)} + f, ${n2(FAN.r - 0.35)} - f, length(a)) : 0.0;
    } else {
      vec3 a = r - N.xyz * h; float off, on_;
      if (C.w < 0.0) { float rho = length(a); q -= a / max(rho, 1e-3) * C.w; off = rho + C.w; on_ = max(abs(off) - k.y, 0.0); fall_ = 1.0 - smoothstep(${n1(GONE[0])}, ${n1(GONE[1])}, h); }
      else { vec3 u = cross(N.xyz, T.xyz); float b = dot(r, u); q += u * clamp(b, -C.w, C.w); off = abs(dot(r, T.xyz)); on_ = length(max(vec2(off - k.y, abs(b) - C.w), 0.0)); }
      if (h < 0.5) { on_ = max(1.0 - on_ * ${(1 / HALO.far).toFixed(4)}, 0.0); halo_ += on_ * on_ * (1.0 - 2.0 * abs(h)) * ${HALO.power.toFixed(3)}; cold_ = k.w; }
      if (h <= 0.02) continue; // behind it
      float b = 0.10 + 0.022 * h + px;
      s = smoothstep(b, -b, off - k.y - k.x * h);
    }
    vec3 to = q - p;
    if (s < 0.004 || dot(to, g) <= 0.0) continue;
    vec3 d = C.xyz - p; far_ = max(length(d), 1e-3); d /= far_;
    for (int n = 4; n < 8; n++) {
      int j = cube(n);
      if (j < 0 || s < 0.004) break;
      vec3 v = p - uCube[j].xyz; float by = dot(v, d), ball = uCube[j].w * 1.74 + k.z + 0.1;
      if (dot(v, v) - by * by < ball * ball) s *= past(turn(uTurn[j], v), turn(uTurn[j], d), uCube[j].w, k.z);
    }
    float d2 = max(dot(to, to), 1e-4), e = l == ${ON.length} ? h * h : d2;
    S = open_ = s; K = N.w / (1.0 + e / (T.w * T.w)) * fall_; Q = to / sqrt(d2); cold_ = k.w;
    return;
  }
}
/** Out of what is let in again, up to its bars. */
float back() { S = open_; return 1.0; }
/** How much light, all told, a face turned to g has: 1 in a pool. */
float shows(vec3 g) { return min(S * min(K * 4.5, 1.0) * smoothstep(0.0, 0.25, dot(g, Q)) + halo_ * 4.0, 1.0); }

vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  vec3 e = vec3(0.0), spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), tight = mix(26.0, 5.0, rough);
  F += (1.0 - F) * 0.35 * pow(1.0 - nv, 5.0) * (1.0 - rough);
  vec3 full = mix(uLit, uCold, cold_);
  if (S > 0.003) {
    vec3 light = mix(mix(uEdge, uColdEdge, cold_), full, smoothstep(0.15, 0.95, S)) * max(dot(n, Q), 0.0) * smoothstep(0.0, 0.10, dot(g, Q)) * S * K;
    e = light; spec = light * F * glint(n, Q, rough) * 0.16;
  }
  e += full * halo_ * ao;
  e += uAmbient * ao * (0.70 + 0.30 * n.y * n.y + 0.25 * nv);
  spec += uAmbient * F * (0.30 + 0.75 * pow(1.0 - nv, 3.0)) * (1.0 - 0.5 * rough);
  // What is at the end of each tunnel lights that one, and no other.
  int line = lineAt(p); vec3 q = own(line, p);
  if (line < 3 && q.x > ${(E - 52).toFixed(1)}) {
    vec3 m = own(line, n), f = own(line, g), w = own(line, r), neon = uNeon[line]; vec2 half_ = line == 2 ? vec2(6.6) : uGate;
    vec3 at = vec3(${(E + 1.5).toFixed(1)}, clamp(q.yz, -half_, half_)) - q; float d2 = dot(at, at), l = max(sqrt(d2), 1e-3); // in its recess the nearest of it is here
    e += neon * (line == 1 ? 0.62 : line == 2 ? 0.35 : 0.9) * max(dot(m, at) / l, 0.0) * step(0.0, dot(f, at)) * abs(at.x) / l * 95.0 / (d2 + 130.0) * ao * smoothstep(${(E - 52).toFixed(1)}, ${(E - 32).toFixed(1)}, q.x); // amber thin over grey is brown, and the fan's own light is lamps()'
    spec += neon * F * pow(max(dot(w, at) / l, 0.0), tight) * 34.0 / (d2 + 110.0) * ao * smoothstep(${(E - 52).toFixed(1)}, ${(E - 32).toFixed(1)}, q.x);
  }
  vec3 mine = uCarry.xyz - p; float m2 = max(dot(mine, mine), 1e-4);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}
/** The great fan: its blades, and behind them a lit grille. Down a well r wide at q metres from its middle, the eye's ray going d. */
vec3 fan(vec2 q, vec3 d, float r, float f) {
  vec2 a = q + d.xy / -d.z * ${n1(FAN.at)}, b = q + d.xy / -d.z * 2.4, k = blades(a, f); // where the blades are, and the light
  float l = length(a), bl = length(b), lines = smoothstep(0.10 - f, 0.10 + f, abs(fract(b.y / 1.1) - 0.5) * 1.1), rim_ = smoothstep(r + 0.3, r - 1.8, bl);
  vec3 lit = uNeon[2] * (0.34 + 0.36 * rim_ * lines);
  float edge = smoothstep(0.10 + f, 0.0, k.y) * step(1.55, l);
  return mix(lit, uNeon[2] * (0.020 + 0.05 * edge) + 0.012 * smoothstep(1.55 + f, 1.55 - f, l), k.x) * step(l, r + 0.6);
}
`,
  begin: `lamps(vW + g * 0.01, g); float s = 1.0;
  vec3 neon = uNeon[min(lineAt(vW), 2)]; // by where it is, as a gate's frame is told of no colour; the hall has none`,
  lip: 'S *= lip(vec3(dot(Q, T), dot(Q, B), dot(Q, g)));',
  near: 'max(dist * uZoom, dist - 8.0) * 1.4', // through a scope the floor before you is as near as it looks, and the wall behind a far pilot no nearer than it is
  over: 'back(), vec3(0.0)',
  well: '      if (vVar.w > 1.5) { col = fan(vLoc.xy, d, r, fine.x); vec2 y = abs(vLoc.xy); float o = 1e3; for (int i = 0; i < 3; i++) { float a = float(i) * 1.0471976; o = min(o, abs(dot(vLoc.xy, vec2(sin(a), cos(a))))); } o = min(o, abs(length(vLoc.xy) - r * 0.62)); cover = smoothstep(0.11 + fine.x, 0.11 - fine.x, o); }\n',
  paint: `#ifdef ST_WALL
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b)); // no ochre, the gates' amber apart
#endif`,
  more: `float lit = shows(g), still = 1.0 - lit;
#ifdef ST_STENCIL
    still *= step(vVar.z, 0.0);
#else
    if (lit > 0.01) { // what has run down it from the joints, in patches; in the dark there is nothing to see it by
      const vec2 k = vec2(0.23, 0.013);
      float run = textureGrad(uGrain, vLoc.xy * k + vVar.w, wx * k, wy * k).a;
      c *= mix(1.0, (1.0 - 0.50 * smoothstep(0.46, 0.80, run) * smoothstep(0.42, 0.62, gF.a)) * (0.80 + 0.40 * gF.a), lit);
    }
#endif`,
  calm: 'still * mix(0.35, 1.0, smoothstep(3.0, 10.0, dist))', // nobody is seen against what is this near you
  glow: `
#ifdef ST_STENCIL
    vec3(0.88, 1.0, 1.06) * vVar.z * (1.0 - lit) // the lines' paint gives back what light there is: in the dark it is still read
#else
    neon * vVar.z
#endif
    `,
  air: `float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - 0.075, 0.0) * 4.0; // plate well under a suit
  col = mix(col, uAir, 1.0 - exp(-dist * 0.0030));`,
})

/** Everything the tunnels are built of, or with `paint` the signs on it. `cubes`: how many throw a shadow. */
export function metroMaterial(uniforms, cubes, paint = false) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag(cubes), uniforms, defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1, ST_WEAR: 'vec2(dot(vW, normalize(vT)), dot(vW, normalize(vB))) * 0.31' }, // worn as it lies: off the world's axes it smears on what is turned
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  })
  mat.station = uniforms // where Station.bake puts the art
  return mat
}

/** The lamps as the shader reads them, and the colours. */
export function lampUniforms(gate, neon) {
  const v = value => ({ value }), list = f => v(SOURCES.map(l => new THREE.Vector4(...f(l)))), rgb = c => v(new THREE.Color(...c))
  return {
    uLampC: list(l => [...l.c, l.long]), uLampN: list(l => [...l.n, l.power]), uLampT: list(l => [...l.t, l.reach]), uLampK: list(l => [l.lean, l.open, l.size, l.cold ? 1 : 0]),
    uLit: rgb(LIT), uEdge: rgb(EDGE), uCold: rgb(COLD), uColdEdge: rgb(COLD_EDGE), uZoom: v(1), uAmbient: rgb(DARK), uSteel: rgb([0.84, 0.84, 0.84]), uAir: rgb([0.0040, 0.0046, 0.0105]),
    uNeon: v([...neon.map(c => new THREE.Color(c)), new THREE.Color(...FAN.color)]), uGate: v(new THREE.Vector2(gate.h / 2, gate.w / 2)),
  }
}
