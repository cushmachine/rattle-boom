#!/usr/bin/env node
// Sniper stone checks (World.addStone), headless, against a running `npm start`:
//
//   PLAYWRIGHT_DIR=<dir> node tools/stone-check.mjs [http://localhost:8123] [--shots <dir>]
//
// One dev stone (?stone) in Blocks, driven through the real Player at 1/60:
//   spawn    every spawn point lands on the stone's floor, attached, clear of
//            the wall, facing it
//   crawl    W from the back of the floor, behind a gap: stops against the
//            wall, never inside it, and stays on the stone
//   slide    pressed to the wall, W+D slides along it
//   peek     the zoomed eye at the back of the floor is behind the wall; at
//            the wall it clears the gap by CFG.stoneEyeClear (+-2 cm); behind
//            a merlon it is still blocked
//   shot     the hip round (from the body's centre) stops in the wall
//   exposed  from 150 m down the lane, at eye height: the head of a body
//            pressed to a gap can be seen, its centre cannot
//   wing     W out on a wing carries you past the wall's line, over the rim
//   land     flights into a wall's face and onto a merlon's top come down on
//            the stone, clear of the wall; the top one just behind it
// Playwright is not a dependency: npm i it in a scratch dir, PLAYWRIGHT_DIR.
import { createRequire } from 'node:module'

const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR ?? '.') + '/')('playwright')
const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:8123'
const shotsAt = process.argv.indexOf('--shots')
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null

// PW_CHANNEL=chrome drives the installed Chrome when Playwright's own build is missing.
const b = await chromium.launch({ channel: process.env.PW_CHANNEL, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await b.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()) })
await page.goto(`${base}/?map=blocks&seed=1a2b3c4d&stone`)
await page.waitForFunction(() => globalThis.BR && BR.world && BR.player)

const r = await page.evaluate(async () => {
  const S = await import('/tools/step.js')
  const THREE = await import('three')
  S.stop()
  const { player: p, world: w, CFG } = BR
  BR.input.locked = true // held() reads it
  const stone = w.devStone
  if (!stone) return { fatal: 'no dev stone' }
  const fr = stone.userData.frame, walls = stone.userData.walls
  const out = {}
  const V = (x, y, z) => new THREE.Vector3(x, y, z)
  // Stone-frame coordinates of a world point.
  const local = q => { const d = q.clone().sub(fr.at); return { u: d.dot(fr.u), n: d.dot(fr.n), f: d.dot(fr.f) } }
  // Nearest distance from a point to any wall piece.
  const wallDist = q => Math.min(...walls.map(x => {
    const bx = x.userData.box, d = q.clone().sub(bx.c)
    const c = [0, 1, 2].map(i => { const v = d.dot(bx.ax[i]), h = ['x', 'y', 'z'][i]; return v - Math.max(-bx.h[h], Math.min(bx.h[h], v)) })
    return Math.hypot(...c)
  }))
  // Seat the body on the floor at stone-frame (u, f), facing the wall.
  const put = (u, f) => {
    const h = fr.rise * (f + fr.d / 2) / fr.d
    const q = fr.at.clone().addScaledVector(fr.u, u).addScaledVector(fr.n, h + 2).addScaledVector(fr.f, f)
    const s = w.snapToSurface(stone, q, fr.n)
    p.host = stone; p.mode = 'attached'; p.vel.set(0, 0, 0)
    p.pos.copy(s.pos); p.normal.copy(s.normal); p.bodyUp.copy(s.normal)
    p.aimDir.copy(fr.f).projectOnPlane(p.normal).normalize()
    p._seedHeading()
    for (let k = 0; k < 10; k++) S.step()
  }
  const eye = () => p.pos.clone().addScaledVector(fr.n, CFG.adsEye)
  // Against this stone only: the room's far wall and the field's cubes are
  // not what is being asked about.
  const own = [stone, ...walls], rc = new THREE.Raycaster()
  const lookClear = (from, dir, dist = 300) => {
    rc.set(from, dir.clone().normalize()); rc.near = 0; rc.far = dist
    return rc.intersectObjects(own, false).length === 0
  }

  // spawn
  out.spawn = stone.userData.spawns.map((_, i) => {
    w.play = () => (i + 0.5) / stone.userData.spawns.length
    p.spawn(stone)
    for (let k = 0; k < 20; k++) S.step()
    // Heading only: the aim's resting pitch is not "off the wall".
    const face = p.aimDir.clone().projectOnPlane(p.normal).angleTo(fr.f.clone().projectOnPlane(p.normal)) * 57.3
    return { host: p.host === stone, mode: p.mode, clear: wallDist(p.pos), up: p.normal.angleTo(fr.n) * 57.3, face }
  })

  // crawl: from the back of the floor, behind the right-hand gap
  const gapU = 0.8 + 2.5 / 2 // the gap's centre: the middle merlon is 1.6 wide, a gap 2.5
  put(gapU, -fr.d / 2 + 1.5)
  const backEye = eye()
  out.peekBack = { clear: lookClear(backEye, fr.f), eyeOverSill: local(backEye).n - stone.userData.sill }
  let worst = Infinity, frames = 0
  const W = S.input(['KeyW'])
  for (let k = 0; k < 240; k++) { S.step(W); worst = Math.min(worst, wallDist(p.pos)); frames++ }
  const atWall = local(p.pos)
  out.crawl = { host: p.host === stone, f: atWall.f, wallFace: fr.d / 2 - 1.2, gap: (fr.d / 2 - 1.2) - atWall.f, worst, body: CFG.wallBody }
  const e = eye()
  out.peekWall = { clear: lookClear(e, fr.f), eyeOverSill: local(e).n - stone.userData.sill, want: CFG.stoneEyeClear }
  // hip round from the body's centre
  out.shot = { blocked: !lookClear(p.pos, fr.f) }
  // seen from down the lane, level with that eye
  const far = e.clone().addScaledVector(fr.f, 150)
  const headAt = p.pos.clone().addScaledVector(p.normal, 0.75)
  const toHead = headAt.clone().sub(far), toCentre = p.pos.clone().sub(far)
  const seen = to => lookClear(far, to, to.length() - 0.5)
  out.exposed = { head: seen(toHead), centre: seen(toCentre) }
  // slide
  const u0 = local(p.pos).u
  const WD = S.input(['KeyW', 'KeyD'])
  for (let k = 0; k < 60; k++) { S.step(WD); worst = Math.min(worst, wallDist(p.pos)) }
  out.slide = { du: Math.abs(local(p.pos).u - u0), f: local(p.pos).f, worst: wallDist(p.pos) }
  // behind the middle merlon
  put(0, fr.d / 2 - 1.2 - CFG.wallBody - 0.05)
  out.peekMerlon = { clear: lookClear(eye(), fr.f) }

  // wing: out past the wall's end, then W to the rim and over
  put(fr.wallW / 2 + fr.wing / 2, 0)
  for (let k = 0; k < 150; k++) S.step(W)
  const wl = local(p.pos)
  out.wing = { host: p.host === stone, f: wl.f, past: wl.f > fr.d / 2 - 1.2, clear: wallDist(p.pos) }

  // land: a flight into the middle merlon's face from 20 m down the lane,
  // and one straight down onto its top
  const fly = (from, dir) => {
    p.mode = 'flying'; p.host = null; p.ignore = null
    p.pos.copy(from); p.vel.copy(dir).normalize().multiplyScalar(CFG.jumpSpeed)
    let n = 0
    while (p.mode !== 'attached' && n++ < 600) S.step()
    for (let k = 0; k < 10; k++) S.step()
    return { host: p.host === stone, clear: wallDist(p.pos), at: local(p.pos) }
  }
  const mid = fr.at.clone().addScaledVector(fr.n, stone.userData.sill + 0.8).addScaledVector(fr.f, fr.d / 2 - 0.6)
  out.landFace = fly(mid.clone().addScaledVector(fr.f, 20), fr.f.clone().negate())
  out.landTop = fly(mid.clone().addScaledVector(fr.n, 15), fr.n.clone().negate())
  return out
})

if (shots) {
  // Stood at the gap, the third-person view and the zoom, for a look.
  await page.evaluate(async () => {
    const S = await import('/tools/step.js')
    const { player: p, world: w } = BR
    const stone = w.devStone, fr = stone.userData.frame
    p.spawn(stone)
    for (let k = 0; k < 30; k++) S.step()
  })
  await page.evaluate(() => { document.getElementById('gate').style.display = 'none'; document.body.classList.remove('menu') })
  const fs = await import('node:fs'); fs.mkdirSync(shots, { recursive: true })
  await page.evaluate(async () => { (await import('/tools/step.js')).render() })
  await page.screenshot({ path: `${shots}/stone-spawn.png` })
}
await b.close()

const fails = []
const must = (ok, what) => { if (!ok) fails.push(what) }
if (r.fatal) { console.error(r.fatal); process.exit(1) }
for (const [i, s] of r.spawn.entries()) {
  must(s.host && s.mode === 'attached', `spawn ${i}: not attached to the stone`)
  must(s.clear >= 0.4, `spawn ${i}: ${s.clear.toFixed(2)} m from the wall`)
  must(s.up < 12, `spawn ${i}: up ${s.up.toFixed(1)} deg off the floor's`)
  must(s.face < 15, `spawn ${i}: facing ${s.face.toFixed(1)} deg off the wall`)
}
must(!r.peekBack.clear, `peek: the eye at the back of the floor sees over the wall (${r.peekBack.eyeOverSill.toFixed(2)} m over)`)
must(r.crawl.host, 'crawl: left the stone')
must(r.crawl.worst > r.crawl.body - 0.03, `crawl: got ${r.crawl.worst.toFixed(3)} m from the wall (wallBody ${r.crawl.body})`)
must(r.crawl.gap < 0.6, `crawl: stopped ${r.crawl.gap.toFixed(2)} m short of the wall`)
must(r.peekWall.clear, `peek: the eye at the wall is still blocked (${r.peekWall.eyeOverSill.toFixed(3)} m over the sill)`)
must(Math.abs(r.peekWall.eyeOverSill - r.peekWall.want) < 0.05, `peek: eye ${r.peekWall.eyeOverSill.toFixed(3)} m over the sill, want ${r.peekWall.want}`)
must(!r.peekMerlon.clear, 'peek: the eye behind a merlon sees past it')
must(r.shot.blocked, 'shot: the hip round clears the wall')
must(r.exposed.head && !r.exposed.centre, `exposed: head ${r.exposed.head}, centre ${r.exposed.centre}`)
must(r.slide.du > 1, `slide: moved ${r.slide.du.toFixed(2)} m along the wall`)
must(r.slide.worst > 0.4, `slide: ${r.slide.worst.toFixed(3)} m from the wall`)
must(r.wing.host && r.wing.past, `wing: f ${r.wing.f.toFixed(2)}, past the wall line ${r.wing.past}`)
for (const k of ['landFace', 'landTop']) {
  must(r[k].host, `${k}: did not land on the stone`)
  must(r[k].clear > 0.4, `${k}: landed ${r[k].clear.toFixed(3)} m from the wall`)
}
// Onto the wall's top is down behind it, not across the stone at a spawn point.
must(r.landTop.at.f > 2 && r.landTop.at.f < 4.8, `landTop: came down at f ${r.landTop.at.f.toFixed(2)}, not just behind the wall`)
must(!errors.length, `page errors: ${errors.join(' | ')}`)

console.log(JSON.stringify(r, (k, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v, 1).replace(/\n\s*/g, ' '))
console.log(fails.length ? `\nFAIL\n  ${fails.join('\n  ')}` : '\nall stone checks pass')
process.exit(fails.length ? 1 : 0)
