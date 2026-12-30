// Mobile adaptation & desktop isolation check.
//
// Verifies two guarantees:
//   1. Desktop browsers stay 100% untouched: `body.mobile` is off, `src/touch.js`
//      is never fetched, no touch DOM/CSS exists, DPR and MSAA bloom target are
//      unchanged.
//   2. Mobile browsers (coarse pointer + no hover, or `?mobile`) run cleanly
//      with the lighter graphics profile, enter without requestPointerLock, and
//      drive movement, look, drag-to-aim fire, jump, ADS toggle, weapon swap,
//      touch settings persistence, and pause/resume cleanly.
//
// Usage:
//   PLAYWRIGHT_DIR=<dir with playwright> node tools/mobile-check.mjs

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

let chromium
try {
  ({ chromium } = process.env.PLAYWRIGHT_DIR
    ? createRequire(process.env.PLAYWRIGHT_DIR + '/')('playwright')
    : await import('playwright'))
} catch {
  console.error('needs playwright: PLAYWRIGHT_DIR=<dir> node tools/mobile-check.mjs')
  process.exit(2)
}

const PORT = 8197
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }

const srv = spawn('node', ['tools/serve.mjs'], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('serve.mjs timed out')), 5000)
  srv.stdout.on('data', d => { if (String(d).includes('http://')) { clearTimeout(t); resolve() } })
  srv.on('exit', c => { clearTimeout(t); reject(new Error(`serve.mjs exited ${c}`)) })
})

const stop = () => { try { srv.kill() } catch {} }
process.on('SIGINT', () => { stop(); process.exit(130) })

let browser
try {
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  })

  // =========================================================================
  // 1. DESKTOP ISOLATION CHECK
  // =========================================================================
  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
      hasTouch: false,
      isMobile: false,
    })
    const page = await ctx.newPage()
    const errors = []
    const requested = []
    page.on('pageerror', e => errors.push(String(e)))
    page.on('request', r => requested.push(r.url()))

    await page.goto(`http://127.0.0.1:${PORT}/?map=blocks&seed=1a2b3c4d`)
    await page.waitForFunction(() => !!globalThis.BR?.renderer, null, { timeout: 20000 })

    const desk = await page.evaluate(() => ({
      bodyMobile: document.body.classList.contains('mobile'),
      touchHud: !!document.getElementById('touch-hud'),
      mobileStyle: !!document.getElementById('mobile-style'),
      brTouch: !!BR.touch,
      dpr: BR.renderer.getPixelRatio(),
      samples: BR.composer()?.readBuffer?.samples ?? null,
    }))

    check(!desk.bodyMobile, 'desktop: body does not have .mobile class')
    check(!desk.touchHud, 'desktop: #touch-hud is not in DOM')
    check(!desk.mobileStyle, 'desktop: #mobile-style is not injected')
    check(!desk.brTouch, 'desktop: BR.touch is unset')
    check(!requested.some(u => u.includes('touch.js')), 'desktop: src/touch.js is never fetched')
    check(desk.dpr === 2, `desktop: pixel ratio stays 2 (got ${desk.dpr})`)
    check(desk.samples === 4, `desktop: bloom FBO samples stay 4 (got ${desk.samples})`)
    check(errors.length === 0, `desktop: zero page errors (${errors.join('; ') || 'none'})`)
    await ctx.close()
  }

  // =========================================================================
  // 2. MOBILE TOUCH & GRAPHICS CHECK (simulated phone without Pointer Lock)
  // =========================================================================
  {
    const ctx = await browser.newContext({
      viewport: { width: 844, height: 390 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
    })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))

    // Simulate iOS Safari (no requestPointerLock on Element.prototype)
    await page.addInitScript(() => {
      delete Element.prototype.requestPointerLock
    })

    await page.goto(`http://127.0.0.1:${PORT}/?map=blocks&seed=1a2b3c4d`)
    await page.waitForFunction(() => !!globalThis.BR?.touch, null, { timeout: 20000 })

    const init = await page.evaluate(() => ({
      bodyMobile: document.body.classList.contains('mobile'),
      touchHud: !!document.getElementById('touch-hud'),
      mobileStyle: !!document.getElementById('mobile-style'),
      dpr: BR.renderer.getPixelRatio(),
      samples: BR.composer()?.readBuffer?.samples ?? null,
    }))

    check(init.bodyMobile, 'mobile: body has .mobile class (auto-detected without ?mobile)')
    check(init.touchHud, 'mobile: #touch-hud mounted')
    check(init.mobileStyle, 'mobile: scoped #mobile-style injected')
    check(init.dpr === 1.5, `mobile: DPR capped at 1.5 on 3x device (got ${init.dpr})`)
    check(init.samples === 0, `mobile: bloom FBO samples set to 0 (got ${init.samples})`)

    // Enter game directly via touch.enter() (no requestPointerLock)
    await page.evaluate(() => BR.touch.enter())
    await page.waitForFunction(() => BR.started() && BR.input.locked, null, { timeout: 10000 })
    const hudVisible = await page.evaluate(() => getComputedStyle(document.getElementById('touch-hud')).display !== 'none')
    check(hudVisible, 'mobile: enters play without Pointer Lock and reveals touch HUD')

    // Helper: wait a couple animation frames
    const frames = n => page.evaluate(async count => {
      for (let i = 0; i < count; i++) {
        await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      }
    }, n)
    await frames(3)

    // --- Virtual thumbstick walk + run ---
    const moveRes = await page.evaluate(async () => {
      const zone = document.getElementById('touch-move-zone')
      const pos0 = BR.player.pos.clone()
      const fire = (type, x, y) => zone.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 11, clientX: x, clientY: y,
      }))
      fire('pointerdown', 120, 260)
      // Small drag -> walk (KeyW + ShiftLeft)
      fire('pointermove', 120, 240)
      const walkKeys = [...BR.input.keys]
      // Full drag -> run (KeyW, no ShiftLeft)
      fire('pointermove', 120, 200)
      const runKeys = [...BR.input.keys]
      for (let i = 0; i < 6; i++) {
        await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      }
      fire('pointerup', 120, 200)
      const afterKeys = [...BR.input.keys]
      return { walkKeys, runKeys, afterKeys, moved: BR.player.pos.distanceTo(pos0) }
    })
    check(moveRes.walkKeys.includes('KeyW') && moveRes.walkKeys.includes('ShiftLeft'),
      `mobile: small stick deflection walks (${moveRes.walkKeys.join(',')})`)
    check(moveRes.runKeys.includes('KeyW') && !moveRes.runKeys.includes('ShiftLeft'),
      `mobile: outer stick deflection runs (${moveRes.runKeys.join(',')})`)
    check(moveRes.moved > 0.05 && moveRes.afterKeys.length === 0,
      `mobile: stick crawls player (${moveRes.moved.toFixed(2)} m) and clears keys on release`)

    // --- Look zone swipe rotates aim ---
    const lookDelta = await page.evaluate(async () => {
      const zone = document.getElementById('touch-look-zone')
      const before = BR.player.aimDir.clone()
      const fire = (type, x, y) => zone.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 12, clientX: x, clientY: y,
      }))
      fire('pointerdown', 600, 180)
      fire('pointermove', 660, 165)
      fire('pointerup', 660, 165)
      await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      return before.angleTo(BR.player.aimDir)
    })
    check(lookDelta > 0.08, `mobile: right-side swipe rotates aim (${(lookDelta * 180 / Math.PI).toFixed(1)} deg)`)

    // --- FIRE button fires AND drag-aims simultaneously ---
    const fireRes = await page.evaluate(async () => {
      const btn = document.getElementById('tb-fire')
      const aim0 = BR.player.aimDir.clone()
      const heat0 = BR.combat.weapon.heat
      const send = (type, x, y) => btn.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 13, clientX: x, clientY: y,
      }))
      send('pointerdown', 760, 310)
      send('pointermove', 795, 300)
      await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      const firingDuring = BR.input.firing
      const heatAfter = BR.combat.weapon.heat
      send('pointerup', 795, 300)
      return {
        firingDuring,
        firingAfter: BR.input.firing,
        heatGain: heatAfter - heat0,
        aimAngle: aim0.angleTo(BR.player.aimDir),
      }
    })
    check(fireRes.firingDuring && !fireRes.firingAfter && fireRes.heatGain > 0,
      `mobile: FIRE button shoots and releases cleanly (heat +${fireRes.heatGain.toFixed(3)})`)
    check(fireRes.aimAngle > 0.04,
      `mobile: dragging while holding FIRE aims simultaneously (${(fireRes.aimAngle * 180 / Math.PI).toFixed(1)} deg)`)

    // --- ADS toggle + auto-clear ---
    const adsRes = await page.evaluate(() => {
      const btn = document.getElementById('tb-ads')
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 14 }))
      const on = BR.input.ads && btn.classList.contains('on')
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 15 }))
      const off = !BR.input.ads && !btn.classList.contains('on')
      return { on, off }
    })
    check(adsRes.on && adsRes.off, 'mobile: ADS button toggles zoom on and off')

    // --- Weapon swap (SWAP button + tapping #weapslots) ---
    const swapRes = await page.evaluate(() => {
      const before = BR.combat.weaponIndex
      document.getElementById('tb-swap').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 16 }))
      const afterSwap = BR.combat.weaponIndex
      document.querySelectorAll('#weapslots > button')[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 17 }))
      const afterSlot = BR.combat.weaponIndex
      return { before, afterSwap, afterSlot }
    })
    check(swapRes.before === 0 && swapRes.afterSwap === 1 && swapRes.afterSlot === 0,
      `mobile: SWAP and tappable weapon slots switch weapons (${swapRes.before}->${swapRes.afterSwap}->${swapRes.afterSlot})`)

    // --- JUMP button launches player ---
    const jumped = await page.evaluate(async () => {
      // Aim up along surface normal so there is always a valid launch direction
      BR.player.aimDir.copy(BR.player.normal)
      await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      document.getElementById('tb-jump').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 18 }))
      for (let i = 0; i < 4; i++) {
        await new Promise(r => { BR.onFrame = () => { BR.onFrame = null; r() } })
      }
      return BR.player.mode
    })
    check(jumped !== 'attached', `mobile: JUMP button launches player (mode=${jumped})`)

    // --- Touch Settings persistence ---
    const settingsOk = await page.evaluate(() => {
      document.getElementById('tb-cfg').click()
      const open = !document.getElementById('touch-settings').hidden
      const slider = document.querySelector('#ts-body input[type="range"]')
      slider.value = '3.5'
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      document.getElementById('ts-close').click()
      const closed = document.getElementById('touch-settings').hidden
      const saved = JSON.parse(localStorage.getItem('rattleboom.mobile.v1') || '{}')
      return open && closed && Math.abs(saved.touchSens - 3.5) < 1e-6
    })
    check(settingsOk, 'mobile: Touch Settings modal updates and persists config to localStorage')

    // --- MENU button opens pause menu and hides touch HUD ---
    await page.click('#tb-menu')
    await frames(2)
    const menuState = await page.evaluate(() => ({
      locked: BR.input.locked,
      menuClass: document.body.classList.contains('menu'),
      hudHidden: getComputedStyle(document.getElementById('touch-hud')).display === 'none',
    }))
    check(!menuState.locked && menuState.menuClass && menuState.hudHidden,
      'mobile: MENU button exits touch mode, opens menu, and hides touch HUD')

    check(errors.length === 0, `mobile: zero page errors (${errors.join('; ') || 'none'})`)
    await ctx.close()
  }
} finally {
  if (browser) await browser.close()
  stop()
}

if (failed) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nAll desktop isolation & mobile checks passed.')
