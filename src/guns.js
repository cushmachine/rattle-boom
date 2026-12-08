import * as THREE from 'three'

/**
 * The four guns, built from primitives. No assets, same as the sound.
 *
 * Both share one frame, because model.js parents the whole thing onto a hand
 * bone and points -Z down the fingers: the GRIP is at the origin, the barrel
 * runs down -Z, +Y is the top of the gun. `tip` sits at the muzzle and is what
 * player.muzzle() reads, so a streak leaves the end of whichever barrel is out.
 *
 * They are meant to differ at a glance from behind and at 40 m, which is where
 * you actually see them: the sniper is LONG — a metre and a half, most of it
 * barrel, with a scope you can see over the character's shoulder — and the AR
 * is a short fat box with a handle on top. The pistol (2026-10-23) is a slab
 * a third of a metre long, so held up next to either it reads as SMALL before
 * it reads as anything else. Silhouette first, detail second.
 *
 * Materials are made per call, never shared across guns or with the world.
 * main.js fades every material under the player's mesh when the boom closes in,
 * and a material shared with anything outside it would fade that too.
 */
export function buildGun(kind) {
  switch (kind) {
    case 'SNIPER': return sniper()
    case 'PISTOL': return pistol()
    case 'SHOTGUN': return shotgun()
    default: return rifle()
  }
}

const CYAN = 0xa8f6ff

function palette() {
  return {
    metal: new THREE.MeshStandardMaterial({ color: 0x3c434d, roughness: 0.42, metalness: 0.55, flatShading: true }),
    panel: new THREE.MeshStandardMaterial({ color: 0x8a939f, roughness: 0.5, metalness: 0.3, flatShading: true }),
    black: new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.6, metalness: 0.4, flatShading: true }),
    glow: new THREE.MeshStandardMaterial({
      color: 0x0c1c22, emissive: new THREE.Color(CYAN), emissiveIntensity: 1.6, roughness: 0.3,
    }),
  }
}

/** A box, placed by its extents on z rather than its centre — guns are laid out front to back. */
function box(parent, mat, w, h, z0, z1, y = 0, x = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, Math.abs(z1 - z0)), mat)
  m.position.set(x, y, (z0 + z1) / 2)
  parent.add(m)
  return m
}

/** A cylinder lying along Z from z0 to z1, radius r0 at z0 and r1 at z1. */
function tube(parent, mat, r0, r1, z0, z1, y = 0, seg = 10, x = 0) {
  // CylinderGeometry's top (radiusTop) is +Y; rotated -90° about X, +Y lands on -Z.
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(z1 - z0), seg)
  g.rotateX(-Math.PI / 2)
  const m = new THREE.Mesh(g, mat)
  m.position.set(x, y, (z0 + z1) / 2)
  parent.add(m)
  return m
}

/** Side profile (z, y) pairs extruded to `w` wide, centred on x. */
function profile(parent, mat, pts, w, holes = []) {
  // Shape is drawn in (x, y) = (-z, y) so the extrusion along +Z becomes width
  // once rotated; rotating +90° about Y maps shape-x to -z.
  const v = ([z, y]) => new THREE.Vector2(-z, y)
  const s = new THREE.Shape(pts.map(v))
  for (const h of holes) s.holes.push(new THREE.Path(h.map(v)))
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false })
  g.translate(0, 0, -w / 2)
  g.rotateY(Math.PI / 2)
  const m = new THREE.Mesh(g, mat)
  parent.add(m)
  return m
}

function muzzleTip(parent, z, y) {
  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshBasicMaterial({ color: CYAN, fog: false })
  )
  tip.position.set(0, y, z)
  parent.add(tip)
  return tip
}

/**
 * A point on a gun, in the gun's own frame: an empty node, so it rides the gun
 * wherever the firing hand takes it, and player.js reads it every frame.
 * `support` is where the SUPPORT hand goes: the wrist, cupped under the grip,
 * on the pistol (see _support); on a long gun, see gripNode. `butt` is the
 * face of the butt pad, and having one is what puts a gun in the shoulder (see
 * _brace).
 */
function nodeAt(parent, x, y, z) {
  const o = new THREE.Object3D()
  o.position.set(x, y, z)
  parent.add(o)
  return o
}

// How the support hand lies on a long gun, in degrees, turned in this order
// about the gun's own axes: the fingers pitched up from the wrist (X), swung
// across under the barrel toward the far side (Y), and rolled about the barrel
// (Z). Read off the pilot by search with the elbow down under the gun, where
// the forearm rises to the hand: palm up under the handguard and tipped back
// toward the shooter, the wrist within 20 degrees of straight on every long
// gun, and the fingers left to close up the far side (`curl`, GUN_MODELS).
// Rolled over onto the near side instead, the wrist broke by 50 to 80.
const GRIP_PITCH = 35
const GRIP_ACROSS = 45
const GRIP_ROLL = 10
const D2R = Math.PI / 180

/**
 * A long gun's support node (_brace): where the support hand's middle knuckle
 * sits, half a glove (13 mm) off the underside of the handguard, turned so its
 * +Y is the way the palm faces and its -Z the way the fingers point. The rest
 * of the hand is placed off it. `curl` is how far each finger joint closes
 * past the hand as modelled, knuckle out to tip, in degrees: for the
 * primitive, a middling one.
 */
function gripNode(parent, x, y, z, curl = [-20, 0, 30]) {
  const o = nodeAt(parent, x, y, z)
  o.rotation.set(GRIP_PITCH * D2R, -GRIP_ACROSS * D2R, -GRIP_ROLL * D2R, 'ZYX')
  o.userData.curl = curl.map(c => c * D2R)
  return o
}

/**
 * SRS99-ish. Bullpup: the magazine sits BEHIND the grip, so the receiver runs
 * back past the hand into the stock and almost all of the length forward of the
 * hand is barrel. Big two-bell scope on top, slotted brake on the end.
 * 1.52 m, butt to brake.
 */
function sniper() {
  const g = new THREE.Group()
  g.name = 'sniper'
  const M = palette()
  const BORE = 0.075 // barrel centreline height above the grip

  // Receiver + stock as one side profile: a long low body that steps up into the
  // butt, with the bottom of the stock cut back toward the magazine.
  profile(g, M.metal, [
    [0.46, 0.13], [0.46, -0.08], [0.36, -0.10], [0.27, -0.03], [0.02, -0.02],
    [-0.02, 0.00], [-0.34, 0.01], [-0.34, 0.12], [0.10, 0.13], [0.20, 0.15],
  ], 0.085, [
    // Thumbhole through the stock — the one cut that makes it read as a rifle
    // stock and not a plank at 30 m.
    [[0.36, 0.08], [0.36, -0.04], [0.30, -0.01], [0.24, 0.06]],
  ])
  // Light cheek plate over the rear, and a matching panel down the flank.
  box(g, M.panel, 0.092, 0.05, 0.12, 0.44, 0.13)
  box(g, M.panel, 0.089, 0.045, -0.30, 0.06, 0.07)
  // Butt pad.
  box(g, M.black, 0.09, 0.22, 0.46, 0.49, 0.03)

  // Pistol grip at the origin, raked back; trigger guard in front of it.
  const grip = box(g, M.black, 0.045, 0.14, -0.03, 0.03, -0.075)
  grip.rotation.x = -0.28
  box(g, M.black, 0.02, 0.012, -0.09, 0.0, -0.07)
  box(g, M.black, 0.02, 0.06, -0.10, -0.085, -0.04)
  // Magazine behind the grip.
  box(g, M.black, 0.055, 0.13, 0.10, 0.19, -0.08)

  // Forend: lighter, slightly narrower, with a thin cyan strip down each side.
  box(g, M.panel, 0.075, 0.085, -0.62, -0.34, BORE)
  box(g, M.metal, 0.07, 0.03, -0.60, -0.34, BORE - 0.05)
  for (const s of [-1, 1]) box(g, M.glow, 0.004, 0.012, -0.58, -0.10, 0.07, s * 0.046)

  // Barrel, then a collar, then the brake. The brake is the Halo tell: a fat
  // rectangular block with slots cut through it, not a round cap.
  tube(g, M.black, 0.028, 0.024, -0.62, -0.97, BORE, 10)
  tube(g, M.metal, 0.036, 0.036, -0.68, -0.72, BORE, 10)
  tube(g, M.metal, 0.034, 0.034, -0.82, -0.85, BORE, 10)
  box(g, M.metal, 0.09, 0.075, -0.96, -1.08, BORE)
  for (const z of [-0.99, -1.025, -1.06]) box(g, M.black, 0.094, 0.04, z - 0.009, z + 0.009, BORE)

  // Scope. Two bells on a long tube, riding high on two mounts. Front lens glows.
  const SY = 0.215
  box(g, M.metal, 0.035, 0.07, -0.22, -0.17, 0.165)
  box(g, M.metal, 0.035, 0.07, 0.04, 0.09, 0.165)
  tube(g, M.black, 0.028, 0.028, -0.26, 0.10, SY, 12)
  tube(g, M.metal, 0.03, 0.05, -0.26, -0.40, SY, 12)
  tube(g, M.metal, 0.03, 0.042, 0.10, 0.19, SY, 12)
  box(g, M.panel, 0.03, 0.03, -0.05, 0.01, SY + 0.035) // turret
  box(g, M.panel, 0.03, 0.03, -0.05, 0.01, SY, 0.036)
  tube(g, M.glow, 0.045, 0.045, -0.40, -0.405, SY, 12)

  const tip = muzzleTip(g, -1.09, BORE)
  g.position.set(0, 0.03, -0.07)
  const support = gripNode(g, 0.038, -0.001, -0.489)
  return { root: g, tip, support, butt: nodeAt(g, 0, 0.03, 0.46) }
}

/**
 * MA5B-ish. Short and fat: a deep box body, a carry handle on top, a slotted
 * shroud around a stub of barrel, and the ammo counter glowing on the back of
 * the handle where the shooter's eye is. 0.8 m.
 */
function rifle() {
  const g = new THREE.Group()
  g.name = 'ar'
  const M = palette()
  const BORE = 0.07

  // Body: deep and blunt, sloping down into the butt.
  profile(g, M.metal, [
    [0.30, 0.12], [0.30, -0.07], [0.20, -0.08], [0.12, -0.02], [-0.04, -0.03],
    [-0.30, -0.01], [-0.30, 0.12],
  ], 0.09)
  box(g, M.panel, 0.094, 0.05, -0.28, 0.20, 0.08)
  box(g, M.black, 0.095, 0.2, 0.30, 0.325, 0.03) // butt pad

  // Grip and trigger guard.
  const grip = box(g, M.black, 0.045, 0.13, -0.03, 0.03, -0.07)
  grip.rotation.x = -0.25
  box(g, M.black, 0.02, 0.012, -0.10, 0.0, -0.065)
  // Magazine behind the grip, raked the same way.
  const mag = box(g, M.black, 0.05, 0.14, 0.08, 0.16, -0.09)
  mag.rotation.x = -0.15

  // Carry handle: two posts and a rail over the top.
  box(g, M.metal, 0.03, 0.06, -0.20, -0.16, 0.15)
  box(g, M.metal, 0.03, 0.06, 0.08, 0.12, 0.15)
  box(g, M.metal, 0.03, 0.025, -0.20, 0.12, 0.19)
  // Ammo counter on the back of the handle.
  box(g, M.glow, 0.05, 0.035, 0.12, 0.13, 0.16)

  // Shroud: a fat slotted sleeve, then a short stub of barrel out of it.
  tube(g, M.metal, 0.042, 0.042, -0.30, -0.47, BORE, 8)
  for (const z of [-0.34, -0.39, -0.44]) box(g, M.black, 0.088, 0.018, z - 0.012, z + 0.012, BORE)
  tube(g, M.black, 0.017, 0.017, -0.47, -0.53, BORE, 8)

  const tip = muzzleTip(g, -0.54, BORE)
  g.position.set(0, 0.03, -0.07)
  const support = gripNode(g, 0.004, 0.017, -0.427)
  return { root: g, tip, support, butt: nodeAt(g, 0, 0.03, 0.325) }
}

/**
 * A pump shotgun: fat barrel, a tube magazine under it with the ribbed pump
 * sliding on that, a blocky receiver, a plain stock. 0.97 m, butt to muzzle.
 * The fallback under the model (see GUN_MODELS), which places `butt` as well.
 */
function shotgun() {
  const g = new THREE.Group()
  g.name = 'shotgun'
  const M = palette()
  const BORE = 0.07 // barrel centreline above the grip
  const MAG = 0.03  // the tube magazine's, under it

  // Stock: a straight, slightly dropped wedge off the back of the receiver,
  // with a pad on the butt.
  profile(g, M.black, [
    [0.10, 0.09], [0.29, 0.085], [0.29, -0.06], [0.20, -0.04], [0.10, 0.0],
  ], 0.04)
  box(g, M.metal, 0.044, 0.15, 0.29, 0.31, 0.013)

  // Receiver: a blocky body with an ejection port cut dark into the flank.
  box(g, M.panel, 0.052, 0.085, -0.14, 0.12, 0.045)
  box(g, M.black, 0.054, 0.03, -0.06, 0.06, 0.065)
  box(g, M.panel, 0.04, 0.012, -0.12, 0.10, 0.095) // top rail
  box(g, M.glow, 0.054, 0.006, 0.07, 0.11, 0.025)  // the one cyan accent, low on the flank

  // Grip, trigger guard and the loading gate's lip under the receiver.
  const grip = box(g, M.black, 0.042, 0.12, -0.03, 0.03, -0.06)
  grip.rotation.x = -0.25
  box(g, M.black, 0.02, 0.012, -0.10, 0.0, -0.01)
  box(g, M.black, 0.02, 0.04, -0.105, -0.09, 0.005)
  box(g, M.metal, 0.04, 0.025, -0.14, -0.04, -0.008)

  // Barrel and the magazine tube under it, clamped together at the nose.
  tube(g, M.metal, 0.026, 0.026, -0.14, -0.66, BORE, 12)
  tube(g, M.black, 0.019, 0.019, -0.14, -0.52, MAG, 10)
  tube(g, M.metal, 0.026, 0.026, -0.52, -0.55, MAG, 10) // end cap
  box(g, M.metal, 0.034, 0.075, -0.50, -0.54, 0.05)      // the clamp joining them
  tube(g, M.panel, 0.031, 0.031, -0.62, -0.66, BORE, 12) // muzzle collar
  box(g, M.panel, 0.008, 0.016, -0.62, -0.64, BORE + 0.03) // bead sight

  // The pump: a fat sleeve on the magazine tube with ribs cut round it, so it
  // reads as the thing you rack. The support hand goes under this.
  const PUMP = -0.15 // its back end
  tube(g, M.panel, 0.034, 0.034, PUMP, PUMP - 0.18, MAG, 10)
  for (let z = PUMP - 0.015; z > PUMP - 0.17; z -= 0.025) tube(g, M.black, 0.039, 0.039, z, z - 0.011, MAG, 10)

  const tip = muzzleTip(g, -0.67, BORE)
  // In the fist, not at the wrist: the hand bone is the wrist, and held in the
  // shoulder (player.js _brace) the grip has to be in the fingers.
  g.position.set(0, 0.03, -0.07)
  // The support hand under the pump.
  const support = gripNode(g, 0.005, -0.015, PUMP - 0.14)
  return { root: g, tip, support, butt: nodeAt(g, 0, 0.013, 0.31) }
}

/**
 * M6D-ish. A deep slab of a slide over a lighter frame, a raked grip, a stub of
 * barrel, and the little smart-link scope on top that makes a Halo magnum a
 * magnum and not a generic pistol. Cyan strips down both flanks of the slide,
 * the same accent as the AR's counter and the sniper's forend. 0.31 m.
 */
function pistol() {
  const g = new THREE.Group()
  g.name = 'pistol'
  const M = palette()
  const BORE = 0.075

  // Slide: a side profile, square at the back, chamfered down at the nose.
  profile(g, M.metal, [
    [0.075, 0.108], [0.075, 0.045], [-0.205, 0.045], [-0.205, 0.088], [-0.185, 0.108],
  ], 0.044)
  // Serrations at the back of the slide, where a thumb racks it.
  for (const z of [0.035, 0.05, 0.065]) box(g, M.black, 0.046, 0.04, z - 0.004, z + 0.004, 0.08)
  // Frame under it, lighter, with the dust cover running out under the barrel.
  box(g, M.panel, 0.04, 0.034, -0.19, 0.06, 0.03)
  // Grip, raked back like the rifles', and a trigger guard in front of it.
  const grip = box(g, M.black, 0.04, 0.135, -0.025, 0.04, -0.052)
  grip.rotation.x = -0.3
  box(g, M.black, 0.016, 0.01, -0.085, -0.005, -0.008)
  box(g, M.black, 0.016, 0.035, -0.092, -0.08, 0.008)
  // Glow strips down both flanks of the slide.
  for (const s of [-1, 1]) box(g, M.glow, 0.003, 0.009, -0.18, 0.02, 0.064, s * 0.0225)

  // Barrel stub out of the nose.
  tube(g, M.black, 0.013, 0.013, -0.2, -0.228, BORE, 10)

  // Smart-link scope on a short mount; the front lens glows.
  const SY = 0.13
  box(g, M.metal, 0.018, 0.02, -0.09, -0.03, 0.115)
  tube(g, M.black, 0.016, 0.016, -0.12, 0.0, SY, 10)
  tube(g, M.metal, 0.016, 0.021, -0.12, -0.14, SY, 10)
  tube(g, M.glow, 0.019, 0.019, -0.14, -0.143, SY, 10)

  const tip = muzzleTip(g, -0.235, BORE)
  return { root: g, tip, support: nodeAt(g, -0.04, -0.08, 0.05) }
}

// --------------------------------------------------------------- the models
// Textured guns over the primitives (2026-11-16: "our gun models look awful
// AND are too big for the characters"). Four CC-BY models on Sketchfab, three
// by Frostoise and the shotgun by LesikStory — see assets/guns/SOURCES.md — at
// real size: a carbine under a metre, a rifle a little over, a pistol a hand
// long, a pump gun just under. The primitives above
// stay as the fallback and as the frame everything hangs off: grip at the
// origin, barrel down -Z, +Y up, `tip` at the muzzle, `support` where the
// left hand goes.
//
// A model is placed by numbers read off it once, not by hand-made offsets:
// `euler` (degrees) turns its own axes into that frame, `length` is the size
// it is scaled to along Z, and `grip`, `muzzle`, `support` and `butt` are
// points given as fractions of its turned bounding box — x 0..1 left to right,
// y 0..1 bottom to top, z 0..1 muzzle to butt (1 = the back face of the
// stock) — so they survive any rescale. A long gun's `support` is the support
// hand's middle knuckle under the handguard (gripNode), and `curl` how far
// each finger joint then closes, both found by ray against the model: the
// knuckle where the palm meets its underside, the joints each closed until
// the next sits a centimetre off it, so the fingers wrap the far side and none
// goes through.
export const GUN_MODELS = {
  // All four are modelled muzzle-toward +Z, top up: half a turn about Y.
  AR:     { file: 'ar-181.glb',       euler: [0, 180, 0], length: 0.86, grip: [0.5, 0.47, 0.83], muzzle: [0.5, 0.77, 0], support: [0.683, 0.574, 0.293], curl: [-30, -15, 61], butt: [0.5, 0.65, 1] },
  SNIPER: { file: 'rl0n-25.glb',      euler: [0, 180, 0], length: 1.12, grip: [0.5, 0.27, 0.81],  muzzle: [0.5, 0.69, 0], support: [1.047, 0.334, 0.489], curl: [-6, 2, 4], butt: [0.5, 0.52, 1] },
  PISTOL: { file: 'absolute-357.glb', euler: [0, 180, 0], length: 0.30, grip: [0.5, 0.45, 0.87],  muzzle: [0.5, 0.72, 0], support: [0.3, 0.2, 0.9] },
  SHOTGUN: { file: 'sci-fi-shotgun.glb', euler: [0, 180, 0], length: 0.95, grip: [0.5, 0.36, 0.79], muzzle: [0.5, 0.72, 0], support: [0.859, 0.356, 0.434], curl: [-30, 11, 18], butt: [0.5, 0.57, 1] },
}
const MODEL_DIR = new URL('../assets/guns/', import.meta.url).href
const LOADS = {}

function loadTemplate(kind, spec) {
  return (LOADS[kind] ??= (async () => {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const gltf = await new GLTFLoader().loadAsync(MODEL_DIR + spec.file)
    const model = gltf.scene
    model.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = false })
    const holder = new THREE.Group()
    holder.name = `${kind.toLowerCase()}-model`
    model.rotation.set(...spec.euler.map(d => d * Math.PI / 180))
    holder.add(model)
    holder.updateMatrixWorld(true)
    let box = new THREE.Box3().setFromObject(model)
    const s = spec.length / (box.max.z - box.min.z)
    model.scale.multiplyScalar(s)
    holder.updateMatrixWorld(true)
    box = new THREE.Box3().setFromObject(model)
    const at = f => new THREE.Vector3(
      box.min.x + f[0] * (box.max.x - box.min.x),
      box.min.y + f[1] * (box.max.y - box.min.y),
      box.min.z + f[2] * (box.max.z - box.min.z))
    const grip = at(spec.grip)
    model.position.sub(grip)
    return {
      holder,
      muzzle: at(spec.muzzle).sub(grip),
      support: at(spec.support).sub(grip),
      butt: spec.butt ? at(spec.butt).sub(grip) : null,
    }
  })())
}

/** Dispose primitive geometries and materials of a fallback gun subtree. */
function disposePrimitiveChildren(g) {
  const mats = new Set()
  const drop = []
  for (const c of g.root.children) {
    if (c === g.tip || c === g.support || c === g.butt) continue
    drop.push(c)
  }
  for (const c of drop) {
    c.traverse(o => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) for (const m of [o.material].flat()) mats.add(m)
    })
    g.root.remove(c)
  }
  for (const m of mats) m.dispose()
}

/**
 * Swap every gun in `guns` (a body's { AR, SNIPER, PISTOL, SHOTGUN }) onto its model,
 * once the file has loaded. A missing file leaves the primitive in place.
 * Only the local player clones gun materials (for main.js fadeBody); remote
 * avatars and bots never fade, so they share the cached template materials.
 */
export async function dressGuns(guns, player = null) {
  const cloneMats = player ? player.local !== false : true
  const jobs = Object.entries(guns).map(async ([kind, g]) => {
    const spec = GUN_MODELS[kind]
    if (!spec || g.dressed || player?.disposed) return
    let tpl
    try {
      tpl = await loadTemplate(kind, spec)
    } catch {
      console.info(`[guns] no ${spec.file}: keeping the primitive ${kind}`)
      return
    }
    if (g.dressed || player?.disposed) return
    const holder = tpl.holder.clone(true)
    if (cloneMats) {
      g.ownMats ??= []
      holder.traverse(o => {
        if (!o.isMesh || !o.material) return
        const mats = [o.material].flat().map(m => { const c = m.clone(); g.ownMats.push(c); return c })
        o.material = mats.length === 1 ? mats[0] : mats
      })
    }
    disposePrimitiveChildren(g)
    g.root.add(holder)
    g.tip.position.copy(tpl.muzzle)
    g.tip.visible = false
    g.support.position.copy(tpl.support)
    if (spec.curl) g.support.userData.curl = spec.curl.map(c => c * D2R)
    if (tpl.butt && g.butt) g.butt.position.copy(tpl.butt)
    g.dressed = true
  })
  await Promise.all(jobs)
}
