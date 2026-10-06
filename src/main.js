import * as THREE from 'three'
import { CFG, TUNABLES } from './config.js'
import { World, CYAN, AMBER } from './world.js'
import { Player } from './player.js'
import { Input } from './input.js'
import { Combat } from './combat.js'
import { attachModel } from './model.js'
import { updateCamera, boomReach, MIN_REACH } from './camera.js'
import { sfx } from './audio.js'
import { seedFromLocation, formatSeed, randomSeed, mulberry32 } from './rng.js'
import { wireMenu, joinFromLocation } from './lobby.js'
import { Match } from './match.js'

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x05070c)
scene.fog = new THREE.Fog(0x070c15, 90, 420) // depth cue — hard to judge range with none

const camera = new THREE.PerspectiveCamera(CFG.fov, innerWidth / innerHeight, 0.1, 5000)

// ?room=CODE joins a match BEFORE anything is built, because the room decides
// the seed and the seed decides the arena. With no room, or a room that could
// not be reached, this is the solo drone range and nothing below changes.
wireMenu()
const net = await joinFromLocation()
// A deathmatch is people shooting people. Drones stay home unless asked for.
if (net && !new URLSearchParams(location.search).has('drones')) CFG.targetCount = 0

// ?seed=1a2b3c4d rebuilds a room you have already seen; no seed means a new
// one. The tuner panel shows it and can reroll it (buildSeedRow below).
const world = new World(scene, net ? net.seed : seedFromLocation())
// The seed is shared so the ROCKS match; the play stream must not be, or every
// client draws the same "random" spawn and the whole room materialises on one
// spot, inside each other. Build and play are separate streams for exactly
// this kind of reason (see World's constructor).
if (net) world.play = mulberry32(randomSeed())
const player = new Player(world)
scene.add(player.mesh)
const combat = new Combat(scene, world)
// The camera IS the audio listener, so a drone's wind-up arrives from the
// direction you have to turn. One call, not one a frame: sfx reads the camera's
// matrix itself (src/audio.js).
sfx.listen(camera)

// Takes over from the block figure if assets/player.glb exists; silent if not.
attachModel(player)

// --- light ------------------------------------------------------------------
// Most of the room's light comes from the two gates (see world.js). These fill
// in enough that a face you're about to land on is never pure black.
scene.add(new THREE.HemisphereLight(0x5b82ab, 0x131d2b, 1.15))

const key = new THREE.DirectionalLight(0xd2e4f7, 2.1)
key.position.set(110, 150, 80)
scene.add(key)

const rim = new THREE.DirectionalLight(0x4d86bd, 1.0)
rim.position.set(-130, -90, -100)
scene.add(rim)

// Travels with the body so you never lose yourself against a dark face.
const lamp = new THREE.PointLight(0xdce8ff, 12, 20, 2)
lamp.position.set(0, 1.2, 1.4)
player.mesh.add(lamp)

// --- jump target marker -----------------------------------------------------
// Paint on the rock, not a ring hanging in front of it. Three things do that,
// and dropping any one of them brings the float back:
//   - depth tested, so the rock in front of it wins;
//   - polygonOffset, because a decal sitting exactly ON a facet z-fights it,
//     and a normal offset big enough to beat that would visibly hover;
//   - a size in METRES, so it foreshortens and shrinks with range like the
//     facet it is lying on.
// The one concession to distance is markHold/markGrow below. The ticks share
// the ring's material: one colour write tints the whole marker.
const markMat = new THREE.MeshBasicMaterial({
  color: 0xffb347, side: THREE.DoubleSide,
  transparent: true, opacity: 0.95, fog: false,
  depthWrite: false, // it is paint: it must not stop anything drawing behind it
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
})
const marker = new THREE.Mesh(new THREE.RingGeometry(0.80, 1.0, 44), markMat)
// Four ticks off the diagonals. A bare ring is a blob once it is 20 px wide;
// the broken outer edge is what still reads as a mark at 120 m.
for (let i = 0; i < 4; i++) {
  const span = 0.30
  marker.add(new THREE.Mesh(
    new THREE.RingGeometry(1.2, 1.46, 4, 1, i * Math.PI / 2 + Math.PI / 4 - span / 2, span),
    markMat
  ))
}
marker.renderOrder = 1
marker.visible = false
scene.add(marker)

// The line is the single most useful thing on screen: it's the exact path
// your body will take, drawn before you commit.
const trace = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, fog: false })
)
trace.frustumCulled = false // its bounds change every frame; culling misjudges it
trace.visible = false
scene.add(trace)

// --- bloom ------------------------------------------------------------------
// Neon without bloom is just flat bright paint. Loaded dynamically so a CDN
// hiccup costs the glow, not the game.
let composer = null
try {
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
  ])
  composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(new UnrealBloomPass(
    new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.65, 0.82
  ))
  composer.addPass(new OutputPass())
  composer.setSize(innerWidth, innerHeight)
} catch (err) {
  console.warn('bloom unavailable, rendering direct:', err.message)
}

// --- wiring -----------------------------------------------------------------
const hud = document.getElementById('hud')
const reticle = document.getElementById('reticle')
const hitMark = document.getElementById('hitmark')
const tunePanel = document.getElementById('tune')
const thrustWrap = document.getElementById('thrustwrap')
const thrustBar = document.getElementById('thrustbar')
const thrustFill = document.getElementById('thrustfill')
const weapWrap = document.getElementById('weapwrap')
const weapName = document.getElementById('weapname')
const heatBar = document.getElementById('heatbar')
const heatFill = document.getElementById('heatfill')
const hpBar = document.getElementById('hpbar')
const hpFill = document.getElementById('hpfill')
const hpGhost = document.getElementById('hpghost')
const hpNum = document.getElementById('hpnum')
const hurt = document.getElementById('hurt')
const downPanel = document.getElementById('down')
const wedges = [...document.querySelectorAll('#threats svg')]
const arcs = [...document.querySelectorAll('#incoming svg')]
const arcPaths = arcs.map(a => a.querySelector('path'))
// Measured once: the dash that fills the arc is a fraction of its own length,
// and getTotalLength forces layout, which is not something to do every frame.
const arcLen = arcPaths.map(a => a.getTotalLength())

let aim = null
let tuneOpen = false

const input = new Input(renderer.domElement, document.getElementById('gate'))
// The committed marker outlives `aim`, so the rock it is painted on has to be
// remembered here — player.js keeps the point and the normal, not the surface.
let jumpHost = null
input.onJump = () => {
  if (combat.down) return
  // Only a jump that is actually taken owns the host. SPACE in flight is a
  // no-op in requestJump, so it must not quietly reassign it either.
  if (player.mode === 'attached') jumpHost = aim?.object ?? null
  player.requestJump(aim)
}
// In a match R is a self-destruct rather than a free teleport: it costs you a
// death, the same as it would in any deathmatch that lets you do it.
input.onRespawn = () => {
  if (net) combat.hurt(1e4, null, null)
  // Range cleared: R is "go again", and you keep your rock — the new wave
  // warps in round where you are standing.
  else if (combat.cleared) combat.newWave()
  else { player.spawn(world.randomStar()); combat.revive() }
}
// Two guns, and Combat owns which one is out. main.js only forwards the key.
input.onWeapon = i => { if (!combat.down) combat.selectWeapon(i) }
input.onCycleWeapon = d => { if (!combat.down) combat.cycleWeapon(d) }
input.onToggleTune = () => {
  tuneOpen = !tuneOpen
  tunePanel.style.display = tuneOpen ? 'block' : 'none'
  // Pointer lock owns the mouse, so the panel is unreachable while it's on.
  // Hand the cursor back for as long as the panel is up.
  input.suppressGate = tuneOpen
  if (tuneOpen) document.exitPointerLock()
  else Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => {})
}

// Combat owns the health pool but not the body: it asks for a respawn and
// main.js is the only thing that moves the player.
combat.onRespawn = () => player.spawn(world.randomStar())
combat.onDamage = markThreat
combat.onHit = flashHit
// The HUD already reads the weapon every frame, so this exists only to flash the
// readout on the swap itself: the name changing by one word in the corner is not
// something you notice while someone is shooting at you.
combat.onWeapon = w => { weapFlash = 0.35; player.setWeapon(w.name) }

buildTuner()
buildSeedRow()
player.spawn(world.randomStar())

const match = net ? new Match({
  net, world, scene, combat, player,
  ui: {
    feed: document.getElementById('feed'),
    board: document.getElementById('board'),
    banner: document.getElementById('banner'),
    lobby: document.getElementById('lobby'),
    status: document.getElementById('roomstat'),
    onHit: killed => flashHit(killed),
    respawn: () => { player.spawn(match.spawnStar(net.you)); combat.revive() },
  },
}) : null
if (match) combat.onRespawn = () => player.spawn(match.spawnStar(net.you))
if (match) {
  const lobby = document.getElementById('lobby')
  lobby.querySelector('.plus').addEventListener('click', () => match.setBots(match.botCount + 1))
  lobby.querySelector('.minus').addEventListener('click', () => match.setBots(match.botCount - 1))
}
camera.position.copy(player.pos).addScaledVector(player.aimDir, -CFG.camDist)

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer?.setSize(innerWidth, innerHeight)
})

// Dev handle: poke at the sim from the console, and let the tests drive it.
// Declared above the loop because the loop calls BR.onFrame.
const BR = globalThis.BR = {
  player, world, camera, scene, renderer, input, CFG, CYAN, AMBER,
  combat, net, match,
  aimNow: () => aim,
  bodyFade: () => bodyFade,
  dt: () => lastDt,
  onFrame: null, // set to fn(dt) to sample at the real frame rate
}

// --- loop -------------------------------------------------------------------
// What a downed player's body is driven by: no keys, no mouse.
const NO_INPUT = { dx: 0, dy: 0, running: false, held: () => false }
let last = performance.now()
let lastDt = 0

renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000) // clamp so an alt-tab can't teleport you
  last = now
  lastDt = dt

  // Dead is dead: the body still drifts where it was going, but nothing you
  // press reaches it until the respawn. Bots get the same rule by skipping
  // their update outright (bots.js).
  player.update(dt, combat.down ? NO_INPUT : input)
  input.flush()
  combat.update(dt, player)
  // No hit test here any more: fire() only says whether a round LEFT. An AR
  // round is still in the air for up to 0.7 s, so the hit flash is pushed back
  // from the impact through combat.onHit.
  if (input.firing && !combat.down) combat.fire(player)
  match?.update(dt)
  updateCamera(camera, player, world, dt)
  fadeBody()

  // Resolved in EVERY state, not just attached. The shot exists whenever the
  // trigger does, and the crosshair is placed from this — see updateMarker.
  aim = resolveAim()
  updateMarker()
  updateHud()
  updateVitals(dt)
  updateIncoming(dt)

  if (composer) composer.render()
  else renderer.render(scene, camera)

  BR.onFrame?.(dt) // dev hook: sample feel metrics at the real frame rate
})

// --- your own body in the way -----------------------------------------------
// Crawl in among crowded rocks, or aim so the boom collides, and the sweep pulls
// the camera to a metre or so. The figure keeps its place in frame — that was
// the last pass's whole point — and at that range keeping its place means
// filling a third of the screen down one side. Measured: 29.3% of the frame at
// the worst against 0.5% at rest, and in a room where the shot can come from any
// angle that is a quadrant you simply cannot watch.
//
// So the body thins as the boom shortens. It fades to CFG.bodyFadeMin and NOT to
// nothing, which is the one decision in here worth defending: this game asks you
// to present your legs — the tuck is a shield and the soles are the armour — so
// which way your own body points is something you are meant to be able to read.
// An invisible character clears the view and takes that with it, which is a
// worse trade than the one it fixes. At 0.3 the silhouette, the stance and the
// boots all still read while the rock behind him does too.
//
// Driven off the BOOM rather than off measured coverage: the boom is the number
// the sweep already solved, it is eased, and coverage would want a framebuffer
// readback every frame to say the same thing.
//
// BLENDED, not dithered, and that is a decision with a picture behind it.
// Hashed alpha (material.alphaHash) is the textbook answer and it was tried
// first: it keeps the body in the opaque queue, so every surviving pixel holds
// its real shading and the holes are genuinely clear. At 30% it is also
// unreadable — the figure comes apart into a cloud of speckle with no
// silhouette and no pose, which fails the one thing the fade is not allowed to
// cost. Blending keeps the outline and the stance whatever the level.
//
// Its price, and the thing that makes the measured alpha come out higher than
// the dial: the rig is two FrontSide meshes that overlap themselves constantly
// — arm over chest over thigh — and with depthWrite off those layers stack, so
// 0.3 lands nearer 0.48 through the torso. depthWrite has to stay off anyway:
// the body is drawn in the transparent pass, and turning it on would z-reject
// every drone halo, bolt and marker BEHIND the ghost, which is precisely what
// you fade the body to be able to see. A body-only depth prepass would give one
// clean layer; it is not worth a second scene object for it yet.
let bodyFade = 1
let fadeMats = null
let fadeFor = null

/** Every material under the body, each remembering the opacity it was built with. */
function bodyMaterials() {
  // attachModel() lands asynchronously and swaps the blocks for the rig, so the
  // list cannot be collected once at boot — it is rebuilt the frame the model
  // turns up, and never again.
  const stamp = player.model ?? 'blocks'
  if (fadeMats && fadeFor === stamp) return fadeMats
  fadeFor = stamp
  const seen = new Set()
  player.mesh.traverse(o => {
    for (const m of [o.material ?? []].flat()) {
      if (seen.has(m)) continue
      seen.add(m)
      // How it was AUTHORED, not how last frame left it. Everything on this rig
      // is opaque today, so restoring could be hardcoded — but a visor with its
      // own alpha is exactly the thing somebody adds later, and it would come
      // back from the first fade flattened to solid with no clue why.
      m.userData.bodyFade ??= { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite }
    }
  })
  return (fadeMats = [...seen])
}

function fadeBody() {
  const span = Math.max(0.2, CFG.bodyFadeAt - MIN_REACH)
  const t = Math.max(0, Math.min(1, (boomReach() - MIN_REACH) / span))
  // Smoothstep, so the figure doesn't visibly switch on as the boom eases back
  // out through the threshold. The boom is eased already; easing this too would
  // put the fade a further frame behind the thing it is hiding.
  bodyFade = CFG.bodyFadeMin + (1 - CFG.bodyFadeMin) * t * t * (3 - 2 * t)

  const solid = bodyFade > 0.995
  for (const m of bodyMaterials()) {
    const was = m.userData.bodyFade
    m.opacity = was.opacity * (solid ? 1 : bodyFade)
    // `transparent` only moves the mesh between the two render queues — three
    // reads it per frame and it is not a shader define, so flipping it back and
    // forth costs nothing.
    m.transparent = solid ? was.transparent : true
    m.depthWrite = solid ? was.depthWrite : false
  }
}

/**
 * Cast from the BODY along the player's own aim, never from the camera. The
 * camera swings on its boom as the roll comes round; if aim came from it, a
 * lined-up shot would drift every time you crossed an edge.
 */
function resolveAim() {
  const dir = player.aimDir

  // Two different questions, so two different answers, and conflating them is
  // what put the bolt and the crosshair 47 px apart over the horizon:
  //   `shot`  — where the BULLET stops, from Combat's own maths, drones and the
  //             rock under your feet included. The crosshair is placed from it.
  //   `point` — where a JUMP would land. requestJump copies it into
  //             player.target and the approach crawl steers by it, so a drone
  //             must never get into it and the rock you are on must stay
  //             ignored: a launch grazing your own surface has to clear it.
  const stop = combat.trace(player, _shot)
  const shot = stop.point

  // The DEAD TRIGGER. The bolt is stopped by the rock you are gripping — right,
  // and unannounced: you pull and nothing happens, with the HUD talking about
  // the jump. Anything else that stops a shot is a thing you were shooting at;
  // your own stone is the one case where firing is simply pointless, so it is
  // the one case the crosshair has to own. It is a state, not an event — you
  // crawl through it constantly — so the cue is quiet. See the `blocked` class
  // in index.html.
  //
  // Not the same test as `blocked` below, deliberately. That one is a threshold
  // on the aim — more than 6 degrees into your own face and a straight line to
  // the jump point would go through the rock; this asks where the BULLET
  // actually stops, which is the only thing the trigger cares about. They come
  // apart in a band: measured on one rock, an aim 7 to 9 degrees under the
  // horizon is over the horizon for the JUMP and still clears the stone for the
  // shot, which flies 131 m. The crosshair stays clear through that band and
  // only breaks at 10 degrees, where the bolt really does die 5 m out.
  const shotBlocked = !!stop.surface && stop.surface.object === player.host

  // A straight line to anywhere else on your own convex rock goes through the
  // rock. Rather than refuse, commit: SPACE will crawl you to the edge first.
  // Grounded only: airborne there is no rock under your feet, player.normal is
  // the face you last let go of, and a shot back past it hits nothing at all.
  if (player.grounded && dir.dot(player.normal) < -0.1) {
    return {
      point: player.pos.clone().addScaledVector(dir, 60),
      shot, shotBlocked,
      normal: player.normal,
      blocked: true,
      reason: 'over the horizon — SPACE crawls you there',
    }
  }

  const real = world.sweep(player.pos, dir, 2000, player.host)
  if (real) {
    // `object` is only for the marker: it caps the decal against the rock's
    // own size. Nothing about aiming or jumping reads it.
    return { point: real.point, shot, shotBlocked, normal: real.normal, object: real.object, blocked: false, open: false }
  }

  return {
    point: player.pos.clone().addScaledVector(dir, 220),
    shot, shotBlocked,
    normal: null, blocked: false, open: true,
  }
}

const OK = new THREE.Color(0xffb347)     // a surface you can reach
const WAIT = new THREE.Color(0xff9b4a)   // reachable, but crawl there first
const GO = new THREE.Color(0x8dffa8)     // committed, on its way
const VOID = new THREE.Color(0x7f93ad)   // open space
const _ringUp = new THREE.Vector3(0, 0, 1)

function currentMark() {
  if (player.mode === 'approach' || player.mode === 'crouch') {
    return { point: player.target, normal: player.targetNormal, tint: GO, ghost: false, host: jumpHost }
  }
  // Airborne there is no jump to mark: velocity was set at launch and the aim
  // cannot steer it, so a ring on the aim point would be the wrong promise.
  if (player.mode !== 'attached') return null
  return {
    point: aim.point,
    normal: aim.open ? null : aim.normal,
    tint: aim.blocked ? WAIT : aim.open ? VOID : OK,
    host: aim.object ?? null,
    // Over the horizon: the point is 60 m down the aim INSIDE your own rock,
    // and aim.normal is the face under your feet, not a face you can land on.
    // There is nothing to paint, so that state says so — see updateMarker.
    ghost: !!aim.blocked,
  }
}

const _proj = new THREE.Vector3()
// Held across frames rather than cloned per frame: aim.shot points AT this, and
// nothing outside updateMarker keeps it past the frame it was written on.
const _shot = new THREE.Vector3()

/**
 * The crosshair and the ring answer different questions, so they are placed
 * from different things.
 *
 * CROSSHAIR — where the SHOT stops, which is `aim.shot`: Combat.trace(), the
 * same call fire() pulls the trigger with, so drones and the rock under your own
 * feet are both in it. That last bit is the point of the pass — aim into your
 * own rock and the crosshair now sits where the bolt actually dies, a couple of
 * metres away, instead of on a 60 m ghost point inside the stone.
 *
 * A crosshair is ONE pixel and a shot is a ray, and the camera hangs camHeight
 * (1.46 m) off that ray, so the ray does not project to a point — it projects to
 * a line, and only one range along it can be truthful. Picking the range is
 * therefore the whole design of this thing, and the miss for a target at range x
 * when the crosshair is placed from range R is h·(R − x)/(R + camDist): zero at
 * R, and h at x = 0. Two consequences decide it. A FIXED R is a trap: at R = 60
 * a drone on the far wall at 230 m sits 3.8 m off the line, past the 2.4 m
 * target radius, so a long shot under the crosshair would be a guaranteed miss.
 * Placing it at the true stop instead bounds the error by h = 1.46 m at every
 * range, always inside the drone. And putting drones into the trace makes it
 * exact where it matters: the moment the ray is within a drone's radius — which
 * is the moment the shot would kill it — the stop IS the drone, so the crosshair
 * is dead on the thing you are shooting at, at whatever range that is. It stays
 * approximate only while you are off target, where there is nothing to lie about.
 * The residual is camHeight; the only cure is a boom with no perpendicular
 * offset, and casting from the camera instead is forbidden — see the aim-drift
 * invariant in README.md.
 *
 * It used to be placed off the jump marker
 * instead, which had no answer in flight: aim was resolved while attached only,
 * this bailed out with no mark, and the crosshair stayed frozen wherever the
 * last frame on the ground had left it while the body tumbled out from under
 * it. Measured 270 px — a third of the screen — and a drone dead under the
 * crosshair was 0 for 20.
 *
 * RING — where a JUMP ends. Only while you are attached, where the aim line is
 * the jump line, or already committed, where the target is fixed. In flight
 * there is nothing to paint, and the crosshair moving alone against an empty
 * field is the cue that you are shooting rather than choosing a rock.
 *
 * They part company during a commit too: green ring on the rock you are going
 * to, crosshair down the gun. That gap is information, not a bug.
 */
function updateMarker() {
  _proj.copy(aim.shot).project(camera)
  // Behind the camera projects to nonsense, and leaving the crosshair where it
  // was is exactly the failure above. Only the ray's direction places it, so
  // fall back to a point 60 m down the ray: the camera hangs 6 m back along
  // that same ray, so a point 60 m up it is always in front of the lens.
  if (_proj.z >= 1) _proj.copy(player.pos).addScaledVector(player.aimDir, 60).project(camera)
  reticle.style.left = `${(_proj.x * 0.5 + 0.5) * innerWidth}px`
  reticle.style.top = `${(-_proj.y * 0.5 + 0.5) * innerHeight}px`

  const mark = currentMark()
  trace.visible = !!mark
  marker.visible = !!mark && !!mark.normal
  // 'locked' is a promise about the JUMP, so it stays with the state that can
  // take one. Off the shot it would burn all the way across a flight — every
  // shot lands on something in a closed room — and mean nothing.
  reticle.classList.toggle('locked', player.mode === 'attached' && !aim.blocked && !aim.open)
  // ...and 'blocked' is about the SHOT, so it holds in every state and wins over
  // 'locked' where both are true: near enough to grazing, the rock you are on is
  // still a rock you could jump off and already a rock your bolt dies in, and
  // the dead trigger is the more useful half of that to be told about.
  reticle.classList.toggle('blocked', aim.shotBlocked)
  if (!mark) return

  marker.material.color.copy(mark.tint)
  trace.material.color.copy(mark.tint)

  if (marker.visible) {
    if (mark.ghost) {
      // No surface: billboard it and show it through the rock. A ring that
      // ignores depth is exactly right here and wrong everywhere else — facing
      // the camera is what stops it reading as a decal that came unstuck.
      markMat.depthTest = false
      marker.position.copy(mark.point)
      marker.quaternion.copy(camera.quaternion)
    } else {
      markMat.depthTest = true
      // 4 cm, same as the contact patch in world.js. polygonOffset does the
      // real work; this is only insurance at a grazing angle.
      marker.position.copy(mark.point).addScaledVector(mark.normal, 0.04)
      marker.quaternion.setFromUnitVectors(_ringUp, mark.normal)
    }
    // True metres out to markHold, then it holds its on-screen size up to
    // markGrow — a 120 m target is otherwise a couple of pixels. The cap is the
    // load-bearing half: let it grow freely and a far marker comes out wider
    // than the rock it is on and hangs off the silhouette, which is the float
    // all of this exists to kill.
    const d = camera.position.distanceTo(mark.point)
    const grow = Math.min(CFG.markGrow, Math.max(1, d / CFG.markHold))
    // ...and never wider than the rock it is on. A marker that overhangs the
    // silhouette is a marker hanging in space again, and at 120 m the far end
    // of the field is full of 5 m rocks. 1.46 is the tick radius in the
    // geometry above; walls have no radius and want no cap.
    const r = mark.host?.userData.radius
    const cap = r ? r * 0.62 / 1.46 : Infinity
    marker.scale.setScalar(Math.min(CFG.markSize * grow, Math.max(CFG.markSize, cap)))
  }

  const p = trace.geometry.attributes.position
  p.setXYZ(0, player.pos.x, player.pos.y, player.pos.z)
  p.setXYZ(1, mark.point.x, mark.point.y, mark.point.z)
  p.needsUpdate = true
}

let hitFlash = 0
let weapFlash = 0
let rangeClear = false
const banner = document.getElementById('banner')

/**
 * Wired to combat.onHit rather than to fire()'s return value, because with a
 * travelling round the trigger and the impact are different moments — and that
 * gap is the AR's whole character: at 150 m you watch the round go and find out
 * 0.4 s later. A kill gets its own class and a longer flash, because now that
 * drones have a health pool, "I hit it" and "it is dead" are two results.
 */
function flashHit(killed) {
  hitFlash = killed ? 0.18 : 0.1
  reticle.classList.add('hit')
  reticle.classList.toggle('killed', !!killed)
  // Restart the X rather than let it run on: removing the class, forcing a
  // reflow and adding it back is the only way to replay a CSS animation, and
  // without it an AR burst is one long flash instead of one tick per round.
  hitMark.classList.remove('go', 'kill')
  void hitMark.offsetWidth
  hitMark.classList.add(killed ? 'kill' : 'go')
  sfx.hitMarker?.(!!killed)
}

// --- taking fire ------------------------------------------------------------
// All of this is DOM. A camera kick would be the obvious way to sell a hit and
// it is off the table: the boom was just tuned from 34% body-off-screen frames
// to 0, and nothing here is allowed to spend that back.

let hpGhostLevel = CFG.hpMax
let hurtLevel = 0
const threats = wedges.map(() => ({ life: 0, deg: 0 }))
let nextWedge = 0
const _rel = new THREE.Vector3()

/** Where the shot came from, as a bearing on a ring centred on the screen. */
function markThreat(fromWorld) {
  hurtLevel = 1
  if (!fromWorld) return

  // Camera space, then the horizontal bearing only: forward is up on the ring,
  // behind is down. Height is thrown away on purpose — pitch on a ring reads as
  // nothing, and in a room with no up it would read as worse than nothing.
  _rel.copy(fromWorld).sub(player.pos).applyQuaternion(camera.quaternion.clone().invert())
  const deg = Math.atan2(_rel.x, -_rel.z) * 180 / Math.PI

  // Reuse the wedge already pointing about the same way rather than stacking a
  // second one on top of it — two drones on the same flank is one arrow.
  let slot = threats.findIndex(t => t.life > 0 && Math.abs(angleGap(t.deg, deg)) < 22)
  if (slot < 0) slot = (nextWedge = (nextWedge + 1) % threats.length)
  threats[slot].deg = deg
  threats[slot].life = 1
}

const angleGap = (a, b) => ((a - b + 540) % 360) - 180

function updateVitals(dt) {
  const max = Math.max(1, CFG.hpMax)
  const frac = Math.max(0, Math.min(1, combat.hp / max))

  // The ghost falls to meet the fill, so the size of the chunk you just lost is
  // on screen for about half a second after the hit.
  hpGhostLevel = combat.hp > hpGhostLevel
    ? combat.hp
    : Math.max(combat.hp, hpGhostLevel - max * 0.9 * dt)

  // Thrust reads the camera's frame, so it needs the camera. Handing it over
  // beats the dev handle it was falling back on.
  player.cam = camera
  const airborne = player.mode === 'flying'
  thrustWrap.hidden = !airborne
  if (airborne) {
    thrustFill.style.width = `${player.thrustLeft * 100}%`
    thrustBar.classList.toggle('burning', player.thrusting > 0)
  }

  // Weapon and heat, read off combat every frame rather than pushed on a swap:
  // one source of truth, and the heat is moving on most frames anyway.
  const w = combat.weapon
  weapName.textContent = w.name
  heatFill.style.width = `${Math.min(1, w.heat) * 100}%`
  heatBar.classList.toggle('hot', !w.locked && w.heat > 0.6)
  heatBar.classList.toggle('locked', w.locked)
  // Also on the wrapper: the NAME greys on a lockout, and CSS has no way to
  // reach backwards from the bar to the caption above it.
  weapWrap.classList.toggle('locked', w.locked)
  weapFlash = Math.max(0, weapFlash - dt)
  weapWrap.classList.toggle('swap', weapFlash > 0)

  hpFill.style.width = `${frac * 100}%`
  hpGhost.style.width = `${Math.max(0, Math.min(1, hpGhostLevel / max)) * 100}%`
  hpNum.textContent = Math.ceil(combat.hp)
  hpBar.classList.toggle('crit', frac <= 0.3)
  hpBar.classList.toggle('warn', frac > 0.3 && frac <= 0.6)
  hpBar.classList.toggle('regen', !combat.down && frac < 1 && combat.sinceHit >= CFG.hpRegenDelay)

  downPanel.classList.toggle('on', combat.down)

  // A held floor under 30% so "nearly dead" is a state you can feel and not
  // just a colour in the corner; the hit flash rides on top of it.
  hurtLevel = Math.max(0, hurtLevel - dt * 2.6)
  const lowFloor = combat.down ? 0 : Math.max(0, 0.3 - frac) * (0.9 + 0.35 * Math.sin(performance.now() / 260))
  hurt.style.opacity = Math.min(1, hurtLevel * 0.85 + lowFloor)

  for (let i = 0; i < threats.length; i++) {
    const t = threats[i]
    if (t.life <= 0) continue
    t.life = Math.max(0, t.life - dt * 0.85)
    wedges[i].style.opacity = t.life
    wedges[i].style.transform = `rotate(${t.deg}deg)`
  }
}

// --- incoming ---------------------------------------------------------------
// A drone telegraphs for droneTell (0.85 s) before it fires. Behind you that
// was worth nothing: the first you knew was the damage. This puts the wind-up
// on the same compass as the damage arcs, one ring further out and white — see
// the CSS in index.html for why those two things are what keeps them apart.
const incoming = arcs.map(() => ({ t: null, flash: 0 }))
const _inc = new THREE.Vector3()
const _icam = new THREE.Quaternion()

function updateIncoming(dt) {
  _icam.copy(camera.quaternion).invert()

  // Let go, died, or was shot off you: either way the wind-up is over. Pop the
  // arc to full for a moment — THAT is the frame the bolt is in the air on, and
  // it is the one you want to be moving on.
  for (const s of incoming) {
    if (s.t && (s.t.dead > 0 || s.t.charge <= 0)) { s.flash = 0.18; s.t = null }
  }
  for (const t of combat.targets) {
    if (t.dead > 0 || t.charge <= 0 || incoming.some(s => s.t === t)) continue
    // Prefer a slot that is not mid-flash, so a fresh wind-up never eats the
    // pop from the shot that just left.
    const free = incoming.find(s => !s.t && s.flash <= 0) ?? incoming.find(s => !s.t)
    if (free) { free.t = t; free.flash = 0 }
  }

  for (let i = 0; i < incoming.length; i++) {
    const s = incoming[i]
    if (s.t) {
      const k = Math.min(1, s.t.charge / CFG.droneTell)
      // Same bearing maths as markThreat: camera space, horizontal only.
      _inc.copy(s.t.mesh.position).sub(player.pos).applyQuaternion(_icam)
      const drawn = arcLen[i] * (0.16 + 0.84 * k)
      arcs[i].style.transform = `rotate(${Math.atan2(_inc.x, -_inc.z) * 180 / Math.PI}deg)`
      arcPaths[i].style.strokeDasharray = `${drawn} ${arcLen[i]}`
      arcPaths[i].style.strokeDashoffset = `${-(arcLen[i] - drawn) / 2}` // fills from the middle out
      // Never faint: a wind-up you have to hunt for is the bug this fixes. It
      // starts at 0.45 the frame the drone commits and blinks at the top.
      arcs[i].style.opacity = k > 0.7 ? 0.74 + 0.26 * Math.sin(performance.now() / 40) : 0.45 + 0.5 * k
    } else if (s.flash > 0) {
      s.flash -= dt
      arcPaths[i].style.strokeDasharray = 'none'
      arcs[i].style.opacity = Math.max(0, s.flash / 0.18)
    } else {
      arcs[i].style.opacity = 0
    }
  }
}

function updateHud() {
  if (hitFlash > 0 && (hitFlash -= 1 / 60) <= 0) reticle.classList.remove('hit', 'killed')

  // The last drone going down is the end of something, so say so — once, and
  // keep saying it until R starts the next wave.
  const clear = !net && combat.cleared
  if (clear !== rangeClear) {
    rangeClear = clear
    banner.textContent = clear ? 'RANGE CLEAR — R FOR A NEW WAVE' : ''
    banner.classList.toggle('on', clear)
  }

  let line2
  switch (player.mode) {
    case 'flying':
      line2 = `${player.vel.length().toFixed(0)} m/s`
      break
    case 'approach':
      line2 = 'crawling to the edge — SPACE or WASD to cancel'
      break
    case 'crouch':
      line2 = 'set…'
      break
    default: {
      const range = aim ? player.pos.distanceTo(aim.point) : 0
      line2 = !aim ? 'no target'
        : aim.blocked ? aim.reason
        : aim.open ? 'open space — you will drift'
        : `range ${range.toFixed(0)} m   flight ${(range / CFG.jumpSpeed).toFixed(2)} s`
    }
  }

  hud.innerHTML =
    `<span class="mode">${combat.down ? 'DOWN' : player.mode.toUpperCase()}</span>\n` +
    `<span class="dim">${line2}</span>\n` +
    (net
      ? `<span class="dim">${net.scores[net.you]?.k ?? 0} kills   ${net.scores[net.you]?.d ?? 0} deaths   ${combat.accuracy}% hits</span>\n`
      : `<span class="dim">${combat.kills} killed   ${combat.dronesLeft}/${combat.targets.length} left   ${combat.hits}/${combat.shots} hits   ${combat.accuracy}%</span>\n`) +
    `<span class="dim">seed ${world.seedText}</span>`

  // Safety net. The room is closed, so this shouldn't fire.
  const out = Math.max(Math.abs(player.pos.x), Math.abs(player.pos.y), Math.abs(player.pos.z))
  if (out > CFG.roomHalf + 6) player.spawn(world.randomStar())
}

/**
 * Rebuilding the world in place would mean re-seating the player, the drones and
 * the camera on rocks that no longer exist, so the seed box reloads the page with
 * ?seed= instead. It costs a second and it cannot leave a stale reference behind.
 */
function buildSeedRow() {
  const box = document.getElementById('seedin')
  const go = seed => {
    const u = new URL(location.href)
    u.searchParams.set('seed', formatSeed(seed))
    location.href = u
  }
  const typed = () => parseInt(box.value.trim(), 16) || 0
  box.value = world.seedText
  // The game's keys are on window. Without this, typing a seed with an "e" in
  // it closes the panel you are typing into.
  box.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Enter') go(typed())
  })
  document.getElementById('seedgo').addEventListener('click', () => go(typed()))
  document.getElementById('seedroll').addEventListener('click', () => go(randomSeed()))
  document.getElementById('gateseed').textContent = `SEED ${world.seedText}`
}

function buildTuner() {
  const host = document.getElementById('tune-sliders')
  for (const [key, min, max, step] of TUNABLES) {
    const label = document.createElement('label')
    const row = document.createElement('div')
    row.className = 'row'
    const name = document.createElement('span')
    name.textContent = key
    const val = document.createElement('b')
    val.textContent = fmt(CFG[key])
    row.append(name, val)

    const slider = document.createElement('input')
    Object.assign(slider, { type: 'range', min, max, step, value: CFG[key] })
    slider.addEventListener('input', () => {
      CFG[key] = parseFloat(slider.value)
      val.textContent = fmt(CFG[key])
      if (key === 'fov') camera.updateProjectionMatrix()
    })

    label.append(row, slider)
    host.append(label)
  }
}

// Declaration, not a const arrow: buildTuner() runs at module top level,
// above this line.
function fmt(v) {
  return Math.abs(v) < 0.01 ? v.toFixed(4) : v.toFixed(2).replace(/\.00$/, '')
}
