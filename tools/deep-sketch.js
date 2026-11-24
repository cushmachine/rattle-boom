// DEEP sketch: an asteroid field in open space, the first map with no walls.
// Miss your jump and you drift out past the edge of the field, and past the
// boundary you are lost. See deep-sketch.html.
//
// The field is a flattened egg, long between the two homes (a big anchor rock
// at each end, where the gates would be), denser in the core than at the
// fringe, which is what makes the edge the dangerous place. Cyan's half is
// seeded; amber's is cyan's turned half a turn about the x axis, as on LANE,
// so neither side is dealt the worse half.
//
// Every rock is a cube turned at random, as on every map but Blocks: the
// asteroid read comes from the light (one hard sun, a planet's bounce) and the
// sky, not from the shape.
import { THREE, sketch, G, V, CYAN, AMBER, mulberry32, randomTurn, px, fmt, clamp } from './sketch-kit.js'

const GAP = 6                 // m clear between two rocks' bounding spheres
const ANCHOR = 9              // half-side of a home rock
const SUN = V(0.4, 0.5, -0.75).normalize()
const PLANET = { dir: V(-0.25, -0.92, 0.3).normalize(), dist: 8000, r: 2600 }
const turn = v => V(v.x, -v.y, -v.z)              // half a turn about x
const QX = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI)

const rockMat = new THREE.MeshLambertMaterial({ color: 0x77706a, flatShading: true })
const homeMat = new THREE.MeshLambertMaterial({ color: 0x5f6f80, flatShading: true })

function planetTexture(rng) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256
  const g = c.getContext('2d')
  const bands = ['#c9a27a', '#a8774f', '#e0c9a6', '#8c5a3c', '#d6b48c', '#b88a62', '#efdcc0']
  let y = 0
  while (y < 256) {
    const h = 6 + rng() * 26
    g.fillStyle = bands[(rng() * bands.length) | 0]
    g.fillRect(0, y, 512, h + 1)
    y += h
  }
  for (let i = 0; i < 2400; i++) {          // streaks, so the bands are not ruled lines
    g.fillStyle = `rgba(${rng() < 0.5 ? '255,240,220' : '90,50,30'},${0.05 + rng() * 0.08})`
    g.fillRect(rng() * 512, rng() * 256, 20 + rng() * 90, 1 + rng() * 2)
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A cube's extent along unit u: its half-width projected on the line. */
function support(rock, u) {
  const e = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)].map(a => a.applyQuaternion(rock.q))
  return rock.h * e.reduce((s, a) => s + Math.abs(a.dot(u)), 0)
}
/** How far apart two rocks are along the line between their centres. */
function hop(a, b) {
  const d = b.c.clone().sub(a.c), L = d.length()
  d.divideScalar(L)
  return Math.max(0, L - support(a, d) - support(b, d))
}
/** The face of a turned cube most along `dir`: its centre, normal and in-face axes. */
function faceToward(rock, dir) {
  const axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)].map(a => a.applyQuaternion(rock.q))
  let best = null
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    const n = axes[i].clone().multiplyScalar(s), dot = n.dot(dir)
    if (!best || dot > best.dot) best = { dot, n, t1: axes[(i + 1) % 3], t2: axes[(i + 2) % 3] }
  }
  best.centre = rock.c.clone().addScaledVector(best.n, rock.h)
  best.at = (u, v) => best.centre.clone().addScaledVector(best.t1, u * rock.h).addScaledVector(best.t2, v * rock.h)
  return best
}
/** Distance along a ray from o (inside) to the ellipsoid with semi-axes e. */
function exitDist(o, d, e) {
  const ox = o.x / e.x, oy = o.y / e.y, oz = o.z / e.z, dx = d.x / e.x, dy = d.y / e.y, dz = d.z / e.z
  const A = dx * dx + dy * dy + dz * dz, B = 2 * (ox * dx + oy * dy + oz * dz), C = ox * ox + oy * oy + oz * oz - 1
  return (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A)
}

function build(p, k) {
  const g = k.group
  const L = p.length, E = V(0.34 * L, 0.24 * L, L / 2)     // the field's semi-axes
  const M = p.margin, B = E.clone().addScalar(M)            // the boundary's
  const rng = mulberry32(p.seed * 2246822519 + 3)
  const rho = c => V(c.x / E.x, c.y / E.y, c.z / E.z).length()

  // --- sky ---
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.8)
  sun.position.copy(SUN)
  g.add(sun)
  g.add(new THREE.HemisphereLight(0x1b2a3e, p.planet === 'on' ? 0x6b4a30 : 0x10141c, 0.45))
  k.starfield(g)
  k.glow(g, SUN.clone().multiplyScalar(20000), 2600, 0xfff0d8)
  k.glow(g, SUN.clone().multiplyScalar(20000), 600, 0xffffff)
  let planet = null
  if (p.planet === 'on') {
    planet = new THREE.Mesh(new THREE.SphereGeometry(PLANET.r, 96, 48),
      new THREE.MeshLambertMaterial({ map: planetTexture(mulberry32(11)), fog: false }))
    planet.position.copy(PLANET.dir).multiplyScalar(PLANET.dist)
    planet.rotation.set(Math.PI / 2 - 0.3, 0, 0.35) // the bands across the view, not a pole at the field
    g.add(planet)
  }

  // --- rocks ---
  const rocks = []
  const reach = r => r.h * Math.sqrt(3)
  const clear = (c, h) => rocks.every(o => c.distanceTo(o.c) >= h * Math.sqrt(3) + reach(o) + GAP)
  const add = (c, h, q, mat, team) => {
    const r = { c, h, q, team, mesh: k.cube(g, c, h, q, mat) }
    r.mesh.userData.rock = r
    rocks.push(r)
    return r
  }
  const addPair = (c, h, q, mat = rockMat) => {
    const a = add(c, h, q, mat, 0)
    const b = add(turn(c), h, QX.clone().multiply(q), mat, 1)
    return [a, b]
  }
  const [homeC, homeA] = addPair(V(0, 0, -(E.z - ANCHOR * 1.6)), ANCHOR, randomTurn(rng), homeMat)
  const want = Math.round(p.rocks / 2)
  let made = 0
  for (let tries = 0; made < want && tries < want * 400; tries++) {
    // Uniform in the cyan half of the egg, kept more often near the middle.
    const u = V(rng() * 2 - 1, rng() * 2 - 1, -rng())
    if (u.lengthSq() > 1) continue
    const c = V(u.x * E.x, u.y * E.y, u.z * E.z)
    if (rng() > 1 - 0.6 * u.lengthSq()) continue
    const h = 2.5 + (p.size / 2 - 2.5) * rng() ** 1.6
    if (!clear(c, h) || c.distanceTo(turn(c)) < 2 * h * Math.sqrt(3) + GAP) continue
    if (!clear(turn(c), h)) continue
    addPair(c, h, randomTurn(rng))
    made++
  }
  const field = rocks.filter(r => r.mesh.material === rockMat)

  // The boundary: in the overview only.
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0xff5478, wireframe: true, transparent: true, opacity: 0.07, fog: false }))
  shell.scale.copy(B)
  g.add(shell)
  k.tag('CYAN HOME', homeC.c.clone().add(V(0, 16, 0)), CYAN)
  k.tag('AMBER HOME', homeA.c.clone().add(V(0, 16, 0)), AMBER)
  g.updateMatrixWorld(true)

  // --- who is where ---
  const stand = (rock, dir, u = 0, v = 0) => {
    const f = faceToward(rock, dir)
    return { feet: f.at(u, v), up: f.n, face: f }
  }
  const cyanSide = field.filter(r => r.team === 0)
  const core = cyanSide.reduce((a, b) => (rho(a.c) < rho(b.c) ? a : b))
  const fringe = cyanSide.reduce((a, b) => (rho(a.c) > rho(b.c) ? a : b))
  const out = fringe.c.clone().divide(E).divide(E).normalize()    // the egg's outward normal there
  const you = k.pilot(g, stand(core, V(0, 1, 0), 0.3, -0.3), CYAN)
  const edge = k.pilot(g, stand(fringe, out, 0.2, 0.2), CYAN)
  const home = k.pilot(g, stand(homeC, V(0, 1, 0), 0, -0.5), CYAN)
  const enemyRock = field.filter(r => r.team === 1).reduce((a, b) => (rho(a.c) < rho(b.c) ? a : b))
  const enemy = k.pilot(g, stand(enemyRock, you.centre.clone().sub(enemyRock.c)), AMBER)
  // The rock furthest out toward the planet, on its face that way.
  const low = cyanSide.reduce((a, b) => (a.c.clone().divide(E).dot(PLANET.dir) > b.c.clone().divide(E).dot(PLANET.dir) ? a : b))
  const under = k.pilot(g, stand(low, PLANET.dir, 0, 0), CYAN)
  const others = rocks.filter(r => r !== core)
  const next = others.reduce((a, b) => (hop(core, a) < hop(core, b) ? a : b))
  k.line(g, you.centre, next.c, CYAN)

  // A miss: straight out from the fringe rock, until the boundary takes you.
  const missDist = exitDist(edge.centre, edge.up, B)
  const lost = edge.centre.clone().addScaledVector(edge.up, missDist)
  k.line(g, edge.centre, lost, 0xff5478)
  const marker = new THREE.Mesh(new THREE.SphereGeometry(2.5, 16, 8), new THREE.MeshBasicMaterial({ color: 0xff5478, fog: false }))
  marker.position.copy(lost)
  g.add(marker)
  k.tag(`LOST · ${fmt(missDist / G.jump, 1)} s`, lost.clone().add(V(0, 7, 0)), '#ff8aa6')

  // --- numbers ---
  // Hops: the nearest rock to each, and the longest hop you must take to
  // reach every rock at all (the widest edge of the minimum spanning tree).
  const nn = rocks.map(a => Math.min(...rocks.filter(b => b !== a).map(b => hop(a, b)))).sort((a, b) => a - b)
  const median = nn[nn.length >> 1]
  const inTree = new Set([rocks[0]]), best = new Map(rocks.map(r => [r, hop(rocks[0], r)]))
  let widest = 0
  while (inTree.size < rocks.length) {
    let pick = null
    for (const r of rocks) if (!inTree.has(r) && (!pick || best.get(r) < best.get(pick))) pick = r
    widest = Math.max(widest, best.get(pick))
    inTree.add(pick)
    for (const r of rocks) if (!inTree.has(r)) best.set(r, Math.min(best.get(r), hop(pick, r)))
  }
  // Void odds: from random places on random rocks, a jump in a random
  // direction off the face. Players aim at things; this is how much of the sky
  // round you is nothing, which is what a fumbled jump finds.
  const ray = new THREE.Raycaster()
  const meshes = rocks.map(r => r.mesh)
  const odds = { core: [0, 0], fringe: [0, 0] }
  const prng = mulberry32(99)
  for (let i = 0; i < 900; i++) {
    const r = rocks[(prng() * rocks.length) | 0]
    const f = faceToward(r, V(prng() * 2 - 1, prng() * 2 - 1, prng() * 2 - 1).normalize())
    const o = f.at(prng() * 1.6 - 0.8, prng() * 1.6 - 0.8).addScaledVector(f.n, G.centre)
    const d = V(prng() * 2 - 1, prng() * 2 - 1, prng() * 2 - 1)
    if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) { i--; continue }
    d.normalize()
    if (d.dot(f.n) < 0) d.negate()
    ray.set(o, d)
    ray.far = exitDist(o, d, B)
    const hit = ray.intersectObjects(meshes, false).length > 0
    const bin = odds[rho(r.c) > 0.6 ? 'fringe' : 'core']
    bin[0] += hit ? 0 : 1; bin[1]++
  }
  const pv = ([v, n]) => (n ? `${Math.round((100 * v) / n)}%` : '–')
  const brake = (G.jump * G.jump) / (2 * G.thrust)
  const steer = t => 0.5 * G.thrust * t * t
  const tMedian = median / G.jump
  const stats = [
    ['field', `${fmt(2 * E.z)} × ${fmt(2 * E.x)} × ${fmt(2 * E.y)} m`],
    ['rocks', `${rocks.length} (2 homes)`],
    ['nearest rock, median', `${fmt(median)} m · ${fmt(tMedian, 1)} s`],
    ['longest hop to reach all', `${fmt(widest)} m · ${fmt(widest / G.jump, 1)} s`, widest > 45 ? 'warn' : ''],
    ['A/D steer, median hop', `${fmt(steer(tMedian), 1)} m`],
    ['random jump is void: core', pv(odds.core)],
    ['…fringe', pv(odds.fringe), 'warn'],
    ['outward miss, fringe', `${fmt(missDist)} m · ${fmt(missDist / G.jump, 1)} s to lost`],
    ['stop a miss (A/D side-on)', `needs ${fmt(brake)} m · has ${fmt(missDist)}`],
    ['home to home', `${fmt(homeC.c.distanceTo(homeA.c))} m`],
    ['body across the field, 4x', `${fmt(px(homeC.c.distanceTo(homeA.c) * 0.7, G.zoom))} px`],
  ]
  return {
    L, E, rocks, you, edge, home, under, enemy, next, lost, planet, stats, background: 0x000000,
    onView: (v, mode) => { shell.visible = marker.visible = mode === 'orbit' },
  }
}

sketch({
  title: 'DEEP · SKETCH',
  sliders: [
    { id: 'length', label: 'length', min: 120, max: 280, step: 10, value: 180, fmt: v => `${v} m` },
    { id: 'rocks', label: 'rocks', min: 16, max: 70, step: 2, value: 36 },
    { id: 'size', label: 'biggest', min: 8, max: 22, step: 1, value: 14, fmt: v => `${v} m` },
    { id: 'margin', label: 'margin', min: 0, max: 80, step: 5, value: 25, fmt: v => `${v} m` },
    { id: 'seed', label: 'seed', min: 1, max: 32, step: 1, value: 1 },
  ],
  toggles: [{ id: 'planet', label: 'planet', options: ['on', 'off'], value: 'on' }],
  views: [
    { name: 'OVERVIEW', caption: 'the field, its homes, and the boundary past which you are lost',
      go: (P, c) => c.orbit(45, { target: V(0, -5, 0), r: P.L * 1.9, theta: 0.75, phi: 1.1 }) },
    { name: 'SIDE', caption: 'from the side: a miss off the fringe, and where it ends',
      go: (P, c) => c.orbit(18, { target: V(0, 0, 0), r: P.L * 4.6, theta: Math.PI / 2, phi: Math.PI / 2 - 0.0001 }) },
    { name: 'CORE', caption: 'in the core: rock in most directions',
      go: (P, c) => c.third(P.you.feet, P.you.up, V(0, 0, 1)) },
    { name: 'FRINGE', caption: 'on the fringe: the field below you, nothing above',
      go: (P, c) => c.third(P.edge.feet, P.edge.up, P.edge.feet.clone().negate()) },
    { name: 'HOP', caption: 'the nearest rock from the core, at 1x',
      go: (P, c) => c.third(P.you.feet, P.you.up, P.next.c.clone().sub(P.you.feet), P.next.c) },
    { name: 'HOME', caption: 'the cyan home rock, looking up the field',
      go: (P, c) => c.third(P.home.feet, P.home.up, V(0, 0, 1), V(0, 0, 0)) },
    { name: 'PLANET', caption: 'under the field: the planet overhead, the one fixed thing in the sky', when: P => !!P.planet,
      go: (P, c) => {
        // Pitched halfway between the rock's horizon and the planet, to get both.
        const d = V(0, 0, 1).addScaledVector(P.under.up, -P.under.up.z).normalize()
        const to = P.planet.position.clone().sub(P.under.feet).normalize()
        c.third(P.under.feet, P.under.up, d, P.under.feet.clone().addScaledVector(d.multiplyScalar(1.4).add(to).normalize(), 200))
      } },
    { name: 'ENEMY', caption: 'the nearest amber pilot, from the core',
      go: (P, c) => c.third(P.you.feet, P.you.up, P.enemy.centre.clone().sub(P.you.feet), P.enemy.centre) },
  ],
  build,
})
