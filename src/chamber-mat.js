import * as THREE from 'three'
import { VERT } from './yard-mat.js'
import { roomFrag } from './room-mat.js'
import { AWAY, BETWEEN, BLUR, CRACKS, HALF, MOST, R, STEPS } from './core.js'

// How BIG STAR's reactor is lit (src/chamber.js): by its core, and next to nothing
// else. The core is a place and not a direction, so shadows run outward from the
// middle of the room, wider and softer the further they go. All that throws one is
// a cube, so they are worked out here, as LATTICE's are, and each piece is told which
// few cubes could be in its way. LATTICE's past() (yard-mat.js) will not do for them: it
// measures by the one edge the ray is nearest to going in and out by, which on a girder
// is the one that matters, and on a turned cube changes in the middle of nothing.
//
// How its plate is drawn, and what is let into it, is room-mat.js's. The cracks of the
// core are a trench too, with a light at the bottom.

const frag = cubes => roomFrag({
  light: /* glsl */ `
uniform highp sampler2D uCracks; uniform samplerCube uLantern; uniform vec4 uCoreTurn;
uniform vec3 uFaint, uCore, uFull, uHeart, uAmbient, uSteel, uNeon[2], uAir; uniform vec4 uCube[${cubes}], uTurn[${cubes}], uCarry; uniform float uH;
float corelight(vec3 p) {
  if (dot(p, normalize(vN)) >= 0.0) return 0.0;
  far_ = length(p); vec3 d = -p / far_;
  float s = mix(${BETWEEN.toFixed(2)}, 1.0, textureCube(uLantern, turn(uCoreTurn, -d)).r);
  for (int n = 0; n < 8; n++) {
    int i = cube(n);
    if (i < 0 || s < 0.004) return s;
    s *= past(turn(uTurn[i], p - uCube[i].xyz), turn(uTurn[i], d), uCube[i].w, ${R.toFixed(2)});
  }
  return s;
}

/** What metal at p, bumped to n, its surface facing g, sends to the eye. ao: how open it is. */
vec3 metal(vec3 p, vec3 n, vec3 g, vec3 c, float bare, float rough, float ao, float s, vec3 more) {
  float d = length(p); vec3 to = -p / d;
  float face = dot(g, to), sun = max(dot(n, to), 0.0) * smoothstep(0.0, 0.10, face) * s / (1.0 + d * d / ${(AWAY * AWAY).toFixed(1)});
  vec3 core = mix(mix(uFaint, uCore, smoothstep(${STEPS[0]}, ${STEPS[1]}, s)), uFull, smoothstep(${STEPS[1]}, ${STEPS[2]}, s)), e = core * sun, spec = vec3(0.0), r = reflect(-eye, n), F = mix(vec3(0.04), c * 1.6, bare);
  float nv = clamp(dot(n, eye), 0.0, 1.0), tight = mix(26.0, 5.0, rough);
  F += (1.0 - F) * 0.35 * pow(1.0 - nv, 5.0) * (1.0 - rough);
  spec += core * sun * smoothstep(0.15, 0.8, s) * F * glint(n, to, rough) * 0.16; // and no glint of a core that does not show from there: it is a blob of light with nothing to explain it
  // The dark: a cold steel, a little paler on what faces the way the eye came.
  e += uAmbient * ao * (0.70 + 0.30 * n.y * n.y + 0.25 * nv);
  spec += uAmbient * F * (0.30 + 0.75 * pow(1.0 - nv, 3.0)) * (1.0 - 0.5 * rough); // and off bare metal, more the flatter you look along it
  // The gates and the tubes round their walls: each lights its own end of the room and no more.
  float end = p.z < 0.0 ? -1.0 : 1.0; vec3 neon = uNeon[p.z < 0.0 ? 0 : 1], wash = neon * (p.z < 0.0 ? 1.0 : 0.6); // amber thin over grey is brown
  vec3 at = vec3(clamp(p.x, -24.0, 24.0), clamp(p.y, -13.0, 13.0), end * (uH + 1.5)) - p; float d2 = dot(at, at), l = max(sqrt(d2), 1e-3); // in a gate's recess the nearest of it is here
  e += wash * max(dot(n, at) / l, 0.0) * step(0.0, dot(g, at)) * abs(at.z) / l * 190.0 / (d2 + 260.0) * ao;
  spec += neon * F * pow(max(dot(r, at) / l, 0.0), tight) * 60.0 / (d2 + 200.0) * ao;
  for (int i = 0; i < 2; i++) {
    vec2 q = i == 0 ? p.yz : p.xz, m = i == 0 ? n.yz : n.xz;
    vec2 b = vec2((q.x < 0.0 ? -1.0 : 1.0) * (uH - 0.45), end * (uH - 0.45)) - q; float b2 = dot(b, b);
    e += neon * max(dot(m, b), 0.0) / ((b2 + 0.1) * (1.0 + b2 * 0.02)) * 1.1 * ao;
  }
  vec3 mine = uCarry.xyz - p; float m2 = max(dot(mine, mine), 1e-4);
  e += vec3(0.72, 0.84, 1.0) * max(dot(n, mine), 0.0) * uCarry.w / (sqrt(m2) * (m2 + 6.0));
  return c * (1.0 - 0.35 * bare) * (e + more) + spec * ao;
}

/** Off the cracks of the core's face f, on a point of it at q, bumped to n. */
vec3 cracks(int f, vec2 q, vec3 n, vec3 g, vec3 T, vec3 B) {
  float e = 0.0; vec2 m = vec2(dot(n, T), dot(n, B)); float up = dot(n, g);
  for (int i = 0; i < ${MOST}; i++) {
    vec4 s = texelFetch(uCracks, ivec2(i, f * 2), 0), w = texelFetch(uCracks, ivec2(i, f * 2 + 1), 0);
    if (w.x == 0.0) break;
    vec2 ab = s.zw - s.xy; float t = clamp(dot(q - s.xy, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    vec2 to = s.xy + ab * t - q; float l = length(to), wide = mix(w.x, w.y, t), d = max(l - wide, 0.0);
    e += wide * 2.2 / (0.5 + d * d * 0.75) * max(dot(m, to) / max(l, 0.01) * 1.6 + up * 0.26, 0.0);
  }
  return uHeart * e;
}
`,
  begin: `float s = vSec.w < -0.5 ? corelight(vW + g * 0.01) : 0.0, open_ = s;
  vec3 neon = vVar.w > 1.5 ? uHeart : uNeon[vVar.w > 0.5 ? 1 : 0], in_ = -vW / length(vW); in_ = vec3(dot(in_, T), dot(in_, B), dot(in_, g));`,
  lip: 's *= lip(in_);',
  over: 'open_, vSec.w < -0.5 ? vec3(0.0) : uHeart * 0.35',
  hot: `      if (vVar.w > 1.5) {
        // The core's: white at the bottom, and up its sides the violet of it, less and less to the lip.
        float hot = t == to.z ? 1.0 - 0.14 * smoothstep(0.2, 1.0, max(abs(q.y) / w, abs(q.x) / half_)) : 0.86 * pow(1.0 - k, 0.9);
        col = mix(uHeart * (0.10 + 1.15 * hot), vec3(0.90, 0.84, 1.0), smoothstep(0.45, 0.95, hot)) * vVar.z * (0.70 + 0.20 * G.a);
        col *= 1.0 - 0.38 * smoothstep(0.55, 1.0, -d.z); // looked straight down into it is a screenful, with your crosshair on it
      } else `,
  // No ochre in here either, the tape's or the gates'.
  paint: 'c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 1.0, 1.12), smoothstep(0.004, 0.035, c.r - c.b));',
  more: `vec3 more = vSec.w < -0.5 ? vec3(0.0) : cracks(int(vSec.w + 0.5), vLoc.xy, n, g, T, B);
    float lit = vSec.w < -0.5 ? s * smoothstep(-0.05, 0.2, dot(g, -normalize(vW))) : clamp(dot(more, vec3(0.8)), 0.0, 1.0);`,
  glow: 'more + uNeon[vW.z < 0.0 ? 0 : 1] * vVar.z',
  air: `// Under the bloom's threshold (main.js), the cracks too: a faceful of them hazed the screen white and hid who stood there.
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (vSec.z < 0.5 || vVar.z == 0.0) col /= 1.0 + max(l - 0.12, 0.0) * 2.6;
  // The air: a little of the core's light in all of it, more the nearer the eye's ray goes by the middle.
  vec3 way = -eye; float b = dot(cameraPosition, way), h = sqrt(max(dot(cameraPosition, cameraPosition) - b * b, 0.0) + 180.0);
  col = mix(col, uAir, 1.0 - exp(-dist * 0.0022)) + uCore * 0.007 * (atan((dist + b) / h) - atan(b / h)) / h;`,
})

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
