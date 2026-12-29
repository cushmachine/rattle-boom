#!/usr/bin/env node
// Who is in the sun on DEEP and LATTICE, or in the light on BIG STAR, CORNER, LANE, AIRLOCK and TORUS (src/shade.js), no browser:
//
//   node tools/shade-check.mjs
//
//   lit      a body with nothing toward the sun has all of it, whatever is behind it
//   dark     one behind a block has none, and one stood on the block's dark side
//   edge     a hand's width either side of a shadow's edge, for a block lying at an angle too
//   crossing a body across the edge has a part of it, less the further in it is
//   beam     a girder, longer than it is thick and square to the axes, throws a shadow its own shape
//   random   the ray test agrees with walking along the ray, 4,000 blocks (half of them beams) and bodies
//   easing   a shadow is entered in 0.15 to 0.25 s, never brightening; a spawn, a jump
//            or a body that was hidden takes it at once
//   neon     a tube lights who stands before it, not who is round the back or behind a block, as far as it is said to
//   core     a light that is a place: nobody is in its own shadow, a block's runs outward from it, and it
//            is as strong as what gets out to there; and out of BIG STAR's (src/core.js) that is all of it
//            a few steps off, next to none on its bare armour, and a good deal beside a crack
//   lamps    and several: a body has the sum of them; CORNER's (src/lamps.js) light a pool each and no other
//            tunnel, are out where they are said to be, and give amber's tunnel exactly what they give cyan's;
//            no place has light of two (the shader looks no further than the first), and the fan's is steady
//   slots    LANE's sun (src/slots.js) is by a slot or not at all, never on the wall it comes through, and no coil's
//            slot runs into another; amber's half has exactly what cyan's has, and each stretch has light and dark
//   lock     AIRLOCK's beams (src/locks.js) are where they are said to be, all of it inside a corridor and none beside its mouth; they give out down the dock, and nothing jumps on the way through;
//            no place has light of two; amber's dock has exactly what cyan's has, at every depth some of both, and so has the lock's own face
//   bars     TORUS's (src/bars.js): lit by a bar, dark in the middle of the tread, at a window and behind a cube; before a gate lit, and in its
//            colour, which a bar has none of; lengths end to end are one line; nothing jumps on the way round or through a spoke; and amber's half has exactly what cyan's has
//   leaning  a box that leans, as a stone's floor does, throws a shadow its own shape
//   guns     a gun goes dark with its holder, and comes back exactly as it was
//
// Exits 1 on any FAIL. Runs in CI.
import { Shade, BodyLight, dim, undim } from '../src/shade.js'
import { mulberry32 } from '../src/rng.js'
import { A, E, J, LAMPS, ON, SOURCES, STEP, falls, world } from '../src/lamps.js'
import { LEAN, PANE, RIBS, SILL, SLOTS, SUN, TALL, L as LONG, W, through } from '../src/slots.js'
import { BEAMS, BORE, DEEP as BACK_OF, FACE, GUARD, LOCKS, L as DOCK, OFF, W as HALF_DOCK, gain, halo, onPilot } from '../src/locks.js'
import { FAINT, FULL, bar, line, shows, strung } from '../src/bars.js'
import { BETWEEN, CRACKS, HALF, coreLight, crackLight, gets, lantern } from '../src/core.js'

let failed = 0
const say = (ok, what, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  [${JSON.stringify(info)}]`); if (!ok) failed++ }
const v = (x, y, z) => ({ x, y, z }), level = { x: 0, y: 0, z: 0, w: 1 }
const turned = (x, y, z, a) => { const l = Math.hypot(x, y, z), s = Math.sin(a / 2) / l; return { x: x * s, y: y * s, z: z * s, w: Math.cos(a / 2) } }

// The sun along +x, a block 5 m to a half side at the origin: its shadow is |y|, |z| < 5 on the -x side.
const one = new Shade({ sun: v(1, 0, 0), blocks: [{ c: v(0, 0, 0), h: 5, q: level }] })
const at = (s, x, y, z) => s.reach(v(x, y, z), 0, 1, 0)

let g = [at(one, 20, 0, 0), at(one, 5.9, 0, 0), at(one, -20, 12, 0)]
say(g.every(x => x === 1), 'lit: before the block, on its lit face, and beside its shadow', g)
g = [at(one, -20, 0, 0), at(one, -5.9, 0, 0), at(one, -300, 0, 0)]
say(g.every(x => x === 0), 'dark: behind the block, on its dark face, and 300 m down its shadow', g)

const ray = (s, x, y, z) => s.clear(x, y, z, 500, 0, 0)
g = [ray(one, -20, 4.9, 0), ray(one, -20, 5.1, 0), ray(one, -20, 0, -4.9), ray(one, -20, 0, -5.1)]
say(g.join() === 'false,true,false,true', 'edge: 10 cm inside and out, on two sides', g)
// Turned an eighth about x, its shadow is a diamond, 5 * sqrt(2) to its corner.
const tilt = new Shade({ sun: v(1, 0, 0), blocks: [{ c: v(0, 0, 0), h: 5, q: turned(1, 0, 0, Math.PI / 4) }] })
g = [ray(tilt, -20, 6.97, 0), ray(tilt, -20, 7.17, 0), ray(tilt, -20, 4.9, 4.9)]
say(g.join() === 'false,true,true', 'edge: the corner of one lying at an angle', g)

g = [6, 5.5, 5.2, 4.8, 4.5, 4].map(y => at(one, -20, y, 0))
say(g[0] === 1 && g.at(-1) === 0 && g.every((x, i) => !i || x <= g[i - 1]) && new Set(g).size >= 5, 'crossing: less and less of it', g)

// 40 m of girder along y, 3.5 to a half side across.
const girder = new Shade({ sun: v(1, 0, 0), blocks: [{ c: v(0, 0, 0), h: v(3.5, 20, 3.5) }] })
g = [ray(girder, -50, 19.9, 3.4), ray(girder, -50, 20.1, 0), ray(girder, -50, 0, 3.6), at(girder, -4.4, 0, 0), at(girder, 4.4, 0, 0)]
say(g.join() === 'false,true,true,0,1', 'beam: its own shape, along it and across', g)

{
  const r = mulberry32(5), n = () => r() * 2 - 1
  let wrong = 0, blocked = 0, close = 0
  for (let i = 0; i < 4000; i++) {
    const s = 1 + 5 * r(), h = i % 2 ? v(s, s, s) : v(s, 1 + 5 * r(), 1 + 5 * r()), q = turned(n(), n(), n(), r() * 6), c = v(n() * 5, n() * 5, n() * 5), p = v(n() * 12, n() * 12, n() * 12), d = v(n() * 30, n() * 30, n() * 30)
    // How far in: from the middle, in the block's frame, the furthest of the three.
    const depth = t => {
      const x = p.x + d.x * t - c.x, y = p.y + d.y * t - c.y, z = p.z + d.z * t - c.z
      const a = -q.x, b = -q.y, e = -q.z, tx = 2 * (b * z - e * y), ty = 2 * (e * x - a * z), tz = 2 * (a * y - b * x)
      return Math.min(h.x - Math.abs(x + q.w * tx + b * tz - e * ty), h.y - Math.abs(y + q.w * ty + e * tx - a * tz), h.z - Math.abs(z + q.w * tz + a * ty - b * tx))
    }
    let best = -Infinity
    for (let k = 0; k <= 2000; k++) best = Math.max(best, depth(k / 2000))
    if (Math.abs(best) < 0.05) { close++; continue } // a graze: the walk's steps are 3 cm
    const got = !new Shade({ sun: d, blocks: [{ c, h: i % 2 ? s : h, q }] }).clear(p.x, p.y, p.z, d.x, d.y, d.z)
    if (best > 0) blocked++
    if (got !== best > 0) wrong++
  }
  say(!wrong && blocked > 200, 'random: the same answer as walking the ray', { wrong, blocked, grazes: close })
}

{
  const l = new BodyLight(), dark = v(-20, 0, 0), sun = v(-20, 6.5, 0), to = (p, dt = 1 / 60, seen = true) => { one.fall(l, p, level, seen, dt); return l.uniforms.uReach.value }
  const first = to(sun)
  let t = 0, was = first, rose = false
  // Two metres and a half at once: under what counts as being put there.
  const near = v(-20, 4.1, 0)
  while (l.uniforms.uReach.value > 0.05 && t < 2) { const x = to(near); if (x > was) rose = true; was = x; t += 1 / 60 }
  say(first === 1 && !rose && t >= 0.15 && t <= 0.26, 'easing: into a shadow', { first, s: +t.toFixed(2) })
  to(sun); to(v(-20, 30, 0))
  g = [to(dark), (to(v(-20, 30, 0)), to(v(-20, 30, 0), 1 / 60, false), l.fresh), to(dark)]
  say(g[0] === 0 && g[1] && g[2] === 0, 'easing: none for a jump, or for one that was hidden', g)
}

{
  const tube = { a: v(-2, 5.3, 0), b: v(2, 5.3, 0), n: v(0, 1, 0), color: { r: 0, g: 1, b: 1 } }
  const s = new Shade({ sun: v(1, 0, 0), blocks: [{ c: v(0, 0, 0), h: 5, q: level }, { c: v(0, 12, 0), h: 1, q: level }], tubes: [tube] })
  const lum = (x, y, z) => { s.near(v(x, y, z)); return +s.e[1].toFixed(3) }
  g = [lum(0, 6, 1), lum(0, 6, 4), lum(0, -6, 0), lum(0, 13.5, 0), lum(0, 6, 12)]
  say(g[0] > 0.5 && g[1] > 0 && g[1] < g[0] / 4 && !g[2] && !g[3] && !g[4], 'neon: near, less near, round the back, behind a block, far', g)
  const far = new Shade({ sun: v(1, 0, 0), blocks: [], tubes: [{ ...tube, reach: 24, power: 7 }] })
  far.near(v(0, 6, 12)); const a = far.e[1]; far.near(v(0, 6, 25)); const b = far.e[1]
  say(a > 0.01 && !b, 'neon: a bigger lamp reaches further, and stops', [a, b].map(x => +x.toFixed(3)))
  s.near(v(0, 6, 4))
  say(s.e[5] < -0.9 && s.e[3] === 0, 'neon: from the side it is on', [...s.e.slice(3)].map(x => +x.toFixed(2)))
}

{
  const core = { c: v(0, 0, 0), h: 5, q: level, out: () => 0.5 }, s = new Shade({ core, blocks: [{ c: v(0, 20, 0), h: 2, q: level }], gates: [{ at: -30, color: { r: 0, g: 1, b: 1 } }], w: 4, h: 4 })
  g = [at(s, 20, 0, 0), at(s, 0, 30, 0), at(s, 0, 10, 0), at(s, 3.4, 40, 0), at(s, 9, 40, 0)]
  say(g.slice(0, 3).join() === '0.5,0,0.5' && g[3] === 0 && g[4] === 0.5, 'core: lit all round, dark behind a block, and its shadow widens', g)
  const l = new BodyLight()
  s.fall(l, v(0, 0, 12), level, true, 1 / 60)
  say(l.uniforms.uSunAt.value.join() === '0,0,-1' && l.uniforms.uReach.value === 0.5 && l.uniforms.uNear.value[1] === 0, 'core: which way it is, and that it stands before a gate', [l.uniforms.uSunAt.value, l.uniforms.uNear.value])
  const up = 0.95, [u0, v0, u1, v1] = CRACKS[1][0]
  // The barest spot on that face, a body's middle over it.
  let bare = [0, 0, 9]
  for (let a = -18; a <= 18; a++) for (let b = -18; b <= 18; b++) { const e = crackLight(1, a, b, up); if (e < bare[2]) bare = [a, b, e] }
  g = [coreLight(HALF + up, v0, u0), coreLight(HALF + up, bare[1], bare[0]), coreLight(HALF + 12, bare[1], bare[0])].map(x => +x.toFixed(2))
  say(g[0] > 0.9 && g[1] < 0.15 && g[2] === 1, 'core: beside a crack, on bare armour, and twelve metres off it', g)
  g = [lantern(HALF, (v0 + v1) / 2, (u0 + u1) / 2), lantern(HALF, bare[1], bare[0])]
  say(g[0] === 1 && g[1] === 0, 'core: it throws its cracks outward', g)
  g = [gets(3 * HALF, 3 * (v0 + v1) / 2, 3 * (u0 + u1) / 2), gets(3 * HALF, 3 * bare[1], 3 * bare[0])]
  say(g[0] === 1 && g[1] === BETWEEN, 'core: out in the room a body in what they throw has all of it, and one between as little as the wall there', g)
}

{
  const s = new Shade({ lights: [{ c: v(0, 0, 0), out: () => 0.3 }, { c: v(20, 0, 0), out: () => 0.9 }], blocks: [{ c: v(-5, 0, 0), h: 2, q: level }] })
  const l = new BodyLight()
  g = [at(s, 10, 0, 8), at(s, -10, 0, 0)]
  s.fall(l, v(10, 0, 8), level, true, 1 / 60); const to = [...l.uniforms.uSunAt.value].map(x => +x.toFixed(2))
  say(g[0] === 1 && g[1] === 0 && to[0] > 0.5, 'lamps: the sum of two, none behind a block, and toward the one that gives most', { g, to })
  const all = (line, a, x, y) => ON.reduce((k, lamp) => k + falls(lamp, ...world(line, [a, x, y])), 0), mid = i => J + STEP * (i + 0.5)
  g = [0, 1, 2, 3].flatMap(i => [all(0, mid(i), 0, 0), all(0, mid(i) + STEP / 2, 0, 0)]).map(x => +x.toFixed(2))
  say(g.every((x, i) => i % 2 ? x === 0 : x === 1), 'lamps: a pool under each and dark between, down the middle of a tunnel', g)
  const r = mulberry32(9)
  let differ = 0, lit = 0
  for (let i = 0; i < 4000; i++) { const p = [J + r() * (E - J), (r() * 2 - 1) * A, (r() * 2 - 1) * A], k = all(0, ...p); if (k) lit++; if (Math.abs(k - all(1, ...p)) > 1e-9) differ++ }
  say(!differ && lit > 800 && lit < 2400, "lamps: amber's tunnel is lit just as cyan's is, and most of it is dark", { differ, lit, of: 4000 })
  say(LAMPS.length - ON.length === 3 && [0, 1, 3].every(i => !ON.some(l => l.line === 2 && falls(l, ...world(2, [mid(i), 0, 0])))) && all(2, mid(2), 3.6, 0) > 0.9, 'lamps: three of the last tunnel are out, and one is not', +all(2, mid(2), 3.6, 0).toFixed(2))
  let two = 0, some = 0
  for (let i = 0; i < 60000; i++) { const line = i % 4, p = line === 3 ? [0, 1, 2].map(() => (r() * 2 - 1) * J) : world(line, [J + r() * (E - J), (r() * 2 - 1) * A, (r() * 2 - 1) * A]), k = SOURCES.filter(l => falls(l, ...p) > 0.004).length; if (k) some++; if (k > 1) two++ }
  say(!two && some > 15000, 'lamps: no place is lit by two of them', { two, some, of: 60000 })
  const fan = SOURCES.at(-1), by = (a, x, y) => +falls(fan, ...world(2, [a, x, y])).toFixed(2)
  g = [by(94, 6, 6), by(94, -6, 6), by(94, 0, 0), by(78, 6, 6)]
  say(g[0] > 0.1 && g[0] < 0.9 && g[1] === g[0] && !g[2] && !g[3], "lamps: before the fan a body has what gets by its blades on the whole, whichever side it is; none behind its hub, none twenty metres off", g)
}

{
  const r = mulberry32(13), [sx] = SUN.at, on = (y, z, x) => { const k = (sx - x) / (sx - W); return [x, y * k, z * k] } // where what comes in at (y, z) is at x
  const { at, half } = SLOTS[0], mid = PANE / 2, z = at + LEAN * mid
  g = [through(...on(mid, z, 0)), through(...on(mid, z, -W)), through(...on(mid, z + half + 1, 0)), through(...on(0, at, 0)), through(...on(TALL + 0.6, at + LEAN * TALL, 0)), through(...on(mid, z + half - 0.3, 0)), through(...on(mid, z + half + 0.3, 0))].map(x => +x.toFixed(2))
  say(g.join() === '1,1,0,0,0,1,0', 'slots: by one, beside it, behind a sill, over the top of it, and 30 cm inside and out', g)
  let differ = 0, lit = 0
  const N = 40000, bays = Array.from({ length: 5 }, () => [0, 0])
  for (let i = 0; i < N; i++) { const p = [(r() * 2 - 1) * (W - 1), (r() * 2 - 1) * (W - 1), (r() * 2 - 1) * LONG], k = through(...p), b = bays[Math.min(4, Math.abs(p[2]) / 25 | 0)]; lit += k; b[0] += k; b[1]++; if (Math.abs(k - through(p[0], -p[1], -p[2])) > 1e-9) differ++ }
  g = bays.map(([a, b]) => +(a / b).toFixed(2))
  say(!differ && g.every(x => x > 0.1 && x < 0.7), "slots: amber's half is lit just as cyan's is, and every 25 m of it has some of both", { differ, lit: +(lit / N).toFixed(2), 'by 25 m': g })
  const ends = SLOTS.map(l => [l.at - LEAN * TALL - l.half, l.at + LEAN * TALL + l.half]).sort((a, b) => a[0] - b[0])
  say(ends.every(([a, b]) => RIBS.every(c => [-c, c].every(q => b < q - 5 || a > q + 5))) && SILL < PANE / 4, 'slots: clear of the coils', ends.length)
  const stone = new Shade({ sun: v(1, 0, 0), blocks: [{ c: v(0, 0, 0), h: v(5, 2, 6), q: level, lean: 0.5 }] })
  g = [ray(stone, -20, 4.8, 5.8), ray(stone, -20, 5.1, 5.8), ray(stone, -20, 0.8, 5.8), ray(stone, -20, -4.8, -5.8), ray(stone, -20, 0, 6.2)]
  say(g.join() === 'false,true,true,false,true', 'leaning: up with its floor at one end, down at the other', g)
}

{
  const guard = [-1, 1].map(s => ({ c: v(0, 0, s * GUARD.at), h: GUARD.h })), s = new Shade({ lights: BEAMS, blocks: guard }), far = DOCK - 1, half = BORE * (1 + (far - FACE) / BACK_OF)
  g = LOCKS.flatMap(([x, y]) => [at(s, x, y, 0), at(s, x + 4, y - 4, -FACE + 1), at(s, x, y, FACE + 2)])
  say(g.every((x, i) => x > (i % 3 === 2 ? 0.95 : 0.99)), 'lock: all of it inside each corridor, and at its mouth', g.length)
  g = [at(s, OFF, OFF, far), at(s, OFF - half + 2, OFF, -far), at(s, OFF - half - 2, OFF, -far), at(s, OFF / 2, 0, far), at(s, 0, half - 2, far), at(s, 0, 0, far), at(s, BORE + 1.5, 0, FACE + 1)].map(x => +x.toFixed(2))
  say(g[0] > 0.7 && g[1] > 0.7 && !g[2] && !g[3] && g[4] > 0.7 && !g[5] && !g[6], 'lock: at the far wall, in a corner\'s square, just in and out of it, between it and the middle one, in that, behind the guard; and beside a mouth', g)
  const r = mulberry32(17), N = 60000, deep = Array.from({ length: 5 }, () => [0, 0])
  let two = 0, differ = 0
  for (let i = 0; i < N; i++) {
    const p = [(r() * 2 - 1) * HALF_DOCK, (r() * 2 - 1) * HALF_DOCK, (r() < 0.5 ? -1 : 1) * (FACE + 0.01 + r() * (DOCK - FACE))], got = BEAMS.map(b => b.out(...p)), k = got.reduce((a, b) => a + b), d = deep[Math.min(4, (Math.abs(p[2]) - FACE) / 12 | 0)]
    if (got.filter(x => x > 0.004).length > 1) two++
    if (Math.abs(k - BEAMS.reduce((a, b) => a + b.out(p[0], -p[1], -p[2]), 0)) > 1e-9 || Math.abs(halo(p[0], p[1]) - halo(p[0], -p[1])) > 1e-9) differ++
    if (k > 0.5) d[0]++
    d[1]++
  }
  g = deep.map(([a, b]) => +(a / b).toFixed(2))
  say(!two, 'lock: no place is lit by two', { two, of: N })
  // Walked through from one dock to the other: which way its light comes from turns over, and never at once.
  const way = z => { const l = new BodyLight(); s.fall(l, v(OFF + 1, OFF - 2, z), level, true, 1 / 60); return [...l.uniforms.uSunAt.value, l.uniforms.uReach.value] }, walk = Array.from({ length: 401 }, (_, i) => way((i - 200) * 0.1))
  let step = 0
  for (let i = 1; i < walk.length; i++) step = Math.max(step, Math.hypot(...walk[i].map((x, j) => x - walk[i - 1][j])))
  say(step < 0.05 && walk[0][2] > 0.95 && walk[400][2] < -0.95 && Math.hypot(...walk[200].slice(0, 3)) < 0.01, 'lock: nothing jumps in a corridor: at most so much in 10 cm', { step: +step.toFixed(3), ends: [walk[0][2], walk[400][2]].map(x => +x.toFixed(2)) })
  const down = [FACE, 30, 50, DOCK].map(z => [gain(z), onPilot(z), gain(-z), onPilot(-z)])
  say(down.every(([a, b, c, d], i) => a === c && b === d && (!i || (a < down[i - 1][0] && b < down[i - 1][1]))) && down[3][0] < down[0][0] / 3, 'lock: a beam gives out down the dock, for walls and pilots, alike in both', down.map(x => x.slice(0, 2).map(y => +y.toFixed(2))))
  say(!differ && g.every((x, i) => x > 0.08 && x < 0.65 && (!i || x > g[i - 1])), "lock: amber's dock is lit just as cyan's is, more the further from it, and never all of it", { differ, 'by 12 m': g })
}

{
  // The ring and its spokes, as World._wheel has them.
  const N = 24, Ri = 47, Ro = 69, W = 22, Y = 9, S = 5.5, half = Math.PI / N, ci = Ri * Math.tan(half), co = Ro * Math.tan(half), edges = [], turn = p => v(-p.x, p.y, -p.z)
  for (let k = 0; k < N; k++) {
    const c = Math.cos(2 * half * k), s = Math.sin(2 * half * k), P = (R, u, y) => v(c * R - s * u, y, s * R + c * u)
    for (const y of [-Y, Y]) edges.push([P(Ro, -co, y), P(Ro, co, y)], [P(Ri, -ci, y), P(Ri, ci, y)])
    if (k % 6 === 0) for (const a of [-1, 1]) { edges.push([P(Ri, -ci, a * S), P(Ri, ci, a * S)], [P(Ri, a * ci, -S), P(Ri, a * ci, S)], [P(ci, a * ci, -S), P(ci, a * ci, S)]); for (const y of [-S, S]) edges.push([P(ci, a * ci, y), P(Ri, a * ci, y)]) }
  }
  const q2 = Math.SQRT1_2, gates = [[1, 1, 0], [-1, 0, 1]].map(([s, g, r]) => ({ normal: v(s * q2, 0, s * q2), color: { r, g, b: g }, w: 12.1, h: 9 })), strips = strung({ Ri, Ro, W, Y }, edges, gates)
  const s = new Shade({ strips, level: shows, blocks: [] }), on = (a, R, y) => at(s, Math.cos(a) * R, y, Math.sin(a) * R)
  g = [on(0.4, 67, 7), on(0.4, 49, -7), at(s, 25, 4.2, 4.2), on(-0.4, 68, 0), on(-0.4, 58, 8), on(-0.4, 58, 0)].map(x => +x.toFixed(2))
  say(g.slice(0, 3).every(x => x > 0.9) && !g[3] && !g[4] && !g[5], 'bars: by one, on the tread, on the hub and in a spoke; and mid tread, at a window, out in the middle', g)
  const low = strips.slice(0, 1), near = blocks => at(new Shade({ strips: low, level: shows, blocks }), 66.4, -6.4, 0) // edges[0] is the tread's lower corner
  g = [near([]), near([{ c: v(67.7, -7.7, 0), h: v(0.5, 0.5, 4), q: level }]), near([{ c: v(64, -4, 0), h: v(0.5, 0.5, 4), q: level }])].map(x => +x.toFixed(2))
  say(g[0] > 0.5 && !g[1] && g[2] === g[0], 'bars: none of one behind a block, and all of it before one', g)
  const e = p => { const l = new BodyLight(); s.fall(l, p, level, true, 1); return l.uniforms }, [cy, am, by] = [e(v(-q2 * 65, 0, -q2 * 65)), e(v(q2 * 65, 0, q2 * 65)), e(v(Math.cos(0.4) * 67, 7, Math.sin(0.4) * 67))]
  say(cy.uReach.value > 0.6 && Math.abs(cy.uReach.value - am.uReach.value) < 1e-9 && cy.uNear.value[2] > 0.05 && !cy.uNear.value[0] && Math.abs(am.uNear.value[0] - cy.uNear.value[1]) < 1e-9 && !am.uNear.value[2] && Math.max(...by.uNear.value) < 0.01, 'bars: before a gate, lit alike and in its colour; by a bar, in none', [cy, am, by].map(u => [u.uReach.value, ...u.uNear.value].map(x => +x.toFixed(2))))
  const two = [bar(v(-20, 0, 0), v(3, 0, 0)), bar(v(3, 0, 0), v(20, 0, 0))], whole = bar(v(-20, 0, 0), v(20, 0, 0)), off = [-6, 0, 2.9, 3, 3.1, 9].map(x => Math.abs(two[0].gives(v(x, 2, 0)) + two[1].gives(v(x, 2, 0)) - whole.gives(v(x, 2, 0))))
  say(Math.max(...off) < 0.004 && Math.abs(whole.gives(v(0, 2, 0)) - line(4)) < 0.01 && FAINT < FULL, 'bars: two lengths end to end are one', +Math.max(...off).toFixed(4))
  let step = 0
  for (const [f, len] of [[d => v(Math.cos(d / 66) * 66, 0, Math.sin(d / 66) * 66), 414], [d => v(Math.cos(d / 49) * 49, 7, Math.sin(d / 49) * 49), 307], [d => v(d - 68, -4, 4), 136], [d => v(Math.cos(0.3) * 67, d - 8, Math.sin(0.3) * 67), 16]]) {
    for (let i = 0, was = null; i < len * 10; i++) { const p = f(i / 10), x = at(s, p.x, p.y, p.z); if (was !== null) step = Math.max(step, Math.abs(x - was)); was = x }
  }
  const r = mulberry32(21); let differ = 0, lit = 0, dark = 0
  for (let i = 0; i < 8000; i++) { const a = r() * 2 * Math.PI, R = i % 4 ? 48 + r() * 20 : r() * 47, p = i % 4 ? v(Math.cos(a) * R, (r() * 2 - 1) * 8, Math.sin(a) * R) : v(R, (r() * 2 - 1) * 4.5, (r() * 2 - 1) * 5), t = turn(p), k = at(s, p.x, p.y, p.z); if (Math.abs(k - at(s, t.x, t.y, t.z)) > 1e-9) differ++; if (k > 0.85) lit++; if (k < 0.05) dark++ }
  say(!differ && lit > 1200 && dark > 2500, "bars: amber's half is lit just as cyan's is, with light and dark in it", { differ, lit, dark, of: 8000 })
  say(step < 0.1, 'bars: nothing jumps round the ring, through a spoke or up the tread: at most so much in 10 cm', +step.toFixed(3))
}

{
  const color = { r: 1, g: 0.5, b: 0.25, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b }, clone() { return { r: this.r, g: this.g, b: this.b } }, copy(o) { this.setRGB(o.r, o.g, o.b) } }
  const m = { color, envMapIntensity: 0.9, emissiveIntensity: 3.2, userData: {} }, l = new BodyLight(), out = () => [m.color.r, m.color.g, m.color.b, m.envMapIntensity, m.emissiveIntensity].map(x => +x.toFixed(4))
  dim(m, l)
  one.fall(l, v(20, 0, 0), level, true, 1 / 60); const day = out()
  one.fall(l, v(-20, 0, 0), level, true, 1 / 60); const night = out()
  dim(m, l); undim(m); const back = out()
  say(day.join() === '1,0.5,0.25,0.9,3.2' && back.join() === day.join() && night.every((x, i) => x < day[i] / 2), 'guns: dark with their holder, and back', { day, night })
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
