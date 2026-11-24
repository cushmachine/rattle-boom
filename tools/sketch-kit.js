// The map sketches' shared frame (fog-, deep- and torus-sketch.html): plain
// geometry to scale, pilots 1.8 m tall, a handful of fixed views, sliders for
// the numbers being argued about, and the numbers that matter beside them.
// Nothing here is game code. Same idea as tools/lane-sketch.js, which came
// first and stands alone.
//
// A sketch is sketch({ title, sliders, toggles, views, build }):
//   build(p, kit)  makes the map into kit.group from the control values p and
//                  returns P: whatever its views need, plus P.stats (rows of
//                  [label, value, 'warn' | 'good' | '']), P.fog (a THREE fog,
//                  used by views marked fog: true) and P.background.
//   views          [{ name, caption, fog, go(P, cam), when(P) }]
import * as THREE from 'three'
export { THREE }

export const CYAN = 0x2fd8ff, AMBER = 0xffa42e
// The game's numbers (src/config.js, camera.js), for distances and times.
export const G = {
  jump: 14,          // m/s (18 until the slower pace, 2026-11-24)
  crawl: 3, run: 4.5, // m/s
  thrust: 2.7,       // m/s^2, A/D (and on DEEP W/S) in flight, no limit
  fov: 72, zoom: 4, zoomAR: 1.75,
  centre: 0.9,       // body centre off the face: where an unzoomed round leaves from
  eye: 1.6, head: 1.8,
  camUp: 1.5, camBack: 6, // third-person camera over the centre, and back
  arKill: 0.4,       // s: five rounds at ten a second
}
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg
export { rad, deg }
export const ZFOV = deg(2 * Math.atan(Math.tan(rad(G.fov / 2)) / G.zoom))
/** A 1.8 m body at d metres, in pixels tall on this screen, at a zoom. */
export const px = (d, zoom = 1) => G.head / (2 * d * Math.tan(rad(G.fov / 2)) / zoom) * innerHeight
export const clamp = THREE.MathUtils.clamp
export const fmt = (x, d = 0) => Number.isFinite(x) ? x.toFixed(d) : '–'

export function mulberry32(a) {
  a = a >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** A uniformly random rotation (Shoemake). */
export function randomTurn(rng) {
  const u1 = rng(), u2 = rng() * 2 * Math.PI, u3 = rng() * 2 * Math.PI
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1)
  return new THREE.Quaternion(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3))
}

// A 10 m grid: in a room with no up, distance is read off lines. One canvas
// per (fill, line) pair.
const grids = new Map()
function gridTex(fill, line) {
  const key = fill + line
  if (grids.has(key)) return grids.get(key)
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = fill; g.fillRect(0, 0, 64, 64)
  g.strokeStyle = line; g.lineWidth = 2; g.strokeRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  grids.set(key, t)
  return t
}
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
})()

export const mats = {
  rock: new THREE.MeshLambertMaterial({ color: 0x66788f, flatShading: true }),
  edge: new THREE.LineBasicMaterial({ color: 0x8fd2ec, transparent: true, opacity: 0.45 }),
  seam: new THREE.LineBasicMaterial({ color: 0x8fd2ec, transparent: true, opacity: 0.25 }),
  /** Walls: a 10 m grid of `line` on `fill`. */
  grid: (fill = '#0c1626', line = '#2a7fa3') => new THREE.MeshLambertMaterial({ map: gridTex(fill, line) }),
}

export function sketch(spec) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  document.body.prepend(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(G.fov, innerWidth / innerHeight, 0.05, 60000)

  // --- the panel --------------------------------------------------------------
  const ui = document.createElement('div')
  ui.id = 'ui'
  ui.innerHTML = `<h1>${spec.title}</h1><div class="views"></div><div class="controls"></div><dl></dl>
    <div class="tip">${spec.tip ?? 'drag to look · wheel to zoom · number keys pick a view'}</div>`
  document.body.append(ui)
  const caption = document.createElement('div')
  caption.id = 'caption'
  document.body.append(caption)
  const controls = ui.querySelector('.controls'), statsEl = ui.querySelector('dl'), viewsEl = ui.querySelector('.views')

  const q = new URLSearchParams(location.search)
  const p = {}
  const sliders = (spec.sliders ?? []).map(s => {
    const label = document.createElement('label')
    const n = s.list ? s.list.length - 1 : null
    label.innerHTML = `${s.label} <input type="range" min="${s.list ? 0 : s.min}" max="${s.list ? n : s.max}" step="${s.list ? 1 : s.step}"><b></b>`
    const input = label.querySelector('input'), out = label.querySelector('b')
    const set = v => { input.value = s.list ? Math.max(0, s.list.indexOf(+v)) : v }
    set(q.has(s.id) ? q.get(s.id) : s.value)
    const read = () => {
      const v = s.list ? s.list[+input.value] : +input.value
      p[s.id] = v
      out.textContent = s.fmt ? s.fmt(v) : v
    }
    read()
    input.oninput = () => { read(); rebuild() }
    controls.append(label)
    return { read }
  })
  for (const t of spec.toggles ?? []) {
    const row = document.createElement('div')
    row.className = 'seg'
    row.innerHTML = `${t.label}<div></div>`
    const btns = t.options.map(o => {
      const b = document.createElement('button')
      b.textContent = o
      b.onclick = () => { p[t.id] = o; mark(); rebuild() }
      row.lastChild.append(b)
      return b
    })
    const mark = () => btns.forEach((b, i) => b.classList.toggle('on', t.options[i] === p[t.id]))
    p[t.id] = t.options.includes(q.get(t.id)) ? q.get(t.id) : t.value
    mark()
    controls.append(row)
  }

  // --- what a build makes ------------------------------------------------------
  let group = null, P = null
  const tags = [], halos = [], lines = []

  function addEdges(m, geo, mat = mats.edge) {
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), mat))
    return m
  }
  const kit = {
    get group() { return group },
    scene, camera, renderer,
    /** A solid box between two corners, lined up with the axes. */
    box(parent, lo, hi, mat = mats.rock) {
      const geo = new THREE.BoxGeometry(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
      const m = addEdges(new THREE.Mesh(geo, mat), geo)
      m.position.copy(lo).add(hi).multiplyScalar(0.5)
      parent.add(m)
      return m
    },
    /** A cube of half-side h at c, turned by quat. */
    cube(parent, c, h, quat = null, mat = mats.rock) {
      const geo = new THREE.BoxGeometry(2 * h, 2 * h, 2 * h)
      const m = addEdges(new THREE.Mesh(geo, mat), geo)
      m.position.copy(c)
      if (quat) m.quaternion.copy(quat)
      parent.add(m)
      return m
    },
    /**
     * A flat convex polygon, front face along n (the winding is fixed to suit),
     * its UVs in tens of metres so the grid texture lands at 10 m.
     */
    poly(parent, pts, n, mat, { outline = null } = {}) {
      const a = pts[0], e1 = pts[1].clone().sub(a).normalize(), e2 = n.clone().cross(e1)
      const ab = pts[1].clone().sub(a), ac = pts[2].clone().sub(a)
      const flip = ab.cross(ac).dot(n) < 0
      const order = flip ? [...pts].reverse() : pts
      const pos = [], uv = []
      for (let i = 1; i + 1 < order.length; i++) {
        for (const v of [order[0], order[i], order[i + 1]]) {
          pos.push(v.x, v.y, v.z)
          const d = v.clone().sub(a)
          uv.push(d.dot(e1) / 10, d.dot(e2) / 10)
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, mat)
      if (outline) m.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), outline))
      parent.add(m)
      return m
    },
    /** The six walls of a box room, each seen from inside and culled from outside. */
    room(parent, lo, hi, mat) {
      const c = lo.clone().add(hi).multiplyScalar(0.5)
      const corner = (x, y, z) => V(x ? hi.x : lo.x, y ? hi.y : lo.y, z ? hi.z : lo.z)
      const faces = [
        [V(1, 0, 0), [0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]],
        [V(-1, 0, 0), [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
        [V(0, 1, 0), [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
        [V(0, -1, 0), [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]],
        [V(0, 0, 1), [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
        [V(0, 0, -1), [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
      ]
      for (const [n, ...cs] of faces) kit.poly(parent, cs.map(k => corner(...k)), n, mat)
      return c
    },
    /** A pilot: 1.8 m, feet on a face whose normal is `up`, in a team colour. */
    pilot(parent, { feet, up }, color) {
      up = up.clone().normalize()
      const g = new THREE.Group()
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 4, 8), new THREE.MeshBasicMaterial({ color }))
      body.position.y = 0.9
      g.add(body)
      g.position.copy(feet)
      g.quaternion.setFromUnitVectors(V(0, 1, 0), up)
      // A halo, so a body 200 m off is a dot you can find in the overview.
      const halo = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, fog: false }))
      halo.position.y = 0.9
      g.add(halo)
      halos.push(halo)
      parent.add(g)
      const at = h => feet.clone().addScaledVector(up, h)
      return { feet: feet.clone(), up, centre: at(G.centre), eye: at(G.eye), head: at(G.head - 0.15), mesh: g }
    },
    /** A label over a point. Orbit views only, unless `always`. */
    tag(text, pos, color, always = false) {
      const el = document.createElement('div')
      el.className = 'tag'; el.textContent = text
      el.style.color = typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color
      document.body.append(el)
      tags.push({ el, pos: pos.clone(), always })
    },
    /** A dashed line, orbit views only; or a solid unfogged one, always (a tracer). */
    line(parent, a, b, color, { solid = false } = {}) {
      const mat = solid
        ? new THREE.LineBasicMaterial({ color, fog: false, transparent: true, opacity: 0.9 })
        : new THREE.LineDashedMaterial({ color, dashSize: 2, gapSize: 1.5, fog: false })
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), mat)
      l.computeLineDistances()
      parent.add(l)
      if (!solid) lines.push(l)
      return l
    },
    /** A soft additive glow. */
    glow(parent, pos, size, color, { fog = false } = {}) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog,
      }))
      s.position.copy(pos); s.scale.setScalar(size)
      parent.add(s)
      return s
    },
    /** Stars on a far sphere, never fogged. */
    starfield(parent, n = 3000, r = 30000, rng = mulberry32(7)) {
      const pos = [], col = []
      for (let i = 0; i < n; i++) {
        const z = 2 * rng() - 1, a = 2 * Math.PI * rng(), s = Math.sqrt(1 - z * z)
        pos.push(r * s * Math.cos(a), r * z, r * s * Math.sin(a))
        const b = 0.35 + 0.65 * rng() ** 3, warm = rng()
        col.push(b * (0.85 + 0.15 * warm), b * 0.92, b * (1 - 0.15 * warm))
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false }))
      parent.add(pts)
      return pts
    },
  }

  // --- camera: orbit from outside, or someone's eyes ---------------------------
  const orbit = { target: V(), r: 400, theta: 0.9, phi: 1.05 }
  let mode = 'orbit'
  function placeOrbit() {
    const { target, r, theta, phi } = orbit
    camera.up.set(0, 1, 0)
    camera.position.set(target.x + r * Math.sin(phi) * Math.sin(theta), target.y + r * Math.cos(phi), target.z + r * Math.sin(phi) * Math.cos(theta))
    camera.lookAt(target)
  }
  const cam = {
    orbit(fov, o) {
      mode = 'orbit'
      camera.fov = fov; camera.updateProjectionMatrix()
      Object.assign(orbit, o); placeOrbit()
    },
    eye(from, at, up = V(0, 1, 0), fov = G.fov) {
      mode = 'eye'
      camera.fov = fov; camera.updateProjectionMatrix()
      camera.position.copy(from); camera.up.copy(up); camera.lookAt(at)
    },
    /**
     * The game's third-person camera for a body at `feet` on a face `up`,
     * heading along `dir` (taken along the face): over the centre and back.
     * It looks along the heading, or at `at` if given.
     */
    third(feet, up, dir, at = null) {
      const d = dir.clone().addScaledVector(up, -dir.dot(up)).normalize()
      const from = feet.clone().addScaledVector(up, G.centre + G.camUp).addScaledVector(d, -G.camBack)
      cam.eye(from, at ?? from.clone().addScaledVector(d, 100), up)
      return from
    },
  }
  /** Where cam.third would put the camera, without moving it. */
  kit.thirdFrom = (feet, up, dir) => {
    const d = dir.clone().addScaledVector(up, -dir.dot(up)).normalize()
    return feet.clone().addScaledVector(up, G.centre + G.camUp).addScaledVector(d, -G.camBack)
  }

  let view = 0
  const btns = spec.views.map((v, i) => {
    const b = document.createElement('button')
    b.innerHTML = `<kbd>${(i + 1) % 10}</kbd>${v.name}`
    b.onclick = () => setView(i)
    viewsEl.append(b)
    return b
  })
  function setView(i) {
    const v = spec.views[i]
    if (v.when && !v.when(P)) return
    view = i
    btns.forEach((b, j) => b.classList.toggle('on', j === i))
    v.go(P, cam)
    caption.textContent = v.caption ?? ''
    const fogOn = v.fog && P.fog
    scene.fog = fogOn ? P.fog : null
    scene.background = new THREE.Color(fogOn ? P.fog.color : (P.background ?? 0x05070c))
    for (const h of halos) h.visible = mode === 'orbit' && v.halos !== false
    for (const l of lines) l.visible = mode === 'orbit' && v.lines !== false
    for (const t of tags) t.show = t.always || (mode === 'orbit' && v.tags !== false)
    P.onView?.(v, mode)
  }
  addEventListener('keydown', e => {
    const i = e.key === '0' ? 9 : +e.key - 1
    if (i >= 0 && i < spec.views.length) setView(i)
  })

  function rebuild() {
    if (group) {
      scene.remove(group)
      group.traverse(o => { o.geometry?.dispose() })
    }
    for (const t of tags) t.el.remove()
    tags.length = 0; halos.length = 0; lines.length = 0
    group = new THREE.Group()
    scene.add(group)
    P = spec.build(p, kit)
    group.updateMatrixWorld(true)
    statsEl.innerHTML = (P.stats ?? []).map(([k, v, c]) => `<dt>${k}</dt><dd class="${c ?? ''}">${v}</dd>`).join('')
    btns.forEach((b, i) => { b.disabled = !!(spec.views[i].when && !spec.views[i].when(P)) })
    if (spec.views[view].when && !spec.views[view].when(P)) view = 0
    setView(view)
  }

  // --- input -------------------------------------------------------------------
  let drag = null
  renderer.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId) })
  addEventListener('pointerup', () => { drag = null })
  addEventListener('pointermove', e => {
    if (!drag) return
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    drag = { x: e.clientX, y: e.clientY }
    if (mode === 'orbit') {
      orbit.theta -= dx * 0.005
      orbit.phi = clamp(orbit.phi - dy * 0.005, 0.05, Math.PI - 0.05)
      placeOrbit()
    } else {
      const k = 0.0035 * camera.fov / G.fov
      camera.rotateOnWorldAxis(camera.up, -dx * k)
      camera.rotateX(-dy * k)
    }
  })
  renderer.domElement.addEventListener('wheel', e => {
    e.preventDefault()
    if (mode === 'orbit') { orbit.r *= Math.pow(1.0015, e.deltaY); placeOrbit() }
    else { camera.fov = clamp(camera.fov * Math.pow(1.001, e.deltaY), 6, 110); camera.updateProjectionMatrix() }
  }, { passive: false })
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
  })

  // ?view=N and any control by its id, so a screenshot can name its own setup.
  view = clamp((+q.get('view') || 1) - 1, 0, spec.views.length - 1)
  rebuild()

  const _p = V()
  renderer.setAnimationLoop(() => {
    renderer.render(scene, camera)
    for (const t of tags) {
      _p.copy(t.pos).project(camera)
      const on = t.show && _p.z < 1 && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1
      t.el.style.display = on ? '' : 'none'
      if (on) t.el.style.left = `${(_p.x + 1) / 2 * innerWidth}px`, t.el.style.top = `${(1 - _p.y) / 2 * innerHeight}px`
    }
  })
  const api = { setView, rebuild, camera, scene, views: spec.views.map(v => v.name), get P() { return P }, p }
  window.SKETCH = api
  return api
}
