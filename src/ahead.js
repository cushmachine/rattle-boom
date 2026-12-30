import * as THREE from 'three'
import { World } from './world.js'
import { withMap } from './maps.js'
import { compileEach, drawable, fence, reflector, takeUp } from './slices.js'

// The next round's arena, built off screen in the last seconds of the break
// (server/worker.js, `next`) while the last one is still up, so that the round
// starts with a swap (main.js setArena) and not with a second of frozen screen.
//
// It is built in a scene of its own, lit like the real one, in pieces a few
// milliseconds long (src/slices.js). CFG and the station's shared uniforms belong
// to the arena that is up: each piece borrows them and gives them back before it
// returns, so nothing outside ever sees the next map's.
//
// What it needs to be right comes first, up to `built`; what only keeps the first
// frames smooth comes after. A round that comes early has the rest of the first
// part done on the spot (finish) and goes without the second.

const ONLY = 30 // the layer of the one thing being drawn

export class Ahead {
  /**
   * `kit`, from main.js: { renderer, stage, *sky(world), target(), fx, bodies(),
   * dress(mesh, world), free(objects) }. `stage` is the scene, with its lights in it.
   */
  constructor(kit, map, seed) {
    Object.assign(this, { kit, map, seed })
    this.world = new World(kit.stage, seed, true)
    this.lights = new Set(kit.stage.children)
    this.copies = new Map() // fx.warmAhead's
    this.built = this.done = false
    this.wait = null
    this.pieces = this._pieces()
  }

  /** What is on the stage that is ours. */
  get objects() { return this.kit.stage.children.filter(o => !this.lights.has(o)) }

  /** Another `ms` of it, or a little more. */
  step(ms) {
    if (this.done || (this.wait && !this.wait())) return
    this.wait = null
    this._borrow(() => {
      const t = performance.now()
      do {
        const { value, done } = this.pieces.next()
        this.done = done
        if (value && !value()) this.wait = value
      } while (!this.done && !this.wait && performance.now() - t < ms)
    })
  }

  /** The rest of what it cannot go up without, now. */
  finish() {
    while (!this.built) this._borrow(() => this.pieces.next())
  }

  /** Off the stage and into `scene`: on screen from the next frame. Returns its objects. */
  enter(scene) {
    this._borrow(() => this.pieces.return())
    const objects = this.objects
    for (const o of objects) scene.add(o)
    this.world.scene = scene
    if (this.world.station) { this.world.station.scene = scene; this.world.station.wear() }
    this.kit.fx.disposeWarm()
    this.kit.fx.warmed = this.copies
    return objects
  }

  /** Never to go up. */
  dispose() {
    this._borrow(() => this.pieces.return())
    const { fx, stage, free } = this.kit, objects = this.objects
    fx.disposeWarm(this.copies)
    for (const o of objects) stage.remove(o)
    free(objects)
    this.world.station?.dispose()
  }

  _borrow(fn) {
    const { renderer } = this.kit, was = renderer.getRenderTarget(), st = this.world.station
    try { withMap(this.map, st ? () => st.wearing(fn) : fn) } finally { renderer.setRenderTarget(was) }
  }

  *_pieces() {
    const { renderer, stage, sky } = this.kit, { world } = this
    yield* world.build()
    yield* sky(world)
    yield
    if (world.station) yield* world.station.bake(renderer, this.objects)
    else if (world.bake) yield* world.bake(renderer)
    this.built = true
    yield
    yield* this._warm()
  }

  /**
   * Everything the first frames would otherwise stop for (main.js warmUp says
   * what): each texture up, each program built, each thing drawn once, and the
   * same for the bodies, whose suits and guns change with the reflection.
   */
  *_warm() {
    const { renderer, stage, target, fx, bodies, dress } = this.kit, { world } = this
    const tex = new Set()
    for (const o of this.objects) o.traverse(c => { for (const m of [c.material ?? []].flat()) if (m.visible) for (const v of Object.values(m)) if (v?.isTexture && !v.isRenderTargetTexture) tex.add(v) })
    for (const t of tex) { renderer.initTexture(t); yield }

    // Like the buffer a frame is drawn into (main.js compileOffFrame), and tiny.
    const real = target(), small = real && new THREE.WebGLRenderTarget(16, 16, { type: real.texture.type, samples: real.samples })
    const wearing = new THREE.Group() // the bodies' copies
    // three blurs a painted reflection as its rock's program is asked for. This is
    // never used: it is there for that to find its programs built.
    const blur = !world.station && small && reflector(renderer, world.envMap.image[0].width, small)
    const lights = []
    stage.traverse(o => { if (o.isLight) lights.push(o) })
    try {
      if (blur) yield* takeUp(renderer)
      yield* compileEach(renderer, stage, small)
      for (const p of bodies()) {
        for (const m of fx.warmAhead(p, m => dress(m, world), this.copies)) {
          wearing.add(m)
          yield* compileEach(renderer, stage, small, m)
        }
        yield
      }
      yield* takeUp(renderer)
      if (!small) return // no buffer but the screen itself
      stage.add(wearing)
      for (const l of lights) l.layers.enable(ONLY)
      const eye = new THREE.PerspectiveCamera(), seen = new Set(), all = []
      eye.layers.set(ONLY)
      stage.traverse(o => { if (drawable(o) && [o.material].flat().some(m => m.visible)) all.push(o) })
      for (const o of all) {
        const mask = o.layers.mask, cull = o.frustumCulled
        o.layers.enable(ONLY)
        o.frustumCulled = false
        renderer.setRenderTarget(small)
        renderer.render(stage, eye)
        o.layers.mask = mask
        o.frustumCulled = cull
        const key = [o.material].flat().map(m => m.uuid).join() + !!o.isInstancedMesh
        yield seen.has(key) ? undefined : fence(renderer)
        seen.add(key)
      }
      fx.drawnAhead(this.copies)
    } finally {
      for (const l of lights) l.layers.disable(ONLY)
      stage.remove(wearing)
      small?.dispose()
      if (blur) blur.dispose()
      wearing.traverse(o => o.skeleton?.dispose()) // the bones' textures
    }
  }
}
