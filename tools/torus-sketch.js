// TORUS sketch: inside a wheel. The room is a ring of square tube, like a
// station's habitat ring, and optionally spokes to a hub in the middle. See
// torus-sketch.html.
//
// The ring is drawn as the game would have to build it: N flat panels round
// the loop, so every wall is a plane and every join a shallow crease of
// 360/N degrees that the crawl swings over the way it already swings round a
// seam. The outer wall (the tread) curves UP ahead of you, so the ring itself
// is the cover: from any spot you see an arc of it and no more, and the two
// gates, half a turn apart, never see each other. There are two ways round.
//
// The wheel's axis is y; the cyan gate is on the tread at -z, amber at +z.
// Amber's half is cyan's turned half a turn about x, (x, y, z) -> (x, -y, -z),
// which maps the ring, the spokes and the cubes onto themselves.
import { THREE, sketch, G, V, CYAN, AMBER, mulberry32, randomTurn, px, mats, fmt, ZFOV, deg } from './sketch-kit.js'

const radial = th => V(Math.cos(th), 0, Math.sin(th))
const tangent = th => V(-Math.sin(th), 0, Math.cos(th))
const turn = v => V(v.x, -v.y, -v.z)
const QX = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI)
const CYAN_AT = -Math.PI / 2, AMBER_AT = Math.PI / 2

/**
 * Spoke angles, symmetric under the half-turn (theta -> -theta) and never at
 * a gate: 2 across the gate line, 3 with one opposite... none at +-90 deg.
 */
function spokeAngles(S) {
  if (!S) return []
  const off = S % 4 === 0 ? Math.PI / S : 0
  return Array.from({ length: S }, (_, j) => off + (2 * Math.PI * j) / S)
}

/**
 * One polygon wall round the axis: N panels whose planes sit `R` from the
 * axis, from y0 to y1, facing in (toward the axis, sign -1) or out (+1).
 * `holes` are spokes [{ at, w, h }] that pass through it: each panel is cut
 * into the pieces round a spoke's mouth.
 */
function ringWall(k, parent, R, N, y0, y1, sign, mat, holes = [], rot = 0) {
  const half = Math.PI / N, c = R * Math.tan(half)
  const outline = mats.seam
  for (let i = 0; i < N; i++) {
    const th = (2 * Math.PI * i) / N + rot, r = radial(th), t = tangent(th)
    const P = (u, y) => r.clone().multiplyScalar(R).addScaledVector(t, u).setY(y)
    const n = r.clone().multiplyScalar(sign)
    // Where each spoke's mouth crosses this panel, in u.
    const cuts = []
    for (const h of holes) {
      const d = th - h.at, cd = Math.cos(d)
      if (cd < 0.3) continue
      const u0 = Math.max(-c, (-h.w / 2 - R * Math.sin(d)) / cd), u1 = Math.min(c, (h.w / 2 - R * Math.sin(d)) / cd)
      if (u1 > u0 + 1e-3) cuts.push([u0, u1, h.h])
    }
    const rect = (ua, ub, ya, yb) => ub - ua > 1e-3 && yb - ya > 1e-3 && k.poly(parent, [P(ua, ya), P(ub, ya), P(ub, yb), P(ua, yb)], n, mat)
    if (!cuts.length) {
      const m = rect(-c, c, y0, y1)
      m.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([P(-c, y0), P(c, y0), P(c, y1), P(-c, y1)]), outline))
      continue
    }
    const [u0, u1, hh] = cuts[0]
    rect(-c, u0, y0, y1); rect(u1, c, y0, y1)
    rect(u0, u1, y0, -hh / 2); rect(u0, u1, hh / 2, y1)
  }
}

/** The flat side walls: trapezoids between the inner and outer polygons, a window band between. */
function sideWalls(k, parent, Ri, Ro, N, Y, mat, glass, windows) {
  const half = Math.PI / N
  const ri = Ri / Math.cos(half), ro = Ro / Math.cos(half)
  for (const s of [-1, 1]) {
    const n = V(0, -s, 0)
    for (let i = 0; i < N; i++) {
      const a = (2 * Math.PI * i) / N - half, b = a + 2 * half
      const at = (f, th) => radial(th).multiplyScalar(ri + (ro - ri) * f).setY(s * Y)
      const band = (f0, f1, m) => k.poly(parent, [at(f0, a), at(f0, b), at(f1, b), at(f1, a)], n, m)
      if (windows) { band(0, 0.4, mat); band(0.4, 0.6, glass); band(0.6, 1, mat) }
      else band(0, 1, mat)
    }
  }
}

/** A spoke: a square tube along `at`, between the hub's wall and the ring's inner wall. */
function spoke(k, parent, at, w, h, Rh, Nh, Ri, N, mat, hubRot = 0) {
  const r = radial(at), t = tangent(at)
  // Where the line r * x + t * s meets the polygon of N panels at R, turned by rot.
  const meet = (R, n, s, rot = 0) => {
    const k0 = Math.round(((at - rot) * n) / (2 * Math.PI)), th = (2 * Math.PI * k0) / n + rot
    return (R - s * Math.sin(th - at)) / Math.cos(th - at)
  }
  const P = (x, s, y) => r.clone().multiplyScalar(x).addScaledVector(t, s).setY(y)
  const ends = s => [meet(Rh, Nh, s, hubRot), meet(Ri, N, s)]
  const [a0, a1] = ends(-w / 2), [b0, b1] = ends(w / 2)
  for (const sy of [-1, 1]) {
    k.poly(parent, [P(a0, -w / 2, sy * h / 2), P(a1, -w / 2, sy * h / 2), P(b1, w / 2, sy * h / 2), P(b0, w / 2, sy * h / 2)], V(0, -sy, 0), mat)
  }
  for (const [s, e0, e1] of [[-w / 2, a0, a1], [w / 2, b0, b1]]) {
    k.poly(parent, [P(e0, s, -h / 2), P(e1, s, -h / 2), P(e1, s, h / 2), P(e0, s, h / 2)], t.clone().multiplyScalar(-Math.sign(s)), mat)
  }
}

function build(p, k) {
  const g = k.group
  const Rc = p.radius, W = p.width, Ht = p.height, N = p.segments
  const Ri = Rc - W / 2, Ro = Rc + W / 2, Y = Ht / 2
  const rng = mulberry32(p.seed * 3266489917 + 5)

  // Lit from everywhere: in a ring, every wall is somebody's floor.
  g.add(new THREE.HemisphereLight(0xbfd8ff, 0x5a6a80, 1.1))
  g.add(new THREE.AmbientLight(0x8090a8, 0.6))
  const sun = new THREE.DirectionalLight(0xffffff, 0.9)
  sun.position.set(0.5, 1, 0.3)
  g.add(sun)
  k.starfield(g)

  const tread = mats.grid('#2b3646', '#62b8da')
  const hubSide = mats.grid('#1a2330', '#3f86ab')
  const side = mats.grid('#111b2b', '#2f86ad')
  const glass = new THREE.MeshBasicMaterial({ color: 0x8fd2ec, transparent: true, opacity: 0.07, depthWrite: false })

  // Spokes. Three to a hub, a short drum in the middle; or two straight across
  // the wheel, crossing in a junction no bigger than the spokes themselves:
  // x between the gates, + through them, so the gates look down a spoke.
  const kind = p.spokes, cross = kind.endsWith('cross')
  const angles = kind === 'none' ? [] : kind === 'hub 3' ? spokeAngles(3)
    : kind === '× cross' ? [1, 3, 5, 7].map(i => (i * Math.PI) / 4) : [0, 1, 2, 3].map(i => (i * Math.PI) / 2)
  const S = angles.length
  // A crossing spoke is one inner panel wide and 11 high, as in the game (World._wheel).
  const sw = cross ? 2 * Ri * Math.tan(Math.PI / N) : Math.min(14, Ht - 6), sh = cross ? Math.min(11, Ht - 6) : sw
  const Rh = cross ? sw / 2 : 16, Nh = cross ? 4 : 12, hubRot = cross ? angles[0] : 0, hubY = cross ? sh / 2 : Y
  const spokes = angles.map(at => ({ at, w: sw, h: sh }))
  ringWall(k, g, Ro, N, -Y, Y, -1, tread)
  ringWall(k, g, Ri, N, -Y, Y, 1, hubSide, spokes)
  sideWalls(k, g, Ri, Ro, N, Y, side, glass, p.windows === 'on')
  if (S) {
    for (const sp of spokes) spoke(k, g, sp.at, sw, sh, Rh, Nh, Ri, N, side, hubRot)
    ringWall(k, g, Rh, Nh, -hubY, hubY, -1, hubSide, spokes, hubRot)
    for (const s of [-1, 1]) {
      const rr = Rh / Math.cos(Math.PI / Nh)
      const pts = Array.from({ length: Nh }, (_, i) => radial((2 * Math.PI * i) / Nh - Math.PI / Nh + hubRot).multiplyScalar(rr).setY(s * hubY))
      k.poly(g, pts, V(0, -s, 0), side)
    }
  }

  // Gates on the tread.
  const gateAt = th => radial(th).multiplyScalar(Ro - 0.2)
  for (const [th, color] of [[CYAN_AT, CYAN], [AMBER_AT, AMBER]]) {
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(0.55 * W, 0.5 * Ht), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }))
    gate.position.copy(gateAt(th))
    gate.lookAt(0, 0, 0)
    g.add(gate)
    k.glow(g, radial(th).multiplyScalar(Ro - 3), 0.8 * W, color)
    k.tag(color === CYAN ? 'CYAN GATE' : 'AMBER GATE', radial(th).multiplyScalar(Ro + 10).setY(Y + 6), color)
  }

  // Cubes down the tube: one about every 30 m of the centre line, off-centre
  // across it, cyan's half seeded and amber's turned from it.
  const cubes = []
  const count = Math.max(2, Math.round((Math.PI * Rc) / 30))
  for (let i = 0; i < count; i++) {
    const th = -Math.PI + (Math.PI * (i + 0.5)) / count + (rng() - 0.5) * 0.4 * (Math.PI / count)
    const h = 2.5 + 1.8 * rng()
    const m = h * Math.sqrt(3) + 3
    const a = (rng() * 2 - 1) * Math.max(0, W / 2 - m), b = (rng() * 2 - 1) * Math.max(0, Y - m)
    const c = radial(th).multiplyScalar(Rc + a).setY(b)
    const q = randomTurn(rng)
    cubes.push({ c, h, mesh: k.cube(g, c, h, q) })
    const ct = turn(c)
    cubes.push({ c: ct, h, mesh: k.cube(g, ct, h, QX.clone().multiply(q)) })
  }

  // --- who is where ---
  // Cyan on the tread a little past its gate, heading round toward amber; an
  // amber at the far end of what that tread can see; another half a turn off.
  const onTread = (th, y = 0) => ({ feet: radial(th).multiplyScalar(Ro).setY(y), up: radial(th).negate() })
  const onHub = (th, y = 0) => ({ feet: radial(th).multiplyScalar(Ri).setY(y), up: radial(th) })
  const youAt = CYAN_AT + 0.12
  const re = Ro - G.eye
  const seeArc = Math.acos(Ri / re) + Math.acos(Ri / Ro)           // eye to the farthest tread it sees
  // Across the tube from each other, at the heights where no cube is in the
  // way (the ring is what should cut the line, not a seed's cube).
  g.updateMatrixWorld(true)
  const ray = new THREE.Raycaster(), blocks = cubes.map(cb => cb.mesh)
  let ya = -2, yb = 2
  search: for (const a of [-2, 2, -6, 6, 0, -9, 9]) for (const b of [2, -2, 6, -6, 0, 9, -9]) {
    const e = onTread(youAt, a).feet.addScaledVector(radial(youAt), -G.eye)
    const h = onTread(youAt + seeArc * 0.95, b).feet.addScaledVector(radial(youAt + seeArc * 0.95), -G.head)
    const d = h.clone().sub(e), L = d.length()
    ray.set(e, d.divideScalar(L)); ray.far = L
    if (!ray.intersectObjects(blocks, false).length) { ya = a; yb = b; break search }
  }
  const you = k.pilot(g, onTread(youAt, ya), CYAN)
  const far = k.pilot(g, onTread(youAt + seeArc * 0.95, yb), AMBER)
  const hidden = k.pilot(g, onTread(youAt + Math.PI, 0), AMBER)
  const hub = k.pilot(g, onHub(CYAN_AT + 0.35, 3), CYAN)
  const wallAt = CYAN_AT - 0.25
  const onSide = { feet: radial(wallAt).multiplyScalar(Rc - W * 0.25).setY(-Y), up: V(0, 1, 0) }
  const sider = k.pilot(g, onSide, CYAN)
  k.line(g, you.eye, far.head, 0xff5478)

  // --- numbers ---
  const loop = 2 * Math.PI * Rc
  const treadLine = Math.sqrt(re * re - Ri * Ri) + Math.sqrt(Ro * Ro - Ri * Ri)
  const longest = 2 * Math.sqrt(Ro * Ro - Ri * Ri)
  const horizon = h => Math.sqrt((Ri + h) ** 2 - Ri * Ri)
  const crease = 360 / N, panel = 2 * Ro * Math.tan(Math.PI / N)
  // Gate to gate through the hub: along the ring to a spoke, up it, across
  // the hub, down another, along to the other gate. The best pair.
  const arcTo = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
  let viaHub = Infinity
  for (const i of spokes) for (const j of spokes) {
    if (i === j) continue
    const hubCross = 2 * Rh * Math.sin(arcTo(i.at, j.at) / 2)
    viaHub = Math.min(viaHub, (arcTo(CYAN_AT, i.at) + arcTo(AMBER_AT, j.at)) * Rc + W + 2 * (Ri - Rh) + hubCross)
  }
  const stats = [
    ['ring · section', `${Rc} m · ${W} × ${Ht} m`],
    ['the loop, centre line', `${fmt(loop)} m`],
    ['gate to gate, either way', `${fmt(loop / 2)} m · ${fmt(loop / 2 / G.jump)} s in the air`],
    ['tread sees ahead', `${fmt(treadLine)} m · ${fmt(deg(seeArc))}° of ring`],
    kind === '+ cross'
      ? ['gates see each other', `yes, down the spokes · ${fmt(2 * Ro)} m`, 'warn']
      : ['gates see each other', deg(seeArc) < 180 ? 'no' : 'yes', deg(seeArc) < 180 ? 'good' : 'warn'],
    ['longest line in the tube', `${fmt(longest)} m`],
    ['a body there, 4x', `${fmt(px(treadLine, G.zoom))} px`],
    ['hub-side horizon', `${fmt(horizon(G.eye))} m eye · ${fmt(horizon(G.centre + G.camUp))} m cam`],
    ['seams', `${N} · ${fmt(crease, 1)}° each · ${fmt(panel)} m panels`, crease > 30 ? 'warn' : ''],
    ['spokes', S ? `${cross ? '2 crossing' : S} · ${fmt(Ri - Rh)} m arms · ${fmt(sw)} × ${fmt(sh)} m` : 'none'],
    [cross ? 'gate→cross→gate' : 'gate→hub→gate', S ? `${fmt(viaHub)} m vs ${fmt(loop / 2)} round` : '–'],
    ['cubes', `${cubes.length} · ${fmt(loop / cubes.length)} m apart`],
  ]
  return { Rc, Ri, Ro, Y, W, N, S, Rh, spokes, you, far, hidden, hub, sider, youAt, cubes, stats, background: 0x03050a }
}

sketch({
  title: 'TORUS · SKETCH',
  sliders: [
    { id: 'radius', label: 'radius', min: 40, max: 140, step: 1, value: 58, fmt: v => `${v} m` },
    { id: 'width', label: 'width', min: 16, max: 44, step: 2, value: 22, fmt: v => `${v} m` },
    { id: 'height', label: 'height', min: 14, max: 44, step: 2, value: 18, fmt: v => `${v} m` },
    { id: 'segments', label: 'panels', list: [8, 12, 16, 24, 32, 48, 96], value: 24 },
    { id: 'seed', label: 'seed', min: 1, max: 32, step: 1, value: 1 },
  ],
  toggles: [
    { id: 'spokes', label: 'spokes', options: ['none', 'hub 3', '× cross', '+ cross'], value: '× cross' },
    { id: 'windows', label: 'windows', options: ['on', 'off'], value: 'on' },
  ],
  views: [
    { name: 'OVERVIEW', caption: 'the wheel, its near side wall cut away',
      go: (P, c) => c.orbit(45, { target: V(0, -P.Y, 0), r: P.Ro * 2.6, theta: 0.35, phi: 0.62 }) },
    { name: 'TOP', caption: 'down the axis', halos: true, go: (P, c) => c.orbit(40, { target: V(), r: P.Ro * 3.3, theta: 0, phi: 0.0001 }) },
    { name: 'TREAD', caption: 'on the tread, heading round: the floor curves up ahead',
      go: (P, c) => c.third(P.you.feet, P.you.up, tangent(P.youAt)) },
    { name: 'TREAD 4X', caption: 'zoomed on the farthest amber the tread can see',
      go: (P, c) => c.eye(P.you.eye, P.far.head, P.you.up, ZFOV) },
    { name: 'HUB SIDE', caption: 'on the inner wall: it falls away, the horizon is close',
      go: (P, c) => c.third(P.hub.feet, P.hub.up, tangent(CYAN_AT + 0.35)) },
    { name: 'SIDE WALL', caption: 'on a side wall: the ring wheels round you',
      go: (P, c) => c.third(P.sider.feet, P.sider.up, tangent(CYAN_AT - 0.25)) },
    { name: 'SPOKE', caption: 'from the tube, up a spoke to the hub', when: P => P.S > 0,
      go: (P, c) => {
        const at = P.spokes[0].at
        c.eye(radial(at).multiplyScalar(P.Ri + 9).setY(-1.5), V(0, -1.5, 0), V(0, 1, 0))
      } },
  ],
  build,
})
