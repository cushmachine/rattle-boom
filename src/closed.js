import * as THREE from 'three'
import { CFG } from './config.js'
import { mulberry32 } from './rng.js'
import { Station, V } from './station.js'
import { Frame } from './yard.js'
import { Face, Lit } from './face.js'
import { signAt } from './chart.js'

// What LANE (barrel.js) and AIRLOCK (dock.js) are both built by: a closed room one half of which is
// the other turned half a turn about x, lit by its own shader, with its plate dealt the same to both ends.

export const turned = v => V(v.x, -v.y, -v.z)

export class Closed extends Station {
  /** The walls wait until it is known what stands in their light (close). */
  *build() { this._dust() }
  *gates(gates) { this.doors = gates }

  /** `material(uniforms, paint)`: what it is all made of; `light`: the uniforms every piece shares. Then sheets and both may be used. */
  _begin(material, light) {
    const v = value => ({ value }), black = () => ({ uA: v(null), uB: v(null), uGrain: v(null) })
    this.light = { ...light, uCarry: v(new THREE.Vector4()) }
    this.make = (kind, paint) => { const m = material({ ...this.light, ...black() }, paint); m.userData.kind = kind; this.mats.push(m); return m }
    this.mat = this.make('WALL', false); this.laid = this.make('WALL', false) // one program: the second is for what lies over the first
    Object.assign(this.laid, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    this.who = p => this._who(p)
    this.stencils = new Lit(V(0, 0, 0), this.who)
  }
  _show(sheet, m, order) { if (!sheet.pos.length) return; const o = new THREE.Mesh(sheet.geometry(), m); o.position.copy(sheet.middle); o.renderOrder = order; this.scene.add(o) }

  /** Pieces of it, dealt the same each time off `key`: `put` is given a Face to lay for each it names; `what` they are made of. */
  *sheets(key, middle, order, what, put) {
    const { who } = this, sheet = new Lit(middle, who), over = new Frame(middle)
    this.rng = mulberry32(0x1a4e + key)
    yield* put((o, u, v_, n) => new Face(this, sheet, over, { o, u, v: v_, n, who, core: -1 - what }))
    this._show(over, this.laid, order); yield
    this._show(sheet, this.mat, order + 1); yield
  }
  /** The same for both teams: `put(face, side)`, where a face is given as cyan has it. */
  *both(key, order, at, what, put) { for (const side of [0, 1]) { const t = side ? turned : v_ => v_; yield* this.sheets(key, t(at), order, what, face => put((o, u, v_, n) => face(t(o), t(u), t(v_), t(n)), side)) } }

  /** The paint on a wall. It is faintly bright, by `self`: it has to be read in the dark. A long one is cut up, so that each part knows what is in its light. */
  _marks(f, list, self = 0.13) {
    for (const [[u0, v0, u1, v1], x, y, w, h, way] of list) {
      const [a, b] = way?.[1] ? [h, w] : [w, h], n = w > 2 ? 4 : 1
      f.fill(x - a, y - b, x + a, y + b)
      for (let i = 0; i < n; i++) { const [p, q] = [i, i + 1].map(k => u0 + (u1 - u0) * k / n); this.stencils.quad(signAt(f, x, y, w, h, way, [i / n, (i + 1) / n]), f.n, [[p, v0], [q, v0], [q, v1], [p, v1]], null, [1, 0, self, 0]) }
    }
  }

  update(dt, camera, fog, height, lamp) {
    super.update(dt, camera, fog, height)
    const { x, y, z } = lamp.position
    this.light.uCarry.value.set(x, y, z, lamp.intensity * 3)
    this.light.uZoom.value = Math.min(1, Math.tan(camera.fov * Math.PI / 360) / Math.tan(CFG.fov * Math.PI / 360)) // 1 at the hip
  }
}
