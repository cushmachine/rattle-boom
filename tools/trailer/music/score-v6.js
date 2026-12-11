// The Rattle Boom v6 trailer score: 128 BPM, D minor, 14 bars = 26.25 s (1575 frames at 60 fps).
// score-v5b.js's material (and score-v5.js's) re-timed to v6's picture, from the same instruments (kit.js).
// The picture starts on frame 0 with no fade-in, so the music does too: a hit, the riser and the pulse.
//   bars 1-2   the cyan line-up (lineup-cyan): braam, impact and kick on frame 0, the pulse and the build,
//              the drums tighten, the fill and the half-beat break (the last 0.234 s of bar 2 is held breath)
//   bar 3      THE DROP on the downbeat (3.75 s, play-airlock): braam, impact, kick, crash, the boom sample
//   bars 3-8   the i-VI-iv-V drumbeat, six bars (i VI iv V i VI) under gameplay; a hit on the downbeat of
//              every cut (4 blocks, 5 lattice with the bigger one, 6 torus, 8 lane), none on 7 (torus runs
//              through it); the fill (toms, snare 16ths) on the last two beats of bar 8 into the hero
//   bars 9-10  the hero (15.0 s): the floor drops out, the whoosh on the whip (15.9375 s), the blast on
//              beat 2 of bar 10 (17.34375 s; the take brings its own blast), the RATTLE into the boom
//   bars 11-14 BOOM on the title downbeat (18.75 s) under A3's 7.5 s card, as score-v5.js's bars 17-20:
//              the motif rings out, slows and comes home on the D
// Render (from an empty working dir; needs PLAYWRIGHT_DIR, see render.mjs):
//   node <repo>/tools/trailer/music/render.mjs score-v6.js && python3 <repo>/tools/trailer/music/master.py   -> music.wav
// Sample used: assets/sfx/boom_2.wav (passed in by render.mjs).

window.renderScore = async function renderScore(samples = {}) {
  const SR = 48000, LEN = 1575 / 60
  const ctx = new OfflineAudioContext(2, Math.round(SR * LEN), SR)
  const {
    B, S16, at, mtof, osc, route, master, mix, hallOut, hugeOut, dOut, duck,
    pad, ping, kick, snare, tom, hat, crash, braam, subDrop, impact, swellInto, whoosh, riser,
    pulseLP, pulseG, pulseNote, bassG, bassNote, subNote, arpBus, arpNote, roomTone, sidechain, playSample, rattle, fadeOut, finish,
  } = scoreKit(ctx)

  // ===================================================================== SCORE
  // The picture, in bars (1.875 s): 1-2 the cyan line-up; 3-8 gameplay, cuts on the downbeats of 3, 4, 5, 6
  // and 8; 9-10 the slow-motion hero moment; 11-14 the end card, the title on the downbeat of 11.
  const D1 = 26, A1 = 33, Bb1 = 34, G1 = 31, D2 = 38, A2 = 45, C3s = 49
  const D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, Bb3 = 58, C4 = 60, D4 = 62, E4 = 64, F4 = 65
  const C5s = 73, D5 = 74, E5 = 76, F5 = 77, A5 = 81, D6 = 86, E6 = 88

  const BREAK = at(2, 3, 2)                      // 3.515625 the break, half a beat
  const DROP = at(3)                             // 3.75
  const HERO = at(9)                             // 15.0     the floor drops out
  const WHIP = at(9, 2)                          // 15.9375  the camera whips onto the teammate
  const BLAST = at(10, 1)                        // 17.34375 the slowed shotgun blast
  const ROLL = at(10, 2)                         // 17.8125
  const CARD = at(11)                            // 18.75

  const chords = [
    { root: D2, sub: D1, pad: [D3, F3, A3, D4], arp: [D4, F4, A3 + 12, D4 + 12, F4 + 12] },
    { root: Bb1, sub: Bb1, pad: [D3, F3, Bb3, D4], arp: [Bb3, D4, F4, Bb3 + 12, D4 + 12] },
    { root: G1, sub: G1, pad: [D3, G3, Bb3, D4], arp: [G3, Bb3, D4, G3 + 12, Bb3 + 12] },
    { root: A1, sub: A1, pad: [C3s, E3, A3, C3s + 12], arp: [A3, C3s + 12, E4, A3 + 12, C3s + 24] },
  ]
  const kicksA = [0, 4, 8, 11, 12], kicksB = [0, 4, 7, 8, 12, 14]
  const pops = { 2: 12, 6: 12, 10: 12, 13: 7, 14: 12 }
  const pat = [3, 0, 2, 1, 4, 0, 2, 1, 3, 0, 2, 1, 4, 2, 3, 1]

  {
    // the low D from the first frame, thinning out into the break
    const o = osc('sine', mtof(D1), 0, BREAK + 0.1), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), 0, BREAK + 0.1, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0.12, 0)
    g.gain.linearRampToValueAtTime(0.15, at(2))
    g.gain.linearRampToValueAtTime(0, BREAK)
    o.connect(g); route(g, { dest: mix })
  }
  // ---- Bars 1-2: the cyan line-up. The pulse comes in, the drums tighten, the fill into the break.
  // frame 0: the picture is already moving, so the music opens on a hit
  braam(0, D1, 0.6, 2.2, { voicing: [12, 19, 24, 27, 31], hugeS: 0.4 })
  crash(0, 0.7, 2.0, { hallS: 0.3, hugeS: 0.2 })
  kick(0, 1.0, { hugeS: 0.25, lpf: 900 })
  impact(0, 0.75, { lpf: 900, hugeS: 0.55 })
  tom(0, 62, 0.8)
  whoosh(0 + 0.02, 0 + 1.7, 0.22, { f0: 3200, f1: 350, pan0: -0.7, pan1: 0.8 })
  pad([D3, F3, A3, C4], 0, at(1, 2) - 0.1, { att: 0.6, rel: 0.5, gain: 0.13, cutoff: 1200, hallS: 0.6 })
  pad([D3, F3, Bb3, C4], at(1, 2) - 0.2, at(2) - 0.1, { att: 0.6, rel: 0.6, gain: 0.14, cutoff: 1350, hallS: 0.6 })
  pad([D3, C3s + 12, E4, Bb3], at(2) - 0.15, BREAK - 0.02, { att: 0.4, rel: 0.02, gain: 0.1, cutoff: 1400, hallS: 0.5 })
  ping(A5, at(1, 2), 0.28, { pan: 0.4 })

  pulseG.gain.setValueAtTime(0.12, 0)
  pulseG.gain.linearRampToValueAtTime(0.45, at(1, 2))
  pulseG.gain.linearRampToValueAtTime(0.24, at(2))
  pulseG.gain.linearRampToValueAtTime(0.14, BREAK - 0.03)
  pulseG.gain.linearRampToValueAtTime(0, BREAK)
  pulseLP.frequency.setValueAtTime(150, 0)
  pulseLP.frequency.exponentialRampToValueAtTime(600, at(2))
  pulseLP.frequency.exponentialRampToValueAtTime(1600, BREAK)
  for (let t = 0, i = 0; t < BREAK - 0.01; i++) {
    const last = t >= at(2) - 1e-6, step = last ? S16 : B / 2
    pulseNote((i % 8 === 7 ? D3 : (i % 8 === 5 ? A2 : D2)) + (last ? 12 : 0), t, step * 0.9, i % 2 === 0 ? 0.9 : 0.6)
    t += step
  }
  for (let t = 0, i = 0; t < BREAK - 0.01; t += S16, i++) {
    const prog = (t - 0) / (BREAK - 0)
    hat(t, (0.08 + 0.18 * prog) * [1, 0.4, 0.65, 0.4][i % 4], false, i % 2 ? 0.35 : -0.35)
  }
  kick(at(1, 2), 0.7, { lpf: 1000, dec: 0.3 }); kick(at(1, 3), 0.65, { lpf: 1400, dec: 0.28 })
  kick(at(2), 0.6, { lpf: 1800, dec: 0.22 })
  tom(at(1, 2), 55, 0.5); tom(at(1, 3, 2), 70, 0.4)
  riser(0, BREAK, 0.8)
  // bar 5 fill: toms, then snare 16ths into the break (two 16ths longer than the A fill)
  ;[[4, 150, 0.3, -0.5], [5, 150, 0.27, -0.4], [6, 120, 0.34, 0], [7, 120, 0.3, 0.1], [8, 100, 0.38, 0.4]]
    .forEach(([s, f, v, p]) => tom(at(2) + s * S16, f, v, p))
  for (let s = 8; s < 14; s++) snare(at(2) + s * S16, 0.3 + 0.1 * (s - 8), { hallS: 0.3, pitch: 1 + 0.04 * (s - 8) })

  // ---- The break: half a beat of held breath ----------------------------------
  master.gain.setValueAtTime(1, BREAK)
  master.gain.linearRampToValueAtTime(0.02, BREAK + 0.01)
  master.gain.setValueAtTime(0.02, DROP)
  master.gain.linearRampToValueAtTime(1, DROP + 0.002)
  for (const [node, v] of [[hallOut, 0.9], [hugeOut, 0.8], [dOut, 0.55]]) {
    node.gain.setValueAtTime(v, 0)
    node.gain.linearRampToValueAtTime(v * 0.5, BREAK)
    node.gain.linearRampToValueAtTime(v * 0.3, BREAK + 0.02)
    node.gain.setValueAtTime(v * 0.3, DROP - 0.006)
    node.gain.linearRampToValueAtTime(v, DROP)
  }

  // ---- Bars 3-8: THE DROP, then the drumbeat under five cuts of gameplay -------
  braam(DROP, D1, 0.9, 2.6, { voicing: [12, 19, 24, 27, 31] })
  impact(DROP, 0.85)
  kick(DROP, 1.1)
  crash(DROP, 1.0, 2.6)
  if (samples.boom) await playSample(samples.boom, DROP, { gain: 0.5 })

  const kickTimes = []
  arpBus.gain.value = 0.7
  bassG.gain.value = 0.6
  for (let b = 0; b < 6; b++) {
    const bar = 3 + b, c = chords[b % 4], t0 = at(bar), half2 = b >= 2
    const fill = b === 5 // bar 8: a fill on its last two beats into the hero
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
    if (b === 2 || b === 4) snare(t0 + 14 * S16, 0.5, { hallS: 0.2 })
    for (let s = 0; s < stop; s++) {
      hat(t0 + s * S16, 0.3 * [0.9, 0.35, 0.6, 0.4][s % 4], false, s % 2 ? 0.3 : -0.25)
    }
    if (b) { hat(t0 + 2 * S16, 0.2, true, 0.4); hat(t0 + 10 * S16, 0.2, true, -0.4) }
    for (let s = 0; s < stop; s++) {
      const m = c.arp[pat[s]], vel = s % 4 === 0 ? 0.5 : 0.36
      arpNote(m + 12, t0 + s * S16, vel, { pan: s % 2 ? 0.45 : -0.45 })
      if (half2) arpNote(m + 24, t0 + s * S16, vel * 0.45, { pan: s % 2 ? -0.6 : 0.6, decay: 0.1, cut: 1800 })
    }
    // the cuts: a hit on the downbeats of bars 4, 5 (the bigger one), 6 and 8; none on 7, torus runs through it
    if (b === 2) {
      braam(t0, D1, 0.42, 1.8, { voicing: [12, 19, 24, 27] })
      crash(t0, 0.85, 2.2); impact(t0, 0.75, { lpf: 1400, hugeS: 0.3, sub: 0.5 })
    } else if (b && b !== 4) {
      crash(t0, 0.6, 1.6, { hallS: 0.3, hugeS: 0.05 }); impact(t0, 0.65, { lpf: 1000, hugeS: 0.2, sub: 0.45 })
    }
    tom(t0 + 6 * S16, 68, 0.5, -0.3)
    if (!fill) tom(t0 + 14 * S16, 58, 0.42, 0.3)
  }
  // bar 8 fill: toms, then snare 16ths into the hero
  ;[[8, 150, 0.7, -0.5], [9, 150, 0.6, -0.4], [10, 110, 0.72, 0], [11, 110, 0.64, 0.1], [12, 78, 0.85, 0.4], [14, 78, 0.78, 0.5]]
    .forEach(([s, f, v, p]) => tom(at(8) + s * S16, f, v, p))
  for (let s = 12; s < 16; s++) snare(at(8) + s * S16, 0.65 + 0.2 * (s - 12), { hallS: 0.3, pitch: 1 + 0.04 * (s - 12) })
  swellInto(at(5), 0.5, 0.3, { f0: 1200, f1: 10000 })
  swellInto(HERO, 0.5, 0.25, { f0: 1200, f1: 10000 })
  // the opening motif on the bells from the fill into the slow motion
  ;[[A5, at(8), 0.62], [F5, at(8, 2), 0.58], [E5, at(9), 0.62], [D5, at(9, 2), 0.58], [C5s, at(10), 0.65]]
    .forEach(([m, t, v], i) => ping(m, t, v, { pan: i % 2 ? 0.1 : -0.1, hallS: 0.6, delayS: 0.3 }))
  sidechain(kickTimes, DROP - 0.05, CARD + 0.2)

  // ---- Bars 9-10: the hero moment, slow motion; the score is not ducked here ----
  pad(chords[2].pad, HERO, at(10) - 0.05, { att: 0.35, rel: 0.3, gain: 0.2, cutoff: 650, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  pad(chords[3].pad, at(10) - 0.2, ROLL, { att: 0.6, rel: CARD - ROLL - 0.1, gain: 0.2, cutoff: 750, hallS: 0.4, hugeS: 0.5, lfo: 0.3 })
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
  riser(at(10), CARD, 0.3)

  // ---- Bars 11-14: BOOM, the card; the motif rings out and comes home ----------
  braam(CARD, D1, 0.85, 4.6, { voicing: [0, 12, 19, 24, 27], hugeS: 0.5, hallS: 0.3 })
  kick(CARD, 1.3, { hugeS: 0.4 })
  impact(CARD, 1.2, { lpf: 2200, hugeS: 0.7, sub: 0 })
  subDrop(CARD, 75, 27, 3.6, 0.95)
  crash(CARD, 1.2, 4.5, { hallS: 0.4, hugeS: 0.3 })
  if (samples.boom) await playSample(samples.boom, CARD, { gain: 0.55 })
  // Dm(add9), then the 9th steps down to the root under the last ping
  pad([D3, A3, E4, F4], CARD + 0.6, at(13) - 0.1, { att: 1.6, rel: 1.4, gain: 0.14, cutoff: 1000, hallS: 0.7, hugeS: 0.3 })
  pad([D3, A3, D4, F4], at(13) - 0.6, 24.6, { att: 1.2, rel: 1.2, gain: 0.12, cutoff: 850, hallS: 0.7, hugeS: 0.3 })
  {
    const o = osc('sine', mtof(D1), CARD + 1, 25.9), g = ctx.createGain()
    g.gain.setValueAtTime(0, CARD + 1); g.gain.linearRampToValueAtTime(0.18, CARD + 3)
    g.gain.setValueAtTime(0.18, at(13)); g.gain.linearRampToValueAtTime(0, 25.6)
    o.connect(g); route(g, { dest: mix })
  }
  // the motif once more, slowing, the last D left to ring
  ping(A5, at(11, 2), 0.45, { pan: -0.3 })
  ping(F5, at(17, 3, 2), 0.32, { pan: 0.35 })
  ping(E6, at(12, 1, 2), 0.36, { pan: -0.15 })
  ping(D6, at(13), 0.45, { pan: 0, hugeS: 0.35 })

  // ---- the final fade: silent well before 26.25 --------------------------------
  fadeOut(23.4, 25.7)

  return finish()
}
