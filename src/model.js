import * as THREE from 'three'
import { CFG } from './config.js'
import { dressGuns } from './guns.js'
import { shared } from './station-mat.js'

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
  hips:   ['mixamorigHips', 'CC_Base_Hip'],
  spine:  ['mixamorigSpine', 'CC_Base_Waist'],
  spine1: ['mixamorigSpine1', 'CC_Base_Spine01'],
  spine2: ['mixamorigSpine2', 'CC_Base_Spine02'],
  neck:   ['mixamorigNeck', 'CC_Base_NeckTwist01', 'CC_Base_Neck'],
  head:   ['mixamorigHead', 'CC_Base_Head'],
  hipL:   ['mixamorigLeftUpLeg', 'CC_Base_L_Thigh'],
  hipR:   ['mixamorigRightUpLeg', 'CC_Base_R_Thigh'],
  kneeL:  ['mixamorigLeftLeg', 'CC_Base_L_Calf'],
  kneeR:  ['mixamorigRightLeg', 'CC_Base_R_Calf'],
  footL:  ['mixamorigLeftFoot', 'CC_Base_L_Foot'],
  footR:  ['mixamorigRightFoot', 'CC_Base_R_Foot'],
  armL:   ['mixamorigLeftArm', 'CC_Base_L_Upperarm'],
  armR:   ['mixamorigRightArm', 'CC_Base_R_Upperarm'],
  foreL:  ['mixamorigLeftForeArm', 'CC_Base_L_Forearm'],
  foreR:  ['mixamorigRightForeArm', 'CC_Base_R_Forearm'],
  shldL:  ['mixamorigLeftShoulder', 'CC_Base_L_Clavicle'],
  shldR:  ['mixamorigRightShoulder', 'CC_Base_R_Clavicle'],
  handL:  ['mixamorigLeftHand', 'CC_Base_L_Hand'],
  handR:  ['mixamorigRightHand', 'CC_Base_R_Hand'],
}

/**
 * Resolved from this module's own URL, never the page's. A page-relative
 * 'assets/player.glb' breaks on subpath deployments served without a trailing
 * slash (resolving against the parent directory and quietly falling back to
 * the block figure). index.html also pins a <base>, and this makes the module
 * independent of it.
 */
const PLAYER_GLB = new URL('../assets/player.glb', import.meta.url).href

const LOADS = {}
const GUN_WAIT = 4000 // ms your own body waits, unseen, for its textured guns (attachModel)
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
  bones.sole = soleOf(gltf, root, bones)
  player.model = { root, mixer, actions, current: null, bones, ownMats,
    hold: upperHold(bones, actions.attached?.getClip()) }

  // Move the gun into the right hand if the rig has one to hold it. Undo the
  // bone's whole world scale, not just modelScale: rigs authored in
  // centimetres are scaled down at the armature, so their hand bones sit at
  // 0.01 and a gun parented straight onto one shrinks to a speck.
  const hand = bones.handR ?? findHand(root)
  const gun = player.mesh.userData.gunRoot
  if (hand && gun) {
    hand.add(gun)
    root.updateWorldMatrix(true, true)
    const s = new THREE.Vector3(), hPos = new THREE.Vector3(), hQuat = new THREE.Quaternion()
    hand.matrixWorld.decompose(hPos, hQuat, s)
    gun.position.set(0, 0, 0)
    gun.scale.set(1 / s.x, 1 / s.y, 1 / s.z)

    // A hand bone's axes are whatever the rigger chose, so the barrel lands
    // across the palm as often as down it. Point it along the fingers instead:
    // the line to the middle knuckle (handGrip). A hand short of a full set
    // walks its descendants (some exporters insert scaleCompensation nodes
    // between hand and finger bones) and takes the world offset into hand space.
    let dir = bones.gripR?.knuckle.clone()
    if (!dir) {
      let finger = null, anyFinger = null
      hand.traverse(o => {
        if (o === hand || !o.isBone) return
        if (!finger && /(middle|mid)1(_\d+)?$/i.test(o.name)) finger = o
        if (!anyFinger) anyFinger = o
      })
      dir = (finger ?? anyFinger)?.getWorldPosition(new THREE.Vector3()).sub(hPos).applyQuaternion(hQuat.clone().invert())
    }
    if (dir?.lengthSq() > 1e-12) gun.quaternion.setFromUnitVectors(BARREL, dir.normalize())
  }

  if (first) console.info(`[model] ${url} loaded.`,
    `${gltf.animations.length} clips, mapped:`, report)
  // The textured guns (guns.js), when their files are there. Not awaited: the
  // body plays on with the primitives until they land. But your own is not
  // SEEN with them: it stood on the start screen with a block gun that swapped
  // for the real one a moment later (2026-12-16, Charles: it "looks buggy").
  // Hidden until dressed, so it appears once and whole; a stalled download
  // shows it with the primitives after GUN_WAIT rather than never. Nobody
  // else's is hidden: on a slow line that was an enemy shooting unseen.
  if (player.mesh.userData.guns) {
    root.visible = player.local === false
    const show = () => { root.visible = true }
    const late = setTimeout(show, GUN_WAIT)
    player.gunsReady = dressGuns(player.mesh.userData.guns, player).then(() => {
      clearTimeout(late)
      show()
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
  wear(mt)
}

/**
 * Light the suit, which its model says is unlit (BLOCKS on the high look):
 * `env` is a PMREM reflection of the room round it (station.js envAt), or null
 * to take it off again. There is no normal or roughness map to go on, only the
 * paint, so the paint stands in for both: what is painted darker is lower and
 * duller. Most of the suit's own brightness is kept. It is the brightest thing
 * in the room, and that is how you find each other: BLOCKS has no dark to hide in.
 *
 * Kept off userData, which three copies through JSON and would serialise the
 * texture with it.
 *
 * `light` (shade.js), on every other map: a suit there is lit by what lights the place or it is not, and
 * nothing is done to make it stand out. On the low look it is that and no
 * reflection. The material must be this body's own (ownSuit).
 */
export function armShine(mt, env, light = null) {
  if (env || light) {
    // For good, and given to every program built for this material from now on,
    // the bare one too (wear): three keeps one set of uniforms a material, the
    // last it BUILT a program with, and one that comes back to a program it has
    // had before draws with those.
    mt.kit ??= { uShine: { value: null }, uMark: shared.uMark, uPlanetAt: shared.uPlanetAt, uNebulaAt: shared.uNebulaAt }
    if (env) mt.kit.uShine.value = env
    if (light) Object.assign(mt.kit, light.uniforms)
  }
  const shine = env ? mt.kit.uShine : null, sunlit = !!light
  if ((mt.shine ?? null) === shine && !!mt.sunlit === sunlit) return // a uniform: no new program
  mt.shine = shine
  mt.sunlit = sunlit
  wear(mt)
  mt.needsUpdate = true
}

/** Give a body suit materials of its own, if it still wears the ones every plain pilot does. */
export function ownSuit(player) {
  const m = player.model
  if (!m || m.ownMats.length || m.tintMats) return
  m.root.traverse(o => {
    if (!o.isSkinnedMesh || !o.material) return
    const mats = [o.material].flat().map(mt => { const c = mt.clone(); m.ownMats.push(c); return c })
    o.material = mats.length === 1 ? mats[0] : mats
  })
}

const TINTED = `#include <map_fragment>
      {
        // Colourise, not multiply: the plates are a pale, low-saturation tan,
        // and tan times cyan is grey. Their brightness keeps the shading and
        // the scuffs; the side supplies the hue. Plain (1,1,1) is untouched.
        float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float on = step(0.001, distance(uTint, vec3(1.0)));
        vec3 dyed = mix(diffuseColor.rgb, lum * uTint, 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, dyed, on * smoothstep(0.035, 0.14, lum));
      }`

const SHINE_VERT = `#include <fog_vertex>
      vShineP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vShineN = transformedNormal;`
const SHINE_PARS = `
      uniform sampler2D uShine; uniform float uMark;
      varying vec3 vShineP, vShineN;
      float shineL(vec2 uv) { return sqrt(dot(texture2D(map, uv).rgb, vec3(0.3, 0.6, 0.1))); }
      #include <cube_uv_reflection_fragment>
`
const SHINE = `vec3 outgoingLight = reflectedLight.indirectDiffuse;
      {
        // player.glb has no normals: vShineN is nothing, and nothing cannot be made one
        // long. What came of trying, no reflection and all edge, is written out here (bare): one bad
        // pixel is a black screen, through the bloom.
        bool bare = !(dot(vShineN, vShineN) > 0.0);
        vec3 toP = vShineP - cameraPosition, I = normalize(toP);
        vec3 N = bare ? -I : normalize((vec4(normalize(vShineN), 0.0) * viewMatrix).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
        // The paint as relief: its slope across the screen, laid on the surface.
        vec3 px = dFdx(vShineP), py = dFdy(vShineP), r1 = cross(py, N), r2 = cross(N, px);
        float det = dot(px, r1), h = shineL(vMapUv);
        vec2 dh = vec2(shineL(vMapUv + dFdx(vMapUv)), shineL(vMapUv + dFdy(vMapUv))) - h;
        dh = clamp(dh, -0.25, 0.25) * 0.016;
        N = bare || abs(det) < 1e-20 ? -I : normalize(abs(det) * N - sign(det) * (dh.x * r1 + dh.y * r2));
        float nv = bare ? 0.0 : clamp(dot(-I, N), 0.0, 1.0);
        float plate = smoothstep(0.16, 0.5, h), rough = mix(0.62, 0.26, plate) + 0.22 * (0.6 - h);
        float F = mix(0.035, 0.09, plate) + 0.55 * (1.0 - rough) * pow(1.0 - nv, 4.0);
        vec3 fill = bare ? vec3(0.0) : textureCubeUV(uShine, N, 1.0).rgb;
        float form = 0.62 + 0.34 * nv + 0.24 * (bare ? -0.6 : clamp(dot(N, normalize(vec3(0.3, 0.8, 0.2))), -0.6, 1.0));
        // Up close it is lit like the room. Across the room it is a mark to find,
        // so the shading lets go and the outline comes up in the side's own colour.
        float far = smoothstep(5.0, 22.0, length(toP));
        vec3 own = outgoingLight / (0.25 + max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));
        vec3 lit = outgoingLight * (mix(form, 1.5, far) + fill);
        lit += own * pow(1.0 - nv, 2.5) * mix(0.10, 0.45, far);
        outgoingLight = lit + (bare ? vec3(0.0) : textureCubeUV(uShine, reflect(I, N), clamp(rough, 0.18, 1.0)).rgb) * F * mix(1.8, 0.8, far);
        float peak = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        outgoingLight /= 1.0 + max(peak - 0.55, 0.0) * 1.2; // the bloom is for tracers
        // On BLOCKS's grey (uMark) a far one keeps more of its side's colour, and gets back what the haze takes.
        outgoingLight = max(mix(vec3(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))), outgoingLight, 1.0 + 0.13 * uMark * far), 0.0);
        outgoingLight *= 1.0 + uMark * smoothstep(6.0, 330.0, length(toP));
      }`

// On LATTICE (uPlate) a suit in the dark is a cool grey: as dark as on DEEP, and not the blue of the plate behind it.
const GREY = 'vec3(0.94, 1.12, 1.52)'
// What `paint` is where only `fill` falls on it, on either look; and of that, uDusk is how much this map's own dark needs.
const DARK = `        // A side's colour has to come through it: amber under blue light is pink.
        float top = max(paint.r, max(paint.g, paint.b)), dyed = smoothstep(0.35, 0.8, 1.0 - min(paint.r, min(paint.g, paint.b)) / (top + 0.001));
        fill = mix(fill, vec3(dot(fill, vec3(0.2126, 0.7152, 0.0722)) * 1.15), 0.8 * dyed);
        fill = mix(fill, dot(fill, vec3(0.2126, 0.7152, 0.0722)) * ${GREY}, 0.85 * uPlate);
        vec3 dark = paint * fill * (1.0 + (0.9 + uLift) * close);
`

// DEEP's: the sun, and what is left where it does not reach (uReach, shade.js): a
// deep blue, as the rock's is, and over it a faint glow of what lights that. Enough
// to find a pilot by if you are looking and not if you are not. player.glb has no
// normals, so a pilot is lit all over as something square to you would be, brighter
// with the sun behind you, and its form is in the paint. One right in front of you
// is never lost (close).
const SUN_PARS = `
      uniform float uReach, uLift, uPlate, uDusk; uniform vec3 uNear, uNearAt, uSunAt, uDay, uPlanetAt, uNebulaAt;
`
const SUN = `vec3 outgoingLight = reflectedLight.indirectDiffuse;
      {
        vec3 toP = vShineP - cameraPosition, N = -normalize(toP);
        float h = shineL(vMapUv), plate = smoothstep(0.16, 0.5, h), rough = mix(0.62, 0.26, plate) + 0.22 * (0.6 - h);
        vec3 paint = outgoingLight;
        float day = 0.80 + 1.10 * smoothstep(-0.45, 0.9, dot(N, uSunAt));
        vec3 lit = paint * vec3(0.95, 1.0, 1.07) * day * mix(1.0, 0.88, uPlate) * uDay; // held under where its own markings burn out
        float p = 0.5 + 0.5 * dot(N, uPlanetAt), v = 0.5 + 0.5 * dot(N, uNebulaAt);
        float close = 1.0 - smoothstep(5.0, 13.0, length(toP));
        vec3 fill = vec3(0.051, 0.063, 0.100) + vec3(0.010, 0.026, 0.060) * p * p + vec3(0.037, 0.015, 0.064) * v * v;
` + DARK + `        dark += mix(mix(mix(vec3(0.10, 0.22, 0.80), vec3(0.42, 0.18, 0.95), v), vec3(0.25, 0.27, 0.33), 0.85 * uPlate), paint / (top + 0.05), 0.5 * dyed) * 0.11;
        outgoingLight = mix(dark * uDusk, lit, uReach);
        outgoingLight += (paint + 0.05) * uNear * (0.35 + 0.65 * max(dot(N, uNearAt), 0.0));
        outgoingLight += textureCubeUV(uShine, N, clamp(rough, 0.18, 1.0)).rgb * (mix(0.035, 0.09, plate) + 0.55 * (1.0 - rough)) * mix(0.08, mix(1.2, 0.30, uPlate), uReach);
        float peak = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        outgoingLight /= 1.0 + max(peak - 0.55, 0.0) * 1.2; // the bloom is for tracers
        outgoingLight *= 1.0 + uMark * smoothstep(6.0, 330.0, length(toP)); // what TORUS's haze takes, lit or not: nothing on the other maps
      }`

// The same on the low look, which is what a phone gets: no reflection to read, a
// colour and a few sums. Its shadow is as dark as the high look's, or turning the
// graphics down would be a way to see in it.
const PLAIN_SUN_PARS = `uniform float uReach, uLift, uPlate, uDusk, uFar; uniform vec3 uNear, uNearAt, uSunAt, uDay; varying vec3 vShineP;\n`
const PLAIN_SUN = `vec3 outgoingLight = reflectedLight.indirectDiffuse;
      {
        vec3 to = cameraPosition - vShineP, N = normalize(to);
        float close = 1.0 - smoothstep(5.0, 13.0, length(to));
        vec3 paint = outgoingLight, fill = vec3(0.077, 0.092, 0.127);
${DARK}        dark += mix(mix(vec3(0.24, 0.26, 0.55), vec3(0.25, 0.27, 0.33), 0.85 * uPlate), paint / (top + 0.05), 0.5 * dyed) * 0.11;
        outgoingLight = mix(dark * uDusk, paint * (0.90 + 0.50 * smoothstep(-0.45, 0.9, dot(N, uSunAt))) * mix(1.0, 0.84, uPlate) * uDay, uReach);
        outgoingLight += (paint + 0.05) * uNear * (0.35 + 0.65 * max(dot(N, uNearAt), 0.0));
        outgoingLight *= 1.0 + uFar * smoothstep(5.0, 22.0, length(to)); // a mark to find across the room, as SHINE has it: BLOCKS's, and 0 elsewhere
        outgoingLight /= 1.0 + max(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)) - 0.55, 0.0) * 1.2;
      }`

const UNTOUCHED = THREE.Material.prototype.onBeforeCompile.toString()

/** The suit's shader, with whatever it has on. */
function wear(mt) {
  const tint = mt.userData.tint, { shine, sunlit } = mt
  if (!tint && !shine && !sunlit && !mt.kit) { delete mt.onBeforeCompile; delete mt.customProgramCacheKey; return }
  mt.onBeforeCompile = sh => {
    if (mt.kit) Object.assign(sh.uniforms, mt.kit)
    if (tint) {
      sh.uniforms.uTint = tint
      sh.fragmentShader = 'uniform vec3 uTint;\n' + sh.fragmentShader.replace('#include <map_fragment>', TINTED)
    }
    if (shine) {
      const { width, height } = shine.value.image, mip = Math.log2(height) - 2
      sh.vertexShader = 'varying vec3 vShineP, vShineN;\n' + sh.vertexShader.replace('#include <fog_vertex>', SHINE_VERT)
      sh.fragmentShader = `#define ENVMAP_TYPE_CUBE_UV\n#define CUBEUV_TEXEL_WIDTH ${1 / width}\n#define CUBEUV_TEXEL_HEIGHT ${1 / height}\n#define CUBEUV_MAX_MIP ${mip.toFixed(1)}\n` +
        sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>' + SHINE_PARS + (sunlit ? SUN_PARS : ''))
          .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', sunlit ? SUN : SHINE)
    } else if (sunlit) {
      sh.vertexShader = 'varying vec3 vShineP;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvShineP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = PLAIN_SUN_PARS + sh.fragmentShader.replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', PLAIN_SUN)
    }
  }
  // With nothing on, the name three gives a material nobody has touched: it is the same program.
  mt.customProgramCacheKey = () => !tint && !shine && !sunlit ? UNTOUCHED : (tint ? 'team-tint' : 'suit') + (shine ? sunlit ? '-sun' : '-shine' : sunlit ? '-shade' : '')
}

/** Loose name match: first `names` entry that any clip contains. */
function pick(clips, names) {
  for (const want of names) {
    const hit = clips.find(c => c.name.toLowerCase().includes(want))
    if (hit) return hit
  }
  return null
}

// A grip node's own frame (guns.js): the palm faces its +Y, the fingers point
// down its -Z, so their cross is its +X.
const GRIP_BASIS = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0))

/**
 * Collect the joints the flight tuck poses. Logs what it matched and what it
 * didn't: the tuck fails silently and invisibly otherwise, and "the figure
 * sails through space standing up" is exactly what it looks like when a name
 * is a character off.
 */
function findBones(root, log = false) {
  const key = s => s.replace(/_\d+$/, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const all = new Map()
  root.traverse(o => { if (o.isBone) all.set(key(o.name), o) })

  const bones = {}
  const missing = []
  for (const [role, names] of Object.entries(TUCK_BONES)) {
    const list = Array.isArray(names) ? names : [names]
    const bone = list.map(n => all.get(key(n))).find(Boolean)
    if (bone) bones[role] = bone
    else missing.push(list[0])
  }

  // Measure lateral & head-up axes in each bone's own local space using world
  // transforms (so intermediate scaleCompensation nodes never zero out child
  // offsets). Measured once off the bind pose.
  root.updateWorldMatrix(true, true)
  const localDir = (frameBone, fromBone, toBone) => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion()
    fromBone.getWorldPosition(a)
    toBone.getWorldPosition(b)
    frameBone.getWorldQuaternion(q)
    const d = b.sub(a)
    return d.lengthSq() > 1e-12 ? d.normalize().applyQuaternion(q.invert()) : null
  }
  if (bones.hips && bones.hipL && bones.hipR) {
    bones.hipLat = localDir(bones.hips, bones.hipR, bones.hipL)
  }
  if (bones.spine2 && bones.shldL && bones.shldR) {
    bones.chestLat = localDir(bones.spine2, bones.shldR, bones.shldL)
  }
  if (bones.head) {
    // Head bone's local "crown up" axis, derived from the model root's +Y in bind pose.
    const rQ = new THREE.Quaternion(), hQ = new THREE.Quaternion()
    root.getWorldQuaternion(rQ)
    bones.head.getWorldQuaternion(hQ)
    bones.headUp = new THREE.Vector3(0, 1, 0).applyQuaternion(rQ).applyQuaternion(hQ.invert()).normalize()
  }

  /**
   * A hand's own frame, read off the bind pose, for the grips (pose.js). A
   * hand bone's axes are whatever the rigger chose and the two hands are
   * mirror images, so neither is assumed: the fingers run from the wrist to
   * the middle knuckle, and the palm faces off their line toward the thumb's
   * side, which is the cross of fingers and knuckles one way for a left hand
   * and the other for a right (`side` +1, -1). The pilot's left hand closed
   * about the same axis as the right, and opened backwards (2026-12-08). Null
   * for a hand short of a middle, index, little finger or thumb.
   *
   *   turn     the hand's rotation inside a grip node, so palm and fingers
   *            land on the node's
   *   knuckle  the middle knuckle off the wrist, in the hand's turn, metres
   *   curl     the axis that closes the fingers onto the palm, hand-local
   *   joints   every finger joint but the thumb's: the bone, its bind turn
   *            (the hand as modelled, loosely open), how many joints out from
   *            the knuckle it is, and whether it is the index finger's
   *   thumb    the thumb's root joint, and thumbEnd its last, for its line
   */
  const handGrip = (hand, side) => {
    if (!hand) return null
    const find = re => { let hit = null; hand.traverse(o => { if (!hit && o.isBone && re.test(o.name)) hit = o }); return hit }
    const mid = find(/(middle|mid)1(_\d+)?$/i), index = find(/index1(_\d+)?$/i)
    const pinky = find(/(pinky|little)1(_\d+)?$/i), thumb = find(/thumb1(_\d+)?$/i)
    if (!mid || !index || !pinky || !thumb) return null
    const fingers = localDir(hand, hand, mid)
    const palm = new THREE.Vector3().crossVectors(fingers, localDir(hand, pinky, index)).multiplyScalar(side).normalize()
    const curl = new THREE.Vector3().crossVectors(fingers, palm)
    const own = new THREE.Matrix4().makeBasis(fingers, palm, curl)
    const turn = new THREE.Quaternion().setFromRotationMatrix(own.transpose().premultiply(GRIP_BASIS))
    const knuckle = fingers.clone().multiplyScalar(hand.getWorldPosition(new THREE.Vector3()).distanceTo(mid.getWorldPosition(new THREE.Vector3())))
    const joints = []
    hand.traverse(o => {
      if (o === hand || !o.isBone || /thumb/i.test(o.name)) return
      let k = -1
      for (let x = o; x && x !== hand; x = x.parent) if (x.isBone) k++
      joints.push({ bone: o, rest: o.quaternion.clone(), k, index: /index/i.test(o.name) })
    })
    let thumbEnd = thumb
    thumb.traverse(o => { if (o.isBone) thumbEnd = o })
    return { turn, knuckle, curl, joints, thumb, thumbEnd }
  }
  bones.gripL = handGrip(bones.handL, 1)
  bones.gripR = handGrip(bones.handR, -1)

  if (log) {
    const want = Object.keys(TUCK_BONES).length
    console.info(`[model] ${all.size} bones; tuck matched ${want - missing.length}/${want} joints` +
      (missing.length ? `, missing ${missing.join(', ')}` : ''))
  }
  return bones
}

/**
 * How high the ankle joints stand over the boot soles, metres, with the feet
 * flat: the lowest vertex either foot carries, read off the bind pose, where a
 * rig stands on its own floor. The stance (pose.js) plants the soles with it;
 * the Idle clip stands them 3 cm into the floor. Once per file: every clone
 * has the same boots, and the walk over every vertex costs a few milliseconds.
 * Null for a rig the stance cannot stand, short of a leg joint or of any
 * vertex on its feet: any .glb may be dropped in as the player, and such a
 * one keeps the clip's legs rather than losing the body.
 */
const SOLES = new WeakMap()
function soleOf(gltf, root, bones) {
  if (SOLES.has(gltf)) return SOLES.get(gltf)
  if (!['hips', 'hipL', 'kneeL', 'footL', 'hipR', 'kneeR', 'footR'].every(r => bones[r])) {
    SOLES.set(gltf, null)
    return null
  }
  // updateMatrixWorld, not updateWorldMatrix: only the former refreshes a
  // skinned mesh's bind inverse, and the vertices are read through it.
  root.parent.updateWorldMatrix(true, false)
  root.updateMatrixWorld(true)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()))
  const feet = new Set()
  for (const f of [bones.footL, bones.footR]) f.traverse(o => { if (o.isBone) feet.add(o) })
  const v = new THREE.Vector3()
  let low = Infinity
  root.traverse(m => {
    if (!m.isSkinnedMesh) return
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, sk = m.skeleton.bones
    for (let i = 0; i < si.count; i++) {
      let best = 0, bi = -1
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bi = si.getComponent(i, k) } }
      if (!feet.has(sk[bi])) continue
      low = Math.min(low, m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).dot(up))
    }
  })
  const sole = (bones.footL.getWorldPosition(v).dot(up) + bones.footR.getWorldPosition(v).dot(up)) / 2 - low
  SOLES.set(gltf, sole > 0 ? sole : null)
  return SOLES.get(gltf)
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
  if (!clip || !bones.spine || !bones.hips) return null
  // Walk ancestors so intermediate scaleCompensation nodes between hips and spine work.
  let p = bones.spine.parent
  while (p && p !== bones.hips) p = p.parent
  if (p !== bones.hips) return null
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
    if (n.includes('righthand') || n === 'hand_r' || n.includes('hand.r') || /_r_hand(_\d+)?$/.test(n)) hand = o
  })
  return hand
}
