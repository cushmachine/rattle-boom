import * as THREE from 'three'
import { mulberry32 } from './rng.js'
import { ACCENT, NEON } from './bars.js'
import { CYAN, AMBER, neonMaterial } from './world.js'
import { stationMaterial, tubeMaterial, shared, HAZE } from './station-mat.js'
import { stationArt, WHEEL_ART, MODULES, SHEET, STONE } from './station-art.js'
import { compileEach, fence, reflector } from './slices.js'

// TORUS, dressed (the high look, src/gfx.js). World._wheel still builds the
// room: its flat walls and its cubes are what everything lands on, crawls over
// and shoots, and here they are simply not drawn. What is drawn is this, laid
// over them: plating packed out of a sheet of modules, the neon in its
// housings, windows with a thickness, gates you can see into, chipped stone.
// None of it is in world.surfaces or world.roomQuads, and nothing stands more
// than 6 cm off a wall you can crawl (the corners behind the bars aside).
//
// Its randomness is its own. A number drawn from world.rng here would deal a
// different map to everyone on the low look.
//
// The ring is cut in eight, three panels each, centred on the spokes' mouths,
// the gates, and the two stretches between; and the spokes in four. Each piece
// is one mesh, one material and one reflection taken from its middle (light()).

export const V = (x, y, z) => new THREE.Vector3(x, y, z)
const FAR = 999            // "no lit band here"
export const PROBE = 256          // px to a face of a reflection
const HOT = 5              // how much brighter the neon is in a reflection than on the screen
export const PROUD = 0.05         // m a rail or a frame stands off the wall
export const MOTES = 420          // the dust's, each dealt four numbers
const _c = new THREE.Color()
const pick = (rng, list) => list[(rng() * list.length) | 0]

const put = vals => { for (const k in vals) { const u = shared[k]; if (u.value.copy) u.value.copy(vals[k]); else u.value = vals[k] } }

/** Which of the ring's n equal stretches p is in, 0 centred on +x. */
const sector = (p, n) => ((Math.round(Math.atan2(p.z, p.x) / (2 * Math.PI / n)) % n) + n) % n

/** Quads with everything the wall shader reads at each corner. */
export class Sheet {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.tan = []; this.sec = []; this.loc = []; this.vary = [] }

  /** Four points round, a normal, a uv for each, and at(p) -> { sec, loc }. */
  quad(pts, n, uvs, at, vary = [1, 0, 0, 0]) {
    const e1 = pts[1].clone().sub(pts[0]), e2 = pts[3].clone().sub(pts[0])
    const du1 = uvs[1][0] - uvs[0][0], dv1 = uvs[1][1] - uvs[0][1], du2 = uvs[3][0] - uvs[0][0], dv2 = uvs[3][1] - uvs[0][1]
    const det = du1 * dv2 - du2 * dv1 || 1e-9
    const T = e1.clone().multiplyScalar(dv2 / det).addScaledVector(e2, -dv1 / det).normalize()
    const B = e2.clone().multiplyScalar(du1 / det).addScaledVector(e1, -du2 / det)
    const w = n.clone().cross(T).dot(B) < 0 ? -1 : 1
    const idx = e1.cross(e2).dot(n) < 0 ? [0, 3, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3]
    for (const i of idx) {
      const p = pts[i], a = at(p)
      this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(...uvs[i])
      this.tan.push(T.x, T.y, T.z, w); this.sec.push(...a.sec); this.loc.push(...a.loc)
      this.vary.push(...vary)
    }
  }

  /** A quad of plain dark metal, off the sheet: only the grain is on it. */
  plain(pts, n, at, glow = 0) {
    const l = pts[0].distanceTo(pts[1]) / SHEET, w = Math.max(pts[0].distanceTo(pts[3]) / SHEET, 1e-4), o = (pts[0].x + pts[0].y * 1.7 + pts[0].z * 0.6) / SHEET
    this.quad(pts, n, [[o, 0], [o + l, 0], [o + l, w], [o, w]], at, [1, 0, glow, -1])
  }

  /** A strip of metal from a to b on a wall facing n, w wide and h proud, its sides sloped. */
  rail(a, b, n, w, h, at, glow) {
    const d = b.clone().sub(a), len = d.length(), side = d.clone().normalize().cross(n).multiplyScalar(w / 2)
    const parts = Math.ceil(len / 5.5), slope = Math.min(h, w * 0.3) / (w / 2)
    for (let i = 0; i < parts; i++) {
      const p = a.clone().addScaledVector(d, i / parts), q = a.clone().addScaledVector(d, (i + 1) / parts)
      const [p0, p1, q0, q1] = [[p, 1], [p, -1], [q, 1], [q, -1]].map(([x, s]) => x.clone().addScaledVector(side, s))
      const [P0, P1, Q0, Q1] = [[p, 1], [p, -1], [q, 1], [q, -1]].map(([x, s]) => x.clone().addScaledVector(side, s * (1 - slope)).addScaledVector(n, h))
      this.plain([P0, Q0, Q1, P1], n, at, glow)
      const s = side.clone().normalize()
      this.plain([p0, q0, Q0, P0], n.clone().add(s).normalize(), at, glow)
      this.plain([p1, q1, Q1, P1], n.clone().sub(s).normalize(), at, glow)
    }
  }

  /** A block: middle, three unit axes, half sizes. */
  block(c, ax, h, at, glow) {
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
      const u = ax[(i + 1) % 3], v = ax[(i + 2) % 3], hu = h[(i + 1) % 3], hv = h[(i + 2) % 3]
      const m = c.clone().addScaledVector(ax[i], s * h[i])
      const p = (a, b) => m.clone().addScaledVector(u, a * hu).addScaledVector(v, b * hv)
      this.plain([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], ax[i].clone().multiplyScalar(s), at, glow)
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry()
    for (const [name, a, n] of [['position', this.pos, 3], ['normal', this.nrm, 3], ['uv', this.uv, 2], ['aTan', this.tan, 4], ['aSec', this.sec, 4], ['aLoc', this.loc, 4], ['aVar', this.vary, 4]]) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(a, n))
    }
    return g
  }
}

const SIZES = { '4x4': ['big'], '4x2': ['twin', 'vent', 'hatch', 'ribs', 'twin'], '2x2': ['port', 'brace', 'brace'], '4x1': ['pipes', 'trim', 'trim'] }

/**
 * A wall nu by nv units, dealt out in modules: a strip along each long side,
 * where the conduits run, and plates between. Even sizes only, so it always
 * closes. skip(i, j) is a cell to leave open (a gate).
 */
function pack(nu, nv, rng, skip = () => false) {
  const out = [], full = new Set()
  const free = (i, j, w, h) => {
    if (i + w > nu || j + h > nv - 1) return false
    for (let a = i; a < i + w; a++) for (let b = j; b < j + h; b++) if (full.has(`${a} ${b}`) || skip(a, b)) return false
    return true
  }
  for (const j of [0, nv - 1]) {
    const name = pick(rng, SIZES['4x1'])
    for (let i = 0; i < nu; i += 4) out.push({ i, j, w: Math.min(4, nu - i), h: 1, name })
  }
  for (let j = 1; j < nv - 1; j++) for (let i = 0; i < nu; i++) {
    if (full.has(`${i} ${j}`) || skip(i, j)) continue
    const order = rng() < 0.3 ? [[4, 4], [4, 2], [2, 4]] : rng() < 0.6 ? [[4, 2], [2, 4]] : rng() < 0.5 ? [[2, 4], [4, 2]] : []
    const [w, h] = order.find(([a, b]) => free(i, j, a, b)) ?? [2, 2]
    for (let a = i; a < i + w; a++) for (let b = j; b < j + h; b++) full.add(`${a} ${b}`)
    out.push({ i, j, w, h, name: pick(rng, SIZES[w === h ? `${w}x${h}` : '4x2']) })
  }
  return out
}

/** The corners of a module's box on the sheet, turned as asked. `cut` keeps that much of its length. */
export function sheetUv([x, y, w, h], turn, flip, cut = 1) {
  const e = 1.5 / 2048
  const u0 = x / 8 + e, u1 = (x + w * cut) / 8 - e, v1 = 1 - y / 8 - e, v0 = 1 - (y + h) / 8 + e
  let c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
  if (flip) c = [c[1], c[0], c[3], c[2]]
  for (let i = 0; i < turn; i++) c = [c[1], c[2], c[3], c[0]]
  return c
}

/** Fill the wall whose point at (s, t), both 0-1, is S(s, t). */
function plate(sheet, S, n, nu, nv, rng, at, skip) {
  for (const m of pack(nu, nv, rng, skip)) {
    const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => S((m.i + a * m.w) / nu, (m.j + b * m.h) / nv))
    const uv = sheetUv(MODULES[m.name], (m.w >= m.h ? 0 : 1) + (rng() < 0.5 ? 2 : 0), rng() < 0.5, m.h === 1 ? m.w / 4 : 1)
    sheet.quad(pts, n, uv, at, [0.74 + 0.52 * rng(), (rng() - 0.5) * 0.2, 0, rng()])
  }
}

/**
 * What the dressed maps share (TORUS below, BLOCKS in src/hall.js, and some of it
 * DEEP in src/quarry.js and LATTICE in src/yard.js, which are lit and painted their own way): the
 * gates, the stencils, the dust, and how it is all painted, lit and freed. This
 * is what main.js talks to. A map of its own says where its walls are, and has
 * envAt(p), the reflection for a body at p.
 */
export class Station {
  /** `drawn`: the art it is made of (station-art.js). `air`: what main.js sets the room's lights and fog to. */
  constructor(world, drawn, air) {
    this.world = world
    this.scene = world.scene
    this.drawn = drawn
    this.air = air
    this.rng = mulberry32(0x70c05)
    // On the walls and the cubes the game collides with. A ray does not care
    // that a material is not drawn; it does care which side it faces.
    this.hidden = new THREE.MeshBasicMaterial({ visible: false })
    this.stencils = new Sheet()
    this.moving = []      // what a reflection must not hold: the stones, the dust
    this.probes = []      // { pos, tube, mats, env }
    this.targets = []     // render targets to free
    this.mats = []
    // Its numbers for the uniforms every station material shares: put there
    // when it goes on screen (wear), and not before.
    this.wears = { uHazeA: new THREE.Color().fromArray(air.haze[0]), uHazeB: new THREE.Color().fromArray(air.haze[1]), uAmber: new THREE.Vector2(), uMark: 0 }
  }

  /** On screen from now on. */
  wear() { put(this.wears) }

  /** Run `fn` as if it were, and give the shared uniforms back: for drawing one that is not up yet. */
  wearing(fn) {
    const was = Object.fromEntries(Object.keys(this.wears).map(k => [k, shared[k].value.clone?.() ?? shared[k].value]))
    this.wear()
    try { return fn() } finally { put(was) }
  }

  /**
   * One gate, let INTO the wall: a frame, a step down, a lit border, a second
   * step, and a sheet of light at the bottom. The wall you land on still runs
   * straight across the top of it. G(d, x, y) is the point d into the wall and
   * x, y from its middle; r points into the wall and t along it. All of it is in
   * units of k metres, but for how far its frame stands `proud`; `pane`: fieldMaterial's. Gives back the sheet of light.
   */
  _gate(sheet, at, G, r, t, hw, hh, color, k = 1, proud = 0.06, pane = {}) {
    const back = r.clone().negate()
    // Four sides of a rectangle ring at depth a to b, half sizes shrinking from i to j.
    const ring = (a, i, b, j, glow, flat) => {
      const c = (d, s, x, y) => G(d, x * (hw - s), y * (hh - s))
      for (const [x0, y0, x1, y1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
        const n = flat ? back : t.clone().multiplyScalar(-(x0 + x1) / 2).add(V(0, -(y0 + y1) / 2, 0))
        for (const [p, q] of [[0, 0.5], [0.5, 1]]) {
          const m = f => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f]
          sheet.plain([c(a, i, ...m(p)), c(a, i, ...m(q)), c(b, j, ...m(q)), c(b, j, ...m(p))], n, at, glow)
        }
      }
    }
    ring(0, 0, 0.45, 0, 0.6)
    ring(0.45, 0, 0.45, 0.45, 1.2, true)
    ring(0.45, 1.25, 0.45, 1.5, 1.6, true)
    ring(0.45, 1.5, 1.5, 1.5, 2.2)
    ring(1.5, 1.5, 1.5, 2.0, 1.4, true)
    // The frame round it, and lugs at the corners and the middles.
    for (const s of [-1, 1]) {
      sheet.rail(G(0, -hw - 0.5, s * (hh + 0.25)), G(0, hw + 0.5, s * (hh + 0.25)), back, 0.5 * k, proud, at, 0.3)
      sheet.rail(G(0, s * (hw + 0.25), -hh), G(0, s * (hw + 0.25), hh), back, 0.5 * k, proud, at, 0.3)
      this._tape(G(-(proud + 0.005) / k, -hw + 1, s * (hh + 0.25)), G(-(proud + 0.005) / k, hw - 1, s * (hh + 0.25)), back, 0.24 * k, at)
    }
    const lit = new Flat()
    const side = (x0, y0, x1, y1) => lit.quad([G(0.44, x0, y0), G(0.44, x1, y0), G(0.44, x1, y1), G(0.44, x0, y1)], back)
    const [a, b] = [0.45, 1.25]
    side(-hw + a, hh - b, hw - a, hh - a); side(-hw + a, -hh + a, hw - a, -hh + b)
    side(-hw + a, -hh + b, -hw + b, hh - b); side(hw - b, -hh + b, hw - a, hh - b)
    this.scene.add(new THREE.Mesh(lit.geometry(), neonMaterial(color)))
    // Clamps over the lit border, so it is a fitting and not an outline.
    for (const x of [-0.5, 0, 0.5]) for (const s of [-1, 1]) sheet.block(G(0.4, x * hw, s * (hh - 0.85)), [t, V(0, 1, 0), r], [0.16 * k, 0.46 * k, 0.1 * k], at, 1.2)
    for (const y of [-0.33, 0.33]) for (const s of [-1, 1]) sheet.block(G(0.4, s * (hw - 0.85), y * hh), [t, V(0, 1, 0), r], [0.46 * k, 0.16 * k, 0.1 * k], at, 1.2)

    const field = new THREE.Mesh(new THREE.PlaneGeometry(2 * (hw - 1.5) * k, 2 * (hh - 1.5) * k), fieldMaterial(color, 2 * (hw - 1.5), 2 * (hh - 1.5), pane))
    field.position.copy(G(1.45, 0, 0))
    field.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0).cross(back), V(0, 1, 0), back))
    this.scene.add(field)
    // The room's light count is fixed, so each gate keeps its lamp: nearer
    // than on the bare map, where it hung inside the hub, and dimmer.
    const lamp = new THREE.PointLight(_c.set(color).lerp(new THREE.Color(0xffffff), 0.2), 150 * k * k, 46 * k, 1.8)
    lamp.position.copy(G(-5, 0, 0))
    this.scene.add(lamp)
    return field
  }

  _mat(kind, probe, uniforms = {}, params = {}, stone = false, hall = false) {
    const mat = stationMaterial(kind, { uProbe: { value: probe.pos }, uTube: { value: probe.tube }, uA: { value: null }, uB: { value: null }, uGrain: { value: null }, ...uniforms }, params, hall)
    mat.userData.kind = kind
    mat.userData.stone = stone
    if (kind !== 'STENCIL' && kind !== 'GRATE') probe.mats.push(mat)
    this.mats.push(mat)
    return mat
  }

  /** Panel number `no`, h metres tall, its middle at c. */
  _number(no, c, up, n, h, at) {
    const right = up.clone().cross(n), { cols, rows, wide } = this.drawn.marks
    const x = no % cols, y = (no / cols) | 0, w = h * wide, hh = h / 2
    const p = (a, b) => c.clone().addScaledVector(right, a * w).addScaledVector(up, b * hh)
    const u0 = x / cols, u1 = (x + 1) / cols, v1 = 1 - y / rows, v0 = v1 - 1 / rows
    this.stencils.quad([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], at)
  }

  /** Hazard tape from a to b, w wide. */
  _tape(a, b, n, w, at) {
    const d = b.clone().sub(a), len = d.length(), s = d.clone().normalize().cross(n).multiplyScalar(w / 2)
    const { rows, tape, long: ratio } = this.drawn.marks, long = ratio * w, parts = Math.ceil(len / long)
    const v0 = 1 - (tape + 0.95) / rows, v1 = 1 - (tape + 0.05) / rows
    for (let i = 0; i < parts; i++) {
      const f0 = i * long / len, f1 = Math.min(1, (i + 1) * long / len), u = (f1 - f0) * len / long
      const p = a.clone().addScaledVector(d, f0), q = a.clone().addScaledVector(d, f1)
      this.stencils.quad([p.clone().add(s), q.clone().add(s), q.clone().sub(s), p.clone().sub(s)], n, [[0, v0], [u, v0], [u, v1], [0, v1]], at)
    }
  }

  // ------------------------------------------------------------------- the air

  /** A few hundred motes in a box that goes with you, drifting, seen only near by. */
  _dust() {
    const n = MOTES, rng = this.rng, at = new Float32Array(n * 3), seed = new Float32Array(n)
    for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) at[i * 3 + j] = rng(); seed[i] = rng() }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(at, 3))
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uSize: { value: 900 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float seed; uniform float uTime, uSize; varying float vA; varying vec3 vP;
        void main() {
          vec3 L = vec3(26.0);
          vec3 p = position * L + vec3(sin(uTime * 0.11 + seed * 40.0), cos(uTime * 0.09 + seed * 23.0), sin(uTime * 0.07 + seed * 71.0)) * 0.8 + vec3(0.10, 0.05, -0.08) * uTime;
          p = mod(p - cameraPosition, L) - L * 0.5 + cameraPosition;
          vec4 v = viewMatrix * vec4(p, 1.0);
          float d = -v.z;
          vA = smoothstep(0.6, 2.0, d) * smoothstep(13.0, 6.0, length(v.xyz)) * (0.25 + 0.75 * seed);
          vP = p;
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(uSize * (0.010 + 0.014 * seed) / max(d, 0.1), 1.0, 14.0);
        }`,
      fragmentShader: HAZE + /* glsl */ `
        varying float vA; varying vec3 vP;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4((stHaze(vP) * 3.0 + 0.05) * vA * smoothstep(1.0, 0.1, r), 1.0);
          #include <colorspace_fragment>
        }`,
    })
    const dust = this.dust = new THREE.Points(geo, mat)
    dust.frustumCulled = false
    this.moving.push(dust)
    this.scene.add(dust)
  }

  // ----------------------------------------------------------------- the light

  /**
   * Everything it is drawn with, once its geometry and the scene's lights are in
   * (main.js): programs, textures, reflections. In pieces, like World.build: it
   * may be left at any `yield`, and one that gives a function would rather not be
   * taken up again until that says true, or it waits for the driver.
   *
   * Every program is asked for at once, with a black reflection standing in for
   * the ones to come; the driver builds them side by side and off the main thread.
   * (Not three's compileAsync: that one throws if a material goes before its
   * program is in, and bodies are still arriving.)
   *
   * Then a camera stands in the middle of each piece and takes its reflection. The
   * stones are left out of it. A wall's reflection is put back where the walls
   * are (station-mat.js stHit), and a stone in it would be smeared along the
   * hull. So are the lamps you carry: they are wherever you last stood. Dark and
   * not hidden, for a light gone from the count rebuilds every shader.
   */
  *bake(renderer, arena) {
    const black = new THREE.WebGLRenderTarget(3 * PROBE, 4 * PROBE, { type: THREE.HalfFloatType, depthBuffer: false })
    black.texture.mapping = THREE.CubeUVReflectionMapping
    const pmrem = reflector(renderer, PROBE, black)
    const cube = new THREE.WebGLCubeRenderTarget(PROBE, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.1, 300, cube)
    const map = this._map?.(renderer) // BLOCKS's light map
    try {
      for (const p of this.probes) for (const m of p.mats) m.envMap = black.texture
      renderer.clear() // black: reflector() has it bound
      yield* compileEach(renderer, this.scene, black)
      renderer.setRenderTarget(black)
      const art = this.art = yield* stationArt(renderer, this.drawn)
      map?.draw()
      for (const m of this.mats) {
        const s = m.station, stone = m.userData.stone
        s.uA.value = stone ? art.stoneA : art.kitA
        s.uB.value = stone ? art.stoneB : m.userData.kind === 'STENCIL' ? art.stencil : art.kitB
        s.uGrain.value = art.grain
      }
      for (const p of this.probes) {
        yield fence(renderer)
        this._portrait(arena, () => {
          eye.position.copy(p.pos)
          eye.update(renderer, this.scene)
        })
        const rt = pmrem.fromCubemap(cube.texture)
        this.targets.push(rt)
        p.env = rt.texture
      }
    } finally { pmrem.dispose(); cube.dispose(); black.dispose(); map?.done() }
    for (const p of this.probes) for (const m of p.mats) { m.envMap = p.env; m.envMapIntensity = { ROCK: 1, GLASS: 0.35 }[m.userData.kind] ?? 1.8 }
    this.envs = new Set(this.probes.map(p => p.env))
    this.world.envMap = this.probes[0].env // the painted one World made was never drawn
  }

  /** Run `take` with only what belongs in a reflection to be seen. */
  _portrait(arena, take) {
    const keep = new Set(arena), off = []
    for (const o of this.scene.children) if (o.visible && !o.isLight && (!keep.has(o) || this.moving.includes(o))) { o.visible = false; off.push(o) }
    // The neon is drawn at a screen's brightness. A real tube is many times the
    // plate beside it, and it is that difference that streaks in polished metal,
    // so for its portrait it is lit as a tube is.
    const lamps = this.scene.children.filter(o => o.isPointLight && !keep.has(o)).map(o => [o, o.intensity])
    const lit = [...new Set(arena.filter(o => o.isMesh && o.material.isMeshBasicMaterial && o.material.visible).map(o => o.material))].map(m => [m, m.color.clone()])
    for (const [m] of lit) m.color.multiplyScalar(HOT)
    for (const [o] of lamps) o.intensity = 0
    try { take() } finally {
      for (const [m, was] of lit) m.color.copy(was)
      for (const [o, was] of lamps) o.intensity = was
      for (const o of off) o.visible = true
    }
  }

  /** Each frame: the clock, and three's own fog (the bodies wear it) coloured like the air ahead. */
  update(dt, camera, fog, height) {
    shared.uTime.value = (shared.uTime.value + dt) % 3600
    this.dust.material.uniforms.uSize.value = height
    const a = shared.uAmber.value, q = (camera.position.x * a.x + camera.position.z * a.y) / 58
    const f = THREE.MathUtils.smoothstep(q, -0.55, 0.55)
    fog.color.copy(shared.uHazeA.value).lerp(_c.copy(shared.uHazeB.value), f)
  }

  /** What main.js's disposeArena cannot see from the scene. */
  dispose() {
    this.art?.dispose()
    for (const rt of this.targets) rt.dispose()
  }
}

/** TORUS: the ring in eight pieces, the spokes in four. */
export class Wheel extends Station {
  /** `d`: the wheel's numbers, as World._wheel worked them out. */
  constructor(world, d) {
    super(world, WHEEL_ART, { near: 4, far: 170, rim: 0x7d8ea0, rimLight: 0.7, haze: [[0.028, 0.075, 0.100], [0.110, 0.070, 0.042]] })
    this.d = d
    this.sheets = Array.from({ length: 12 }, () => new Sheet())
    this.panes = Array.from({ length: 8 }, () => new Sheet())
    this.bars = []        // lit seams, thin
    for (let i = 0; i < 8; i++) {
      const th = i * Math.PI / 4
      this.probes.push({ pos: V(Math.cos(th) * d.Rc, 0, Math.sin(th) * d.Rc), tube: new THREE.Vector4(d.Ri + 0.15, d.Ro + 0.25, d.Y, 0), mats: [], env: null })
    }
    for (let i = 0; i < 4; i++) {
      const th = i * Math.PI / 2, R = (d.Ri + d.ci) / 2
      this.probes.push({ pos: V(Math.cos(th) * R, 0, Math.sin(th) * R), tube: new THREE.Vector4(d.ci, d.Ri, d.S, i % 2 ? 2 : 1), mats: [], env: null })
    }
    this.wears.uAmber.set(Math.cos(d.gate + Math.PI), Math.sin(d.gate + Math.PI))
    Object.assign(this.wears, { uMark: 4, uPlanetAt: V(0, 0, 0), uNebulaAt: V(0, 0, 0) }) // DEEP's two, and neither is here
    this.wears.uNeon = new THREE.Color(CYAN).lerp(_c.set(0xffffff), 0.12).multiplyScalar(NEON)
  }

  // ------------------------------------------------------------------ the room

  /** Everything but the gates and the stones. `edges`: the corners World lights. */
  *build(edges) {
    const { N } = this.d
    for (let k = 0; k < N; k++) { this._panel(k); yield }
    if (this.d.S > 0) this._spokes()
    yield
    this._corners(edges)
    yield
    this._bands()
    this._dust()
  }

  /** Panel k's frame: which eighth it is in, P(R, u, y), and what the shader is told at a point on it. */
  _frame(k) {
    const { N, Ro, half } = this.d
    const th = 2 * Math.PI * k / N, r = V(Math.cos(th), 0, Math.sin(th)), t = V(-Math.sin(th), 0, Math.cos(th))
    const oct = Math.round(k / 3) % 8, dk = k - Math.round(k / 3) * 3
    const lit = this.d.Ri + 0.6 * this.d.W - 0.05
    const at = p => {
      const R = p.dot(r), u = p.dot(t)
      return { sec: [R, p.y, r.x, r.z], loc: [u, R * Math.tan(half), R > lit ? u + dk * 2 * Ro * Math.tan(half) : FAR, R > Ro - 0.2 ? p.y : 0] }
    }
    return { th, r, t, oct, at, P: (R, u, y) => r.clone().multiplyScalar(R).addScaledVector(t, u).setY(y) }
  }

  _panel(k) {
    const { Ri, Ro, W, Y, S, ci, co, half } = this.d, rng = this.rng
    const { th, r, t, oct, at, P } = this._frame(k), sheet = this.sheets[oct]
    const back = r.clone().negate()
    const near = a => Math.abs(Math.atan2(Math.sin(th - a), Math.cos(th - a))) < 1e-6
    const gated = near(this.d.gate) || near(this.d.gate + Math.PI)
    const mouth = S > 0 && Math.abs(Math.sin(2 * th)) < 1e-6
    // The tread. A gate is let into it: eight units by six, left open.
    plate(sheet, (s, v) => P(Ro, (2 * s - 1) * co, (2 * v - 1) * Y), back, 12, 12, rng, at, gated ? (i, j) => i >= 2 && i < 10 && j >= 3 && j < 9 : undefined)
    // The hub side.
    if (mouth) {
      for (const sy of [-1, 1]) plate(sheet, (s, v) => P(Ri, (2 * s - 1) * ci, sy * (S + v * (Y - S))), r, 8, 4, rng, at)
    } else plate(sheet, (s, v) => P(Ri, (2 * s - 1) * ci, (2 * v - 1) * Y), r, 8, 12, rng, at)
    // The side walls, in and out of the window.
    const hw = R => R * Math.tan(half)
    for (const sy of [-1, 1]) {
      const n = V(0, -sy, 0), y = sy * Y
      for (const [f0, f1, nu] of [[0, 0.4, 8], [0.6, 1, 12]]) {
        plate(sheet, (s, v) => { const R = Ri + (f0 + (f1 - f0) * v) * W; return P(R, (2 * s - 1) * hw(R), y) }, n, nu, 6, rng, at)
      }
      this._window(P, at, sheet, this.panes[oct], sy, r)
      // Lit seams at the panel's ends, each in a channel.
      for (const [R0, R1] of [[Ri, Ri + 0.4 * W - 0.35], [Ri + 0.6 * W + 0.35, Ro]]) {
        this.bars.push([P(R0, hw(R0), y), P(R1, hw(R1), y)])
        for (const s of [-1, 1]) sheet.rail(P(R0, s * (hw(R0) - 0.2), y), P(R1, s * (hw(R1) - 0.2), y), n, 0.16, PROUD, at)
      }
    }
    this.bars.push([P(Ro, co, -Y), P(Ro, co, Y)])
    for (const s of [-1, 1]) sheet.rail(P(Ro, s * (co - 0.2), -Y), P(Ro, s * (co - 0.2), Y), back, 0.16, PROUD, at)
    const whole = [[-Y, Y]], split = [[-Y, -S], [S, Y]] // round a spoke's mouth
    const next = S > 0 && Math.abs(Math.sin(2 * (th + 2 * half))) < 1e-6
    for (const [a, b] of mouth || next ? split : whole) this.bars.push([P(Ri, ci, a), P(Ri, ci, b)])
    for (const [a, b] of mouth ? split : whole) for (const s of [-1, 1]) sheet.rail(P(Ri, s * (ci - 0.2), a), P(Ri, s * (ci - 0.2), b), r, 0.16, PROUD, at)
    // The rail each corner bar is held down by, on both of its walls.
    for (const sy of [-1, 1]) {
      const n = V(0, -sy, 0), e = 0.52
      sheet.rail(P(Ro, -co, sy * (Y - e)), P(Ro, co, sy * (Y - e)), back, 0.2, PROUD, at)
      sheet.rail(P(Ri, -ci, sy * (Y - e)), P(Ri, ci, sy * (Y - e)), r, 0.2, PROUD, at)
      sheet.rail(P(Ro - e, -hw(Ro - e), sy * Y), P(Ro - e, hw(Ro - e), sy * Y), n, 0.2, PROUD, at)
      sheet.rail(P(Ri + e, -hw(Ri + e), sy * Y), P(Ri + e, hw(Ri + e), sy * Y), n, 0.2, PROUD, at)
    }
    // Its number, by the seam on the tread, on the hub, and beside each window.
    const no = (k + 24 - Math.round(this.d.gate / (2 * half))) % 24
    if (!mouth) {
      this._number(no, P(Ro - 0.02, co - 2.6, Y - 2.4), V(0, 1, 0), back, 2.6, at)
      this._number(no, P(Ri + 0.02, -ci + 2.4, -Y + 2.4), V(0, 1, 0), r, 2.2, at)
    }
    for (const sy of [-1, 1]) {
      const n = V(0, -sy, 0), R = Ri + 0.6 * W + 1.15
      this._number(no, P(R, sy * (hw(R) - 2.3), sy * (Y - 0.02)), back, n, 1.9, at)
    }
    // Hazard tape round a spoke's mouth.
    if (mouth) for (const sy of [-1, 1]) this._tape(P(Ri + 0.02, -ci + 0.5, sy * (S + 0.75)), P(Ri + 0.02, ci - 0.5, sy * (S + 0.75)), r, 0.3, at)
  }

  /** A stretch of window: a frame on the wall, the wall's thickness, mullions, the pane. */
  _window(P, at, sheet, pane, sy, r) {
    const { Ri, W, Y, half } = this.d, hw = R => R * Math.tan(half)
    const n = V(0, -sy, 0), R0 = Ri + 0.4 * W, R1 = Ri + 0.6 * W, y = sy * Y, out = sy * (Y + 0.55)
    for (const [R, s] of [[R0, 1], [R1, -1]]) {
      sheet.rail(P(R - s * 0.16, -hw(R), y), P(R - s * 0.16, hw(R), y), n, 0.32, PROUD, at)
      const f = r.clone().multiplyScalar(s) // the reveal, facing across the opening
      sheet.plain([P(R, -hw(R), y), P(R, 0, y), P(R, 0, out), P(R, -hw(R), out)], f, at)
      sheet.plain([P(R, 0, y), P(R, hw(R), y), P(R, hw(R), out), P(R, 0, out)], f, at)
    }
    // Mullions outside the glass: a heavy one at each joint, two light between.
    for (const [a, w, deep] of [[-1, 0.2, 0.5], [1, 0.2, 0.5], [-0.34, 0.07, 0.26], [0.34, 0.07, 0.26]]) {
      const mid = (R0 + R1) / 2, along = P(R1, a * hw(R1), 0).sub(P(R0, a * hw(R0), 0)), L = along.length() / 2
      along.normalize()
      const across = along.clone().cross(n)
      sheet.block(P(mid, a * hw(mid), sy * (Y + 0.03 + deep / 2)), [along, across, n], [L, w, deep / 2], at)
    }
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]]
    pane.quad([P(R0, -hw(R0), y), P(R0, hw(R0), y), P(R1, hw(R1), y), P(R1, -hw(R1), y)], n, uv, at)
  }

  /**
   * The spokes: a cross of square tubes, each arm a quarter of it. Lit rings
   * every 14 m, as before, and a lit line down the middle of the floor and
   * ceiling; the walls between have conduit where they had a line.
   */
  _spokes() {
    const { Ri, S, ci } = this.d, rng = this.rng
    const stops = [ci, 14, 28, 42, Ri], units = [6, 10, 10, 4]
    for (let a = 0; a < 4; a++) {
      const th = a * Math.PI / 2, e = V(Math.round(Math.cos(th)), 0, Math.round(Math.sin(th))), x = V(Math.abs(e.z), 0, Math.abs(e.x))
      const sheet = this.sheets[8 + a], P = (d, z, y) => e.clone().multiplyScalar(d).addScaledVector(x, z).setY(y)
      const at = p => {
        const d = p.dot(e), i = Math.min(2, Math.max(0, Math.floor(d / 14 - 1e-3)))
        return { sec: [p.dot(x), p.y, x.x, x.z], loc: [d - (i + 0.5) * 14, 7, FAR, 0] }
      }
      // Asked per wall, not per point: a point on a joint belongs to both sides.
      const span = i => p => { const o = at(p), d = p.dot(e), c = (i + 0.5) * 14; o.loc[0] = Math.max(-7, d - c); return o }
      for (let i = 0; i < 4; i++) {
        const [d0, d1] = [stops[i], stops[i + 1]], u = units[i], here = span(i)
        for (const sy of [-1, 1]) {
          plate(sheet, (s, v) => P(d0 + (d1 - d0) * s, (2 * v - 1) * ci, sy * S), V(0, -sy, 0), u, 8, rng, here)
          plate(sheet, (s, v) => P(d0 + (d1 - d0) * s, sy * ci, (2 * v - 1) * S), x.clone().multiplyScalar(-sy), u, 8, rng, here)
        }
        if (i < 3) this._ring(sheet, P, x, d1, here)
      }
      for (const sy of [-1, 1]) {
        const n = V(0, -sy, 0)
        this.bars.push([P(0, 0, sy * S), P(Ri, 0, sy * S)])
        for (const s of [-1, 1]) {
          sheet.rail(P(0, s * 0.2, sy * S), P(Ri, s * 0.2, sy * S), n, 0.16, PROUD, at)
          sheet.rail(P(ci, s * (ci - 0.52), sy * S), P(Ri, s * (ci - 0.52), sy * S), n, 0.2, PROUD, at)
          sheet.rail(P(ci, s * ci, sy * (S - 0.52)), P(Ri, s * ci, sy * (S - 0.52)), x.clone().multiplyScalar(-s), 0.2, PROUD, at)
        }
        // The crossing's floor and ceiling, shared out with the first arm.
        if (a === 0) plate(sheet, (s, v) => P((2 * s - 1) * ci, (2 * v - 1) * ci, sy * S), n, 8, 8, rng, at)
      }
    }
  }

  /** A lit ring round a spoke at d, in its channel. */
  _ring(sheet, P, x, d, at) {
    const { S, ci } = this.d
    for (const s of [-1, 1]) {
      this.bars.push([P(d, -ci, s * S), P(d, ci, s * S)], [P(d, s * ci, -S), P(d, s * ci, S)])
      for (const o of [-0.2, 0.2]) {
        sheet.rail(P(d + o, -ci, s * S), P(d + o, ci, s * S), V(0, -s, 0), 0.16, PROUD, at)
        sheet.rail(P(d + o, s * ci, -S), P(d + o, s * ci, S), x.clone().multiplyScalar(-s), 0.16, PROUD, at)
      }
    }
  }

  /** The corner bars, slimmer than the bare ones were, and the clamps that hold them. */
  _corners(edges) {
    const { Ri, Y } = this.d
    const bars = this.world._bars(edges, 0.5, CYAN, 0.9)
    tubeMaterial(bars.material)
    this.world._bars(this.bars, 0.12, CYAN, 0.42)
    for (const [a, b] of edges) {
      const mid = a.clone().add(b).multiplyScalar(0.5), z = b.clone().sub(a), L = z.length()
      z.normalize()
      const rad = Math.hypot(mid.x, mid.z), ring = Math.abs(Math.abs(mid.y) - Y) < 0.1
      let sheet, at
      if (rad > Ri - 0.5) {
        const f = this._frame(sector(mid, 24))
        sheet = this.sheets[f.oct]; at = f.at
      } else {
        const alongX = Math.abs(mid.x) > Math.abs(mid.z)
        sheet = this.sheets[8 + (alongX ? (mid.x > 0 ? 0 : 2) : (mid.z > 0 ? 1 : 3))]
        at = p => ({ sec: alongX ? [p.z, p.y, 0, 1] : [p.x, p.y, 1, 0], loc: [0, 7, FAR, 0] })
      }
      const y = V(0, 1, 0).addScaledVector(z, -z.y)
      if (y.lengthSq() < 0.1) y.set(1, 0, 0)
      y.normalize()
      const x = y.clone().cross(z)
      const n = ring ? 2 : Math.max(1, Math.round(L / 6))
      for (let i = 0; i < n; i++) sheet.block(a.clone().addScaledVector(b.clone().sub(a), (i + (ring ? 0 : 0.5)) / n), [x, y, z], [0.31, 0.31, 0.2], at)
    }
  }

  /**
   * The bands across the tread opposite each spoke and up both side walls, in
   * the colour of the gate on their half of the ring: lit tiles in a frame. Low
   * draws them in its walls' shader (station-low.js).
   */
  _bands() {
    const { Ri, Ro, W, Y } = this.d, w = 1.5, lift = 0.03
    for (let i = 0; i < 4; i++) {
      const { th, r, oct, at, P } = this._frame(i * 6), sheet = this.sheets[oct]
      const off = Math.abs(Math.atan2(Math.sin(th - this.d.gate), Math.cos(th - this.d.gate)))
      const color = off < Math.PI / 2 ? CYAN : AMBER
      this._accent(oct, color, w, 60)
      const tiles = new Flat()
      const run = (S, n, len) => {
        const count = Math.round(len / 1.5), step = len / count
        for (let j = 0; j < count; j++) tiles.quad([S(j * step + 0.07, -w + 0.12), S((j + 1) * step - 0.07, -w + 0.12), S((j + 1) * step - 0.07, w - 0.12), S(j * step + 0.07, w - 0.12)], n)
        for (const s of [-1, 1]) sheet.rail(S(0, s * (w + 0.02), 0), S(len, s * (w + 0.02), 0), n, 0.22, PROUD, at)
        for (let j = 1; j < count; j++) sheet.rail(S(j * step, -w, 0), S(j * step, w, 0), n, 0.12, PROUD, at)
      }
      const back = r.clone().negate()
      run((d, u, l = lift) => P(Ro - l, u, -Y + 0.45 + d), back, 2 * Y - 0.9)
      const R0 = Ri + 0.6 * W + 0.4
      for (const sy of [-1, 1]) run((d, u, l = lift) => P(R0 + d, u, sy * (Y - l)), V(0, -sy, 0), Ro - 0.45 - R0)
      this.scene.add(new THREE.Mesh(tiles.geometry(), neonMaterial(color, 0.86)))
    }
  }

  _accent(oct, color, hw, hh) { this.probes[oct].accent = { color: new THREE.Color(color), box: new THREE.Vector2(hw, hh) } }

  // ----------------------------------------------------------------- the gates

  /**
   * World._gates' two, where they were and as big, but let INTO the wall: a
   * frame, a step down, a lit border, a second step, and a sheet of light at the
   * bottom. The wall you land on still runs straight across the top of it.
   */
  *gates(gates) {
    const { Ro } = this.d
    gates.forEach(({ pos, color }) => {
      const { oct, at, P, r, t } = this._frame(sector(pos, 24))
      const hw = 4 * (2 * this.d.co / 12), hh = 3 * (2 * this.d.Y / 12)
      this._accent(oct, color, hw - 0.4, hh - 0.4)
      this._gate(this.sheets[oct], at, (d, x, y) => P(Ro + d, x, y), r, t, hw, hh, color)
    })
    yield* this._finish()
  }

  /** The geometry is in: meshes, each piece with a material of its own. */
  *_finish() {
    const add = (sheet, mat) => {
      const m = new THREE.Mesh(sheet.geometry(), mat)
      this.scene.add(m)
      return m
    }
    for (const [i, p] of this.probes.entries()) {
      p.accent ??= { color: new THREE.Color(0), box: new THREE.Vector2(0, 0) }
      add(this.sheets[i], this._mat('WALL', p, { uAccent: { value: p.accent.color.clone().multiplyScalar(ACCENT) }, uAccentBox: { value: p.accent.box } }))
      if (i < 8) {
        const glass = this._mat('GLASS', p, {}, { color: 0x000000, roughness: 0.1, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
        this.moving.push(add(this.panes[i], glass))
      }
      yield
    }
    const paint = this._mat('STENCIL', this.probes[0], { uAccent: { value: new THREE.Color(0) }, uAccentBox: { value: new THREE.Vector2(0, 0) } },
      { transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    add(this.stencils, paint)
    this.sheets = this.panes = this.stencils = null
  }

  // ---------------------------------------------------------------- the stones

  /**
   * What a cube looks like: `mesh` is the one the game collides with, `h` its
   * half side, `turn` how it lies. Drawn as a child of it, never more than 6 cm
   * inside its faces, with the edges broken off. A twin is the same stone.
   */
  stone(mesh, h, turn, tint) {
    this.shapes ??= new Map()
    if (!this.shapes.has(h)) this.shapes.set(h, stoneGeometry(h, tint, this.rng))
    const probe = this.probes[sector(mesh.position, 8)]
    probe.stone ??= this._mat('ROCK', probe, {}, {}, true)
    const look = new THREE.Mesh(this.shapes.get(h), probe.stone)
    if (turn) look.quaternion.copy(turn)
    mesh.add(look)
    this.moving.push(mesh)
  }

  /** The reflection for a body at p. */
  envAt(p) {
    if (Math.hypot(p.x, p.z) > this.d.Ri - 2) return this.probes[sector(p, 8)].env
    return this.probes[8 + (Math.abs(p.x) > Math.abs(p.z) ? (p.x > 0 ? 0 : 2) : (p.z > 0 ? 1 : 3))].env
  }

}

/** Unlit quads: neon that is not a bar. */
export class Flat {
  constructor() { this.pos = [] }
  quad(p, n) {
    const flip = p[1].clone().sub(p[0]).cross(p[3].clone().sub(p[0])).dot(n) < 0
    for (const i of flip ? [0, 3, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3]) this.pos.push(p[i].x, p[i].y, p[i].z)
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    return g
  }
}

/** How big a gate's fittings are, by CFG.room (BLOCKS and BIG STAR are cubes): its pane is drawn in units of so many metres. */
export const GATE_K = { cube: 2.2, torus: 1, deep: 2.2, lattice: 2.2, corner: 1.3, lane: 1.3, airlock: 2 }

/** A gate's pane in a pale room (BLOCKS dressed) is not as dark, or it reads as a hole. */
export const PALE = 0.045

/**
 * The sheet of light in a gate, on both looks: dark but for its rim, and nothing
 * on it moves, so that whoever stands before it in its own colour shows. Its
 * frame is what is bright. w, h: its size, in units of the gate's k metres.
 * `floor`: how dark its middle is, a little less in a pale room (PALE).
 * `through` (DEEP, LATTICE): seen through from both sides, for there is playing
 * room behind it; what is behind is taken down by a third.
 */
export function fieldMaterial(color, w, h, { through = false, floor = 0.018 } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uBox: { value: new THREE.Vector2(w, h) } },
    vertexShader: 'varying vec2 vP; uniform vec2 uBox; void main() { vP = (uv - 0.5) * uBox; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform vec2 uBox; varying vec2 vP;
      float hex(vec2 p) { p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }
      void main() {
        const vec2 s = vec2(1.0, 1.7320508);
        vec2 q = vP * 2.2;
        vec2 a = mod(q, s) - s * 0.5, b = mod(q - s * 0.5, s) - s * 0.5;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        float px = fwidth(q.x) + 1e-4;
        float cell = smoothstep(0.5 - 0.05 - px, 0.5 - 0.02, hex(g)) * clamp(0.12 / px, 0.0, 1.0);
        float rim = max(min(uBox.x * 0.5 - abs(vP.x), uBox.y * 0.5 - abs(vP.y)), 0.0); // vP runs on past the edge (MSAA)
        float v = ${floor.toFixed(3)} + 0.32 * exp(-rim * 2.8) + cell * (${(floor * 2 / 3).toFixed(3)} + 0.11 * exp(-rim * 1.3));
        gl_FragColor = vec4(uColor * v, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  if (through) Object.assign(mat, { side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusConstantAlphaFactor, blendAlpha: 0.35 })
  return mat
}

/**
 * A cube of half side h with its edges broken: rows of vertices crowded toward
 * the edges, each pulled in along the smooth normal by up to 6 cm. The pull is
 * a function of place alone, so two faces agree along the edge they share.
 */
function stoneGeometry(h, tint, rng) {
  const inset = [0, 0.05, 0.12, 0.22, 0.4, 0.7], rows = inset.map(d => -h + d)
  const inner = 2 * (h - 0.7), steps = Math.max(3, Math.round(inner / 0.9))
  for (let i = 1; i < steps; i++) rows.push(-h + 0.7 + inner * i / steps)
  rows.push(...inset.map(d => h - d).reverse())
  const n = rows.length
  const ph = Array.from({ length: 9 }, () => rng() * 6.283)
  const lump = p => {
    let v = 0
    for (let i = 0; i < 3; i++) { const f = [1.7, 4.3, 9.1][i], [a, b, c] = ph.slice(i * 3, i * 3 + 3); v += Math.sin(p.x * f + a + p.y * f * 0.7) * Math.sin(p.y * f + b + p.z * f * 0.6) * Math.sin(p.z * f + c + p.x * f * 0.8) / (i + 1.2) }
    return THREE.MathUtils.clamp(0.5 + v, 0, 1)
  }
  const col = new THREE.Color(tint).lerp(_c.set(0x8a8884), 0.65), top = Math.max(col.r, col.g, col.b)
  col.multiplyScalar(1.15 / top)
  const pos = [], nrm = [], uv = [], tan = [], loc = [], index = []
  const N3 = V(0, 0, 0), T = V(0, 0, 0), B = V(0, 0, 0), p = V(0, 0, 0), sm = V(0, 0, 0)
  for (let axis = 0; axis < 3; axis++) for (const s of [1, -1]) {
    N3.set(0, 0, 0).setComponent(axis, s)
    T.set(0, 0, 0).setComponent((axis + 1) % 3, 1)
    B.crossVectors(N3, T)
    const base = pos.length / 3, u0 = rng() * 9, v0 = rng() * 9, turned = rng() < 0.5
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      p.copy(N3).multiplyScalar(h).addScaledVector(T, rows[i]).addScaledVector(B, rows[j])
      const edge = Math.min(h - Math.abs(rows[i]), h - Math.abs(rows[j]))
      const l = lump(p), worn = 0.12 + 0.34 * l // how far in from the edge it is rounded: a trick of the light past the first 6 cm
      sm.set(0, 0, 0)
      for (let a = 0; a < 3; a++) { const c = p.getComponent(a); sm.setComponent(a, Math.sign(c) * THREE.MathUtils.smoothstep(worn - (h - Math.abs(c)), 0, worn)) }
      sm.normalize()
      const pull = Math.max(edge < 0.2 ? 0.06 * (0.45 + 0.55 * l) * (1 - edge / 0.2) : 0, 0.035 * l)
      p.addScaledVector(sm, -pull)
      pos.push(p.x, p.y, p.z); nrm.push(sm.x, sm.y, sm.z)
      const [a, b] = turned ? [rows[j], -rows[i]] : [rows[i], rows[j]]
      uv.push(a / STONE + u0, b / STONE + v0)
      // The way u runs. cross(N, T) is B and cross(N, B) is -T, so v runs the shader's way with w = 1 in both.
      tan.push(...(turned ? B : T), 1)
      loc.push(col.r, col.g, col.b, edge)
    }
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
      const a = base + j * n + i
      index.push(a, a + 1, a + n + 1, a, a + n + 1, a + n)
    }
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a, k] of [['position', pos, 3], ['normal', nrm, 3], ['uv', uv, 2], ['aTan', tan, 4], ['aLoc', loc, 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k))
  g.setIndex(index)
  return g
}
