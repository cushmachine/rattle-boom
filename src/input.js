// One notch of a mouse wheel is 100-120 deltaY; a trackpad flick is a burst of
// events a few units each. So a weapon swap is a THRESHOLD on accumulated delta
// and not the sign of one event — otherwise a two-finger swipe cycles the gun
// six times and you have no idea what you are holding.
const WHEEL_NOTCH = 40

export class Input {
  constructor(canvas) {
    this.keys = new Set()
    this.dx = 0
    this.dy = 0
    // Read, not assumed false: a lock taken before this existed (main.js
    // awaits the room and the bloom import first) sends no pointerlockchange.
    this.locked = document.pointerLockElement === canvas
    this.suppressGate = false // tuning panel is up: the cursor is free, but it is not the menu
    this.firing = false
    this.pulledAt = 0         // performance.now() of a click not yet fired or dropped (main.js, play)
    this.ads = false          // right mouse held: zoom
    this.onJump = () => {}
    this.onToggleTune = () => {}
    this.onClass = () => {}         // C: the other class, for your next life
    this.onWeapon = () => {}        // fn(index) — 1 and 2, outright
    this.onCycleWeapon = () => {}   // fn(+1 | -1) — the wheel
    this._wheel = 0

    // The lock is taken by the start screen's buttons (lobby.js), not by a
    // click anywhere on it, and whether the menu is up is main.js's call off
    // `locked` — see the loop there.
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas
      if (!this.locked) this.reset()
    })

    document.addEventListener('mousedown', e => {
      if (this.locked && e.button === 0) { this.firing = true; this.pulledAt = performance.now() }
      if (this.locked && e.button === 2) this.ads = true // held, not toggled
    })
    document.addEventListener('mouseup', e => {
      if (e.button === 0) this.firing = false
      if (e.button === 2) this.ads = false
    })
    // Right-click is the zoom: no browser menu over the game.
    document.addEventListener('contextmenu', e => { if (this.locked) e.preventDefault() })

    document.addEventListener('wheel', e => {
      if (!this.locked) return
      // A flick the other way is a NEW gesture, not a partial undo of the last
      // one, so a sign change resets the accumulator rather than cancelling it.
      if (Math.sign(e.deltaY) !== Math.sign(this._wheel)) this._wheel = 0
      this._wheel += e.deltaY
      if (Math.abs(this._wheel) < WHEEL_NOTCH) return
      this._wheel = 0
      this.onCycleWeapon(e.deltaY > 0 ? 1 : -1)
    }, { passive: true })   // nothing here preventDefaults; the page cannot scroll

    document.addEventListener('mousemove', e => {
      if (!this.locked) return
      // macOS Chromium occasionally emits single-event 1000-3000 px pointer-lock
      // spikes that whip the camera 180 deg+; ignore absurd outliers.
      if (Math.abs(e.movementX) > 500 || Math.abs(e.movementY) > 500) return
      this.dx += e.movementX
      this.dy += e.movementY
    })

    const isEditable = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    addEventListener('keydown', e => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (isEditable(e.target)) return
      // T is the dev tuner, and does nothing unless the page asked for it
      // (main.js, ?tune). Allowed while the tuner itself is open (suppressGate).
      if (e.code === 'KeyT') { this.onToggleTune(); return }
      if (!this.locked) return
      this.keys.add(e.code)
      if (e.code === 'Space') { e.preventDefault(); this.onJump() }
      // C for class: under the left hand and not spoken for (WASD, Q/E and the
      // digits are). It only ever queues: see main.js, applyClass.
      if (e.code === 'KeyC') this.onClass()
      // Swapping has to be cheap and one-handed, and the left hand is spoken
      // for: Q/E roll, SHIFT walks, WASD crawls. The digits and the wheel are
      // what is left that never asks you to let go of anything.
      if (e.code === 'Digit1' || e.code === 'Digit2') this.onWeapon(+e.code.slice(5) - 1)
    })
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.reset())
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset() })
  }

  reset() {
    this.keys.clear()
    this.dropMouse()
  }

  /**
   * Forget what the mouse has done: the lock is held through the end-of-round
   * break (main.js), and none of its moving or clicking is the new round's.
   */
  dropMouse() {
    this.firing = false
    this.pulledAt = 0
    this.ads = false
    this.dx = 0
    this.dy = 0
    this._wheel = 0
  }

  held(code) { return this.locked && this.keys.has(code) }

  /**
   * Run is the default; Shift walks (2026-10-23, Charles: inverted). Either key:
   * which one falls under the spare hand depends on whether WASD or the arrows
   * are being used, and there is no reason to care. A modifier is the one kind
   * of key a browser can lose the keyup for — alt-tab with it down and it sticks
   * — but the worst that buys here is a slow crawl until it is tapped again, and
   * blur clears the set anyway.
   */
  get running() { return !(this.held('ShiftLeft') || this.held('ShiftRight')) }

  /** Mouse deltas are consumed once per frame so they never double-apply. */
  flush() { this.dx = 0; this.dy = 0 }
}
