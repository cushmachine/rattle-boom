export class Input {
  constructor(canvas, gate) {
    this.keys = new Set()
    this.dx = 0
    this.dy = 0
    this.locked = false
    this.suppressGate = false // tuning panel is up; don't cover it
    this.firing = false
    this.onJump = () => {}
    this.onRespawn = () => {}
    this.onToggleTune = () => {}

    // Chrome rejects a re-lock made too soon after Esc; swallow it rather
    // than throw, the player can just click again.
    gate.addEventListener('click', () => {
      Promise.resolve(canvas.requestPointerLock()).catch(() => {})
    })
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas
      gate.style.display = (this.locked || this.suppressGate) ? 'none' : 'grid'
      if (!this.locked) { this.keys.clear(); this.firing = false }
    })

    document.addEventListener('mousedown', e => {
      if (this.locked && e.button === 0) this.firing = true
    })
    document.addEventListener('mouseup', e => { if (e.button === 0) this.firing = false })

    document.addEventListener('mousemove', e => {
      if (!this.locked) return
      this.dx += e.movementX
      this.dy += e.movementY
    })

    addEventListener('keydown', e => {
      if (e.repeat) return
      this.keys.add(e.code)
      if (e.code === 'Space') { e.preventDefault(); this.onJump() }
      if (e.code === 'KeyR') this.onRespawn()
      if (e.code === 'KeyT') this.onToggleTune()
    })
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
  }

  held(code) { return this.locked && this.keys.has(code) }

  /**
   * Shift = run. Either key: which one falls under the spare hand depends on
   * whether WASD or the arrows are being used, and there is no reason to care.
   * A modifier is the one kind of key a browser can lose the keyup for — alt-tab
   * with it down and it sticks — but the worst that buys here is a fast crawl
   * until it is tapped again, and blur clears the set anyway.
   */
  get running() { return this.held('ShiftLeft') || this.held('ShiftRight') }

  /** Mouse deltas are consumed once per frame so they never double-apply. */
  flush() { this.dx = 0; this.dy = 0 }
}
