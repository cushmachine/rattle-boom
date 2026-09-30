// Every sound in the room is synthesised here — oscillators, one shared noise
// buffer, filters, envelopes. No assets: nothing to download, nothing to
// license, nothing to 404 the way assets/player.glb does.
//
// WHY it is not decoration. A drone telegraphs its shot with 0.85 s of visual
// charge (POLISH.md), which is worth nothing when the drone is behind you — and
// in a room with no world up, "behind you" is most of the sphere. The charge
// tell is played through a PannerNode at the drone's own world position with
// the camera as the listener, so the wind-up arrives from the direction you
// have to turn towards. That is the whole reason this file exists.
//
// THE gotcha, and it is the first one everybody hits: an AudioContext is born
// suspended and only a real user gesture may start it. We therefore create the
// graph up front (so the tests can see it) and arm capture-phase listeners that
// resume it on the first pointer or key event, whoever handles that event. It
// also means every single entry point here has to survive `ctx === null`: no
// Web Audio, or a blocked one, must leave the game running in silence, never
// throwing into the render loop.
import { CFG } from './config.js'

const AC = globalThis.AudioContext || globalThis.webkitAudioContext || null

export class Sfx {
  constructor() {
    this.ok = false
    this.ctx = null
    this.made = 0      // voices ever created
    this.freed = 0     // voices whose nodes have been disconnected
    this.live = 0      // voices currently holding nodes. made - freed - live == 0
    this.dropped = 0   // one-shots refused by the voice cap
    this._charges = new Map()  // target object -> the sustained wind-up voice
    this._cam = null
    this._lastLaser = 0

    if (!AC) { console.log('[audio] no Web Audio in this browser — running silent') ; return }
    try { this._build() } catch (e) {
      // A blocked or exhausted context is not a reason to lose the game.
      console.log('[audio] disabled: ' + e.message)
      this.ctx = null
      this.ok = false
    }
    if (this.ok) this._arm()
  }

  // ------------------------------------------------------------------- graph

  _build() {
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' })

    this.master = ctx.createGain()
    this.master.gain.value = CFG.sfxVolume
    this.master.connect(ctx.destination)

    // One shared reverb, not one per sound. The room is a 264 m metal cube and
    // a dry click in it sounds like a menu, not a place — but the tail is kept
    // short and quiet, because a long wash smears the drone tell's direction,
    // which is the one thing here that has to stay readable.
    this.wet = ctx.createGain()
    this.wet.gain.value = CFG.sfxReverb
    this.wet.connect(this.master)
    try {
      const rev = ctx.createConvolver()
      rev.buffer = this._impulse(1.15)
      rev.connect(this.wet)
      this.send = ctx.createGain()
      this.send.gain.value = 1
      this.send.connect(rev)
    } catch {
      this.send = null // no convolver: dry room, still a game
    }

    // 2 s of white noise, reused by every transient. A BufferSource is
    // single-use like an oscillator, the BUFFER is not.
    const n = Math.floor(ctx.sampleRate * 2)
    const buf = ctx.createBuffer(1, n, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
    this.noise = buf

    this.ok = true
  }

  /** Procedural impulse: decorrelated noise under an exponential tail. */
  _impulse(secs) {
    const ctx = this.ctx
    const n = Math.floor(ctx.sampleRate * secs)
    const ir = ctx.createBuffer(2, n, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c)
      for (let i = 0; i < n; i++) {
        const k = i / n
        // ^2.6 rather than a straight exponential: the early reflections are
        // what says "big hard box", the tail only has to not stop abruptly.
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.6) * (0.35 + 0.65 * (1 - k))
      }
    }
    return ir
  }

  _arm() {
    // Capture phase, so we get the click whether or not input.js's gate
    // handler runs — input.js belongs to another pass and must not have to
    // know about us. Listeners come off only once the context is actually
    // running: a resume() can be refused and we want the next gesture too.
    const kick = () => {
      this.resume()
      if (this.ctx?.state === 'running') {
        for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) {
          removeEventListener(ev, kick, true)
        }
      }
    }
    for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) {
      addEventListener(ev, kick, { capture: true, passive: true })
    }
  }

  /** Safe to call as often as you like. Starts the room tone once. */
  resume() {
    if (!this.ok) return
    try { this.ctx.resume() } catch {}
    this._room()
  }

  /** main.js: the camera IS the listener, so direction is the view's direction. */
  listen(camera) { this._cam = camera }

  // ------------------------------------------------------------------ per-frame

  tick() {
    if (!this.ok) return
    // Belt and braces: if nobody wired listen() this pass, take the camera off
    // the dev handle rather than go mono. A frame of staleness is inaudible.
    if (!this._cam) this._cam = globalThis.BR?.camera ?? null
    this._room()   // no-op once it exists; covers a context that started running
    const ctx = this.ctx
    const t = ctx.currentTime
    // Follow the sliders live. setTargetAtTime, not .value: a jumped gain is a
    // click, and the tuning panel is dragged.
    this.master.gain.setTargetAtTime(CFG.sfxVolume, t, 0.05)
    this.wet.gain.setTargetAtTime(CFG.sfxReverb, t, 0.08)
    if (this._roomGain) this._roomGain.gain.setTargetAtTime(CFG.sfxRoom * 0.05, t, 0.2)

    const cam = this._cam
    if (!cam?.matrixWorld) return
    cam.updateMatrixWorld?.()
    const m = cam.matrixWorld.elements
    // three.js cameras look down -Z. Columns of the world matrix are the basis.
    this._setListener(m[12], m[13], m[14], -m[8], -m[9], -m[10], m[4], m[5], m[6])
  }

  _setListener(x, y, z, fx, fy, fz, ux, uy, uz) {
    const L = this.ctx.listener
    const t = this.ctx.currentTime
    if (L.positionX) {
      // AudioParams, so ramp rather than jump — a teleported listener is an
      // audible tick on every sustained voice.
      L.positionX.setTargetAtTime(x, t, 0.02)
      L.positionY.setTargetAtTime(y, t, 0.02)
      L.positionZ.setTargetAtTime(z, t, 0.02)
      L.forwardX.setTargetAtTime(fx, t, 0.02)
      L.forwardY.setTargetAtTime(fy, t, 0.02)
      L.forwardZ.setTargetAtTime(fz, t, 0.02)
      L.upX.setTargetAtTime(ux, t, 0.02)
      L.upY.setTargetAtTime(uy, t, 0.02)
      L.upZ.setTargetAtTime(uz, t, 0.02)
    } else {
      L.setPosition(x, y, z)
      L.setOrientation(fx, fy, fz, ux, uy, uz)
    }
    this.lpos = [x, y, z]
  }

  // ------------------------------------------------------------------- voices

  /**
   * A voice owns its nodes and frees them exactly once. Oscillators are
   * single-use by design so create-and-discard per sound is correct, but an
   * undisconnected node stays in the graph forever: at 8 shots a second that
   * is 480 orphans a minute. `made - freed - live` must always be 0.
   */
  _voice(name) {
    const v = { name, nodes: [], pos: null, panner: null, dead: false }
    this.made++
    this.live++
    v.free = () => {
      if (v.dead) return
      v.dead = true
      for (const n of v.nodes) { try { n.disconnect() } catch {} }
      v.nodes.length = 0
      this.live--
      this.freed++
      this._charges.delete(v.owner)
      if (v.timer) clearTimeout(v.timer)
    }
    // Insurance, not the plan: free() is idempotent, and a source whose onended
    // never arrives — a suspended tab, a node that refused to start — must not
    // hold its nodes for the rest of the session. Longest voice here is 1.5 s.
    v.timer = setTimeout(v.free, 4000)
    return v
  }

  /** dry + a tap into the shared reverb. `send` is 0..1 of the wet feed. */
  _out(v, send = 0.5) {
    const g = this.ctx.createGain()
    g.gain.value = 1
    g.connect(this.master)
    if (this.send && send > 0) {
      const s = this.ctx.createGain()
      s.gain.value = send
      g.connect(s)
      s.connect(this.send)
      v.nodes.push(s)
    }
    v.nodes.push(g)
    return g
  }

  /**
   * A panner at a world point. HRTF, not equalpower: the whole point is that
   * "behind and above" reads as behind and above, and equalpower only knows
   * left from right. inverse rolloff over a 264 m room with refDistance 8 so a
   * drone at 100 m is present but plainly far.
   */
  _pan(v, at) {
    const p = this.ctx.createPanner()
    try { p.panningModel = 'HRTF' } catch {}
    p.distanceModel = 'inverse'
    p.refDistance = 8
    p.rolloffFactor = 1.1
    p.maxDistance = 400
    p.connect(this.master)
    if (this.send) {
      const s = this.ctx.createGain()
      s.gain.value = 0.55
      p.connect(s)
      s.connect(this.send)
      v.nodes.push(s)
    }
    v.nodes.push(p)
    v.panner = p
    this._move(v, at)
    return p
  }

  _move(v, at) {
    if (!v.panner || !at) return
    const p = v.panner
    const t = this.ctx.currentTime
    if (p.positionX) {
      p.positionX.setTargetAtTime(at.x, t, 0.02)
      p.positionY.setTargetAtTime(at.y, t, 0.02)
      p.positionZ.setTargetAtTime(at.z, t, 0.02)
    } else {
      p.setPosition(at.x, at.y, at.z)
    }
    v.pos = [at.x, at.y, at.z]  // what the tests read back
  }

  /**
   * Hook the voice's release to one source ending. It does NOT start anything:
   * an earlier cut of this did, and the bug it caused is worth naming, because
   * it is silent. A BufferSource may be started exactly once and an
   * AudioScheduledSourceNode refuses stop() before start() — both throw
   * InvalidStateError, both throw AFTER the voice has been booked, so the nodes
   * stay connected forever and the voice cap quietly strangles every later
   * sound. Measured: 300 shots left 26 voices pinned and 275 refused. Start
   * your sources where you build them; this only arranges the funeral.
   */
  _ends(v, src) {
    src.onended = v.free
    return v
  }

  _busy() {
    if (this.live < CFG.sfxVoices) return false
    this.dropped++   // counted, not silent: a rising count means the cap is wrong
    return true
  }

  // ------------------------------------------------------- the drone wind-up

  /**
   * The one that earns the pass. A rising tone that peaks at release, panned
   * at the drone and moved with it every frame. The swell is k^2, matching the
   * halo in combat.js exactly, so what you hear and what you'd see if you were
   * facing it are the same curve.
   */
  charge(owner, at, dur = CFG.droneTell) {
    if (!this.ok || this.ctx.state !== 'running') return
    if (this._charges.has(owner)) return
    // The cap never refuses a tell: ten drones can wind up at once and the one
    // behind you is precisely the one you must not lose.
    const v = this._voice('charge')
    v.owner = owner
    this._charges.set(owner, v)

    const ctx = this.ctx
    const t0 = ctx.currentTime
    const pan = this._pan(v, at)

    const g = ctx.createGain()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 3.5
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    const sub = ctx.createOscillator()
    sub.type = 'sine'

    const f0 = 150, f1 = 820
    osc.frequency.setValueAtTime(f0, t0)
    osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur)
    sub.frequency.setValueAtTime(f0 * 0.5, t0)
    sub.frequency.exponentialRampToValueAtTime(f1 * 0.5, t0 + dur)
    bp.frequency.setValueAtTime(f0 * 2, t0)
    bp.frequency.exponentialRampToValueAtTime(f1 * 2.2, t0 + dur)

    // k^2 in five segments rather than setValueCurveAtTime: a value curve
    // locks the param, and a wind-up has to be cancellable mid-flight — the
    // dodge is the whole reason the tell exists.
    const peak = 0.34
    g.gain.setValueAtTime(0.0001, t0)
    for (let i = 1; i <= 5; i++) {
      const k = i / 5
      g.gain.linearRampToValueAtTime(0.0001 + peak * k * k, t0 + dur * k)
    }

    osc.connect(bp)
    sub.connect(bp)
    bp.connect(g)
    g.connect(pan)
    v.nodes.push(osc, sub, bp, g)
    v.gain = g
    v.osc = osc
    v.sub = sub

    osc.onended = v.free   // sub is disconnected by the same free()
    const stopAt = t0 + dur + 0.6  // safety: a dropped release must not hang
    osc.start(t0); osc.stop(stopAt)
    sub.start(t0); sub.stop(stopAt)
    return v
  }

  /** Follow the drone. Called every frame it is winding up. */
  moveCharge(owner, at) {
    const v = this._charges.get(owner)
    if (v) this._move(v, at)
  }

  /** The wind-up let go: cut the tone hard and put a crack where it ended. */
  release(owner, at) {
    this._endCharge(owner, 0.015)
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('release')
    const pan = this._pan(v, at)
    const g = ctx.createGain()
    const o = ctx.createOscillator()
    o.type = 'square'
    o.frequency.setValueAtTime(1200, t0)
    o.frequency.exponentialRampToValueAtTime(220, t0 + 0.1)
    g.gain.setValueAtTime(0.26, t0)
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.14)
    o.connect(g); g.connect(pan)
    v.nodes.push(o, g)
    o.start(t0); o.stop(t0 + 0.15)
    return this._ends(v, o)
  }

  /** Dodged, or the drone died mid-wind-up. Fade, don't cut: a cut is a click. */
  cancel(owner) { this._endCharge(owner, 0.05) }

  cancelAll() { for (const owner of [...this._charges.keys()]) this._endCharge(owner, 0.05) }

  _endCharge(owner, fade) {
    const v = this._charges.get(owner)
    if (!v) return
    this._charges.delete(owner)
    if (v.dead) return
    const t = this.ctx.currentTime
    try {
      v.gain.gain.cancelScheduledValues(t)
      v.gain.gain.setTargetAtTime(0.0001, t, fade / 3)
      v.osc.stop(t + fade)
      v.sub.stop(t + fade)
    } catch { v.free() }   // already stopped: just let the nodes go
  }

  // ------------------------------------------------------------- your weapon

  /**
   * Short, dry and steep. It goes off up to 8 times a second, so anything with
   * a tail turns into a drone of its own: 110 ms total, and the pitch is
   * jittered +-5% so a held burst cannot phase-lock into one continuous note.
   * Not panned — it is your own gun, it is at the listener by definition.
   */
  laser() {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const j = 0.95 + Math.random() * 0.1
    const v = this._voice('laser')
    const out = this._out(v, 0.3)

    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(1500 * j, t0)
    o.frequency.exponentialRampToValueAtTime(230 * j, t0 + 0.07)
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 180
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.17, t0)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.1)
    o.connect(hp); hp.connect(g); g.connect(out)
    v.nodes.push(o, hp, g)

    // A 2 ms noise chip on the front. Without it the saw reads as a beep; with
    // it, as something leaving a barrel.
    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    nz.playbackRate.value = 1.6
    const nf = ctx.createBiquadFilter()
    nf.type = 'highpass'
    nf.frequency.value = 2400
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.14, t0)
    ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.035)
    nz.connect(nf); nf.connect(ng); ng.connect(out)
    v.nodes.push(nz, nf, ng)
    nz.start(t0, Math.random() * 1.5, 0.05)

    o.start(t0); o.stop(t0 + 0.11)
    return this._ends(v, o)
  }


  /**
   * The sniper. Everything laser() is not: an octave lower, twice as long, with
   * a body under it and a real tail into the room. It fires at most once a
   * second, so it can afford what the AR cannot — the two guns have to be
   * distinguishable with your eyes shut, and rate alone will not do that when
   * one of them is a single round.
   */
  rifle() {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const j = 0.97 + Math.random() * 0.06
    const v = this._voice('rifle')
    const out = this._out(v, 0.45)   // wetter than the AR: a big gun in a metal box

    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(820 * j, t0)
    o.frequency.exponentialRampToValueAtTime(88 * j, t0 + 0.14)
    // Lowpass, where laser() uses a highpass: the AR has to cut through its own
    // repeats, this one has to sound like mass.
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(3600, t0)
    lp.frequency.exponentialRampToValueAtTime(700, t0 + 0.2)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.24, t0)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.26)
    o.connect(lp); lp.connect(g); g.connect(out)
    v.nodes.push(o, lp, g)

    // The crack. Brighter and 6x louder than the AR's 2 ms chip, and it is what
    // actually reads as a heavy round leaving.
    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    nz.playbackRate.value = 1.1
    const nf = ctx.createBiquadFilter()
    nf.type = 'highpass'
    nf.frequency.value = 1400
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.22, t0)
    ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.07)
    nz.connect(nf); nf.connect(ng); ng.connect(out)
    v.nodes.push(nz, nf, ng)
    nz.start(t0, Math.random() * 1.5, 0.1)

    // And a thump you feel rather than hear. Sine, so it adds no grit.
    const lo = ctx.createOscillator()
    lo.type = 'sine'
    lo.frequency.setValueAtTime(130, t0)
    lo.frequency.exponentialRampToValueAtTime(46, t0 + 0.18)
    const lg = ctx.createGain()
    lg.gain.setValueAtTime(0.13, t0)
    lg.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.22)
    lo.connect(lg); lg.connect(out)
    v.nodes.push(lo, lg)
    lo.start(t0); lo.stop(t0 + 0.23)

    o.start(t0); o.stop(t0 + 0.28)
    return this._ends(v, o)
  }

  /**
   * Overheat. `cleared` false is the lockout — a dull jammed clunk, deliberately
   * unmusical and deliberately quiet, because you will hear it while holding a
   * trigger that has stopped working and a loud one would be a punishment twice.
   * `cleared` true is the vent: the same shape inverted, so "stopped" and
   * "ready" are one sound played two ways round.
   */
  overheat(cleared = false) {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('overheat')
    const out = this._out(v, 0.25)
    const dur = cleared ? 0.1 : 0.16

    const o = ctx.createOscillator()
    o.type = 'square'
    o.frequency.setValueAtTime(cleared ? 240 : 430, t0)
    o.frequency.exponentialRampToValueAtTime(cleared ? 540 : 150, t0 + dur)
    const bp = ctx.createBiquadFilter()
    bp.type = 'lowpass'
    bp.frequency.value = 1500
    const g = ctx.createGain()
    g.gain.setValueAtTime(cleared ? 0.05 : 0.085, t0)
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur)
    o.connect(bp); bp.connect(g); g.connect(out)
    v.nodes.push(o, bp, g)

    // A hiss on the vent only. Steam is the one cue that needs no explaining.
    if (cleared) {
      const nz = ctx.createBufferSource()
      nz.buffer = this.noise
      nz.playbackRate.value = 0.8
      const nf = ctx.createBiquadFilter()
      nf.type = 'bandpass'
      nf.frequency.value = 3800
      nf.Q.value = 1.2
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0.0005, t0)
      ng.gain.linearRampToValueAtTime(0.07, t0 + 0.03)
      ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.24)
      nz.connect(nf); nf.connect(ng); ng.connect(out)
      v.nodes.push(nz, nf, ng)
      nz.start(t0, Math.random() * 1.5, 0.3)
    }

    o.start(t0); o.stop(t0 + dur + 0.02)
    return this._ends(v, o)
  }

  /**
   * Swapping weapons. A mechanism, not a note: bright filtered noise and a small
   * knock. It is the only confirmation that a mouse wheel flick did anything —
   * the HUD says which gun you hold, but not that it just changed.
   */
  swap() {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('swap')
    const out = this._out(v, 0.2)

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    nz.playbackRate.value = 1.4
    const nf = ctx.createBiquadFilter()
    nf.type = 'bandpass'
    nf.frequency.value = 2600
    nf.Q.value = 3.5
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.1, t0)
    ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.06)
    nz.connect(nf); nf.connect(ng); ng.connect(out)
    v.nodes.push(nz, nf, ng)
    nz.start(t0, Math.random() * 1.5, 0.09)

    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(180, t0)
    o.frequency.exponentialRampToValueAtTime(92, t0 + 0.05)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.07, t0)
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.07)
    o.connect(g); g.connect(out)
    v.nodes.push(o, g)
    o.start(t0); o.stop(t0 + 0.08)
    return this._ends(v, o)
  }

  // --------------------------------------------------------- hits and deaths

  /** A target coming apart, at the target. `size` 1 = a drone, 0.5 = a splash. */
  pop(at, size = 1) {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('pop')
    const pan = this._pan(v, at)
    const dur = 0.3 * size + 0.1

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 0.9
    bp.frequency.setValueAtTime(2600, t0)
    bp.frequency.exponentialRampToValueAtTime(180, t0 + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.4 * size, t0)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + dur)
    nz.connect(bp); bp.connect(g); g.connect(pan)
    v.nodes.push(nz, bp, g)

    // A short sine drop underneath gives it a body; noise alone is a hiss.
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(320 * size, t0)
    o.frequency.exponentialRampToValueAtTime(70, t0 + dur * 0.8)
    const og = ctx.createGain()
    og.gain.setValueAtTime(0.3 * size, t0)
    og.gain.exponentialRampToValueAtTime(0.0006, t0 + dur)
    o.connect(og); og.connect(pan)
    v.nodes.push(o, og)
    o.start(t0); o.stop(t0 + dur + 0.02)

    nz.start(t0, Math.random() * 1.5, dur + 0.05)
    return this._ends(v, nz)
  }

  /** Dry two-tone tick: "that one counted". Deliberately tiny — it stacks. */
  hit() {
    if (!this.ok || this.ctx.state !== 'running' || this._busy()) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('hit')
    const out = this._out(v, 0.15)
    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(1180, t0)
    o.frequency.setValueAtTime(1760, t0 + 0.045)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.11, t0)
    g.gain.setValueAtTime(0.11, t0 + 0.045)
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.12)
    o.connect(g); g.connect(out)
    v.nodes.push(o, g)
    o.start(t0); o.stop(t0 + 0.13)
    return this._ends(v, o)
  }

  /**
   * Taking a hit. A low thud, an octave and a half below anything your own gun
   * makes, so there is never a frame where you have to work out whose shot that
   * was — and panned at the bolt's origin, which is the same information the
   * screen-edge threat marker carries.
   */
  damage(at, size = 1) {
    if (!this.ok || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const v = this._voice('damage')
    const pan = at ? this._pan(v, at) : this._out(v, 0.5)

    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(110, t0)
    o.frequency.exponentialRampToValueAtTime(42, t0 + 0.28)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(0.55 * size, t0 + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.34)
    o.connect(g); g.connect(pan)
    v.nodes.push(o, g)

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(900, t0)
    lp.frequency.exponentialRampToValueAtTime(120, t0 + 0.2)
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.3 * size, t0)
    ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.22)
    nz.connect(lp); lp.connect(ng); ng.connect(pan)
    v.nodes.push(nz, lp, ng)
    nz.start(t0, Math.random() * 1.5, 0.3)

    o.start(t0); o.stop(t0 + 0.36)
    o.onended = v.free
    return v
  }

  // ----------------------------------------------------------- jump and land

  /** The commit: a lowpass sweep opening upward under a rising body tone. */
  launch(speed = CFG.jumpSpeed) {
    if (!this.ok || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const k = Math.min(1.4, speed / CFG.jumpSpeed)
    const v = this._voice('launch')
    const out = this._out(v, 0.7)
    const dur = 0.45

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.1
    bp.frequency.setValueAtTime(140, t0)
    bp.frequency.exponentialRampToValueAtTime(1500 * k, t0 + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(0.3, t0 + dur * 0.7)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + dur + 0.12)
    nz.connect(bp); bp.connect(g); g.connect(out)
    v.nodes.push(nz, bp, g)

    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(60, t0)
    o.frequency.exponentialRampToValueAtTime(190 * k, t0 + dur)
    const og = ctx.createGain()
    og.gain.setValueAtTime(0.2, t0)
    og.gain.exponentialRampToValueAtTime(0.0006, t0 + dur + 0.1)
    o.connect(og); og.connect(out)
    v.nodes.push(o, og)
    o.start(t0); o.stop(t0 + dur + 0.14)

    nz.start(t0, Math.random() * 1.2, dur + 0.2)
    return this._ends(v, nz)
  }

  /** The arrival: a hard short clunk. Metal plating, not a carpet. */
  land(speed = CFG.jumpSpeed) {
    if (!this.ok || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const k = Math.min(1.3, 0.5 + speed / (CFG.jumpSpeed * 2))
    const v = this._voice('land')
    const out = this._out(v, 0.8)

    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(170 * k, t0)
    o.frequency.exponentialRampToValueAtTime(55, t0 + 0.16)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(0.42 * k, t0 + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.26)
    o.connect(g); g.connect(out)
    v.nodes.push(o, g)

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.6
    bp.frequency.setValueAtTime(1800, t0)
    bp.frequency.exponentialRampToValueAtTime(400, t0 + 0.12)
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.22 * k, t0)
    ng.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.14)
    nz.connect(bp); bp.connect(ng); ng.connect(out)
    v.nodes.push(nz, bp, ng)
    nz.start(t0, Math.random() * 1.2, 0.2)

    o.start(t0); o.stop(t0 + 0.28)
    o.onended = v.free
    return v
  }

  // ------------------------------------------------------------ the thruster

  /**
   * The wrist thruster, called every frame with 0..1 of how hard it is firing
   * (player.thrusting). Cold gas, not a rocket: a thin bandpassed hiss with a
   * little body under it, and quiet — the push it represents is 0.4 m/s^2 and a
   * sound bigger than that would promise a manoeuvre the game is never going to
   * give you. It is the only cue you get that the budget is being spent, so it
   * has to start and stop crisply: 25 ms both ways, which is a tap rather than a
   * swell.
   *
   * Built like the room tone and for the same reason, and this is the gotcha
   * worth naming: a sustained sound must NOT be one voice per burn. A
   * BufferSource may be started once and refuses stop() before start(), both
   * throw after the voice is booked, and a thruster tapped a hundred times a
   * crossing is exactly the pattern that pinned 26 voices and silenced the game
   * (see _ends). So one looping source lives for the session and only its gain
   * moves — nothing to leak, nothing to refuse, and it costs one filter.
   *
   * Not panned: it is strapped to you, so it is at the listener by definition.
   */
  thrust(level) {
    if (!this.ok || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const t = ctx.currentTime
    const want = Math.min(1, Math.max(0, level || 0))

    if (!this._thrustGain) {
      if (want <= 0.001) return // never fired this session: build nothing
      const g = ctx.createGain()
      g.gain.value = 0
      g.connect(this.master)
      // A modest wet tap. Dry it sounds like it is inside your helmet, which it
      // is, but a 264 m metal box answers everything and the reverb is the only
      // thing that says so.
      if (this.send) {
        const s = ctx.createGain()
        s.gain.value = 0.25
        g.connect(s); s.connect(this.send)
        this._thrustSend = s
      }

      const nz = ctx.createBufferSource()
      nz.buffer = this.noise
      nz.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.Q.value = 0.9
      bp.frequency.value = 1400
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 520
      nz.connect(bp); bp.connect(hp); hp.connect(g)

      // A slow wobble on the passband, ±120 Hz at 3.1 Hz. Two lines that are the
      // difference between a jet and a test tone: unmodulated filtered noise is
      // recognisably static, and the ear gives up on it inside a second.
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 3.1
      const lg = ctx.createGain()
      lg.gain.value = 120
      lfo.connect(lg); lg.connect(bp.frequency)

      nz.start()
      lfo.start()
      this._thrustGain = g
      this._thrustNodes = [nz, bp, hp, g, lfo, lg]
    }

    // setTargetAtTime is exponential, so it never actually reaches 0 — which is
    // what we want: a gain snapped to a hard zero is a click, and at 1e-4 the
    // loop is 80 dB down and inaudible under the room tone.
    this._thrustGain.gain.setTargetAtTime(0.085 * want + 0.0001, t, 0.025)
  }

  // ---------------------------------------------------------------- room tone

  /**
   * A low bed, so silence never reads as a bug. Filtered noise plus a 43 Hz
   * hum: it has to be felt rather than heard, because it is under everything
   * else for the whole session. Built once and never torn down — it is the one
   * voice deliberately exempt from the create-and-discard rule.
   */
  _room() {
    if (!this.ok || this._roomGain || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const g = ctx.createGain()
    g.gain.value = 0
    g.connect(this.master)

    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    nz.loop = true
    nz.playbackRate.value = 0.25   // pitched down: more rumble, less hiss
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 220
    lp.Q.value = 0.7
    nz.connect(lp); lp.connect(g)

    const hum = ctx.createOscillator()
    hum.type = 'sine'
    hum.frequency.value = 43
    const hg = ctx.createGain()
    hg.gain.value = 0.35
    hum.connect(hg); hg.connect(g)

    nz.start()
    hum.start()
    g.gain.setTargetAtTime(CFG.sfxRoom * 0.05, ctx.currentTime, 1.5) // fade in, no thump
    this._roomGain = g
    this._roomNodes = [nz, lp, hum, hg, g]
  }

  // --------------------------------------------------------------- dev handle

  /** What the tests read. Node bookkeeping has to balance: leaked == 0. */
  debug() {
    return {
      ok: this.ok,
      state: this.ctx?.state ?? 'none',
      made: this.made, freed: this.freed, live: this.live,
      leaked: this.made - this.freed - this.live,
      dropped: this.dropped,
      room: !!this._roomGain,
      thruster: this._thrustGain ? +this._thrustGain.gain.value.toFixed(4) : null,
      listener: this.lpos ?? null,
      charges: [...this._charges.values()].map(v => ({ name: v.name, pos: v.pos })),
    }
  }
}

// Nothing in this file may throw into the render loop. Web Audio can refuse a
// call for reasons that have nothing to do with the game — a context killed by
// the OS, a param scheduled in the past on a stalled tab — and the cost of that
// has to be a missing sound, never a dropped frame. Wrapping the entry points
// once beats a try/catch at every call site in combat.js, and the log is fired
// once so a fault is findable without flooding the console.
for (const k of ['charge', 'moveCharge', 'release', 'cancel', 'cancelAll', 'laser',
  'rifle', 'overheat', 'swap',
  'pop', 'hit', 'damage', 'launch', 'land', 'thrust', 'tick', 'resume', 'listen']) {
  const fn = Sfx.prototype[k]
  Sfx.prototype[k] = function (...a) {
    try { return fn.apply(this, a) } catch (e) {
      if (!this._faulted) { this._faulted = true; console.log('[audio] fault in ' + k + ': ' + e.message) }
    }
  }
}

// A module singleton rather than a constructor call in main.js: combat.js fires
// most of these and main.js belongs to another pass.
export const sfx = new Sfx()
