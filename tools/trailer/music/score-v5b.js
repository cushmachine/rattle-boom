// The Rattle Boom v5 B trailer score: 128 BPM, D minor, 13 bars = 24.383 s (1463 frames at 60 fps).
// The shorter cut for the A/B test: score-v5.js's material on a 13-bar timeline, from the same
// instruments (kit.js): a small drop hit and one bar of the drumbeat over the cold open (bar 1, its
// own render, cut dead at the bar line); the build squeezed into four map flashes (bars 2-3, a cut every
// two beats); the line-up moved up to bar 4 with a half-beat break (the silence is 0.23 s, not 0.47 s);
// the drop and four bars of the i-VI-iv-V drumbeat (bars 6-9, the fill at the end of 7, the big hit
// on 8, an extra cut mid-9); the slow-motion hero shot (bars 10-11); BOOM on the card (bar 12) with the
// motif's ring-out compressed into the last bar and a half.
// Render (from an empty working dir; needs PLAYWRIGHT_DIR, see render.mjs):
//   node <repo>/tools/trailer/music/render.mjs score-v5b.js && python3 <repo>/tools/trailer/music/master.py   -> music.wav
// Sample used: assets/sfx/boom_2.wav (passed in by render.mjs).

window.renderScore = async function renderScore(samples = {}) {
  const SR = 48000, LEN = 1463 / 60
  const ctx = new OfflineAudioContext(2, Math.round(SR * LEN), SR)
  const {
    B, S16, at, mtof, osc, route, master, mix, hallOut, hugeOut, dOut, duck,
    pad, ping, kick, snare, tom, hat, crash, braam, subDrop, impact, swellInto, whoosh, riser,
    pulseLP, pulseG, pulseNote, bassG, bassNote, subNote, arpBus, arpNote, roomTone, sidechain, playSample, rattle, fadeOut, finish,
  } = scoreKit(ctx)

  // ===================================================================== SCORE
  // The picture, in bars (1.875 s): 1 the cold open, gameplay with its own guns, the kill on beat 2;
  // 2-3 four map flashes, a cut every 2 beats; 4-5 the cyan line-up, the break half a beat long;
  // 6-9 the drop under gameplay, a cut on every downbeat and one at mid-bar 9; 10-11 the slow-motion
  // hero moment, the whip at 17.8125 and the shotgun blast at 19.21875 (the take brings its own blast);
  // 12-13 the end card, the title on the downbeat of 12.
  const D1 = 26, A1 = 33, Bb1 = 34, G1 = 31, D2 = 38, A2 = 45, C3s = 49
  const D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, Bb3 = 58, C4 = 60, D4 = 62, E4 = 64, F4 = 65
  const C5s = 73, D5 = 74, E5 = 76, F5 = 77, A5 = 81, D6 = 86, E6 = 88

  const FLY = [at(2), at(2, 2), at(3), at(3, 2)] // 1.875, 2.8125, 3.75, 4.6875
  const LINE1 = at(4)                            // 5.625 the cyan line-up
  const BREAK = at(5, 3, 2)                      // 9.140625 the break, half a beat
  const DROP = at(6)                             // 9.375
  const HERO = at(10)                            // 16.875   the floor drops out
  const WHIP = at(10, 2)                         // 17.8125 the camera whips onto the teammate
  const BLAST = at(11, 1)                        // 19.21875 the slowed shotgun blast
  const ROLL = at(11, 2)                         // 19.6875
  const CARD = at(12)                            // 20.625

  const chords = [
    { root: D2, sub: D1, pad: [D3, F3, A3, D4], arp: [D4, F4, A3 + 12, D4 + 12, F4 + 12] },
    { root: Bb1, sub: Bb1, pad: [D3, F3, Bb3, D4], arp: [Bb3, D4, F4, Bb3 + 12, D4 + 12] },
    { root: G1, sub: G1, pad: [D3, G3, Bb3, D4], arp: [G3, Bb3, D4, G3 + 12, Bb3 + 12] },
    { root: A1, sub: A1, pad: [C3s, E3, A3, C3s + 12], arp: [A3, C3s + 12, E4, A3 + 12, C3s + 24] },
  ]
  const kicksA = [0, 4, 8, 11, 12], kicksB = [0, 4, 7, 8, 12, 14]
  const pops = { 2: 12, 6: 12, 10: 12, 13: 7, 14: 12 }
  const pat = [3, 0, 2, 1, 4, 0, 2, 1, 3, 0, 2, 1, 4, 2, 3, 1]

  // ---- Bar 1: the cold open. A small drop hit and one bar of the drumbeat on chord i, rendered on
  // its own 1.875 s clock so nothing rings past the bar line: the cut to the build is dead silence.
  {
    const cctx = new OfflineAudioContext(2, Math.round(SR * at(2)), SR)
    const c = scoreKit(cctx)
    c.arpBus.gain.value = 0.7
    c.bassG.gain.value = 0.6
    c.braam(0, D1, 0.45, 1.6, { voicing: [12, 19, 24, 27, 31] })
    c.impact(0, 0.45)
    c.kick(0, 0.8)
    c.crash(0, 0.5, 1.4)
    const ch = chords[0], kickTimes = [0]
    for (let s = 0; s < 15; s++) { // the last 16th rests
      const vel = s % 4 === 0 ? 1 : (s % 2 === 0 ? 0.78 : 0.62)
      c.bassNote(ch.root + (pops[s] || 0), s * S16, S16, vel, { env: 2400 })
    }
    c.subNote(ch.sub, 0, at(2), 0.2)
    c.pad(ch.pad, 0, at(2), { att: 0.12, rel: 0.08, gain: 0.11, cutoff: 1500, hpf: 200, dest: c.duck, hallS: 0.35 })
    for (const s of kicksA) { if (s) c.kick(s * S16, s % 8 === 0 ? 1 : 0.85, { dec: 0.28 }); kickTimes.push(s * S16) }
    c.snare(4 * S16, 1.7); c.snare(12 * S16, 1.7)
    for (let s = 0; s < 16; s++) c.hat(s * S16, 0.3 * [0.9, 0.35, 0.6, 0.4][s % 4], false, s % 2 ? 0.3 : -0.25)
    for (let s = 0; s < 16; s++) {
      const m = ch.arp[pat[s]], vel = s % 4 === 0 ? 0.5 : 0.36
      c.arpNote(m + 12, s * S16, vel, { pan: s % 2 ? 0.45 : -0.45 })
    }
    c.tom(6 * S16, 68, 0.5, -0.3); c.tom(14 * S16, 58, 0.42, 0.3)
    c.sidechain(kickTimes, 0.001, at(2))
    c.master.gain.setValueAtTime(1, at(2) - 0.0015)
    c.master.gain.linearRampToValueAtTime(0, at(2) - 0.0001)
    const src = ctx.createBufferSource()
    src.buffer = await cctx.startRendering()
    src.connect(master)
    src.start(0)
  }

  // ---- Bars 2-3: the build, four map flashes ----------------------------------
  roomTone(FLY[0], BREAK, 0.05)
  {
    // the low D, rising to the line-up, thinning out over the last bar
    const o = osc('sine', mtof(D1), FLY[0], BREAK + 0.1), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), FLY[0], BREAK + 0.1, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0, FLY[0])
    g.gain.linearRampToValueAtTime(0.11, FLY[3])
    g.gain.linearRampToValueAtTime(0.15, LINE1)
    g.gain.setValueAtTime(0.15, at(5))
    g.gain.linearRampToValueAtTime(0, BREAK)
    o.connect(g); route(g, { dest: mix })
  }
  pad([D3, A3, E4, F4], FLY[0] + 0.05, FLY[2] - 0.15, { att: 1.4, rel: 0.8, gain: 0.15, cutoff: 1000, hallS: 0.7, hugeS: 0.25 })
  pad([D3, F3, Bb3, C4], FLY[2] - 0.25, FLY[3] - 0.1, { att: 0.6, rel: 0.6, gain: 0.16, cutoff: 1350, hallS: 0.65, hugeS: 0.15 })
  pad([D3, G3, Bb3, D4], FLY[3] - 0.25, LINE1 - 0.1, { att: 0.8, rel: 0.5, gain: 0.18, cutoff: 1700, hallS: 0.6, hugeS: 0.1 })
  // the opening motif (A F E D), one note on each cut
  ;[[A5, 0.5, -0.3], [F5, 0.4, 0.35], [E6, 0.42, -0.15], [D6, 0.5, 0.25]]
    .forEach(([m, v, p], i) => ping(m, FLY[i], v, { pan: p }))
  // each cut: a distant low hit, a little bigger each time, and a swell drawing into it
  FLY.forEach((t, i) => {
    if (i) swellInto(t, 0.85, 0.08 + 0.04 * i, { f0: 500, f1: 4500 + 1200 * i, pan0: i % 2 ? -0.3 : 0.3, pan1: 0 })
    impact(t, 0.28 + 0.07 * i, { lpf: 400 + 120 * i, hugeS: 0.7, hallS: 0, sub: 0.45 + 0.08 * i })
    kick(t, 0.45 + 0.08 * i, { lpf: 220, hugeS: 0.5, dest: mix })
  })
  // bar 3: a ticking clock that speeds up (8ths, then 16ths) and a heartbeat under it
  for (let t = at(3), i = 0; t < LINE1 - 0.01; t += (t < FLY[3] - 1e-6 ? B / 2 : S16), i++) {
    const prog = (t - at(3)) / (LINE1 - at(3))
    hat(t, (0.04 + 0.09 * prog) * (i % 2 ? 0.55 : 1), false, i % 2 ? 0.35 : -0.35)
  }
  for (const t of [at(3, 1), at(3, 3)]) {
    kick(t, 0.55, { lpf: 160, hugeS: 0.35, dest: mix }); kick(t + 0.24, 0.35, { lpf: 160, hugeS: 0.35, dest: mix })
  }
  swellInto(LINE1, 1.4, 0.22, { f0: 600, f1: 7000, pan0: -0.3, pan1: 0.2 })

  // ---- Bars 4-5: the cyan line-up. The pulse comes in, the drums tighten, the fill into the break.
  kick(LINE1, 0.85, { hugeS: 0.25, lpf: 900 })
  impact(LINE1, 0.5, { lpf: 900, hugeS: 0.55 })
  tom(LINE1, 62, 0.8)
  whoosh(LINE1 + 0.02, LINE1 + 1.7, 0.22, { f0: 3200, f1: 350, pan0: -0.7, pan1: 0.8 })
  pad([D3, F3, A3, C4], LINE1 - 0.2, at(4, 2) - 0.1, { att: 0.6, rel: 0.5, gain: 0.13, cutoff: 1200, hallS: 0.6 })
  pad([D3, F3, Bb3, C4], at(4, 2) - 0.2, at(5) - 0.1, { att: 0.6, rel: 0.6, gain: 0.14, cutoff: 1350, hallS: 0.6 })
  pad([D3, C3s + 12, E4, Bb3], at(5) - 0.15, BREAK - 0.02, { att: 0.4, rel: 0.02, gain: 0.1, cutoff: 1400, hallS: 0.5 })
  ping(A5, at(4, 2), 0.28, { pan: 0.4 })

  pulseG.gain.setValueAtTime(0.12, LINE1)
  pulseG.gain.linearRampToValueAtTime(0.45, at(4, 2))
  pulseG.gain.linearRampToValueAtTime(0.24, at(5))
  pulseG.gain.linearRampToValueAtTime(0.14, BREAK - 0.03)
  pulseG.gain.linearRampToValueAtTime(0, BREAK)
  pulseLP.frequency.setValueAtTime(150, LINE1)
  pulseLP.frequency.exponentialRampToValueAtTime(600, at(5))
  pulseLP.frequency.exponentialRampToValueAtTime(1600, BREAK)
  for (let t = LINE1, i = 0; t < BREAK - 0.01; i++) {
    const last = t >= at(5) - 1e-6, step = last ? S16 : B / 2
    pulseNote((i % 8 === 7 ? D3 : (i % 8 === 5 ? A2 : D2)) + (last ? 12 : 0), t, step * 0.9, i % 2 === 0 ? 0.9 : 0.6)
    t += step
  }
  for (let t = LINE1, i = 0; t < BREAK - 0.01; t += S16, i++) {
    const prog = (t - LINE1) / (BREAK - LINE1)
    hat(t, (0.08 + 0.18 * prog) * [1, 0.4, 0.65, 0.4][i % 4], false, i % 2 ? 0.35 : -0.35)
  }
  kick(at(4, 2), 0.7, { lpf: 1000, dec: 0.3 }); kick(at(4, 3), 0.65, { lpf: 1400, dec: 0.28 })
  kick(at(5), 0.6, { lpf: 1800, dec: 0.22 })
  tom(at(4, 2), 55, 0.5); tom(at(4, 3, 2), 70, 0.4)
  riser(LINE1, BREAK, 0.8)
  // bar 5 fill: toms, then snare 16ths into the break (two 16ths longer than the A fill)
  ;[[4, 150, 0.3, -0.5], [5, 150, 0.27, -0.4], [6, 120, 0.34, 0], [7, 120, 0.3, 0.1], [8, 100, 0.38, 0.4]]
    .forEach(([s, f, v, p]) => tom(at(5) + s * S16, f, v, p))
  for (let s = 8; s < 14; s++) snare(at(5) + s * S16, 0.3 + 0.1 * (s - 8), { hallS: 0.3, pitch: 1 + 0.04 * (s - 8) })

  // ---- The break: half a beat of held breath ----------------------------------
  master.gain.setValueAtTime(1, BREAK)
  master.gain.linearRampToValueAtTime(0.02, BREAK + 0.01)
  master.gain.setValueAtTime(0.02, DROP)
  master.gain.linearRampToValueAtTime(1, DROP + 0.002)
  for (const [node, v] of [[hallOut, 0.9], [hugeOut, 0.8], [dOut, 0.55]]) {
    node.gain.setValueAtTime(v, LINE1)
    node.gain.linearRampToValueAtTime(v * 0.5, BREAK)
    node.gain.linearRampToValueAtTime(v * 0.3, BREAK + 0.02)
    node.gain.setValueAtTime(v * 0.3, DROP - 0.006)
    node.gain.linearRampToValueAtTime(v, DROP)
  }

  // ---- Bars 6-9: THE DROP, then the drumbeat under four gameplay cuts ----------
  braam(DROP, D1, 0.9, 2.6, { voicing: [12, 19, 24, 27, 31] })
  impact(DROP, 0.85)
  kick(DROP, 1.1)
  crash(DROP, 1.0, 2.6)
  if (samples.boom) await playSample(samples.boom, DROP, { gain: 0.5 })

  const kickTimes = []
  arpBus.gain.value = 0.7
  bassG.gain.value = 0.6
  for (let b = 0; b < 4; b++) {
    const bar = 6 + b, c = chords[b], t0 = at(bar), half2 = b >= 2
    const fill = b === 1 // bar 7: a fill into the second half
    const stop = fill ? 12 : 16
    for (let s = 0; s < Math.min(stop, 15); s++) {
      const vel = s % 4 === 0 ? 1 : (s % 2 === 0 ? 0.78 : 0.62)
      bassNote(c.root + (pops[s] || 0), t0 + s * S16, S16, vel, { env: half2 ? 3000 : 2400 })
    }
    subNote(c.sub, t0, at(bar + 1), 0.2)
    pad(c.pad, t0 - 0.02, at(bar + 1) - 0.05,
      { att: 0.12, rel: 0.08, gain: half2 ? 0.13 : 0.11, cutoff: half2 ? 1900 : 1500, hpf: 200, dest: duck, hallS: 0.35 })
    const kp = fill ? [0, 4, 8] : (b % 2 ? kicksB : kicksA)
    for (const s of kp) { const t = t0 + s * S16; if (b || s) kick(t, s % 8 === 0 ? 1 : 0.85, { dec: 0.28 }); kickTimes.push(t) }
    snare(t0 + 4 * S16, 1.7)
    if (!fill) snare(t0 + 12 * S16, 1.7)
    if (b === 2) snare(t0 + 14 * S16, 0.5, { hallS: 0.2 })
    for (let s = 0; s < stop; s++) {
      hat(t0 + s * S16, 0.3 * [0.9, 0.35, 0.6, 0.4][s % 4], false, s % 2 ? 0.3 : -0.25)
    }
    if (b) { hat(t0 + 2 * S16, 0.2, true, 0.4); hat(t0 + 10 * S16, 0.2, true, -0.4) }
    for (let s = 0; s < stop; s++) {
      const m = c.arp[pat[s]], vel = s % 4 === 0 ? 0.5 : 0.36
      arpNote(m + 12, t0 + s * S16, vel, { pan: s % 2 ? 0.45 : -0.45 })
      if (half2) arpNote(m + 24, t0 + s * S16, vel * 0.45, { pan: s % 2 ? -0.6 : 0.6, decay: 0.1, cut: 1800 })
    }
    // the cut: a hit on every downbeat, a bigger one where the second half starts
    if (b === 2) {
      braam(t0, D1, 0.42, 1.8, { voicing: [12, 19, 24, 27] })
      crash(t0, 0.85, 2.2); impact(t0, 0.75, { lpf: 1400, hugeS: 0.3, sub: 0.5 })
    } else if (b) {
      crash(t0, 0.6, 1.6, { hallS: 0.3, hugeS: 0.05 }); impact(t0, 0.65, { lpf: 1000, hugeS: 0.2, sub: 0.45 })
    }
    tom(t0 + 6 * S16, 68, 0.5, -0.3)
    if (!fill) tom(t0 + 14 * S16, 58, 0.42, 0.3)
  }
  // the extra cut at mid-bar 9: a hit of its own, so the last bar accelerates
  crash(at(9, 2), 0.7, 1.6, { hallS: 0.3, hugeS: 0.05 }); impact(at(9, 2), 0.7, { lpf: 1100, hugeS: 0.2, sub: 0.5 })
  // bar 7 fill: toms, then snare 16ths into the second half
  ;[[8, 150, 0.7, -0.5], [9, 150, 0.6, -0.4], [10, 110, 0.72, 0], [11, 110, 0.64, 0.1], [12, 78, 0.85, 0.4], [14, 78, 0.78, 0.5]]
    .forEach(([s, f, v, p]) => tom(at(7) + s * S16, f, v, p))
  for (let s = 12; s < 16; s++) snare(at(7) + s * S16, 0.65 + 0.2 * (s - 12), { hallS: 0.3, pitch: 1 + 0.04 * (s - 12) })
  swellInto(at(8), 0.5, 0.3, { f0: 1200, f1: 10000 })
  // the opening motif on the bells from the last gameplay cut into the slow motion
  ;[[A5, at(9), 0.62], [F5, at(9, 2), 0.58], [E5, at(10), 0.62], [D5, at(10, 2), 0.58], [C5s, at(11), 0.65]]
    .forEach(([m, t, v], i) => ping(m, t, v, { pan: i % 2 ? 0.1 : -0.1, hallS: 0.6, delayS: 0.3 }))
  sidechain(kickTimes, DROP - 0.05, CARD + 0.2)

  // ---- Bars 10-11: the hero moment, slow motion; the score is not ducked here ----
  pad(chords[2].pad, HERO, at(11) - 0.05, { att: 0.35, rel: 0.3, gain: 0.2, cutoff: 650, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  pad(chords[3].pad, at(11) - 0.2, ROLL, { att: 0.6, rel: CARD - ROLL - 0.1, gain: 0.2, cutoff: 750, hallS: 0.4, hugeS: 0.5, lfo: 0.3 })
  {
    const o = osc('sine', mtof(D1), HERO, CARD), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), HERO, CARD, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0, HERO)
    g.gain.linearRampToValueAtTime(0.14, BLAST)
    g.gain.setValueAtTime(0.14, ROLL)
    g.gain.linearRampToValueAtTime(0, CARD - 0.05)
    o.connect(g); route(g, { dest: mix })
  }
  whoosh(WHIP, WHIP + 0.6, 0.55, { f0: 5000, f1: 300, pan0: -0.8, pan1: 0.8, hallS: 0.25, hugeS: 0.35 })
  swellInto(BLAST, 0.9, 0.22, { f0: 500, f1: 9000, pan0: 0.3, pan1: 0, hallS: 0.15 })
  kick(BLAST, 0.8, { lpf: 400, hugeS: 0.7 })
  impact(BLAST, 0.65, { lpf: 700, hugeS: 0.9, sub: 0.9 })
  braam(BLAST, A1, 0.42, 0.9, { voicing: [12, 19, 24], hugeS: 0.5, hallS: 0.3 })
  crash(BLAST, 0.4, 1.4, { hallS: 0.4, hugeS: 0.45 })

  rattle(ROLL, CARD)
  riser(at(11), CARD, 0.3)

  // ---- Bars 12-13: BOOM, the card; the motif rings out in a bar and a half ------
  braam(CARD, D1, 0.85, 3.2, { voicing: [0, 12, 19, 24, 27], hugeS: 0.5, hallS: 0.3 })
  kick(CARD, 1.3, { hugeS: 0.4 })
  impact(CARD, 1.2, { lpf: 2200, hugeS: 0.7, sub: 0 })
  subDrop(CARD, 75, 27, 3.0, 0.95)
  crash(CARD, 1.2, 3.2, { hallS: 0.4, hugeS: 0.3 })
  if (samples.boom) await playSample(samples.boom, CARD, { gain: 0.55 })
  pad([D3, A3, E4, F4], CARD + 0.4, at(13) - 0.1, { att: 1.0, rel: 1.0, gain: 0.14, cutoff: 1000, hallS: 0.7, hugeS: 0.3 })
  pad([D3, A3, D4, F4], at(13) - 0.6, 23.9, { att: 0.8, rel: 1.0, gain: 0.12, cutoff: 850, hallS: 0.7, hugeS: 0.3 })
  {
    const o = osc('sine', mtof(D1), CARD + 0.6, 24.2), g = ctx.createGain()
    g.gain.setValueAtTime(0, CARD + 0.6); g.gain.linearRampToValueAtTime(0.18, CARD + 2)
    g.gain.setValueAtTime(0.18, at(13)); g.gain.linearRampToValueAtTime(0, 24.0)
    o.connect(g); route(g, { dest: mix })
  }
  // the motif once more, quicker, the last D left to ring into the fade
  ping(A5, CARD + 1.5 * B, 0.45, { pan: -0.3 })
  ping(F5, CARD + 2.75 * B, 0.32, { pan: 0.35 })
  ping(E6, CARD + 4 * B, 0.36, { pan: -0.15 })
  ping(D6, CARD + 5.5 * B, 0.45, { pan: 0, hugeS: 0.35 })

  // ---- the final fade: silent before LEN - 0.05 --------------------------------
  fadeOut(22.7, 24.25)

  return finish()
}
