import * as THREE from 'three'
import { SLOPE, SURFACE, NORMAL, BARS } from './station-mat.js'
import { VERT } from './yard-mat.js'
import { AWAY, BETWEEN, BLUR, CRACKS, HALF, MOST, R, STEPS } from './core.js'

// How BIG STAR's reactor is lit (src/chamber.js): by its core, and next to nothing
// else. The core is a place and not a direction, so shadows run outward from the
// middle of the room, wider and softer the further they go. All that throws one is
// a cube, so they are worked out here, as LATTICE's are, and each piece is told which
// few cubes could be in its way. LATTICE's past() (yard-mat.js) will not do for them: it
// measures by the one edge the ray is nearest to going in and out by, which on a girder
// is the one that matters, and on a turned cube changes in the middle of nothing.
//
// Nothing may be cut into the walls, or stand off them, further than a stride: they
// are crawled over. So what looks cut in is one flat quad, and what is inside it, a
// trench with fins across it or a round well, is found by following the eye's ray
// into it (inside). The cracks of the core are the same trench with a light at the
// bottom.

const SEAM = '1.65'         // a quarter of the least plate on a wall, m

const frag = cubes => '#define ST_FINE vLoc.xy * 0.55\n' + SLOPE + /* glsl */ `
uniform sampler2D uA, uB, uGrain; uniform highp sampler2D uCracks; uniform samplerCube uLantern; uniform vec4 uCoreTurn;
uniform vec3 uFaint, uCore, uFull, uHeart, uAmbient, uSteel, uNeon[2], uAir; uniform vec4 uCube[${cubes}], uTurn[${cubes}], uCarry; uniform float uH;
varying vec3 vW, vN, vT, vB; varying vec2 vS;
varying vec4 vLoc;       // plate: where on its face, and is it bare enough to be given seams. Trench: metres along it and across, half its width, its depth. Well: x, y, radius, depth
varying vec4 vVar;       // plate: as on TORUS, tone, roughness, glow, and which plate (or -1, plain metal). Trench: pitch and thickness of its fins, how bright its lamp, and whose colour (2: the core's)
flat varying vec4 vSec;  // eight cubes in the way, four to a number; plate 0, trench 1, well 2; which face of the core, or -1

float far_, px;          // m from here to the middle; and to a pixel, a little more
/**
 * How much of the core's light a cube lets by: 1 all, 0 none. p from its middle, in its own frame, d the way to the core.
 * Seen along the ray a cube is six-sided: how far inside that is the least of how far inside each edge, and an edge is
 * where one pair of faces is left just as another is come in by. Outside it goes below nothing without a step.
 */
float past(vec3 p, vec3 d, float h) {
  float n = -dot(p, d);
  if (n < 0.0) return 1.0;
  vec3 e = max(abs(d), 1e-4), q = p * mix(vec3(-1.0), vec3(1.0), step(0.0, d)), lo = (-h - q) / e, hi = (h - q) / e;
  vec3 k = e * e.yzx / sqrt(e * e + e.yzx * e.yzx), a = min(hi - lo.yzx, hi.yzx - lo) * k;
  float w = n * ${R.toFixed(2)} / far_ + px;
  return 1.0 - smoothstep(-w, w, min(a.x, min(a.y, a.z)));
}
${BARS}
vec3 turn(vec4 t, vec3 v) { return v + 2.0 * cross(t.xyz, cross(t.xyz, v) + t.w * v); }
float corelight(vec3 p) {
  if (dot(p, normalize(vN)) >= 0.0) return 0.0;
  far_ = length(p); vec3 d = -p / far_;
  float s = mix(${BETWEEN.toFixed(2)}, 1.0, textureCube(uLantern, turn(uCoreTurn, -d)).r);
  for (int k = 0; k < 2; k++) {
    uint who = uint(k == 0 ? vSec.x : vSec.y);
    for (int j = 0; j < 4; j++) {
      int i = int(who & 63u) - 1; who >>= 6u;
      if (i < 0 || s < 0.004) return s;
      s *= past(turn(uTurn[i], p - uCube[i].xyz), turn(uTurn[i], d), uCube[i].w);
    }
  }
  return s;
}

vec3 eye;                // the way to the camera
/** What metal at p, bumped to n, its surface facing g, sends to the eye. ao: how open it is. */
vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  float d = length(p); vec3 to = -p / d;
  float face = dot(g, to), sun = max(dot(n, to), 0.0) * smoothstep(0.0, 0.10, face) * s / (1.0 + d * d / ${(AWAY * AWAY).toFixed(1)});
  vec3 core = mix(mix(uFaint, uCore, smoothstep(${STEPS[0]}, ${STEPS[1]}, s)), uFull, smoothstep(${STEPS[1]}, ${STEPS[2]}, s)), e = core * sun, spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), tight = mix(26.0, 5.0, rough);
  F += (1.0 - F) * 0.35 * pow(1.0 - nv, 5.0) * (1.0 - rough);
  vec3 h = eye + to; h /= max(length(h), 1e-4); float nh = max(dot(n, h), 0.0), k = rough + 0.12, a2 = k * k * k * k, dd = nh * nh * (a2 - 1.0) + 1.0;
  spec += core * sun * smoothstep(0.15, 0.8, s) * F * a2 / (dd * dd) * 0.16; // and no glint of a core that does not show from there: it is a blob of light with nothing to explain it
  // The dark: a cold steel, a little paler on what faces the way the eye came.
  e += uAmbient * ao * (0.70 + 0.30 * n.y * n.y + 0.25 * nv);
  spec += uAmbient * F * (0.30 + 0.75 * pow(1.0 - nv, 3.0)) * (1.0 - 0.5 * rough); // and off bare metal, more the flatter you look along it
  // The gates and the tubes round their walls: each lights its own end of the room and no more.
  float end = p.z < 0.0 ? -1.0 : 1.0; vec3 neon = uNeon[p.z < 0.0 ? 0 : 1], wash = neon * (p.z < 0.0 ? 1.0 : 0.6); // amber thin over grey is brown
  vec3 at = vec3(clamp(p.x, -24.0, 24.0), clamp(p.y, -13.0, 13.0), end * (uH + 1.5)) - p; float d2 = dot(at, at), l = sqrt(d2);
  e += wash * max(dot(n, at) / l, 0.0) * step(0.0, dot(g, at)) * abs(at.z) / l * 190.0 / (d2 + 260.0) * ao;
  spec += neon * F * pow(max(dot(r, at) / l, 0.0), tight) * 60.0 / (d2 + 200.0) * ao;
  for (int i = 0; i < 2; i++) {
    vec2 q = i == 0 ? p.yz : p.xz, m = i == 0 ? n.yz : n.xz;
    vec2 b = vec2((q.x < 0.0 ? -1.0 : 1.0) * (uH - 0.45), end * (uH - 0.45)) - q; float b2 = dot(b, b);
    e += neon * max(dot(m, b), 0.0) / ((b2 + 0.1) * (1.0 + b2 * 0.02)) * 1.1 * ao;
  }
  vec3 mine = uCarry.xyz - p; float m2 = dot(mine, mine);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}

/** Off the cracks of the core's face f, on a point of it at q, bumped to n. */
vec3 cracks(int f, vec2 q, vec3 n, vec3 g, vec3 T, vec3 B) {
  float e = 0.0; vec2 m = vec2(dot(n, T), dot(n, B)); float up = dot(n, g);
  for (int i = 0; i < ${MOST}; i++) {
    vec4 s = texelFetch(uCracks, ivec2(i, f * 2), 0), w = texelFetch(uCracks, ivec2(i, f * 2 + 1), 0);
    if (w.x == 0.0) break;
    vec2 ab = s.zw - s.xy; float t = clamp(dot(q - s.xy, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 to = s.xy + ab * t - q; float l = length(to), wide = mix(w.x, w.y, t), d = max(l - wide, 0.0);
    e += wide * 2.2 / (0.5 + d * d * 0.75) * max(dot(m, to) / max(l, 0.01) * 1.6 + up * 0.26, 0.0);
  }
  return uHeart * e;
}

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/**
 * What a bare plate has on it up close, at q metres over its face: seams, dealt over a grid of ${SEAM} m, with a row of
 * rivets down one side. x how much to darken, y how pale a rivet, zw which way it leans.
 */
vec4 seams(vec2 q, float w) {
  vec4 o = vec4(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 c = k == 0 ? q : q.yx, g = c / ${SEAM}; float at = floor(g.x + 0.5);
    if (hash(vec2(at, floor(g.y)) + (k == 0 ? 7.0 : 91.0)) < 0.60) continue;
    float x = c.x - at * ${SEAM}, l = smoothstep(0.009 + w, 0.009 - w, abs(x));
    vec2 r = vec2(x - 0.085, (fract(c.y / 0.275) - 0.5) * 0.275); float d = length(r), top = smoothstep(0.019 + w, 0.019 - w, d), rim = smoothstep(0.030 + w, 0.024, d) - top;
    vec2 lean = vec2(-sign(x) * smoothstep(0.034, 0.012, abs(x)) * 0.35, 0.0) + r / 0.019 * top * 0.55;
    float lip = smoothstep(0.012, 0.018, -x) * smoothstep(0.034 + w, 0.026, -x);
    o += vec4(l * 0.85 + max(rim, 0.0) * 0.45, top + lip * 0.35, k == 0 ? lean : lean.yx);
  }
  return o;
}

void main() {
  vec3 g = normalize(vN), T = normalize(vT), B = normalize(vB), normal = g, col;
  eye = cameraPosition - vW; float dist = length(eye); eye /= dist;
  vec2 wx = dFdx(vLoc.xy), wy = dFdy(vLoc.xy), fine = abs(wx) + abs(wy); vec3 px_ = dFdx(vW), py_ = dFdy(vW); px = 0.012 + 0.6 * length(fwidth(vW));
  vec4 diffuseColor = vec4(1.0); float metalnessFactor = 0.0, roughnessFactor = 0.7;
  float s = vSec.w < -0.5 ? corelight(vW + g * 0.01) : 0.0, open_ = s;
  vec3 neon = vVar.w > 1.5 ? uHeart : uNeon[vVar.w > 0.5 ? 1 : 0];
#ifdef ST_WALL
  if (vSec.z > 0.5) {
    // Into it, along the eye's ray, to the first thing it meets.
    vec3 d = -vec3(dot(eye, T), dot(eye, B), max(dot(eye, g), 0.02)), q, m; float deep = vLoc.w, t, cover, ao, lamp = 0.0;
    vec4 G = texture2D(uGrain, vS * 5.0);
    d += vec3(lessThan(abs(d), vec3(1e-4))) * 1e-3;
    vec3 L = -vW / length(vW); L = vec3(dot(L, T), dot(L, B), dot(L, g));
    if (vSec.z < 1.5) {
      float half_ = 0.5 * (vVar.x - vVar.y), x = (fract(vLoc.x / vVar.x) - 0.5) * vVar.x, w = vLoc.z, f = fine.x * 0.7 + 1e-3;
      cover = smoothstep(half_ - f, half_ + f, abs(x));
      x = clamp(x, -half_, half_);
      vec3 to = vec3(((d.x > 0.0 ? half_ : -half_) - x) / d.x, ((d.y > 0.0 ? w : -w) - vLoc.y) / d.y, deep / -d.z);
      t = max(min(to.x, min(to.y, to.z)), 0.0);
      q = vec3(x, vLoc.y, 0.0) + d * t;
      m = t == to.z ? vec3(0.0, 0.0, 1.0) : t == to.x ? vec3(-sign(d.x), 0.0, 0.0) : vec3(0.0, -sign(d.y), 0.0);
      vec2 out_ = abs(q.xy - L.xy / max(L.z, 0.05) * q.z) - vec2(half_, w);
      s *= smoothstep(0.05, -0.05, max(out_.x, out_.y));
      float up = q.z + deep, k = clamp(up / deep, 0.0, 1.0);
      ao = mix(0.30, 0.85, k);
      vec3 c = vec3(0.038, 0.047, 0.066) * (0.5 + G.a), at = normalize(T * m.x + B * m.y + g * m.z);
      if (vVar.w > 1.5) {
        // The core's: white at the bottom, and up its sides the violet of it, less and less to the lip.
        float hot = t == to.z ? 1.0 - 0.14 * smoothstep(0.2, 1.0, max(abs(q.y) / w, abs(q.x) / half_)) : 0.86 * pow(1.0 - k, 0.9);
        col = mix(uHeart * (0.10 + 1.15 * hot), vec3(0.90, 0.84, 1.0), smoothstep(0.45, 0.95, hot)) * vVar.z * (0.70 + 0.20 * G.a);
        col *= 1.0 - 0.38 * smoothstep(0.55, 1.0, -d.z); // looked straight down into it is a screenful, with your crosshair on it
      } else {
        // The lamp along its floor, and what that puts on its sides.
        if (t == to.z) lamp = smoothstep(0.15 + f, 0.13 - f, abs(q.y)) * step(abs(q.x), half_ - 0.12) * step(0.01, vVar.z);
        col = mix(metal(vW + g * q.z, at, g, c, 0.6, 0.6, ao, s, neon * vVar.z * (t == to.z ? 0.5 : 2.2) / (0.5 + up * up * 9.0)), neon, lamp);
      }
      if (w > 0.72 && vVar.w < 1.5) cover = max(cover, stBars(vLoc.y / 0.36, -0.07, 0.07, max(fine.y / 0.36, 1e-3)));
    } else {
      float r = vLoc.z, a = dot(d.xy, d.xy) + 1e-6, b = dot(vLoc.xy, d.xy), side = (sqrt(max(b * b - a * (dot(vLoc.xy, vLoc.xy) - r * r), 0.0)) - b) / a, down = deep / -d.z;
      t = max(min(side, down), 0.0); q = vec3(vLoc.xy, 0.0) + d * t;
      m = side < down ? vec3(-q.xy / r, 0.0) : vec3(0.0, 0.0, 1.0);
      s *= smoothstep(0.08, -0.08, length(q.xy - L.xy / max(L.z, 0.05) * q.z) - r);
      ao = mix(0.25, 0.8, 1.0 - clamp(-q.z / deep, 0.0, 1.0));
      vec3 c = vec3(0.036, 0.045, 0.064) * (0.5 + G.a);
      // Rings down its side; at the bottom, the tops of the rods.
      if (side < down) c *= 0.55 + 0.45 * smoothstep(0.30, 0.36, abs(fract(-q.z / 1.25) - 0.5)) * 2.0;
      else { vec2 k = fract(q.xy / 1.1) - 0.5; float o = length(k), f = fine.x * 1.2; c *= mix(0.35, 2.0, smoothstep(0.38 + f, 0.36 - f, o)); lamp = vVar.z * smoothstep(0.15 + f, 0.12 - f, o) * step(length(q.xy), r - 0.9); }
      col = metal(vW + g * q.z, normalize(T * m.x + B * m.y + g * m.z), g, c, 0.6, 0.55, ao, s, vec3(0.0));
      col = mix(col, neon * 0.6, lamp);
      vec2 f = max(fine / vec2(1.5, 0.30), 1e-3), x = vLoc.xy / vec2(1.5, 0.30);
      cover = 1.0 - (1.0 - stBars(x.x, -0.045, 0.045, f.x)) * (1.0 - stBars(x.y, -0.09, 0.09, f.y));
    }
    if (cover > 0.0) {
      vec3 lit = vSec.w < -0.5 ? vec3(0.0) : uHeart * 0.35;
      col = mix(col, metal(vW, g, g, vec3(0.054, 0.063, 0.082) * (0.6 + 0.8 * G.a), 0.75, 0.5, 1.0, open_, lit), cover);
    }
  } else
#endif
  {
    ${SURFACE}
#ifdef ST_STENCIL
    diffuseColor = vec4(kB.rgb, kB.a * (0.55 + 0.40 * smoothstep(0.30, 0.55, gN.a))); // kept up: a number is no use worn off
#endif
#ifdef ST_WALL
    // Within a stone's throw there is more to see on it, and further off it is as calm as ever.
    float by = smoothstep(12.0, 4.0, dist);
    if (by > 0.0) {
      vec4 gC = textureGrad(uGrain, vLoc.yx * 2.1 + 0.37, wx.yx * 2.1, wy.yx * 2.1);
      diffuseColor.rgb *= 1.0 + (gC.a - 0.5) * 0.55 * by;
      roughnessFactor = clamp(roughnessFactor + (gC.b - 0.5) * 0.3 * by, 0.16, 1.0);
      slope += stSlope(gC.rg) * 0.05 * by;
      float at = smoothstep(4.5, 1.5, dist); // your camera's cheek against it
      if (at > 0.0) {
        vec4 gX = textureGrad(uGrain, vLoc.xy * 7.3 + 0.11, wx * 7.3, wy * 7.3);
        diffuseColor.rgb *= 1.0 + (gX.a - 0.5) * 0.9 * at; slope += stSlope(gX.rg) * 0.09 * at;
      }
      if (vLoc.z > 0.5) {
        vec4 m = seams(vLoc.xy, 0.7 * max(fine.x, fine.y)) * by;
        diffuseColor.rgb *= 1.0 - min(m.x, 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16), m.y * 0.55);
        // Its face's own two ways, out of how the picture runs over it.
        float det = wx.x * wy.y - wx.y * wy.x; det = abs(det) < 1e-12 ? 1e-12 : det;
        vec3 U = (px_ * wy.y - py_ * wx.y) / det, V = (py_ * wx.x - px_ * wy.x) / det;
        slope += vec2(dot(U, T), dot(U, B)) * m.z + vec2(dot(V, T), dot(V, B)) * m.w;
      }
    }
#endif
    ${NORMAL}
    vec3 n = normal, c = diffuseColor.rgb * uSteel; float bare = metalnessFactor, rough = roughnessFactor;
    // No ochre in here either, the tape's or the gates'.
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b));
    vec3 more = vSec.w < -0.5 ? vec3(0.0) : cracks(int(vSec.w + 0.5), vLoc.xy, n, g, T, B);
    float lit = vSec.w < -0.5 ? s * smoothstep(-0.05, 0.2, dot(g, -normalize(vW))) : clamp(dot(more, vec3(0.8)), 0.0, 1.0);
    // Out of the light a pilot is hardly brighter than plate, so there the plate keeps still (yard-mat.js).
    float calm = 1.0 - lit, tone = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(1.0, min(tone, 0.034 + 0.32 * tone) / max(tone, 1e-4), calm);
    n = normalize(mix(n, g, 0.50 * calm));
    col = metal(vW, n, g, c, bare, rough, stAo, s, more + uNeon[vW.z < 0.0 ? 0 : 1] * vVar.z);
  }
  // Under the bloom's threshold (main.js), the cracks too: a faceful of them hazed the screen white and hid who stood there.
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - 0.12, 0.0) * 2.6;
  // The air: a little of the core's light in all of it, more the nearer the eye's ray goes by the middle.
  vec3 way = -eye; float b = dot(cameraPosition, way), h = sqrt(max(dot(cameraPosition, cameraPosition) - b * b, 0.0) + 180.0);
  col = mix(col, uAir, 1.0 - exp(-dist * 0.0022)) + uCore * 0.007 * (atan((dist + b) / h) - atan(b / h)) / h;
  gl_FragColor = vec4(col, diffuseColor.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** Everything the reactor is built of, or with `paint` the stencils on it. `cubes`: how many throw a shadow. */
export function chamberMaterial(uniforms, cubes, paint = false) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag(cubes), uniforms, defines: { [paint ? 'ST_STENCIL' : 'ST_WALL']: 1 },
    ...paint && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  })
  mat.station = uniforms // where Station.bake puts the art
  return mat
}

/** The core's cracks as the shader reads them: a row of ends and a row of widths to a face. */
export function crackTexture() {
  const a = new Float32Array(MOST * 12 * 4)
  CRACKS.forEach((list, f) => list.forEach(([u0, v0, u1, v1, w0, w1], i) => { a.set([u0, v0, u1, v1], (f * 2 * MOST + i) * 4); a.set([w0, w1], ((f * 2 + 1) * MOST + i) * 4) }))
  const t = new THREE.DataTexture(a, MOST, 12, THREE.RGBAFormat, THREE.FloatType)
  t.needsUpdate = true
  return t
}

// GL's own six faces, and for each which of the core's it is and which way that one's sides run on it.
const SIDES = [[1, -1, -1], [0, 1, -1], [3, 1, 1], [2, 1, -1], [5, 1, -1], [4, -1, -1]]
const PX = 512, TIMES = 16
/**
 * What it throws which way (core.js lantern): its faces as they are, for that is what a cube map is of, bright where they are
 * cracked. Drawn over and over, each a little to one side, for a light has a size. That is wider than a
 * fin, so those do not show.
 */
export function* lanternTexture() {
  const faces = [], S = PX / (2 * HALF)
  for (const [f, su, sv] of SIDES) {
    const c = document.createElement('canvas'), g = (c.width = c.height = PX, c.getContext('2d'))
    g.fillStyle = '#000'; g.fillRect(0, 0, PX, PX)
    const open = new Path2D()
    for (const [u0, v0, u1, v1, w0, w1] of CRACKS[f]) {
      const L = Math.hypot(u1 - u0, v1 - v0), t = [(u1 - u0) / L, (v1 - v0) / L]
      for (const [i, [d, w]] of [[0, -w0], [L, -w1], [L, w1], [0, w0]].entries()) { // all wound one way, or two that lap make a hole
        open[i ? 'lineTo' : 'moveTo'](PX / 2 + su * S * (u0 + t[0] * d - t[1] * w), PX / 2 + sv * S * (v0 + t[1] * d + t[0] * w))
      }
      open.closePath()
    }
    g.globalCompositeOperation = 'lighter'
    for (let i = 0; i < TIMES; i++) {
      const r = BLUR * 1.15 * Math.sqrt((i + 0.5) / TIMES) * S, a = i * 2.39996
      g.setTransform(1, 0, 0, 1, Math.cos(a) * r, Math.sin(a) * r)
      g.fillStyle = `rgba(255,255,255,${1 / TIMES})`; g.fill(open)
    }
    faces.push(c)
    yield
  }
  const t = new THREE.CubeTexture(faces)
  Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, flipY: false, needsUpdate: true })
  return t
}
