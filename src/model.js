import * as THREE from 'three'
import { CFG } from './config.js'

/**
 * Optional rigged character. Drop a .glb at `assets/player.glb` and it takes
 * over from the primitive body; with no file there, nothing happens and the
 * blocks stay. See the README for where to get one.
 *
 * Clip names are matched loosely, best match first, because every source names
 * them differently — Mixamo gives you "Crouching Idle", a marketplace pack
 * might say "idle_crouch". Whatever it finds is logged on load so you can see
 * what matched and rename if it guessed wrong.
 */
const WANTED = {
  attached: ['crouch idle', 'crouching idle', 'crouch', 'idle'],
  crawling: ['crawl', 'crouch walk', 'crouching walk', 'walk', 'run'],
  // Shift. Listed before 'walk' so a rig with both gets the faster clip here and
  // the slower one above; a rig with only one gets the same clip for both states,
  // which is dull but never a missing pose.
  running:  ['sprint', 'jog', 'run', 'crawl', 'walk'],
  crouch:   ['crouch idle', 'crouching idle', 'crouch', 'idle'],
  flying:   ['fall', 'falling idle', 'float', 'jump', 'idle'],
}

const BARREL = new THREE.Vector3(0, 0, -1) // the gun's own muzzle axis

/**
 * The joints the flight tuck drives, by the role the pose gives them. Mixamo
 * names them like this; other rigs don't, and a missing bone is simply not
 * driven rather than a crash — with none of them found you get the old upright
 * sail, which is bad but is not a black screen. Matching ignores case and
 * punctuation because the same rig exports as `mixamorigHips` or
 * `mixamorig:Hips` depending on which converter touched it last.
 */
const TUCK_BONES = {
  hips:   'mixamorigHips',
  spine:  'mixamorigSpine',      spine1: 'mixamorigSpine1',
  spine2: 'mixamorigSpine2',     neck:   'mixamorigNeck',
  head:   'mixamorigHead',
  hipL:   'mixamorigLeftUpLeg',  hipR:   'mixamorigRightUpLeg',
  kneeL:  'mixamorigLeftLeg',    kneeR:  'mixamorigRightLeg',
  footL:  'mixamorigLeftFoot',   footR:  'mixamorigRightFoot',
  armL:   'mixamorigLeftArm',    armR:   'mixamorigRightArm',
  foreL:  'mixamorigLeftForeArm', foreR: 'mixamorigRightForeArm',
  shldL:  'mixamorigLeftShoulder', shldR: 'mixamorigRightShoulder',
  handL:  'mixamorigLeftHand',   handR:  'mixamorigRightHand',
}

/**
 * Resolved from this module's own URL, never the page's. A page-relative
 * 'assets/player.glb' is exactly the reference that breaks at
 * afterschoolgames.club/battleroom with no trailing slash — it resolves against
 * the parent, 404s, and the only symptom is the block figure quietly coming
 * back, which looks like a config mistake rather than a broken path. index.html
 * pins a <base> that would also cover it; this makes the module not care.
 */
const PLAYER_GLB = new URL('../assets/player.glb', import.meta.url).href

const LOADS = {}
const CLAIMED = new WeakSet()

export async function attachModel(player, url = PLAYER_GLB) {
  let GLTFLoader
  try {
    ({ GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'))
  } catch (err) {
    console.warn('[model] loader unavailable:', err.message)
    return false
  }

  // One download and one parse per URL however many bodies wear it, then a
  // SKELETON-aware clone each: a plain clone() shares the bones between copies
  // and every other player dances to the first one's mixer.
  let gltf
  try {
    gltf = await (LOADS[url] ??= new GLTFLoader().loadAsync(url))
  } catch {
    // The 404 this leaves in the console is the probe, not a fault.
    console.info(`[model] no ${url} — using the primitive body`)
    return false
  }
  const first = !CLAIMED.has(gltf)
  CLAIMED.add(gltf)
  let root = gltf.scene
  if (!first) {
    const { clone } = await import('three/addons/utils/SkeletonUtils.js')
    root = clone(gltf.scene)
  }
  // The body may have been thrown away while the model was loading.
  if (player.disposed) return false

  root.scale.setScalar(CFG.modelScale)
  root.rotation.y = CFG.modelYaw   // 0 or Math.PI, depending which way the rig faces
  root.position.y = CFG.modelLift

  const mixer = new THREE.AnimationMixer(root)
  const actions = {}
  const report = {}
  for (const [state, names] of Object.entries(WANTED)) {
    const clip = pick(gltf.animations, names)
    if (!clip) continue
    actions[state] = mixer.clipAction(clip)
    report[state] = clip.name
  }

  if (!Object.keys(actions).length) {
    console.warn(`[model] ${url} has no clips this game knows how to use.`,
      'Found:', gltf.animations.map(c => c.name))
  }

  player.mesh.userData.pose.visible = false // retire the blocks
  player.mesh.add(root)
  const bones = findBones(root)
  player.model = { root, mixer, actions, current: null, bones,
    hold: upperHold(bones, actions.attached?.getClip()) }

  // Move the gun into the right hand if the rig has one to hold it. Undo the
  // bone's whole world scale, not just modelScale: a Mixamo rig is authored in
  // centimetres and scaled down at the armature, so its hand bones sit at 0.01
  // and a gun parented straight onto one shrinks to a speck you never see.
  const hand = findHand(root)
  const gun = player.mesh.userData.gunRoot
  if (hand && gun) {
    hand.add(gun)
    root.updateWorldMatrix(true, true)
    const s = new THREE.Vector3()
    hand.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
    gun.position.set(0, 0, 0)
    gun.scale.set(1 / s.x, 1 / s.y, 1 / s.z)

    // A hand bone's axes are whatever the rigger chose, so the barrel lands
    // across the palm as often as down it. Point it along the fingers instead:
    // a child bone's own position IS the direction the hand runs.
    const finger = hand.children.find(o => o.isBone && /middle1$/i.test(o.name))
      ?? hand.children.find(o => o.isBone && o.position.lengthSq() > 1e-12)
    if (finger) gun.quaternion.setFromUnitVectors(BARREL, finger.position.clone().normalize())
  }

  if (first) console.info(`[model] ${url} loaded.`,
    `${gltf.animations.length} clips, mapped:`, report)
  return true
}

/** Loose name match: first `names` entry that any clip contains. */
function pick(clips, names) {
  for (const want of names) {
    const hit = clips.find(c => c.name.toLowerCase().includes(want))
    if (hit) return hit
  }
  return null
}

/**
 * Collect the joints the flight tuck poses. Logs what it matched and what it
 * didn't: the tuck fails silently and invisibly otherwise, and "the figure
 * sails through space standing up" is exactly what it looks like when a name
 * is a character off.
 */
function findBones(root) {
  const key = s => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const all = new Map()
  root.traverse(o => { if (o.isBone) all.set(key(o.name), o) })

  const bones = {}
  const missing = []
  for (const [role, name] of Object.entries(TUCK_BONES)) {
    const bone = all.get(key(name))
    if (bone) bones[role] = bone
    else missing.push(name)
  }

  // Which way is "sideways" for the pelvis and the chest, in their own bone
  // space. Read off the rig instead of assumed: a Mixamo bone's axes are
  // whatever the FBX conversion left, and the two hip joints sitting either
  // side of the pelvis are the one thing that says where left is for certain.
  // Both are bind offsets — no clip animates a bone's position but the hips —
  // so this is measured once and never goes stale.
  if (bones.hipL && bones.hipR) {
    bones.hipLat = bones.hipL.position.clone().sub(bones.hipR.position).normalize()
  }
  if (bones.shldL && bones.shldR) {
    bones.chestLat = bones.shldL.position.clone().sub(bones.shldR.position).normalize()
  }

  const want = Object.keys(TUCK_BONES).length
  console.info(`[model] ${all.size} bones; tuck matched ${want - missing.length}/${want} joints` +
    (missing.length ? `, missing ${missing.join(', ')}` : ''))
  return bones
}

/**
 * The upper body's fixed stance: every bone from the spine up — chest, neck,
 * head, both arms, every finger — as the standing clip has it on its first
 * frame. player.js lays it back over whatever the locomotion clip did to them
 * every frame (see _holdUpper), so the legs walk and run and the arms never
 * swing. Read straight off the clip's first keyframes, so it costs one pass
 * at load and nothing per frame; a bone the clip does not animate keeps its
 * bind pose. The hips' own first-frame rotation comes along because the
 * spine is held in the BODY's frame, not the pelvis's: see _holdUpper.
 */
function upperHold(bones, clip) {
  if (!clip || !bones.spine || bones.spine.parent !== bones.hips) return null
  const first = new Map()
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.')
    if (t.name.slice(dot + 1) === 'quaternion') first.set(t.name.slice(0, dot), t.values)
  }
  const at = b => {
    const v = first.get(b.name)
    return v ? new THREE.Quaternion(v[0], v[1], v[2], v[3]) : b.quaternion.clone()
  }
  const list = []
  bones.spine.traverse(o => { if (o.isBone) list.push(o) })
  return { bones: list, quats: list.map(at), hips: at(bones.hips) }
}

function findHand(root) {
  let hand = null
  root.traverse(o => {
    if (hand || !o.isBone) return
    const n = o.name.toLowerCase()
    if (n.includes('righthand') || n === 'hand_r' || n.includes('hand.r')) hand = o
  })
  return hand
}
