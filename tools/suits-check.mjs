#!/usr/bin/env node
// A suit after the maps have changed under it (src/model.js wear), headless,
// against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir> node tools/suits-check.mjs [http://localhost:8123]
//
// Each map lights a suit by a program of its own, and three keeps one set of
// uniforms a material whatever program it is on. So a suit that had been to DEEP,
// then to a map that leaves it bare, came back to DEEP with nothing to say
// whether it was in the sun (2026-12-26). On both looks, plain and CYAN:
//
//   sun      DEEP, bare, DEEP, lattice, DEEP: your own body, drawn in the sun and
//            out of it, is as bright each time as it was the first; and LATTICE, bare,
//            LATTICE, torus, LATTICE, DEEP, LATTICE; and BIG STAR, bare, BIG STAR, deep,
//            BIG STAR, torus, BIG STAR, by its core; and CORNER, bare, CORNER, bigstar, CORNER, by its lamps;
//            and LANE, bare, LANE, corner, LANE, by its slots; and AIRLOCK, bare, AIRLOCK, lane, AIRLOCK, by its beams;
//            and TORUS, bare, TORUS, blocks, TORUS, deep, TORUS, by its bars; and BLOCKS, bare, BLOCKS, torus, BLOCKS (low), lit all over
//   corpse   and one thrown on the last visit goes by its own light, not yours
//   bare     where nothing is dressed and no shade falls a plain suit is on the program three gives an untouched one. No map is so on
//            the high look any more, so the arena called `bare` here is AIRLOCK told not to dress (MAPS, in the page: nothing in the game asks for it)
//   shine    BLOCKS, torus, BLOCKS, bare, BLOCKS (high), where a suit is a mark to find: as bright as at first, with
//            the reflection of the BLOCKS that is up and not of the one that is gone, and nothing of TORUS's light
//   late     a body whose guns have not come yet is lit like anybody else
//
// Playwright is not a dependency: npm i it in a scratch dir, PLAYWRIGHT_DIR.
import { createRequire } from 'node:module'

const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR ?? '.') + '/')('playwright')
const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:8123'
const b = await chromium.launch({ channel: process.env.PW_CHANNEL, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  [${JSON.stringify(info)}]`); if (!ok) failed++ }

/** `door`: what the guns' files wait for. */
async function open(map, gfx, door) {
  const page = await b.newPage({ viewport: { width: 320, height: 240 } })
  page.on('pageerror', e => errors.push(String(e)))
  // The arena swap, which only a room's settings reach.
  await page.route('**/src/main.js', async r => { const x = await r.fetch(); await r.fulfill({ response: x, body: await x.text() + '\nglobalThis.__set = setArena' }) })
  if (door) await page.route('**/assets/guns/*.glb', async r => { await door; await r.continue() })
  await page.goto(`${base}/?map=${map}&seed=1a2b3c4d&gfx=${gfx}`)
  await page.waitForFunction(late => globalThis.__set && (late ? BR.player.model : BR.player.gunsDone), !!door, { timeout: 60000 })
  await page.evaluate(() => {
    /** How bright `mesh` is with `light` saying `sun`: drawn as a frame is, far over the arena, and nothing else counted. In what the screen is sent, so half as bright is not half the number. */
    globalThis.__bright = (mesh, light, sun) => {
      const pass = BR.composer().passes[0], eye = pass.camera, c = BR.camera.clone(), gl = BR.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
      const was = { at: mesh.position.clone(), q: mesh.quaternion.clone(), seen: mesh.visible, sun: light?.uniforms.uReach.value, near: light && [...light.uniforms.uNear.value] }, guns = []
      mesh.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && o.visible) { o.visible = false; guns.push(o) } })
      mesh.position.set(0, 230, 0); mesh.quaternion.identity()
      c.clearViewOffset(); c.position.set(0, 230.2, 4); c.up.set(0, 1, 0); c.lookAt(0, 230, 0); c.layers.enable(1); c.updateMatrixWorld()
      if (light) { light.uniforms.uReach.value = sun; light.uniforms.uNear.value.fill(0) } // no neon, wherever it spawned
      // BIG STAR's light is a place, as CORNER's, LANE's, AIRLOCK's and TORUS's are, and each stretch of them has its own reflection: neither may hang on where you spawned.
      const kits = new Set(), near = (BR.world.shade?.lights || BR.world.shade?.strips) && { at: [...light.uniforms.uSunAt.value] }
      mesh.traverse(o => { for (const m of [o.material ?? []].flat()) if (m.kit) kits.add(m.kit) }) // every piece of it: one left with the reflection of where it stood is 7% on AIRLOCK, whose ends are cyan and amber
      const envs = [...kits].map(k => [k, k.uShine.value])
      if (near) { light.uniforms.uSunAt.value = [0, 0, 1]; if (BR.world.station) for (const k of kits) k.uShine.value = BR.world.station.probes[0].env }
      const draw = seen => { mesh.visible = seen; mesh.updateMatrixWorld(true); BR.composer().render(); const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px }
      pass.camera = c
      const on = draw(true), off = draw(false)
      pass.camera = eye
      let sum = 0
      for (let i = 0; i < on.length; i += 4) for (const k of [0, 1, 2]) sum += Math.max(0, on[i + k] - off[i + k])
      if (near) { light.uniforms.uSunAt.value = near.at; for (const [k, env] of envs) k.uShine.value = env }
      for (const o of guns) o.visible = true
      mesh.position.copy(was.at); mesh.quaternion.copy(was.q); mesh.visible = was.seen
      if (light) { light.uniforms.uReach.value = was.sun; was.near.forEach((v, i) => { light.uniforms.uNear.value[i] = v }) }
      return Math.round(sum / 1000)
    }
    globalThis.__suit = mesh => { let m; mesh.traverse(o => { if (o.isSkinnedMesh && o.material.map) m ??= o.material }); return m }
    BR.player._pose = () => {} // the same pose each time
  })
  return page
}
const dye = (page, team) => team && page.evaluate(async t => { (await import('/src/avatar.js')).wear(BR.player, { name: t }) }, team)
const go = async (page, map) => {
  await page.evaluate(async m => {
    const { airlock } = (await import('/src/maps.js')).MAPS, bare = m === 'bare'
    airlock.dock = !bare
    try { __set(bare ? 'airlock' : m, bare ? 8 : 7, BR.modeKey) } finally { airlock.dock = true }
    if (bare && (BR.world.station || BR.world.shade)) throw new Error('the bare arena is dressed')
  }, map)
  await page.waitForTimeout(700)
}
const near = (a, b, by = 0.02) => Math.abs(a - b) <= by * Math.max(a, b) + 1

for (const gfx of ['high', 'low']) {
  for (const [home, away] of [['deep', ['bare', 'lattice']], ['lattice', ['bare', 'torus', 'deep']], ['bigstar', ['bare', 'deep', 'torus']], ['corner', ['bare', 'bigstar']], ['lane', ['bare', 'corner']], ['airlock', ['bare', 'lane']], ['torus', ['bare', 'blocks', 'deep']], ...gfx === 'low' ? [['blocks', ['bare', 'torus']]] : []]) for (const team of [null, 'CYAN']) {
    const HOME = home.toUpperCase(), who = `${HOME}, ${gfx}, ${team ?? 'plain'}`
    const page = await open(home, gfx)
    await dye(page, team)
    await page.waitForTimeout(700)
    const look = () => page.evaluate(() => [1, 0].map(s => __bright(BR.player.mesh, BR.player.light, s)))
    const seen = [await look()]
    let bare = null
    for (const m of away) {
      await go(page, m)
      bare ??= await page.evaluate(async () => { const { MeshBasicMaterial } = await import('three'); return __suit(BR.player.mesh).customProgramCacheKey() === new MeshBasicMaterial().customProgramCacheKey() })
      await go(page, home)
      seen.push(await look())
    }
    const [[sun, dark]] = seen, by = ['bigstar', 'corner', 'lane', 'airlock', 'torus'].includes(home) ? 0.05 : 0.02 // its reflection is of a room with moving gates in it, taken anew each time
    say(sun > 1.4 * dark && dark > 0 && seen.every(([s, d]) => near(s, sun, by) && near(d, dark, by)), `sun (${who}): in it and out of it, each time ${HOME} is up`, seen)
    if (!team) say(bare, `bare (${who}): a suit with nothing on is on three's own program`, bare)
    const corpse = await page.evaluate(() => {
      BR.fx.corpse(BR.player, BR.player.pos.clone().set(0, 1, 0))
      const c = BR.fx.corpses.at(-1), was = BR.player.light.uniforms.uReach.value
      BR.player.light.uniforms.uReach.value = 1
      const got = [1, 0].map(s => __bright(c.mesh, c.light, s))
      BR.player.light.uniforms.uReach.value = was
      return got
    })
    say(corpse[0] > 1.4 * corpse[1] && corpse[1] > 0, `corpse (${who}): lit by its own light`, corpse)
    await page.close()
  }
  // The guns held back at the door, and then let in.
  let let_in
  const door = new Promise(r => { let_in = r })
  const page = await open('deep', gfx, door)
  const state = () => page.evaluate(() => { const p = BR.player; return { armed: !!p.gunsDone, sunlit: !!__suit(p.mesh).sunlit, dims: p.light?.guns.length ?? 0 } })
  await page.waitForTimeout(500)
  const before = await state()
  let_in()
  await page.waitForFunction(() => BR.player.gunsDone, null, { timeout: 60000 })
  await page.waitForTimeout(300)
  const after = await state()
  say(!before.armed && before.sunlit && after.sunlit && after.dims > 0 && after.dims !== before.dims, `late (${gfx}): lit before its guns come, and they with it after`, { before, after })
  await page.close()
}

for (const team of [null, 'CYAN']) {
  const page = await open('blocks', 'high')
  await dye(page, team)
  await page.waitForTimeout(700)
  const look = () => page.evaluate(() => {
    const m = __suit(BR.player.mesh), live = BR.renderer.properties.get(m).uniforms
    return { bright: __bright(BR.player.mesh, null, 1), up: BR.world.station.envs.has(live.uShine?.value) && !m.sunlit }
  })
  const seen = [await look()]
  for (const m of ['torus', 'bare']) { await go(page, m); await go(page, 'blocks'); seen.push(await look()) }
  say(seen.every(s => s.up && near(s.bright, seen[0].bright)), `shine (high, ${team ?? 'plain'}): as at first, each time BLOCKS is up`, seen)
  await page.close()
}
say(!errors.length, 'no page errors', errors.slice(0, 3))
await b.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
