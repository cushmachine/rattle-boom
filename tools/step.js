// Fixed-step sim driver for measurement scripts. Browser side: tools/land.mjs
// imports it into a loaded page with `await import('/tools/step.js')`.
//
// Why it exists: main.js clamps dt to 50 ms and headless WebGL is software
// (100-150 ms a frame), so anything timed against the real loop is measured in
// slow motion. Stop the loop and step player + camera at exactly 1/60 instead.
// The '/src/...' URLs are the ones main.js loaded, so this shares camera.js's
// carried state (_upState, lifted, tpQuat) with the game rather than a copy.
//
// Served by tools/serve.mjs like everything else; .assetsignore keeps tools/
// out of the deploy.
import * as THREE from 'three'
import { updateCamera } from '/src/camera.js'
import { mulberry32 } from '/src/rng.js'

export const DT = 1 / 60
export const DEG = 180 / Math.PI
const BR = globalThis.BR

/** Input with these keys held and this mouse delta every frame. */
export const input = (keys = [], dx = 0, dy = 0) =>
  ({ dx, dy, running: false, firing: false, held: k => keys.includes(k) })
export const NO = input()

/** Take the sim away from the render loop. */
export function stop() { BR.renderer.setAnimationLoop(null) }

/** One 1/60 s frame: the same order main.js runs them in. */
export function step(inp = NO) {
  BR.player.update(DT, inp)
  updateCamera(BR.camera, BR.player, BR.world, DT, { ads: 0, mag: 1 })
}

/** Make world.play (spawn directions, drones) repeatable. */
export function reseed(n) { BR.world.play = mulberry32(n >>> 0) }

/** Spawn on star i and let the camera's teleport frame and easing pass. */
export function spawnOn(i, frames = 30) {
  BR.player.spawn(BR.world.stars[i])
  for (let k = 0; k < frames; k++) step()
}

/** Render the current camera to the canvas, for a screenshot. */
export function render() {
  const g = document.getElementById('gate'); if (g) g.style.display = 'none'
  BR.renderer.render(BR.scene, BR.camera)
}

// Roll of the camera about its own view axis, off the level the surface
// defines (bodyUp squared to the view). The boom lift tilts the camera's up
// toward the aim, so a raw angle between ups would count pitch as cant.
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _l = new THREE.Vector3()
function cant() {
  const q = BR.camera.quaternion
  _f.set(0, 0, -1).applyQuaternion(q)
  _u.set(0, 1, 0).applyQuaternion(q)
  _l.copy(BR.player.bodyUp).addScaledVector(_f, -BR.player.bodyUp.dot(_f))
  if (_l.lengthSq() < 1e-6) return 0
  return _u.angleTo(_l.normalize()) * DEG
}

/** One sample of everything the landing checks read. */
export function sample(prevQ, aim0) {
  const p = BR.player
  return {
    rate: prevQ.angleTo(BR.camera.quaternion) / DT * DEG,          // deg/s
    body: p.bodyUp.angleTo(p.normal) * DEG,                        // bodyUp off the face
    cant: cant(),
    elev: Math.asin(Math.max(-1, Math.min(1, p.aimDir.dot(p.normal)))) * DEG,
    aimDrift: aim0 ? p.aimDir.angleTo(aim0) * DEG : 0,
  }
}

/**
 * One landing: spawn on star i, aim at star j, jump the way bots._relocate
 * does, fly, then record `after` seconds from touchdown. `inp` is held through
 * the flight and the landing (pass input([], 4) for the mid-fight case).
 * `onTouch(k)` runs after sample k, for screenshots. Null when j is not a
 * clean 20-80 m shot from where the spawn put us.
 */
export function land(i, j, { inp = NO, after = 3, onTouch = null } = {}) {
  const p = BR.player, w = BR.world
  spawnOn(i)
  const to = w.stars[j].position.clone().sub(p.pos)
  const d = to.length(); to.divideScalar(d)
  const hit = w.sweep(p.pos, to, d + 40, p.host)
  if (!hit || hit.object !== w.stars[j]) return null
  const gap = hit.point.distanceTo(p.pos)
  if (gap < 20 || gap > 80) return null
  p.aimDir.copy(to)
  p.requestJump({ point: hit.point, normal: hit.normal, blocked: to.dot(p.normal) < -0.1, object: w.stars[j] })

  let prevQ = BR.camera.quaternion.clone(), n = 0
  while (p.mode !== 'attached' && n++ < 1200) { prevQ = BR.camera.quaternion.clone(); step(inp) }
  if (p.mode !== 'attached' || p.host !== w.stars[j]) return null

  // The touchdown frame itself is sample 0: _attach and the first settle and
  // camera update all happened inside that step.
  const aim0 = p.aimDir.clone()
  const land0 = { angle: 0, ...sample(prevQ, null) }
  land0.angle = land0.body // how far off the face the body arrived (after one settle step)
  const out = [land0]
  onTouch?.(0)
  for (let k = 1; k <= Math.round(after / DT); k++) {
    prevQ = BR.camera.quaternion.clone(); step(inp)
    out.push(sample(prevQ, aim0))
    onTouch?.(k)
  }
  return { i, j, gap, out }
}

/**
 * Crawl: spawn on star i, hold W for `secs` at whatever aim the spawn gave,
 * hands off the mouse. Returns the worst `win`-frame burst of camera rotation
 * in deg/s, plus how much the aim moved (it must not).
 */
export function crawl(i, secs = 12, win = 3) {
  const p = BR.player
  spawnOn(i)
  const aim0 = p.aimDir.clone()
  const qs = [BR.camera.quaternion.clone()]
  let dist = 0, last = p.pos.clone()
  const W = input(['KeyW'])
  for (let k = 0; k < Math.round(secs / DT); k++) {
    step(W); qs.push(BR.camera.quaternion.clone())
    dist += p.pos.distanceTo(last); last.copy(p.pos)
  }
  let worst = 0
  for (let k = win; k < qs.length; k++) worst = Math.max(worst, qs[k - win].angleTo(qs[k]) / (win * DT) * DEG)
  return { i, worst, dist, aimDrift: p.aimDir.angleTo(aim0) * DEG, host: BR.world.stars.indexOf(p.host) }
}
