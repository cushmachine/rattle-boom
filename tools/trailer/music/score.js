// The Rattle Boom v4 trailer score: 128 BPM, D minor, 16 bars = 30.000 s.
// Recovered 2026-12-07 from the 2026-11-16..18 Claude Code sessions (original source lost with its scratch folder).
// Render (from an empty working dir; needs PLAYWRIGHT_DIR, see render.mjs):
//   node <repo>/tools/trailer/music/render.mjs && python3 <repo>/tools/trailer/music/master.py   -> music.wav
// Instruments and buses live in kit.js (shared with score-v5.js). Sample used: assets/sfx/boom_2.wav (passed in by render.mjs).
// Runs in a page: window.renderScore(samples) renders the whole cue in an
// OfflineAudioContext and returns the two channels as base64 Float32.
// The mix comes out un-limited (float, may exceed 1.0); master.py does the
// loudness and true-peak limiting with zero latency so every hit stays on
// the sample it was scheduled for.

window.renderScore = async function renderScore(samples = {}) {
  const SR = 48000, LEN = 30
  const ctx = new OfflineAudioContext(2, SR * LEN, SR)
  const {
    B, S16, at, mtof, osc, lp, route, master, mix, hallOut, hugeOut, dOut, duck,
    pad, ping, kick, snare, tom, hat, crash, braam, subDrop, impact, swellInto, whoosh, riser,
    pulseLP, pulseG, pulseNote, bassNote, subNote, arpNote, roomTone, lead, sidechain, playSample, rattle, fadeOut, finish,
  } = scoreKit(ctx)

  // ===================================================================== SCORE
  // The picture, in bars (1.875 s): 1-2 the world turning; 3 the walk; 4 the
  // launch; 5 the landing and the run; 6 over the rim, the kill on beat 2;
  // 7-10 the drumbeat, a cut on every downbeat; 11-13 the slow motion, the
  // kill early in 13; 14 the boom and the card; 15-16 the tail.
  const D1 = 26, A1 = 33, Bb1 = 34, G1 = 31, D2 = 38, A2 = 45, Bb2 = 46, G2 = 43, C3s = 49
  const D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, Bb3 = 58, C4 = 60, D4 = 62, E4 = 64, F4 = 65
  const A5 = 81, F5 = 77, E6 = 88, D6 = 86

  const LAUNCH = at(4)           // 5.625
  const LAND = at(5)             // 7.5
  const KILL = at(6, 1)          // 10.3125
  const BREATH = at(6, 3)        // 10.78
  const DROP = at(7)             // 11.25
  const SLOMO = at(11)           // 18.75
  const HERO = +(globalThis.HERO_KILL ?? at(13, 1)) // 22.97: the slow-motion kill
  const ROLL = at(13, 2)         // 23.44
  const BOOM = at(14)            // 24.375

  // ---- Bars 1-2: the world turning ------------------------------------------
  roomTone(0, BREATH, 0.05)
  {
    const o = osc('sine', mtof(D1), 0, BREATH + 0.1), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), 0, BREATH + 0.1, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(0.13, 3.6)
    g.gain.setValueAtTime(0.13, 9.0)
    g.gain.linearRampToValueAtTime(0.09, BREATH - 0.05)
    g.gain.linearRampToValueAtTime(0, BREATH)
    o.connect(g); route(g, { dest: mix })
  }
  pad([D3, A3, E4, F4], 0.15, at(3) - 0.15, { att: 2.6, rel: 0.7, gain: 0.16, cutoff: 1100, hallS: 0.7, hugeS: 0.25 })
  ping(A5, at(1, 1, 2), 0.55, { pan: -0.3 })
  ping(F5, at(1, 3), 0.38, { pan: 0.35 })
  ping(E6, at(2, 1, 2), 0.42, { pan: -0.15 })
  ping(D6, at(2, 3), 0.5, { pan: 0.25 })

  // ---- Bar 3: the walk -------------------------------------------------------
  pad([D3, F3, A3, C4], at(3) - 0.2, LAUNCH - 0.1, { att: 0.9, rel: 0.5, gain: 0.13, cutoff: 1200, hallS: 0.6 })
  swellInto(LAUNCH, 1.2, 0.26, { f0: 600, f1: 7000, pan0: -0.3, pan1: 0.2 })
  ping(A5, at(3, 2), 0.28, { pan: 0.4 })

  // ---- Bar 4: the launch, the leap -------------------------------------------
  kick(LAUNCH, 0.85, { hugeS: 0.25, lpf: 900 })
  impact(LAUNCH, 0.5, { lpf: 900, hugeS: 0.55 })
  tom(LAUNCH, 62, 0.8)
  whoosh(LAUNCH + 0.02, LAUNCH + 1.7, 0.22, { f0: 3200, f1: 350, pan0: -0.7, pan1: 0.8 })
  pad([D3, F3, Bb3, C4], LAUNCH - 0.2, LAND - 0.1, { att: 0.7, rel: 0.6, gain: 0.14, cutoff: 1350, hallS: 0.6 })
  ping(E6, at(4, 2), 0.26, { pan: -0.4 })

  // ---- Bar 5: the landing, the run ------------------------------------------
  kick(LAND, 0.8, { lpf: 1200, hugeS: 0.15 })
  tom(LAND, 55, 0.7); tom(at(5, 2), 55, 0.5); tom(at(5, 3, 2), 70, 0.4)
  pad([D3, G3, Bb3, D4], LAND - 0.2, at(6) - 0.1, { att: 0.5, rel: 0.5, gain: 0.14, cutoff: 1500, hallS: 0.6 })
  pad([D3, C3s + 12, E4, Bb3], at(6) - 0.15, BREATH - 0.05, { att: 0.4, rel: 0.05, gain: 0.11, cutoff: 1200, hallS: 0.5 })

  // the pulse: 8ths on D from the walk, the filter opening over the leap and the run
  pulseG.gain.setValueAtTime(0, at(3))
  pulseG.gain.linearRampToValueAtTime(0.32, LAUNCH)
  pulseG.gain.linearRampToValueAtTime(0.55, LAND)
  pulseG.gain.linearRampToValueAtTime(0.62, KILL)
  pulseG.gain.linearRampToValueAtTime(0.25, BREATH - 0.02)
  pulseG.gain.linearRampToValueAtTime(0, BREATH)
  pulseLP.frequency.setValueAtTime(150, at(3))
  pulseLP.frequency.exponentialRampToValueAtTime(700, LAUNCH)
  pulseLP.frequency.exponentialRampToValueAtTime(1600, KILL)
  pulseLP.frequency.exponentialRampToValueAtTime(260, BREATH)
  for (let t = at(3), i = 0; t < BREATH - 0.01; t += B / 2, i++) {
    const m = i % 8 === 7 ? D3 : (i % 8 === 5 ? A2 : D2)
    pulseNote(m, t, B / 2 * 0.9, i % 2 === 0 ? 0.9 : 0.6)
  }
  // ticking hats from the leap, building to the rim
  for (let t = LAUNCH, i = 0; t < BREATH - 0.01; t += S16, i++) {
    const prog = (t - LAUNCH) / (BREATH - LAUNCH)
    const acc = [1, 0.4, 0.65, 0.4][i % 4]
    hat(t, (0.08 + 0.18 * prog) * acc, false, (i % 2 ? 0.35 : -0.35))
  }

  // ---- Bar 6: over the rim, the kill, the held breath -----------------------
  riser(at(6), KILL, 0.9)
  // the kill: a hard hit on beat 2, the gun's own crack lands on it
  braam(KILL, D1, 0.42, 0.75, { voicing: [12, 19, 24], hugeS: 0.35 })
  subDrop(KILL, 70, 32, 0.6, 0.6)
  kick(KILL, 1.2, { hugeS: 0.3 })
  snare(KILL, 1.4, { hallS: 0.5, hugeS: 0.25 })
  impact(KILL, 0.55, { lpf: 1600, hugeS: 0.45, sub: 0.5 })
  crash(KILL, 0.6, 1.6, { hallS: 0.35, hugeS: 0.2 })
  ping(D6, KILL + 0.02, 0.3, { pan: 0 })
  swellInto(DROP, 0.36, 0.1, { f0: 2000, f1: 9000, hallS: 0 })

  // ---- Bars 7-10: the drumbeat ------------------------------------------------
  braam(DROP, D1, 0.6, 2.6, { voicing: [12, 19, 24, 27, 31] })
  impact(DROP, 1.0)
  kick(DROP, 1.1)
  crash(DROP, 1.0, 2.6)

  const chords = [
    { root: D2, sub: D1, pad: [D3, F3, A3, D4], arp: [D4, F4, A3 + 12, D4 + 12, F4 + 12] },
    { root: Bb1, sub: Bb1, pad: [D3, F3, Bb3, D4], arp: [Bb3, D4, F4, Bb3 + 12, D4 + 12] },
    { root: G1, sub: G1, pad: [D3, G3, Bb3, D4], arp: [G3, Bb3, D4, G3 + 12, Bb3 + 12] },
    { root: A1, sub: A1, pad: [C3s, E3, A3, C3s + 12], arp: [A3, C3s + 12, E4, A3 + 12, C3s + 24] },
  ]
  // four on the floor with a push: the steady drumbeat the cuts ride
  const kicksA = [0, 4, 8, 11, 12], kicksB = [0, 4, 7, 8, 12, 14], kicks10 = [0, 4, 8]
  const kickTimes = []
  for (let b = 0; b < 4; b++) {
    const bar = 7 + b, c = chords[b], t0 = at(bar)
    const pops = { 2: 12, 6: 12, 10: 12, 13: 7, 14: 12 }
    for (let s = 0; s < 16; s++) {
      if (b === 3 && s >= 12) break // bar 10's last beat: the fill alone
      const m = c.root + (pops[s] || 0)
      const vel = s % 4 === 0 ? 1 : (s % 2 === 0 ? 0.78 : 0.62)
      bassNote(m, t0 + s * S16, S16, vel, { env: b >= 2 ? 3000 : 2400 })
    }
    subNote(c.sub, t0, b === 3 ? at(bar, 3) : at(bar + 1), 0.14)
    pad(c.pad, t0 - 0.02, at(bar + 1) - 0.05, { att: 0.12, rel: 0.08, gain: 0.2, cutoff: 2600, hpf: 200, dest: duck, hallS: 0.35 })
    const kp = b === 3 ? kicks10 : (b % 2 ? kicksB : kicksA)
    for (const s of kp) { const t = t0 + s * S16; if (!(b === 0 && s === 0)) kick(t, s % 8 === 0 ? 1 : 0.85, { dec: 0.28 }); kickTimes.push(t) }
    snare(t0 + 4 * S16, 1.7)
    if (b !== 3) snare(t0 + 12 * S16, 1.7)
    if (b === 1) snare(t0 + 15 * S16, 0.6, { hallS: 0.2 })
    if (b === 2) snare(t0 + 14 * S16, 0.5, { hallS: 0.2 })
    for (let s = 0; s < 16; s++) {
      if (b < 1 && s % 2) continue
      if (b === 3 && s >= 12) continue
      const acc = [0.9, 0.35, 0.6, 0.4][s % 4]
      hat(t0 + s * S16, 0.3 * acc, false, s % 2 ? 0.3 : -0.25)
    }
    if (b >= 1) { hat(t0 + 2 * S16, 0.2, true, 0.4); hat(t0 + 10 * S16, 0.2, true, -0.4) }
    const pat = [3, 0, 2, 1, 4, 0, 2, 1, 3, 0, 2, 1, 4, 2, 3, 1]
    for (let s = 0; s < 16; s++) {
      if (b === 0 && s % 2) continue
      if (b === 3 && s >= 12) continue
      const m = c.arp[pat[s]]
      const vel = (s % 4 === 0 ? 0.5 : 0.36) * (b === 0 ? 0.8 : 1)
      arpNote(m + 12, t0 + s * S16, vel, { pan: s % 2 ? 0.45 : -0.45 })
      if (b >= 2) arpNote(m + 24, t0 + s * S16, vel * 0.45, { pan: s % 2 ? -0.6 : 0.6, decay: 0.1, cut: 1800 })
    }
    // the cut: a hit on every downbeat
    if (b > 0) { crash(t0, 0.55, 1.6, { hallS: 0.3, hugeS: 0.05 }); impact(t0, 0.4, { lpf: 1200, hugeS: 0.2, sub: 0.3 }) }
    tom(t0 + 6 * S16, 68, 0.5, -0.3); tom(t0 + 14 * S16, 58, 0.42, 0.3)
  }
  braam(at(9), G1, 0.26, 1.2, { voicing: [12, 19, 24], hugeS: 0.2 })
  // bar 10 fill: toms, then snare 16ths into the slow motion
  const f10 = at(10)
  ;[[8, 150, 0.8, -0.5], [9, 150, 0.7, -0.4], [10, 110, 0.85, 0], [11, 110, 0.75, 0.1], [12, 78, 1, 0.4], [14, 78, 0.9, 0.5]]
    .forEach(([s, f, v, p]) => tom(f10 + s * S16, f, v, p))
  for (let s = 12; s < 16; s++) snare(f10 + s * S16, 0.8 + 0.25 * (s - 12), { hallS: 0.3, pitch: 1 + 0.04 * (s - 12) })
  swellInto(SLOMO, 0.5, 0.3, { f0: 1200, f1: 10000 })

  // Lead: the opening ping motif (A F E D) grown up (kit.js)
  const A4 = 69, F4n = 65, E4n = 64, D4n = 62, C4s = 61
  lead(A4, at(8), 0.8, 0.26, { pan: -0.1 })
  lead(F4n, at(8, 2), 0.8, 0.24, { pan: 0.1 })
  lead(E4n, at(9), 0.8, 0.26, { pan: -0.1 })
  lead(D4n, at(9, 2), 0.8, 0.24, { pan: 0.1 })
  lead(C4s, at(10), 1.3, 0.27, { pan: -0.05 })
  lead(E4n, at(10, 3), 0.4, 0.22, { pan: 0.05 })

  // sidechain: duck the bass/pad/arp bus under each kick
  sidechain(kickTimes, DROP - 0.05, SLOMO + 0.2)

  // ---- Bars 11-13: the slow motion ---------------------------------------------
  // the floor drops out: a muffled impact and a tape-stop dive of the bass
  kick(SLOMO, 1.0, { lpf: 500, hugeS: 0.6 })
  impact(SLOMO, 0.7, { lpf: 500, hugeS: 0.8, hallS: 0 })
  {
    const f = lp(1400, 3), g = ctx.createGain()
    f.frequency.setValueAtTime(1400, SLOMO)
    f.frequency.exponentialRampToValueAtTime(90, SLOMO + 1.1)
    for (const [type, dt] of [['sawtooth', -8], ['sawtooth', 8]]) {
      const o = osc(type, mtof(A1 + 12), SLOMO, SLOMO + 1.2, dt)
      o.frequency.setValueAtTime(mtof(A1 + 12), SLOMO)
      o.frequency.exponentialRampToValueAtTime(mtof(A1 - 12), SLOMO + 1.1)
      o.connect(f)
    }
    g.gain.setValueAtTime(0, SLOMO)
    g.gain.linearRampToValueAtTime(0.35, SLOMO + 0.01)
    g.gain.linearRampToValueAtTime(0, SLOMO + 1.15)
    f.connect(g); route(g, { dest: mix, hugeS: 0.3 })
  }
  // drenched pads, a bar each, walking down to the dominant
  pad([Bb2, F3, C4, D4], SLOMO, at(12) - 0.05, { att: 0.35, rel: 0.3, gain: 0.2, cutoff: 650, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  pad([G2, D3, Bb3, D4], at(12) - 0.2, at(13) - 0.05, { att: 0.6, rel: 0.3, gain: 0.19, cutoff: 650, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  pad([A2, E3, C3s + 12, E4], at(13) - 0.2, BOOM - 0.04, { att: 0.6, rel: 0.04, gain: 0.2, cutoff: 750, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  // sub heartbeat, twice a bar
  for (let b = 11; b <= 12; b++) for (const beat of [1, 3]) {
    kick(at(b, beat), 0.85, { lpf: 160, hugeS: 0.35, dest: mix }); kick(at(b, beat) + 0.24, 0.55, { lpf: 160, hugeS: 0.35, dest: mix })
  }
  // ghost of the arp, slowed, an octave down, underwater
  const ghost = lp(950, 1.2); route(ghost, { dest: mix, hallS: 0.4, hugeS: 0.7, delayS: 0.5 })
  ;[[F4, 0], [D4, 1], [A3 + 12, 2], [Bb3 + 12, 2.75], [F4, 4.5], [D4, 5.5], [Bb3 + 12, 6.5], [G3 + 12, 7.25]].forEach(([m, beats]) =>
    arpNote(m, SLOMO + beats * B, 0.2, { pan: (beats % 2 ? 0.5 : -0.5), decay: 0.9, cut: 500, env: 1400, dest: ghost }))
  lead(62, SLOMO, 1.6, 0.2, { hugeS: 0.8, cut: 700 })
  lead(65, at(12), 1.6, 0.17, { hugeS: 0.8, cut: 700 })
  whoosh(SLOMO + 0.05, SLOMO + 2.6, 0.12, { f0: 1600, f1: 220, pan0: 0.6, pan1: -0.6, hallS: 0.3, hugeS: 0.3 })
  // tension under the flight to the kill
  riser(at(12), HERO, 0.45)
  // the hero kill: a slowed, deep hit
  kick(HERO, 1.0, { lpf: 400, hugeS: 0.7 })
  impact(HERO, 0.8, { lpf: 700, hugeS: 0.9, sub: 0.8 })
  ping(A5, HERO + 0.03, 0.4, { pan: 0, hugeS: 0.6, delayS: 0.6 })

  rattle(ROLL, BOOM)

  // ---- Bar 14: BOOM — the card -----------------------------------------------
  braam(BOOM, D1, 0.85, 4.6, { voicing: [0, 12, 19, 24, 27], hugeS: 0.5, hallS: 0.3 })
  kick(BOOM, 1.3, { hugeS: 0.4 })
  impact(BOOM, 1.2, { lpf: 2200, hugeS: 0.7, sub: 0 })
  subDrop(BOOM, 75, 27, 3.6, 0.95)
  crash(BOOM, 1.2, 4.5, { hallS: 0.4, hugeS: 0.3 })
  if (samples.boom) await playSample(samples.boom, BOOM, { gain: 0.55 })
  pad([D3, A3, E4, F4], BOOM + 0.6, 30, { att: 1.6, rel: 0.01, gain: 0.14, cutoff: 1000, hallS: 0.7, hugeS: 0.3 })
  {
    const o = osc('sine', mtof(D1), BOOM + 1, 30), g = ctx.createGain()
    g.gain.setValueAtTime(0, BOOM + 1); g.gain.linearRampToValueAtTime(0.18, BOOM + 3); g.gain.linearRampToValueAtTime(0, 29.6)
    o.connect(g); route(g, { dest: mix })
  }
  ping(A5, at(14, 2), 0.45, { pan: -0.3 })
  ping(F5, at(14, 3, 2), 0.32, { pan: 0.35 })
  ping(D6, at(15, 1), 0.42, { pan: 0 })

  // ---- master automation: the held breath, the final fade -------------------
  master.gain.setValueAtTime(1, 0)
  master.gain.setValueAtTime(1, BREATH)
  master.gain.linearRampToValueAtTime(0.16, BREATH + 0.07)
  master.gain.setValueAtTime(0.16, DROP - 0.07)
  master.gain.linearRampToValueAtTime(1, DROP - 0.002)
  for (const [node, v] of [[hallOut, 0.9], [hugeOut, 0.8], [dOut, 0.55]]) {
    node.gain.setValueAtTime(v, BREATH + 0.02)
    node.gain.linearRampToValueAtTime(v * 0.5, BREATH + 0.12)
    node.gain.setValueAtTime(v * 0.5, DROP - 0.06)
    node.gain.linearRampToValueAtTime(v, DROP)
  }
  fadeOut(27.6, 29.94)

  return finish()
}
