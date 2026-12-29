#!/usr/bin/env node
// No pixel of any map is NaN or infinite, headless and on the GPU, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir> node tools/nan-check.mjs [http://localhost:8123]
//       CAMERAS=300 a map and look, ONLY=<map,map>, LOOKS=high,low, SEED=1a2b3c4d
//
// One such pixel is a black screen: the bloom's blurs hand it on to a square half the
// screen wide (CORNER, 2026-12-28: 0/0 in a gate's recess, seen from the hall). So every map
// is drawn as a frame is, into a float buffer like the composer's and before the bloom, from
// cameras dealt off the seed, and the bits are read back:
//
//   open     anywhere, looking anywhere
//   chase    the game's own camera, behind a body put on a wall or a rock, aiming anywhere, lit and unlit
//   against  a hand's width off a surface, looking along it or square at it
//   thing    0.1 to 6 m off a corner of something drawn (a lamp, a crossing, a shaft, a gate's frame), at it: a third of them square on
//   gate     before a gate, at a point of its recess
//   far      at a gate from anywhere that sees it, up to 8x zoomed
//
// and the reflections and light maps baked for it are read as well.
//
// Says of each bad one the map, look and camera, and the place it was looking at. The GPU matters:
// what 0/0 or pow(-0.0, x) comes to is the driver's business, and a software one is kinder.
// Exits 1 on any. Playwright is not a dependency: npm i it in a scratch dir, PLAYWRIGHT_DIR.
import { createRequire } from 'node:module'

const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR ?? '.') + '/')('playwright')
const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:8123'
const { CAMERAS = 300, ONLY = '', LOOKS = 'high,low', SEED = '1a2b3c4d', PW_CHANNEL = 'chromium' } = process.env
const b = await chromium.launch({ channel: PW_CHANNEL, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] })
let failed = 0, maps = ONLY.split(',').filter(Boolean)

/** In the page: `n` cameras of the map that is up. */
async function shoot(n) {
  const T = await import('three'), { resetCamera, updateCamera } = await import('/src/camera.js'), { mulberry32 } = await import('/src/rng.js'), { shared } = await import('/src/station-mat.js')
  const { world, player, renderer, scene, CFG } = BR, rng = mulberry32(world.seed ^ 0x4a4), V = (x, y, z) => new T.Vector3(x, y, z)
  globalThis.requestAnimationFrame = () => 0 // the game stands still
  await new Promise(r => setTimeout(r, 200))
  const W = 480, H = 270, rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: 4 }), px = new Uint16Array(W * H * 4)
  const cam = new T.PerspectiveCamera(CFG.fov, W / H, 0.1, 5000), chase = cam.clone(), lamp = scene.children.find(o => o.isPointLight && o.distance === 20)
  cam.layers.enable(1)
  const between = (a, b) => a + (b - a) * rng(), way = () => { let v; do v = V(rng() - 0.5, rng() - 0.5, rng() - 0.5); while (v.lengthSq() > 0.25 || v.lengthSq() < 1e-3); return v.normalize() }
  const inside = () => { for (;;) { const c = world.cells.length ? world.cells[rng() * world.cells.length | 0] : null, p = c ? V(between(c.min.x, c.max.x), between(c.min.y, c.max.y), between(c.min.z, c.max.z)) : V(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(2 * CFG.roomHalf); if (world.inside(p, 0.2)) return p } }
  const landing = () => { for (let i = 0; i < 400; i++) { const h = world.sweep(inside(), way(), 300); if (h) return h } }
  const look = (at, to, fov = CFG.fov) => { cam.fov = fov; cam.position.copy(at); cam.up.copy(way()); cam.lookAt(to); cam.updateProjectionMatrix() }
  /** A corner of something that is drawn, and which way it faces there: every mesh as likely as any other. */
  const drawn = []
  scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && o.visible && o.material.visible !== false && o.geometry.attributes.position?.count) drawn.push(o) })
  const corner = () => {
    const o = drawn[rng() * drawn.length | 0], { position: p, normal: n } = o.geometry.attributes, ix = o.geometry.index, k = rng() * (ix ?? p).count | 0, v = k => ix ? ix.getX(k) : k, i = v(k), m = o.matrixWorld.clone()
    if (o.isInstancedMesh) { const one = new T.Matrix4(); o.getMatrixAt(rng() * o.count | 0, one); m.multiply(one) }
    // A little along to the next corner, or on it.
    const at = V(0, 0, 0).fromBufferAttribute(p, i).applyMatrix4(m), next = V(0, 0, 0).fromBufferAttribute(p, v(k - k % 3 + (k + 1) % 3)).applyMatrix4(m)
    return { at: at.lerp(next, rng() < 0.5 ? 0 : rng()), n: n ? V(0, 0, 0).fromBufferAttribute(n, i).transformDirection(m) : way() }
  }
  const gate = deep => { const g = world.gates[rng() * world.gates.length | 0], up = V(0, 1, 0), t = up.clone().cross(g.normal), on = k => rng() < 0.3 ? 0 : (rng() - 0.5) * k; return { g, at: g.pos.clone().addScaledVector(t, on(g.w * 1.1)).addScaledVector(up, on(g.h * 1.1)).addScaledVector(g.normal, -between(0, deep)) } }
  const kinds = {
    open() { const p = inside(); look(p, p.clone().add(way())) },
    chase() {
      const h = landing(), tan = way().projectOnPlane(h.normal).normalize()
      player.vel.set(0, 0, 0); player._attach(h); player._restOn(tan)
      player.aimDir.copy(tan).addScaledVector(h.normal, between(-1.5, 3)).normalize()
      resetCamera(); updateCamera(chase, player, world, 1 / 60)
      cam.fov = CFG.fov; cam.position.copy(chase.position); cam.quaternion.copy(chase.quaternion); cam.updateProjectionMatrix()
    },
    against() { const h = landing(), p = h.point.clone().addScaledVector(h.normal, between(0.12, 0.7)); look(p, rng() < 0.3 ? h.point : p.clone().add(way().projectOnPlane(h.normal).normalize()).addScaledVector(h.normal, between(-0.6, 0.1))) },
    thing() { const { at, n } = corner(), d = between(0.4, 2.5) ** 2; look(at.clone().addScaledVector(rng() < 0.33 ? n : way(), d), at) },
    gate() { const { g, at } = gate(3), p = g.pos.clone().addScaledVector(g.normal, between(0, 25)); p.add(way().multiplyScalar(g.h / 2)); look(p, at) },
    scope() { const { at } = corner(); let p = inside(); for (let i = 0; i < 30 && world.sweep(p, at.clone().sub(p).normalize(), p.distanceTo(at) - 1); i++) p = inside(); look(p, at, CFG.fov / 2 ** between(1, 3)) }, // some shaders draw more through one
    far() { const { at } = gate(3); let p = inside(); for (let i = 0; i < 60 && world.sweep(p, at.clone().sub(p).normalize(), p.distanceTo(at) - 5); i++) p = inside(); look(p, at, CFG.fov / 2 ** between(0, 3)) },
  }
  const names = Object.keys(kinds), bad = []
  let pixels = 0
  // A reflection is blurred too, and then worn by everyone near it.
  for (const [i, t] of (world.station?.targets ?? []).entries()) {
    if (t.texture?.type !== T.HalfFloatType) continue
    const a = new Uint16Array(t.width * t.height * 4)
    renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, a)
    const count = a.reduce((n, x) => n + ((x & 0x7c00) === 0x7c00), 0)
    if (count) { pixels += count; bad.push({ kind: `reflection or light map ${i}`, numbers: count }) }
  }
  for (let k = 0; k < n; k++) {
    const kind = names[k % names.length]
    kinds[kind]()
    cam.updateMatrixWorld()
    if (![...cam.matrixWorld.elements].every(Number.isFinite)) throw new Error(`${kind} made no camera`)
    shared.uTime.value = 600 * rng()
    player.mesh.visible = true; player.mesh.position.copy(player.pos); player.mesh.quaternion.copy(player.orient)
    lamp.position.copy(player.pos).addScaledVector(player.bodyUp, 1.2)
    if (world.shade && player.light) { player.light.fresh = true; world.shade.fall(player.light, player.pos, player.orient, true, 1) }
    world.station?.update(rng(), cam, scene.fog, H, lamp)
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam)
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, px)
    let count = 0, first = -1
    for (let i = 0; i < px.length; i++) if ((px[i] & 0x7c00) === 0x7c00) { count++; if (first < 0) first = i >> 2 }
    if (!count) continue
    pixels += count
    const to = V((first % W + 0.5) / W * 2 - 1, ((first / W | 0) + 0.5) / H * 2 - 1, 0.5).unproject(cam).sub(cam.position).normalize(), hit = world.sweep(cam.position, to, 1000), r = v => v.toArray().map(x => +x.toFixed(2)).join(' ')
    bad.push({ kind, numbers: count, eye: r(cam.position), way: r(cam.getWorldDirection(V(0, 0, 0))), fov: +cam.fov.toFixed(1), at: hit ? r(hit.point) : 'nothing' })
  }
  return { bad, pixels, gpu: (() => { const gl = renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); return d && gl.getParameter(d.UNMASKED_RENDERER_WEBGL) })() }
}

let told = false
for (let i = 0; !i || i < maps.length; i++) for (const look of LOOKS.split(',')) {
  const page = await b.newPage({ viewport: { width: 480, height: 270 } }), errors = []
  page.setDefaultTimeout(60000)
  page.on('pageerror', e => errors.push(String(e)))
  if (!maps.length) { await page.goto(base); maps = await page.evaluate(async () => Object.keys((await import('/src/maps.js')).MAPS)) }
  await page.goto(`${base}/?map=${maps[i]}&seed=${SEED}&gfx=${look}`)
  await page.waitForFunction(() => globalThis.BR?.player.gunsDone)
  const { bad, pixels, gpu } = await page.evaluate(shoot, +CAMERAS)
  if (!told) { console.log(gpu); told = true }
  const ok = !bad.length && !errors.length
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${maps[i]}, ${look}: ${bad.length} of ${CAMERAS} cameras saw NaN or infinity${bad.length ? `, ${pixels} numbers` : ''}`)
  for (const x of bad.slice(0, 6)) console.log('      ' + JSON.stringify(x))
  for (const e of errors.slice(0, 3)) console.log('      ' + e)
  await page.close()
}
await b.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
