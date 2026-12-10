// The trailer's director, loaded by shoot.mjs into a page with no room.
//
// A cast of AI pilots in the landing's backdrop (no server): real Bots,
// wired into Combat the way Match wires a host's bots, so they fight each
// other with the game's own guns, hits and corpses. With vclock.js in front of
// the page, the whole thing is a pure function of the seed and the frame
// count, so the scout pass and every take see the same battle.
//
// Every frame, after the sim and before the draw (BR.preRender): step the
// cast, log what happened, and put the camera where the current shot says.
import * as THREE from 'three'
import { Bot } from '/src/bots.js'
import { TEAMS, homeStars } from '/src/match.js'
import { mulberry32 } from '/src/rng.js'
import { wear } from '/src/avatar.js'
import { CFG } from '/src/config.js'
import { trigger, coolWeapon } from '/src/combat.js'

const BR = globalThis.BR
const { scene, camera, combat, fx } = BR
const world = BR.world

const r2 = v => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100]
const V = a => new THREE.Vector3(a[0], a[1], a[2])

export const cine = {
  gamePose: { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 72 }, camGame: 0, hudOpacity: 1,
  frame: 0, t: 0, bots: new Map(), events: [], states: [],
  logStates: false, haloAlways: false, shot: null, renderOff: false,
  hold: new Map(), // id -> { aim }: bots standing still on their mark (cine.place), brains off
}
globalThis.cine = cine

// ------------------------------------------------------------------ the cast

// Combat calls back during the sim step, before preRender counts that frame
// (cine.frame++): its events belong to the frame that draws them, one on.
const simFrame = () => cine.frame + 1

function spawnStar(id, team) {
  const stars = homeStars(world, team)
  let best = null, bestD = -1
  for (let i = 0; i < 6; i++) {
    const s = stars[(world.play() * stars.length) | 0]
    let near = Infinity
    for (const b of combat.bodies) {
      if (!b.alive || b.id === id || b.team === team) continue
      near = Math.min(near, b.player.pos.distanceTo(s.position))
    }
    if (near > bestD) { bestD = near; best = s }
  }
  return best ?? world.randomStar()
}

cine.setup = ({ count = 8, classes = null, teams = null, me = false, seed = 7, lamps = true } = {}) => {
  globalThis.__vt.reseed(seed)
  // The world's play stream too, so where the cast spawns depends on the seed
  // alone and not on whatever the page drew from it while it booted.
  world.play = mulberry32((seed * 2654435761) >>> 0)
  BR.player.mesh.visible = !!me

  for (let i = 0; i < count; i++) {
    const id = 'b' + i, team = teams?.[i] ?? i % 2
    const cls = classes?.[i] ?? (i % 4 >= 2 ? 'marksman' : 'assault')
    const bot = new Bot(id, id.toUpperCase(), world, scene, combat, () => spawnStar(id, team), cls)
    bot.rng = mulberry32((seed * 7919 + i * 104729) >>> 0) // its own stream: see vclock.js
    bot.body = { id, player: bot.player, alive: true, vel: new THREE.Vector3(), team }
    bot.setTeam(TEAMS[team], false, team)
    bot.onFire = (w, o, d) => {
      bot.body.lastShot = performance.now()
      cine.events.push({ e: 'shot', f: simFrame(), id, w: w.name, o: r2(o), d: r2(d) })
    }
    bot.mode = bot.player.mode
    bot.wasDown = false
    combat.bodies.push(bot.body)
    cine.bots.set(id, bot)
  }
  // Your own body carries a lamp (main.js) so you never lose yourself against
  // a dark face; every pilot in the trailer is somebody's own body. Made after
  // the whole cast: a light's UUID comes off Math.random, and a draw between
  // two Bot constructors moves every later bot's first decisions.
  if (lamps) for (const bot of cine.bots.values()) {
    const lamp = new THREE.PointLight(0xdce8ff, 9, 20, 2)
    lamp.position.set(0, 1.2, 1.4)
    bot.player.mesh.add(lamp)
  }

  combat.onBodyImpact = (body, dir) => {
    body.flinch ??= new THREE.Vector3()
    body.flinch.addScaledVector(dir, 0.22).clampLength(0, 0.45)
  }
  combat.onBodyHit = (owner, body, dmg, w, at, head = false) => {
    if (body.id === 'me') {
      // The pilot (cine.fly, body): the game's own health takes it, and the HUD with it.
      const src = cine.bots.get(owner)?.player.pos ?? at
      combat.hurt(dmg, src.clone(), owner, head)
      cine.events.push({ e: 'hit', f: simFrame(), by: owner, to: 'me', w: w.name, head: head ? 1 : 0, at: r2(at) })
      return
    }
    const bot = cine.bots.get(body.id)
    if (!bot) return
    // Who fired: a bot, or the pilot (your own body, which is not a bot).
    const shooter = owner === 'me' ? BR.player : cine.bots.get(owner)?.player
    const src = shooter?.pos ?? at
    const was = bot.down
    bot.hurt(dmg, owner, src, head)
    cine.events.push({ e: 'hit', f: simFrame(), by: owner, to: body.id, w: w.name, head: head ? 1 : 0, at: r2(at) })
    if (!was && bot.down) {
      const dir = at.clone().sub(src)
      if (dir.lengthSq() < 1e-6) dir.randomDirection(); else dir.normalize()
      fx.corpse(bot.player, dir, { headless: head })
      const k = shooter
      cine.events.push({
        e: 'kill', f: simFrame(), by: owner, to: body.id, w: w.name, head: head ? 1 : 0, at: r2(bot.player.pos),
        from: k ? r2(k.pos) : null, dist: k ? +k.pos.distanceTo(bot.player.pos).toFixed(1) : null,
        vm: bot.player.mode, km: k?.mode ?? null,
      })
    }
  }
  return [...cine.bots.keys()]
}

/**
 * Put a body on a face: `at` a point on the star's surface, `n` that face's
 * outward normal, facing `heading` (projected onto the face) with the aim
 * `pitch` rad above it. Seated through the game's own _attach, as a spawn is.
 * `hold` keeps a bot there, standing, its brain off, until it is shot dead;
 * nobody else targets it meanwhile.
 */
cine.place = (who, { at, n, heading, pitch = 0, hold = false }) => {
  const bot = who === 'me' ? null : cine.bots.get(who)
  const p = bot ? bot.player : BR.player
  const N = V(n).normalize()
  const hit = world.sweep(V(at).addScaledVector(N, 2), N.clone().negate(), 4)
  if (!hit) throw new Error(`cine.place ${who}: no surface under ${at}`)
  const h = V(heading).projectOnPlane(N).normalize()
  p.vel.set(0, 0, 0)
  p.orient.identity()
  p.bodyUp.copy(N)
  p.aimDir.copy(h).multiplyScalar(Math.cos(pitch)).addScaledVector(N, Math.sin(pitch)).normalize()
  p.timer = 0
  p.mode = 'attached'
  p._attach(hit)
  p.landT = null
  if (bot) { bot.mode = 'attached'; bot.target = null; if (hold) cine.hold.set(who, {}) }
  return r2(p.pos)
}

/** Every bot has its rigged model on (attachModel is async). */
cine.ready = () => [...cine.bots.values()].every(b => b.player.model && b.player.gunsDone) && (!BR.player.model || BR.player.gunsDone)

// ------------------------------------------------------------- the pilot
// Your own body, played by a script through the game's real input: held keys,
// the trigger, the zoom, SPACE, and the aim. The game's own camera, roll,
// thruster plume and zoom do the rest, so this is gameplay footage, not a
// camera move. A program is a list of segments over absolute sim frames:
//   { f: [from, to], keys: ['KeyW', 'KeyQ', ...], fire: true, ads: true,
//     aim: { at: 'b5' | 'corpse:b5' | [x, y, z], rate: rad/s }, jump: true (SPACE at `from`),
//     turn: [yaw, pitch] rad/s of mouse in body space (flight or ground) }
// Untouched fields are off. Inputs are set after the sim for the NEXT frame,
// so a segment acts one frame late: harmless, and the same every run.
//
// `duty` (0..1) holds the segment's keys on only that share of its frames, as
// a finger feathering Q/E does: the roll is 137 deg/s held, which on screen is
// a whip.
//
// An aim with `k` is a hand on a mouse rather than a turret: a damped spring
// toward the target (stiffness k, damping ratio `z`, default 0.7), so a turn
// eases in, overshoots a touch and settles, never faster than `rate`. `shake`
// (deg) is the hand's own tremor; `off` [[frame, yaw, pitch], ...] (deg, the
// screen's right and up) holds the aim that far off the target, eased between
// keys: the rounds that go wide before the ones that land.
//
// `body: true` makes the pilot a body the cast can see and shoot: the hits go
// to the game's own health (combat.hurt), so the HUD takes them as it would.

cine.fly = (program, { team = 0, body = false } = {}) => {
  cine.pilot = { program, team }
  BR.player.mesh.visible = true
  wear(BR.player, TEAMS[team])
  BR.input.locked = true // what main.js reads as "in": the next step deploys you
  BR.combat.onFire = (w, o, d) => cine.events.push({ e: 'shot', f: simFrame(), id: 'me', w: w.name, o: r2(o), d: r2(d) })
  if (body) combat.bodies.push(cine.pilot.body = { id: 'me', player: BR.player, alive: true, vel: new THREE.Vector3(), team })
}

/**
 * A held bot (cine.place, hold) driven by a program of its own, the pilot's
 * kind: keys, leap, aim and the trigger, which fires its gun as bots.js does.
 * Its frames are sim frames, as the pilot's.
 */
cine.puppet = (id, program) => {
  const bot = cine.bots.get(id)
  if (!bot) throw new Error(`cine.puppet: no bot ${id}`)
  ;(cine.puppets ??= new Map()).set(id, { program })
}

const _aimTo = new THREE.Vector3(), _inv = new THREE.Quaternion(), _loc = new THREE.Vector3()
const _w = new THREE.Vector3(), _ax = new THREE.Vector3(), _cr = new THREE.Vector3(), _cu = new THREE.Vector3()
/** Where an aim's `at` is now: a bot (its head, if asked), the body thrown off one, or a point. */
function aimPoint(a, out) {
  if (Array.isArray(a.at)) return out.set(a.at[0], a.at[1], a.at[2])
  const s = subject(a.at)
  if (!s) return null
  const bot = cine.bots.get(a.at)
  if (bot?.down) return null
  // The head as combat.js headHit takes it: the bone, a hand up the body.
  if (bot && a.head && bot.player.model?.bones?.head) return bot.player.model.bones.head.getWorldPosition(out).addScaledVector(_cu.set(0, 1, 0).applyQuaternion(bot.player.orient), 0.1)
  return out.copy(s.pos)
}
const keyedOff = (k, f) => {
  if (f <= k[0][0]) return [k[0][1], k[0][2]]
  for (let i = 1; i < k.length; i++) if (f < k[i][0]) {
    const u = ease((f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]))
    return [lerp(k[i - 1][1], k[i][1], u), lerp(k[i - 1][2], k[i][2], u)]
  }
  return [k.at(-1)[1], k.at(-1)[2]]
}
const tremor = (t, ph) => (Math.sin(6.283 * 0.53 * t + ph) + 0.6 * Math.sin(6.283 * 1.37 * t + 2.1 * ph) + 0.3 * Math.sin(6.283 * 2.9 * t + 3.7 * ph)) / 1.9

/**
 * One frame of a program on a body: fills `inp` (cleared first) and turns the
 * aim. `who` is 'me' or a bot's id; `f` the frame the inputs act on.
 */
function drive(who, p, inp, program, f, dt) {
  inp.keys.clear(); inp.firing = false; inp.ads = false; inp.dx = 0; inp.dy = 0
  if (who !== 'me') inp.running = !program.some(g => g.walk && f >= g.f[0] && f < g.f[1]) // a bot's shift; the pilot holds ShiftLeft
  for (const g of program) {
    if (g.jump && !g.done && f >= g.f[0]) { g.done = true; inp.onJump?.() }
    // The game's own commit, at a point: where SPACE goes with the crosshair on it.
    if (g.leap && !g.done && f >= g.f[0]) {
      g.done = true
      _aimTo.copy(V(g.leap)).sub(p.pos); const d = _aimTo.length(); _aimTo.divideScalar(d)
      const hit = world.sweep(p.pos, _aimTo, d + 20, p.host)
      if (hit) p.requestJump({ point: hit.point.clone(), normal: hit.normal.clone(), object: hit.object, blocked: p.grounded && _aimTo.dot(p.normal) < -0.1 })
      cine.events.push({ e: 'leap', f: cine.frame, id: who, ok: hit ? 1 : 0, at: hit ? r2(hit.point) : null })
    }
    if (f < g.f[0] || f >= g.f[1]) continue
    const n = Math.floor(f - g.f[0])
    if (g.duty == null || Math.floor((n + 1) * g.duty) > Math.floor(n * g.duty)) for (const k of g.keys ?? []) inp.keys.add(k)
    if (g.fire) inp.firing = true
    if (g.ads) inp.ads = true
    // `level: { n, dead (deg), duty }`: in flight, Q or E (feathered) to roll
    // the body's up round its forward toward `n`, the face you will land on,
    // as a player squares up before touching down.
    if (g.level && p.mode === 'flying') {
      _cr.set(0, 0, 1).applyQuaternion(p.orient) // the body's back: E rolls about it, + by the right hand
      _cu.copy(V(g.level.n)).projectOnPlane(_cr)
      if (_cu.lengthSq() > 1e-6) {
        _cu.normalize()
        const err = Math.atan2(_ax.crossVectors(p.up, _cu).dot(_cr), p.up.dot(_cu))
        const duty = g.level.duty ?? 0.5
        if (Math.abs(err) > (g.level.dead ?? 4) * Math.PI / 180 && Math.floor((n + 1) * duty) > Math.floor(n * duty)) inp.keys.add(err > 0 ? 'KeyE' : 'KeyQ')
      }
    }
    if (g.turn) {
      const gain = p.mode === 'flying' ? CFG.flightTurnGain * CFG.mouseSens : CFG.mouseSens
      inp.dx += g.turn[0] * dt / gain; inp.dy += g.turn[1] * dt / gain
    }
    if (g.aim) {
      const t = aimPoint(g.aim, _p)
      if (!t) { g._w?.multiplyScalar(Math.exp(-8 * dt)); continue } // its target is gone: the hand comes to rest
      // Zoomed, the shot leaves from the eye (combat.js shotFrom), so aim from
      // there: for the pilot, the lens itself once the zoom is in (`eye`).
      const from = g.aim.eye && who === 'me' ? cine.gamePose.p : g.ads && p.model?.bones?.head ? p.model.bones.head.getWorldPosition(new THREE.Vector3()) : p.pos
      _aimTo.copy(t).sub(from)
      // `flat`: along the face toward it, `pitch` rad above the face, the way
      // you hold a rifle walking rather than staring at your own feet.
      if (g.aim.flat && p.mode !== 'flying') {
        _aimTo.projectOnPlane(p.normal).normalize()
        _aimTo.multiplyScalar(Math.cos(g.aim.pitch ?? 0)).addScaledVector(p.normal, Math.sin(g.aim.pitch ?? 0))
      }
      // `lead`: where an AR round will meet it (true), or that share of the way there.
      const lead = g.aim.lead && subject(g.aim.at)
      if (lead) {
        const k = _aimTo.length() / CFG.arBoltSpeed * (g.aim.lead === true ? 1 : g.aim.lead)
        if (g.aim.k) t.addScaledVector(lead.vel, k) // the spring aims through the crosshair at the led point (cam)
        _aimTo.addScaledVector(lead.vel, k)
      }
      _aimTo.normalize()
      // `cam`: put the CROSSHAIR on it, as a player does. The game's view sits
      // above and behind the body looking down the aim, so at short range the
      // centre of the screen passes over a target the aim line runs through;
      // the rounds converge on the centre (combat.shotDir), not on the aim.
      // Turn the aim by however far the view's centre is off the target.
      // A hand (`k`) does it the way the eye does: the chase view looks down
      // the aim (camera.js, with no boom lift), so aim from the lens itself.
      if (g.aim.cam && g.aim.k && who === 'me' && !g.ads) _aimTo.copy(t).sub(cine.gamePose.p).normalize()
      else if (g.aim.cam && who === 'me' && p.mode !== 'flying' && !g.ads) {
        const gp = cine.gamePose
        _loc.set(0, 0, -1).applyQuaternion(gp.q)
        _q.setFromUnitVectors(_loc, _f.copy(t).sub(gp.p).normalize())
        _aimTo.copy(p.aimDir).applyQuaternion(_q).normalize()
      }
      // Off the target by `off`, and the hand's tremor, in the screen's frame.
      if (g.aim.off || g.aim.shake) {
        let [yaw, pitch] = g.aim.off ? keyedOff(g.aim.off, f) : [0, 0]
        if (g.aim.shake) { const ts = f / 60; yaw += g.aim.shake * tremor(ts, 1.3); pitch += g.aim.shake * tremor(ts, 4.1) }
        const q = who === 'me' ? cine.gamePose.q : p.orient
        _cu.set(0, 1, 0).applyQuaternion(q); _cr.set(1, 0, 0).applyQuaternion(q)
        _aimTo.applyAxisAngle(_cu, -yaw * Math.PI / 180).applyAxisAngle(_cr, pitch * Math.PI / 180).normalize()
      }
      const gain = Math.max(1e-6, CFG.flightTurnGain * CFG.mouseSens)
      if (g.aim.k) {
        // The target's own angular velocity, which a hand tracking it matches:
        // the damping acts on the difference, so a moving target is not trailed.
        g._w ??= new THREE.Vector3(); g._wt ??= new THREE.Vector3()
        if (g._last) { _cr.crossVectors(g._last, _aimTo); const s = _cr.length(); if (s > 1e-9) g._wt.copy(_cr).multiplyScalar(Math.asin(Math.min(1, s)) / s / dt); else g._wt.set(0, 0, 0) }
        ;(g._last ??= new THREE.Vector3()).copy(_aimTo)
        // Through the crosshair: the view turns after the aim (camera.js
        // camRotSmooth), so the eye on the crosshair keeps the aim that far
        // ahead; `lag` scales it, for a target whose motion is still growing.
        const wt = g._wt.length()
        // Zoomed, the view is the aim itself (camera.js, at the eye): nothing to lead.
        if (g.aim.cam && !inp.ads && wt > 1e-6) _aimTo.applyAxisAngle(_cr.copy(g._wt).divideScalar(wt), (g.aim.lag ?? 1) * wt / CFG.camRotSmooth)
        const ang = p.aimDir.angleTo(_aimTo)
        _ax.crossVectors(p.aimDir, _aimTo)
        if (_ax.lengthSq() > 1e-12) _ax.normalize().multiplyScalar(ang); else _ax.set(0, 0, 0)
        g._w.addScaledVector(_ax, g.aim.k * dt).addScaledVector(_cu.copy(g._w).sub(g._wt), -2 * (g.aim.z ?? 0.7) * Math.sqrt(g.aim.k) * dt)
        if (g._w.length() > (g.aim.rate ?? 1.4)) g._w.setLength(g.aim.rate ?? 1.4)
        if (p.mode === 'flying') {
          // The body is the aim: the turn goes in as mouse, in body space.
          // Zoomed, main.js updateZoom divides the mouse by the lens's
          // magnification, so a hand moves it that much further.
          const mag = inp.ads && who === 'me' ? Math.max(1, Math.tan(CFG.fov * Math.PI / 360) / Math.tan(camera.fov * Math.PI / 360)) : 1
          _loc.copy(g._w).applyQuaternion(_inv.copy(p.orient).invert())
          inp.dx += -_loc.y * dt / gain * mag; inp.dy += -_loc.x * dt / gain * mag
        } else {
          const a = g._w.length() * dt
          if (a > 1e-7) p.aimDir.applyAxisAngle(_w.copy(g._w).normalize(), a).normalize()
        }
        continue
      }
      const rate = (g.aim.rate ?? 3) * dt
      if (p.mode === 'flying') {
        // The body is the aim: turn it with mouse in body space, as bots.js does.
        _loc.copy(_aimTo).applyQuaternion(_inv.copy(p.orient).invert())
        const ay = Math.max(-rate, Math.min(rate, Math.atan2(-_loc.x, -_loc.z)))
        const ax = Math.max(-rate, Math.min(rate, Math.atan2(_loc.y, Math.hypot(_loc.x, _loc.z))))
        inp.dx += -ay / gain; inp.dy += -ax / gain
      } else {
        const ang = p.aimDir.angleTo(_aimTo)
        if (ang > 1e-5) p.aimDir.lerp(_aimTo, Math.min(1, rate / ang)).normalize()
      }
    }
  }
}

/** A puppet's trigger, as bots.js pulls it: the gun's own cooldown and heat. */
function puppetFire(bot) {
  const p = bot.player, w = bot.weapon
  if (!bot.input.firing || !trigger(w)) return
  combat.shoot(p.pos, p.aimDir, p.muzzle(), w, bot.id, false)
  bot.lastShot = performance.now()
  bot.onFire?.(w, p.pos, p.aimDir)
}

function pilotStep(dt) {
  const pl = cine.pilot
  if (!pl) return
  // In sim time, counted in 60 Hz frames, not in steps: a slow-motion take
  // steps the sim in smaller pieces and the pilot must still do the same
  // thing at the same moment of the fight. Inputs land on the next step.
  const inp = BR.input, p = BR.player, f = (cine.t + dt) * 60 + 1e-6
  drive('me', p, inp, pl.program, f, dt)
  if (pl.body) { pl.body.alive = !combat.down; pl.body.vel.copy(p.vel) }
  // The wrist thruster, on and off, for the sound mix.
  const th = p.thrusting > 0
  if (th !== !!pl.th) { cine.events.push({ e: 'thrust', f: cine.frame, id: 'me', on: th ? 1 : 0, at: r2(p.pos) }); pl.th = th }
  const m = p.mode
  if (m !== pl.mode) {
    const ev = { e: 'mode', f: cine.frame, id: 'me', from: pl.mode, to: m, at: r2(p.pos) }
    if (m === 'flying') ev.v = r2(p.vel)
    if (pl.mode === 'flying') ev.v = +p.impactSpeed.toFixed(1)
    cine.events.push(ev)
    pl.mode = m
  }
  if (cine.logStates && cine.states.length) {
    const s = cine.states[cine.states.length - 1]
    s.b.me = { p: r2(p.pos), m: p.mode, a: 1, aim: r2(p.aimDir), up: r2(p.bodyUp), v: r2(p.vel), host: p.host?.id ?? null }
    // Who the pilot could see from its eye, for choosing a target from the log.
    const eye = p.model?.bones?.head?.getWorldPosition(new THREE.Vector3()) ?? p.pos
    for (const b of cine.bots.values()) {
      if (b.team === pl.team || !b.alive) continue
      _aimTo.copy(b.player.pos).sub(eye); const d = _aimTo.length(); _aimTo.divideScalar(d)
      s.b[b.id].los = world.sweep(eye, _aimTo, d - 1.2) ? 0 : 1
      s.b[b.id].dm = +d.toFixed(1)
    }
  }
}

// ---------------------------------------------------------------- per frame

BR.preRender = dt => {
  // The camera as the game itself left it this frame (play() ran updateCamera
  // before this hook): what a sequence blends to and from.
  cine.gamePose.p.copy(camera.position); cine.gamePose.q.copy(camera.quaternion); cine.gamePose.fov = camera.fov
  cine.frame++
  cine.t += dt
  const free = cine.hold.size ? combat.bodies.filter(x => !cine.hold.has(x.id)) : combat.bodies
  for (const b of cine.bots.values()) {
    if (cine.hold.has(b.id) && b.down) cine.hold.delete(b.id)
    if (cine.hold.has(b.id)) {
      // On its mark: no brain, no keys, aim where it was put. A puppet's
      // program does whatever its brain would have.
      const pup = cine.puppets?.get(b.id)
      if (pup) {
        for (const w of b.weapons) coolWeapon(w, dt)
        drive(b.id, b.player, b.input, pup.program, cine.t * 60 + 1e-6, dt)
        puppetFire(b)
      } else { b.input.keys.clear(); b.input.dx = b.input.dy = 0; b.input.firing = false }
      b.player.update(dt, b.input)
    } else b.update(dt, free)
    b.body.alive = b.alive
    b.body.vel.copy(b.player.vel)
    b.tag.visible = false // no text in the trailer
    if (cine.haloAlways) b.halo.visible = true
    const m = b.player.mode
    if (m !== b.mode) {
      const ev = { e: 'mode', f: cine.frame, id: b.id, from: b.mode, to: m, at: r2(b.player.pos) }
      if (m === 'flying') ev.v = r2(b.player.vel)
      cine.events.push(ev)
      b.mode = m
    }
    if (b.wasDown && !b.down) cine.events.push({ e: 'spawn', f: cine.frame, id: b.id, at: r2(b.player.pos) })
    b.wasDown = b.down
  }
  for (const body of combat.bodies) {
    if (!body.flinch) continue
    body.player.mesh.position.add(body.flinch)
    body.flinch.multiplyScalar(Math.exp(-12 * dt))
  }
  if (cine.logStates) {
    const s = { f: cine.frame, b: {} }
    for (const b of cine.bots.values()) {
      const p = b.player
      s.b[b.id] = { p: r2(p.pos), m: p.mode, a: b.alive ? 1 : 0, aim: r2(p.aimDir), up: r2(p.bodyUp), v: r2(p.vel), tg: b.target?.id ?? null, hp: Math.round(b.hp) }
    }
    cine.states.push(s)
  }
  pilotStep(dt)
  if (cine.shot) {
    // The start screen shifts the view off-centre (main.js showMenu, which sets
    // it once and caches it, before this hook can run): our camera owns the
    // whole frame, whenever the shot started.
    camera.clearViewOffset()
    cine.camGame = 0
    cine.shot.update(dt)
    // The game hides your own body from its camera while you zoom (main.js
    // hideSelf, SELF = layer 1) and fades it when its boom is short. Our
    // camera is somewhere else entirely: show the pilot whole. Scope shots
    // hide their own subject themselves; a sequence that is (mostly) on the
    // game's camera keeps the game's rules.
    if (cine.camGame < 0.5) {
      camera.layers.enable(1)
      if (cine.shot.kind !== 'scope') BR.player.mesh.traverse(o => { for (const m of [o.material ?? []].flat()) if (m.opacity < 1) m.opacity = 1 })
    }
  }
  hudUpdate(dt)
  // Where the lens was, every frame of a take: the sound mix places each shot from it.
  if (cine.camLog) cine.camLog.push([...camera.position.toArray(), ...camera.quaternion.toArray()].map(v => +v.toFixed(4)))
  // A halo is how you find a fight across the room; a metre from the lens it
  // is a fog bank. Fade it out as the camera closes (full past 26 m, gone by 8).
  for (const b of cine.bots.values()) {
    if (!b.halo.visible) continue
    const d = camera.position.distanceTo(b.player.pos)
    const k = Math.min(1, Math.max(0, (d - 8) / 18))
    b.halo.material.opacity = 0.55 * k * k * (3 - 2 * k)
  }
  if (cine.renderOff) scene.updateMatrixWorld() // what the skipped draw would have done
}

/** Fast-forward without drawing: identical sim, no GPU work. */
let _render = null
cine.draw = on => {
  const c = BR.composer()
  if (!c) return
  _render ??= c.render
  c.render = on ? _render : () => {}
  cine.renderOff = !on
}

/** Camera-side tuning for a take (camDist, fovFlightBoost: the game's own dials). */
cine.cfg = o => Object.assign(CFG, o)

cine.run = (n, ms = 1000 / 60) => { for (let i = 0; i < n; i++) globalThis.__vt.step(ms) }

/** Step one frame (optionally slow) and hand the canvas back as JPEG. */
cine.grab = (ms = 1000 / 60, q = 0.92) => {
  globalThis.__vt.step(ms)
  return BR.renderer.domElement.toDataURL('image/jpeg', q)
}

// ------------------------------------------------------------------ cameras
// A shot is a spec (plain JSON from shoot.mjs) turned into an object whose
// update(dt) puts the camera somewhere. Every shot smooths toward its target
// at its own rate `k` (1/s); 0 means hard-locked.

const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3()
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion()

const _corpseUp = new THREE.Vector3(0, 1, 0), _still = new THREE.Vector3()
function subject(s) {
  if (!s) return null
  if (s === 'me') return BR.player
  // 'corpse:b0': b0 until it dies, then the body thrown off it (fx.js), so a
  // camera can ride the tumble instead of staring at where it was.
  if (s.startsWith('corpse:')) {
    const bot = cine.bots.get(s.slice(7))
    const c = bot?.down && fx.corpses.at(-1)
    if (c) return { pos: c.mesh.position, bodyUp: _corpseUp, aimDir: c.vel.clone().normalize(), vel: c.vel, mode: 'flying', orient: c.mesh.quaternion, heading: _still }
    return bot?.player ?? null
  }
  return cine.bots.get(s)?.player ?? null
}

function damp(cur, want, k, dt) {
  if (!k) return cur.copy(want)
  return cur.lerp(want, 1 - Math.exp(-k * dt))
}

/** Pull a camera in short of any rock between `from` and `to`. */
function unblock(from, to, pad = 0.6) {
  const d = _f.copy(to).sub(from)
  const len = d.length()
  if (len < 1e-3) return to
  d.divideScalar(len)
  const hit = world.sweep(from, d, len + pad)
  if (hit) to.copy(from).addScaledVector(d, Math.max(1.2, hit.point.distanceTo(from) - pad))
  return to
}

function setFov(fov) {
  if (fov && Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix() }
}

const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

/** Catmull-Rom through points, t in 0..1 over the whole run. */
function spline(pts, t, out) {
  const n = pts.length - 1
  const x = Math.min(n - 1e-6, Math.max(0, t * n))
  const i = Math.floor(x), u = x - i
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)]
  const u2 = u * u, u3 = u2 * u
  return out.set(0, 0, 0)
    .addScaledVector(p0, -0.5 * u3 + u2 - 0.5 * u)
    .addScaledVector(p1, 1.5 * u3 - 2.5 * u2 + 1)
    .addScaledVector(p2, -1.5 * u3 + 2 * u2 + 0.5 * u)
    .addScaledVector(p3, 0.5 * u3 - 0.5 * u2)
}

const _orbitRef = new THREE.Vector3()
const SHOTS = {
  /** Hold a fixed place, looking at a point or a subject. */
  fixed(o) {
    const pos = V(o.pos), up = V(o.up ?? [0, 1, 0])
    return { update() {
      const s = subject(o.look)
      _l.copy(s ? s.pos : V(o.lookAt))
      if (s && o.lookUp) _l.addScaledVector(s.bodyUp, o.lookUp)
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(_l); setFov(o.fov)
    } }
  },

  /** Along a spline of points over `dur` s of SIM time, looking along a spline of looks (or at a subject). */
  path(o) {
    const pts = o.points.map(V), looks = o.looks?.map(V), ups = o.ups?.map(V)
    let t = 0
    return { update(dt) {
      t += dt
      const k = o.ease === false ? Math.min(1, t / o.dur) : ease(t / o.dur)
      spline(pts, k, camera.position)
      const s = subject(o.look)
      if (s) _l.copy(s.pos).addScaledVector(s.bodyUp, o.lookUp ?? 0.6)
      else spline(looks, k, _l)
      if (ups) spline(ups, k, _u).normalize(); else _u.set(0, 1, 0)
      camera.up.copy(_u); camera.lookAt(_l)
      if (o.roll) camera.rotateZ(lerp(o.roll[0], o.roll[1], k))
      setFov(o.fov ? (Array.isArray(o.fov) ? lerp(o.fov[0], o.fov[1], k) : o.fov) : null)
    } }
  },

  /**
   * Circle a subject round its own up, looking at it, with a roll that turns
   * over the shot: the world spins and the body is the one fixed thing.
   */
  orbit(o) {
    let t = 0
    const pos = new THREE.Vector3(), look = new THREE.Vector3()
    return { update(dt) {
      t += o.realtime ? 1 / 60 : dt // realtime: the camera keeps moving while the sim is slowed (bullet time)
      const s = subject(o.subject)
      const k = Math.min(1, t / o.dur), ke = ease(k)
      const up = o.ref ? _orbitRef.set(...o.ref).normalize() : s.bodyUp
      _f.set(1, 0, 0).cross(up); if (_f.lengthSq() < 0.1) _f.set(0, 0, 1).cross(up); _f.normalize()
      _r.crossVectors(up, _f)
      const a = (o.a0 ?? 0) + (o.spin ?? 0.3) * t
      const dist = lerp(o.dist[0], o.dist[1], ke)
      const h = lerp(o.height[0], o.height[1], ke)
      look.copy(s.pos).addScaledVector(up, o.lookUp ?? 0.8)
      pos.copy(_f).multiplyScalar(Math.cos(a)).addScaledVector(_r, Math.sin(a)).multiplyScalar(dist).addScaledVector(up, h).add(look)
      // `toward`: look part of the way to another body, so both are in frame.
      const t2 = o.toward && subject(o.toward)
      if (t2) look.lerp(t2.pos, o.mix ?? 0.3)
      unblock(look, pos)
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(look)
      camera.rotateZ(lerp(o.roll?.[0] ?? 0, o.roll?.[1] ?? 0, ke))
      setFov(o.fov ? (Array.isArray(o.fov) ? lerp(o.fov[0], o.fov[1], ke) : o.fov) : null)
    } }
  },

  /**
   * Over the shoulder: behind the subject's aim, up its body, out to one side,
   * looking down the aim. In flight the body frame is the orient, so the shot
   * tumbles with the pilot unless `k` smooths it.
   */
  chase(o) {
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3()
    let first = true, t = 0
    return { update(dt) {
      t += dt
      const s = subject(o.subject)
      if (!s) return
      _f.copy(s.aimDir)
      _u.copy(s.bodyUp)
      if (s.mode === 'flying') _u.set(0, 1, 0).applyQuaternion(s.orient)
      _r.crossVectors(_f, _u).normalize()
      _u.crossVectors(_r, _f).normalize()
      _p.copy(s.pos).addScaledVector(_f, -(o.back ?? 3.2)).addScaledVector(_u, o.up ?? 1.1).addScaledVector(_r, o.side ?? 0.9)
      _l.copy(s.pos).addScaledVector(_f, o.ahead ?? 30).addScaledVector(_u, o.lookUp ?? 0)
      unblock(s.pos, _p)
      if (first) { pos.copy(_p); look.copy(_l); up.copy(_u); first = false }
      damp(pos, _p, o.k ?? 8, dt); damp(look, _l, o.kl ?? o.k ?? 8, dt); damp(up, _u, o.ku ?? 4, dt).normalize()
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(look)
      setFov(Array.isArray(o.fov) ? lerp(o.fov[0], o.fov[1], ease(t / (o.dur ?? 1))) : o.fov ?? 55)
    } }
  },

  /**
   * Ride along with one body, or the middle of several, from a world-space
   * offset (lerped from off[0] to off[1] over `dur` if two are given), looking
   * at the anchor plus `look`. World axes on purpose: the duel's frame is
   * worked out from the scout log, not from bodies that tumble.
   */
  follow(o) {
    const ids = [o.subject ?? o.subjects].flat()
    const offs = (Array.isArray(o.off[0]) ? o.off : [o.off]).map(V)
    const lookOff = V(o.look ?? [0, 0, 0]), camUp = V(o.up ?? [0, 1, 0]).normalize()
    const anchor = new THREE.Vector3(), pos = new THREE.Vector3(), look = new THREE.Vector3()
    const w = o.weights ?? ids.map(() => 1 / ids.length)
    let first = true, t = 0
    return { update(dt) {
      t += dt
      anchor.set(0, 0, 0)
      ids.forEach((id, i) => { const s = subject(id); if (s) anchor.addScaledVector(s.pos, w[i]) })
      const k = ease(t / (o.dur ?? 1))
      _p.copy(offs[0]).lerp(offs[offs.length - 1], k).add(anchor)
      _l.copy(anchor).add(lookOff)
      if (first) { pos.copy(_p); look.copy(_l); first = false }
      damp(pos, _p, o.k ?? 0, dt); damp(look, _l, o.kl ?? 0, dt)
      camera.position.copy(pos); camera.up.copy(camUp); camera.lookAt(look)
      if (o.roll) camera.rotateZ(Array.isArray(o.roll) ? lerp(o.roll[0], o.roll[1], k) : o.roll)
      setFov(Array.isArray(o.fov) ? lerp(o.fov[0], o.fov[1], k) : o.fov ?? 50)
    } }
  },

  /**
   * Beside a flying body, matching its velocity: the pilot holds its place in
   * frame and the world streams past. `side` is in metres off the line of
   * flight, `lead` ahead (+) or behind (-) along it.
   */
  alongside(o) {
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3()
    let first = true, sideDir = null
    return { update(dt) {
      const s = subject(o.subject)
      if (!s) return
      const v = s.vel.lengthSq() > 1 ? _f.copy(s.vel).normalize() : _f.copy(s.aimDir)
      if (!sideDir) {
        sideDir = new THREE.Vector3().crossVectors(v, V(o.ref ?? [0, 1, 0]))
        if (sideDir.lengthSq() < 0.05) sideDir.crossVectors(v, new THREE.Vector3(1, 0, 0))
        sideDir.normalize().multiplyScalar(o.flip ? -1 : 1)
      }
      _r.copy(sideDir).projectOnPlane(v).normalize()
      _u.crossVectors(v, _r).normalize()
      _p.copy(s.pos).addScaledVector(_r, o.side ?? 4).addScaledVector(v, o.lead ?? -1.5).addScaledVector(_u, o.up ?? 0.6)
      _l.copy(s.pos).addScaledVector(v, o.ahead ?? 2)
      if (first) { pos.copy(_p); look.copy(_l); up.copy(_u); first = false }
      damp(pos, _p, o.k ?? 0, dt); damp(look, _l, o.kl ?? 0, dt); damp(up, _u, o.ku ?? 3, dt).normalize()
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(look)
      camera.rotateZ(o.roll ?? 0)
      setFov(o.fov ?? 50)
    } }
  },

  /**
   * Two bodies in frame. The frame is the line from a to b: the camera sits
   * off to the side of it (`side`), above it (`up`) and along it (`along`),
   * from a point `bias` of the way from a to b, looking at the point `look` of
   * the way. Metres if `abs`, else fractions of the distance between them.
   * `ref` is the up the frame is built round: a world vector, or 'a' / 'b' for
   * that body's up when the shot starts, frozen so the horizon holds still.
   */
  two(o) {
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3()
    let first = true, ref = null
    return { update(dt) {
      const a = subject(o.a), b = subject(o.b)
      if (!a || !b) return
      if (!ref) ref = o.ref === 'a' ? a.bodyUp.clone() : o.ref === 'b' ? b.bodyUp.clone() : V(o.ref ?? [0, 1, 0])
      const ab = _f.copy(b.pos).sub(a.pos)
      const d = Math.max(3, ab.length())
      ab.normalize()
      _r.crossVectors(ab, ref); if (_r.lengthSq() < 0.05) _r.crossVectors(ab, new THREE.Vector3(1, 0, 0))
      _r.normalize().multiplyScalar(o.flip ? -1 : 1)
      _u.crossVectors(_r, ab).normalize()
      const m = o.abs ? 1 : d
      _p.copy(a.pos).lerp(b.pos, o.bias ?? 0.5)
        .addScaledVector(_r, m * (o.side ?? 0.75)).addScaledVector(_u, m * (o.up ?? 0.15)).addScaledVector(ab, m * (o.along ?? 0))
      if (o.unblock) { const from = (o.bias ?? 0.5) < 0.5 ? a.pos : b.pos; unblock(from, _p) }
      _l.copy(a.pos).lerp(b.pos, o.look ?? o.bias ?? 0.5)
      if (first) { pos.copy(_p); look.copy(_l); up.copy(_u); first = false }
      damp(pos, _p, o.k ?? 3, dt); damp(look, _l, o.kl ?? 6, dt); damp(up, _u, o.ku ?? 2, dt).normalize()
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(look)
      if (o.roll) camera.rotateZ(o.roll)
      setFov(o.fov ?? 45)
    } }
  },

  /**
   * The leap. Before launch: behind and above the pilot in its own frame as it
   * crawls (forward = its crawl heading, up = its body's up, so the world banks
   * as it rolls over an edge). After launch the frame is the jump itself: the
   * launch direction `dir` and the up `up` it was launched from, which do not
   * turn, and over `swing` seconds the camera moves from behind to `to`
   * ([along, up, side] in metres) and tracks the body there.
   */
  jump(o) {
    const f = V(o.dir).normalize(), u = V(o.up)
    const r = new THREE.Vector3().crossVectors(f, u).normalize()
    u.crossVectors(r, f).normalize()
    const off1 = new THREE.Vector3().addScaledVector(f, o.to[0]).addScaledVector(u, o.to[1]).addScaledVector(r, o.to[2])
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3()
    const off0 = new THREE.Vector3(), cu = new THREE.Vector3()
    let tFly = -1, first = true, armed = false
    return { update(dt) {
      const s = subject(o.subject)
      if (!s) return
      // A launch is a take-off seen from the ground: a shot that opens on the
      // tail of the last flight waits for the landing before it arms.
      if (s.mode !== 'flying') armed = true
      if (tFly < 0 && armed && s.mode === 'flying') tFly = 0
      else if (tFly >= 0) tFly += dt
      const k = tFly < 0 ? 0 : ease(tFly / (o.swing ?? 1))
      // Behind, in the body's own frame. Crawling, its heading; once it has
      // committed to the jump, the jump's direction.
      _u.copy(s.bodyUp)
      _f.copy(tFly < 0 && s.mode !== 'crouch' ? s.heading : f).projectOnPlane(_u)
      if (_f.lengthSq() < 1e-4) _f.copy(f)
      _f.normalize()
      _r.crossVectors(_f, _u).normalize()
      off0.set(0, 0, 0).addScaledVector(_f, -(o.back ?? 3.2)).addScaledVector(_u, o.height ?? 1.2).addScaledVector(_r, o.side ?? 0.8)
      _p.copy(off0).lerp(off1, k).add(s.pos)
      // No rock check here: the sweep would start at the body, against the face
      // it stands on or has just left, and drag the camera in on top of it.
      _l.copy(s.pos).addScaledVector(_f, (o.ahead ?? 12) * (1 - k)).addScaledVector(f, (o.ahead1 ?? 1.5) * k).addScaledVector(_u, (o.lookUp ?? 0.4) * (1 - k))
      cu.copy(_u).lerp(u, k).normalize()
      if (first) { pos.copy(_p); look.copy(_l); up.copy(cu); first = false }
      damp(pos, _p, o.k ?? 10, dt); damp(look, _l, o.kl ?? 10, dt); damp(up, cu, o.ku ?? 5, dt).normalize()
      camera.position.copy(pos); camera.up.copy(up); camera.lookAt(look)
      setFov(o.fov ? (Array.isArray(o.fov) ? lerp(o.fov[0], o.fov[1], k) : o.fov) : 55)
    } }
  },
}

/**
 * Through the sights: from the subject's eye down its aim at the gun's zoom,
 * the body hidden the way your own fades out when you zoom in. The bot's aim
 * drifts and wobbles on its own (bots.js), so the scope sways like a hand.
 */
SHOTS.scope = o => {
  let hidden = null
  // The subject's rounds are drawn from low and right of the lens, the way
  // the game draws your own when you are zoomed (combat.js, drawFrom): from
  // the gun, a hand's width from the eye, a round is a wedge filling the view.
  const R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3()
  const lowRight = out => out.copy(camera.position).addScaledVector(R, 0.22).addScaledVector(U, -0.2).addScaledVector(F, 0.5)
  return { kind: 'scope', update(dt) {
    const bot = cine.bots.get(o.subject), s = bot?.player
    if (!s) return
    if (hidden !== bot) {
      if (hidden) { hidden.player.mesh.visible = true; delete hidden.player.muzzle }
      hidden = bot
      s.muzzle = (out = new THREE.Vector3()) => lowRight(out)
    }
    s.mesh.visible = false
    const head = s.model?.bones?.head
    if (head) head.getWorldPosition(camera.position).addScaledVector(s.bodyUp, 0.06)
    else camera.position.copy(s.pos).addScaledVector(s.bodyUp, 0.65)
    // At the point the round will reach: a bot fires down its aim from its
    // body, a hand below this lens, so a scope parallel to the aim would sit
    // the target under the crosshair by that much.
    const tg = bot.target?.alive ? bot.target.player.pos.distanceTo(s.pos) : 80
    _l.copy(s.pos).addScaledVector(s.aimDir, tg)
    camera.up.copy(s.bodyUp); camera.lookAt(_l)
    setFov(o.fov ?? 72 / (o.zoom ?? 4))
    F.copy(s.aimDir); U.copy(s.bodyUp).projectOnPlane(F).normalize(); R.crossVectors(F, U)
  }, end() { if (hidden) { delete hidden.player.muzzle; if (!hidden.down) hidden.player.mesh.visible = true } } }
}

/**
 * Monotone cubic through keys [[t, v], ...] (v a number): smooth, no
 * overshoot, flat at each end and at every turn. A bare number is constant.
 */
function keyed(k, t) {
  if (!Array.isArray(k)) return k
  const n = k.length
  if (t <= k[0][0]) return k[0][1]
  if (t >= k[n - 1][0]) return k[n - 1][1]
  let i = 0
  while (k[i + 1][0] < t) i++
  const slope = j => (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0])
  const tan = j => {
    if (j === 0 || j === n - 1) return 0
    const a = slope(j - 1), b = slope(j)
    return a * b <= 0 ? 0 : 2 / (1 / a + 1 / b)
  }
  const h = k[i + 1][0] - k[i][0], u = (t - k[i][0]) / h
  const u2 = u * u, u3 = u2 * u
  return (2 * u3 - 3 * u2 + 1) * k[i][1] + (u3 - 2 * u2 + u) * h * tan(i) + (-2 * u3 + 3 * u2) * k[i + 1][1] + (u3 - u2) * h * tan(i + 1)
}

/**
 * The opener's camera: round the subject in a frame of its own, every
 * dimension on keys over the shot's seconds. `theta` is the angle (deg) from
 * BEHIND (`back`, the way the leap will go, reversed) toward `up x back`; the
 * frame's up turns from `up0` to `up1` over `upT`, so the face the pilot flies
 * at comes round to be the floor before it lands there. `ahead` looks that
 * far past the body, the way the game's own camera does, for the hand-over.
 */
SHOTS.hero = o => {
  // Two frames, (back, up, side) at the start and at the end; the shot turns
  // from one to the other over `upT`.
  const basis = (b, u) => {
    // Right-handed (back x up = z); `side` below is up x back, which is -z.
    const up = V(u).normalize(), back = V(b).projectOnPlane(up).normalize(), z = new THREE.Vector3().crossVectors(back, up)
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(back, up, z))
  }
  const qa = basis(o.back, o.up0), qb = basis(o.back1 ?? o.back, o.up1 ?? o.up0), q = new THREE.Quaternion()
  const up = new THREE.Vector3(), back = new THREE.Vector3(), side = new THREE.Vector3(), look = new THREE.Vector3()
  let t = 0
  return { update(dt) {
    t += o.realtime ? 1 / 60 : dt // realtime: keys in seconds of output, however slow the sim runs
    const s = subject(o.subject)
    if (!s) return
    const ut = o.upT ? ease((t - o.upT[0]) / (o.upT[1] - o.upT[0])) : 0
    q.slerpQuaternions(qa, qb, ut)
    back.set(1, 0, 0).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q); side.set(0, 0, -1).applyQuaternion(q)
    const th = keyed(o.theta, t) * Math.PI / 180, d = keyed(o.dist, t)
    look.copy(s.pos).addScaledVector(up, keyed(o.lookUp ?? 0.9, t)).addScaledVector(back, -keyed(o.ahead ?? 0, t))
    // `toward`: look that share of the way to another body, so both are in frame.
    const other = o.toward && subject(o.toward)
    if (other) look.lerp(other.pos, keyed(o.mix ?? 0.3, t))
    camera.position.copy(s.pos).addScaledVector(back, Math.cos(th) * d).addScaledVector(side, Math.sin(th) * d).addScaledVector(up, keyed(o.height, t))
    camera.up.copy(up); camera.lookAt(look)
    camera.rotateZ(keyed(o.roll ?? 0, t))
    setFov(keyed(o.fov ?? 50, t))
  } }
}

/**
 * The game's own chase camera, on anybody. camera.js imported a second time
 * under its own URL is a second instance, with its own carried roll, boom and
 * lens, run on the subject's body exactly as main.js runs it on yours: this is
 * what that pilot's player would have seen. A bot never zooms. 'me' is the
 * real thing, as the game drew it this frame.
 */
SHOTS.gamecam = o => {
  if (o.subject === 'me') return { kind: 'gamecam', update() {
    const g = cine.gamePose
    camera.position.copy(g.p); camera.quaternion.copy(g.q); camera.up.set(0, 1, 0).applyQuaternion(g.q); setFov(g.fov)
    cine.camGame = 1
  } }
  const cam = new THREE.PerspectiveCamera(CFG.fov, camera.aspect, camera.near, camera.far)
  let mod = null
  const ready = import(`/src/camera.js?for=${o.subject}`).then(m => { mod = m })
  // `smooth` (deg/s): the camera follows the aim at no more than that, as a
  // steadier hand would have turned it. A bot snaps its aim from target to
  // target at 170 deg/s and more, which on a screen is a whip pan.
  const aim = new THREE.Vector3(), up = new THREE.Vector3()
  let proxy = null, seeded = false
  return { kind: 'gamecam', ready, update(dt) {
    const s = subject(o.subject)
    if (!mod || !s) return
    if (o.smooth) {
      if (!seeded) { aim.copy(s.aimDir); up.copy(s.bodyUp); seeded = true }
      const step = o.smooth * Math.PI / 180 * dt
      for (const [v, w] of [[aim, s.aimDir], [up, s.bodyUp]]) {
        const a = v.angleTo(w)
        if (a > 1e-6) v.applyQuaternion(_q.setFromUnitVectors(_f.copy(v), _r.copy(w)).slerp(_slerp0, 1 - Math.min(1, step / a))).normalize()
      }
      proxy ??= new Proxy(s, { get: (t, k) => k === 'aimDir' ? aim : k === 'bodyUp' ? up : Reflect.get(t, k) })
    }
    mod.updateCamera(cam, o.smooth ? proxy : s, world, dt, null)
    camera.position.copy(cam.position); camera.quaternion.copy(cam.quaternion)
    camera.up.set(0, 1, 0).applyQuaternion(cam.quaternion)
    setFov(cam.fov)
  } }
}

/**
 * One continuous take: a timeline of cameras, each either a shot spec or null
 * for the game's own camera, cut together by BLENDS, never by cuts. Part i
 * takes over at `at` (seconds of OUTPUT, so slow motion does not stretch the
 * camera's own timing) and eases in from part i-1 over `blend` seconds:
 * position and field of view interpolated, orientation slerped. The game's
 * crosshair (cine.hud) fades with the game camera's share.
 */
const _slerp0 = new THREE.Quaternion()
SHOTS.seq = o => {
  const parts = o.parts.map(p => ({ ...p, cam: p.shot ? SHOTS[p.shot.type](p.shot) : null }))
  const A = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 72 }
  const B = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 72 }
  const g = cine.gamePose
  let n = 0
  const pose = (part, dt, out) => {
    if (part.cam) { part.cam.update(dt); out.p.copy(camera.position); out.q.copy(camera.quaternion); out.fov = camera.fov }
    else { out.p.copy(g.p); out.q.copy(g.q); out.fov = g.fov }
  }
  return { ready: Promise.all(parts.map(p => p.cam?.ready)), update(dt) {
    const t = n++ / 60
    let i = 0
    while (i + 1 < parts.length && parts[i + 1].at <= t) i++
    const cur = parts[i], prev = parts[i - 1]
    const u = prev && cur.blend > 0 ? Math.min(1, (t - cur.at) / cur.blend) : 1
    const w = u * u * (3 - 2 * u) // eased
    if (w < 1 && prev) {
      pose(prev, dt, A); pose(cur, dt, B)
      const s = cur.around && subject(cur.around)
      if (s) {
        // Swing round the body rather than cut a chord through it: the offset's
        // direction slerps, its length lerps.
        _f.copy(A.p).sub(s.pos); _r.copy(B.p).sub(s.pos)
        const la = _f.length(), lb = _r.length()
        _q.setFromUnitVectors(_f.divideScalar(la), _r.divideScalar(lb))
        _q.slerpQuaternions(_slerp0, _q, w)
        camera.position.copy(_f.applyQuaternion(_q)).multiplyScalar(la + (lb - la) * w).add(s.pos)
      } else camera.position.copy(A.p).lerp(B.p, w)
      camera.quaternion.copy(A.q).slerp(B.q, w)
      setFov(A.fov + (B.fov - A.fov) * w)
      cine.camGame = (prev.cam ? 0 : 1 - w) + (cur.cam ? 0 : w)
    } else {
      pose(cur, dt, B)
      camera.position.copy(B.p); camera.quaternion.copy(B.q); setFov(B.fov)
      cine.camGame = cur.cam ? 0 : 1
    }
    // A part's own update leaves camera.up where it wants it; the slerped
    // quaternion is the truth now, so keep up consistent with it.
    camera.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    cine.hudOpacity = cine.camGame
  } }
}

cine.setShot = async spec => {
  cine.shot?.end?.()
  cine.hudOpacity = 1
  cine.shot = spec ? SHOTS[spec.type](spec) : null
  if (spec?.me != null) BR.player.mesh.visible = !!spec.me
  await cine.shot?.ready
}

/** Where things are, for planning shots by hand. */
cine.where = () => ({
  stars: world.stars.map(s => ({ p: r2(s.position), r: +s.userData.radius.toFixed(1) })),
  gates: world.gates.map(g => ({ p: r2(g.pos), n: r2(g.normal) })),
  me: { p: r2(BR.player.pos), up: r2(BR.player.bodyUp) },
})

// ---------------------------------------------------------------------- hud
// The game's own crosshair (index.html #reticle, scaled up for a phone screen)
// and its hit marker, for shots through a pilot's sights. DOM, so these takes
// are captured by screenshot (shoot.mjs, take.hud). The marker is driven by
// the subject's own hits in the event log: white on a hit, red on a kill.

cine.hudSetup = ({ subject, scale = 2.2 } = {}) => {
  hideGameDom()
  const hud = document.createElement('div')
  hud.id = 'cine-hud'
  hud.style.cssText = `position:fixed;left:50%;top:50%;width:0;height:0;z-index:11;pointer-events:none;transform:scale(${scale});
    filter:drop-shadow(0 0 1px rgba(0,0,0,.95)) drop-shadow(0 0 1px rgba(0,0,0,.6))`
  const arm = (w, h, l, t) => `<div class="arm" style="position:absolute;background:#5dff8f;width:${w}px;height:${h}px;left:${l}px;top:${t}px"></div>`
  // --len 7, --gap 4, --w 2, as the game draws it
  hud.innerHTML = arm(2, 7, -1, -11) + arm(2, 7, -1, 4) + arm(7, 2, 4, -1) + arm(7, 2, -11, -1) +
    `<div class="x" style="position:absolute;left:0;top:0;opacity:0">` +
    [45, 135, 225, 315].map(a => `<div style="position:absolute;width:2px;height:8px;left:-1px;top:-4px;background:#fff;transform:rotate(${a}deg) translateY(-12px)"></div>`).join('') + `</div>`
  document.body.appendChild(hud)
  cine.hudState = { subject, el: hud, x: hud.querySelector('.x'), seen: cine.events.length, t: 1e9, kill: false }
}

/**
 * The game's own HUD, for a take through the pilot's eyes: the crosshair
 * (main.js keeps its jump dot, void, blocked and shotgun ring), vitals, heat,
 * the thrust bar, the hurt flash, the threat wedges and the corner key hint,
 * at the game's own size. The rest of the page goes. With no room there is no
 * match to tell the crosshair your rounds landed (main.js flashHit), so the
 * hit and kill marks are driven here from the event log, on sim time: the
 * game animates them on the wall clock, which a frame-by-frame capture does
 * not keep.
 *
 * `lite` keeps the crosshair and its marks, the hurt flash and the threat
 * wedges, and drops the vitals, heat and thrust readouts and the corner key
 * hint: the corner HUD reads as raw screen capture, and sits under a phone
 * player's own chrome (take.gamehud: 'lite').
 */
cine.gameHudSetup = (lite = false) => {
  const css = document.createElement('style')
  css.id = 'cine-gamehud'
  css.textContent = `body > *:not(canvas):not(#reticle)${lite ? '' : ':not(#vitals):not(#keyhint)'}:not(#hurt):not(#threats):not([id^="cine-"]) { display: none !important; }
    #hitmark { animation: none !important; }`
  document.head.appendChild(css)
  cine.gameHudState = { seen: cine.events.length, t: 1e9, kill: false, reticle: document.getElementById('reticle'), mark: document.getElementById('hitmark') }
}

// styles.css @keyframes hitmark and hitkill: [offset, opacity, scale], ease-out per stretch.
const HITMARK = [[0, 1, 0.7], [0.3, 1, 1.15], [1, 0, 1.3]]
const HITKILL = [[0, 1, 0.6], [0.2, 1, 1.5], [0.6, 1, 1.35], [1, 0, 1.6]]
function gameHudUpdate(dt) {
  const h = cine.gameHudState
  if (!h) return
  // The HUD's own CSS animations and transitions (the regen sheen, the
  // overheat flash, a weapon slot lighting) run on the wall clock, which a
  // capture at a second a frame would turn into flicker: each runs on sim time
  // instead, from the frame it first turned up.
  h.anims ??= new Map()
  for (const a of document.getAnimations()) {
    if (!h.anims.has(a)) { h.anims.set(a, cine.t); a.pause() }
    a.currentTime = (cine.t - h.anims.get(a)) * 1000
  }
  for (; h.seen < cine.events.length; h.seen++) {
    const e = cine.events[h.seen]
    if (e.by !== 'me' || (e.e !== 'hit' && e.e !== 'kill')) continue
    // As flashHit: a wound reported after a kill does not downgrade the kill still showing.
    if (e.e === 'hit' && h.kill && h.t < 0.18) continue
    h.t = 0; h.kill = e.e === 'kill'
  }
  h.t += dt
  const flash = h.t < (h.kill ? 0.18 : 0.1)
  h.reticle.classList.toggle('hit', flash)
  h.reticle.classList.toggle('killed', flash && h.kill)
  h.mark.classList.toggle('kill', h.kill)
  const keys = h.kill ? HITKILL : HITMARK, u = Math.min(1, h.t / (h.kill ? 0.5 : 0.22))
  let i = 1
  while (i < keys.length - 1 && keys[i][0] < u) i++
  const [u0, o0, s0] = keys[i - 1], [u1, o1, s1] = keys[i]
  const k = 1 - (1 - Math.min(1, (u - u0) / (u1 - u0))) ** 2
  h.mark.style.opacity = lerp(o0, o1, k).toFixed(3)
  h.mark.style.transform = `scale(${lerp(s0, s1, k).toFixed(3)})`
}

const _hudAt = new THREE.Vector3()
function hudUpdate(dt) {
  gameHudUpdate(dt)
  const h = cine.hudState
  if (!h) return
  h.el.style.opacity = (cine.hudOpacity ?? 1).toFixed(3)
  // Your own crosshair is the middle of the screen, and your rounds go there
  // (combat.shotDir). A bot's go down its aim from its body, and through a
  // chase camera that line is not the middle: draw the mark where it lands.
  const bot = h.subject !== 'me' && cine.bots.get(h.subject)
  if (bot && cine.shot?.kind === 'gamecam') {
    const s = bot.player, t = bot.target?.alive ? bot.target.player.pos : null
    const hit = world.sweep(s.pos, s.aimDir, 400, s.host)
    const d = t ? t.distanceTo(s.pos) : hit ? hit.distance ?? hit.point.distanceTo(s.pos) : 150
    _hudAt.copy(s.pos).addScaledVector(s.aimDir, d)
    camera.updateMatrixWorld()
    _hudAt.project(camera)
    if (_hudAt.z < 1) { h.el.style.left = ((_hudAt.x + 1) * 50).toFixed(3) + '%'; h.el.style.top = ((1 - _hudAt.y) * 50).toFixed(3) + '%' }
  }
  for (; h.seen < cine.events.length; h.seen++) {
    const e = cine.events[h.seen]
    if (e.by !== h.subject) continue
    if (e.e === 'hit') { h.t = 0; h.kill = false }
    if (e.e === 'kill') { h.t = 0; h.kill = true }
  }
  h.t += dt
  const k = Math.max(0, 1 - h.t / (h.kill ? 0.5 : 0.25))
  h.x.style.opacity = k.toFixed(3)
  h.x.style.transform = `scale(${(1 + 0.4 * (1 - k)).toFixed(3)})`
  for (const bar of h.x.children) bar.style.boxShadow = h.kill ? '0 0 6px #ff3d6e, 0 0 14px #ff3d6e' : 'none'
}

function hideGameDom() {
  if (document.getElementById('cine-hide')) return
  const css = document.createElement('style')
  css.id = 'cine-hide'
  css.textContent = 'body > *:not(canvas):not([id^="cine-"]) { display: none !important; }'
  document.head.appendChild(css)
}

// -------------------------------------------------------------------- title
// The end card, in the start screen's own type: the tracked monospace title
// over the gate bar (cyan to amber, the way the gates face each other down
// the arena), and one line under it. DOM over the canvas, so shoot.mjs takes
// these frames with a screenshot. Driven by cine.title(t), t in seconds from
// the hit, never by CSS time: the page's clock is virtual and CSS's is not.
//
// Options (the defaults are v5 A's card): size1, size2 (px), gap1, gap2 (px
// above the bar and above line 2), track2 (em), color2, shadow2 (CSS
// text-shadow), top (px from the top edge to the block, else it is centred),
// scrim (0 to 1: a soft dark pool behind the block), settle (the title's
// scale-down on the hit), line2At and line2In (seconds from the hit), fadeLen
// (seconds of the fade to black, which starts at `fade`). `line3`, if given,
// goes under line 2, brighter and shadowed (size3, gap3, color3, line3At,
// line3In).

cine.titleSetup = ({ line1 = 'RATTLE BOOM', line2 = '', line3 = '', fade = 3.9, fadeLen = 1.0, size1 = 168, size2 = 46, size3 = 40, gap1 = 36, gap2 = 38, gap3 = 30,
  track2 = 0.24, color2 = '#a7b8cc', color3 = '#e9f2ff', shadow2 = 'none', top = null, scrim = 0, settle = 0.07, line2At = 0.75, line2In = 0.7, line3At = 1.6, line3In = 0.7 } = {}) => {
  cine.titleFade = fade // seconds from the hit to the start of the fade to black, which takes fadeLen
  cine.titleOpts = { fadeLen, settle, line2At, line2In, line3At, line3In }
  hideGameDom()
  const css = document.createElement('style')
  css.textContent = `
    #cine-dim { position: fixed; inset: 0; background: #000; opacity: 0; z-index: 10; pointer-events: none; }
    #cine-title { position: fixed; inset: 0; z-index: 11; display: grid; place-content: ${top == null ? 'center' : 'start center'}; justify-items: center;${top == null ? '' : ` padding-top: ${top}px;`}
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #e9f2ff; pointer-events: none; opacity: 0; }
    #cine-title h1 { margin: 0; font-family: 'Tektur', ui-monospace, monospace; font-size: ${size1}px; line-height: 1; font-weight: 800;
      letter-spacing: .05em; padding-left: .05em; white-space: nowrap; }
    #cine-title .bar { height: 5px; width: 100%; margin-top: ${gap1}px; border-radius: 3px;
      background: linear-gradient(90deg, #2fd8ff, rgba(47,216,255,.14) 42%, rgba(255,164,46,.14) 58%, #ffa42e);
      box-shadow: -16px 0 26px -6px rgba(47,216,255,.75), 16px 0 26px -6px rgba(255,164,46,.75); }
    #cine-title p { margin: ${gap2}px 0 0; font-family: 'Chakra Petch', ui-monospace, monospace; font-weight: 500; font-size: ${size2}px;
      letter-spacing: ${track2}em; padding-left: ${track2}em; text-transform: uppercase; color: ${color2}; text-shadow: ${shadow2}; white-space: nowrap; }
    #cine-title p.l3 { margin-top: ${gap3}px; font-size: ${size3}px; font-weight: 600; color: ${color3}; text-shadow: 0 0 3px rgba(0,0,0,.9), 0 2px 10px #000; }
    #cine-scrim { position: fixed; inset: 0; z-index: 10; pointer-events: none; opacity: 0;
      background: radial-gradient(ellipse 760px 300px at 50% ${top == null ? 50 : `${top + 150}px`}, rgba(0,0,6,${scrim}) 0%, rgba(0,0,6,${scrim * 0.7}) 55%, rgba(0,0,6,0) 100%); }
    #cine-flash { position: fixed; inset: 0; z-index: 12; background: #fff; opacity: 0; pointer-events: none; }
  `
  document.head.appendChild(css)
  const dim = document.createElement('div'); dim.id = 'cine-dim'
  const flash = document.createElement('div'); flash.id = 'cine-flash'
  const scr = document.createElement('div'); scr.id = 'cine-scrim'
  const box = document.createElement('div'); box.id = 'cine-title'
  box.innerHTML = `<h1></h1><div class="bar"></div><p></p>${line3 ? '<p class="l3"></p>' : ''}`
  box.querySelector('h1').textContent = line1
  box.querySelector('p').textContent = line2
  if (line3) box.querySelector('.l3').textContent = line3
  document.body.append(dim, scr, box, flash)
  cine.titleEls = { dim, flash, box, scr, h1: box.querySelector('h1'), bar: box.querySelector('.bar'), p: box.querySelector('p'), p3: box.querySelector('.l3') }
}

cine.title = t => {
  const e = cine.titleEls
  if (!e) return
  const cl = x => Math.min(1, Math.max(0, x))
  const out = k => 1 - Math.pow(1 - cl(k), 3)
  const { fadeLen, settle, line2At, line2In, line3At, line3In } = cine.titleOpts
  if (t < 0) { e.box.style.opacity = 0; e.dim.style.opacity = 0; e.flash.style.opacity = 0; e.scr.style.opacity = 0; return }
  // The hit: a white flash off the boom, the title already there and settling.
  e.flash.style.opacity = (0.55 * Math.exp(-t / 0.09)).toFixed(3)
  const end = cl((t - (cine.titleFade ?? 3.9)) / fadeLen) // then it goes to black
  e.dim.style.opacity = (0.5 + 0.5 * end).toFixed(3)
  e.box.style.opacity = (1 - end).toFixed(3)
  e.scr.style.opacity = (1 - end).toFixed(3)
  const s = 1 + settle - settle * out(t / 0.55)
  e.h1.style.transform = `scale(${s.toFixed(4)})`
  const glow = 14 + 70 * Math.exp(-t / 0.35)
  e.h1.style.textShadow = `0 0 ${glow.toFixed(1)}px rgba(140,210,255,${(0.35 + 0.5 * Math.exp(-t / 0.35)).toFixed(3)}), 0 3px 12px #000`
  e.bar.style.transform = `scaleX(${out((t - 0.04) / 0.6).toFixed(4)})`
  const k = out((t - line2At) / line2In)
  e.p.style.opacity = k.toFixed(3)
  e.p.style.transform = `translateY(${(10 * (1 - k)).toFixed(2)}px)`
  if (!e.p3) return
  const k3 = out((t - line3At) / line3In)
  e.p3.style.opacity = k3.toFixed(3)
  e.p3.style.transform = `translateY(${(10 * (1 - k3)).toFixed(2)}px)`
}
