// The Rattle Boom v5 trailer score: 128 BPM, D minor, 22 bars = 41.250 s.
// The v4 score (score.js) re-arranged to the v5 timeline (tools/trailer/v5.md), from v4's own
// instruments (kit.js) and material: the room, the drone and the opening ping motif; the pulse,
// the toms and the riser; the i-VI-iv-V drumbeat; the RATTLE into the BOOM and the motif's last ping.
// Render (from an empty working dir; needs PLAYWRIGHT_DIR, see render.mjs):
//   node <repo>/tools/trailer/music/render.mjs score-v5.js && python3 <repo>/tools/trailer/music/master.py   -> music.wav
// Sample used: assets/sfx/boom_2.wav (passed in by render.mjs).

window.renderScore = async function renderScore(samples = {}) {
  const SR = 48000, LEN = 41.25
  const ctx = new OfflineAudioContext(2, SR * LEN, SR)
  const {
    B, S16, at, mtof, osc, route, master, mix, hallOut, hugeOut, dOut, duck,
    pad, ping, kick, snare, tom, hat, crash, braam, subDrop, impact, swellInto, whoosh, riser,
    pulseLP, pulseG, pulseNote, bassG, bassNote, subNote, arpBus, arpNote, roomTone, sidechain, playSample, rattle, fadeOut, finish,
  } = scoreKit(ctx)

  // ===================================================================== SCORE
  // The picture, in bars (1.875 s): 1-6 four empty-map flyovers, a cut every 6 beats;
  // 7-8 the cyan line-up, 9-10 the gold one, the last beat of 10 a break; 11-16 gameplay,
  // a cut on every downbeat (the clips bring their own guns); 17-18 the slow-motion hero
  // moment, the whip at 30.9375 and the shotgun blast at 32.34375 (the take brings its own
  // blast); 19-22 the end card, the title on the downbeat of 19.
  const D1 = 26, A1 = 33, Bb1 = 34, G1 = 31, D2 = 38, A2 = 45, C3s = 49
  const D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, Bb3 = 58, C4 = 60, D4 = 62, E4 = 64, F4 = 65
  const C5s = 73, D5 = 74, E5 = 76, F5 = 77, A5 = 81, D6 = 86, E6 = 88

  const FLY = [at(1), at(2, 2), at(4), at(5, 2)] // 0, 2.8125, 5.625, 8.4375
  const LINE1 = at(7)                            // 11.25 cyan line-up
  const LINE2 = at(9)                            // 15.0  gold line-up
  const BREAK = at(10, 3)                        // 18.28125
  const DROP = at(11)                            // 18.75
  const HERO = at(17)                            // 30.0    the floor drops out
  const WHIP = at(17, 2)                         // 30.9375 the camera whips onto the teammate
  const BLAST = at(18, 1)                        // 32.34375 the slowed shotgun blast
  const ROLL = at(18, 2)                         // 32.8125
  const CARD = at(19)                            // 33.75

  // ---- Bars 1-6: the build, four flyovers -------------------------------------
  roomTone(0, BREAK, 0.05)
  {
    // the low D, rising slowly to the line-ups, thinning out over the last bar
    const o = osc('sine', mtof(D1), 0, BREAK + 0.1), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), 0, BREAK + 0.1, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(0.11, 3.6)
    g.gain.linearRampToValueAtTime(0.15, LINE1)
    g.gain.setValueAtTime(0.15, at(10))
    g.gain.linearRampToValueAtTime(0, BREAK)
    o.connect(g); route(g, { dest: mix })
  }
  pad([D3, A3, E4, F4], 0.15, FLY[2] - 0.15, { att: 2.6, rel: 0.8, gain: 0.15, cutoff: 1000, hallS: 0.7, hugeS: 0.25 })
  pad([D3, F3, Bb3, C4], FLY[2] - 0.25, FLY[3] - 0.1, { att: 0.8, rel: 0.6, gain: 0.16, cutoff: 1350, hallS: 0.65, hugeS: 0.15 })
  pad([D3, G3, Bb3, D4], FLY[3] - 0.25, LINE1 - 0.1, { att: 0.8, rel: 0.5, gain: 0.18, cutoff: 1700, hallS: 0.6, hugeS: 0.1 })
  // the opening motif (A F E D) across the first two flyovers, a fragment on each of the next two
  ping(A5, FLY[0] + 1.5 * B, 0.55, { pan: -0.3 })
  ping(F5, FLY[0] + 3 * B, 0.38, { pan: 0.35 })
  ping(E6, FLY[1] + 1.5 * B, 0.42, { pan: -0.15 })
  ping(D6, FLY[1] + 3 * B, 0.5, { pan: 0.25 })
  ping(A5, FLY[2] + 2 * B, 0.3, { pan: 0.4 })
  ping(E6, FLY[3] + 2 * B, 0.28, { pan: -0.4 })
  // each cut: a distant low hit, a little bigger each time, and a swell drawing into it
  FLY.forEach((t, i) => {
    if (i) swellInto(t, 1.1, 0.08 + 0.04 * i, { f0: 500, f1: 4500 + 1200 * i, pan0: i % 2 ? -0.3 : 0.3, pan1: 0 })
    impact(t, 0.28 + 0.07 * i, { lpf: 400 + 120 * i, hugeS: 0.7, hallS: 0, sub: 0.45 + 0.08 * i })
    kick(t, 0.45 + 0.08 * i, { lpf: 220, hugeS: 0.5, dest: mix })
  })
  // the last flyover: a ticking clock and a heartbeat under it
  for (let t = FLY[3], i = 0; t < LINE1 - 0.01; t += B / 2, i++) {
    const prog = (t - FLY[3]) / (LINE1 - FLY[3])
    hat(t, (0.04 + 0.09 * prog) * (i % 2 ? 0.55 : 1), false, i % 2 ? 0.35 : -0.35)
  }
  for (const t of [at(6), at(6, 2)]) {
    kick(t, 0.55, { lpf: 160, hugeS: 0.35, dest: mix }); kick(t + 0.24, 0.35, { lpf: 160, hugeS: 0.35, dest: mix })
  }
  swellInto(LINE1, 1.4, 0.22, { f0: 600, f1: 7000, pan0: -0.3, pan1: 0.2 })

  // ---- Bars 7-10: the line-ups. The pulse comes in under the cyan trio; the drums tighten under the gold.
  // cyan: v4's launch hit, the camera skimming low and rushing up
  kick(LINE1, 0.85, { hugeS: 0.25, lpf: 900 })
  impact(LINE1, 0.5, { lpf: 900, hugeS: 0.55 })
  tom(LINE1, 62, 0.8)
  whoosh(LINE1 + 0.02, LINE1 + 1.7, 0.22, { f0: 3200, f1: 350, pan0: -0.7, pan1: 0.8 })
  // gold: the same move mirrored, a step heavier
  kick(LINE2, 0.95, { hugeS: 0.25, lpf: 1200 })
  impact(LINE2, 0.6, { lpf: 1100, hugeS: 0.55 })
  tom(LINE2, 55, 0.85)
  braam(LINE2, D1, 0.3, 1.2, { voicing: [12, 19, 24], hugeS: 0.3 })
  whoosh(LINE2 + 0.02, LINE2 + 1.7, 0.24, { f0: 3200, f1: 350, pan0: 0.7, pan1: -0.8 })
  // v4's walk, launch, run and rim chords, a bar each, the last one cut by the break
  pad([D3, F3, A3, C4], LINE1 - 0.2, at(8) - 0.1, { att: 0.6, rel: 0.5, gain: 0.13, cutoff: 1200, hallS: 0.6 })
  pad([D3, F3, Bb3, C4], at(8) - 0.2, LINE2 - 0.1, { att: 0.6, rel: 0.6, gain: 0.14, cutoff: 1350, hallS: 0.6 })
  pad([D3, G3, Bb3, D4], LINE2 - 0.2, at(10) - 0.1, { att: 0.5, rel: 0.5, gain: 0.14, cutoff: 1500, hallS: 0.6 })
  pad([D3, C3s + 12, E4, Bb3], at(10) - 0.15, BREAK - 0.02, { att: 0.4, rel: 0.02, gain: 0.1, cutoff: 1400, hallS: 0.5 })
  ping(A5, at(7, 2), 0.28, { pan: 0.4 })
  ping(E6, at(9, 2), 0.26, { pan: -0.4 })

  // the pulse: 8ths on D, then 16ths an octave up and thinning, the filter opening all the way to the break
  pulseG.gain.setValueAtTime(0.12, LINE1)
  pulseG.gain.linearRampToValueAtTime(0.35, at(8))
  pulseG.gain.linearRampToValueAtTime(0.48, LINE2)
  pulseG.gain.linearRampToValueAtTime(0.24, at(10))
  pulseG.gain.linearRampToValueAtTime(0.14, BREAK - 0.03)
  pulseG.gain.linearRampToValueAtTime(0, BREAK)
  pulseLP.frequency.setValueAtTime(150, LINE1)
  pulseLP.frequency.exponentialRampToValueAtTime(600, LINE2)
  pulseLP.frequency.exponentialRampToValueAtTime(1600, BREAK)
  for (let t = LINE1, i = 0; t < BREAK - 0.01; i++) {
    const last = t >= at(10) - 1e-6, step = last ? S16 : B / 2
    pulseNote((i % 8 === 7 ? D3 : (i % 8 === 5 ? A2 : D2)) + (last ? 12 : 0), t, step * 0.9, i % 2 === 0 ? 0.9 : 0.6)
    t += step
  }
  // ticking hats, building to the break
  for (let t = LINE1, i = 0; t < BREAK - 0.01; t += S16, i++) {
    const prog = (t - LINE1) / (BREAK - LINE1)
    hat(t, (0.08 + 0.18 * prog) * [1, 0.4, 0.65, 0.4][i % 4], false, i % 2 ? 0.35 : -0.35)
  }
  // the drums: a kick a bar, then two, then four, then the fill alone; toms under both line-ups
  kick(at(8), 0.75, { lpf: 1000, dec: 0.3 }); kick(at(8, 2), 0.7, { lpf: 1000, dec: 0.3 })
  for (const beat of [1, 2, 3]) kick(at(9, beat), 0.65, { lpf: 1400, dec: 0.28 })
  kick(at(10), 0.6, { lpf: 1800, dec: 0.22 })
  tom(at(7, 2), 55, 0.5); tom(at(7, 3, 2), 70, 0.4)
  tom(at(8, 1, 2), 62, 0.45); tom(at(8, 3), 55, 0.5); tom(at(8, 3, 2), 70, 0.45)
  tom(at(9, 1, 2), 62, 0.5); tom(at(9, 2, 2), 70, 0.45); tom(at(9, 3, 2), 70, 0.5)
  riser(LINE2, BREAK, 0.8)
  // bar 10 fill: toms, then snare 16ths into the break
  ;[[4, 150, 0.3, -0.5], [5, 150, 0.27, -0.4], [6, 120, 0.34, 0], [7, 120, 0.3, 0.1], [8, 100, 0.38, 0.4]]
    .forEach(([s, f, v, p]) => tom(at(10) + s * S16, f, v, p))
  for (let s = 8; s < 12; s++) snare(at(10) + s * S16, 0.3 + 0.17 * (s - 8), { hallS: 0.3, pitch: 1 + 0.04 * (s - 8) })

  // ---- The break: the last beat of bar 10, a held breath ----------------------
  // the room dries out under the gold line-up, the break is near silence, the drop opens it all again
  master.gain.setValueAtTime(1, BREAK)
  master.gain.linearRampToValueAtTime(0.02, BREAK + 0.03)
  master.gain.setValueAtTime(0.02, DROP)
  master.gain.linearRampToValueAtTime(1, DROP + 0.002)
  for (const [node, v] of [[hallOut, 0.9], [hugeOut, 0.8], [dOut, 0.55]]) {
    node.gain.setValueAtTime(v, LINE2)
    node.gain.linearRampToValueAtTime(v * 0.5, BREAK)
    node.gain.linearRampToValueAtTime(v * 0.3, BREAK + 0.05)
    node.gain.setValueAtTime(v * 0.3, DROP - 0.006)
    node.gain.linearRampToValueAtTime(v, DROP)
  }

  // ---- Bars 11-16: THE DROP, then v4's drumbeat under six gameplay cuts ---------
  braam(DROP, D1, 0.9, 2.6, { voicing: [12, 19, 24, 27, 31] })
  impact(DROP, 0.85)
  kick(DROP, 1.1)
  crash(DROP, 1.0, 2.6)
  if (samples.boom) await playSample(samples.boom, DROP, { gain: 0.5 })

  const chords = [
    { root: D2, sub: D1, pad: [D3, F3, A3, D4], arp: [D4, F4, A3 + 12, D4 + 12, F4 + 12] },
    { root: Bb1, sub: Bb1, pad: [D3, F3, Bb3, D4], arp: [Bb3, D4, F4, Bb3 + 12, D4 + 12] },
    { root: G1, sub: G1, pad: [D3, G3, Bb3, D4], arp: [G3, Bb3, D4, G3 + 12, Bb3 + 12] },
    { root: A1, sub: A1, pad: [C3s, E3, A3, C3s + 12], arp: [A3, C3s + 12, E4, A3 + 12, C3s + 24] },
  ]
  // four on the floor with a push; the low end and the rhythm carry it, the guns get the mids
  const kicksA = [0, 4, 8, 11, 12], kicksB = [0, 4, 7, 8, 12, 14]
  const pops = { 2: 12, 6: 12, 10: 12, 13: 7, 14: 12 }
  const pat = [3, 0, 2, 1, 4, 0, 2, 1, 3, 0, 2, 1, 4, 2, 3, 1]
  const kickTimes = []
  arpBus.gain.value = 0.7
  bassG.gain.value = 0.6
  for (let b = 0; b < 6; b++) {
    const bar = 11 + b, c = chords[b % 4], t0 = at(bar), half2 = b >= 4
    const fill = b === 3 // bar 14: a fill into the second half
    const stop = fill ? 12 : 16 // where the 16ths stop for the fill
    for (let s = 0; s < Math.min(stop, 15); s++) { // the last 16th rests: a breath before every cut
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
    if (b % 4 === 1) snare(t0 + 15 * S16, 0.6, { hallS: 0.2 })
    if (b % 4 === 2) snare(t0 + 14 * S16, 0.5, { hallS: 0.2 })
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
    if (b === 4) {
      braam(t0, D1, 0.42, 1.8, { voicing: [12, 19, 24, 27] })
      crash(t0, 0.85, 2.2); impact(t0, 0.75, { lpf: 1400, hugeS: 0.3, sub: 0.5 })
    } else if (b) {
      crash(t0, 0.6, 1.6, { hallS: 0.3, hugeS: 0.05 }); impact(t0, 0.65, { lpf: 1000, hugeS: 0.2, sub: 0.45 })
    }
    tom(t0 + 6 * S16, 68, 0.5, -0.3)
    if (!fill) tom(t0 + 14 * S16, 58, 0.42, 0.3)
  }
  braam(at(13), G1, 0.26, 1.2, { voicing: [12, 19, 24], hugeS: 0.2 })
  // bar 14 fill: toms, then snare 16ths into the second half
  ;[[8, 150, 0.7, -0.5], [9, 150, 0.6, -0.4], [10, 110, 0.72, 0], [11, 110, 0.64, 0.1], [12, 78, 0.85, 0.4], [14, 78, 0.78, 0.5]]
    .forEach(([s, f, v, p]) => tom(at(14) + s * S16, f, v, p))
  for (let s = 12; s < 16; s++) snare(at(14) + s * S16, 0.65 + 0.2 * (s - 12), { hallS: 0.3, pitch: 1 + 0.04 * (s - 12) })
  swellInto(at(15), 0.5, 0.3, { f0: 1200, f1: 10000 })
  // the opening motif on the bells from the last cut into the slow motion: v4's lead line, without
  // the synth; the E on the cut, the D on the whip, the C# on bar 18
  ;[[A5, at(16), 0.62], [F5, at(16, 2), 0.58], [E5, at(17), 0.62], [D5, at(17, 2), 0.58], [C5s, at(18), 0.65]]
    .forEach(([m, t, v], i) => ping(m, t, v, { pan: i % 2 ? 0.1 : -0.1, hallS: 0.6, delayS: 0.3 }))
  sidechain(kickTimes, DROP - 0.05, CARD + 0.2)

  // ---- Bars 17-18: the hero moment, slow motion; the score is not ducked here ----
  // the floor drops out on the cut: no drums, no bass, no sub. The progression goes on at half
  // speed, drenched: the iv under the whip, the V from bar 18 dissolving under the RATTLE, over
  // the low D from the build.
  pad(chords[2].pad, HERO, at(18) - 0.05, { att: 0.35, rel: 0.3, gain: 0.2, cutoff: 650, hallS: 0.4, hugeS: 0.8, lfo: 0.3 })
  pad(chords[3].pad, at(18) - 0.2, ROLL, { att: 0.6, rel: CARD - ROLL - 0.1, gain: 0.2, cutoff: 750, hallS: 0.4, hugeS: 0.5, lfo: 0.3 })
  {
    const o = osc('sine', mtof(D1), HERO, CARD), g = ctx.createGain()
    const o2 = osc('sine', mtof(D2), HERO, CARD, 3), g2 = ctx.createGain(); g2.gain.value = 0.5
    o2.connect(g2); g2.connect(g)
    g.gain.setValueAtTime(0, HERO)
    g.gain.linearRampToValueAtTime(0.14, BLAST)
    g.gain.setValueAtTime(0.14, ROLL)
    g.gain.linearRampToValueAtTime(0, CARD - 0.05) // out under the RATTLE: the floor is clear for the BOOM
    o.connect(g); route(g, { dest: mix })
  }
  // the whip: a swish from the whip, peaking as the head turns, falling as the teammate goes by
  whoosh(WHIP, WHIP + 0.6, 0.55, { f0: 5000, f1: 300, pan0: -0.8, pan1: 0.8, hallS: 0.25, hugeS: 0.35 })
  // the blast: the take brings the slowed shotgun; under it an intake of air, a slow deep hit
  // with the sub, the V on the brass, and the air ringing after, all clearing for the RATTLE
  swellInto(BLAST, 0.9, 0.22, { f0: 500, f1: 9000, pan0: 0.3, pan1: 0, hallS: 0.15 })
  kick(BLAST, 0.8, { lpf: 400, hugeS: 0.7 })
  impact(BLAST, 0.65, { lpf: 700, hugeS: 0.9, sub: 0.9 })
  braam(BLAST, A1, 0.42, 0.9, { voicing: [12, 19, 24], hugeS: 0.5, hallS: 0.3 })
  crash(BLAST, 0.4, 1.4, { hallS: 0.4, hugeS: 0.45 })

  rattle(ROLL, CARD)
  riser(at(18), CARD, 0.3)

  // ---- Bars 19-22: BOOM, the card; the motif rings out and comes home ----------
  braam(CARD, D1, 0.85, 4.6, { voicing: [0, 12, 19, 24, 27], hugeS: 0.5, hallS: 0.3 })
  kick(CARD, 1.3, { hugeS: 0.4 })
  impact(CARD, 1.2, { lpf: 2200, hugeS: 0.7, sub: 0 })
  subDrop(CARD, 75, 27, 3.6, 0.95)
  crash(CARD, 1.2, 4.5, { hallS: 0.4, hugeS: 0.3 })
  if (samples.boom) await playSample(samples.boom, CARD, { gain: 0.55 })
  // Dm(add9), then the 9th steps down to the root under the last ping
  pad([D3, A3, E4, F4], CARD + 0.6, at(21) - 0.1, { att: 1.6, rel: 1.4, gain: 0.14, cutoff: 1000, hallS: 0.7, hugeS: 0.3 })
  pad([D3, A3, D4, F4], at(21) - 0.6, 39.6, { att: 1.2, rel: 1.2, gain: 0.12, cutoff: 850, hallS: 0.7, hugeS: 0.3 })
  {
    const o = osc('sine', mtof(D1), CARD + 1, 40.9), g = ctx.createGain()
    g.gain.setValueAtTime(0, CARD + 1); g.gain.linearRampToValueAtTime(0.18, CARD + 3)
    g.gain.setValueAtTime(0.18, at(21)); g.gain.linearRampToValueAtTime(0, 40.6)
    o.connect(g); route(g, { dest: mix })
  }
  // the motif once more, slowing, the last D left to ring
  ping(A5, at(19, 2), 0.45, { pan: -0.3 })
  ping(F5, at(19, 3, 2), 0.32, { pan: 0.35 })
  ping(E6, at(20, 1, 2), 0.36, { pan: -0.15 })
  ping(D6, at(21), 0.45, { pan: 0, hugeS: 0.35 })

  // ---- the final fade: silent well before 41.25 --------------------------------
  fadeOut(38.4, 40.7)

  return finish()
}
