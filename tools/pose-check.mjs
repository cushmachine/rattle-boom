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
