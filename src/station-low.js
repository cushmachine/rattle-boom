import * as THREE from 'three'
import { ACCENT, ENDS, NEON as STRENGTH, PANEL } from './bars.js'
import { CYAN, canvas2d } from './world.js'
import { Wheel } from './station.js'
import { HAZE, NEON } from './station-mat.js'
import { N, Pen, WHEEL_ART } from './station-art.js'

// TORUS on the low look: high's own plating (src/station.js), laid by the same code off the same numbers, so every
// module, rail, number, window and gate is where it is on high; only drawn for less. Its paint is high's own drawing
// (station-art.js), on one texture with its relief put in once, and read once a pixel; there are no reflections.
// The light is high's, worked out per pixel by the same sums (bars.js, station-mat.js NEON): the bars, the seams,
// the bands and the gates let into each stretch. What high's polish gives back is a cool fill (FILL) and how pale the
// plate is (PLATE). The stones are World's, lit as high lights its stone.

const SIZE = 1024                      // px of the paint, each way: half high's
const PLATE = 0.60                     // what high's paint comes to, lit as high lights it
const RAIL = [0.034, 0.037, 0.042]     // a rail, a frame: plain metal, as high has it
const FILL = [0.18, 0.68, 1.04]        // what high's polish gives back of a room lit by cyan bars: half as much again in a spoke, where they are all near
const BARS = 1.15                      // and how much more of the bars

const PARS = d => HAZE + NEON + /* glsl */ `
uniform vec3 uGate[2], uGateAt[2]; uniform vec4 uCarry;
varying vec3 vW, vN;
const vec3 SKY = vec3(1.92), GROUND = vec3(0.11);   // the grey working light high takes off its sky and ground (station-mat.js LIGHT)
const vec3 LAMP = vec3(0.73, 0.80, 1.0), FILL = vec3(${FILL.join(', ')});
float lamp(vec3 to, vec3 n, float cut, float decay) { float d = max(length(to), 0.1); return max(dot(n, to) / d, 0.0) / max(pow(d, decay), 0.01) * pow(clamp(1.0 - pow(d / cut, 4.0), 0.0, 1.0), 2.0); }
// What lights a surface here but the bars: the gates' lamps (Station._gate) and yours.
vec3 lamps(vec3 p, vec3 n) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < 2; i++) { vec3 to = uGateAt[i] - p; if (dot(to, to) < 2116.0) e += uGate[i] * lamp(to, n, 46.0, 1.8); }
  return e + LAMP * uCarry.w * lamp(uCarry.xyz - p, n, 20.0, 2.0);
}
// Nothing on a wall goes over the bloom's threshold, and the far end is in the haze (station-mat.js FOG).
vec3 done(vec3 c, vec3 p) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c /= 1.0 + max(l - 0.30, 0.0) * 1.5;
  return mix(c, stHaze(p), smoothstep(${d.near.toFixed(1)}, ${d.far.toFixed(1)}, distance(p, cameraPosition)));
}
`

const VERT = /* glsl */ `
attribute vec4 aSec, aLoc, aVar;
varying vec3 vW, vN; varying vec4 vSec, vLoc, vVar; varying vec2 vS;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vS = uv; vSec = aSec; vLoc = aLoc; vVar = aVar;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

// The walls, and what is painted on them (PAINT): what they are made of, and the light, as station-mat.js has them.
const WALL = d => PARS(d) + /* glsl */ `
uniform sampler2D uKit; uniform vec3 uAccent, uTube; uniform vec2 uAccentBox; uniform float uFill;
varying vec4 vSec, vLoc, vVar; varying vec2 vS;
float deal(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// How much of a pixel f wide at d is within w of 0: fainter, not thinner, where that is under a pixel.
float joint(float d, float w, float f) { return clamp((min(d + 0.5 * f, w) - max(d - 0.5 * f, -w)) / f, 0.0, 1.0); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(deal(i), deal(i + vec2(1, 0)), f.x), mix(deal(i + vec2(0, 1)), deal(i + 1.0), f.x), f.y); }
void main() {
  vec3 n = normalize(vN), p = vW;
  float s = vLoc.y - abs(vLoc.x);                       // the lit seam at the panel's end
  vec2 q = abs(vLoc.zw) - uAccentBox;                   // the band or the gate let into this stretch
  float a = length(max(q, 0.0));
  vec3 e = mix(GROUND, SKY, n.y * 0.5 + 0.5) + FILL * uFill + lamps(p, n)
         + uNeon * (stNeon(vSec.xy, vec2(dot(n.xz, vSec.zw), n.y), uTube) + 0.20 / (s * s * 2.2 + 0.32)) * ${BARS.toFixed(2)}
         + uAccent * (${PANEL[0]} / (a * a * ${PANEL[1]} + ${PANEL[2]}) * (1.0 - smoothstep(${ENDS[1]}.0, ${ENDS[0]}.0, a)) + vVar.z * 0.5); // the steps into a gate are metal, which gives back less than plate
#ifdef PAINT
  vec4 ink = texture2D(uKit, vS);
  gl_FragColor = vec4(done(ink.rgb * 0.62 * e / ${Math.PI.toFixed(5)}, p), ink.a * 0.72);
  if (gl_FragColor.a < 0.01) discard;
#else
  vec3 alb = vec3(${RAIL.join(', ')});
  if (vVar.w > -0.5) {
    alb = texture2D(uKit, vS).rgb * vVar.x * ${PLATE.toFixed(3)};
    // The grain of high's sheet, huge and off the world: it runs on over the joints, which is what stops the plates reading as tiles.
    alb *= 0.55 + 0.9 * soft(vec2(dot(p, vec3(0.061, 0.043, 0.029)), dot(p, vec3(-0.023, 0.057, 0.067))) * 1.7);
    // Its joint, drawn here off the module's own metres (MODULES), as sharp through a scope as off one: the paint is half high's size.
    vec2 u = vec2(vS.x, 1.0 - vS.y) * 8.0, f = max(fwidth(u) * 1.5, vec2(1e-4));
    vec4 m = u.y < 4.0 ? (u.x < 4.0 ? vec4(0, 0, 4, 4) : u.y < 2.0 ? vec4(4, 0, 4, 2) : vec4(4, 2, 4, 2)) : u.y < 6.0 ? (u.x < 4.0 ? vec4(0, 4, 4, 2) : vec4(4, 4, 4, 2)) : u.x < 2.0 ? vec4(0, 6, 2, 2) : u.x < 4.0 ? vec4(2, 6, 2, 2) : u.y < 7.0 ? vec4(4, 6, 4, 1) : vec4(4, 7, 4, 1);
    vec2 e2 = min(u - m.xy, m.xy + m.zw - u) * 1.5;
    float groove = max(joint(e2.x, 0.045, f.x), joint(e2.y, 0.045, f.y)), lip = max(joint(e2.x - 0.075, 0.015, f.x), joint(e2.y - 0.075, 0.015, f.y)) * (1.0 - groove);
    alb *= (1.0 - 0.7 * groove) * (1.0 + 0.6 * lip);
  }
  gl_FragColor = vec4(done(alb * e / ${Math.PI.toFixed(5)}, p), 1.0);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

// The stones: World's grain (rockTextures), lit as high lights its stone (station-mat.js ST_ROCK).
const ROCK_VERT = /* glsl */ `
varying vec3 vW, vN, vCol; varying vec2 vUv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; vCol = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const ROCK = d => PARS(d) + /* glsl */ `
uniform sampler2D uGrainMap, uBumps; uniform vec3 uKey, uKeyAt, uRim, uRimAt;
varying vec3 vCol; varying vec2 vUv;
float high(vec2 uv) { return (0.961 - texture2D(uGrainMap, uv).g) * 2.833; }
void main() {
  vec3 g = normalize(vN), p = vW;
  vec3 q0 = dFdx(p), q1 = dFdy(p); vec2 s0 = dFdx(vUv), s1 = dFdy(vUv);
  vec3 a = cross(q1, g), b = cross(g, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float det = max(dot(T, T), dot(B, B)), k = det > 0.0 ? inversesqrt(det) * 1.3 : 0.0;
  vec3 bump = texture2D(uBumps, vUv).xyz * 2.0 - 1.0, n = normalize(T * bump.x * k + B * bump.y * k + g * bump.z);
  float h = high(vUv), near_ = 1.0 - smoothstep(1.5, 4.0, length(fwidth(vUv)) * 1200.0);
  if (near_ > 0.0) h = mix(h, h * 0.55 + high(vUv * 4.7 + 0.31) * 0.45, near_);
  vec3 stone = mix(vCol, vec3(0.34, 0.31, 0.28), 0.7) * (0.7 + 0.5 * clamp(h, 0.0, 1.2));
  float ra = max(length(p.xz), 1e-3);
  vec3 e = (mix(GROUND, SKY, n.y * 0.5 + 0.5) / 6.8) * 0.7 + FILL * 0.3 + uKey * max(dot(n, uKeyAt), 0.0) + uRim * max(dot(n, uRimAt), 0.0) + lamps(p, n)
         + uNeon * 1.3 * stNeon(vec2(ra, p.y), vec2(dot(n.xz, p.xz) / ra, n.y), vec3(${(d.Ri + 0.15).toFixed(2)}, ${(d.Ro + 0.25).toFixed(2)}, ${d.Y.toFixed(2)}));
  gl_FragColor = vec4(done(stone * e * ${(0.78 / Math.PI).toFixed(4)}, p), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/**
 * High's paint (`art`, station-art.js) at half its size, with its relief put in: lit from up the sheet, dark in what is
 * sunk. In pieces, as World.build is. `put(c, i, k, h)` writes px i of the colour, k being how much the relief makes it.
 */
export function* paint(art, put = (c, i, k) => { for (let j = 0; j < 3; j++) c[i * 4 + j] = Math.min(255, c[i * 4 + j] * k) }) {
  const p = new Pen(SIZE)
  for (const g of [p.h, p.c]) g.scale(SIZE / N, SIZE / N)
  art.kit(p)
  yield
  const h = p.h.getImageData(0, 0, SIZE, SIZE).data, im = p.c.getImageData(0, 0, SIZE, SIZE), c = im.data, R = 6, L = SIZE - 1
  // What is round each px, a box 2R + 1 across, two ways: what is lower than that is in a recess.
  const H = new Float32Array(SIZE * SIZE), row = new Float32Array(SIZE * SIZE), round = new Float32Array(SIZE * SIZE)
  for (let i = 0; i < H.length; i++) H[i] = h[i * 4]
  yield
  for (let y = 0; y < SIZE; y++) { let s = 0; for (let x = -R; x <= R; x++) s += H[y * SIZE + Math.min(L, Math.max(0, x))]; for (let x = 0; x < SIZE; x++) { row[y * SIZE + x] = s; s += H[y * SIZE + Math.min(L, x + R + 1)] - H[y * SIZE + Math.max(0, x - R)] } }
  yield
  for (let x = 0; x < SIZE; x++) {
    let s = 0
    for (let y = -R; y <= R; y++) s += row[Math.min(L, Math.max(0, y)) * SIZE + x]
    for (let y = 0; y < SIZE; y++) { round[y * SIZE + x] = s / (2 * R + 1) ** 2; s += row[Math.min(L, y + R + 1) * SIZE + x] - row[Math.max(0, y - R) * SIZE + x] }
    if (x % 256 === 255) yield
  }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, up = H[Math.max(0, y - 1) * SIZE + Math.max(0, x - 1)] - H[Math.min(L, y + 1) * SIZE + Math.min(L, x + 1)]
    const k = Math.max(0.25, Math.min(2, 1 + up * 0.012)) * Math.max(0.55, 1 - Math.max(0, round[i] - H[i]) * 0.007)
    put(c, i, k, h)
    if (x === L && y % 256 === 255) yield
  }
  p.c.putImageData(im, 0, 0)
  p.hc.width = 1
  return Object.assign(new THREE.CanvasTexture(p.cc), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
}

/** High's ring, laid as high lays it (Wheel), and drawn the low look's way: no dust, and its own materials. */
export class Laid extends Wheel {
  _dust() {}

  *_finish() {
    const { Ri, Ro, W, Y, S, ci } = this.d, d = { Ri, Ro, W, Y, S, near: this.air.near, far: this.air.far }, white = new THREE.Color(0xffffff)
    const shared = this.uniforms = {
      uHazeA: { value: this.wears.uHazeA }, uHazeB: { value: this.wears.uHazeB }, uAmber: { value: this.wears.uAmber },
      uNeon: { value: new THREE.Color(CYAN).lerp(white, 0.12).multiplyScalar(STRENGTH) },
      // What each gate keeps (Station._gate): 5 m out of the wall.
      uGate: { value: this.world.gates.map(g => new THREE.Color(g.color).lerp(white, 0.2).multiplyScalar(150)) }, uGateAt: { value: this.world.gates.map(g => g.pos.clone().addScaledVector(g.normal, 5 - 0.8)) },
      uCarry: { value: new THREE.Vector4() },
    }
    const kit = yield* paint(WHEEL_ART), wall = WALL(d)
    const make = (i, map, paints = false) => {
      const p = this.probes[i]
      return Object.assign(new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: (paints ? '#define PAINT\n' : '') + wall,
        uniforms: { ...shared, uKit: { value: map }, uAccent: { value: (p.accent?.color ?? new THREE.Color(0)).clone().multiplyScalar(ACCENT) }, uAccentBox: { value: p.accent?.box ?? new THREE.Vector2() }, uFill: { value: i < 8 ? 1 : 1.5 }, uTube: { value: i < 8 ? new THREE.Vector3(Ri + 0.15, Ro + 0.25, Y) : new THREE.Vector3(-ci, ci, S) } },
        ...paints ? { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } : {},
      }), { kit: map }) // for main.js disposeArena, which finds textures on a material and not in its uniforms
    }
    for (const [i, sheet] of this.sheets.entries()) { this.scene.add(new THREE.Mesh(sheet.geometry(), make(i, kit))); yield }
    const big = WHEEL_ART.stencils(), [small, g] = canvas2d(1) // at half high's size
    small.width = big.width / 2; small.height = big.height / 2
    g.drawImage(big, 0, 0, small.width, small.height)
    const ink = Object.assign(new THREE.CanvasTexture(small), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 })
    this.scene.add(new THREE.Mesh(this.stencils.geometry(), make(0, ink, true)))
    this.sheets = this.panes = this.stencils = null
    this.world.carry = l => shared.uCarry.value.set(l.position.x, l.position.y, l.position.z, l.intensity)
  }
}

/** World's stones, once they are in, lit as high lights its stone. */
export function* dressLow(world, laid) {
  const { Ri, Ro, W, Y, S } = laid.d, d = { Ri, Ro, W, Y, S, near: laid.air.near, far: laid.air.far }
  const { roughnessMap: grain, normalMap: bumps, map } = world._rockMat
  grain.anisotropy = bumps.anisotropy = 4
  const mat = new THREE.ShaderMaterial({
    vertexShader: ROCK_VERT, fragmentShader: ROCK(d), vertexColors: true,
    uniforms: {
      ...laid.uniforms, uGrainMap: { value: grain }, uBumps: { value: bumps },
      uKey: { value: new THREE.Color(0xd2e4f7).multiplyScalar(2.1 * 0.6) }, uKeyAt: { value: new THREE.Vector3(110, 150, 80).normalize() },
      uRim: { value: new THREE.Color(0x7d8ea0).multiplyScalar(0.7) }, uRimAt: { value: new THREE.Vector3(-130, -90, -100).normalize() },
    },
  })
  Object.assign(mat, { grain, bumps, albedo: map, sky: world.envMap }) // World's own, which nothing draws now but which must still be freed
  for (const o of world.stars) o.material = mat
  yield
}
