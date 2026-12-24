// Mobile / touch-only detection and graphics profile.
//
// Desktop browsers (including touchscreen laptops that have a mouse or trackpad)
// evaluate IS_MOBILE === false and never import src/touch.js or change a single
// rendering, input, or layout path.
//
// During development and tuning, `?mobile` forces mobile mode on a desktop
// browser (and `?mobile=0` forces desktop mode on a tablet with a mouse).

function detectMobile() {
  if (typeof window === 'undefined') return { isMobile: false, forced: null }
  const params = new URLSearchParams(location.search)
  if (params.has('mobile')) {
    const v = params.get('mobile')
    const on = v !== '0' && v !== 'false'
    return { isMobile: on, forced: v === '' ? '1' : v }
  }
  const coarseNoHover = !!window.matchMedia?.('(pointer: coarse) and (hover: none)').matches
  const touchNoPointerLock =
    ('ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0) &&
    typeof Element !== 'undefined' &&
    !Element.prototype.requestPointerLock
  return { isMobile: coarseNoHover || touchNoPointerLock, forced: null }
}

const detected = detectMobile()

export const IS_MOBILE = detected.isMobile

/**
 * Copy an explicit `?mobile` dev flag or `?gfx` level (src/gfx.js) across in-app
 * room URL navigations (CREATE ROOM / JOIN / LEAVE / SWITCH). No-op for either
 * one that is absent.
 */
export function preserveParams(url) {
  if (detected.forced !== null) url.searchParams.set('mobile', detected.forced)
  const gfx = new URLSearchParams(location.search).get('gfx')
  if (gfx) url.searchParams.set('gfx', gfx)
  const look = new URLSearchParams(location.search).get('look') // BLOCKS's four, until one is picked (src/hall.js)
  if (look) url.searchParams.set('look', look)
  return url
}

/**
 * Lighter GPU/RAM profile for mobile tile-based GPUs & iOS Safari tab budgets:
 * - Cap pixel ratio at 1.5 (saves ~44% fill-rate vs 2x Retina phones)
 * - Skip 4x MSAA on the FP16 bloom FBO (saves VRAM + tile resolve bandwidth)
 * - Bake DEEP/TORUS's procedural nebula cubemap at 256 per face (~4x faster)
 */
export const MOBILE_GRAPHICS = {
  dprCap: 1.5,
  bloomSamples: 0,
  nebulaSize: 256,
}
