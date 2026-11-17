import * as THREE from 'three'
import { CFG, TUNABLES } from './config.js'
import { World, CYAN, AMBER } from './world.js'
import { Player } from './player.js'
import { Input } from './input.js'
import { Combat, CLASSES } from './combat.js'
import { attachModel, bodyReady } from './model.js'
import { updateCamera, boomReach, MIN_REACH } from './camera.js'
import { sfx } from './audio.js'
import { seedFromLocation, formatSeed, randomSeed, mulberry32 } from './rng.js'
import { wireMenu, joinFromLocation, wireLoadout, wireRoom, wireInGame, layoutRoom, connectRoom, newRoomCode, enter, classPref, modePref } from './lobby.js'
import { Match, TEAMS, homeStars, clock } from './match.js'
import { Fx } from './fx.js'
import { applyMap, mapFromLocation, savedMap, MAPS } from './maps.js'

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
// PLAY SOLO only exists behind ?solo: the loadout the first time, then a resume.
wireMenu(() => started ? enter() : loadout.show())
// `let`: the in-game menu can switch rooms in place (switchRoom, below).
let net = await joinFromLocation()
// A deathmatch is people shooting people. Drones stay home unless asked for.
if (net && !new URLSearchParams(location.search).has('drones')) CFG.targetCount = 0

// ?seed=1a2b3c4d rebuilds a room you have already seen; no seed means a new
// one. The tuner panel shows it and can reroll it (buildSeedRow below).
// The map sets the room's size and its rocks (src/maps.js): a room's comes
// from the server, solo's from ?map= or the menu.
// A room's host can change its game and map (lobby.js wireRoom), so in a room
// all three are `let`: setArena below swaps them.
let mapKey = applyMap(net ? net.map : (mapFromLocation() ?? savedMap()))
// Deathmatch or Team: a room's from the server, solo's from ?mode= or the menu.
let modeKey = net ? modePref.resolve(net.mode) : modePref.picked('mode')
let arenaObjects = scene.children.slice()
let world = new World(scene, net ? net.seed : seedFromLocation())
arenaObjects = scene.children.filter(o => !arenaObjects.includes(o))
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
// In the scene, not on the body (2026-11-17): the body is hidden while you are
// dead, a hidden light changes the room's light count, and that rebuilds every
// lit shader in the room, twice a death. It follows the body and goes dark.
const lamp = new THREE.PointLight(0xdce8ff, 12, 20, 2)
const LAMP_AT = new THREE.Vector3(0, 1.2, 1.4)
scene.add(lamp)
function followLamp() {
  lamp.position.copy(LAMP_AT).applyQuaternion(player.mesh.quaternion).add(player.mesh.position)
  lamp.intensity = player.mesh.visible ? 12 : 0
}

// --- your own death ------------------------------------------------------------
// You see your own corpse go, same as anyone else's: thrown away from whatever
// killed you, while the body itself is hidden until the respawn.
let wasDown = false
const _away = new THREE.Vector3()
function updateOwnDeath() {
  const down = combat.down
  if (down && !wasDown) {
    if (combat.lastFrom) _away.copy(player.pos).sub(combat.lastFrom).normalize()
    else _away.randomDirection()
    fx.corpse(player, _away, { headless: combat.lastHead })
  }
  if (down !== wasDown) player.mesh.visible = !down
  wasDown = down
}

// --- thruster plume ---------------------------------------------------------
// The answer to "is it even working?": a short cyan flare on the far side of
// the body from the push, flickering while WASD burns in flight. Additive and
// unlit, on the SELF layer so it is not drawn in your eye when zoomed.
const plumeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.25, 'rgba(140,235,255,0.8)')
  r.addColorStop(1, 'rgba(60,170,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
})()
const plume = new THREE.Sprite(new THREE.SpriteMaterial({
  map: plumeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}))
plume.visible = false
plume.layers.set(1) // SELF, below
scene.add(plume)
let plumeLevel = 0
function updatePlume(dt) {
  const on = player.mode === 'flying' && player.thrusting > 0
  plumeLevel += ((on ? 1 : 0) - plumeLevel) * (1 - Math.exp(-(on ? 30 : 12) * dt))
  plume.visible = plumeLevel > 0.02
  if (!plume.visible) return
  plume.position.copy(player.pos).addScaledVector(player.thrustDir, -0.9)
  plume.material.opacity = plumeLevel * (0.75 + 0.25 * Math.random())
  plume.scale.setScalar(0.9 + 0.5 * plumeLevel + 0.15 * Math.random())
}

// --- no jump marker --------------------------------------------------------
// There used to be a ring painted on the rock you were pointed at and a line
// out to it. Both went (2026-10-06) for a fixed crosshair in the middle of the
// screen that a jump and a shot both go to — see resolveAim. The HUD still says
// how far the jump is and how long the flight.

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
const weapSlots = [...document.querySelectorAll('#weapslots > span')]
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

const input = new Input(renderer.domElement)
input.onJump = () => {
  if (!inGame() || combat.down) return
  player.requestJump(aim)
}
// In a match R is a self-destruct rather than a free teleport: it costs you a
// death, the same as it would in any deathmatch that lets you do it.
// Never from the menu: an R that reached the window from a room's lobby was a
// death on the board.
input.onRespawn = () => {
  if (!inGame()) return
  if (net) combat.hurt(1e4, null, null)
  // Range cleared: R is "go again", and you keep your rock — the new wave
  // warps in round where you are standing. Not a spawn, but it is the start
  // of the next go, so a class queued with C lands here too: otherwise the
  // HUD would go on promising "next life" for a life that never comes.
  else if (combat.cleared) { combat.newWave(); applyClass() }
  // Through onRespawn like every other spawn, so a queued class lands here.
  else { combat.onRespawn(); combat.revive() }
}
// Two guns, and Combat owns which one is out. main.js only forwards the key.
input.onWeapon = i => { if (inGame() && !combat.down) combat.selectWeapon(i) }
input.onCycleWeapon = d => { if (inGame() && !combat.down) combat.cycleWeapon(d) }
// Not from the start screen: an open tuner counts as in (isIn, below), so a T
// there would have started the game.
input.onToggleTune = () => {
  if (!started) return
  tuneOpen = !tuneOpen
  tunePanel.style.display = tuneOpen ? 'block' : 'none'
  // Pointer lock owns the mouse, so the panel is unreachable while it's on.
  // Hand the cursor back for as long as the panel is up.
  input.suppressGate = tuneOpen
  if (tuneOpen) document.exitPointerLock()
  else Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => {})
}

// Sprays on every body hit, corpses on every kill. Combat throws the sprays;
// the corpses are thrown by whoever learns of the death first (below, and in
// match.js).
const fx = new Fx(scene, world)

// --- shaders, before they are needed --------------------------------------
// Every material the room has not drawn yet compiles on the frame it first
// appears, and on a Mac that is 100-500 ms of frozen game: the first time a
// bot draws its pistol, the first corpse of each colour (2026-11-17, "lag for
// the first time ever", after the textured guns and the side colours roughly
// doubled the count). So whenever a body finishes dressing — rig, guns, side —
// compile the whole scene, hidden guns included, and a corpse of that kind of
// body, off the frame (compileAsync), a moment after the last one lands.
//
// Compiled for the target the frame actually draws into: the bloom composer's
// buffer, which is linear and untoned (the OutputPass tone-maps at the end).
// Against the canvas, every program came out sRGB and ACES-toned, a near miss
// for every material, and the real one still compiled mid-fight.
let warmT = null
const toWarm = new Set()
const compileOffFrame = (obj, target = scene) => {
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(composer?.readBuffer ?? null)
  const done = renderer.compileAsync(obj, camera, target) // parameters are read here, synchronously
  renderer.setRenderTarget(was)
  return done.catch(() => {})
}
const warmUp = p => {
  toWarm.add(p)
  clearTimeout(warmT)
  warmT = setTimeout(() => {
    // Textures too: three uploads one on the first frame that draws it, and a
    // gun's set is half a dozen 1K maps going up at once.
    const tex = new Set()
    scene.traverse(o => { for (const m of [o.material ?? []].flat()) for (const v of Object.values(m)) if (v?.isTexture) tex.add(v) })
    for (const t of tex) renderer.initTexture(t)
    compileOffFrame(scene)
    const draw = []
    for (const q of toWarm) if (!q.disposed) draw.push(...fx.warm(q, compileOffFrame))
    toWarm.clear()
    // ...and draw them once, off screen. On a Mac the browser's Metal backend
    // builds a pipeline the first time a program is drawn with a given blend
    // and target, which compiling ahead does not do; that was the rest of
    // the freezes. Into the composer's buffer, which the next frame redraws.
    if (draw.length) setTimeout(() => warmDraw(draw), 400)
  }, 250)
}
function warmDraw(objs) {
  const g = new THREE.Group()
  for (const o of objs) g.add(o)
  g.traverse(o => { o.frustumCulled = false })
  const mist = fx.mists?.[0]?.sp
  if (mist) mist.visible = true
  scene.add(g) // in the real scene, for its lights: the programs must match
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(composer?.readBuffer ?? null)
  renderer.render(scene, camera)
  renderer.setRenderTarget(was)
  scene.remove(g)
  if (mist) mist.visible = fx.mists[0].life > 0
  // The corpse copies are held by fx.warm; the plain copies were only for this
  // draw. Their skeletons (and the bone textures behind them) go now.
  for (const o of objs) if (!fx.isWarmCorpse?.(o)) o.traverse(c => c.skeleton?.dispose())
}
bodyReady.add(warmUp)
if (player.gunsDone) warmUp(player) // dressed before this was listening
combat.fx = fx

// Combat owns the health pool but not the body: it asks for a respawn and
// main.js is the only thing that moves the player. In a room the match picks
// the rock; nothing asks before the loop runs, so `match` exists by then.
combat.onRespawn = () => { applyClass(); applySide(); player.spawn(match ? match.spawnStar(net.you) : startStar()); flashSide() }
// "YOU ARE CYAN" at every spawn in a team room: one element, its CSS animation
// restarted by dropping and re-adding the class (the reflow read restarts it).
const sideEl = document.getElementById('side')
function flashSide() {
  sideEl.classList.remove('on', 't0', 't1')
  const t = teamRoom() ? net.teamOf(net.you) : null
  if (t == null) return
  sideEl.textContent = `YOU ARE ${TEAMS[t].name}`
  sideEl.classList.add(`t${t}`)
  void sideEl.offsetWidth
  sideEl.classList.add('on')
}
combat.onDamage = markThreat
combat.onHit = flashHit
// The HUD lights the held slot every frame (updateVitals). This fills in the
// two names, which only change with the class, and flashes the strip on the
// swap itself: a highlight moving one slot over is not something you notice
// while someone is shooting at you, a flash is.
let weapFlash = 0 // up here, not with hitFlash: setClass below fires onWeapon at boot
combat.onWeapon = w => {
  weapFlash = 0.35
  player.setWeapon(w.name)
  combat.weapons.forEach((g, i) => { weapSlots[i].querySelector('b').textContent = g.name })
}

// --- in, or not ---------------------------------------------------------------
// Nothing runs against you until you are in (2026-10-23: a solo game used to
// start behind the start screen, and the drones killed you while you were
// still picking a class). Three states, read off the pointer lock every frame
// (the loop, below):
//
//   BACKDROP — never been in. The arena renders and the drones drift, but
//              Combat is handed no player (no aim, no return fire, no health),
//              your body stands on its rock with a camera circling it, and in
//              a room it is not sent at all, so nobody can see it or shoot it.
//   IN       — locked, or the tuner is up. The first frame of it is a spawn
//              like any other (deploy): a fresh rock, the class you picked.
//   MENU     — been in, ESC'd back out. Solo that is a pause: nothing steps.
//              A room cannot pause for one person; it carries on, and the
//              menu says so in red.
//
// A test with no pointer lock gets IN by setting BR.input.locked = true, which
// is also what input.held() reads.
let started = false
const isIn = () => input.locked || input.suppressGate
const inGame = () => started && isIn()
if (net) document.body.classList.add('room')

// Your class, one rule solo and in a room (2026-10-23). A pick — the menu's
// class row, or C in the game — is for your NEXT LIFE: it lands at the next
// spawn (applyClass, from every one of them: going in, a death, R, a new
// round) and never mid-life, so nobody swaps mains in the middle of a fight.
// In a room the pick also goes to the server ({ t: 'cls' }), which keeps it on
// the roster for everyone's scoreboard. Solo used to swap on the spot; it
// queues like a room now, and R is the instant way to take it.
//
// Ours, not read back off the roster: hello carried this same value, and the
// roster's copy is a round trip behind a second C.
let wantClass = classPref.picked('class')
let wantSide = null // your side for your next life, in a team room (chooseSide, below)
// The loadout screen (lobby.js) is the big pick, right before your first
// spawn; C and the death screen's pill are the small ones after that.
const loadout = wireLoadout(wantClass, c => {
  wantClass = c
  net?.send({ t: 'cls', c })
  drawClassNote()
})
const applyClass = () => {
  if (combat.cls !== wantClass) combat.setClass(wantClass)
  drawClassNote()
}
combat.setClass(wantClass)
// C cycles, through the loadout's own pick so every place that shows the
// class agrees. Dead counts: the death screen is the obvious moment.
const CLASS_KEYS = Object.keys(CLASSES)
const nextClass = k => CLASS_KEYS[(CLASS_KEYS.indexOf(k) + 1) % CLASS_KEYS.length]
input.onClass = () => { if (inGame()) loadout.pick(nextClass(wantClass)) }
const nextCls = document.getElementById('nextcls')
const downPill = [...document.querySelectorAll('#downcls i')]
const downHint = document.getElementById('downhint')
/** "MARKSMAN next life" beside the guns, and the death screen's pill. */
function drawClassNote() {
  const cls = started && wantClass !== combat.cls ? CLASSES[wantClass].label : null
  const side = wantSide != null ? TEAMS[wantSide].name : null
  nextCls.hidden = !cls && !side
  nextCls.textContent = `${[cls, side].filter(Boolean).join(' · ')} next life`
  for (const i of downPill) i.classList.toggle('on', i.dataset.k === wantClass)
  downHint.textContent = `next life · C to switch`
}
drawClassNote()

// --- your side, in a team room (2026-10-26) ------------------------------------
// Picked by clicking your own chip in the pilots row, or on the loadout. The
// same rule as the class: before you are in, or before the START, at once; in
// a running round it waits for your next spawn (applySide, from onRespawn) and
// the HUD says CYAN next life. The room only ever hears it when it lands, so
// the roster, the colours and everybody's tags change at the spawn and never
// mid-life. Your own roster entry is changed here first, so the spawn that
// follows already picks a rock round your new gate.
const teamRoom = () => !!net && modeKey === 'team'
function chooseSide(t) {
  if (!teamRoom() || (t !== 0 && t !== 1)) return
  const cur = net.teamOf(net.you)
  if (started && net.started && match.deployed && t !== cur) wantSide = t
  else if (t !== cur) { wantSide = t; applySide() }
  else wantSide = null
  drawSide()
}
function applySide() {
  if (wantSide == null || !teamRoom()) { wantSide = null; return }
  const me = net.roster.find(r => r.id === net.you)
  if (me && me.team !== wantSide) {
    me.team = wantSide
    net.send({ t: 'side', id: net.you, team: wantSide })
  }
  wantSide = null
  match?._sync()
  drawSide()
}
const loSide = [...document.querySelectorAll('#loside button')]
/** Everywhere your side shows: the chip, the loadout, the next-life note. */
function drawSide() {
  document.body.classList.toggle('teamroom', teamRoom())
  if (!teamRoom()) wantSide = null // the host made it a deathmatch
  if (match) { match.wantSide = wantSide; match._drawLobby() }
  const t = wantSide ?? net?.teamOf(net.you)
  for (const b of loSide) b.classList.toggle('on', +b.dataset.t === t)
  drawClassNote()
}
for (const b of loSide) b.addEventListener('click', () => chooseSide(+b.dataset.t))

/** The first frame in: a spawn like any other, so the class you picked lands. */
function deploy() {
  started = true
  document.body.classList.add('started')
  if (match) match.deployed = true
  // The room counts you as a body from now on (server/worker.js, `in`).
  net?.send({ t: 'in' })
  // From now on ESC is the in-game menu, and the room's rows move into it.
  if (net) layoutRoom(true)
  combat.onRespawn()
  combat.revive()
}

// Your side in team mode, else null. Solo Team is CYAN, against the drones:
// there are no bots solo (only a room's host runs them), so the drones are
// the other side.
const myTeam = () => modeKey !== 'team' ? null : net?.teamOf(net.you) ?? 0
// Where you come back outside a match's own pick (match.spawnStar): any rock,
// or in team mode one round your own gate.
function startStar() {
  const t = myTeam()
  if (t == null) return world.randomStar()
  const home = homeStars(world, t)
  return home[(world.play() * home.length) | 0]
}

buildTuner()
buildSeedRow()
player.spawn(startStar())

/** The match for the room this page is in now. */
const makeMatch = () => new Match({
  net, world, scene, combat, player,
  ui: {
    feed: document.getElementById('feed'),
    board: document.getElementById('board'),
    banner: document.getElementById('banner'),
    // The whole start screen, not the setup panel: the room's rows move
    // between it and the in-game menu (lobby.js layoutRoom).
    lobby: document.getElementById('gate'),
    status: document.getElementById('roomstat'),
    onHit: killed => flashHit(killed),
    respawn: () => { combat.onRespawn(); combat.revive() },
    arena: () => setArena(net.map, net.seed, net.mode),
  },
})
let match = net ? makeMatch() : null
let roomUi = null
let ingameUi = null
if (match) {
  const lobby = document.getElementById('lobby')
  lobby.querySelector('.plus').addEventListener('click', () => match.setBots(match.botCount + 1))
  lobby.querySelector('.minus').addEventListener('click', () => match.setBots(match.botCount - 1))
  // START (host, before the round) or ENTER: the loadout the first time, then
  // just back in. START is sent first, so the room has started by the time
  // the `in` from deploy() arrives.
  // A click on a pilot chip: a bot (the host's to move) or yourself. The
  // room checks it too; this only sends what it would accept.
  const who = document.querySelector('#gate .who')
  const chip = e => {
    const id = e.target.closest('span.can')?.dataset.id
    if (!id) return
    if (id === net.you) chooseSide(1 - (wantSide ?? net.teamOf(net.you) ?? 0))
    else net.send({ t: 'side', id })
  }
  who.addEventListener('click', chip)
  who.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chip(e) } })
  for (const t of ['roster', 'settings', 'round']) net.on(t, drawSide)
  roomUi = wireRoom(() => net, () => {
    if (!net.started && net.isHost) net.send({ t: 'start' })
    if (started) enter()
    else loadout.show()
  })
  drawSide()
  ingameUi = wireInGame({
    onResume: () => { if (!switching) enter() },
    onSwitch: code => switchRoom(code),
    onCreate: () => switchRoom(newRoomCode()),
  })
}

/**
 * Leave this room for room `code`, in place: no reload, no landing. The new
 * room is joined FIRST, so a code that goes nowhere leaves you where you
 * were with the reason (lobby.js wireInGame). Then the old one is closed
 * cleanly (its roster drops you), every body of it goes (Match.dispose), the
 * arena is rebuilt from the new room's seed (setArena, which frees the old
 * one) and you are a newcomer there: its setup, or ENTER THE FIGHT and the
 * loadout if it is already playing.
 */
let switching = false
async function switchRoom(code) {
  if (code === net.code || switching) return
  // Out of the game for the whole switch: a RESUME (or a lock taken any other
  // way) while the new room is still connecting must not deploy you into it
  // past its setup and your loadout. The loop treats you as in the menu.
  switching = true
  document.exitPointerLock?.()
  let next
  try { next = await connectRoom(code) } finally { switching = false }
  match.dispose()
  net.close()
  net = next
  match = null
  started = false
  document.body.classList.remove('started')
  layoutRoom(false)
  const u = new URL(location.href)
  u.search = ''
  u.searchParams.set('room', net.code)
  history.replaceState(history.state, '', u)
  setArena(net.map, net.seed, net.mode)
  combat.revive()
  match = makeMatch()
  BR.net = net
  BR.match = match
  roomUi.attach(net)
  wantSide = null
  for (const t of ['roster', 'settings', 'round']) net.on(t, drawSide)
  drawSide()
  ingameUi.clear()
  drawClassNote()
  // Whatever happened to the pointer meanwhile, you start the new room on its
  // screen: setup (START for its host), or ENTER THE FIGHT and the loadout.
  if (document.pointerLockElement) document.exitPointerLock()
  input.locked = false
}

/**
 * A new arena in place: the room's host changed the game or the map (before
 * the start, at once; after it, at the next round). The old world's objects
 * leave the scene and a new World is built from the room's seed, then
 * everything holding the old one is pointed at the new one. A page reload
 * would be simpler and cannot be had: everyone reloading at once empties the
 * room for a moment, and an empty room forgets its bots and its host.
 *
 * The old world's GPU side is freed (disposeArena): every World paints its own
 * textures, so nothing of it is reused, but the free is still checked against
 * what the scene holds afterwards, which is what keeps a shared asset safe if
 * one is ever added.
 */
function setArena(map, seed, mode) {
  const old = arenaObjects, oldEnv = world.envMap
  for (const o of old) scene.remove(o)
  mapKey = applyMap(map)
  modeKey = modePref.resolve(mode)
  const before = scene.children.slice()
  world = new World(scene, seed)
  arenaObjects = scene.children.filter(o => !before.includes(o))
  // The one thing of the old world's that lives outside it: its room
  // reflection, hung on your suit by its body rig (world.js _bodyRig). The new
  // rig re-dresses the suit on its first tick, but this frame's render comes
  // first, and a disposed texture that is drawn again is quietly uploaded
  // again, which is a leak. So swap it now.
  player.mesh.traverse(o => {
    for (const m of [o.material ?? []].flat()) if (m.envMap === oldEnv) m.envMap = world.envMap
  })
  disposeArena(old)
  world.play = mulberry32(randomSeed())
  player.world = combat.world = fx.world = BR.world = world
  BR.modeKey = modeKey
  match?.setWorld(world) // none mid-switchRoom: the next room's Match is built after
  // Out of the old arena. In the game the round's respawn follows at once
  // (match._round); in the lobby this is the backdrop's new rock.
  player.spawn(startStar())
}
camera.position.copy(player.pos).addScaledVector(player.aimDir, -CFG.camDist)

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer?.setSize(innerWidth, innerHeight)
  viewShift = null // the offset is in pixels of the old size: showMenu redoes it
})

// Dev handle: poke at the sim from the console, and let the tests drive it.
// Declared above the loop because the loop calls BR.onFrame.
const BR = globalThis.BR = {
  player, world, camera, scene, renderer, input, CFG, CYAN, AMBER,
  combat, net, match, modeKey, startStar, fx,
  composer: () => composer,
  started: () => started,
  wantClass: () => wantClass,
  aimNow: () => aim,
  bodyFade: () => bodyFade,
  dt: () => lastDt,
  onFrame: null, // set to fn(dt) to sample at the real frame rate
  preRender: null, // set to fn(dt) to move things after the sim and before the draw (tools/trailer's camera)
}
// A settings change that arrived while this file was still awaiting the room
// and the bloom import: the room's seed has moved on from the one the world
// above was built from. Here and not straight after `const match`, because a
// rebuild writes BR.world and BR is only declared just above.
match?._arenaCheck()

// --- loop -------------------------------------------------------------------
// What a downed player's body is driven by: no keys, no mouse.
const NO_INPUT = { dx: 0, dy: 0, running: false, held: () => false }
let last = performance.now()
let lastDt = 0

renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000) // clamp so an alt-tab can't teleport you
  last = now
  lastDt = dt

  const nowIn = isIn() && !switching
  if (nowIn && !started) deploy()
  showMenu(!nowIn)
  if (!started) backdrop(dt)
  else if (nowIn || net) play(dt)
  // else: solo, in the menu. Paused — nothing steps, the last frame is redrawn.
  updateClock() // the HUD's and the in-game menu's, whichever is up
  pauseSound(started && !nowIn && !net)

  followLamp()
  BR.preRender?.(dt)
  if (composer) composer.render()
  else renderer.render(scene, camera)

  BR.onFrame?.(dt) // dev hook: sample feel metrics at the real frame rate
})

/**
 * Paused, every sound that holds goes quiet. The thruster is one looping voice
 * whose gain only player.update moves, so ESC (or a tab switch, which drops
 * the lock) mid-burn left it hissing at full under the menu; a drone's wind-up
 * is the other thing that sustains. One-shots just finish. The room tone is a
 * bed and stays.
 */
let paused = false
function pauseSound(now) {
  if (now === paused) return
  paused = now
  if (!now) return
  sfx.thrust(0)
  sfx.cancelAll()
}

/**
 * Free the GPU side of objects that have left the scene: geometries,
 * materials, and every texture those materials hold (maps, the env cube and
 * the PMREM three built from it, which goes with the texture's dispose). Not
 * anything the scene still uses: the keep sets are taken off the live scene,
 * so an asset shared with whatever replaced them survives.
 */
function disposeArena(objects) {
  const collect = (roots, geos, mats, texs) => {
    for (const r of roots) r.traverse(o => {
      if (o.geometry) geos.add(o.geometry)
      for (const m of [o.material ?? []].flat()) {
        mats.add(m)
        for (const v of Object.values(m)) if (v?.isTexture) texs.add(v)
      }
    })
  }
  const keepG = new Set(), keepM = new Set(), keepT = new Set()
  collect([scene], keepG, keepM, keepT)
  const geos = new Set(), mats = new Set(), texs = new Set()
  collect(objects, geos, mats, texs)
  for (const g of geos) if (!keepG.has(g)) g.dispose()
  for (const m of mats) if (!keepM.has(m)) m.dispose()
  for (const t of texs) if (!keepT.has(t)) t.dispose()
}

// --- the backdrop -----------------------------------------------------------
// Behind the start screen, before you have been in: your body standing on its
// rock, and a camera circling it once every couple of minutes. Not the chase
// cam: that one is built to sit behind an aim, and with nobody aiming it was
// left staring off a side face with the body below the bottom of the screen.
// This one only ever looks AT the body, from a little above the face it stands
// on, and pulls in short of any rock the same way the boom does.
const ORBIT = 0.05      // rad/s
const ORBIT_DIST = 6    // m
let orbitT = 0
const _oa = new THREE.Vector3()
const _ob = new THREE.Vector3()
const _odir = new THREE.Vector3()
const _oat = new THREE.Vector3()
function backdrop(dt) {
  player.update(dt, NO_INPUT)
  combat.update(dt) // no player: drones drift, nothing aims, nothing hurts
  match?.update(dt)
  fx.update(dt)

  orbitT += dt
  const up = player.bodyUp
  // Any two directions across the face, then round them.
  _oa.set(1, 0, 0).cross(up)
  if (_oa.lengthSq() < 0.1) _oa.set(0, 0, 1).cross(up)
  _oa.normalize()
  _ob.crossVectors(up, _oa)
  const a = orbitT * ORBIT
  _odir.copy(_oa).multiplyScalar(Math.cos(a)).addScaledVector(_ob, Math.sin(a)).addScaledVector(up, 0.5).normalize()
  _oat.copy(player.pos).addScaledVector(up, 0.9)
  const hit = world.sweep(_oat, _odir, ORBIT_DIST + 0.5)
  const d = hit ? Math.max(1.5, hit.point.distanceTo(_oat) - 0.5) : ORBIT_DIST
  camera.position.copy(_oat).addScaledVector(_odir, d)
  camera.up.copy(up)
  camera.lookAt(_oat)
}

/**
 * body.menu hides the HUD and shows the start screen (index.html). On a wide
 * window the view is also pushed right and up, so the body and the rock it is
 * on sit in the open part of the screen and not under the column or on the
 * bottom edge; setViewOffset shifts the projection only, so nothing about the
 * aim or the boom moves.
 */
let menuUp = null
let viewShift = null
function showMenu(on) {
  if (on !== menuUp) document.body.classList.toggle('menu', (menuUp = on))
  if (!on) document.body.classList.remove('loadout') // in: the loadout is done with
  const shift = on && innerWidth > 760 ? -Math.round(innerWidth * 0.2) : 0
  if (shift === viewShift) return
  viewShift = shift
  if (shift) camera.setViewOffset(innerWidth, innerHeight, shift, Math.round(innerHeight * 0.14), innerWidth, innerHeight)
  else camera.clearViewOffset()
}

function play(dt) {
  // Dead is dead: the body still drifts where it was going, but nothing you
  // press reaches it until the respawn. Bots get the same rule by skipping
  // their update outright (bots.js).
  updateZoom(dt)
  player.update(dt, combat.down ? NO_INPUT : input)
  input.flush()
  combat.update(dt, player)
  // The camera before the trigger: the shot goes where the centre of THIS
  // frame's view is, and resolveAim is what tells Combat where that is.
  updateCamera(camera, player, world, dt, zoom)
  aim = resolveAim()
  // No hit test here any more: fire() only says whether a round LEFT. An AR
  // round is still in the air for up to 0.7 s, so the hit flash is pushed back
  // from the impact through combat.onHit.
  if (input.firing && !combat.down) combat.fire(player)
  match?.update(dt)
  fadeBody()
  updateOwnDeath()
  fx.update(dt)
  updatePlume(dt)
  updateReticle()
  updateHud()
  updateVitals(dt)
  updateIncoming(dt)
}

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

// Zoomed, you are looking out of the head, so your own body is not drawn at
// all: every piece of it (rig, both guns, the wrist glow sprite) lives on its
// own layer, and the camera stops rendering that layer the moment the right
// button goes down. A fade would leave the head in view for the first frames
// of the zoom, which is when the lens is still behind it. The lamp stays on
// the default layer: a hidden light is a light that stops lighting.
const SELF = 1
camera.layers.enable(SELF)
function hideSelf(hidden) {
  // Re-tagged every zoomed frame, not once: attachModel() swaps the rig in
  // asynchronously, and anything else parented to the body later must not
  // turn up in the eye either. It is a few dozen objects.
  if (hidden) player.mesh.traverse(o => { if (!o.isLight && o !== player.mesh) o.layers.set(SELF) })
  if (hidden) camera.layers.disable(SELF)
  else camera.layers.enable(SELF)
}

function fadeBody() {
  hideSelf(zoom.ads > 0)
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
 * EVERYTHING AIMS AT THE MIDDLE OF THE SCREEN.
 *
 * The crosshair is pinned to the centre and never moves; what it is over is
 * what a shot hits and what a jump lands on. One ray answers both: out of the
 * camera, through the centre, starting level with the body rather than at the
 * lens so a rock beside the boom cannot catch it.
 *
 *   SHOT — the ray's stop through everything shootable becomes
 *          combat.aimPoint, and the round flies from the BODY to it
 *          (Combat.shotDir). The origin stays the body's, so the rock you are
 *          gripping still cannot be shot through. If something between the
 *          body and that point would stop the round first — the lip of your
 *          own rock, mostly — the crosshair breaks (`shotBlocked`): what you
 *          see is not what you would hit.
 *   JUMP — the ray's first rock that is not the one you are on. If a straight
 *          line from the body to it would go through your own rock, SPACE
 *          crawls you to the edge first, exactly as before.
 *
 * This replaces the shot cast straight down the body's aim with a crosshair
 * projected wherever it landed, which put the crosshair anywhere on screen and
 * needed a ring on the rock to say where a jump would go.
 */
const _fwd = new THREE.Vector3()
const _from = new THREE.Vector3()
const _centre = new THREE.Vector3()
const _aimPoint = new THREE.Vector3()
const _gun = new THREE.Vector3()
const _eyeShot = new THREE.Vector3()
const _drawFrom = new THREE.Vector3()
function resolveAim() {
  camera.getWorldDirection(_fwd)
  // Zoomed in (the camera is at the eye from ads 0.4 on), shots leave from the
  // eye — see Combat.shotOrigin — unless a rock is between the body and it.
  combat.shotFrom = null
  combat.drawFrom = null
  if (zoom.ads >= 0.4) {
    _eyeShot.copy(camera.position).sub(player.pos)
    const d = _eyeShot.length()
    if (d < 1e-3 || !world.sweep(player.pos, _eyeShot.divideScalar(d), d + 0.05)) combat.shotFrom = _eyeShot.copy(camera.position)
    // ...and are DRAWN from where a gun would be, low and right of the lens and
    // just off the bottom of the zoomed view, so a round flying away down the
    // view axis is a streak closing on the crosshair rather than nothing.
    combat.drawFrom = camera.localToWorld(_drawFrom.set(0.22, -0.3, -0.6))
  }
  const skip = Math.max(0, _from.copy(player.pos).sub(camera.position).dot(_fwd))
  _from.copy(camera.position).addScaledVector(_fwd, skip)

  combat.aimPoint = _aimPoint.copy(combat.traceRay(_from, _fwd, combat.localId, _centre).point)
  const dir = combat.shotDir(player)
  player.shotAim = dir === player.aimDir ? null : _gun.copy(dir)
  const stop = combat.trace(player, _shot)
  const want = combat.shotOrigin(player).distanceTo(_aimPoint)
  const shotBlocked = (!!stop.surface && stop.surface.object === player.host) || stop.dist < want - 1.5
  const shot = stop.point

  const hit = world.sweep(_from, _fwd, 2000, player.host)
  if (!hit) {
    return { point: _from.clone().addScaledVector(_fwd, 220), shot, shotBlocked, normal: null, blocked: false, open: true }
  }
  // A straight line to it through your own rock or wall: SPACE crawls you to
  // the edge first. Grounded only: in flight there is no rock under your feet.
  //
  // Behind a WALL's plane is round a corner in another arm (Corner), and that
  // is over a horizon too now that a crawl rolls over an arm's rim
  // (2026-10-23). It had its own rule, "round the corner, jump to a nearer
  // wall", while the rim stopped a crawl dead and the approach sat against it
  // for the whole approachTimeout.
  const toward = hit.point.clone().sub(player.pos).normalize()
  const blocked = player.grounded && toward.dot(player.normal) < -0.1
  return {
    point: hit.point, normal: hit.normal, object: hit.object, shot, shotBlocked, blocked, open: false,
    reason: blocked ? 'over the horizon — SPACE crawls you there' : undefined,
  }
}

// Held across frames rather than cloned per frame: aim.shot points AT this.
const _shot = new THREE.Vector3()

/**
 * The crosshair never moves, so all that is left is what it says.
 *   `blocked` — the round would stop short of what is under it (your own rock,
 *               mostly). The arms go grey and break.
 *   `jump`    — gripping a rock with another rock under the crosshair that a
 *               SPACE goes straight to: the centre dot lights. Over the horizon
 *               or open space, it stays dark.
 */
function updateReticle() {
  reticle.classList.toggle('jump', player.mode === 'attached' && !aim.blocked && !aim.open)
  reticle.classList.toggle('blocked', aim.shotBlocked)
}

// --- right-click zoom ---------------------------------------------------------
// Hold RMB: the camera eases into the eye and the lens narrows to the gun's
// own magnification, weapon.zoom (camera.js does the optics). Your own body
// fades out with it — there is no viewmodel; a gun drawn into the view would
// have to look like a real FPS gun, and a crosshair over the world is all a
// zoom needs.
let adsT = 0
let adsMag = CFG.adsZoomAR
const zoom = { ads: 0, mag: 1 }
function updateZoom(dt) {
  const want = input.ads && !combat.down
  const step = CFG.adsTime > 0 ? dt / CFG.adsTime : 1
  adsT = want ? Math.min(1, adsT + step) : Math.max(0, adsT - step)
  const target = combat.weapon.zoom
  adsMag += (target - adsMag) * (1 - Math.exp(-14 * dt))
  zoom.ads = adsT * adsT * (3 - 2 * adsT)
  zoom.mag = adsMag
  // The mouse turns the view the same distance across the SCREEN however far
  // in you are, which means dividing it by the magnification.
  const k = (1 + (CFG.adsSens - 1) * zoom.ads) / Math.pow(Math.max(1, adsMag), zoom.ads)
  input.dx *= k
  input.dy *= k
}

let hitFlash = 0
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
  // A kill is its own sound now, not a heavier tick (see sfx.kill).
  if (killed) sfx.kill?.()
  else sfx.hitMarker?.(false)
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
    // No fuel any more (config.js, thrust): the bar is a burner light, full
    // while WASD is pushing and empty while it is not.
    thrustFill.style.width = player.thrusting > 0 ? '100%' : '0%'
    thrustBar.classList.toggle('burning', player.thrusting > 0)
  }

  // Weapon and heat, read off combat every frame rather than pushed on a swap:
  // one source of truth, and the heat is moving on most frames anyway. The
  // held slot is lit from the index HERE, so a swap shows on its own frame.
  const w = combat.weapon
  for (let i = 0; i < weapSlots.length; i++) weapSlots[i].classList.toggle('held', i === combat.weaponIndex)
  heatFill.style.width = `${Math.min(1, w.heat) * 100}%`
  heatBar.classList.toggle('hot', !w.locked && w.heat > 0.6)
  heatBar.classList.toggle('locked', w.locked)
  // Also on the wrapper: the held SLOT goes red on a lockout, and CSS has no
  // way to reach backwards from the bar to the strip above it.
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

/**
 * The HUD's third line: the score. In a team room the two sides' totals lead
 * it, yours lit in its colour and the other dim, then your own kills and
 * deaths. Solo it is the drone count, Team or not.
 */
function scoreLine() {
  if (!net) return `<span class="dim">${combat.kills} killed   ${combat.dronesLeft}/${combat.targets.length} left   ${combat.hits}/${combat.shots} hits   ${combat.accuracy}%</span>\n`
  const me = `${net.scores[net.you]?.k ?? 0} kills   ${net.scores[net.you]?.d ?? 0} deaths`
  if (modeKey !== 'team') return `<span class="dim">${me}   ${combat.accuracy}% hits</span>\n`
  const t = myTeam()
  const side = i => `<b class="t${i}${i === t ? ' mine' : ''}">${TEAMS[i].name} ${net.teams?.[i] ?? 0}</b>`
  return `${side(0)} <span class="dim">·</span> ${side(1)} <span class="dim">·   ${me}</span>\n`
}

/**
 * The round clock, top middle (index.html #clock), and the same time in the
 * in-game menu's LIVE line. Written only when the second changes.
 */
const clockEl = document.getElementById('clock')
const igClock = document.getElementById('igclock')
let clockText = null
function updateClock() {
  const left = net?.timeLeft ?? null
  const text = left == null ? '' : clock(left)
  if (text === clockText) return
  clockText = text
  clockEl.textContent = text
  clockEl.classList.toggle('low', left != null && left <= 30)
  igClock.textContent = text ? `${text} left` : ''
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
    `<span class="dim">${line2}</span>\n` + scoreLine() +
    `<span class="dim">${MAPS[mapKey].label.toLowerCase()}${modeKey === 'team' ? ' · team' : ''} · seed ${world.seedText}</span>`

  // Safety net. The room is closed, so this shouldn't fire.
  if (!world.inside(player.pos, -6)) player.spawn(world.randomStar())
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
