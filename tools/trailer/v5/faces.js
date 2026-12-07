// Every rock face on the plan's map, for choosing where a line-up stands:
// its centre, outward normal, the rock's half-side, how square it is to the
// sun, the nebula and the planet (src/world.js), and how far it is clear
// straight out of it. An eval-mode body (shoot.mjs eval):
//
//   node tools/trailer/shoot.mjs eval tools/trailer/v5/deep.json tools/trailer/v5/faces.js
const V = (...a) => new BR.world.stars[0].position.constructor(...a)
const SUN = V(0.4, 0.5, -0.75).normalize(), NEBULA = V(1, 0.25, 0.15).normalize(), PLANET = V(-0.25, -0.92, 0.3).normalize()
const r2 = v => v.toArray().map(x => +x.toFixed(2))
const out = []
BR.world.stars.forEach((s, rock) => {
  const P = s.geometry.attributes.position, faces = []
  // The turn is baked into the geometry (world.js cubeGeometry): group its triangles by normal.
  for (let i = 0; i < P.count; i += 3) {
    const a = V().fromBufferAttribute(P, i), b = V().fromBufferAttribute(P, i + 1), c = V().fromBufferAttribute(P, i + 2)
    const n = V().subVectors(b, a).cross(V().subVectors(c, a)).normalize()
    let f = faces.find(f => f.n.dot(n) > 0.99)
    if (!f) faces.push(f = { n, pts: [] })
    f.pts.push(a, b, c)
  }
  for (const f of faces) {
    const c = f.pts.reduce((m, v) => m.add(v), V()).multiplyScalar(1 / f.pts.length).add(s.position)
    const hit = BR.world.sweep(c.clone().addScaledVector(f.n, 0.5), f.n, 200)
    out.push({
      rock, c: r2(c), n: r2(f.n), half: +(s.userData.radius / Math.sqrt(3)).toFixed(2),
      sun: +f.n.dot(SUN).toFixed(2), nebula: +f.n.dot(NEBULA).toFixed(2), planet: +f.n.dot(PLANET).toFixed(2),
      clear: hit ? +hit.point.distanceTo(c).toFixed(1) : null,
    })
  }
})
return out
