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

// --- recorded samples -------------------------------------------------------
// The weight of every gun, hit and explosion comes from RECORDINGS of the real
// thing — real rifles, real bullet impacts, real explosions — sliced to one hit
// each, all CC0 from Freesound. assets/sfx/SOURCES.md lists every original.
// (The first pass, 2026-10-01, used Kenney's sci-fi lasers and read as a
// cartoon; this is the "shots, not zaps" pass the same day.)
//
// Each key is a pool of variants; a shot picks one at random and jitters the
// rate a few percent, which is what stops a held trigger sounding like a loop.
// Every file is loudness-matched on load (its first 150 ms brought to -14 dB
// RMS) and then scaled by `gain`, so `gain` is a level in dB-ish terms that
// means the same for every file in the pool, and a hot recording does not
// quietly win the mix. No single file is ever pushed past full scale. Anything that fails to load simply
// leaves its synth in charge — samples are an upgrade, never a dependency.
// CFG.sfxSamples 0 A/Bs it.
//
// To swap in other sounds: drop files in assets/sfx and change the names here.
const SFX_DIR = new URL('../assets/sfx/', import.meta.url).href
const pool = (stem, n, ext = 'wav') => Array.from({ length: n }, (_, i) => `${stem}_${i}.${ext}`)
const BANK = {
  // The guns are ONE recording each with no jitter: variants of different
  // rifles, and pitch wobble on top, read as a different gun every shot.
  // Each is layered with a laser underneath (…Laser), pitched down — the
  // bullet is the body and the laser is the sci-fi edge. Pitch and mix for
  // all four are CFG keys, so all of it has sliders.
  // maxDur: at arPitch 0.55 the AK rings for 2.1 s, and ten a second held
  // stacked 23 of the 26 voices from ONE player — a room's worth of ARs would
  // have started knocking out hit ticks. The body is all in the first half
  // second; past maxDur it fades over 150 ms and the voice frees.
  ar:          { files: ['ar.wav'], gain: 0.65, jitter: 0, pitch: 'arPitch', maxDur: 0.7 },  // AK-47
  sniper:      { files: ['sniper.wav'], gain: 1.3, jitter: 0, pitch: 'sniperPitch' },      // heavy rifle
  arLaser:     { files: ['laser_ar.ogg'], gain: 0.6, jitter: 0, pitch: 'arLaserPitch', mix: 'arLaserMix' },
  sniperLaser: { files: ['laser_sniper.ogg'], gain: 0.8, jitter: 0, pitch: 'sniperLaserPitch', mix: 'sniperLaserMix' },
  // The AR's low end, the same idea as the sniper's below but SHORT — it
  // fires ten a second and a long boom under each round is mud. One round
  // sliced out of a recorded M4 burst (90%+ of it under 200 Hz), unpitched.
  arBoom:      { files: ['ar_body.wav'], gain: 0.75, jitter: 0, mix: 'arBass' },
  // The sniper's low end, NOT pitched with it: sniperPitch 2 lifts the whole
  // recording an octave and takes the bass with it — that is what made it a
  // snare drum. This layer stays down there whatever the pitch slider says.
  sniperBoom:  { files: ['sniper_boom.ogg'], gain: 1.1, jitter: 0, mix: 'sniperBass' },
  ricochet: { files: pool('ricochet', 6), gain: 1.3, jitter: 0.08 },  // a round into rock
  ping:     { files: pool('ping', 2), gain: 1.3, jitter: 0.06 },      // a round into a drone
  flesh:    { files: pool('flesh', 4), gain: 1.8, jitter: 0.06 },      // a round into YOU
  blast:    { files: pool('blast', 3), gain: 1.25, jitter: 0.05 },      // a drone going up
  boom:     { files: pool('boom', 3), gain: 3.0, jitter: 0.04 },      // a player going up
  warp:     { files: ['forceField_000.ogg', 'forceField_001.ogg', 'forceField_002.ogg'], gain: 0.5, jitter: 0.03 },
  hup:      { files: ['hup.mp3'], gain: 0.9, jitter: 0, mix: 'hupMix', pitch: 'hupPitch' }, // you, jumping
}

/**
 * Of two layered sources, the one that ends LAST — it owns the voice's funeral
 * (see _ends), or the longer layer is cut off when the shorter one finishes.
 * That is also why a playback rate matters here: it changes how long it lasts.
 */
function longer(a, b) {
  if (!a || !b) return a ?? b
  const len = s => s.capped ?? s.buffer.duration / Math.max(0.01, s.playbackRate.value)
  return len(a) >= len(b) ? a : b
}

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
    this._lastLaser = -1
    this._lastRemote = -1
    this._offline = false // true only for a test rendering into an OfflineAudioContext

    if (!AC) { console.log('[audio] no Web Audio in this browser — running silent') ; return }
    try { this._build() } catch (e) {
      // A blocked or exhausted context is not a reason to lose the game.
      console.log('[audio] disabled: ' + e.message)
      this.ctx = null
      this.ok = false
    }
    if (this.ok) { this._arm(); this._loadSamples() }
  }

  /** Fetch and decode every pool. Fire-and-forget: the synth covers the gap. */
  _loadSamples() {
    this.bank = {}
    for (const [key, spec] of Object.entries(BANK)) {
      const pool = this.bank[key] = { spec, bufs: [] }
      for (const f of spec.files) {
        fetch(SFX_DIR + f)
          .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer() })
          .then(a => this.ctx.decodeAudioData(a))
          .then(buf => {
            // Loudness-matched on the first 150 ms — the punch, which is what
            // the ear compares — rather than on the peak: peak-normalised, two
            // rifles in the same pool came out 5 dB apart. `peak` is kept so
            // _sample can refuse to push any one file past full scale.
            let peak = 0, sum = 0, cnt = 0
            const early = Math.min(buf.length, Math.round(buf.sampleRate * 0.15))
            for (let c = 0; c < buf.numberOfChannels; c++) {
              const d = buf.getChannelData(c)
              for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
              for (let i = 0; i < early; i++) { sum += d[i] * d[i]; cnt++ }
            }
            const rms = Math.sqrt(sum / Math.max(1, cnt))
            pool.bufs.push({ buf, norm: rms > 1e-5 ? 0.2 / rms : 1, peak: Math.max(peak, 1e-4) })
          })
          .catch(() => {}) // no file, no codec: the synth stays
      }
    }
  }

  /**
   * One random variant of `key` into `dest` at t0, or null if the pool is empty
   * (not loaded yet, failed, or samples are switched off).
   */
  _sample(v, key, dest, t0, k = 1, delay = 0) {
    const pool = this.bank?.[key]
    if (!pool || !pool.bufs.length || !(CFG.sfxSamples > 0)) return null
    const { buf, norm, peak } = pool.bufs[(Math.random() * pool.bufs.length) | 0]
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    // Tape-style pitch: a higher rate is a higher, shorter, snappier shot. The
    // pool's base pitch is a CFG key so it has a slider and can be tuned live.
    const base = pool.spec.pitch ? (CFG[pool.spec.pitch] ?? 1) : 1
    src.playbackRate.value = base * (1 + (Math.random() * 2 - 1) * pool.spec.jitter)
    const g = this.ctx.createGain()
    const mix = pool.spec.mix ? (CFG[pool.spec.mix] ?? 1) : 1
    if (mix <= 0) return null
    g.gain.value = Math.min(norm * pool.spec.gain * k * mix, 0.95 / peak)
    src.connect(g)
    g.connect(dest)
    v.nodes.push(src, g)
    src.start(t0 + delay)
    const cap = pool.spec.maxDur
    if (cap && buf.duration / src.playbackRate.value > cap) {
      const end = t0 + delay + cap
      g.gain.setValueAtTime(g.gain.value, end - 0.15)
      g.gain.linearRampToValueAtTime(0, end)
      src.stop(end + 0.01)
      src.capped = cap // longer() reads this, so the voice frees when it really ends
    }
    return src
  }

  // ------------------------------------------------------------------- graph

  /** `ctx` is for the tests: an OfflineAudioContext renders the same graph. */
  _build(ctx = new AC({ latencyHint: 'interactive' })) {
    this.ctx = ctx

    this.master = ctx.createGain()
    this.master.gain.value = CFG.sfxVolume
    // A soft clipper on the bus, not a mixing tool. A sniper round landing on an
    // AR burst on a kill confirm stacks four transients into one sample, and the
    // difference between a rounded peak and a clipped one is the difference
    // between "heavy" and "broken speaker". Dead linear below 0.8, so ordinary
    // play never touches it. NOT a DynamicsCompressorNode: Chrome's measured
    // 16 dB of reduction on a lone AR round peaking at 0.33 with the threshold
    // at -4 dB — it flattened exactly the transients this pass is about.
    try {
      const clip = ctx.createWaveShaper()
      const N = 2048, K = 0.8, curve = new Float32Array(N)
      for (let i = 0; i < N; i++) {
        const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x)
        curve[i] = a <= K ? x : Math.sign(x) * (K + (1 - K) * Math.tanh((a - K) / (1 - K)))
      }
      clip.curve = curve
      clip.oversample = '2x'
      this.master.connect(clip)
      clip.connect(ctx.destination)
      this.limiter = clip
    } catch {
      this.master.connect(ctx.destination)
    }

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

  /**
   * The voice cap, with a reserve. Everything ELSE — other players' guns,
   * impacts, explosions — is refused once the mix is three-quarters full, so
   * the last quarter is always free for the sounds that are about YOU: your
   * own trigger, your hit ticks, your kill. In a full room it is a stranger's
   * distant AR round that goes missing, never the hit marker on yours.
   */
  _busy(mine = false) {
    const cap = CFG.sfxVoices * (mine ? 1 : 0.75)
    if (this.live < cap) return false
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

  /**
   * Build helpers. Every sound below is a stack of these two, and each one
   * STARTS its source where it builds it and schedules its own stop — see _ends
   * for why nothing else is allowed to start a source. They return the source,
   * so the caller can hand whichever one stops LAST to _ends as the funeral.
   *
   * `lp` on a tone inserts a lowpass: a raw saw at 1.7 kHz eight times a second
   * is what fatigue sounds like, and filtering it is cheaper than turning it down.
   */
  _tone(v, dest, t0, { type = 'sine', f0, f1 = f0, glide = 0.1, gain, attack = 0.002, dur, lp = 0 }) {
    const ctx = this.ctx
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f0, t0)
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + glide)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    if (lp) {
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = lp
      o.connect(f); f.connect(g)
      v.nodes.push(f)
    } else o.connect(g)
    g.connect(dest)
    v.nodes.push(o, g)
    o.start(t0); o.stop(t0 + dur + 0.02)
    return o
  }

  /**
   * Filtered noise. Looped and stopped by time rather than given a duration:
   * start()'s duration is in BUFFER seconds, so at any playbackRate other than 1
   * it silently disagrees with the envelope, and a 1.3 s tail off a 2 s buffer
   * would run off the end of it from a random offset.
   */
  _hiss(v, dest, t0, { type = 'bandpass', f0, f1 = f0, glide, Q = 1, gain, attack = 0.001, dur, rate = 1 }) {
    const ctx = this.ctx
    const nz = ctx.createBufferSource()
    nz.buffer = this.noise
    nz.loop = true
    nz.playbackRate.value = rate
    const f = ctx.createBiquadFilter()
    f.type = type
    f.Q.value = Q
    f.frequency.setValueAtTime(f0, t0)
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + (glide ?? dur))
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    nz.connect(f); f.connect(g); g.connect(dest)
    v.nodes.push(nz, f, g)
    nz.start(t0, Math.random() * 1.8); nz.stop(t0 + dur + 0.02)
    return nz
  }

  /** Everything that gates a one-shot: a context that can make sound at all. */
  _live() { return this.ok && (this.ctx.state === 'running' || this._offline) }

  // ------------------------------------------------------------- your weapon

  /**
   * The AR, up to 8 a second, so it is built like a drum hit and not like a
   * sound effect: a 15 ms click for the attack, a kick-drum pitch drop for the
   * punch you feel in the mouse hand, and a lowpassed zap on top for the energy
   * weapon. The whole thing is gone in 120 ms, because anything with a tail at
   * 8 Hz fuses into a drone of its own. Pitch is jittered +-6% per round so a
   * held burst reads as a string of shots, not one buzzing note.
   *
   * Not panned: it is your own gun, it is at the listener by definition.
   * `_lastLaser` refuses a second shot inside 25 ms — two fire() calls landing on
   * one frame are one sound, and doubling it is a 6 dB spike.
   */
  laser() {
    if (!this._live() || this._busy(true)) return
    const t0 = this.ctx.currentTime
    if (t0 - this._lastLaser < 0.025) return
    this._lastLaser = t0
    const v = this._voice('laser')
    const out = this._out(v, 0.28)
    return this._ends(v, this._arSample(v, out, t0, 1) ?? this._arShot(v, out, t0, 1))
  }

  /**
   * Recorded AR round: the rifle, the pitched-down laser, and a tight boom —
   * an M4 round's body plus a 105 -> 46 Hz kick, both scaled by arBass and
   * neither touched by arPitch. 120 ms at most, so a held trigger stays a
   * string of punches rather than a drone.
   */
  _arSample(v, dest, t0, k) {
    const gun = this._sample(v, 'ar', dest, t0, k)
    if (!gun) return null
    const bass = CFG.arBass ?? 1
    let last = longer(gun, this._sample(v, 'arLaser', dest, t0, k))
    last = longer(last, this._sample(v, 'arBoom', dest, t0, k))
    if (bass > 0) this._tone(v, dest, t0, { f0: 105, f1: 46, glide: 0.07, gain: 0.32 * bass * k, attack: 0.002, dur: 0.12 })
    return last
  }

  /** The AR's round, into any destination — your ears, or a panner (shotAt). */
  _arShot(v, dest, t0, k) {
    const j = 0.94 + Math.random() * 0.12
    this._hiss(v, dest, t0, { type: 'highpass', f0: 3200, gain: 0.2 * k, attack: 0.0006, dur: 0.018, rate: 1.4 })
    this._tone(v, dest, t0, { f0: 210 * j, f1: 62, glide: 0.05, gain: 0.34 * k, attack: 0.0015, dur: 0.075 })
    this._tone(v, dest, t0, { type: 'sawtooth', f0: 1750 * j, f1: 250 * j, glide: 0.06,
      gain: 0.11 * k, attack: 0.001, dur: 0.085, lp: 4200 })
    // The breath of the action cycling — a hint of mechanism under the energy.
    return this._hiss(v, dest, t0 + 0.004, { f0: 950 * j, f1: 320, Q: 0.8, gain: 0.07 * k, attack: 0.004, dur: 0.12 })
  }

  /**
   * The pistol (2026-10-23). It took the AR's round and so the AR's sample, and
   * by ear it WAS the AR, slowed down. Synthesised instead, and built to be the
   * opposite of both rifles: one crack with nothing after it. The AR is a
   * recorded rattle with a laser under it and the sniper is a boom with a room
   * on the end; this is a 2 ms highpass snap, a hard 1.8 kHz bark, a sub punch
   * dropping 170 -> 44 Hz that lands in the wrist, and the slide slamming home
   * 40 ms later — the one mechanical detail, and the thing that says "handgun".
   * Barely any reverb: at 4.5 a second a tail would make it a slow AR again.
   */
  pistol() {
    if (!this._live() || this._busy(true)) return
    const t0 = this.ctx.currentTime
    if (t0 - this._lastLaser < 0.025) return
    this._lastLaser = t0
    const v = this._voice('pistol')
    const out = this._out(v, 0.12)
    return this._ends(v, this._pistolShot(v, out, t0, 1))
  }

  _pistolShot(v, dest, t0, k) {
    const j = 0.96 + Math.random() * 0.08
    // Crack: broad and very short, then a narrow bark under it. Drier than the
    // sniper's (12 ms against 30) and pitched lower, so it is a slap, not a whip.
    this._hiss(v, dest, t0, { type: 'highpass', f0: 2600, gain: 0.55 * k, attack: 0.0003, dur: 0.012, rate: 1.5 })
    this._hiss(v, dest, t0, { f0: 1800 * j, f1: 900, glide: 0.04, Q: 1.6, gain: 0.42 * k, attack: 0.0005, dur: 0.05 })
    // Weight. Shorter than the sniper's and higher at the top, so it punches
    // rather than rolls.
    this._tone(v, dest, t0, { f0: 170 * j, f1: 44, glide: 0.08, gain: 0.95 * k, attack: 0.0015, dur: 0.2 })
    this._tone(v, dest, t0, { type: 'square', f0: 320 * j, f1: 110, glide: 0.03, gain: 0.08 * k, attack: 0.001, dur: 0.05, lp: 1400 })
    // The slide: a knock and a tick, 40 ms on.
    this._hiss(v, dest, t0 + 0.04, { f0: 3400 * j, Q: 4, gain: 0.07 * k, attack: 0.0005, dur: 0.018 })
    this._tone(v, dest, t0 + 0.04, { type: 'triangle', f0: 620 * j, f1: 380, glide: 0.02, gain: 0.05 * k, attack: 0.001, dur: 0.03 })
    // Gas, short. The longest thing here at 0.22 s, so it owns the funeral.
    return this._hiss(v, dest, t0 + 0.003, { type: 'lowpass', f0: 2200, f1: 260, glide: 0.15, Q: 0.7, gain: 0.24 * k, attack: 0.002, dur: 0.22, rate: 0.9 })
  }

  /**
   * The sniper. It fires once a second at most, so it gets everything the AR is
   * not allowed: a supersonic crack on the front (two layers, a broad highpass
   * snap and a narrow 5 kHz whip), a blast of lowpassed noise, a sub thump you
   * feel more than hear dropping 95 -> 42 Hz, a filtered saw for the metal of
   * the receiver, and then 1.3 s of room — three inharmonic partials ringing
   * like the plating, a low rumble rolling off, and two slapback echoes off the
   * far walls of a 264 m box. The shared reverb adds the rest.
   */
  rifle() {
    if (!this._live() || this._busy(true)) return
    const t0 = this.ctx.currentTime
    const v = this._voice('rifle')
    const out = this._out(v, 0.6)
    return this._ends(v, this._sniperSample(v, out, t0, 1) ?? this._sniperShot(v, out, t0, 1))
  }

  /**
   * Recorded sniper round: the rifle, the pitched-down laser, and the boom —
   * a low explosion plus a 62 -> 32 Hz sub thump, both scaled by sniperBass and
   * neither touched by sniperPitch. The COD sniper is mostly this layer.
   */
  _sniperSample(v, dest, t0, k) {
    const gun = this._sample(v, 'sniper', dest, t0, k)
    if (!gun) return null
    const bass = CFG.sniperBass ?? 1
    let last = longer(gun, this._sample(v, 'sniperLaser', dest, t0, k))
    last = longer(last, this._sample(v, 'sniperBoom', dest, t0, k))
    if (bass > 0) this._tone(v, dest, t0, { f0: 62, f1: 32, glide: 0.35, gain: 0.45 * bass * k, attack: 0.004, dur: 0.55 })
    return last
  }

  _sniperShot(v, dest, t0, k) {
    const j = 0.97 + Math.random() * 0.06
    // Crack.
    this._hiss(v, dest, t0, { type: 'highpass', f0: 2500, gain: 0.42 * k, attack: 0.0005, dur: 0.03, rate: 1.3 })
    this._hiss(v, dest, t0, { f0: 5200, Q: 2.2, gain: 0.2 * k, attack: 0.0005, dur: 0.06 })
    // Blast and body.
    this._hiss(v, dest, t0, { type: 'lowpass', f0: 2600, f1: 280, glide: 0.25, Q: 0.7, gain: 0.34 * k, attack: 0.002, dur: 0.36, rate: 0.8 })
    this._tone(v, dest, t0, { f0: 95 * j, f1: 42, glide: 0.3, gain: 0.55 * k, attack: 0.003, dur: 0.46 })
    this._tone(v, dest, t0, { type: 'sawtooth', f0: 430 * j, f1: 72 * j, glide: 0.2, gain: 0.13 * k, attack: 0.002, dur: 0.3, lp: 1500 })
    // Ring. Inharmonic on purpose: harmonic partials read as a note, these read
    // as struck metal.
    for (const [f, g] of [[1320, 0.02], [1987, 0.016], [2893, 0.012]]) {
      this._tone(v, dest, t0 + 0.004, { f0: f * j, gain: g * k, attack: 0.008, dur: 1.1 })
    }
    // Slapback off the far walls.
    this._hiss(v, dest, t0 + 0.19, { type: 'highpass', f0: 1600, gain: 0.07 * k, attack: 0.003, dur: 0.07 })
    this._hiss(v, dest, t0 + 0.38, { type: 'highpass', f0: 1300, gain: 0.035 * k, attack: 0.004, dur: 0.09 })
    // The room rolling it off. Longest thing here, so it owns the funeral.
    return this._hiss(v, dest, t0 + 0.02, { f0: 620, f1: 170, glide: 1.2, Q: 0.6, gain: 0.09 * k, attack: 0.05, dur: 1.3, rate: 0.7 })
  }

  /**
   * Someone ELSE'S gun, at their position. The same synthesis as your own —
   * recognising the sniper by ear across the room is information — only panned,
   * and a touch quieter at source so your own trigger stays on top of the mix.
   *
   * Capped as a whole rather than per shooter: seven ARs at 8 Hz is 56 voices a
   * second, and past about 30 a second they are one texture anyway. A dropped
   * remote AR round costs nothing you can hear; the sniper is never refused by
   * this gate (only by the voice cap).
   */
  shotAt(kind, at) {
    if (!this._live() || !at || this._busy()) return
    const t0 = this.ctx.currentTime
    const sniper = kind === 'SNIPER'
    if (!sniper) {
      if (t0 - (this._lastRemote ?? -1) < 0.033) return
      this._lastRemote = t0
    }
    const v = this._voice('shotAt:' + kind.toLowerCase())
    const pan = this._pan(v, at)
    return this._ends(v, sniper
      ? this._sniperSample(v, pan, t0, 1.1) ?? this._sniperShot(v, pan, t0, 1.1)
      : kind === 'PISTOL' ? this._pistolShot(v, pan, t0, 0.65)
      : this._arSample(v, pan, t0, 0.85) ?? this._arShot(v, pan, t0, 0.85))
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

  /**
   * A target coming apart, at the target. `size` 1 = a drone, 0.5 = a splash.
   * Three layers: a sharp crackle on the front, a noise burst sweeping down, and
   * a sine drop for a body — noise alone is a hiss, not a thing breaking.
   */
  /**
   * Something got hit, at `at`. `kind` says what: 'blast' a drone dying,
   * 'ping' a round into a drone that survives it, 'ricochet' a round into the
   * room. Left out, it is read off the size the way the synth always was.
   */
  pop(at, size = 1, kind = null) {
    if (!this._live() || this._busy()) return
    const t0 = this.ctx.currentTime
    const v = this._voice('pop')
    const pan = this._pan(v, at)
    const rec = this._sample(v, kind ?? (size >= 0.9 ? 'blast' : 'ricochet'), pan, t0, Math.min(1.2, 0.6 + size * 0.4))
    if (rec) return this._ends(v, rec)
    const dur = 0.3 * size + 0.1
    this._hiss(v, pan, t0, { type: 'highpass', f0: 3800, gain: 0.22 * size, attack: 0.0006, dur: 0.03, rate: 1.3 })
    this._tone(v, pan, t0, { f0: 320 * size + 60, f1: 60, glide: dur * 0.8, gain: 0.32 * size, attack: 0.002, dur })
    return this._ends(v, this._hiss(v, pan, t0, { f0: 2600, f1: 180, Q: 0.9, gain: 0.38 * size, attack: 0.001, dur: dur + 0.03 }))
  }

  /**
   * The hitmarker: "that one connected", on the same frame the crosshair ticks.
   * 2D, because it is a message to you and not a sound in the room. Tiny and
   * bright — a 3.4 kHz ping on a 6 kHz click, 35 ms — so it sits above every
   * gun in the mix and still stays pleasant at 8 a second. Jittered 3% so a
   * burst of hits is a patter, not a buzz.
   *
   * killed: heavier. A second, higher tick 45 ms on and a low "tunk" under it,
   * the difference between chipping armour and punching through it.
   */
  hitMarker(killed = false) {
    if (!this._live() || this._busy(true)) return
    const t0 = this.ctx.currentTime
    const j = 0.97 + Math.random() * 0.06
    const v = this._voice(killed ? 'hitMarker:kill' : 'hitMarker')
    const out = this._out(v, 0.08)
    this._hiss(v, out, t0, { f0: 6200, Q: 3, gain: 0.12, attack: 0.0005, dur: 0.02 })
    let last = this._tone(v, out, t0, { type: 'triangle', f0: 3400 * j, f1: 3100 * j, glide: 0.03, gain: 0.18, attack: 0.0008, dur: 0.04 })
    if (killed) {
      this._tone(v, out, t0, { type: 'triangle', f0: 1150, f1: 700, glide: 0.08, gain: 0.16, attack: 0.001, dur: 0.1 })
      last = this._tone(v, out, t0 + 0.045, { type: 'triangle', f0: 4300 * j, gain: 0.11, attack: 0.0008, dur: 0.07 })
    }
    return this._ends(v, last)
  }

  /**
   * The kill confirm. A crunch and a low pop for the weight, then a bright
   * rising fifth (A5 -> E6) for the reward — the part your hindbrain learns to
   * want. Not panned: the drone's own pop() is already in the room; this is the
   * scoreboard talking.
   */
  hit() {
    if (!this._live() || this._busy(true)) return
    const t0 = this.ctx.currentTime
    const v = this._voice('hit')
    const out = this._out(v, 0.25)
    this._hiss(v, out, t0, { type: 'lowpass', f0: 3200, f1: 380, glide: 0.15, Q: 1.2, gain: 0.26, attack: 0.001, dur: 0.18, rate: 0.7 })
    const low = this._tone(v, out, t0, { f0: 190, f1: 52, glide: 0.12, gain: 0.4, attack: 0.002, dur: 0.22 })
    // The rising chime is the most arcade thing in the file. With recordings
    // on, the drone's own crunch is the reward and the chime stays out of it.
    if (CFG.sfxSamples > 0 && this.bank?.blast?.bufs.length) return this._ends(v, low)
    this._tone(v, out, t0 + 0.03, { type: 'triangle', f0: 880, gain: 0.085, attack: 0.004, dur: 0.22 })
    return this._ends(v, this._tone(v, out, t0 + 0.1, { type: 'triangle', f0: 1318.5, gain: 0.095, attack: 0.004, dur: 0.38 }))
  }

  /**
   * Taking a hit. A low thud, an octave and a half below anything your own gun
   * makes, so there is never a frame where you have to work out whose shot that
   * was — and panned at the bolt's origin, which is the same information the
   * screen-edge threat marker carries. A short muffled clank on top says it hit
   * armour, which is what the suit is.
   */
  damage(at, size = 1) {
    if (!this._live()) return
    const t0 = this.ctx.currentTime
    const v = this._voice('damage')
    const dest = at ? this._pan(v, at) : this._out(v, 0.5)
    const rec = this._sample(v, 'flesh', dest, t0, size)
    if (rec) {
      // A low sub under the impact: in a helmet, a hit is felt as much as heard.
      this._tone(v, dest, t0, { f0: 90, f1: 40, glide: 0.25, gain: 0.25 * size, attack: 0.006, dur: 0.28 })
      return this._ends(v, rec)
    }
    this._hiss(v, dest, t0, { type: 'lowpass', f0: 900, f1: 120, glide: 0.2, gain: 0.3 * size, attack: 0.001, dur: 0.22 })
    this._tone(v, dest, t0, { type: 'square', f0: 640, f1: 380, glide: 0.06, gain: 0.05 * size, attack: 0.001, dur: 0.09, lp: 1400 })
    return this._ends(v, this._tone(v, dest, t0, { f0: 110, f1: 42, glide: 0.28, gain: 0.55 * size, attack: 0.008, dur: 0.34 }))
  }

  /**
   * Something materialising at `at` — a drone respawning, a player dropping in.
   * A bandpassed whoosh opening upward over 0.45 s under a rising sine, and a
   * sparkle of bright noise at the top: the arrival, panned, so you hear WHERE
   * the new threat is before you have turned to see it.
   */
  warpIn(at) {
    if (!this._live() || !at || this._busy()) return
    const t0 = this.ctx.currentTime
    const v = this._voice('warpIn')
    const pan = this._pan(v, at)
    const rec = this._sample(v, 'warp', pan, t0)
    if (rec) return this._ends(v, rec)
    this._hiss(v, pan, t0, { f0: 300, f1: 3600, glide: 0.45, Q: 2, gain: 0.26, attack: 0.38, dur: 0.55 })
    this._tone(v, pan, t0, { f0: 420, f1: 1680, glide: 0.45, gain: 0.07, attack: 0.33, dur: 0.6 })
    this._tone(v, pan, t0, { f0: 633, f1: 2530, glide: 0.45, gain: 0.04, attack: 0.33, dur: 0.6 })
    return this._ends(v, this._hiss(v, pan, t0 + 0.42, { type: 'highpass', f0: 5000, gain: 0.13, attack: 0.004, dur: 0.2 }))
  }

  /**
   * You died. 2D, and deliberately muffled: a sub thud dropping to 30 Hz under
   * a lowpassed crunch, and then a thin beating ring (1760 vs 1767 Hz, a 7 Hz
   * wobble) — the tinnitus of taking one too many. Never busy-gated: it is the
   * one sound you must not lose.
   */
  playerDown() {
    if (!this._live()) return
    const t0 = this.ctx.currentTime
    const v = this._voice('playerDown')
    const out = this._out(v, 0.4)
    this._tone(v, out, t0, { f0: 72, f1: 30, glide: 0.6, gain: 0.6, attack: 0.006, dur: 0.9 })
    this._hiss(v, out, t0, { type: 'lowpass', f0: 500, f1: 80, glide: 0.5, gain: 0.32, attack: 0.002, dur: 0.7 })
    this._tone(v, out, t0 + 0.05, { f0: 1760, gain: 0.035, attack: 0.08, dur: 1.4 })
    return this._ends(v, this._tone(v, out, t0 + 0.05, { f0: 1767, gain: 0.035, attack: 0.08, dur: 1.4 }))
  }

  /**
   * YOUR KILL (2026-10-08). The one sound in the game built to be wanted: what
   * the CoD hitmarker and the CS headshot dink have in common is that they are
   * short, sharp, saturated and the same every time, and that they cut through
   * a firefight. Four layers, all at once, 2D because it is a message to you:
   *   - a stapler-sharp transient on top (a few ms of bright noise),
   *   - a metallic ping (the recorded drone ping, an armour plate giving),
   *   - a sub thump you feel more than hear,
   *   - and a bright two-note ring that hangs a moment, the reward.
   * Never busy-gated and never jittered.
   */
  kill() {
    if (!this._live()) return
    const t0 = this.ctx.currentTime
    const v = this._voice('kill')
    const out = this._out(v, 0.18)
    this._hiss(v, out, t0, { type: 'highpass', f0: 4200, gain: 0.5, attack: 0.0004, dur: 0.012 })
    this._hiss(v, out, t0, { f0: 2400, Q: 2.5, gain: 0.3, attack: 0.0005, dur: 0.035 })
    this._sample(v, 'ping', out, t0, 1.1)
    this._tone(v, out, t0, { f0: 110, f1: 38, glide: 0.18, gain: 0.85, attack: 0.002, dur: 0.38 })
    this._tone(v, out, t0, { type: 'square', f0: 220, f1: 90, glide: 0.06, gain: 0.07, attack: 0.001, dur: 0.07, lp: 1800 })
    this._tone(v, out, t0 + 0.012, { type: 'triangle', f0: 1760, gain: 0.11, attack: 0.002, dur: 0.32 })
    return this._ends(v, this._tone(v, out, t0 + 0.012, { type: 'triangle', f0: 2637, gain: 0.08, attack: 0.002, dur: 0.42 }))
  }

  /**
   * Another PLAYER dying, at their position. A drone pop scaled up with more of
   * everything: a crackle, a deep sub, a long bandpass sweep down, and a tail of
   * debris noise — a person coming apart has to be unmistakably bigger than a
   * drone doing the same.
   */
  frag(at) {
    // Priority since 2026-10-08: a corpse coming apart is the end of a kill,
    // and it used to be the first thing a busy firefight dropped.
    if (!this._live() || !at || this._busy(true)) return
    const t0 = this.ctx.currentTime
    const v = this._voice('frag')
    const pan = this._pan(v, at)
    const rec = this._sample(v, 'boom', pan, t0, 1)
    if (rec) return this._ends(v, rec)
    this._hiss(v, pan, t0, { type: 'highpass', f0: 3000, gain: 0.3, attack: 0.0006, dur: 0.07, rate: 1.2 })
    this._hiss(v, pan, t0, { f0: 3000, f1: 150, glide: 0.5, Q: 0.9, gain: 0.5, attack: 0.001, dur: 0.55 })
    this._tone(v, pan, t0, { f0: 150, f1: 36, glide: 0.4, gain: 0.6, attack: 0.003, dur: 0.5 })
    return this._ends(v, this._hiss(v, pan, t0 + 0.05, { f0: 1200, Q: 1, gain: 0.07, attack: 0.05, dur: 0.9, rate: 0.9 }))
  }

  // ----------------------------------------------------------- jump and land

  /** The commit: a lowpass sweep opening upward under a rising body tone. */
  /** Your pilot's "hup!" as they push off. 2D: it is your own voice. */
  hup() {
    if (!this._live() || this._busy(true)) return
    const v = this._voice('hup')
    // Wet like the jump and landing sounds (0.7-0.8): it is said inside a
    // 264 m metal box, and dry it sounded like it was in your ear.
    const rec = this._sample(v, 'hup', this._out(v, CFG.hupVerb), this.ctx.currentTime)
    if (rec) return this._ends(v, rec)
    v.free()
  }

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
    // Nearly doubled 2026-10-07 alongside the stronger, unlimited thruster: the
    // playtest could not tell whether it was firing.
    this._thrustGain.gain.setTargetAtTime(0.16 * want + 0.0001, t, 0.025)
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
  'pistol', 'rifle', 'shotAt', 'overheat', 'swap',
  'pop', 'hit', 'hitMarker', 'kill', 'hup', 'damage', 'warpIn', 'playerDown', 'frag',
  'launch', 'land', 'thrust', 'tick', 'resume', 'listen']) {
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
