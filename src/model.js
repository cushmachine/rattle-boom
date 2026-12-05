import * as THREE from 'three'
import { CFG } from './config.js'
import { dressGuns } from './guns.js'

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
const LOGGED = new Set()

export async function attachModel(player, url = PLAYER_GLB) {
  // The block figure is the FALLBACK, not a placeholder: hidden while the rig
  // loads, shown again only if it cannot. It used to stand there for the
  // first moments of every load and then pop into the soldier (2026-11-16).
  const blocks = player.mesh.userData.pose
  if (blocks) blocks.visible = false
  const fallback = () => { if (blocks && !player.model) blocks.visible = true; return false }
  let GLTFLoader, cloneSkinned
  try {
    ;[{ GLTFLoader }, { clone: cloneSkinned }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/utils/SkeletonUtils.js'),
    ])
  } catch (err) {
    console.warn('[model] loader unavailable:', err.message)
    return fallback()
  }

  // One download and one parse per URL however many bodies wear it, then a
  // SKELETON-aware clone for EVERY body — including the first. Handing
  // gltf.scene directly to player 1 mutates the cached template in place
  // (attaching gunRoot, setting SELF layers, fading shared materials), which
  // every subsequent bot/avatar would inherit on clone.
  let gltf
  try {
    gltf = await (LOADS[url] ??= new GLTFLoader().loadAsync(url))
  } catch {
    // The 404 this leaves in the console is the probe, not a fault.
    console.info(`[model] no ${url} — using the primitive body`)
    return fallback()
  }
  if (player.disposed) return false
  const root = cloneSkinned(gltf.scene)
  // The body may have been thrown away while the model was loading.
  if (player.disposed) {
    root.traverse(o => o.skeleton?.dispose())
    return false
  }
  const first = !LOGGED.has(url)
  if (first) LOGGED.add(url)

  // Local player's materials are mutated by main.js fadeBody() (opacity /
  // transparent / depthWrite). Give the local body its own material clones up
  // front so deathmatch fading never turns remote pilots translucent too.
  const ownMats = []
  if (player.local !== false) {
    root.traverse(o => {
      if (!o.isMesh || !o.material) return
      const mats = [o.material].flat().map(mt => { const c = mt.clone(); ownMats.push(c); return c })
      o.material = mats.length === 1 ? mats[0] : mats
    })
  }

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

  if (first && !Object.keys(actions).length) {
    console.warn(`[model] ${url} has no clips this game knows how to use.`,
      'Found:', gltf.animations.map(c => c.name))
  }

  // Retire and free the fallback block figure now that the rig has landed.
  if (blocks) {
    blocks.visible = false
    disposeSubtree(blocks)
    blocks.parent?.remove(blocks)
    player.mesh.userData.pose = null
  }
  player.mesh.add(root)
  const bones = findBones(root, first)
  player.model = { root, mixer, actions, current: null, bones, ownMats,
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
  // The textured guns (guns.js), when their files are there. Not awaited: the
  // body is usable with the primitives until they land.
  if (player.mesh.userData.guns) {
    player.gunsReady = dressGuns(player.mesh.userData.guns, player).then(() => {
      if (player.disposed) return
      player.gunsDone = true
      dressed(player)
    })
  }
  // A side dealt before the rig finished loading.
  if (player.tint !== undefined) setTint(player, player.tint)
  return true
}

/**
 * Wear a side's colour on the armour (2026-11-16: in the trailer you could not
 * tell whose pilot you were following). Only the LIGHT parts of the texture
 * take it — the plates — so the dark cloth, webbing and boots stay dark and
 * the figure still reads as the same soldier. `color` is the side's colour
 * as a linear RGB (THREE.Color; brighter than 1 is fine, it is scaled by the
 * texel's own brightness) or null for the untinted kit. Safe to call before
 * the rig has loaded: attachModel applies whatever was asked for last.
 *
 * The rig's materials are shared between every clone of the .glb, so the first
 * tint gives this body its own copies. The gun is not armour and is left out.
 */
/**
 * fn(player), called when a body has finished dressing: its rig, its guns,
 * and again whenever its side changes. main.js compiles what it will need.
 */
export const bodyReady = new Set()
function dressed(player) { for (const f of bodyReady) f(player) }

function disposeSubtree(root) {
  const mats = new Set()
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose()
    if (o.material) for (const m of [o.material].flat()) mats.add(m)
  })
  for (const m of mats) m.dispose()
}

/**
 * Free all GPU resources owned exclusively by `player` (cloned skeletons and
 * bone textures, cloned rig/tint/gun materials, and any remaining primitive
 * fallback meshes) without touching shared GLB geometries or textures.
 */
export function disposePlayer(player) {
  player.disposed = true
  const m = player.model
  if (m) {
    m.mixer?.stopAllAction()
    m.root.traverse(o => o.skeleton?.dispose())
    const disposed = new Set()
    for (const mt of [...(m.ownMats ?? []), ...(m.tintMats ?? [])]) {
      if (!disposed.has(mt)) { mt.dispose(); disposed.add(mt) }
    }
    player.model = null
  }
  const blocks = player.mesh?.userData?.pose
  if (blocks) {
    disposeSubtree(blocks)
    player.mesh.userData.pose = null
  }
  const guns = player.mesh?.userData?.guns
  if (guns) {
    for (const g of Object.values(guns)) {
      if (g.ownMats) {
        for (const mt of g.ownMats) mt.dispose()
        g.ownMats = null
      }
      if (!g.dressed) {
        disposeSubtree(g.root)
      } else if (g.tip) {
        g.tip.geometry?.dispose()
        g.tip.material?.dispose()
      }
    }
  }
}

const PLAIN = new THREE.Color(1, 1, 1)
export function setTint(player, color) {
  const was = player.tint
  player.tint = color ?? null
  const m = player.model
  if (!m) return
  if (!m.tintMats) {
    m.tintMats = []
    const gun = new Set()
    player.mesh.userData.gunRoot?.traverse(o => gun.add(o))
    const owned = new Set(m.ownMats ?? [])
    m.root.traverse(o => {
      if (!o.isMesh || !o.material || gun.has(o)) return
      const mats = [o.material].flat().map(mt => {
        const c = owned.has(mt) ? mt : mt.clone()
        armTint(c)
        c.needsUpdate = true
        m.tintMats.push(c)
        return c
      })
      o.material = mats.length === 1 ? mats[0] : mats
    })
  }
  for (const mt of m.tintMats) mt.userData.tint.value.copy(color ?? PLAIN)
  if (player.gunsDone && !(was && color && was.equals(color))) dressed(player)
}

/** Teach a material to multiply its bright texels by a uniform colour. */
export function armTint(mt, uniform = { value: new THREE.Color(1, 1, 1) }) {
  mt.userData.tint = uniform
  mt.onBeforeCompile = sh => {
    sh.uniforms.uTint = uniform
    sh.fragmentShader = 'uniform vec3 uTint;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        // Colourise, not multiply: the plates are a pale, low-saturation tan,
        // and tan times cyan is grey. Their brightness keeps the shading and
        // the scuffs; the side supplies the hue. Plain (1,1,1) is untouched.
        float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float on = step(0.001, distance(uTint, vec3(1.0)));
        vec3 dyed = mix(diffuseColor.rgb, lum * uTint, 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, dyed, on * smoothstep(0.035, 0.14, lum));
      }`)
  }
  mt.customProgramCacheKey = () => 'team-tint'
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
function findBones(root, log = false) {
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

  if (log) {
    const want = Object.keys(TUCK_BONES).length
    console.info(`[model] ${all.size} bones; tuck matched ${want - missing.length}/${want} joints` +
      (missing.length ? `, missing ${missing.join(', ')}` : ''))
  }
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
