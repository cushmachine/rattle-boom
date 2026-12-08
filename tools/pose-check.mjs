#!/usr/bin/env node
// The rigged pilot's pose (pose.js), headless, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/pose-check.mjs [http://localhost:8123]
//
// Loads BLOCKS, stops the render loop and steps your own body by hand
// (tools/step.js), looking with the mouse and walking with W. The barrel is
// the gun's own muzzle axis (-Z of the node the gun hangs off, model.js),
// read off its world matrix, so the pose can be built any way it likes as
// long as this holds:
//
//   aim    every gun (AR, SNIPER, SHOTGUN, PISTOL) lies within 1 deg of the aim,
//          standing, at every pitch the look allows (85 up to 88 down) and
//          walking at 0 and 45 down. 2026-12-07: on the pilot rig the old cap
//          left it 24 deg over a level aim and 64 off one down a wall
//   cap    with aimTurn cut to 30 and the aim 60 down, the barrel stops 30 deg
//          off the way the body faces, on the way to the aim
//   walk   held W for 6 s: the knees keep moving through every half second
//          (the Walk clip used to stride for 3 s and then stand for 12)
//   grip   standing with each long gun (AR, SNIPER, SHOTGUN), the support hand
//          holds the handguard (2026-12-08: it hung open under it): the middle
//          knuckle within 2 cm of the gun and outside it, the middle finger
//          closed 60+ deg off the hand's line, the wrist within 30 deg of
//          straight, and no finger joint or tip, thumb's included, more than
//          3 mm inside the gun. Measured by ray against the gun's own meshes
//   trigger with every gun (AR, SNIPER, SHOTGUN, PISTOL), the firing hand's
//          middle finger closed 120+ deg off the hand's line round the grip,
//          and the index finger, on the trigger, 40+ deg more open than it
//   stance standing still, with a long gun and the pistol (2026-12-08: "locked
//          knees, no forward lean"): each knee bent 12-30 deg, both soles within
//          2 cm of the floor (the lowest vertex each boot carries), the left
//          foot 10+ cm ahead of the right, the shoulders 15+ cm ahead of the
//          hips, the waist leaned 6+ deg forward from the hips, and the crown of
//          the head within 30 deg of the body's up
//   fade   the stance is gone within 0.25 s of starting to walk and back within
//          0.25 s of stopping
//
// Exits 1 on any FAIL. Playwright is found as in tools/maps-check.mjs.
import { createRequire } from 'node:module'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: npm i playwright in a scratch dir, then PLAYWRIGHT_DIR=that/dir')
  process.exit(2)
}

const base = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '')
let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${info === undefined ? '' : `  [${typeof info === 'string' ? info : JSON.stringify(info)}]`}`); if (!ok) failed++ }
async function check(name, fn) {
  try { const [ok, info] = await fn(); say(!!ok, name, info) } catch (e) { say(false, name, 'threw: ' + String(e).split('\n')[0]) }
}
const errors = []

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await (await b.newContext({ viewport: { width: 320, height: 180 } })).newPage()
  page.on('pageerror', e => errors.push(String(e)))
  // The breacher carries the SHOTGUN; the other two long guns are put in his hands.
  await page.goto(`${base}/?map=blocks&seed=1a2b3c4d&class=breacher`)
  await page.waitForFunction(() => globalThis.BR?.player?.model?.bones?.head && BR.player.gunsDone, null, { timeout: 30000 })
  await page.evaluate(async () => {
    const THREE = await import('three')
    const { stop, step, input, spawnOn, reseed, DEG } = await import('/tools/step.js')
    const { CFG } = await import('/src/config.js')
    stop(); reseed(7); spawnOn(0, 40)
    const P = BR.player, FWD = new THREE.Vector3(0, 0, -1)
    const barrel = () => {
      P.mesh.updateMatrixWorld(true)
      return FWD.clone().transformDirection(P.mesh.userData.gunRoot.matrixWorld)
    }
    globalThis.PC = {
      CFG, DEG,
      /** Level the aim on the way the body faces, then look `down` degrees and let it settle. */
      look(down, keys = []) {
        P.aimDir.copy(FWD).applyQuaternion(P.orient)
        for (let k = 0; k < 10; k++) step(input(keys))
        for (let k = 0; k < 20; k++) step(input(keys, 0, down / 20 / DEG / CFG.mouseSens))
        for (let k = 0; k < 30; k++) step(input(keys))
        const aim = P.shotAim ?? P.aimDir, b = barrel(), front = FWD.clone().applyQuaternion(P.orient)
        return { elev: Math.asin(aim.dot(P.bodyUp)) * DEG, off: b.angleTo(aim) * DEG, front: b.angleTo(front) * DEG, aimFront: aim.angleTo(front) * DEG }
      },
      gun(name) { P.setWeapon(name); return P.weaponName === name },
      /** The support hand on the gun in hand, by ray against the gun's own meshes, in its frame. */
      grip() {
        const g = P.mesh.userData.guns[P.weaponName], b = P.model.bones
        P.mesh.updateMatrixWorld(true)
        const M = g.root.matrixWorld.clone(), inv = M.clone().invert(), meshes = []
        g.root.traverse(o => { if (o.isMesh && o !== g.tip) meshes.push(o) })
        const rc = new THREE.Raycaster(); rc.layers.enableAll()
        const cast = (o, d, far) => {
          rc.set(o.clone().applyMatrix4(M), d.clone().transformDirection(M)); rc.far = far
          return rc.intersectObjects(meshes, false)[0]?.point.applyMatrix4(inv) ?? null
        }
        const at = o => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv)
        // The section's middle at z, between its sides and between top and bottom.
        const middle = z => {
          const l = cast(new THREE.Vector3(-0.3, 0.08, z), new THREE.Vector3(1, 0, 0), 0.6)
          const r = cast(new THREE.Vector3(0.3, 0.08, z), new THREE.Vector3(-1, 0, 0), 0.6)
          const lo = cast(new THREE.Vector3(0, -0.3, z), new THREE.Vector3(0, 1, 0), 0.6)
          const hi = cast(new THREE.Vector3(0, 0.4, z), new THREE.Vector3(0, -1, 0), 0.6)
          return new THREE.Vector3(l && r ? (l.x + r.x) / 2 : 0, lo && hi ? (lo.y + hi.y) / 2 : 0.08, z)
        }
        // Metres outside the gun's skin (negative: inside), along the line out
        // of its section's middle through p.
        const outside = p => {
          const c = middle(p.z), d = p.clone().sub(c).setZ(0), r = d.length()
          const h = cast(c.clone().addScaledVector(d.divideScalar(r), 0.3), d.clone().negate(), 0.3)
          return h ? r - h.sub(c).setZ(0).length() : 1
        }
        // The nearest of the gun's skin to p, over rays every way round it.
        const nearest = p => {
          let best = 1
          for (let i = 0; i < 64; i++) {
            const y = 1 - (i + 0.5) / 32, s = Math.sqrt(1 - y * y), a = i * 2.39996
            const h = cast(p, new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s), 0.1)
            if (h) best = Math.min(best, h.distanceTo(p))
          }
          return best
        }
        // Every finger joint, the thumb's too, and a point 2 cm past each last one.
        const bones = []
        b.handL.traverse(o => { if (o.isBone && o !== b.handL) bones.push(o) })
        const along = o => (o.parent.isBone ? o.position : o.parent.position).clone().normalize()
          .applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()))
        const points = bones.map(at)
        for (const o of bones) if (!o.children.some(c => c.isBone || c.children.some(cc => cc.isBone))) {
          points.push(at(o).add(along(o).transformDirection(inv).multiplyScalar(0.02)))
        }
        const mid = bones.filter(o => /mid(dle)?\d/i.test(o.name)) // knuckle out to tip
        const wrist = b.handL.getWorldPosition(new THREE.Vector3()), line = mid[0].getWorldPosition(new THREE.Vector3()).sub(wrist).normalize()
        const knuckle = at(mid[0])
        return {
          knuckle: +(nearest(knuckle) * 100).toFixed(2), knuckleOut: +(outside(knuckle) * 100).toFixed(2),
          closed: +(line.angleTo(along(mid[mid.length - 1])) * DEG).toFixed(1),
          wrist: +(wrist.sub(b.foreL.getWorldPosition(new THREE.Vector3())).angleTo(line) * DEG).toFixed(1),
          deepest: +(Math.min(...points.map(outside)) * 100).toFixed(2),
        }
      },
      /** How far each named finger of the firing hand turns off the hand's line, wrist to its knuckle, by its tip. */
      trigger() {
        const hand = P.model.bones.handR
        P.mesh.updateMatrixWorld(true)
        const closed = re => {
          const f = []
          hand.traverse(o => { if (o.isBone && re.test(o.name)) f.push(o) }) // knuckle out to tip
          const tip = f[f.length - 1], line = f[0].getWorldPosition(new THREE.Vector3()).sub(hand.getWorldPosition(new THREE.Vector3()))
          const along = (tip.parent.isBone ? tip.position : tip.parent.position).clone().normalize()
            .applyQuaternion(tip.getWorldQuaternion(new THREE.Quaternion()))
          return +(line.angleTo(along) * DEG).toFixed(1)
        }
        return { middle: closed(/mid(dle)?\d/i), index: closed(/index\d/i) }
      },
      /** The legs and the lean, standing as you are. Lengths in cm, angles in degrees. */
      stance() {
        const b = P.model.bones, up = P.up, fwd = P.fwd, W = o => o.getWorldPosition(new THREE.Vector3())
        P.mesh.updateMatrixWorld(true)
        const floor = P.pos.dot(up) - CFG.playerRadius
        const knee = (h, k, f) => 180 - W(h).sub(W(k)).angleTo(W(f).sub(W(k))) * DEG
        // The lowest vertex each boot carries, over the floor.
        const sole = { L: Infinity, R: Infinity }, feet = new Map(), v = new THREE.Vector3()
        b.footL.traverse(o => { if (o.isBone) feet.set(o, 'L') }); b.footR.traverse(o => { if (o.isBone) feet.set(o, 'R') })
        P.model.root.traverse(m => {
          if (!m.isSkinnedMesh) return
          const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight
          for (let i = 0; i < si.count; i++) {
            let best = 0, bi = -1
            for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > best) { best = sw.getComponent(i, k); bi = si.getComponent(i, k) }
            const side = feet.get(m.skeleton.bones[bi])
            if (side) sole[side] = Math.min(sole[side], m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).dot(up) - floor)
          }
        })
        const mid = (x, y) => W(x).add(W(y)).multiplyScalar(0.5), waist = W(b.spine2).sub(W(b.hips))
        const r = x => +x.toFixed(1)
        return {
          knees: [r(knee(b.hipL, b.kneeL, b.footL)), r(knee(b.hipR, b.kneeR, b.footR))],
          soles: [r(sole.L * 100), r(sole.R * 100)],
          leftAhead: r(W(b.footL).sub(W(b.footR)).dot(fwd) * 100),
          shouldersAhead: r(mid(b.armL, b.armR).sub(mid(b.hipL, b.hipR)).dot(fwd) * 100),
          waistLean: r(Math.atan2(waist.dot(fwd), waist.dot(up)) * DEG),
          crown: r(b.headUp.clone().applyQuaternion(b.head.getWorldQuaternion(new THREE.Quaternion())).angleTo(up) * DEG),
        }
      },
      /** Frames until the stance weight reaches `to`, holding `keys`, up to `max`. */
      fade(keys, to, max = 60) {
        for (let k = 1; k <= max; k++) { step(input(keys)); if (P.pose.stand === to) return k }
        return Infinity
      },
      /** Hold W for `s` seconds; the knee's turn in each half second. */
      walk(s) {
        const knee = P.model.bones.kneeL, out = []
        let q = knee.quaternion.clone(), moved = 0
        for (let k = 1; k <= s * 60; k++) {
          step(input(['KeyW']))
          moved = Math.max(moved, knee.quaternion.angleTo(q) * DEG)
          if (k % 30 === 0) { out.push(+moved.toFixed(1)); moved = 0; q = knee.quaternion.clone() }
        }
        return { perHalfSecond: out, clip: +P.model.actions.crawling.getClip().duration.toFixed(3), crawling: P.crawling }
      },
    }
  })

  const PITCHES = [-90, -60, -30, 0, 30, 60, 90] // pushed past the look's stops (85 up, 88 down): it stops there
  for (const gun of ['AR', 'SNIPER', 'SHOTGUN', 'PISTOL']) {
    await check(`aim: the ${gun} lies on the aim, standing, from 85 up to 88 down`, () => page.evaluate(([gun, pitches]) => {
      if (!PC.gun(gun)) return [false, 'no such gun']
      const res = pitches.map(d => PC.look(d))
      return [res.every(r => r.off < 1), Object.fromEntries(res.map(r => [r.elev.toFixed(0), +r.off.toFixed(2)]))]
    }, [gun, PITCHES]))
  }
  await check('aim: walking, the SHOTGUN lies on the aim level and 45 down', () => page.evaluate(() => {
    PC.gun('SHOTGUN')
    const res = [0, 45].map(d => PC.look(d, ['KeyW']))
    return [res.every(r => r.off < 1), res.map(r => ({ elev: +r.elev.toFixed(0), off: +r.off.toFixed(2) }))]
  }))
  await check('cap: aimTurn 30, aim 60 down: the barrel stops 30 off the body, on the way to the aim', () => page.evaluate(() => {
    const was = PC.CFG.aimTurn
    PC.CFG.aimTurn = 30
    let r
    try { r = PC.look(60) } finally { PC.CFG.aimTurn = was }
    // On the way: its angle off the body and off the aim sum to the aim's own.
    return [Math.abs(r.front - 30) < 1 && Math.abs(r.front + r.off - r.aimFront) < 1,
      { elev: +r.elev.toFixed(1), offBody: +r.front.toFixed(1), offAim: +r.off.toFixed(1), aimOffBody: +r.aimFront.toFixed(1) }]
  }))
  for (const gun of ['AR', 'SNIPER', 'SHOTGUN']) {
    await check(`grip: the ${gun}'s handguard is in the support hand, fingers round it, none through it`, () => page.evaluate(gun => {
      if (!PC.gun(gun)) return [false, 'no such gun']
      PC.look(0)
      const r = PC.grip()
      return [r.knuckle <= 2 && r.knuckleOut > 0 && r.closed >= 60 && r.wrist <= 30 && r.deepest >= -0.3, r]
    }, gun))
  }
  for (const gun of ['AR', 'SNIPER', 'SHOTGUN', 'PISTOL']) {
    await check(`trigger: the ${gun}'s grip is in the firing hand's fingers, the index out on the trigger`, () => page.evaluate(gun => {
      if (!PC.gun(gun)) return [false, 'no such gun']
      PC.look(0)
      const r = PC.trigger()
      return [r.middle >= 120 && r.index <= r.middle - 40, r]
    }, gun))
  }
  for (const gun of ['SHOTGUN', 'PISTOL']) {
    await check(`stance: standing with the ${gun}, knees bent, soles down, left foot forward, leaning in, head up`, () => page.evaluate(gun => {
      if (!PC.gun(gun)) return [false, 'no such gun']
      PC.look(0)
      const r = PC.stance()
      return [r.knees.every(k => k >= 12 && k <= 30) && r.soles.every(s => Math.abs(s) <= 2) && r.leftAhead >= 10 &&
        r.shouldersAhead >= 15 && r.waistLean >= 6 && r.crown <= 30, r]
    }, gun))
  }
  await check('fade: the stance goes within 0.25 s of walking off and is back within 0.25 s of stopping', () => page.evaluate(() => {
    PC.gun('SHOTGUN'); PC.look(0)
    const off = PC.fade(['KeyW'], 0), on = PC.fade([], 1)
    return [off <= 15 && on <= 15, { offFrames: off, onFrames: on }]
  }))
  await check('walk: held W for 6 s, the knees move through every half second', () => page.evaluate(() => {
    PC.look(0)
    const r = PC.walk(6)
    return [r.crawling && r.perHalfSecond.every(d => d > 5), r]
  }))
} catch (e) {
  say(false, `could not run the checks: ${String(e).split('\n')[0]}`)
} finally {
  for (const e of errors) say(false, `page error: ${e}`)
  await b.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
