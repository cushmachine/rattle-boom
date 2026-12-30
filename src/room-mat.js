import { SLOPE, SURFACE, NORMAL, BARS } from './station-mat.js'

// How the plate of a closed room is drawn whose light is worked out in the shader:
// BIG STAR's (chamber-mat.js), CORNER's (metro-mat.js), LANE's (barrel-mat.js) and AIRLOCK's (dock-mat.js). Each says for itself what
// lights a place; what they share is here. The cubes between it and a lamp (past). What is
// let into a wall (Face.trench, Face.well): it is one flat quad, for nothing may be cut
// into the walls or stand off them further than a stride, and what is inside it is
// found by following the eye's ray into it. And what a bare plate has on it up close
// (seams).

/** What a cube does to light; it wants `far_`, m to the light, and `px`, m to a pixel. DEEP's low look has it too (quarry-low.js). */
export const PAST = /* glsl */ `/**
 * How much of a light a cube lets by, or a box: 1 all, 0 none. p from its middle, in its own frame, d the way to the light, h half its sides, r how big the light is.
 * Seen along the ray a cube is six-sided: how far inside that is the least of how far inside each edge, and an edge is
 * where one pair of faces is left just as another is come in by. Outside it goes below nothing without a step.
 */
float past(vec3 p, vec3 d, vec3 h, float r) {
#ifndef PAST_LONG
  float n = -dot(p, d);
  if (n < 0.0) return 1.0;
#endif
  vec3 e = max(abs(d), 1e-4), q = p * mix(vec3(-1.0), vec3(1.0), step(0.0, d)), lo = (-h - q) / e, hi = (h - q) / e;
#ifdef PAST_LONG
  if (min(hi.x, min(hi.y, hi.z)) < 0.0) return 1.0; // a long one may be in the way with its middle behind you, or along you and not in it
  float n = max(max(lo.x, max(lo.y, lo.z)), 0.0);
#endif
  vec3 k = e * e.yzx / sqrt(e * e + e.yzx * e.yzx), a = min(hi - lo.yzx, hi.yzx - lo) * k;
  float w = n * r / far_ + px;
  return 1.0 - smoothstep(-w, w, min(a.x, min(a.y, a.z)));
}
float past(vec3 p, vec3 d, float h, float r) { return past(p, d, vec3(h), r); }
`

const HEAD = /* glsl */ `
uniform sampler2D uA, uB, uGrain;
varying vec3 vW, vN, vT, vB; varying vec2 vS;
varying vec4 vLoc;       // plate: where on its face, and, if it is bare enough to be given seams, how far apart. Trench: metres along it and across, half its width, its depth. Well: x, y, radius, depth
varying vec4 vVar;       // plate: as on TORUS, tone, roughness, glow, and which plate (or -1, plain metal). Trench: pitch and thickness of its fins, how bright its lamp, and whose colour
flat varying vec4 vSec;  // two numbers of what is in the way; plate 0, trench 1, well 2; which face of the core, or -1

vec3 eye;                // the way to the camera
float far_, px;          // m from here to the light; and to a pixel, a little more
vec3 at_; vec2 rim;      // inside a trench or a well: the point the eye's ray met, and half its opening (or its radius, -1)
${PAST}${BARS}vec3 turn(vec4 t, vec3 v) { return v + 2.0 * cross(t.xyz, cross(t.xyz, v) + t.w * v); }
/** Which cubes: n of eight, four to a number. */
int cube(int n) { return int(uint(n < 4 ? vSec.x : vSec.y) >> uint((n & 3) * 6) & 63u) - 1; }
/** How much of a light that way, in the face's own axes, gets past the lip of what is let in to where the eye's ray met it. */
float lip(vec3 L) {
  vec2 a = at_.xy - L.xy / max(L.z, 0.05) * at_.z;
  if (rim.y < 0.0) return smoothstep(0.08, -0.08, length(a) - rim.x);
  a = abs(a) - rim;
  return smoothstep(0.05, -0.05, max(a.x, a.y));
}
/** The gleam of a light that way on metal bumped to n. */
float glint(vec3 n, vec3 to, float rough) {
  vec3 h = eye + to; h /= max(length(h), 1e-4); float nh = max(dot(n, h), 0.0), k = rough + 0.12, a2 = k * k * k * k, dd = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (dd * dd);
}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/**
 * What a bare plate has on it up close, at q metres over its face: seams, dealt over a grid of cell m (a quarter of
 * the least plate on it), with a row of rivets down one side. x how much to darken, y how pale a rivet, zw which way it leans.
 */
vec4 seams(vec2 q, vec2 cell, float w) {
  vec4 o = vec4(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 c = k == 0 ? q : q.yx, m = k == 0 ? cell : cell.yx, g = c / m; float at = floor(g.x + 0.5);
    if (hash(vec2(at, floor(g.y)) + (k == 0 ? 7.0 : 91.0)) < 0.60) continue;
    float x = c.x - at * m.x, l = smoothstep(0.009 + w, 0.009 - w, abs(x));
    vec2 r = vec2(x - 0.085, (fract(c.y / 0.275) - 0.5) * 0.275); float d = length(r), top = smoothstep(0.019 + w, 0.019 - w, d), rim = smoothstep(0.030 + w, 0.024, d) - top;
    vec2 lean = vec2(-sign(x) * smoothstep(0.034, 0.012, abs(x)) * 0.35, 0.0) + r / 0.019 * top * 0.55;
    float lip = smoothstep(0.012, 0.018, -x) * smoothstep(0.034 + w, 0.026, -x);
    o += vec4(l * 0.85 + max(rim, 0.0) * 0.45, top + lip * 0.35, k == 0 ? lean : lean.yx);
  }
  return o;
}
`

/**
 * `light`: the map's own uniforms and functions, among them
 *   vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more)
 * what metal at p, bumped to n, its surface facing g, sends to the eye; ao: how open it is; s: how
 * much light gets there; more: what else falls on it. And in main():
 *   long    (not in main) true if what is in the way may be long, and not only cubes
 *   begin   s, and `neon`, the colour of what is let in here
 *   lip     s of a point inside something let in (at_, rim)
 *   over    the last two of metal's, for what is laid across that
 *   hot, well   a trench, or a well, of its own
 *   paint   c, the plate's colour, put right
 *   more    `more`, and `lit`: 1 in the light, 0 out of it
 *   calm    how still plate keeps, if it is not only by lit
 *   near    how far off it is, for what is only seen up close
 *   grain   how much of the fine grain's own tone it has there, if not all
 *   glow    the last of metal's, for plate
 *   air     col, once all is in
 */
export const roomFrag = o => (o.long ? '#define PAST_LONG\n' : '') + '#define ST_FINE vLoc.xy * 0.55\n' + SLOPE + HEAD + o.light + /* glsl */ `
void main() {
  vec3 g = normalize(vN), T = normalize(vT), B = normalize(vB), normal = g, col;
  eye = cameraPosition - vW; float dist = length(eye); eye /= dist;
  vec2 wx = dFdx(vLoc.xy), wy = dFdy(vLoc.xy), fine = abs(wx) + abs(wy); vec3 px_ = dFdx(vW), py_ = dFdy(vW); px = 0.012 + 0.6 * length(fwidth(vW));
  vec4 diffuseColor = vec4(1.0); float metalnessFactor = 0.0, roughnessFactor = 0.7;
  ${o.begin}
#ifdef ST_WALL
  if (vSec.z > 0.5) {
    // Into it, along the eye's ray, to the first thing it meets.
    vec3 d = -vec3(dot(eye, T), dot(eye, B), max(dot(eye, g), 0.02)), q, m; float deep = vLoc.w, t, cover, ao, lamp = 0.0;
    vec4 G = texture2D(uGrain, vS * 5.0);
    d += vec3(lessThan(abs(d), vec3(1e-4))) * 1e-3;
    if (vSec.z < 1.5) {
      float half_ = 0.5 * (vVar.x - vVar.y), x = (fract(vLoc.x / vVar.x) - 0.5) * vVar.x, w = vLoc.z, f = fine.x * 0.7 + 1e-3;
      cover = smoothstep(half_ - f, half_ + f, abs(x));
      x = clamp(x, -half_, half_);
      vec3 to = vec3(((d.x > 0.0 ? half_ : -half_) - x) / d.x, ((d.y > 0.0 ? w : -w) - vLoc.y) / d.y, deep / -d.z);
      t = max(min(to.x, min(to.y, to.z)), 0.0);
      q = vec3(x, vLoc.y, 0.0) + d * t;
      m = t == to.z ? vec3(0.0, 0.0, 1.0) : t == to.x ? vec3(-sign(d.x), 0.0, 0.0) : vec3(0.0, -sign(d.y), 0.0);
      at_ = q; rim = vec2(half_, w);
      ${o.lip}
      float up = q.z + deep, k = clamp(up / deep, 0.0, 1.0);
      ao = mix(0.30, 0.85, k);
      vec3 c = vec3(0.038, 0.047, 0.066) * (0.5 + G.a), at = normalize(T * m.x + B * m.y + g * m.z);
${o.hot ?? '      '}{
        // The lamp along its floor, and what that puts on its sides.
        if (t == to.z) lamp = smoothstep(0.15 + f, 0.13 - f, abs(q.y)) * step(abs(q.x), half_ - 0.12) * step(0.01, vVar.z);
        col = mix(metal(vW + g * q.z, at, g, c, 0.6, 0.6, ao, s, neon * vVar.z * (t == to.z ? 0.5 : 2.2) / (0.5 + up * up * 9.0)), neon, lamp);
      }
      if (w > 0.72 && vVar.w < 1.5) cover = max(cover, stBars(vLoc.y / 0.36, -0.07, 0.07, max(fine.y / 0.36, 1e-3)));
    } else {
      float r = vLoc.z, a = dot(d.xy, d.xy) + 1e-6, b = dot(vLoc.xy, d.xy), side = (sqrt(max(b * b - a * (dot(vLoc.xy, vLoc.xy) - r * r), 0.0)) - b) / a, down = deep / -d.z;
      t = max(min(side, down), 0.0); q = vec3(vLoc.xy, 0.0) + d * t;
      m = side < down ? vec3(-q.xy / r, 0.0) : vec3(0.0, 0.0, 1.0);
      at_ = q; rim = vec2(r, -1.0);
      ${o.lip}
      ao = mix(0.25, 0.8, 1.0 - clamp(-q.z / deep, 0.0, 1.0));
      vec3 c = vec3(0.036, 0.045, 0.064) * (0.5 + G.a);
      // Rings down its side; at the bottom, the tops of the rods.
      if (side < down) c *= 0.55 + 0.45 * smoothstep(0.30, 0.36, abs(fract(-q.z / 1.25) - 0.5)) * 2.0;
      else { vec2 k = fract(q.xy / 1.1) - 0.5; float o = length(k), f = fine.x * 1.2; c *= mix(0.35, 2.0, smoothstep(0.38 + f, 0.36 - f, o)); lamp = vVar.z * smoothstep(0.15 + f, 0.12 - f, o) * step(length(q.xy), r - 0.9); }
      col = metal(vW + g * q.z, normalize(T * m.x + B * m.y + g * m.z), g, c, 0.6, 0.55, ao, s, vec3(0.0));
      col = mix(col, neon * 0.6, lamp);
      vec2 f = max(fine / vec2(1.5, 0.30), 1e-3), x = vLoc.xy / vec2(1.5, 0.30);
      cover = 1.0 - (1.0 - stBars(x.x, -0.045, 0.045, f.x)) * (1.0 - stBars(x.y, -0.09, 0.09, f.y));
${o.well ?? ''}    }
    if (cover > 0.0) {
      col = mix(col, metal(vW, g, g, vec3(0.054, 0.063, 0.082) * (0.6 + 0.8 * G.a), 0.75, 0.5, 1.0, ${o.over}), cover);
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
    float near_ = ${o.near ?? 'dist'}, by = smoothstep(12.0, 4.0, near_);
    if (by > 0.0) {
      vec4 gC = textureGrad(uGrain, vLoc.yx * 2.1 + 0.37, wx.yx * 2.1, wy.yx * 2.1);
      diffuseColor.rgb *= 1.0 + (gC.a - 0.5) * 0.55 * by${o.grain ? ' * ' + o.grain : ''};
      roughnessFactor = clamp(roughnessFactor + (gC.b - 0.5) * 0.3 * by, 0.16, 1.0);
      slope += stSlope(gC.rg) * 0.05 * by;
      float at = smoothstep(4.5, 1.5, near_); // your camera's cheek against it
      if (at > 0.0) {
        vec4 gX = textureGrad(uGrain, vLoc.xy * 7.3 + 0.11, wx * 7.3, wy * 7.3);
        diffuseColor.rgb *= 1.0 + (gX.a - 0.5) * 0.9 * at${o.grain ? ' * ' + o.grain : ''}; slope += stSlope(gX.rg) * 0.09 * at;
      }
      if (vLoc.z > 0.5) {
        vec4 m = seams(vLoc.xy, vLoc.zw, 0.7 * max(fine.x, fine.y)) * by;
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
    ${o.paint}
    ${o.more}
    // Out of the light a pilot is hardly brighter than plate, so there the plate keeps still (yard-mat.js).
    float calm = ${o.calm ?? '1.0 - lit'}, tone = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(1.0, min(tone, 0.034 + 0.32 * tone) / max(tone, 1e-4), calm);
    n = normalize(mix(n, g, 0.50 * calm));
    col = metal(vW, n, g, c, bare, rough, stAo, s, ${o.glow});
  }
  ${o.air}
  gl_FragColor = vec4(col, diffuseColor.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
