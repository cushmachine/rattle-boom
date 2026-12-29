import { IS_MOBILE } from './mobile.js'

// How much the picture may cost.
//
//   low    the look the game launched with, and its cost
//   high   TORUS dressed as a real station (src/station.js), BLOCKS as an
//          industrial hall (src/hall.js), DEEP as a quarry in orbit
//          (src/quarry.js), LATTICE as a shipyard's frame over the same
//          planet (src/yard.js), BIG STAR as the inside of a reactor
//          (src/chamber.js), CORNER as a metro (src/metro.js), LANE as a
//          railgun's barrel (src/barrel.js) and AIRLOCK as two docks and the
//          lock between them (src/dock.js). The last four have a low look of
//          their own as well (src/*-low.js).
//
// High on a desktop, low on a phone, and ?gfx=low|high says otherwise.
const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('gfx')
export const GFX_HIGH = asked === 'high' || (asked !== 'low' && !IS_MOBILE)

const SLOW = 24       // ms: a frame longer than this is a slow one
const WINDOW = 2500   // ms looked at together
const REST = 1500     // ms not looked at, after a step or a break
const GAIN = 0.93     // a step helped if frames now take less than this much of what they did

/**
 * The way down when high is too much for a machine: fewer pixels, 2x to 1.5x to
 * 1x. Fed the time since the last frame, it answers with a new pixel ratio on
 * the frame it wants one, and null on every other. Resizing the targets is all a
 * step costs: no shader and no wall is rebuilt.
 *
 * It looks at whole windows of time and wants two slow ones running, so a kill, a
 * load or a tab coming back is not a slow machine. A step that bought nothing is
 * taken back, and is the last: then the pixels were not what was slow (a 30 Hz
 * screen, a busy processor), and the game would be blurred for nothing. That is
 * the only way up, so it cannot flap.
 */
export class RatioSteps {
  constructor(top) {
    this.ratio = top
    this.left = [1.5, 1].filter(r => r < top)
    this.hold = REST
    this.was = null // the last step, until it is judged: { mean, ratio } before it
    this._clear()
  }

  _clear() { this.t = 0; this.n = 0; this.over = 0; this.bad = 0 }

  /** `ms` since the last frame, and whether anyone is playing it. */
  frame(ms, playing) {
    if (!this.left.length && !this.was) return null
    // A frame longer than this is a hidden tab or a load, not a frame rate.
    if (!playing || !(ms > 0) || ms > 400) { this._clear(); this.hold = REST; return null }
    if (this.hold > 0) { this.hold -= ms; return null }
    this.t += ms; this.n++
    if (ms > SLOW) this.over++
    if (this.t < WINDOW) return null
    const mean = this.t / this.n, slow = this.over > this.n * 0.6
    if (this.was) {
      const { mean: before, ratio } = this.was
      this.was = null
      if (mean >= before * GAIN) { this.left = []; return (this.ratio = ratio) }
      if (!this.left.length) return null
    }
    const bad = slow ? this.bad + 1 : 0
    this._clear()
    this.bad = bad
    if (bad < 2) return null
    this.was = { mean, ratio: this.ratio }
    this.bad = 0
    this.hold = REST
    return (this.ratio = this.left.shift())
  }
}
