import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { neonMaterial, canvas2d } from './world.js'
import { MOTES } from './station.js'
import { BARS } from './station-mat.js'
import { Hall, HOLD, CARRY, WALL_PX, MAP_H } from './hall.js'
import { HALL_ART } from './hall-art.js'
import { paint } from './station-low.js'
import { takeUp } from './slices.js'

// BLOCKS on the low look: high's own hall (src/hall.js), laid by the same code off the same numbers, so every bay,
// rib, floodlight, number and fitting is where high has it, and lit by high's own light map, drawn once through the
// slices; only drawn for less. The paint is high's drawing at half its size, its relief put in once, read once a
// pixel, and each piece's joint is drawn in the shader. There are no reflections: what high's polish gives back of a
// pale room lit all over is worked out from a few numbers (ROOM, GATES). The blocks are not drawn one by one: all of
// them and the walls are four meshes.

const ROOM = [0.14, 0.165, 0.185]   // what high's reflections hold of the room, all round
const FILL = 0.75                 // how much of that a plate that is not metal gets
const GATES = 2.5                 // and of each gate's light, toward it
const CAST_C = [0.235, 0.231, 0.222] // the concrete, as high's comes out (hall-art.js CAST_FRAG, less what is sunk in it)
const FACES = 2 * WALL_PX / MAP_H // past this, the light map is the blocks'

const VERT = /* glsl */ `
attribute vec4 aTan, aSec, aLoc, aVar;
varying vec3 vW, vN, vT, vB; varying vec4 vSec, vLoc, vVar; varying vec2 vS;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vT = normalize(mat3(modelMatrix) * aTan.xyz); vB = cross(vN, vT) * aTan.w;
  vS = uv; vSec = aSec; vLoc = aLoc; vVar = aVar;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

// What lights a point, as station-mat.js has it for BLOCKS (ST_HALL): the light map, the glow of what is lit, the lamp you carry.
const PARS = d => /* glsl */ `
uniform sampler2D uLit; uniform vec3 uLamp, uAmbient, uGateA, uGateB, uAccentA, uAccentB, uHazeA, uHazeB; uniform float uGateAt; uniform vec4 uCarry;
varying vec3 vW, vN, vT, vB; varying vec4 vSec, vLoc, vVar; varying vec2 vS;
vec3 light(vec3 n) {
  vec3 lit = texture2D(uLit, vLoc.xy).rgb;
  if (vLoc.y > ${FACES.toFixed(4)}) lit /= 1.0 + max(dot(lit, vec3(0.3, 0.5, 0.2)) - 1.2, 0.0) * ${HOLD.toFixed(2)}; // a block full in a floodlight stays concrete
  vec3 to = uCarry.xyz - vW; float d2 = max(dot(to, to), 1e-4);
  return uAmbient + lit + mix(uLamp, vW.z < 0.0 ? uAccentA : uAccentB, vLoc.z) * vVar.z + uLamp * max(dot(n, to), 0.0) * uCarry.w / (sqrt(d2) * (d2 + 6.0));
}
// What high's reflections give back of the room, the same all round and each gate's light from where it is: what a plate
// of albedo alb, m of it metal, has of it from all round, and what it gives back as a mirror would, more at a slant.
vec3 room(vec3 n, vec3 alb, float m) {
  vec3 eye = normalize(cameraPosition - vW), r = reflect(-eye, n), a = vec3(${ROOM.join(', ')}), b = a;
  for (int i = 0; i < 2; i++) {
    vec3 to = vec3(0.0, 0.0, i == 0 ? -uGateAt : uGateAt) - vW; float d2 = dot(to, to);
    vec3 g = (i == 0 ? uGateA : uGateB) * ${GATES.toFixed(2)} * inversesqrt(max(d2, 1.0)) * 900.0 / (900.0 + d2);
    a += g * max(dot(n, to), 0.0); b += g * max(dot(r, to), 0.0);
  }
  float s = 1.0 - clamp(dot(n, eye), 0.0, 1.0);
  return alb * (1.0 - m) * a * ${FILL.toFixed(2)} + (mix(vec3(0.04), alb, m) + (1.0 - m) * 0.25 * s * s * s * s) * b;
}
// The air in front of a gate, lit by it (station-mat.js stGlow).
vec3 glow(vec3 to) {
  float L = length(to); vec3 d = to / max(L, 1e-4), e = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 q = cameraPosition - vec3(0.0, 0.0, i == 0 ? -uGateAt : uGateAt);
    float b = dot(q, d), h = sqrt(max(dot(q, q) - b * b, 0.0) + 190.0);
    e += (i == 0 ? uGateA : uGateB) * (atan((L + b) / h) - atan(b / h)) / h;
  }
  return e;
}
// Nothing on a wall goes over the bloom's threshold, the far end is in the haze, and the gates light the air.
vec4 done(vec3 c, float a) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c /= 1.0 + max(l - 0.30, 0.0) * 1.5;
  vec3 to = vW - cameraPosition;
  c = mix(c, mix(uHazeA, uHazeB, smoothstep(-0.55, 0.55, mix(cameraPosition.z, vW.z, 0.6) / 58.0)), smoothstep(${d.near.toFixed(1)}, ${d.far.toFixed(1)}, length(to)));
  return vec4(c + glow(to) * a, a);
}
float deal(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(deal(i), deal(i + vec2(1, 0)), f.x), mix(deal(i + vec2(0, 1)), deal(i + 1.0), f.x), f.y); }
// World's grain (rockTextures' roughness, 0.79 give or take 0.036) as high's sheet of grain has it: 0 to 1 about 0.5.
uniform sampler2D uGrain;
float grain(vec2 u) { return 0.5 + 3.9 * (texture2D(uGrain, u).g - 0.79); }
// How much of a pixel f wide at d is within w of 0: fainter, not thinner, where that is under a pixel.
float joint(float d, float w, float f) { return clamp((min(d + 0.5 * f, w) - max(d - 0.5 * f, -w)) / f, 0.0, 1.0); }
`

// The walls and the blocks' steel (KIT), the blocks' concrete (CAST), their numbers (MARK), the grating (GRATE).
const FRAG = d => PARS(d) + BARS.replace(/^ {2}/gm, '') + /* glsl */ `
uniform sampler2D uKit;
void main() {
  vec3 n = normalize(vN);
  vec3 e = light(n);
  // The grain of high's sheet, huge and off the world: it runs on over the joints.
  float big = 0.74 + 0.52 * grain(vec2(dot(vW, vec3(0.031, 0.022, 0.015)), dot(vW, vec3(-0.012, 0.029, 0.034))));
#if defined(KIT)
  float m = 0.7, c = 0.2, ao = vLoc.w;                     // a plain quad (Sheet.plain): dark metal
  if (vVar.w > -0.5) {
    vec4 k = texture2D(uKit, vS);
    c = pow(k.r, 2.2); m = k.g;
    // Its joint, off the piece's own box on the sheet (hall-art.js PIECES): as sharp through a scope as off one.
    vec2 u = vec2(vS.x, 1.0 - vS.y) * 8.0, f = max(fwidth(u) * 1.5, vec2(1e-4));
    vec4 b = u.y < 4.0 ? (u.x < 4.0 ? vec4(0, 0, 4, 4) : u.y < 2.0 ? vec4(4, 0, 4, 2) : u.x < 6.0 ? vec4(4, 2, 2, 2) : vec4(6, 2, 2, 2))
           : u.y < 5.0 ? vec4(0, 4, 8, 1) : u.y < 6.0 ? vec4(0, 5, 8, 1) : u.y < 7.0 ? (u.x < 4.0 ? vec4(0, 6, 4, 1) : vec4(4, 6, 4, 1))
           : u.x >= 4.0 ? vec4(4, 7, 4, 1) : u.y < 7.5 ? vec4(0, 7, 4, 0.5) : vec4(0, 7.5, 4, 0.5);
    vec2 g = min(u - b.xy, b.xy + b.zw - u) * 2.0;
    c *= 1.0 - 0.75 * max(joint(g.x, 0.035, f.x * 2.0), joint(g.y, 0.035, f.y * 2.0));
  }
  // And the grain of each plate close by (station-mat.js gN): its mean, once it is under a pixel.
  vec3 alb = c * mix(vSec.rgb, vec3(0.75), m * 0.75) * vVar.x * big * (0.86 + 0.28 * grain(vS * 8.0 + vVar.w));
  vec3 col = (alb * (1.0 - m) * e / ${Math.PI.toFixed(5)} + room(n, alb, m)) * ao;
  gl_FragColor = done(col, 1.0);
#elif defined(CAST)
  // Cast concrete (hall-art.js CAST): boards, tie holes, and World's grain for the cloud in it. vS is in 8 m tiles.
  vec2 bd = vS * vec2(2.0, 4.0), fb = abs(fract(bd) - 0.5), w = max(fwidth(bd), vec2(1e-4));
  vec3 alb = vec3(${CAST_C.join(', ')}) * (0.62 + 0.76 * grain(vS * 0.61)) * (0.93 + 0.14 * deal(floor(bd) + 3.0)) * (0.80 + 0.40 * grain(vS * 4.3 + 0.37));
  alb = mix(alb, vec3(${CAST_C.join(', ')}) * vec3(0.60, 0.33, 0.18), smoothstep(0.62, 0.78, soft(vS * vec2(30.0, 5.0) + 60.0)) * 0.35); // rust run out of the ties
  alb *= 1.0 - 0.35 * max(joint(0.5 - fb.x, 0.004, w.x), joint(0.5 - fb.y, 0.006, w.y));
  vec2 tie = (fb - vec2(0.36, 0.28)) / vec2(2.0, 4.0) * 8.0;
  alb *= 1.0 - 0.55 * smoothstep(0.075, 0.055, length(tie));
  alb *= vSec.rgb * vVar.x * big;
  gl_FragColor = done(alb * e / ${Math.PI.toFixed(5)} + room(n, alb, 0.0), 1.0);
#elif defined(MARK)
  float a = texture2D(uKit, vS).a * smoothstep(0.34, 0.52, grain(vW.xy * 0.31 + vW.z * 0.23) + 0.12) * 0.72;
  if (a < 0.01) discard;
  gl_FragColor = done(vSec.rgb * e / ${Math.PI.toFixed(5)}, a);
#else
  // vS is metres along the channel and across it (station-mat.js ST_GRATE): a bar has a depth, and what you see of it is its side.
  const vec2 pitch = vec2(0.15, 0.25), wide = vec2(0.028, 0.022); const float deep = 0.035;
  vec3 eye = normalize(cameraPosition - vW); float down = max(dot(eye, n), 0.05);
  vec2 lean = vec2(dot(eye, vT), dot(eye, vB)) / down * deep;
  vec2 f = max(1.6 * fwidth(vS) / pitch, 1e-3), x = vS / pitch, a = (-0.5 * wide - max(lean, 0.0)) / pitch, b = (0.5 * wide - min(lean, 0.0)) / pitch, h = 0.5 * wide / pitch;
  float top = 1.0 - (1.0 - stBars(x.x, -h.x, h.x, f.x)) * (1.0 - stBars(x.y, -h.y, h.y, f.y));
  float all = 1.0 - (1.0 - stBars(x.x, a.x, b.x, f.x)) * (1.0 - stBars(x.y, a.y, b.y, f.y));
  gl_FragColor = done(vSec.rgb * mix(0.3, 1.0, top / max(all, 1e-3)) * e / ${Math.PI.toFixed(5)}, all);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** High's hall, laid as high lays it (Hall), and drawn the low look's way: no dust, no reflections, and its own materials. */
export class LaidHall extends Hall {
  constructor(world) {
    super(world)
    this.parts = new Map() // material -> geometries, made one mesh each once the blocks are in (dress)
    this.world.air = this.air // main.js applySky: the bodies' fog and lights, as on high
  }

  _dust() { for (let i = 0; i < MOTES * 4; i++) this.rng() } // high's motes' numbers, so what comes after is dealt as on high

  _put(mat, geo) { (this.parts.get(mat) ?? this.parts.set(mat, []).get(mat)).push(geo) }

  *_finish() {
    const d = { near: this.air.near, far: this.air.far }, frag = FRAG(d), [cyan, , amber] = this.probes.map(p => p.accent ?? new THREE.Color())
    const kit = yield* paint(HALL_ART, (c, i, k, h) => { c[i * 4] = Math.min(255, c[i * 4] * k); c[i * 4 + 1] = h[i * 4 + 2] })
    kit.colorSpace = THREE.NoColorSpace
    const big = HALL_ART.stencils(), [small, g] = canvas2d(1) // at half high's size
    small.width = big.width / 2; small.height = big.height / 2
    g.drawImage(big, 0, 0, small.width, small.height)
    const marks = Object.assign(new THREE.CanvasTexture(small), { anisotropy: 8 })
    yield
    const lit = this.lit, shared = {
      ...lit, uAccentA: { value: cyan }, uAccentB: { value: amber }, uHazeA: { value: this.wears.uHazeA }, uHazeB: { value: this.wears.uHazeB }, uGrain: { value: null },
    }
    this.grain = shared.uGrain
    const make = (kind, map, o = {}) => Object.assign(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `#define ${kind}\n` + frag, uniforms: { ...shared, uKit: { value: map } }, ...o }), { kit: map })
    const wall = this.wall = make('KIT', kit), cast = this.cast = make('CAST', null)
    this.marks = make('MARK', marks, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const grate = this.grate = make('GRATE', null, { transparent: true, depthWrite: false })
    for (const p of this.probes) { p.steel = wall; p.cast = cast }
    for (const s of this.sheets) this._put(wall, s.geometry())
    this._put(this.marks, this.stencils.geometry())
    this._put(grate, this.grates.geometry())
    const lamp = neonMaterial(0xe9f2ff, 0.84), dead = neonMaterial(0x23262a) // hall.js LAMP
    for (const [flat, mat] of [[this.on, lamp], [this.off, dead]]) this.scene.add(new THREE.Mesh(flat.geometry(), mat))
    this.sheets = this.on = this.off = this.grates = null
    this.world.carry = l => lit.uCarry.value.set(l.position.x, l.position.y, l.position.z, l.intensity * CARRY)
  }

  /** A block as high dresses it, its pieces put with the walls' to be drawn together. */
  stone(mesh, h) {
    super.stone(mesh, h)
    for (const m of [...mesh.children]) { mesh.remove(m); this._put(m.material, m.geometry.translate(mesh.position.x, mesh.position.y, mesh.position.z)) }
  }

  /** Once the blocks are in: each material's pieces made one mesh, and World's own grain and sky held to be freed. */
  *dress() {
    const { roughnessMap: grain, normalMap, map } = this.world._rockMat
    this.grain.value = grain
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat)
      for (const g of geos) g.dispose()
      mesh.renderOrder = mat === this.grate || mat === this.cast ? -1 : 0 // the grating under your shadow and whatever else is see-through; the blocks before the walls behind them
      this.scene.add(mesh)
      yield
    }
    Object.assign(this.wall, { grain, bumps: normalMap, albedo: map, sky: this.world.envMap }) // World's, which nothing draws now but which must still be freed
    this.parts = null
    this.world.bake = renderer => this.bake(renderer)
  }

  /** The light map (Hall._map), drawn a piece at a time, once the renderer is to hand (main.js, ahead.js). */
  *bake(renderer) {
    const map = this._map(renderer, false), [rt] = this.targets.splice(0)
    this.wall.addEventListener('dispose', () => rt.dispose()) // main.js disposeArena frees what is on a material, and a render target is not
    yield* takeUp(renderer)
    yield* map.slowly()
    map.done()
    this.world.bake = null
  }
}
