// Mobile touch + gyro controller, HUD overlay, and mobile-only styling.
//
// Loaded ONLY via dynamic import() when IS_MOBILE is true (src/mobile.js).
// Desktop browsers never fetch, parse, or execute this file.
//
// Everything translates into the existing Input contract (`input.locked`,
// `input.dx`, `input.dy`, `input.keys`, `input.firing`, `input.pulledAt`,
// `input.ads`, `input.onJump`, `input.onWeapon`, `input.onCycleWeapon`,
// `input.onClass`), leaving gameplay simulation untouched.

const STORAGE_KEY = 'rattleboom.mobile.v1'

export const MOBILE_DEFAULTS = {
  touchSens: 2.6,       // multiplier on CSS px -> input.dx/dy (tuned against CFG.mouseSens)
  touchAccel: 0.45,     // gentle velocity boost for fast 180 flicks (0 = linear)
  adsTouchMult: 0.72,   // extra sensitivity damping while zoomed (on top of main.js magnification)
  gyroSens: 1.0,        // gyro angular rate multiplier when enabled
  gyroInvert: false,    // invert gyro axes if preferred
  stickRadius: 54,      // virtual thumbstick travel radius in CSS px
  stickDeadzone: 0.16,  // fraction of radius ignored as neutral
  stickRunAt: 0.52,     // fraction of radius where walk (Shift) switches to run
  buttonScale: 1.0,     // 0.8 .. 1.3 scale on right-hand action buttons
  rollButtons: false,   // optional Q/E manual roll buttons (camera auto-levels without them)
}

function loadMobileCfg() {
  const cfg = { ...MOBILE_DEFAULTS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return cfg
    const parsed = JSON.parse(raw)
    for (const k of Object.keys(MOBILE_DEFAULTS)) {
      if (typeof parsed[k] === typeof MOBILE_DEFAULTS[k]) cfg[k] = parsed[k]
    }
  } catch {}
  return cfg
}

function saveMobileCfg(cfg) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)) } catch {}
}

// 8-way sector threshold: sin(22.5 deg) so cardinal and diagonal zones are equal
const OCT = Math.sin(Math.PI / 8)
const MOVE_CODES = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']

const MOBILE_CSS = /* css */ `
body.mobile {
  height: 100dvh;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  overscroll-behavior: none;
}
body.mobile canvas {
  touch-action: none;
}
body.mobile #keyhint { display: none !important; }

/* Reposition vitals to top-left so bottom-left stays open for the thumbstick. */
body.mobile #vitals {
  left: max(12px, env(safe-area-inset-left));
  top: max(10px, env(safe-area-inset-top));
  bottom: auto;
  width: 172px;
  z-index: 6;
}
body.mobile #vitals .cap { font-size: 9px; margin-bottom: 2px; }
body.mobile #hpbar { height: 9px; }
body.mobile #weapwrap { margin-top: 5px; }
body.mobile #weapslots { pointer-events: auto; gap: 4px; }
body.mobile #weapslots button {
  height: 26px; padding: 0 7px; font-size: 10px; cursor: pointer;
  touch-action: manipulation;
}
body.mobile #weapslots button.held { font-size: 12px; }
body.mobile #weapslots kbd { display: none; }
body.mobile #nextcls {
  left: 0; top: calc(100% + 6px); height: 22px; font-size: 9px; padding: 0 7px;
}
body.mobile #clock {
  top: max(8px, env(safe-area-inset-top));
  font-size: 15px;
}
body.mobile #feed {
  top: calc(max(10px, env(safe-area-inset-top)) + 44px);
  right: max(12px, env(safe-area-inset-right));
  font-size: 11px;
  max-width: 44vw;
}
body.mobile #banner { font-size: 12px; }
body.mobile #down { z-index: 8; }
body.mobile #downcls { pointer-events: auto; gap: 8px; }
body.mobile #downcls button {
  pointer-events: auto; cursor: pointer; padding: 7px 11px;
  touch-action: manipulation;
}
body.mobile #board { z-index: 12; }
body.mobile #gate,
body.mobile #intermission,
body.mobile #dropin { z-index: 20; }
body.mobile #tune { z-index: 25; touch-action: pan-y; max-height: calc(100dvh - 32px); }

/* Make menus, loadout, and intermission comfortably scrollable on short landscape phones. */
body.mobile #gate,
body.mobile #intermission {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  align-items: flex-start;
  padding:
    max(12px, env(safe-area-inset-top))
    max(14px, env(safe-area-inset-right))
    max(16px, env(safe-area-inset-bottom))
    max(14px, env(safe-area-inset-left));
}
body.mobile #gate .sheet,
body.mobile #intermission .isheet {
  margin-block: auto;
}
body.mobile #loadout .cards {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 560px) {
  body.mobile #loadout .cards { grid-template-columns: 1fr; }
}
body.mobile #loadout .card kbd,
body.mobile #intermission #immaps button kbd { display: none; }

/* --- Touch HUD overlay (shown only during active play) --- */
#touch-hud {
  position: fixed; inset: 0; z-index: 4;
  pointer-events: none;
  touch-action: none;
  --bscale: 1;
}
body.mobile.down #touch-move-zone,
body.mobile.down #touch-look-zone,
body.mobile.down #touch-actions,
body.mobile.down #touch-roll {
  pointer-events: none;
  opacity: 0.3;
}
body.mobile.down #touch-actions .tbtn,
body.mobile.down #touch-roll .tbtn {
  pointer-events: none;
}
body.menu #touch-hud,
body.intermission #touch-hud,
body.dropin #touch-hud,
body.mobile:not(.started) #touch-hud {
  display: none;
}

/* Left floating thumbstick zone & right look-swipe zone */
#touch-move-zone {
  position: absolute; left: 0; top: 56px; bottom: 0; width: 45%;
  pointer-events: auto; touch-action: none;
}
#touch-look-zone {
  position: absolute; right: 0; top: 56px; bottom: 0; width: 55%;
  pointer-events: auto; touch-action: none;
}

/* Subtle idle stick hint in bottom-left; snaps to finger on touch */
#touch-stick {
  position: absolute;
  left: calc(max(24px, env(safe-area-inset-left)) + 68px);
  bottom: calc(max(22px, env(safe-area-inset-bottom)) + 68px);
  width: 116px; height: 116px;
  margin-left: -58px; margin-bottom: -58px;
  border-radius: 50%;
  border: 1.5px solid rgba(47, 216, 255, 0.24);
  background: radial-gradient(circle, rgba(10, 18, 30, 0.28), rgba(10, 18, 30, 0.08));
  pointer-events: none;
  opacity: 0.55;
  transition: opacity 0.12s ease-out;
}
#touch-stick.active {
  opacity: 1;
  border-color: rgba(47, 216, 255, 0.65);
  box-shadow: 0 0 18px rgba(47, 216, 255, 0.18), inset 0 0 14px rgba(47, 216, 255, 0.12);
  transition: none;
}
#touch-stick .nub {
  position: absolute; left: 50%; top: 50%;
  width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%;
  border: 1.5px solid rgba(232, 238, 246, 0.55);
  background: radial-gradient(circle at 35% 35%, rgba(232, 238, 246, 0.42), rgba(47, 216, 255, 0.18));
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
  will-change: transform;
}
#touch-stick.run .nub {
  border-color: #2fd8ff;
  background: radial-gradient(circle at 35% 35%, rgba(160, 240, 255, 0.68), rgba(47, 216, 255, 0.34));
  box-shadow: 0 0 14px rgba(47, 216, 255, 0.5);
}

/* Right-hand action buttons */
#touch-actions {
  position: absolute;
  right: max(16px, env(safe-area-inset-right));
  bottom: max(16px, env(safe-area-inset-bottom));
  width: 210px; height: 185px;
  pointer-events: none;
  transform-origin: bottom right;
  transform: scale(var(--bscale));
}
.tbtn {
  position: absolute;
  display: grid; place-items: center;
  border-radius: 50%;
  border: 1.5px solid rgba(160, 196, 232, 0.38);
  background: rgba(8, 14, 24, 0.58);
  color: var(--ink);
  font: 700 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  pointer-events: auto;
  touch-action: none;
  padding: 0;
  cursor: pointer;
  transition: transform 0.06s ease-out, border-color 0.1s, background-color 0.1s, box-shadow 0.1s;
}
.tbtn svg { width: 42%; height: 42%; display: block; pointer-events: none; }
.tbtn span { pointer-events: none; }

/* Primary FIRE: large, amber-ringed, supports drag-to-aim while held */
#tb-fire {
  right: 10px; bottom: 18px; width: 78px; height: 78px;
  border-width: 2px;
  border-color: rgba(255, 179, 71, 0.72);
  background: radial-gradient(circle, rgba(255, 179, 71, 0.24), rgba(14, 18, 28, 0.68));
  color: #ffe0b0;
  font-size: 11px;
  box-shadow: 0 0 18px rgba(255, 179, 71, 0.2);
}
#tb-fire.on {
  transform: scale(0.94);
  border-color: #ff6b4a;
  background: radial-gradient(circle, rgba(255, 110, 74, 0.58), rgba(255, 164, 46, 0.28));
  color: #fff;
  box-shadow: 0 0 24px rgba(255, 92, 64, 0.65);
}

/* JUMP: above-left of fire; lights cyan when crosshair has a landing target */
#tb-jump {
  right: 88px; bottom: 92px; width: 58px; height: 58px;
  border-color: rgba(47, 216, 255, 0.45);
  color: #bdeeff;
}
#tb-jump.ready {
  border-color: #2fd8ff;
  background: radial-gradient(circle, rgba(47, 216, 255, 0.26), rgba(8, 16, 28, 0.68));
  box-shadow: 0 0 16px rgba(47, 216, 255, 0.35);
}
#tb-jump.void {
  border-color: rgba(255, 84, 120, 0.75);
  color: #ffb0c0;
}
#tb-jump.on {
  transform: scale(0.92);
  background: rgba(47, 216, 255, 0.42);
  color: #05070c;
  text-shadow: none;
}

/* ADS / ZOOM toggle: left of fire */
#tb-ads {
  right: 102px; bottom: 20px; width: 52px; height: 52px;
  font-size: 10px;
}
#tb-ads.on {
  border-color: var(--accent);
  background: rgba(255, 179, 71, 0.34);
  color: #fff2d6;
  box-shadow: 0 0 16px rgba(255, 179, 71, 0.45);
}

/* SWAP weapon: above fire */
#tb-swap {
  right: 16px; bottom: 112px; width: 46px; height: 46px;
  font-size: 9px; letter-spacing: 0.08em;
}
#tb-swap.on {
  transform: scale(0.92);
  border-color: var(--accent);
  background: rgba(255, 179, 71, 0.3);
}

/* Optional manual Q/E roll pills */
#touch-roll {
  position: absolute;
  left: 50%; bottom: max(12px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  display: flex; gap: 18px;
  pointer-events: none;
}
#touch-roll[hidden] { display: none; }
#touch-roll .tbtn {
  position: static; width: 44px; height: 34px; border-radius: 17px;
  font-size: 13px;
}
#touch-roll .tbtn.on {
  border-color: #2fd8ff;
  background: rgba(47, 216, 255, 0.34);
}

/* Top-right utility strip: GYRO, SCORES, SETTINGS, optional TUNE, MENU */
#touch-bar {
  position: absolute;
  right: max(10px, env(safe-area-inset-right));
  top: max(8px, env(safe-area-inset-top));
  display: flex; gap: 6px; align-items: center;
  pointer-events: auto;
}
#touch-bar button {
  height: 30px; padding: 0 10px;
  border-radius: 3px;
  border: 1px solid rgba(42, 64, 96, 0.85);
  background: rgba(8, 14, 24, 0.72);
  color: var(--dim);
  font: 600 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  touch-action: manipulation;
  cursor: pointer;
}
#touch-bar button.on {
  border-color: #2fd8ff;
  color: #2fd8ff;
  background: rgba(16, 36, 54, 0.85);
  box-shadow: 0 0 10px rgba(47, 216, 255, 0.25);
}
#touch-bar button.menu-btn {
  color: var(--ink);
  border-color: rgba(126, 141, 160, 0.55);
}

/* Dismissible landscape hint in portrait while playing */
#touch-rotate {
  position: fixed;
  left: 50%; top: calc(max(10px, env(safe-area-inset-top)) + 44px);
  transform: translateX(-50%);
  z-index: 9;
  display: none; align-items: center; gap: 10px;
  padding: 7px 12px; border-radius: 4px;
  border: 1px solid rgba(255, 179, 71, 0.55);
  background: rgba(8, 14, 24, 0.9);
  color: var(--accent);
  font: 600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.14em; text-transform: uppercase;
  white-space: nowrap;
  pointer-events: auto;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.5);
}
#touch-rotate button {
  border: 0; background: none; color: var(--dim);
  font: inherit; font-size: 13px; padding: 0 2px; cursor: pointer;
}
@media (orientation: portrait) {
  body.mobile.started:not(.menu):not(.intermission):not(.dropin):not(.portrait-ok) #touch-rotate {
    display: flex;
  }
}

/* Mobile-only Touch Settings modal sheet */
#touch-settings {
  position: fixed; inset: 0; z-index: 30;
  display: grid; place-items: center;
  padding: max(12px, env(safe-area-inset-top)) 14px max(12px, env(safe-area-inset-bottom));
  background: rgba(5, 7, 12, 0.72);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  touch-action: pan-y;
}
#touch-settings[hidden] { display: none; }
#touch-settings .ts-card {
  width: min(360px, 100%); max-height: 88dvh; overflow-y: auto;
  padding: 16px 18px; border-radius: 4px;
  background: rgba(10, 16, 26, 0.96);
  border: 1px solid #24364c;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.6);
}
#touch-settings h3 {
  margin: 0 0 10px; font-family: 'Tektur', ui-monospace, monospace;
  font-size: 16px; letter-spacing: 0.14em; color: var(--accent);
}
#touch-settings .ts-row {
  display: grid; gap: 4px; margin-bottom: 10px;
}
#touch-settings .ts-head {
  display: flex; justify-content: space-between; font-size: 11px;
  letter-spacing: 0.1em; color: var(--dim); text-transform: uppercase;
}
#touch-settings .ts-head b { color: var(--ink); font-weight: 600; }
#touch-settings input[type="range"] {
  width: 100%; accent-color: var(--accent); margin: 0;
}
#touch-settings .ts-check {
  display: flex; justify-content: space-between; align-items: center;
  padding: 6px 0; font-size: 11px; letter-spacing: 0.1em;
  color: var(--ink); text-transform: uppercase; cursor: pointer;
}
#touch-settings .ts-check input { width: 18px; height: 18px; accent-color: #2fd8ff; }
#touch-settings .ts-acts {
  display: flex; justify-content: space-between; gap: 10px; margin-top: 12px;
}
#touch-settings .ts-acts button {
  flex: 1; height: 34px; border-radius: 3px; font: inherit;
  letter-spacing: 0.14em; text-transform: uppercase; cursor: pointer;
  border: 1px solid #2a4060; background: #0e192a; color: var(--dim);
}
#touch-settings .ts-acts button.primary {
  background: var(--accent); border-color: var(--accent); color: #05070c; font-weight: 700;
}
`

/**
 * Install the mobile touch & gyro controller, HUD overlay, and mobile CSS.
 * Returns a controller handle used by main.js hooks.
 */
export function installTouch({
  input,
  canvas,
  reticle,
  weapSlots,
  downPill,
  downHint,
  board,
  onSelectClass,
  onOpenMenu,
  onToggleTune,
  hasTune,
  roundOver,
  isInGame,
  isDown,
}) {
  const cfg = loadMobileCfg()

  // --- 1. Viewport, body class, and scoped mobile styles ---
  document.body.classList.add('mobile')
  const vp = document.querySelector('meta[name="viewport"]')
  if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')

  const style = document.createElement('style')
  style.id = 'mobile-style'
  style.textContent = MOBILE_CSS
  document.head.append(style)

  // Block iOS Safari pinch/double-tap gesture zoom & long-press callout on the game canvas
  const stopGesture = e => { if (input.locked && !roundOver()) e.preventDefault() }
  document.addEventListener('gesturestart', stopGesture, { passive: false })
  document.addEventListener('gesturechange', stopGesture, { passive: false })
  canvas.addEventListener('contextmenu', e => e.preventDefault())

  // --- 2. Update desktop-centric text labels to touch wording ---
  const dropGo = document.querySelector('#dropin .digo')
  const dropSmall = document.querySelector('#dropin small')
  if (dropGo) dropGo.textContent = 'TAP TO PLAY'
  if (dropSmall) dropSmall.textContent = 'TAP ANYWHERE TO DROP IN'
  const imMenu = document.getElementById('immenu')
  const imSkip = document.getElementById('imskip')
  if (imMenu) imMenu.textContent = 'MENU'
  if (imSkip) imSkip.textContent = 'START NOW'

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v
      else if (k === 'hidden') node.hidden = !!v
      else node.setAttribute(k, v)
    }
    for (const kid of kids) {
      if (kid != null) node.append(kid)
    }
    return node
  }

  const controlsGroups = document.querySelector('#controls .groups')
  if (controlsGroups) {
    const sections = [
      ['movement', [['LEFT', 'MOVE / THRUST'], ['JUMP', 'LAUNCH']]],
      ['combat', [['RIGHT', 'SWIPE AIM'], ['FIRE', 'HOLD + DRAG AIM'], ['ADS', 'TOGGLE ZOOM'], ['SWAP', 'SWITCH WEAPON']]],
      ['options', [['GYRO', 'MOTION AIM'], ['TOUCH', 'SENSITIVITY'], ['MENU', 'ROOM / PAUSE']]],
    ]
    controlsGroups.replaceChildren(...sections.map(([title, rows]) => {
      const dl = el('dl')
      for (const [k, desc] of rows) {
        dl.append(el('dt', {}, el('kbd', {}, k)), el('dd', {}, desc))
      }
      return el('section', {}, el('h3', {}, title), dl)
    }))
  }

  // --- 3. Build Touch HUD DOM ---
  // `testid` is the name a test finds it by; `toggle` buttons carry aria-pressed (lit()).
  const tbtn = (id, label, aria, testid, toggle = false) =>
    el('button', { type: 'button', class: 'tbtn', id, 'data-testid': testid, 'aria-label': aria, ...(toggle ? { 'aria-pressed': 'false' } : {}) }, el('span', {}, label))
  const barBtn = (id, label, testid, cls, toggle = false) =>
    el('button', { type: 'button', id, 'data-testid': testid, ...(cls ? { class: cls } : {}), ...(toggle ? { 'aria-pressed': 'false' } : {}) }, label)
  const lit = (btn, on) => {
    btn.classList.toggle('on', on)
    btn.setAttribute('aria-pressed', on)
  }

  const hud = el('div', { id: 'touch-hud' },
    el('div', { id: 'touch-move-zone', 'data-testid': 'touch-move-zone', 'aria-hidden': 'true' },
      el('div', { id: 'touch-stick' }, el('div', { class: 'nub' }))
    ),
    el('div', { id: 'touch-look-zone', 'data-testid': 'touch-look-zone', 'aria-hidden': 'true' }),
    el('div', { id: 'touch-actions' },
      tbtn('tb-fire', 'FIRE', 'Fire', 'touch-fire'),
      tbtn('tb-jump', 'JUMP', 'Jump', 'touch-jump'),
      tbtn('tb-ads', 'ADS', 'ADS, zoom', 'touch-ads', true),
      tbtn('tb-swap', 'SWAP', 'Swap weapon', 'touch-swap')
    ),
    el('div', { id: 'touch-roll', hidden: true },
      tbtn('tb-roll-l', '↺', 'Roll left', 'touch-roll-left'),
      tbtn('tb-roll-r', '↻', 'Roll right', 'touch-roll-right')
    ),
    el('div', { id: 'touch-bar' },
      barBtn('tb-gyro', 'GYRO', 'touch-gyro', null, true),
      barBtn('tb-scores', 'SCORES', 'touch-scores', null, true),
      barBtn('tb-cfg', 'TOUCH', 'touch-settings'),
      hasTune ? barBtn('tb-tune', 'TUNE', 'touch-tune') : null,
      barBtn('tb-menu', 'MENU', 'touch-menu', 'menu-btn')
    )
  )
  document.body.append(hud)

  const dismissRotate = el('button', { type: 'button', 'data-testid': 'touch-rotate-dismiss', 'aria-label': 'Dismiss' }, '×')
  dismissRotate.addEventListener('click', () => document.body.classList.add('portrait-ok'))
  const rotateBanner = el('div', { id: 'touch-rotate' }, el('span', {}, 'ROTATE FOR LANDSCAPE'), dismissRotate)
  document.body.append(rotateBanner)

  // --- 4. Touch Settings modal (accessible mid-match or from in-game menu) ---
  const settingsModal = el('div', { id: 'touch-settings', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'TOUCH CONTROLS', hidden: true },
    el('div', { class: 'ts-card' },
      el('h3', {}, 'TOUCH CONTROLS'),
      el('div', { id: 'ts-body' }),
      el('div', { class: 'ts-acts' },
        barBtn('ts-reset', 'RESET', 'touch-settings-reset'),
        barBtn('ts-close', 'DONE', 'touch-settings-done', 'primary')
      )
    )
  )
  document.body.append(settingsModal)

  // Also add a "touch" button to the menu footer links so players can tune from lobby/pause menu
  for (const line of document.querySelectorAll('.aboutline')) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.dataset.testid = `${line.closest('#ingame') ? 'pause-' : ''}touch-settings-open`
    btn.textContent = 'touch'
    btn.addEventListener('click', () => openSettings())
    line.prepend(btn)
  }

  const moveZone = hud.querySelector('#touch-move-zone')
  const lookZone = hud.querySelector('#touch-look-zone')
  const stickEl = hud.querySelector('#touch-stick')
  const nubEl = stickEl.querySelector('.nub')
  const fireBtn = hud.querySelector('#tb-fire')
  const jumpBtn = hud.querySelector('#tb-jump')
  const adsBtn = hud.querySelector('#tb-ads')
  const swapBtn = hud.querySelector('#tb-swap')
  const rollWrap = hud.querySelector('#touch-roll')
  const rollLBtn = hud.querySelector('#tb-roll-l')
  const rollRBtn = hud.querySelector('#tb-roll-r')
  const gyroBtn = hud.querySelector('#tb-gyro')
  const scoresBtn = hud.querySelector('#tb-scores')
  const cfgBtn = hud.querySelector('#tb-cfg')
  const tuneBtn = hud.querySelector('#tb-tune')
  const menuBtn = hud.querySelector('#tb-menu')

  function applyLayoutCfg() {
    hud.style.setProperty('--bscale', String(cfg.buttonScale))
    const d = Math.round(cfg.stickRadius * 2 + 8)
    stickEl.style.width = `${d}px`
    stickEl.style.height = `${d}px`
    stickEl.style.marginLeft = `${-d / 2}px`
    stickEl.style.marginBottom = `${-d / 2}px`
    rollWrap.hidden = !cfg.rollButtons
  }
  applyLayoutCfg()

  // --- 5. Pointer-tracked controls state ---
  let stickId = null, stickOriginX = 0, stickOriginY = 0
  let lookId = null, lookLastX = 0, lookLastY = 0, lookLastT = 0
  let fireId = null, fireLastX = 0, fireLastY = 0, fireLastT = 0
  let rollLId = null, rollRId = null
  let scoresOpen = false
  let settingsOpen = false

  function capture(el, id) {
    try { el.setPointerCapture(id) } catch {}
  }

  function clearMoveKeys() {
    for (const k of MOVE_CODES) input.keys.delete(k)
  }

  function releaseStick() {
    stickId = null
    clearMoveKeys()
    stickEl.classList.remove('active', 'run')
    stickEl.style.left = ''
    stickEl.style.top = ''
    stickEl.style.bottom = ''
    nubEl.style.transform = 'translate3d(0,0,0)'
  }

  function releaseFire() {
    fireId = null
    input.firing = false
    fireBtn.classList.remove('on')
  }

  function releaseLook() {
    lookId = null
  }

  function releaseRoll() {
    rollLId = null
    rollRId = null
    input.keys.delete('KeyQ')
    input.keys.delete('KeyE')
    rollLBtn.classList.remove('on')
    rollRBtn.classList.remove('on')
  }

  function clearAds() {
    input.ads = false
    lit(adsBtn, false)
  }

  function releaseAllTouches() {
    releaseStick()
    releaseLook()
    releaseFire()
    releaseRoll()
    jumpBtn.classList.remove('on')
    swapBtn.classList.remove('on')
  }

  function applyLookDelta(rawDx, rawDy, dtMs) {
    if (!input.locked || !isInGame() || settingsOpen) return
    if (Math.abs(rawDx) > 260 || Math.abs(rawDy) > 260) return
    const dist = Math.hypot(rawDx, rawDy)
    if (dist < 1e-4) return
    // Gentle speed acceleration so small drags stay pinpoint while fast swipes turn 180 deg.
    const speed = dist / Math.max(8, Math.min(80, dtMs || 16)) // px/ms
    const accel = 1 + cfg.touchAccel * Math.min(2.2, speed * 1.15)
    const adsMult = input.ads ? cfg.adsTouchMult : 1
    const scale = cfg.touchSens * accel * adsMult
    input.dx += rawDx * scale
    input.dy += rawDy * scale
  }

  // --- Left floating virtual thumbstick ---
  function updateStick(clientX, clientY) {
    const r = cfg.stickRadius
    const dx = clientX - stickOriginX
    const dy = clientY - stickOriginY
    const d = Math.hypot(dx, dy)
    const clamped = Math.min(d, r)
    const nx = d > 1e-4 ? (dx / d) * clamped : 0
    const ny = d > 1e-4 ? (dy / d) * clamped : 0
    nubEl.style.transform = `translate3d(${nx.toFixed(1)}px,${ny.toFixed(1)}px,0)`

    const frac = clamped / r
    clearMoveKeys()
    if (frac < cfg.stickDeadzone) {
      stickEl.classList.remove('run')
      return
    }
    const ux = dx / d
    const uy = dy / d
    if (uy < -OCT) input.keys.add('KeyW')
    if (uy > OCT)  input.keys.add('KeyS')
    if (ux < -OCT) input.keys.add('KeyA')
    if (ux > OCT)  input.keys.add('KeyD')

    const run = frac >= cfg.stickRunAt
    if (!run) input.keys.add('ShiftLeft')
    stickEl.classList.toggle('run', run)
  }

  moveZone.addEventListener('pointerdown', e => {
    if (stickId !== null || !input.locked || settingsOpen) return
    e.preventDefault()
    stickId = e.pointerId
    capture(moveZone, e.pointerId)
    const rect = moveZone.getBoundingClientRect()
    const pad = cfg.stickRadius + 10
    const lx = Math.max(pad, Math.min(rect.width - pad, e.clientX - rect.left))
    const ly = Math.max(pad, Math.min(rect.height - pad, e.clientY - rect.top))
    stickOriginX = rect.left + lx
    stickOriginY = rect.top + ly
    stickEl.style.left = `${lx}px`
    stickEl.style.top = `${ly}px`
    stickEl.style.bottom = 'auto'
    stickEl.classList.add('active')
    updateStick(e.clientX, e.clientY)
  })
  moveZone.addEventListener('pointermove', e => {
    if (e.pointerId !== stickId) return
    e.preventDefault()
    updateStick(e.clientX, e.clientY)
  })
  const onStickEnd = e => { if (e.pointerId === stickId) releaseStick() }
  moveZone.addEventListener('pointerup', onStickEnd)
  moveZone.addEventListener('pointercancel', onStickEnd)

  // --- Right drag-to-aim look zone ---
  lookZone.addEventListener('pointerdown', e => {
    if (lookId !== null || !input.locked || settingsOpen) return
    e.preventDefault()
    lookId = e.pointerId
    lookLastX = e.clientX
    lookLastY = e.clientY
    lookLastT = e.timeStamp || performance.now()
    capture(lookZone, e.pointerId)
  })
  lookZone.addEventListener('pointermove', e => {
    if (e.pointerId !== lookId) return
    e.preventDefault()
    const now = e.timeStamp || performance.now()
    applyLookDelta(e.clientX - lookLastX, e.clientY - lookLastY, now - lookLastT)
    lookLastX = e.clientX
    lookLastY = e.clientY
    lookLastT = now
  })
  const onLookEnd = e => { if (e.pointerId === lookId) releaseLook() }
  lookZone.addEventListener('pointerup', onLookEnd)
  lookZone.addEventListener('pointercancel', onLookEnd)

  // --- Primary FIRE button (hold to fire + drag to aim simultaneously!) ---
  fireBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen) return
    fireId = e.pointerId
    fireLastX = e.clientX
    fireLastY = e.clientY
    fireLastT = e.timeStamp || performance.now()
    capture(fireBtn, e.pointerId)
    input.firing = true
    input.pulledAt = performance.now()
    fireBtn.classList.add('on')
  })
  fireBtn.addEventListener('pointermove', e => {
    if (e.pointerId !== fireId) return
    e.preventDefault()
    const now = e.timeStamp || performance.now()
    applyLookDelta(e.clientX - fireLastX, e.clientY - fireLastY, now - fireLastT)
    fireLastX = e.clientX
    fireLastY = e.clientY
    fireLastT = now
  })
  const onFireEnd = e => { if (e.pointerId === fireId) releaseFire() }
  fireBtn.addEventListener('pointerup', onFireEnd)
  fireBtn.addEventListener('pointercancel', onFireEnd)

  // --- JUMP button ---
  jumpBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen) return
    jumpBtn.classList.add('on')
    input.onJump()
  })
  const onJumpEnd = () => jumpBtn.classList.remove('on')
  jumpBtn.addEventListener('pointerup', onJumpEnd)
  jumpBtn.addEventListener('pointercancel', onJumpEnd)

  // --- ADS / ZOOM toggle ---
  adsBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen || isDown()) return
    input.ads = !input.ads
    lit(adsBtn, input.ads)
  })

  // --- SWAP weapon button + direct tap on #weapslots ---
  swapBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen) return
    swapBtn.classList.add('on')
    input.onCycleWeapon(1)
  })
  const onSwapEnd = () => swapBtn.classList.remove('on')
  swapBtn.addEventListener('pointerup', onSwapEnd)
  swapBtn.addEventListener('pointercancel', onSwapEnd)

  weapSlots.forEach((slot, i) => {
    slot.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      if (!input.locked || settingsOpen) return
      input.onWeapon(i)
    })
  })

  // --- Death screen tappable class pills ---
  for (const pill of downPill) {
    pill.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      if (pill.dataset.k) onSelectClass(pill.dataset.k)
    })
  }

  // --- Optional Q / E manual roll buttons ---
  rollLBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen) return
    rollLId = e.pointerId
    capture(rollLBtn, e.pointerId)
    input.keys.add('KeyQ')
    rollLBtn.classList.add('on')
  })
  const endRollL = e => {
    if (e.pointerId !== rollLId) return
    rollLId = null
    input.keys.delete('KeyQ')
    rollLBtn.classList.remove('on')
  }
  rollLBtn.addEventListener('pointerup', endRollL)
  rollLBtn.addEventListener('pointercancel', endRollL)

  rollRBtn.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    if (!input.locked || settingsOpen) return
    rollRId = e.pointerId
    capture(rollRBtn, e.pointerId)
    input.keys.add('KeyE')
    rollRBtn.classList.add('on')
  })
  const endRollR = e => {
    if (e.pointerId !== rollRId) return
    rollRId = null
    input.keys.delete('KeyE')
    rollRBtn.classList.remove('on')
  }
  rollRBtn.addEventListener('pointerup', endRollR)
  rollRBtn.addEventListener('pointercancel', endRollR)

  // --- 6. Gyroscope aiming (gimbal-lock-free DeviceMotion rotationRate) ---
  let gyroOn = false
  let gyroLastT = 0

  function screenAngle() {
    const a = screen.orientation?.angle ?? window.orientation ?? 0
    return ((a % 360) + 360) % 360
  }

  function onDeviceMotion(e) {
    if (!gyroOn || !input.locked || !isInGame() || settingsOpen) {
      gyroLastT = 0
      return
    }
    const rr = e.rotationRate
    if (!rr || (rr.alpha == null && rr.beta == null && rr.gamma == null)) return
    const now = performance.now()
    const dt = gyroLastT ? Math.min(0.05, Math.max(0, (now - gyroLastT) / 1000)) : 0
    gyroLastT = now
    if (dt <= 0) return

    const beta = rr.beta || 0   // deg/s around device X (short edge)
    const gamma = rr.gamma || 0 // deg/s around device Y (long edge)
    const ang = screenAngle()
    let yawRate, pitchRate
    if (ang === 90) {
      // Landscape-left (device rotated CCW): +beta tilts nose up? Actually:
      // around screen vertical (yaw) is device X (beta); around screen horizontal (pitch) is device Y (gamma).
      yawRate = -beta
      pitchRate = gamma
    } else if (ang === 270) {
      yawRate = beta
      pitchRate = -gamma
    } else if (ang === 180) {
      yawRate = -gamma
      pitchRate = -beta
    } else {
      // Portrait
      yawRate = gamma
      pitchRate = beta
    }

    const sign = cfg.gyroInvert ? -1 : 1
    // Convert deg/s -> radians -> input pixel units (~CFG.mouseSens = 0.0022 rad/px -> ~454 px/rad)
    const degToInput = (Math.PI / 180) / 0.0022 * cfg.gyroSens * (input.ads ? cfg.adsTouchMult : 1)
    const dx = -yawRate * dt * degToInput * sign
    const dy = -pitchRate * dt * degToInput * sign
    if (Math.abs(dx) < 200 && Math.abs(dy) < 200) {
      input.dx += dx
      input.dy += dy
    }
  }

  async function toggleGyro() {
    if (gyroOn) {
      gyroOn = false
      gyroLastT = 0
      window.removeEventListener('devicemotion', onDeviceMotion)
      lit(gyroBtn, false)
      return
    }
    if (typeof DeviceMotionEvent === 'undefined') return
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        const res = await DeviceMotionEvent.requestPermission()
        if (res !== 'granted') return
      } catch {
        return
      }
    }
    gyroOn = true
    gyroLastT = 0
    window.addEventListener('devicemotion', onDeviceMotion)
    lit(gyroBtn, true)
  }

  gyroBtn.addEventListener('click', e => {
    e.stopPropagation()
    toggleGyro()
  })

  // --- 7. Top-right utility buttons (Scores, Touch Settings, Tune, Menu) ---
  function setScores(on) {
    scoresOpen = on
    board?.classList.toggle('on', on)
    lit(scoresBtn, on)
  }

  scoresBtn.addEventListener('click', e => {
    e.stopPropagation()
    setScores(!scoresOpen)
  })

  function openSettings() {
    settingsOpen = true
    releaseAllTouches()
    settingsModal.hidden = false
  }
  function closeSettings() {
    settingsOpen = false
    settingsModal.hidden = true
  }
  cfgBtn.addEventListener('click', e => {
    e.stopPropagation()
    openSettings()
  })
  settingsModal.addEventListener('click', e => {
    if (e.target === settingsModal) closeSettings()
  })
  settingsModal.querySelector('#ts-close').addEventListener('click', closeSettings)

  if (tuneBtn) {
    tuneBtn.addEventListener('click', e => {
      e.stopPropagation()
      releaseAllTouches()
      onToggleTune?.()
    })
    const tuneHead = document.querySelector('#tune h2')
    if (tuneHead) {
      const closeTune = document.createElement('button')
      closeTune.type = 'button'
      closeTune.textContent = '×'
      closeTune.setAttribute('aria-label', 'Close tuner')
      closeTune.dataset.testid = 'touch-tune-close'
      Object.assign(closeTune.style, {
        float: 'right', border: '1px solid #2a4060', background: '#0e192a',
        color: '#e8eef6', borderRadius: '3px', padding: '0 7px', cursor: 'pointer',
      })
      closeTune.addEventListener('click', () => onToggleTune?.())
      tuneHead.append(closeTune)
    }
  }

  menuBtn.addEventListener('click', e => {
    e.stopPropagation()
    exit()
    onOpenMenu?.()
  })

  // --- 8. Populate Touch Settings sliders ---
  const SLIDERS = [
    ['touchSens',     'Look Sensitivity', 0.8, 6.0, 0.1],
    ['touchAccel',    'Swipe Acceleration', 0, 1.5, 0.05],
    ['adsTouchMult',  'ADS Sensitivity',  0.25, 1.5, 0.05],
    ['gyroSens',      'Gyro Sensitivity', 0.2, 3.0, 0.1],
    ['stickDeadzone', 'Stick Deadzone',   0.05, 0.35, 0.01],
    ['buttonScale',   'Button Size',      0.8, 1.3, 0.05],
  ]
  const tsBody = settingsModal.querySelector('#ts-body')
  const controlsRef = []

  function buildSettingsUi() {
    tsBody.replaceChildren()
    controlsRef.length = 0
    for (const [key, label, min, max, step] of SLIDERS) {
      const row = document.createElement('div')
      row.className = 'ts-row'
      const head = document.createElement('div')
      head.className = 'ts-head'
      const name = document.createElement('span')
      name.textContent = label
      const val = document.createElement('b')
      val.textContent = Number(cfg[key]).toFixed(step < 0.05 ? 2 : step < 0.1 ? 2 : 1)
      head.append(name, val)
      const range = document.createElement('input')
      Object.assign(range, { type: 'range', min, max, step, value: cfg[key] })
      range.dataset.testid = `touch-settings-${key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`
      range.setAttribute('aria-label', label)
      range.addEventListener('input', () => {
        cfg[key] = parseFloat(range.value)
        val.textContent = cfg[key].toFixed(step < 0.05 ? 2 : step < 0.1 ? 2 : 1)
        applyLayoutCfg()
        saveMobileCfg(cfg)
      })
      row.append(head, range)
      tsBody.append(row)
      controlsRef.push(() => {
        range.value = cfg[key]
        val.textContent = cfg[key].toFixed(step < 0.05 ? 2 : step < 0.1 ? 2 : 1)
      })
    }

    const checks = [
      ['gyroInvert',  'Invert Gyro Axes'],
      ['rollButtons', 'Show Roll Buttons (↺ / ↻)'],
    ]
    for (const [key, label] of checks) {
      const row = document.createElement('label')
      row.className = 'ts-check'
      const span = document.createElement('span')
      span.textContent = label
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.dataset.testid = `touch-settings-${key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`
      box.checked = !!cfg[key]
      box.addEventListener('change', () => {
        cfg[key] = box.checked
        applyLayoutCfg()
        saveMobileCfg(cfg)
      })
      row.append(span, box)
      tsBody.append(row)
      controlsRef.push(() => { box.checked = !!cfg[key] })
    }
  }
  buildSettingsUi()

  settingsModal.querySelector('#ts-reset').addEventListener('click', () => {
    Object.assign(cfg, MOBILE_DEFAULTS)
    for (const sync of controlsRef) sync()
    applyLayoutCfg()
    saveMobileCfg(cfg)
  })

  // --- 9. Lifecycle: enter(), exit(), per-frame sync(), reset ---
  function enter() {
    closeSettings()
    setScores(false)
    releaseAllTouches()
    // Best-effort fullscreen on Android Chrome (no-op on iOS Safari)
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {})
    }
    input.locked = true
  }

  function exit() {
    closeSettings()
    setScores(false)
    releaseAllTouches()
    clearAds()
    input.reset()
    input.locked = false
  }

  function onResetControls() {
    releaseAllTouches()
    clearAds()
    setScores(false)
  }

  // Called once per frame from main.js play() to mirror reticle jump state & weapon label
  let lastJumpReady = false
  let lastJumpVoid = false
  let lastDown = false
  function sync() {
    const down = isDown()
    if (down && !lastDown) {
      clearAds()
      releaseFire()
    }
    lastDown = down

    const ready = reticle.classList.contains('jump')
    const isVoid = reticle.classList.contains('void')
    if (ready !== lastJumpReady) {
      lastJumpReady = ready
      jumpBtn.classList.toggle('ready', ready)
    }
    if (isVoid !== lastJumpVoid) {
      lastJumpVoid = isVoid
      jumpBtn.classList.toggle('void', isVoid)
    }
    if (downHint && downHint.textContent !== 'tap class for next life') {
      downHint.textContent = 'tap class for next life'
    }
  }

  window.addEventListener('blur', () => releaseAllTouches())
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAllTouches() })

  return {
    cfg,
    enter,
    exit,
    sync,
    onResetControls,
    openSettings,
    closeSettings,
  }
}
