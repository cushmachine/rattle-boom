import * as THREE from 'three'
import { CFG } from './config.js'
import { Shade } from './shade.js'
import { LIGHT } from './quarry-mat.js'
import { PAST } from './room-mat.js'
import { skyLight, stoneOf, CARRY, SUN_AT } from './quarry.js'

// DEEP on the low look: the cubes World made, drawn as the high look's rock (src/quarry.js) is lit, only
// cheaper. The same light, out of the same file (quarry-mat.js LIGHT), and each block the same stone as
// on high. What high keeps in a light map is had another way: the sun's shadow is worked out in the
// shader, as how far the way to it passes inside the few blocks that could be in it (room-mat.js past(),
// so it is as sharp as high's and falls where a pilot's does, World.shade); the gates' light and the open
// sky change slowly over a face, so they are worked out once, at its corners. One texture is read for its
// bumps and one for its grain, twice where that is seen close, and a broken edge is a band of light along each
// edge of a face.

const CASTS = 8 // blocks that may be in the way of one block's sun, two to a number: the most there was is 5, on 60 seeds

const VERT = /* glsl */ `
attribute vec3 aDark, aPale; attribute vec4 aLit, aWho;
varying vec3 vW, vN, vDark, vPale, vLit; varying vec2 vUv; varying float vEdge, vBlotch; flat varying vec4 vWho;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normal; vUv = uv; vDark = aDark; vPale = aPale; vLit = aLit.xyz; vEdge = aLit.w; vWho = aWho;
  // Patches metres across, another on each block, which hide the tile.
  vec3 ph = fract(modelMatrix[3].xyz * vec3(0.137, 0.271, 0.193)) * 6.283, p = position;
  vBlotch = 0.5 + (sin(p.x * 0.53 + ph.x) * 0.45 + sin(p.y * 0.61 + ph.y) * 0.35 + sin(p.z * 0.47 + ph.z) * 0.40 + sin((p.x + p.z) * 0.29 + ph.x + ph.z) * 0.30) / 3.0;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = (n) => LIGHT + /* glsl */ `
uniform sampler2D uGrainMap, uBumps; uniform vec4 uBox[${n}], uTurn[${n}];
varying vec3 vDark, vPale, vLit; varying vec2 vUv; varying float vEdge, vBlotch; flat varying vec4 vWho;
float far_ = 1.0, px;
${PAST}vec3 turn(vec4 t, vec3 v) { return v + 2.0 * cross(t.xyz, cross(t.xyz, v) + t.w * v); }
// How high the rock is, off its roughness, which was painted from that alone (world.js rockTextures): its colour has grit and flecks a texel each, specks through a scope.
float high(vec2 uv) { return (0.961 - texture2D(uGrainMap, uv).g) * 2.833; }
float sunlit(vec3 p) {
  float s = 1.0;
  for (int k = 0; k < ${CASTS}; k++) {
    int i = (int(vWho[k >> 1]) >> (k & 1) * 6 & 63) - 1;
    if (i < 0) break;
    s *= past(turn(uTurn[i], p - uBox[i].xyz), turn(uTurn[i], uSun), uBox[i].w, ${SUN_AT[1]});
  }
  return s;
}
void main() {
  vec3 g = normalize(vN), eye = normalize(cameraPosition - vW);
  px = 0.012 + 0.6 * length(fwidth(vW));
  // The bumps, across the face as its grain lies (three's own way of finding that).
  vec3 q0 = dFdx(vW), q1 = dFdy(vW); vec2 s0 = dFdx(vUv), s1 = dFdy(vUv);
  vec3 a = cross(q1, g), b = cross(g, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float det = max(dot(T, T), dot(B, B)), k = det > 0.0 ? inversesqrt(det) * 1.3 : 0.0;
  vec3 bump = texture2D(uBumps, vUv).xyz * 2.0 - 1.0, n = normalize(T * bump.x * k + B * bump.y * k + g * bump.z);
  // How high it is here, and the same five times finer.
  float h = high(vUv), near_ = 1.0 - smoothstep(1.5, 4.0, length(fwidth(vUv)) * 1200.0); // where a texel of the finer is not much under a pixel: close by, or through a scope
  if (near_ > 0.0) h = mix(h, h * 0.55 + high(vUv * 4.7 + 0.31) * 0.45, near_);
  vec3 c = mix(vDark, vPale, clamp((h - 0.5) * 1.05 + (vBlotch - 0.5) * 0.9 + 0.32, 0.0, 1.0));
  c *= 0.62 + 0.85 * smoothstep(0.35, 0.73, vBlotch * 0.5 + h * 0.5);
  // A broken edge, a band along each edge of the face: fainter, not thinner, where it is under a pixel.
  float fw = max(fwidth(vEdge), 1e-4), chip = (1.0 - smoothstep(0.22 - fw, 0.22 + fw, vEdge)) * min(0.22 / fw, 1.0) * 0.4;
  // More of the sky than high gives, whose broken edges and veins catch it: or the rock behind a hidden pilot is a third darker than there.
  float ao = 1.12 + 0.18 * clamp(h, 0.0, 1.0);
  c *= 1.0 + 0.42 * chip;
  float sun;
  vec4 m = vec4(sunlit(vW + g * 0.05), vLit);
  vec3 e = fall(n, g, ao, 1.0, m, sun);
  float rough = 0.55 + 0.35 * clamp(1.0 - h, 0.0, 1.0), a2 = rough * rough * rough * rough;
  vec3 hv = eye + uSun; hv /= max(length(hv), 1e-4); float nh = max(dot(n, hv), 0.0), dd = nh * nh * (a2 - 1.0) + 1.0;
  vec3 spec = uSunColor * sun * 0.012 * a2 / (dd * dd);
  float rim = pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 4.0) * ao; vec3 r = reflect(-eye, n);
  // The nebula and the planet at the edge of what turns away, and the gates in what is smooth enough: a little more than high's, whose bumps are deeper.
  spec += (uNebulaColor * max(dot(r, uNebulaDir), 0.0) + uPlanetColor * max(dot(r, uPlanetDir), 0.0)) * rim * 0.5;
  float tight = mix(26.0, 5.0, rough);
  spec += (uGateA * m.g * m.g * pow(max(dot(r, toward(-uGateAt)), 0.0), tight) + uGateB * m.b * m.b * pow(max(dot(r, toward(uGateAt)), 0.0), tight) * 0.3) * 0.088 * ao;
  float edge = chip * mix(0.35, 1.0, m.a);
  spec += (uNebulaColor * pow(max(dot(n, uNebulaDir), 0.0), 2.0) + uPlanetColor * pow(max(dot(n, uPlanetDir), 0.0), 2.0)) * edge * 0.20 + uPlanetColor * edge * 0.026;
  gl_FragColor = vec4(done(c * e + spec, 0.085, 3.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** Each block in it, off what World made: its grain (rockTextures) and the blocks (world.blocks, world.stars, which go together). */
export function* dressLow(world) {
  const { blocks, stars, gates: [{ pos, w: W, h: H }] } = world, at = Math.abs(pos.z), N = CFG.starCount + 2
  const shade = new Shade({ sun: world.sky.sun, blocks }), sun = world.sky.sun
  const light = { ...skyLight(world.sky, world.sky.nebula), uGateAt: { value: at } }
  const v4 = () => Array.from({ length: N }, () => new THREE.Vector4())
  const uBox = v4(), uTurn = v4()
  blocks.forEach(({ c, h, q }, i) => { uBox[i].set(c.x, c.y, c.z, h); uTurn[i].set(-q.x, -q.y, -q.z, q.w) })
  const { roughnessMap: map, normalMap } = world._rockMat
  map.anisotropy = normalMap.anisotropy = 4 // or a face at a slant, through a scope, is smeared along
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG(N),
    uniforms: { ...light, uBox: { value: uBox }, uTurn: { value: uTurn }, uGrainMap: { value: map }, uBumps: { value: normalMap } },
  })
  // For main.js disposeArena and ahead.js, which find textures on a material and not in its uniforms; and the sky's
  // reflection, which the guns wear and nothing here does, or leaving the map does not free it.
  Object.assign(mat, { grain: map, bumps: normalMap, sky: world.envMap })

  const P = new THREE.Vector3(), to = new THREE.Vector3(), n = new THREE.Vector3()
  /** How much of the gate at z gets to P, facing n, as the high look's light map has it (Quarry._lightMap). */
  const gate = z => {
    let e = 0
    for (let i = 0; i < 6; i++) {
      to.set((i % 3 - 1) * W / 3, ((i / 3 | 0) - 0.5) * H / 2, z).sub(P)
      const d2 = to.lengthSq(), l = Math.sqrt(d2), s = n.dot(to) / l, g = to.z * Math.sign(z) / l
      if (s > 0 && g > 0 && shade.clear(P.x + n.x * 0.05, P.y + n.y * 0.05, P.z + n.z * 0.05, to.x, to.y, to.z)) e += s * g * (W * H / 6 / Math.PI) / (d2 + 8)
    }
    return Math.sqrt(Math.min(e, 1))
  }
  const axes = [0, 1, 2].map(k => new THREE.Vector3().setComponent(k, 1)), u = new THREE.Vector3(), w = new THREE.Vector3()
  /** Could o keep the sun off any face of b that looks at it? Asked of a few points on each, with a metre to spare. */
  const shades = (b, o) => {
    to.copy(o.c).sub(b.c)
    const t = to.dot(sun), r = (b.h + o.h) * Math.sqrt(3) + 1
    if (t < -r || to.addScaledVector(sun, -t).length() > r) return false
    const one = new Shade({ sun, blocks: [{ c: o.c, h: o.h + 1, q: o.q }] })
    for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
      n.copy(axes[k]).multiplyScalar(s).applyQuaternion(b.q)
      if (n.dot(sun) <= 0) continue
      u.copy(axes[(k + 1) % 3]).applyQuaternion(b.q); w.copy(axes[(k + 2) % 3]).applyQuaternion(b.q)
      for (let x = -1; x <= 1; x += 0.5) for (let y = -1; y <= 1; y += 0.5) {
        P.copy(b.c).addScaledVector(n, b.h).addScaledVector(u, x * b.h).addScaledVector(w, y * b.h)
        if (!one.clear(P.x, P.y, P.z, sun.x * 500, sun.y * 500, sun.z * 500)) return true
      }
    }
    return false
  }
  for (const [i, mesh] of stars.entries()) {
    if (blocks[i]?.c !== mesh.position) continue // ?stone takes some out (World._stones)
    const { c, h } = blocks[i], [dark, pale] = stoneOf(i >> 1)
    // What could stand between it and the sun, nearest first.
    const casts = blocks.map((o, j) => [to.copy(o.c).sub(c).dot(sun), j]).filter(([, j]) => j !== i && shades(blocks[i], blocks[j]))
      .sort((a, b) => a[0] - b[0]).map(x => x[1] + 1)
      .slice(0, CASTS).reduce((a, j, k) => { a[k >> 1] += j * (k & 1 ? 64 : 1); return a }, [0, 0, 0, 0])
    const geo = mesh.geometry, p = geo.attributes.position, nrm = geo.attributes.normal, lit = [], who = [], dk = [], pl = [], seen = new Map()
    for (let k = 0; k < p.count; k++) {
      P.fromBufferAttribute(p, k).add(c); n.fromBufferAttribute(nrm, k)
      const key = `${P.x.toFixed(2)},${P.y.toFixed(2)},${P.z.toFixed(2)},${n.x.toFixed(2)},${n.y.toFixed(2)},${n.z.toFixed(2)}`
      if (!seen.has(key)) {
        let open = 0
        for (const [j, o] of blocks.entries()) if (j !== i) { to.copy(o.c).sub(P); const d2 = to.lengthSq(); open += Math.min(Math.max(n.dot(to) / Math.sqrt(d2) + 0.25, 0), 1) * Math.min(o.h * o.h * 1.5 / d2, 1) }
        seen.set(key, [gate(-(at - 1.5)), gate(at - 1.5), Math.exp(-open * 1.5)])
      }
      // Fanned from the middle of each face (polysGeometry): the first of three is the middle, h from every edge.
      lit.push(...seen.get(key), k % 3 ? 0 : h)
      who.push(...casts); dk.push(dark.r, dark.g, dark.b); pl.push(pale.r, pale.g, pale.b)
    }
    geo.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 4))
    geo.setAttribute('aWho', new THREE.Float32BufferAttribute(who, 4))
    geo.setAttribute('aDark', new THREE.Float32BufferAttribute(dk, 3))
    geo.setAttribute('aPale', new THREE.Float32BufferAttribute(pl, 3))
    geo.deleteAttribute('color')
    mesh.material = mat
    yield
  }
  world.carry = lamp => light.uCarry.value.set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.intensity * CARRY)
}
