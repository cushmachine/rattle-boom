// Shared instruments for the Rattle Boom trailer scores: score.js (v4, 30 s) and
// score-v5.js (v5, 41.25 s). Every instrument draws from the one seeded rnd(): moving or
// reordering calls changes every later note, so a change here re-checks the v4 render.
// window.scoreKit(ctx) builds the buses on an OfflineAudioContext and returns the
// instruments and helpers; a score calls it first, then schedules its notes.

window.scoreKit = function scoreKit(ctx) {
  const SR = ctx.sampleRate
  const BPM = 128, B = 60 / BPM, BAR = 4 * B, S16 = B / 4
  const at = (bar, beat = 0, s16 = 0) => (bar - 1) * BAR + beat * B + s16 * S16
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12)

  // seeded random so every render is the same render
  let seed = 0x5eed1234
  const rnd = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rr = (a, b) => a + (b - a) * rnd()

  // ---------------------------------------------------------------- buffers
  const noiseBuf = (() => {
    const n = SR * 4, b = ctx.createBuffer(2, n, SR)
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1 }
    return b
  })()
  function noise(t0, t1, { stereo = false } = {}) {
    const s = ctx.createBufferSource()
    s.buffer = noiseBuf
    s.loop = true
    const off = rr(0, 3)
    s.start(t0, off)
    s.stop(t1 + 0.05)
    if (stereo) return s
    // mono: take one channel
    const sp = ctx.createChannelSplitter(2), g = ctx.createGain()
    s.connect(sp); sp.connect(g, rnd() < 0.5 ? 0 : 1)
    g.channelCount = 1; g.channelCountMode = 'explicit'
    return g
  }

  function makeIR(seconds, rt60, b0, b1, pre = 0.018) {
    const len = Math.floor(SR * seconds), buf = ctx.createBuffer(2, len, SR)
    const pd = Math.floor(pre * SR)
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c)
      let y = 0, y2 = 0
      for (let i = 0; i < len; i++) {
        if (i < pd) { d[i] = 0; continue }
        const t = (i - pd) / SR, k = (i - pd) / (len - pd)
        const a = b0 + (b1 - b0) * Math.sqrt(k)
        const x = (rnd() * 2 - 1) * Math.exp(-6.91 * t / rt60)
        y += a * (x - y); y2 += a * (y - y2)          // two poles: darker as it decays
        const fadeIn = Math.min(1, t / 0.012)
        const fadeOut = k > 0.92 ? (1 - k) / 0.08 : 1
        d[i] = (y2 * 0.7 + x * 0.3 * Math.max(0, 1 - k * 4)) * fadeIn * fadeOut
      }
    }
    return buf
  }

  function shaper(drive) {
    const ws = ctx.createWaveShaper(), n = 4096, c = new Float32Array(n)
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(drive * x) / Math.tanh(drive) }
    ws.curve = c; ws.oversample = '4x'
    return ws
  }

  // ------------------------------------------------------------------- buses
  const master = ctx.createGain()
  const masterHP = ctx.createBiquadFilter(); masterHP.type = 'highpass'; masterHP.frequency.value = 24; masterHP.Q.value = 0.6
  master.connect(masterHP); masterHP.connect(ctx.destination)
  const mix = ctx.createGain(); mix.connect(master)

  // reverbs: a hall for most things, a huge dark space for impacts / slow-mo
  const hall = ctx.createConvolver(); hall.buffer = makeIR(4.2, 3.0, 0.55, 0.06)
  const hallIn = ctx.createGain(), hallOut = ctx.createGain()
  const hallHP = ctx.createBiquadFilter(); hallHP.type = 'highpass'; hallHP.frequency.value = 160
  hallIn.connect(hallHP); hallHP.connect(hall); hall.connect(hallOut); hallOut.gain.value = 0.9; hallOut.connect(mix)
  const huge = ctx.createConvolver(); huge.buffer = makeIR(7.5, 6.0, 0.35, 0.03, 0.03)
  const hugeIn = ctx.createGain(), hugeOut = ctx.createGain()
  const hugeHP = ctx.createBiquadFilter(); hugeHP.type = 'highpass'; hugeHP.frequency.value = 90
  hugeIn.connect(hugeHP); hugeHP.connect(huge); huge.connect(hugeOut); hugeOut.gain.value = 0.8; hugeOut.connect(mix)

  // ping-pong delay, dotted eighth
  const dl = ctx.createDelay(2), dr = ctx.createDelay(2)
  dl.delayTime.value = B * 0.75; dr.delayTime.value = B * 0.75
  const dIn = ctx.createGain(), fbL = ctx.createGain(), fbR = ctx.createGain()
  const dLP = ctx.createBiquadFilter(); dLP.type = 'lowpass'; dLP.frequency.value = 3800
  const dHP = ctx.createBiquadFilter(); dHP.type = 'highpass'; dHP.frequency.value = 350
  fbL.gain.value = 0.42; fbR.gain.value = 0.42
  const panL = ctx.createStereoPanner(); panL.pan.value = -0.85
  const panR = ctx.createStereoPanner(); panR.pan.value = 0.85
  dIn.connect(dHP); dHP.connect(dLP); dLP.connect(dl)
  dl.connect(panL); dl.connect(fbL); fbL.connect(dr)
  dr.connect(panR); dr.connect(fbR); fbR.connect(dl)
  const dOut = ctx.createGain(); dOut.gain.value = 0.55
  panL.connect(dOut); panR.connect(dOut); dOut.connect(mix); dOut.connect(hallIn)

  // sidechain bus: bass, pad, arp duck under the kick in the drop
  const duck = ctx.createGain(); duck.connect(mix)
  // drum bus with a little saturation
  const drumDrive = shaper(1.6), drums = ctx.createGain(); drums.gain.value = 0.85
  drumDrive.connect(drums); drums.connect(mix)
  const drumIn = ctx.createGain(); drumIn.connect(drumDrive)

  // route helper: node → (pan) → dest + sends
  function route(node, { dest = mix, pan = 0, dry = 1, hallS = 0, hugeS = 0, delayS = 0 } = {}) {
    let n = node
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); n = p }
    if (dry) { const g = ctx.createGain(); g.gain.value = dry; n.connect(g); g.connect(dest) }
    if (hallS) { const g = ctx.createGain(); g.gain.value = hallS; n.connect(g); g.connect(hallIn) }
    if (hugeS) { const g = ctx.createGain(); g.gain.value = hugeS; n.connect(g); g.connect(hugeIn) }
    if (delayS) { const g = ctx.createGain(); g.gain.value = delayS; n.connect(g); g.connect(dIn) }
    return n
  }

  // envelope helpers (all ramps, no steps: no clicks)
  function perc(param, t, peak, decay, attack = 0.002) {
    param.setValueAtTime(0, t)
    param.linearRampToValueAtTime(peak, t + attack)
    param.exponentialRampToValueAtTime(Math.max(1e-4, peak * 1e-3), t + attack + decay)
    param.linearRampToValueAtTime(0, t + attack + decay + 0.01)
  }
  function osc(type, f, t0, t1, detuneCents = 0) {
    const o = ctx.createOscillator()
    o.type = type; o.frequency.value = f; o.detune.value = detuneCents
    o.start(t0); o.stop(t1 + 0.05)
    return o
  }
  const lp = (f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.Q.value = q; return b }
  const hp = (f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = 'highpass'; b.frequency.value = f; b.Q.value = q; return b }
  const bp = (f, q = 1) => { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; return b }

  // ------------------------------------------------------------- instruments

  // Detuned saw pad. Each note: three saws spread across the stereo field.
  function pad(notes, t0, t1, { att = 2, rel = 1, gain = 0.06, cutoff = 1400, hpf = 120, dest = mix, hallS = 0.5, hugeS = 0, lfo = 0.07 } = {}) {
    const f = lp(cutoff, 0.9), h = hp(hpf), g = ctx.createGain()
    f.connect(h); h.connect(g)
    // slow filter breathing
    const l = osc('sine', lfo, t0, t1 + rel), lg = ctx.createGain(); lg.gain.value = cutoff * 0.25
    l.connect(lg); lg.connect(f.frequency)
    for (const m of notes) {
      for (const [dt, pan] of [[-11, -0.7], [0, 0], [10, 0.7]]) {
        const o = osc('sawtooth', mtof(m), t0, t1 + rel, dt + rr(-3, 3))
        const p = ctx.createStereoPanner(); p.pan.value = pan
        const vg = ctx.createGain(); vg.gain.value = 1 / notes.length
        o.connect(vg); vg.connect(p); p.connect(f)
      }
    }
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + att)
    g.gain.setValueAtTime(gain, Math.max(t0 + att, t1))
    g.gain.linearRampToValueAtTime(0, t1 + rel)
    route(g, { dest, hallS, hugeS })
    return { filter: f, gain: g }
  }

  // Glassy metallic ping: FM bell with inharmonic partials.
  function ping(m, t, vel = 0.5, { pan = 0, hallS = 0.9, hugeS = 0.2, delayS = 0.5, dest = mix, lpf = 9000 } = {}) {
    const f = mtof(m), out = ctx.createGain(), filt = lp(lpf)
    out.gain.value = 0.32
    out.connect(filt)
    const parts = [[1, 1, 3.2], [2.76, 0.35, 1.3], [5.4, 0.16, 0.6], [8.93, 0.07, 0.3], [0.5, 0.18, 2.4]]
    for (const [r, a, d] of parts) {
      const o = osc('sine', f * r, t, t + d + 0.1)
      const g = ctx.createGain()
      perc(g.gain, t, a * vel, d, 0.002)
      o.connect(g); g.connect(out)
    }
    // FM shimmer on the fundamental
    const car = osc('sine', f, t, t + 2.5), mod = osc('sine', f * 3.5, t, t + 2.5)
    const mi = ctx.createGain(); perc(mi.gain, t, f * 1.6, 1.2)
    mod.connect(mi); mi.connect(car.frequency)
    const cg = ctx.createGain(); perc(cg.gain, t, 0.25 * vel, 2.2)
    car.connect(cg); cg.connect(out)
    route(filt, { dest, pan, hallS, hugeS, delayS })
  }

  function kick(t, vel = 1, { dest = drumIn, lpf = 0, hugeS = 0, dec = 0.42 } = {}) {
    const o = osc('sine', 160, t, t + 0.7)
    o.frequency.setValueAtTime(170, t)
    o.frequency.exponentialRampToValueAtTime(52, t + 0.09)
    o.frequency.exponentialRampToValueAtTime(42, t + 0.5)
    const g = ctx.createGain(); perc(g.gain, t, vel, dec, 0.0015)
    o.connect(g)
    // beater click
    const n = noise(t, t + 0.03), nb = bp(3200, 0.8), ng = ctx.createGain()
    perc(ng.gain, t, 0.42 * vel, 0.014, 0.0005)
    n.connect(nb); nb.connect(ng)
    // a little body saturation
    const sum = ctx.createGain(); g.connect(sum); ng.connect(sum)
    let out = sum
    if (lpf) { const f = lp(lpf); sum.connect(f); out = f }
    route(out, { dest, hugeS })
  }

  function snare(t, vel = 1, { hallS = 0.45, hugeS = 0.12, pan = 0, pitch = 1, dest = drumIn, tail = 0.22 } = {}) {
    const body = osc('triangle', 200 * pitch, t, t + 0.25)
    body.frequency.setValueAtTime(240 * pitch, t)
    body.frequency.exponentialRampToValueAtTime(170 * pitch, t + 0.06)
    const bg = ctx.createGain(); perc(bg.gain, t, 0.55 * vel, 0.12, 0.001)
    body.connect(bg)
    const n = noise(t, t + tail + 0.1), h = hp(900), pk = ctx.createBiquadFilter()
    pk.type = 'peaking'; pk.frequency.value = 3200; pk.gain.value = 5; pk.Q.value = 0.8
    const ng = ctx.createGain(); perc(ng.gain, t, 0.95 * vel, tail, 0.001)
    n.connect(h); h.connect(pk); pk.connect(ng)
    // clap layer: three micro bursts
    const c = noise(t, t + 0.2), cb = bp(1500, 1.1), cg = ctx.createGain()
    cg.gain.setValueAtTime(0, t)
    for (const o of [0, 0.011, 0.023]) {
      cg.gain.linearRampToValueAtTime(0.6 * vel, t + o + 0.001)
      cg.gain.linearRampToValueAtTime(0.1 * vel, t + o + 0.009)
    }
    cg.gain.exponentialRampToValueAtTime(1e-4, t + 0.18)
    c.connect(cb); cb.connect(cg)
    const sum = ctx.createGain(); bg.connect(sum); ng.connect(sum); cg.connect(sum)
    route(sum, { dest, pan, hallS, hugeS })
  }

  function tom(t, f0, vel = 1, pan = 0) {
    const o = osc('sine', f0, t, t + 0.8)
    o.frequency.setValueAtTime(f0 * 1.7, t)
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.07)
    const g = ctx.createGain(); perc(g.gain, t, 0.9 * vel, 0.55, 0.001)
    o.connect(g)
    const n = noise(t, t + 0.1), nb = bp(f0 * 5, 1.2), ng = ctx.createGain()
    perc(ng.gain, t, 0.3 * vel, 0.05, 0.001)
    n.connect(nb); nb.connect(ng)
    const sum = ctx.createGain(); g.connect(sum); ng.connect(sum)
    route(sum, { dest: drumIn, pan, hallS: 0.35, hugeS: 0.1 })
  }

  function hat(t, vel = 0.3, open = false, pan = 0) {
    const d = open ? 0.26 : 0.035
    const n = noise(t, t + d + 0.05), h = hp(open ? 6500 : 7800, 0.8), g = ctx.createGain()
    perc(g.gain, t, vel, d, 0.0008)
    n.connect(h); h.connect(g)
    route(g, { dest: mix, pan, hallS: open ? 0.15 : 0.06 })
  }

  function crash(t, vel = 1, len = 2.5, { hallS = 0.35, hugeS = 0.15 } = {}) {
    const sum = ctx.createGain()
    for (const pan of [-0.6, 0.6]) {
      const n = noise(t, t + len + 0.1), h = hp(3800, 0.6), g = ctx.createGain()
      perc(g.gain, t, 0.5 * vel, len, 0.002)
      const p = ctx.createStereoPanner(); p.pan.value = pan
      n.connect(h); h.connect(g); g.connect(p); p.connect(sum)
    }
    // 808-style metallic partials
    const mg = ctx.createGain(), mb = bp(8200, 0.9), mh = hp(5200)
    perc(mg.gain, t, 0.12 * vel, len * 0.7, 0.002)
    for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) { const o = osc('square', f * 1.9, t, t + len); o.connect(mb) }
    mb.connect(mh); mh.connect(mg); mg.connect(sum)
    route(sum, { dest: mix, hallS, hugeS })
  }

  // Brass-like braam: stacked detuned saws through a slamming lowpass + drive.
  function braam(t, root, vel = 1, len = 3, { hugeS = 0.35, hallS = 0.3, voicing = [0, 12, 19, 24], dest = mix } = {}) {
    const f = lp(120, 2.2), dr = shaper(2.4), g = ctx.createGain()
    f.frequency.setValueAtTime(110, t)
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.11)
    f.frequency.exponentialRampToValueAtTime(700, t + 0.9)
    f.frequency.exponentialRampToValueAtTime(180, t + len)
    for (const iv of voicing) {
      for (const [dt, pan] of [[-14, -0.65], [-4, -0.2], [5, 0.2], [13, 0.65]]) {
        const o = osc('sawtooth', mtof(root + iv), t, t + len + 0.2, dt)
        o.detune.setValueAtTime(dt - 70, t)
        o.detune.linearRampToValueAtTime(dt, t + 0.2)
        const p = ctx.createStereoPanner(); p.pan.value = mtof(root + iv) < 110 ? pan * 0.15 : pan // keep the low end mono
        const vg = ctx.createGain(); vg.gain.value = 1 / (voicing.length * 2.2)
        o.connect(vg); vg.connect(p); p.connect(f)
      }
    }
    // sub sine under it
    const s = osc('sine', mtof(root), t, t + len + 0.2), sg = ctx.createGain()
    s.connect(sg); sg.gain.value = 0.5
    sg.connect(g)
    f.connect(dr); dr.connect(g)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vel, t + 0.025)
    g.gain.setValueAtTime(vel, t + 0.06)
    const dEnd = Math.min(0.9, len * 0.45), hEnd = Math.max(dEnd + 0.05, len - 0.6)
    g.gain.exponentialRampToValueAtTime(vel * 0.55, t + dEnd)
    g.gain.exponentialRampToValueAtTime(vel * 0.45, t + hEnd)
    g.gain.linearRampToValueAtTime(0, t + len)
    route(g, { dest, hallS, hugeS })
  }

  function subDrop(t, f0, f1, dur, vel = 1, dest = mix) {
    const o = osc('sine', f0, t, t + dur + 0.2)
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vel, t + 0.004)
    g.gain.setValueAtTime(vel, t + 0.05)
    g.gain.exponentialRampToValueAtTime(vel * 0.03, t + dur + 0.05)
    g.gain.linearRampToValueAtTime(0, t + dur + 0.15)
    o.connect(g)
    route(g, { dest })
  }

  function impact(t, vel = 1, { lpf = 1600, hugeS = 0.5, hallS = 0.2, sub = 0.9 } = {}) {
    const n = noise(t, t + 1.0, { stereo: true }), f = lp(lpf, 0.8), g = ctx.createGain()
    perc(g.gain, t, 0.9 * vel, 0.45, 0.001)
    n.connect(f); f.connect(g)
    route(g, { dest: mix, hugeS, hallS })
    if (sub) subDrop(t, 62, 30, 1.6, sub * vel)
  }

  // Noise swell that ends exactly on tEnd (a reverse-cymbal feel).
  function swellInto(tEnd, dur, vel = 0.4, { f0 = 800, f1 = 9000, pan0 = 0, pan1 = 0, hallS = 0.2 } = {}) {
    const t0 = tEnd - dur
    const n = noise(t0, tEnd), f = bp(f0, 1.4), g = ctx.createGain(), p = ctx.createStereoPanner()
    f.frequency.setValueAtTime(f0, t0)
    f.frequency.exponentialRampToValueAtTime(f1, tEnd)
    g.gain.setValueAtTime(1e-4, t0)
    g.gain.exponentialRampToValueAtTime(vel, tEnd - 0.004)
    g.gain.linearRampToValueAtTime(0, tEnd)
    p.pan.setValueAtTime(pan0, t0); p.pan.linearRampToValueAtTime(pan1, tEnd)
    n.connect(f); f.connect(g); g.connect(p)
    route(p, { dest: mix, hallS })
  }

  function whoosh(t0, t1, vel = 0.3, { f0 = 2500, f1 = 400, pan0 = -0.8, pan1 = 0.8, hallS = 0.3, hugeS = 0.1 } = {}) {
    const n = noise(t0, t1), f = bp(f0, 1.6), g = ctx.createGain(), p = ctx.createStereoPanner()
    f.frequency.setValueAtTime(f0, t0)
    f.frequency.exponentialRampToValueAtTime(f1, t1)
    const mid = t0 + (t1 - t0) * 0.3
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(vel, mid)
    g.gain.exponentialRampToValueAtTime(1e-3, t1)
    g.gain.linearRampToValueAtTime(0, t1 + 0.01)
    p.pan.setValueAtTime(pan0, t0); p.pan.linearRampToValueAtTime(pan1, t1)
    n.connect(f); f.connect(g); g.connect(p)
    route(p, { dest: mix, hallS, hugeS })
  }

  // Tension riser: noise band and a gliding saw pair, with a tremolo that speeds up.
  function riser(t0, t1, vel = 0.4) {
    const sum = ctx.createGain()
    const n = noise(t0, t1, { stereo: true }), f = bp(250, 2.5), ng = ctx.createGain()
    f.frequency.setValueAtTime(250, t0)
    f.frequency.exponentialRampToValueAtTime(7500, t1)
    ng.gain.setValueAtTime(1e-4, t0)
    ng.gain.exponentialRampToValueAtTime(0.8, t1 - 0.01)
    ng.gain.linearRampToValueAtTime(0, t1)
    n.connect(f); f.connect(ng); ng.connect(sum)
    const sl = lp(400, 3), sg = ctx.createGain()
    sl.frequency.setValueAtTime(300, t0); sl.frequency.exponentialRampToValueAtTime(4000, t1)
    for (const [m, dt, pan] of [[45, -9, -0.5], [45, 9, 0.5], [52, 0, 0], [46, 4, 0]]) {
      const o = osc('sawtooth', mtof(m), t0, t1, dt)
      o.frequency.setValueAtTime(mtof(m), t0)
      o.frequency.exponentialRampToValueAtTime(mtof(m + 24), t1)
      const p = ctx.createStereoPanner(); p.pan.value = pan
      const vg = ctx.createGain(); vg.gain.value = m === 46 ? 0.12 : 0.25
      o.connect(vg); vg.connect(p); p.connect(sl)
    }
    sg.gain.setValueAtTime(1e-4, t0)
    sg.gain.exponentialRampToValueAtTime(0.5, t1 - 0.01)
    sg.gain.linearRampToValueAtTime(0, t1)
    sl.connect(sg); sg.connect(sum)
    // tremolo
    const trem = ctx.createGain(); trem.gain.value = 0.65
    const lfo = osc('sine', 3, t0, t1), lg = ctx.createGain(); lg.gain.value = 0.35
    lfo.frequency.setValueAtTime(3, t0); lfo.frequency.exponentialRampToValueAtTime(18, t1)
    lfo.connect(lg); lg.connect(trem.gain)
    sum.connect(trem)
    const out = ctx.createGain(); out.gain.value = vel; trem.connect(out)
    route(out, { dest: mix, hallS: 0.25 })
  }

  // Plucked pulse bass (intro), into a shared lowpass that opens over the build.
  const pulseLP = lp(160, 2.5), pulseG = ctx.createGain(), pulseDrive = shaper(1.8)
  pulseLP.connect(pulseDrive); pulseDrive.connect(pulseG)
  route(pulseG, { dest: mix, hallS: 0.12 })
  function pulseNote(m, t, dur, vel) {
    const g = ctx.createGain()
    for (const [type, dt, oct] of [['sawtooth', -7, 0], ['sawtooth', 7, 0], ['square', 0, -12]]) {
      const o = osc(type, mtof(m + oct), t, t + dur + 0.05, dt)
      const vg = ctx.createGain(); vg.gain.value = type === 'square' ? 0.35 : 0.5
      o.connect(vg); vg.connect(g)
    }
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vel, t + 0.004)
    g.gain.exponentialRampToValueAtTime(vel * 0.45, t + 0.15)
    g.gain.setValueAtTime(vel * 0.45, t + dur * 0.8)
    g.gain.linearRampToValueAtTime(0, t + dur)
    g.connect(pulseLP)
  }

  // Drop bass: 16th notes, per-note filter envelope, distortion, into the duck bus.
  const bassDrive = shaper(3.4), bassG = ctx.createGain(), bassHP = hp(32)
  const bassMid = ctx.createBiquadFilter(); bassMid.type = 'peaking'; bassMid.frequency.value = 1100; bassMid.Q.value = 0.9; bassMid.gain.value = 5
  bassG.gain.value = 0.5
  bassDrive.connect(bassHP); bassHP.connect(bassMid); bassMid.connect(bassG); bassG.connect(duck)
  function bassNote(m, t, dur, vel, { cut = 480, env = 2400 } = {}) {
    const f = lp(cut, 5), g = ctx.createGain()
    f.frequency.setValueAtTime(cut + env * vel, t)
    f.frequency.exponentialRampToValueAtTime(cut, t + 0.11)
    for (const [type, dt] of [['sawtooth', -9], ['sawtooth', 9], ['square', 0]]) {
      const o = osc(type, mtof(m), t, t + dur + 0.03, dt)
      const vg = ctx.createGain(); vg.gain.value = type === 'square' ? 0.3 : 0.45
      o.connect(vg); vg.connect(f)
    }
    f.connect(g)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vel, t + 0.003)
    g.gain.exponentialRampToValueAtTime(vel * 0.6, t + dur * 0.6)
    g.gain.setValueAtTime(vel * 0.6, t + dur * 0.82)
    g.gain.linearRampToValueAtTime(0, t + dur * 0.97)
    g.connect(bassDrive)
  }
  function subNote(m, t0, t1, vel = 0.5) {
    const o = osc('sine', mtof(m), t0, t1), g = ctx.createGain()
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(vel, t0 + 0.01)
    g.gain.setValueAtTime(vel, t1 - 0.02)
    g.gain.linearRampToValueAtTime(0, t1)
    o.connect(g); g.connect(duck)
  }

  // Arp pluck
  const arpHP = hp(320), arpBus = ctx.createGain()
  arpHP.connect(arpBus); arpBus.gain.value = 1
  route(arpBus, { dest: duck, hallS: 0.25, delayS: 0.35 })
  function arpNote(m, t, vel, { pan = 0, decay = 0.16, cut = 900, env = 3400, dest = arpHP } = {}) {
    const f = lp(cut, 3), g = ctx.createGain()
    f.frequency.setValueAtTime(cut + env, t)
    f.frequency.exponentialRampToValueAtTime(cut, t + decay * 0.8)
    for (const [type, dt] of [['square', -6], ['sawtooth', 6]]) {
      const o = osc(type, mtof(m), t, t + decay + 0.1, dt)
      const vg = ctx.createGain(); vg.gain.value = 0.5
      o.connect(vg); vg.connect(f)
    }
    f.connect(g)
    perc(g.gain, t, vel, decay, 0.002)
    const p = ctx.createStereoPanner(); p.pan.value = pan
    g.connect(p); p.connect(dest)
  }

  // Room tone: a quiet dark rumble with air, the "hum of the room"
  function roomTone(t0, t1, vel) {
    const n = noise(t0, t1, { stereo: true }), f = lp(220, 0.6), g = ctx.createGain()
    const h = osc('sine', mtof(26 + 12), t0, t1), hg = ctx.createGain(); hg.gain.value = 0.12
    h.connect(hg); hg.connect(g)
    n.connect(f); f.connect(g)
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(vel, t0 + 3)
    g.gain.setValueAtTime(vel, t1 - 0.5)
    g.gain.linearRampToValueAtTime(0, t1)
    route(g, { dest: mix })
  }

  // Lead: the opening ping motif (A F E D) grown up, an octave down, with the bell on top
  function lead(m, t, dur, vel, { pan = 0, hugeS = 0.15, cut = 1800 } = {}) {
    const f = lp(cut, 1.2), g = ctx.createGain()
    f.frequency.setValueAtTime(cut * 2.3, t)
    f.frequency.exponentialRampToValueAtTime(cut, t + 0.4)
    const vib = osc('sine', 5.2, t, t + dur + 0.6), vd = ctx.createGain()
    vd.gain.setValueAtTime(0, t); vd.gain.linearRampToValueAtTime(14, t + 0.6)
    vib.connect(vd)
    for (const [type, dt, oct, a, pp] of [['sawtooth', -8, 0, 0.35, -0.45], ['sawtooth', 8, 0, 0.35, 0.45], ['square', 0, -12, 0.18, 0], ['triangle', 0, 12, 0.16, 0]]) {
      const o = osc(type, mtof(m + oct), t, t + dur + 0.6, dt)
      vd.connect(o.detune)
      const og = ctx.createGain(); og.gain.value = a
      const pn = ctx.createStereoPanner(); pn.pan.value = pp
      o.connect(og); og.connect(pn); pn.connect(f)
    }
    f.connect(g)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vel, t + 0.03)
    g.gain.exponentialRampToValueAtTime(vel * 0.7, t + 0.5)
    g.gain.setValueAtTime(vel * 0.7, t + dur)
    g.gain.linearRampToValueAtTime(0, t + dur + 0.5)
    route(g, { dest: mix, pan, hallS: 0.45, hugeS, delayS: 0.22 })
    ping(m + 12, t, Math.min(1, vel * 2.4), { pan, hallS: 0.6, delayS: 0.3 })
  }

  // Sidechain: duck the bass/pad/arp bus under each kick from t0 to t1.
  function sidechain(kickTimes, t0, t1) {
    const rate = 2000
    const n = Math.floor((t1 - t0) * rate), curve = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = t0 + i / rate
      let v = 1
      for (const k of kickTimes) {
        const dt = t - k
        if (dt < -0.004 || dt > 0.6) continue
        const depth = dt < 0 ? 0.62 * (1 + dt / 0.004) : 0.62 * Math.exp(-dt / 0.07)
        v = Math.min(v, 1 - depth)
      }
      curve[i] = v
    }
    duck.gain.setValueAtTime(1, 0)
    duck.gain.setValueCurveAtTime(curve, t0, (n - 1) / rate)
  }

  // A recorded sample (base64 WAV) through a lowpass, with a send to the big space.
  async function playSample(b64, t, { gain = 0.55, lpf = 5000, hugeS = 0.25 } = {}) {
    const ab = await ctx.decodeAudioData(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer)
    const s = ctx.createBufferSource(); s.buffer = ab
    const g = ctx.createGain(); g.gain.value = gain
    const f = lp(lpf)
    s.connect(f); f.connect(g)
    route(g, { dest: mix, hugeS })
    s.start(t)
  }

  // The RATTLE: a snare roll accelerating and swelling from t0 into the hit at t1.
  function rattle(t0, t1) {
    let t = t0, iv = B / 2, k = 0
    while (t < t1 - 0.012) {
      const p = (t - t0) / (t1 - t0)
      snare(t, 0.35 + 1.3 * p * p, { hallS: 0.25, hugeS: 0.1, pitch: 1 + 0.25 * p, pan: (k % 2 ? 0.15 : -0.15), tail: 0.12 })
      t += iv; iv = Math.max(0.021, iv * 0.84); k++
    }
    swellInto(t1, B * 1.5, 0.35, { f0: 1500, f1: 11000, hallS: 0.1 })
    tom(t0, 90, 0.4); tom(t0 + B, 120, 0.55)
  }

  // The last fade: full until t0, then a cos^1.6 curve to silence at t1.
  function fadeOut(t0, t1) {
    master.gain.setValueAtTime(1, t0)
    const n = 400, c = new Float32Array(n)
    for (let i = 0; i < n; i++) { const x = i / (n - 1); c[i] = Math.pow(Math.cos(x * Math.PI / 2), 1.6) }
    master.gain.setValueCurveAtTime(c, t0 + 0.01, t1 - (t0 + 0.01))
  }

  // Render and hand back both channels as base64 Float32 (what render.mjs reads).
  async function finish() {
    const buf = await ctx.startRendering()
    const enc = a => {
      const u8 = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
      let s = ''
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
      return btoa(s)
    }
    return { sr: buf.sampleRate, len: buf.length, L: enc(buf.getChannelData(0)), R: enc(buf.getChannelData(1)) }
  }

  return {
    B, S16, at, mtof, osc, lp, route, master, mix, hallOut, hugeOut, dOut, duck, pad, ping, kick, snare, tom,
    hat, crash, braam, subDrop, impact, swellInto, whoosh, riser, pulseLP, pulseG, pulseNote, bassG, bassNote,
    subNote, arpBus, arpNote, roomTone, lead, sidechain, playSample, rattle, fadeOut, finish,
  }
}
