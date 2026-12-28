import * as THREE from 'three'
import { VERT } from './yard-mat.js'
import { roomFrag } from './room-mat.js'
import { DARK, E, EDGE, FAN, GONE, J, LIT, ON } from './lamps.js'

// How CORNER's tunnels are lit (src/metro.js): by the lamps of src/lamps.js, each a
// slab of light between two cheeks, and next to nothing else. It is worked out here,
// the shadows too, for nothing that casts one or gives one moves. A piece of wall is told
// which lamps get to it, two at the most, and which cubes could be in their way.
// How the plate is drawn, and what is let into it, is room-mat.js's.

const frag = cubes => roomFrag({
  light: /* glsl */ `
uniform vec4 uLampC[${ON.length}], uLampN[${ON.length}], uLampT[${ON.length}], uLampK[${ON.length}]; // where and how long; which way, how strong; along the tunnel, its reach; its lean, how wide it is open, how big
uniform vec4 uCube[${cubes}], uTurn[${cubes}], uCarry; uniform vec3 uLit, uEdge, uAmbient, uSteel, uNeon[3], uAir; uniform vec2 uGate; uniform float uTime;
float S[2], K[2], open_[2]; vec3 Q[2]; // of each lamp: how much shows, how strong it is here, and the way to it

/** In a tunnel's own way of counting: along it, and two across (lamps.js world). */
vec3 own(int line, vec3 v) { return line == 1 ? v.zyx : line == 2 ? v.yxz : v; }
int lineAt(vec3 p) { return p.x > ${(J + 0.02).toFixed(2)} ? 0 : p.z > ${(J + 0.02).toFixed(2)} ? 1 : p.y > ${(J + 0.02).toFixed(2)} ? 2 : 3; }

/** lamps.js gives(), and the cubes. */
void lamps(vec3 p, vec3 g) {
  S[0] = S[1] = open_[0] = open_[1] = K[0] = K[1] = 0.0; Q[0] = Q[1] = g;
  for (int i = 0; i < 2; i++) {
    int l = int(uint(vSec.x) >> uint(i * 6) & 63u) - 1;
    if (l < 0) return;
    vec4 C = uLampC[l], N = uLampN[l], T = uLampT[l], k = uLampK[l];
    vec3 r = p - C.xyz, q; float h = dot(r, N.xyz), off;
    if (h <= 0.02) continue; // behind it
    if (C.w < 0.0) { vec3 a = r - N.xyz * h; float rho = length(a); q = C.xyz - a / max(rho, 1e-3) * C.w; off = rho + C.w; }
    else { vec3 u = cross(N.xyz, T.xyz); q = C.xyz + u * clamp(dot(r, u), -C.w, C.w); off = abs(dot(r, T.xyz)); }
    float b = 0.10 + 0.022 * h + px, s = smoothstep(b, -b, off - k.y - k.x * h);
    vec3 to = q - p;
    if (s < 0.004 || dot(to, g) <= 0.0) continue;
    vec3 d = C.xyz - p; far_ = length(d); d /= far_;
    for (int n = 4; n < 8; n++) {
      int j = cube(n);
      if (j < 0 || s < 0.004) break;
      s *= past(turn(uTurn[j], p - uCube[j].xyz), turn(uTurn[j], d), uCube[j].w, k.z);
    }
    float d2 = dot(to, to);
    S[i] = open_[i] = s; K[i] = N.w / (1.0 + d2 / (T.w * T.w)) * (C.w < 0.0 ? 1.0 - smoothstep(${GONE[0].toFixed(1)}, ${GONE[1].toFixed(1)}, h) : 1.0); Q[i] = to / sqrt(d2);
  }
}
/** Out of what is let in again, up to its bars. */
float back() { for (int i = 0; i < 2; i++) S[i] = open_[i]; return 1.0; }
/** How much light, all told, a face turned to g has: 1 in a pool. */
float shows(vec3 g) { float s = 0.0; for (int i = 0; i < 2; i++) s += S[i] * min(K[i] * 4.5, 1.0) * smoothstep(0.0, 0.25, dot(g, Q[i])); return min(s, 1.0); }

vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  vec3 e = vec3(0.0), spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), tight = mix(26.0, 5.0, rough);
  F += (1.0 - F) * 0.35 * pow(1.0 - nv, 5.0) * (1.0 - rough);
  for (int i = 0; i < 2; i++) {
    if (S[i] < 0.004) continue;
    vec3 light = mix(uEdge, uLit, smoothstep(0.15, 0.95, S[i])) * max(dot(n, Q[i]), 0.0) * smoothstep(0.0, 0.10, dot(g, Q[i])) * S[i] * K[i];
    e += light; spec += light * F * glint(n, Q[i], rough) * 0.16;
  }
  e += uAmbient * ao * (0.70 + 0.30 * n.y * n.y + 0.25 * nv);
  spec += uAmbient * F * (0.30 + 0.75 * pow(1.0 - nv, 3.0)) * (1.0 - 0.5 * rough);
  // What is at the end of each tunnel lights that one, and no other.
  int line = lineAt(p); vec3 q = own(line, p);
  if (line < 3 && q.x > ${(E - 62).toFixed(1)}) {
    vec3 m = own(line, n), f = own(line, g), w = own(line, r), neon = uNeon[line]; vec2 half_ = line == 2 ? vec2(6.6) : uGate;
    vec3 at = vec3(${(E + 1.5).toFixed(1)}, clamp(q.yz, -half_, half_)) - q; float d2 = dot(at, at), l = max(sqrt(d2), 1e-3); // in its recess the nearest of it is here
    e += neon * (line == 1 ? 0.62 : line == 2 ? 1.0 : 0.9) * max(dot(m, at) / l, 0.0) * step(0.0, dot(f, at)) * abs(at.x) / l * 95.0 / (d2 + 130.0) * ao * smoothstep(${(E - 62).toFixed(1)}, ${(E - 40).toFixed(1)}, q.x); // amber thin over grey is brown
    spec += neon * F * pow(max(dot(w, at) / l, 0.0), tight) * 34.0 / (d2 + 110.0) * ao * smoothstep(${(E - 62).toFixed(1)}, ${(E - 40).toFixed(1)}, q.x);
  }
  vec3 mine = uCarry.xyz - p; float m2 = max(dot(mine, mine), 1e-4);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}
/** The great fan: its blades, and behind them a lit grille. Down a well r wide at q metres from its middle, the eye's ray going d. */
vec3 fan(vec2 q, vec3 d, float r, float f) {
  vec2 a = q + d.xy / -d.z * 0.9, b = q + d.xy / -d.z * 2.4; // where the blades are, and the light
  float l = length(a), hub = smoothstep(1.55 + f, 1.55 - f, l), turn_ = atan(a.y, abs(a.x) < 1e-4 ? 1e-4 : a.x) - uTime * 0.7 + l * 0.10, x = (fract(turn_ * ${(7 / (2 * Math.PI)).toFixed(6)}) - 0.5) * ${(2 * Math.PI / 7).toFixed(6)} * l;
  float blade = max(hub, smoothstep(f, -f, abs(x) - 0.31 * min(l, 4.6) - 0.05 * l) * smoothstep(r - 0.35 + f, r - 0.35 - f, l));
  float bl = length(b), lines = smoothstep(0.10 - f, 0.10 + f, abs(fract(b.y / 1.1) - 0.5) * 1.1), rim_ = smoothstep(r + 0.3, r - 1.8, bl);
  vec3 lit = uNeon[2] * (0.34 + 0.36 * rim_ * lines);
  float edge = smoothstep(0.10 + f, 0.0, abs(abs(x) - 0.31 * min(l, 4.6) - 0.05 * l)) * step(1.55, l);
  return mix(lit, uNeon[2] * (0.020 + 0.05 * edge) + 0.012 * hub, blade) * step(l, r + 0.6);
}
`,
  begin: `lamps(vW + g * 0.01, g); float s = 1.0;
  vec3 neon = uNeon[int(vVar.w + 0.5)];`,
  lip: 'for (int i = 0; i < 2; i++) S[i] *= lip(vec3(dot(Q[i], T), dot(Q[i], B), dot(Q[i], g)));',
  over: 'back(), vec3(0.0)',
  well: '      if (vVar.w > 1.5) { col = fan(vLoc.xy, d, r, fine.x); vec2 y = abs(vLoc.xy); float o = 1e3; for (int i = 0; i < 3; i++) { float a = float(i) * 1.0471976; o = min(o, abs(dot(vLoc.xy, vec2(sin(a), cos(a))))); } o = min(o, abs(length(vLoc.xy) - r * 0.62)); cover = smoothstep(0.11 + fine.x, 0.11 - fine.x, o); }\n',
  paint: `#ifdef ST_WALL
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b)); // no ochre, the gates' amber apart
#endif`,
  more: `float lit = shows(g);
#ifdef ST_WALL
    if (lit > 0.01) { // what has run down it from the joints, in patches; in the dark there is nothing to see it by
      const vec2 k = vec2(0.23, 0.013);
      float run = textureGrad(uGrain, vLoc.xy * k + vVar.w, wx * k, wy * k).a;
      c *= mix(1.0, (1.0 - 0.50 * smoothstep(0.46, 0.80, run) * smoothstep(0.42, 0.62, gF.a)) * (0.80 + 0.40 * gF.a), lit);
    }
#endif`,
  calm: '(1.0 - lit) * mix(0.35, 1.0, smoothstep(3.0, 10.0, dist))', // nobody is seen against what is this near you
  glow: 'neon * vVar.z',
  air: `float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - 0.075, 0.0) * 4.0; // plate well under a suit
  col = mix(col, uAir, 1.0 - exp(-dist * 0.0030));`,
})

/** Everything the tunnels are built of, or with `paint` the signs on it. `cubes`: how many throw a shadow. */
export function metroMaterial(uniforms, cubes, paint = false) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag(cubes), uniforms, defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1 },
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  })
  mat.station = uniforms // where Station.bake puts the art
  return mat
}

/** The lamps as the shader reads them, and the colours. */
export function lampUniforms(gate, neon) {
  const v = value => ({ value }), list = f => v(ON.map(l => new THREE.Vector4(...f(l)))), rgb = c => v(new THREE.Color(...c))
  return {
    uLampC: list(l => [...l.c, l.long]), uLampN: list(l => [...l.n, l.power]), uLampT: list(l => [...l.t, l.reach]), uLampK: list(l => [l.lean, l.open, l.size, 0]),
    uLit: rgb(LIT), uEdge: rgb(EDGE), uAmbient: rgb(DARK), uSteel: rgb([0.84, 0.84, 0.84]), uAir: rgb([0.0040, 0.0046, 0.0105]),
    uNeon: v([...neon.map(c => new THREE.Color(c)), new THREE.Color(...FAN.color)]), uGate: v(new THREE.Vector2(gate.h / 2, gate.w / 2)),
  }
}
