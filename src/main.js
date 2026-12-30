import * as THREE from 'three'
import { CFG, TUNABLES } from './config.js'
import { World, CYAN, AMBER, contactTexture } from './world.js'
import { Player } from './player.js'
import { Input } from './input.js'
import { Combat, CLASSES, passiveOf } from './combat.js'
import { attachModel, bodyReady, armShine, ownSuit } from './model.js'
import { BodyLight, dim, undim } from './shade.js'
import { updateCamera, boomReach, resetCamera, MIN_REACH } from './camera.js'
import { sfx } from './audio.js'
import { seedFromLocation, randomSeed, mulberry32 } from './rng.js'
import { wireMenu, joinFromLocation, wireLoadout, wireRoom, wireInGame, layoutRoom, connectRoom, newRoomCode, enter, setEnterHandler, classPref, modePref } from './lobby.js'
import { IS_MOBILE, MOBILE_GRAPHICS, preserveParams } from './mobile.js'
import { RatioSteps } from './gfx.js'
import { Match, MODES, TEAMS, homeStars, clock } from './match.js'
import { Fx } from './fx.js'
import { Ahead } from './ahead.js'
import { inTime } from './slices.js'
import { MAPS, applyMap, mapFromLocation, savedMap, resolveMap } from './maps.js'
import { nebula, nebulaPieces } from './nebula.js'
import { savedName } from './net.js'
import { wireFeedback, setFeedbackVisible } from './feedback.js'

let renderer
try {
  renderer = new THREE.WebGLRenderer({ antialias: true })
} catch (err) {
  wireMenu()
  const el = document.getElementById('menuerr')
  if (el) el.textContent = `WebGL is unavailable in this browser (${err.message}).`
  throw err
}
const fullRatio = () => Math.min(devicePixelRatio, IS_MOBILE ? MOBILE_GRAPHICS.dprCap : 2)
renderer.setPixelRatio(fullRatio())
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
document.body.appendChild(renderer.domElement)
renderer.domElement.addEventListener('webglcontextlost', e => {
  e.preventDefault()
  const b = document.getElementById('banner')
  if (b) { b.textContent = 'GRAPHICS CONTEXT LOST — restoring…'; b.classList.add('on') }
})
renderer.domElement.addEventListener('webglcontextrestored', () => {
  const b = document.getElementById('banner')
  if (b) b.classList.remove('on')
  location.reload()
})

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x05070c)
scene.fog = new THREE.Fog(0x070c15, 90, 420) // depth cue — hard to judge range with none

const camera = new THREE.PerspectiveCamera(CFG.fov, innerWidth / innerHeight, 0.1, 5000)

// ?room=CODE joins a match BEFORE anything is built, because the room decides
// the seed and the seed decides the arena. With no room, or a room that could
// not be reached, this is the landing: the arena is only its backdrop, and
// nobody plays in it (the dev tools in tools/ drive it through BR).
wireMenu()
wireFeedback(savedName())
// `let`: the in-game menu can switch rooms in place (switchRoom, below).
let net = await joinFromLocation()

// Off a room, the backdrop's seed, map and mode come from the URL (?seed=,
// ?map=, ?mode=), which is how the dev tools pick an arena; a room's come
// from the server. A room's host can change its game and map (lobby.js
// wireRoom), so all three are `let`: setArena below swaps them.
let mapKey = applyMap(net ? net.map : (mapFromLocation() ?? savedMap()))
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
// The camera IS the audio listener, so a shot arrives from the direction you
// have to turn. One call, not one a frame: sfx reads the camera's
// matrix itself (src/audio.js).
sfx.listen(camera)

// Takes over from the block figure if assets/player.glb exists; silent if not.
attachModel(player)



// --- light ------------------------------------------------------------------
// Most of the room's light comes from the two gates (see world.js). These fill
// in enough that a face you're about to land on is never pure black.
const hemi = new THREE.HemisphereLight(0x5b82ab, 0x131d2b, 1.15)
scene.add(hemi)

const key = new THREE.DirectionalLight(0xd2e4f7, 2.1)
key.position.set(110, 150, 80)
scene.add(key)

const rim = new THREE.DirectionalLight(0x4d86bd, 1.0)
rim.position.set(-130, -90, -100)
scene.add(rim)

// --- sky ----------------------------------------------------------------------
// The rooms are lit by their gates and the three lights above. DEEP is open
// space (World._space): one hard sun that the key light becomes, the planet's
// warm bounce from below in place of the room's, a faint rim, black behind
// everything, and the fog pushed out to a slight dimming of the far end. The
// same lights either way, retuned: a map change never changes the light
// count, which would rebuild every lit shader (see the lamp below).
const roomBackground = scene.background
const nebulaSize = IS_MOBILE ? MOBILE_GRAPHICS.nebulaSize : undefined
function applySky({ sky: s, station, backdrop }, { scene, hemi, key, rim } = rig) {
  const air = station?.air
  // DEEP's nebula is baked once, on the first map that shows it, and kept
  // (src/nebula.js). TORUS shows it through its windows, under room lights.
  const outside = s?.nebula ?? backdrop
  // Dressed, DEEP and LATTICE have a sky of their own, painted when the rest of each is (src/quarry.js).
  const own = station && 'heaven' in station
  scene.background = own ? station.heaven ?? roomBackground : outside ? nebula(renderer, outside, nebulaSize) : roomBackground
  scene.fog.color.set(s ? 0x000000 : 0x070c15)
  scene.fog.near = s ? 140 : air?.near ?? 90
  scene.fog.far = s ? 700 : air?.far ?? 420
  // LATTICE bare has the dressed one's colours, and its nebula as faint (src/world.js COLD).
  scene.backgroundIntensity = s?.cold ? 0.42 : 1
  if (own) return lightOwn(s, { hemi, key, rim })
  hemi.color.set(s ? 0x3b5576 : air?.hemi ?? 0x5b82ab)
  hemi.groundColor.set(s ? 0x8a6040 : 0x131d2b)
  hemi.intensity = s ? 1.5 : 1.15
  key.color.set(s ? 0xfff0dc : air?.key ?? 0xd2e4f7)
  key.intensity = s ? 2.5 : 2.1
  if (s) key.position.copy(s.sun).multiplyScalar(200)
  else key.position.set(110, 150, 80)
  // The rim comes off the nebula on DEEP, so the rock's edges facing it pick up its rose.
  rim.color.set(s ? 0x9a6ad0 : air?.rim ?? 0x4d86bd)
  rim.intensity = s ? 0.9 : air?.rimLight ?? 1.0
  if (s) rim.position.copy(s.nebula).multiplyScalar(200)
  else rim.position.set(-130, -90, -100)
  if (!s?.cold) return
  hemi.color.set(0x33406e); hemi.groundColor.set(0x24449a); hemi.intensity = 0.8
  key.color.set(0xdcecff); rim.color.set(0x8a4cff)
}
// Dressed, DEEP and LATTICE are colder and far darker, and a body in them is lit by the same
// three things as its rock (src/quarry.js), only not left as black as rock is:
// a hard white sun, the nebula's violet for a rim, the planet's blue from below.
function lightOwn(s, { hemi, key, rim }) {
  hemi.color.set(0x33406e); hemi.groundColor.set(0x24449a); hemi.intensity = 1.3
  key.color.set(0xdcecff); key.intensity = 2.7
  key.position.copy(s.sun).multiplyScalar(200)
  rim.color.set(0x8a4cff); rim.intensity = 1.5
  rim.position.copy(s.nebula).multiplyScalar(200)
}
const rig = { scene, hemi, key, rim }
applySky(world)

// Travels with the body so you never lose yourself against a dark face.
// In the scene, not on the body (2026-11-17): the body is hidden while you are
// dead, a hidden light changes the room's light count, and that rebuilds every
// lit shader in the room, twice a death. It follows the body and goes dark.
const lamp = new THREE.PointLight(0xdce8ff, 12, 20, 2)
const LAMP_AT = new THREE.Vector3(0, 1.2, 1.4)
scene.add(lamp)

// Cold separation rim light & soft contact shadow under the feet (formerly
// world.js _bodyRig's separate rAF loop). Always visible in the scene; rim
// modulates intensity rather than .visible so the light count never changes.
const rimLamp = new THREE.PointLight(0x5fd5ff, 0, 13, 2)
scene.add(rimLamp)
const contactShadow = new THREE.Mesh(
  new THREE.CircleGeometry(1.15, 20),
  new THREE.MeshBasicMaterial({
    color: 0x000000,
    opacity: 0.62,
    alphaMap: contactTexture(),
    transparent: true,
    depthWrite: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  })
)
contactShadow.visible = false
scene.add(contactShadow)
if (world.station) { // here, once every light is in the scene
  await inTime(world.station.bake(renderer, arenaObjects))
  renderer.setRenderTarget(null)
}
// Where the next arena is built (src/ahead.js): the same lights, for the light
// count is part of every program, and the two you carry are dark.
const stage = { scene: new THREE.Scene(), hemi: hemi.clone(), key: key.clone(), rim: rim.clone() }
stage.scene.fog = scene.fog.clone()
stage.scene.add(stage.hemi, stage.key, stage.rim, ...[lamp, rimLamp].map(l => { const c = l.clone(); c.intensity = 0; return c }))
const _rimBeyond = new THREE.Vector3()
const _Z = new THREE.Vector3(0, 0, 1)

function followLamp() {
  const vis = player.mesh.visible
  lamp.position.copy(LAMP_AT).applyQuaternion(player.mesh.quaternion).add(player.mesh.position)
  // On polished plate these two were a pool of blue light round your feet, and on LATTICE's bare plate too.
  const faint = world.station || world.sky?.cold
  lamp.intensity = vis ? (faint ? 2.5 : 12) : 0
  _rimBeyond.copy(player.pos).sub(camera.position)
  const hasRim = vis && _rimBeyond.lengthSq() > 1e-6
  rimLamp.intensity = hasRim ? (faint ? 0.7 : 32) : 0
  if (hasRim) {
    _rimBeyond.normalize()
    rimLamp.position.copy(player.pos).addScaledVector(_rimBeyond, 2.2).addScaledVector(player.normal, 1.3)
  }
  contactShadow.visible = vis && player.grounded
  if (contactShadow.visible) {
    contactShadow.position.copy(player.pos).addScaledVector(player.normal, -(CFG.playerRadius - 0.04))
    contactShadow.quaternion.setFromUnitVectors(_Z, player.normal)
  }
}

// --- your own death ------------------------------------------------------------
// You see your own corpse go, same as anyone else's: thrown away from whatever
// killed you, while the body itself is hidden until the respawn.
let wasDown = false
let lost = false // this death was drifting out of DEEP's field (checkLost)
const _away = new THREE.Vector3()
function updateOwnDeath() {
  const down = combat.down
  if (down && !wasDown) downTitle.textContent = lost ? 'LOST' : 'DOWN'
  if (!down) lost = false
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
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
})()
// Two of them, one each side of the body on the screen. A or D burns the one
// on the far side from the push, as it always has; W or S burns both
// (Charles, 2026-11-24: "the same as a or d but both sides are lit up"),
// since a flare above or below the body is hidden by it from behind. A
// diagonal burns both, the far side brighter.
const SELF = 1
camera.layers.enable(SELF)
const plumes = [-1, 1].map(side => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: plumeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }))
  s.visible = false
  s.layers.set(SELF)
  scene.add(s)
  return { s, side, level: 0 }
})
const _plR = new THREE.Vector3(), _plU = new THREE.Vector3()
function updatePlume(dt) {
  const on = player.mode === 'flying' && player.thrusting > 0
  const m = camera.matrixWorld.elements // columns are the basis: the screen's right, then its up
  _plR.set(m[0], m[1], m[2]).normalize()
  _plU.set(m[4], m[5], m[6]).normalize()
  const across = on ? player.thrustDir.dot(_plR) : 0, upDown = on ? Math.abs(player.thrustDir.dot(_plU)) : 0
  for (const p of plumes) {
    // The left flare (side -1) burns for a push right, the right one for a push left.
    const want = Math.min(1, Math.max(0, -p.side * across) + upDown)
    p.level += (want - p.level) * (1 - Math.exp(-(want > p.level ? 30 : 12) * dt))
    p.s.visible = p.level > 0.02
    if (!p.s.visible) continue
    p.s.position.copy(player.pos).addScaledVector(_plR, 0.9 * p.side)
    p.s.material.opacity = p.level * (0.75 + 0.25 * Math.random())
    p.s.scale.setScalar(0.9 + 0.5 * p.level + 0.15 * Math.random())
  }
}

// --- no jump marker --------------------------------------------------------
// There used to be a ring painted on the rock you were pointed at and a line
// out to it. Both went (2026-10-06) for a fixed crosshair in the middle of the
// screen that a jump and a shot both go to — see resolveAim.

// --- bloom ------------------------------------------------------------------
// Neon without bloom is just flat bright paint. Loaded dynamically so a CDN
// hiccup costs the glow, not the game.
let composer = null
let bloomPass = null
try {
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
  ])
  const pr = renderer.getPixelRatio()
  const rt = new THREE.WebGLRenderTarget(Math.max(1, innerWidth * pr), Math.max(1, innerHeight * pr), {
    type: THREE.HalfFloatType,
    samples: IS_MOBILE ? MOBILE_GRAPHICS.bloomSamples : 4,
  })
  composer = new EffectComposer(renderer, rt)
  composer.addPass(new RenderPass(scene, camera))
  // Threshold 0.82 over linear luminance, the pre-HDR build's: neon at its own
  // colour (cyan ~0.57, amber ~0.48) stays crisp and unbloomed; only what burns
  // hotter (tracers, lasers, the sun) blooms. Overdriving the neon past it
  // washed LATTICE white. Capped to 1x CSS res so 2x Retina displays skip ~75%
  // of the Gaussian blur fill-rate.
  bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.65, 0.82)
  // As three has it each blur ends where it is still at 0.6 of its height, so what is small and bright, a glint on a gun, had a
  // square of light round it. These come down to next to nothing at their ends: the same taps, and round.
  for (const { uniforms: { gaussianCoefficients: g } } of bloomPass.separableBlurMaterials) { const n = g.value.length; g.value = g.value.map((_, i) => Math.exp(-0.5 * (i / n * 2.4) ** 2)) } // the shader divides by their sum
  composer.addPass(bloomPass)
  composer.addPass(new OutputPass())
  composer.setSize(innerWidth, innerHeight)
  bloomPass.setSize(innerWidth, innerHeight)
} catch (err) {
  console.warn('bloom unavailable, rendering direct:', err.message)
}

// --- wiring -----------------------------------------------------------------
const reticle = document.getElementById('reticle')
const hitMark = document.getElementById('hitmark')
const tunePanel = document.getElementById('tune')
const thrustWrap = document.getElementById('thrustwrap')
const thrustBar = document.getElementById('thrustbar')
const thrustFill = document.getElementById('thrustfill')
const weapWrap = document.getElementById('weapwrap')
const weapSlots = [...document.querySelectorAll('#weapslots > button')]
const heatBar = document.getElementById('heatbar')
const heatFill = document.getElementById('heatfill')
const hpBar = document.getElementById('hpbar')
const hpFill = document.getElementById('hpfill')
const hpGhost = document.getElementById('hpghost')
const hpNum = document.getElementById('hpnum')
const hurt = document.getElementById('hurt')
const downPanel = document.getElementById('down')
const downTitle = downPanel.querySelector('b')
const wedges = [...document.querySelectorAll('#threats svg')]

let aim = null
let tuneOpen = false

const input = new Input(renderer.domElement)
input.onJump = () => {
  if (!inGame() || combat.down || aim?.ownWall) return
  player.requestJump(aim)
}
// Two guns, and Combat owns which one is out. main.js only forwards the key.
input.onWeapon = i => { if (inGame() && !combat.down) combat.selectWeapon(i) }
input.onCycleWeapon = d => { if (inGame() && !combat.down) combat.cycleWeapon(d) }
// The tuner is a dev tool: T opens it only with ?tune in the URL, and never
// inside a live remote multiplayer room (localhost/dev stays open for testing).
const isLocalDev = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
const tuneKey = new URLSearchParams(location.search).has('tune') && (isLocalDev || !net)
input.onToggleTune = () => {
  if (!tuneKey || !started) return
  tuneOpen = !tuneOpen
  tunePanel.style.display = tuneOpen ? 'block' : 'none'
  // Pointer lock owns the mouse, so the panel is unreachable while it's on.
  // Hand the cursor back for as long as the panel is up.
  input.suppressGate = tuneOpen
  if (!IS_MOBILE) {
    if (tuneOpen) document.exitPointerLock()
    else Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => {})
  }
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
// body, off the frame, a moment after the last one lands. compile and not
// compileAsync, which is the same call and then a poll for a promise nobody
// here waits on: a body gone before its programs were ready (the host taking a
// bot out) threw in that poll (2026-12-16).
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
  renderer.compile(obj, camera, target)
  renderer.setRenderTarget(was)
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
/**
 * Give every StandardMaterial on `p` (suit AND loaded PBR guns) the arena's
 * reflection cube map, keeping walls un-envMapped for speed. Also tag the
 * local player's subtree onto SELF once so hideSelf() never traverses per frame.
 */
function dressBodyEnv(p) {
  if (!p?.mesh || p.disposed) return
  // A dressed map (high look) has a reflection for each stretch of the room, and
  // the suit wears it too (model.js armShine).
  const st = world.station
  p.envNow = st ? st.envAt(p.pos) : world.envMap
  if (p === player) tagSelf()
  if (world.shade) { p.light ??= new BodyLight(); ownSuit(p) } // kept: its suit's programs hold on to it
  wearEnv(p.mesh, p.envNow, !!st, world.shade ? p.light : null)
}
/** `light`: DEEP's or LATTICE's (shade.js), whose guns these then are. */
function wearEnv(mesh, env, st, light = null) {
  if (light) light.guns.length = 0
  mesh.traverse(o => {
    if (!o.material) return
    for (const m of [o.material].flat()) {
      if (m.isMeshStandardMaterial && m.envMap !== env) {
        m.envMap = env
        m.envMapIntensity = 0.9
        m.needsUpdate = true
      }
      if (m.isMeshStandardMaterial) light ? dim(m, light) : undim(m)
      if (m.isMeshBasicMaterial && m.map && o.isSkinnedMesh) armShine(m, st ? env : null, light)
    }
  })
}
/** A pilot whose model never came (model.js attachModel): blocks, of three's own material, so all of it is dimmed as a gun is. */
function dimBlocks(p) {
  p.light = new BodyLight()
  p.mesh.traverse(o => { for (const m of [o.material ?? []].flat()) if (m.isMeshStandardMaterial) dim(m, p.light) })
}
const allBodies = () => [player, ...(match ? [...match.avatars.values(), ...match.bots.values()].map(o => o.player) : [])]
bodyReady.add(p => { dressBodyEnv(p); warmUp(p) })
if (player.gunsDone) { dressBodyEnv(player); warmUp(player) } // dressed before this was listening
combat.fx = fx

// Combat owns the health pool but not the body: it asks for a respawn and
// main.js is the only thing that moves the player. In a room the match picks
// the rock; nothing asks before the loop runs, so `match` exists by then.
combat.onRespawn = () => { applyClass(); applySide(); player.spawn(match ? match.spawnStar(net.you) : startStar()); resetCamera(); flashSide() }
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
// The HUD lights the held slot every frame (updateVitals). This fills in the
// two names, which only change with the class, and flashes the strip on the
// swap itself: a highlight moving one slot over is not something you notice
// while someone is shooting at you, a flash is.
let weapFlash = 0 // up here, not with hitFlash: setClass below fires onWeapon at boot
combat.onWeapon = w => {
  weapFlash = 0.35
  player.setWeapon(w.name)
  combat.weapons.forEach((g, i) => {
    weapSlots[i].querySelector('b').textContent = g.name
    weapSlots[i].setAttribute('aria-label', g.name)
  })
}

// --- in, or not ---------------------------------------------------------------
// Nothing runs against you until you are in. Three states, read off the
// pointer lock every frame (the loop, below):
//
//   BACKDROP — never been in. The arena renders, but Combat is handed no
//              player (no aim, no health), your body stands on its rock with
//              a camera circling it, and the room is not sent it at all, so
//              nobody can see it or shoot it.
//   IN       — locked, or the tuner is up. The first frame of it is a spawn
//              like any other (deploy): a fresh rock, the class you picked.
//   MENU     — been in, ESC'd back out. A room cannot pause for one person;
//              it carries on, and the menu says so in red.
//
// A test with no pointer lock gets IN by setting BR.input.locked = true, which
// is also what input.held() reads.
let started = false
let intermissionMenu = false // ESC menu opened during an intermission pause
let awaitLock = false        // new round started after intermission without the lock; one click locks back in
// A dropped room has no round to be between: its last word was "over" forever.
const roundOver = () => !!net?.open && !!net.round?.over
const isIn = () => input.locked || input.suppressGate
const inGame = () => started && isIn() && !roundOver()
if (net) document.body.classList.add('room')

// Your class (2026-10-23). A pick — the loadout, the death screen, or C in the
// game — is for your NEXT LIFE: it lands at the next spawn (applyClass, from
// every one of them: going in, a death, a new round) and never mid-life, so
// nobody swaps mains in the middle of a fight. The pick also goes to the
// server ({ t: 'cls' }), which keeps it on the roster for everyone's
// scoreboard.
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
  player.passive = passiveOf(combat.cls)
  drawClassNote()
}
combat.setClass(wantClass)
player.passive = passiveOf(combat.cls)
// C cycles, through the loadout's own pick so every place that shows the
// class agrees. Dead counts: the death screen is the obvious moment.
const CLASS_KEYS = Object.keys(CLASSES)
const nextClass = k => CLASS_KEYS[(CLASS_KEYS.indexOf(k) + 1) % CLASS_KEYS.length]
input.onClass = () => { if (inGame()) loadout.pick(nextClass(wantClass)) }
const nextCls = document.getElementById('nextcls')
const downPill = [...document.querySelectorAll('#downcls button')]
const downHint = document.getElementById('downhint')
/** "MARKSMAN next life" beside the guns, and the death screen's pill. */
function drawClassNote() {
  const cls = started && wantClass !== combat.cls ? CLASSES[wantClass].label : null
  const side = wantSide != null ? TEAMS[wantSide].name : null
  nextCls.hidden = !cls && !side
  nextCls.textContent = `${[cls, side].filter(Boolean).join(' · ')} next life`
  for (const i of downPill) {
    i.classList.toggle('on', i.dataset.k === wantClass)
    i.setAttribute('aria-pressed', i.dataset.k === wantClass)
  }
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
// The pills are the touch way to pick (touch.js); with a mouse they are the same C.
if (!IS_MOBILE) for (const b of downPill) b.addEventListener('click', () => { if (inGame()) loadout.pick(b.dataset.k) })
/** Everywhere your side shows: the chip, the loadout, the next-life note. */
function drawSide() {
  document.body.classList.toggle('teamroom', teamRoom())
  if (!teamRoom()) wantSide = null // the host made it a deathmatch
  if (match) { match.wantSide = wantSide; match._drawLobby() }
  const t = wantSide ?? net?.teamOf(net.you)
  for (const b of loSide) {
    b.classList.toggle('on', +b.dataset.t === t)
    b.setAttribute('aria-pressed', +b.dataset.t === t)
  }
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
  roomUi?.draw() // START is BACK TO THE FIGHT now
  combat.onRespawn()
  combat.revive()
  if (roundOver()) enterPause()
}

// Your side in team mode, else null. Off a room (the dev tools' Team) it is
// CYAN.
const myTeam = () => modeKey !== 'team' ? null : net?.teamOf(net.you) ?? 0
// Where you come back outside a match's own pick (match.spawnStar): any rock,
// or in team mode one round your own gate.
function startStar() {
  if (world.devStone) return world.devStone // ?stone: you start on it
  const t = myTeam()
  if (t == null) return world.randomStar()
  const home = homeStars(world, t)
  return home[(world.play() * home.length) | 0]
}

buildTuner()
player.spawn(startStar(), { centred: true }) // the start screen's: middle of the face

/**
 * Freeze local controls & overlays when the round ends for the vote pause. The
 * pointer lock is KEPT (2026-12-16): Chrome only gives one back within a few
 * seconds of a click, so letting go here meant a click to get into every next
 * round, with the bots already shooting.
 */
function enterPause() {
  intermissionMenu = false
  awaitLock = false
  touch?.onResetControls?.()
  input.reset()
  aim = null
  sfx.thrust(0)
  adsT = 0
  zoom.ads = 0
  hideSelf(false)
  if (camera.fov !== CFG.fov) { camera.fov = CFG.fov; camera.updateProjectionMatrix() }
  for (const m of bodyMaterials()) {
    const was = m.userData.bodyFade
    m.opacity = was.opacity
    m.transparent = was.transparent
    m.depthWrite = was.depthWrite
  }
  bodyFade = 1
  hurtLevel = 0
  hurt.style.opacity = 0
  downPanel.classList.remove('on')
  for (const p of plumes) { p.level = 0; p.s.visible = false }
}

const intermissionUi = {
  head: document.getElementById('imhead'),
  sub: document.getElementById('imsub'),
  board: document.getElementById('imboard'),
  vlab: document.getElementById('imvlab'),
  timer: document.getElementById('imtimer'),
  maps: document.getElementById('immaps'),
  status: document.getElementById('imstatus'),
  skip: document.getElementById('imskip'),
}

// The next round's arena, on its way (src/ahead.js), or null.
let ahead = null
const aheadKit = {
  renderer, stage: stage.scene, fx, free: disposeArena,
  *sky(w) {
    const outside = w.sky?.nebula ?? w.backdrop
    if (outside && !(w.station && 'heaven' in w.station)) yield* nebulaPieces(renderer, outside, nebulaSize)
    applySky(w, stage)
  },
  target: () => composer?.readBuffer ?? null,
  bodies: () => allBodies().filter(p => p.gunsDone && !p.disposed),
  dress: (mesh, w) => wearEnv(mesh, w.envMap, !!w.station, w.shade ? new BodyLight() : null),
}
function dropAhead() {
  ahead?.dispose()
  ahead = null
}
/** Start on an arena, unless it is begun. */
function prepare({ map, seed }) {
  map = resolveMap(map)
  if (ahead?.map === map && ahead.seed === seed) return
  dropAhead()
  ahead = new Ahead(aheadKit, map, seed)
}
/** A frame's worth of it. A piece that throws loses only the head start: the round builds its own. */
function stepAhead() {
  try { ahead.step(8) } catch (err) {
    console.warn('[ahead]', err)
    const bad = ahead
    ahead = null
    try { bad.dispose() } catch {}
  }
}

/** The match for the room this page is in now. */
const makeMatch = () => new Match({
  net, world, scene, combat, player,
  ui: {
    feed: document.getElementById('feed'),
    board: document.getElementById('board'),
    banner: document.getElementById('banner'),
    intermission: intermissionUi,
    // The whole start screen, not the setup panel: the room's rows move
    // between it and the in-game menu (lobby.js layoutRoom).
    lobby: document.getElementById('gate'),
    status: document.getElementById('roomstat'),
    onHit: killed => flashHit(killed),
    respawn: () => { combat.onRespawn(); combat.revive() },
    arena: (respawn = true) => setArena(net.map, net.seed, net.mode, respawn),
    prepare: next => { if (next.seed !== world.seed) prepare(next) }, // else it is the one we are in
    onRoundOver: () => { if (started) enterPause() },
    onRoundStart: () => {
      const mapLabel = MAPS[resolveMap(net.map)].label
      const modeLabel = MODES[net.mode]?.label ?? ''
      document.getElementById('diround').textContent = mapLabel
      document.getElementById('dimap').textContent = modeLabel
      // Lock still held: straight into play. Gone (ESC in the break): out of
      // the round, and nothing can hurt you, until you take it back. The
      // drop-in prompt asks for that click, unless you are in the menu: that
      // stays, with its RESUME, rather than change under your hand.
      match.away = started && !isIn()
      awaitLock = match.away && !intermissionMenu
      intermissionMenu = false
      input.dropMouse()
    },
    onDisconnect: () => {
      dropAhead()
      intermissionMenu = false
      awaitLock = false
      if (document.pointerLockElement) document.exitPointerLock()
      touch?.exit?.()
      input.reset()
      document.body.classList.remove('intermission', 'dropin')
    },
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
    const id = e.target.closest('button.can')?.dataset.id
    if (!id) return
    if (id === net.you) chooseSide(1 - (wantSide ?? net.teamOf(net.you) ?? 0))
    else net.send({ t: 'side', id })
  }
  who.addEventListener('click', chip)
  for (const t of ['roster', 'settings', 'round']) net.on(t, drawSide)
  roomUi = wireRoom(() => net, () => {
    if (!net.started && net.isHost) net.send({ t: 'start' })
    if (started) enter()
    else loadout.show()
  })
  drawSide()
  ingameUi = wireInGame({
    onResume: () => {
      if (switching) return
      if (roundOver()) intermissionMenu = false
      enter() // in the break too: with the lock back, the next round needs no click
    },
    onSwitch: code => switchRoom(code),
    onCreate: () => switchRoom(newRoomCode()),
  })
  document.getElementById('immenu').addEventListener('click', () => { if (roundOver()) intermissionMenu = true })
  // The ESC that frees a locked pointer is the browser's and need not reach the
  // page, so in the break it is losing the lock that opens the menu.
  let unlockedAt = 0
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement || !started || !roundOver()) return
    intermissionMenu = true
    unlockedAt = performance.now()
  })
  const dropBtn = document.getElementById('dropin')
  dropBtn.addEventListener('click', () => { if (!switching) enter() })
  addEventListener('keydown', e => {
    if (e.code !== 'Escape' || e.repeat || document.querySelector('dialog[open]')) return
    if (started && roundOver()) {
      // Where the page does get that ESC, the lock above has already answered it.
      if (!document.pointerLockElement && performance.now() - unlockedAt > 100) intermissionMenu = !intermissionMenu
    } else if (awaitLock) awaitLock = false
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
  dropAhead()
  net.close()
  net = next
  match = null
  started = false
  intermissionMenu = false
  awaitLock = false
  document.body.classList.remove('started', 'intermission', 'dropin')
  layoutRoom(false)
  const u = new URL(location.href)
  u.search = ''
  u.searchParams.set('room', net.code)
  preserveParams(u)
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
  touch?.onResetControls?.()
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
 * The new one may have been built already, off screen in the break (prepare); if
 * it was only begun, the rest is done here, and if it was not, all of it.
 *
 * The old world's GPU side is freed (disposeArena): every World paints its own
 * textures, so nothing of it is reused, but the free is still checked against
 * what the scene holds afterwards, which is what keeps a shared asset safe if
 * one is ever added.
 */
function setArena(map, seed, mode, respawn = true) {
  const old = arenaObjects, oldEnv = world.envMap, oldStation = world.station, oldShade = world.shade
  const retiring = env => env === oldEnv || oldStation?.envs.has(env)
  prepare({ map, seed })
  const next = ahead
  ahead = null
  next.finish()
  for (const o of old) scene.remove(o)
  mapKey = applyMap(map)
  modeKey = modePref.resolve(mode)
  world = next.world
  arenaObjects = next.enter(scene)
  applySky(world)
  // Swap retiring arena envMap on any live bodies/corpses before disposing it.
  for (const p of allBodies()) p.mesh.traverse(o => {
    for (const m of [o.material ?? []].flat()) {
      if (m.envMap && retiring(m.envMap)) m.envMap = world.envMap
      undim(m)
    }
  })
  fx.swapEnv(retiring, world.envMap)
  disposeArena(old)
  oldStation?.dispose()
  world.play = mulberry32(randomSeed())
  player.world = combat.world = fx.world = BR.world = world
  if (world.station || oldStation || world.shade || oldShade) for (const p of allBodies()) {
    if (p.gunsDone) { dressBodyEnv(p); warmUp(p) }
    else if (p.light && p.model) dressBodyEnv(p)
    else p.light = null // the blocks (dimBlocks), or not up yet
  }
  applyRatio()
  BR.modeKey = modeKey
  match?.setWorld(world, respawn) // none mid-switchRoom: the next room's Match is built after
  // Out of the old arena. In the game the round's respawn follows at once
  // (match._round); in the lobby this is the backdrop's new rock.
  if (respawn) {
    player.spawn(startStar(), { centred: !started })
    resetCamera()
  }
  aim = null
}
camera.position.copy(player.pos).addScaledVector(player.aimDir, -CFG.camDist)

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer?.setSize(innerWidth, innerHeight)
  bloomPass?.setSize(innerWidth, innerHeight)
  viewShift = null // the offset is in pixels of the old size: showMenu redoes it
})

// Too much for this machine (gfx.js RatioSteps): fewer pixels, on the dressed
// maps, which ask for more. The ratio found is kept, for the next time one is up.
const ratioSteps = new RatioSteps(fullRatio())
function applyRatio() {
  const r = world.station ? Math.min(ratioSteps.ratio, fullRatio()) : fullRatio()
  if (r === renderer.getPixelRatio()) return
  renderer.setPixelRatio(r)
  composer?.setPixelRatio(r)
  bloomPass?.setSize(innerWidth, innerHeight)
}

// Dev handle: exposed on localhost/solo so tests and local console debugging
// work unchanged, but kept off globalThis in live public multiplayer rooms.
const BR = {
  player, world, camera, scene, renderer, input, CFG, CYAN, AMBER,
  combat, net, match, modeKey, startStar, fx,
  composer: () => composer,
  started: () => started,
  wantClass: () => wantClass,
  aimNow: () => aim,
  bodyFade: () => bodyFade,
  dt: () => lastDt,
  ahead: () => ahead,
  onFrame: null, // set to fn(dt) to sample at the real frame rate
  preRender: null, // set to fn(dt) to move things after the sim and before the draw (tools/trailer's camera)
}
if (isLocalDev || !net) globalThis.BR = BR

// Mobile touch/gyro controller: dynamically imported ONLY on coarse-pointer
// mobile devices (or ?mobile). Desktop browsers never load src/touch.js.
let touch = null
if (IS_MOBILE) {
  const { installTouch } = await import('./touch.js')
  touch = installTouch({
    input,
    canvas: renderer.domElement,
    reticle,
    weapSlots,
    downPill,
    downHint,
    board: document.getElementById('board'),
    onSelectClass: k => loadout.pick(k),
    onOpenMenu: () => { if (roundOver()) intermissionMenu = true },
    onToggleTune: () => input.onToggleTune(),
    hasTune: tuneKey,
    roundOver,
    isInGame: inGame,
    isDown: () => combat.down,
  })
  setEnterHandler(() => touch.enter())
  BR.touch = touch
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
  // Clamped above so an alt-tab can't teleport you, and below because the
  // first frame's timestamp can come before the `last` taken when this file
  // ran: a negative step eased the pose the wrong way (a tuck past 1, the gun
  // below low ready) on the start screen's first frame.
  const gap = now - last
  const dt = Math.max(0, Math.min(0.05, gap / 1000))
  last = now
  lastDt = dt

  const nowIn = isIn() && !switching
  if (nowIn && !started) deploy()
  const paused = started && roundOver()
  setFeedbackVisible(!nowIn || paused)
  if (paused) {
    document.body.classList.remove('dropin')
    document.body.classList.toggle('intermission', !intermissionMenu)
    showMenu(intermissionMenu)
    pauseLoop(dt)
  } else {
    document.body.classList.remove('intermission')
    if (nowIn) {
      awaitLock = false
      if (match) match.away = false
    }
    const drop = started && awaitLock && !nowIn
    document.body.classList.toggle('dropin', drop)
    showMenu(!nowIn && !drop)
    if (!started) backdrop(dt)
    else play(dt) // in or in the menu: a room does not stop for you
  }
  updateClock() // the HUD's and the in-game menu's, whichever is up

  if (world.station && ratioSteps.frame(gap, started && nowIn && !paused)) applyRatio()
  followLamp()
  // Dressed maps: each body wears the reflection of the stretch it is in.
  const { shade } = world
  if (world.station || shade) for (const p of allBodies()) {
    if (world.station && p.envNow && p.envNow !== world.station.envAt(p.pos)) dressBodyEnv(p)
    if (shade && !p.light) { if (p.model) dressBodyEnv(p); else if (p.mesh.userData.pose?.visible) dimBlocks(p) } // its guns may be a while: bodyReady does it again
    if (shade && p.light) shade.fall(p.light, p.pos, p.orient, p.mesh.visible, dt)
  }
  // And on DEEP and LATTICE, the sun that gets to it, on the dead as on the living.
  if (shade) for (const c of fx.corpses) if (c.light) shade.fall(c.light, c.mesh.position, c.mesh.quaternion, true, dt)
  BR.preRender?.(dt)
  world.station?.update(dt, camera, scene.fog, renderer.domElement.height, lamp)
  world.carry?.(lamp)
  hideUnseenTags()
  if (composer) composer.render()
  else renderer.render(scene, camera)

  if (ahead) stepAhead()
  BR.onFrame?.(dt) // dev hook: sample feel metrics at the real frame rate
})

// --- tags only for what you can see -------------------------------------------
// A name tag is drawn ABOVE the head on screen (avatar.js nameTag) at the
// head's depth, so a body tucked behind the top of a wall had its tag floating
// in the clear air over it: depth-tested, and still a wallhack (2026-11-23,
// on LANE's walls). The glow's upper half did the same on a smaller scale. So,
// last thing before the draw, once the camera is where it will render from: a
// tag or a glow shows only while the camera has a straight line to the head or
// to the body's centre. Teammates' too: what you see of anyone is what the
// camera sees.
const _tagUp = new THREE.Vector3()
const _tagAt = new THREE.Vector3()
const _tagTo = new THREE.Vector3()
function hideUnseenTags() {
  if (!match) return
  for (const bodies of [match.avatars, match.bots]) {
    for (const o of bodies.values()) {
      if (!o.tag?.visible && !o.halo?.visible) continue
      const p = o.player
      _tagUp.set(0, 1, 0).applyQuaternion(p.orient)
      if (inSight(p.pos) || inSight(_tagAt.copy(p.pos).addScaledVector(_tagUp, 0.75))) continue
      if (o.tag) o.tag.visible = false
      if (o.halo) o.halo.visible = false
    }
  }
}
function inSight(at) {
  _tagTo.copy(at).sub(camera.position)
  const L = _tagTo.length()
  return L < 0.5 || !world.sweep(camera.position, _tagTo.divideScalar(L), L - 0.4)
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
  for (const g of geos) if (!keepG.has(g) && !g.userData?.shared) g.dispose()
  for (const m of mats) if (!keepM.has(m) && !m.userData?.shared) m.dispose()
  for (const t of texs) if (!keepT.has(t) && !t.userData?.shared) t.dispose()
  for (const r of objects) r.traverse(o => { if (o.isInstancedMesh) o.dispose() }) // its matrices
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
function orbitCamera(dt) {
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

function backdrop(dt) {
  player.update(dt, NO_INPUT)
  combat.update(dt) // no player: rounds fly, nothing aims, nothing hurts
  match?.update(dt)
  fx.update(dt)
  orbitCamera(dt)
  sfx.tick()
}

function pauseLoop(dt) {
  combat.update(dt) // no player: in-flight beams/bolts fade cleanly, no health/respawn
  match?.update(dt)
  fx.update(dt)
  orbitCamera(dt)
  sfx.tick()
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

// A click is input.pulledAt until a round leaves for it, so one shorter than a
// frame still fires, and one made in a cooldown is remembered (2026-12-16): if
// the gun is ready within PULL_BUFFER of the click it fires then, and one still
// held fires whenever the gun is ready; let go earlier than that, it is gone. A
// lockout or being down drops it, and a swap or a respawn takes it, so it never
// fires a new gun or in a new life. Holding the button is the other way to fire,
// on every gun but the semi-auto.
const PULL_BUFFER = 0.2 // s
let heldGun = 0, heldLife = 0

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
  sfx.tick() // listener tracks this frame's solved camera, never last frame's
  aim = resolveAim()
  // No hit test here any more: fire() only says whether a round LEFT. An AR
  // round is still in the air for up to 0.7 s, so the hit flash is pushed back
  // to the impact, by the match (flashHit, via its ui.onHit).
  if (combat.weaponIndex !== heldGun || combat.lives !== heldLife) {
    heldGun = combat.weaponIndex; heldLife = combat.lives
    input.pulledAt = 0
  }
  const gun = combat.weapon
  // `last` is this frame's time, the one the cooldown has been stepped to.
  const early = !input.firing && gun.cooldown > 0 && (last - input.pulledAt) / 1000 + gun.cooldown > PULL_BUFFER
  if (early || combat.locked || combat.down) input.pulledAt = 0
  const wants = input.pulledAt || (input.firing && !gun.semi)
  if (wants && !combat.down && combat.fire(player)) input.pulledAt = 0
  match?.update(dt)
  fadeBody()
  updateOwnDeath()
  fx.update(dt)
  updatePlume(dt)
  updateReticle()
  touch?.sync()
  updateHud(dt)
  updateVitals(dt)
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
// every round, streak and spray BEHIND the ghost, which is precisely what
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
let selfHidden = false
function tagSelf() {
  player.mesh.traverse(o => { if (!o.isLight && o !== player.mesh) o.layers.set(SELF) })
}
tagSelf()
function hideSelf(hidden) {
  if (hidden === selfHidden) return
  selfHidden = hidden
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
const _toBody = new THREE.Vector3()
const _gun = new THREE.Vector3()
const _eyeShot = new THREE.Vector3()
const _drawFrom = new THREE.Vector3()
const _aimOut = { point: new THREE.Vector3(), shot: null, shotBlocked: false, normal: null, blocked: false, open: false, ownWall: false, reason: undefined }
const _toward = new THREE.Vector3()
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

  // A body is a 1.1 m sphere round something much smaller, and the ray stops at
  // the sphere's near face. A round flying from the body to THAT face crosses
  // the crosshair's line there and carries on at an angle, so it is off by up to
  // half a metre by the time it reaches the chest the crosshair is on (a point
  // blank blast did nothing at all). So over a body the round converges on the
  // ray's closest approach to the body's centre instead: it crosses the line
  // where the body is.
  const ray = combat.traceRay(_from, _fwd, combat.localId, _centre)
  combat.aimBody = !!ray.body
  combat.aimPoint = _aimPoint.copy(ray.point)
  if (ray.body) {
    const through = _toBody.copy(ray.body.player.pos).sub(_from).dot(_fwd)
    if (through > ray.dist) {
      // That is up to 1.1 m deeper than the face the ray stopped on, so a rock or
      // wall just behind a close body must not pull the round's end past itself.
      const behind = world.sweep(_from, _fwd, through)
      combat.aimPoint.copy(_from).addScaledVector(_fwd, behind ? _from.distanceTo(behind.point) : through)
    }
  }
  const dir = combat.shotDir(player)
  player.shotAim = dir === player.aimDir ? null : _gun.copy(dir)
  const stop = combat.trace(player, _shot)
  const want = combat.shotOrigin(player).distanceTo(_aimPoint)
  // The trace stops on a body's near face, up to 1.1 m short of the converged
  // point, so a close enemy reads as "blocked" by the very body under the
  // crosshair. Stopping on that body is the shot landing, not being stopped.
  const shotBlocked = (!!stop.surface && stop.surface.object === player.host) ||
    (stop.dist < want - 1.5 && !(ray.body && stop.body === ray.body))
  const shot = stop.point

  const hit = world.sweep(_from, _fwd, 2000, player.host)
  if (!hit) {
    _aimOut.point.copy(_from).addScaledVector(_fwd, 220)
    _aimOut.shot = shot; _aimOut.shotBlocked = shotBlocked; _aimOut.normal = null
    _aimOut.object = null; _aimOut.blocked = false; _aimOut.open = true; _aimOut.ownWall = false
    _aimOut.reason = undefined
    return _aimOut
  }
  _toward.copy(hit.point).sub(player.pos).normalize()
  const blocked = player.grounded && _toward.dot(player.normal) < -0.1
  let ownWall = !!player.host && hit.object.userData.stone === player.host
  if (!ownWall && player.grounded && player.host?.userData.walls?.length) {
    const first = world.sweep(player.pos, _toward, hit.point.distanceTo(player.pos), player.host)
    ownWall = !!first && first.object.userData.stone === player.host
  }
  _aimOut.point.copy(hit.point)
  _aimOut.normal = hit.normal
  _aimOut.object = hit.object
  _aimOut.shot = shot
  _aimOut.shotBlocked = shotBlocked
  _aimOut.blocked = blocked
  _aimOut.open = false
  _aimOut.ownWall = ownWall
  _aimOut.reason = blocked ? 'over the horizon — SPACE crawls you there' : undefined
  return _aimOut
}

// Held across frames rather than cloned per frame: aim.shot points AT this.
const _shot = new THREE.Vector3()

// The shotgun ring's last written radius: the style is only touched on change.
let reticleRing = 0

/**
 * The crosshair never moves, so all that is left is what it says.
 *   `blocked` — the round would stop short of what is under it (your own rock,
 *               mostly). The arms go grey and break.
 *   `jump`    — gripping a rock with another rock under the crosshair that a
 *               SPACE goes straight to: the centre dot lights. Over the horizon
 *               or open space, it stays dark.
 */
function updateReticle() {
  reticle.classList.toggle('jump', player.mode === 'attached' && !aim.blocked && !aim.open && !aim.ownWall)
  // DEEP: nothing under the crosshair but space, and no wall past it to stop
  // you. SPACE would still go; the dot says where.
  reticle.classList.toggle('void', world.open && player.mode === 'attached' && aim.open)
  reticle.classList.toggle('blocked', aim.shotBlocked)
  // The shotgun's circle is drawn at its cone's radius on screen: what is inside
  // it is where pellets go, at any zoom. (In third person the camera sits behind
  // the body, so the pattern is tighter than the circle up close.)
  const ring = !!combat.weapon.pellets
  reticle.classList.toggle('ring', ring)
  if (ring) {
    const r = Math.max(10, Math.round(Math.tan(CFG.shotgunSpread * Math.PI / 180) / Math.tan(camera.fov * Math.PI / 360) * innerHeight / 2 * CFG.shotgunRing))
    if (r !== reticleRing) { reticleRing = r; reticle.style.setProperty('--ring', r + 'px') }
  }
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

/**
 * Called by the match when one of your rounds lands (match.js, ui.onHit), not
 * off fire()'s return value, because with a travelling round the trigger and
 * the impact are different moments — and that gap is the AR's whole
 * character: at 150 m you watch the round go and find out 0.4 s later. A kill
 * gets its own class and a longer flash: "I hit it" and "it is dead" are two
 * results.
 */
let hitAnim = null
function flashHit(killed) {
  // A blast can kill one body and wound another, reported one after the other:
  // the wound must not downgrade the kill still showing, nor tick over its sound.
  if (!killed && hitFlash >= 0.18 - 1e-6 && reticle.classList.contains('killed')) return
  hitFlash = killed ? 0.18 : 0.1
  reticle.classList.add('hit')
  reticle.classList.toggle('killed', !!killed)
  hitMark.classList.toggle('kill', !!killed)
  // Restart via Web Animations API — zero synchronous layout reflow during firefights.
  hitAnim?.cancel()
  if (hitMark.animate) {
    hitAnim = hitMark.animate(
      killed
        ? [{ opacity: 1, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1.3)', offset: 0.25 }, { opacity: 0, transform: 'scale(1.5)' }]
        : [{ opacity: 1, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.3)' }],
      { duration: killed ? 500 : 220, easing: 'ease-out', fill: 'forwards' }
    )
  } else {
    hitMark.classList.remove('go', 'kill')
    void hitMark.offsetWidth
    hitMark.classList.add(killed ? 'kill' : 'go')
  }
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
const _camInvQ = new THREE.Quaternion()

/** Where the shot came from, as a bearing on a ring centred on the screen. */
function markThreat(fromWorld) {
  hurtLevel = 1
  if (!fromWorld) return

  // Camera space, then the horizontal bearing only: forward is up on the ring,
  // behind is down. Height is thrown away on purpose — pitch on a ring reads as
  // nothing, and in a room with no up it would read as worse than nothing.
  _camInvQ.copy(camera.quaternion).invert()
  _rel.copy(fromWorld).sub(player.pos).applyQuaternion(_camInvQ)
  const deg = Math.atan2(_rel.x, -_rel.z) * 180 / Math.PI

  // Reuse the wedge already pointing about the same way rather than stacking a
  // second one on top of it — two shooters on the same flank is one arrow.
  let slot = threats.findIndex(t => t.life > 0 && Math.abs(angleGap(t.deg, deg)) < 22)
  if (slot < 0) slot = (nextWedge = (nextWedge + 1) % threats.length)
  threats[slot].deg = deg
  threats[slot].life = 1
}

const angleGap = (a, b) => ((a - b + 540) % 360) - 180

const hudCache = {
  airborne: null, burning: null, held: -1,
  heat: -1, heatHot: null, heatLocked: null, swapOn: null,
  hp: -1, ghost: -1, hpText: -1, crit: null, warn: null, regen: null, down: null, hurt: -1,
}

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
  if (airborne !== hudCache.airborne) { hudCache.airborne = airborne; thrustWrap.hidden = !airborne }
  if (airborne) {
    const burning = player.thrusting > 0
    if (burning !== hudCache.burning) {
      hudCache.burning = burning
      thrustFill.style.transform = burning ? 'scaleX(1)' : 'scaleX(0)'
      thrustBar.classList.toggle('burning', burning)
    }
  }

  // Weapon and heat: dirty-checked + compositor-only scaleX() transforms.
  const w = combat.weapon
  if (combat.weaponIndex !== hudCache.held) {
    hudCache.held = combat.weaponIndex
    for (let i = 0; i < weapSlots.length; i++) {
      weapSlots[i].classList.toggle('held', i === combat.weaponIndex)
      weapSlots[i].setAttribute('aria-pressed', i === combat.weaponIndex)
    }
  }
  const heatQ = Math.round(Math.min(1, w.heat) * 1000) / 1000
  if (heatQ !== hudCache.heat) { hudCache.heat = heatQ; heatFill.style.transform = `scaleX(${heatQ})` }
  const heatHot = !w.locked && w.heat > 0.6
  if (heatHot !== hudCache.heatHot) { hudCache.heatHot = heatHot; heatBar.classList.toggle('hot', heatHot) }
  if (w.locked !== hudCache.heatLocked) {
    hudCache.heatLocked = w.locked
    heatBar.classList.toggle('locked', w.locked)
    weapWrap.classList.toggle('locked', w.locked)
  }
  weapFlash = Math.max(0, weapFlash - dt)
  const swapOn = weapFlash > 0
  if (swapOn !== hudCache.swapOn) { hudCache.swapOn = swapOn; weapWrap.classList.toggle('swap', swapOn) }

  const hpQ = Math.round(frac * 1000) / 1000
  if (hpQ !== hudCache.hp) { hudCache.hp = hpQ; hpFill.style.transform = `scaleX(${hpQ})` }
  const ghostQ = Math.round(Math.max(0, Math.min(1, hpGhostLevel / max)) * 1000) / 1000
  if (ghostQ !== hudCache.ghost) { hudCache.ghost = ghostQ; hpGhost.style.transform = `scaleX(${ghostQ})` }
  const hpInt = Math.ceil(combat.hp)
  if (hpInt !== hudCache.hpText) { hudCache.hpText = hpInt; hpNum.textContent = hpInt }
  const crit = frac <= 0.3
  const warn = frac > 0.3 && frac <= 0.6
  const regen = !combat.down && frac < 1 && combat.sinceHit >= CFG.hpRegenDelay
  if (crit !== hudCache.crit) { hudCache.crit = crit; hpBar.classList.toggle('crit', crit) }
  if (warn !== hudCache.warn) { hudCache.warn = warn; hpBar.classList.toggle('warn', warn) }
  if (regen !== hudCache.regen) { hudCache.regen = regen; hpBar.classList.toggle('regen', regen) }
  if (combat.down !== hudCache.down) {
    hudCache.down = combat.down
    downPanel.classList.toggle('on', combat.down)
    document.body.classList.toggle('down', combat.down) // the crosshair goes (styles.css)
  }

  // A held floor under 30% so "nearly dead" is a state you can feel and not
  // just a colour in the corner; the hit flash rides on top of it.
  hurtLevel = Math.max(0, hurtLevel - dt * 2.6)
  const lowFloor = combat.down ? 0 : Math.max(0, 0.3 - frac) * (0.9 + 0.35 * Math.sin(performance.now() / 260))
  const hurtOp = Math.round(Math.min(1, hurtLevel * 0.85 + lowFloor) * 1000) / 1000
  if (hurtOp !== hudCache.hurt) { hudCache.hurt = hurtOp; hurt.style.opacity = hurtOp }

  for (let i = 0; i < threats.length; i++) {
    const t = threats[i]
    if (t.life <= 0) continue
    t.life = Math.max(0, t.life - dt * 0.85)
    wedges[i].style.opacity = t.life
    wedges[i].style.transform = `rotate(${t.deg}deg)`
  }
}

/**
 * The round clock, top middle (index.html #clock), and the same time in the
 * in-game menu's LIVE line. Written only when the second changes.
 */
const clockEl = document.getElementById('clock')
const igClock = document.getElementById('igclock')
const igLiveWrap = document.getElementById('iglivewrap')
const igLive = document.getElementById('iglive')
let clockText = null
let igClockText = null
let igLiveText = null
function updateClock() {
  const over = roundOver()
  const gone = !!net && !net.open // the room dropped: nothing is live and no clock runs
  const left = gone ? null : net?.timeLeft ?? null
  const text = left == null ? '' : clock(left)
  if (text !== clockText) {
    clockText = text
    clockEl.textContent = text
    clockEl.classList.toggle('low', left != null && left <= 30)
  }
  const il = over ? net?.intermissionLeft : null
  const igText = over ? (il != null ? `next round in ${Math.ceil(il)}s` : '') : (text ? `${text} left` : '')
  if (igText !== igClockText) {
    igClockText = igText
    igClock.textContent = igText
  }
  const live = gone ? 'DISCONNECTED — reload to rejoin' : over ? 'INTERMISSION · round paused' : 'LIVE · the room keeps playing'
  if (live !== igLiveText) {
    igLiveText = live
    igLiveWrap.classList.toggle('paused', over || gone)
    igLive.textContent = live
  }
}

function updateHud(dt) {
  if (hitFlash > 0 && (hitFlash -= dt) <= 0) reticle.classList.remove('hit', 'killed')

  // Safety net. The rooms are closed, so this shouldn't fire there; in open
  // space it is how you die.
  if (world.open) checkLost()
  else if (!world.inside(player.pos, -6)) player.spawn(world.randomStar())
}

// --- lost ---------------------------------------------------------------------
// DEEP has no walls: drift out past the field's margin (World.inside) and you
// are lost, a death like any other. Whoever hit you in the last lostCredit
// seconds takes the kill, so a jumper shot on the way out pays the shooter;
// otherwise nobody is paid. The body sails on into the dark until the respawn.
const _lostFrom = new THREE.Vector3()
function checkLost() {
  if (combat.down || world.inside(player.pos)) return
  lost = true
  const by = combat.sinceHit < CFG.lostCredit ? combat.lastBy : null
  // "From" behind, so the corpse is thrown on the way you were going.
  const v = player.vel.lengthSq() > 1 ? player.vel : player.pos
  combat.hurt(CFG.hpMax * 10, _lostFrom.copy(player.pos).addScaledVector(v, -0.5), by)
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
    slider.dataset.testid = `tune-${key}`
    slider.setAttribute('aria-label', key)
    slider.addEventListener('input', () => {
      CFG[key] = parseFloat(slider.value)
      val.textContent = fmt(CFG[key])
      if (key === 'fov') { camera.fov = CFG.fov; camera.updateProjectionMatrix() }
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
