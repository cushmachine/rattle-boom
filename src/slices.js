import * as THREE from 'three'

// Work cut into pieces, so that a frame can be drawn between them. A piece ends at
// a `yield` of a generator (World.build, Station.bake, src/ahead.js). A bare one
// means "stop here if you like"; one that gives a function means "there is nothing
// to do until this says true": something the graphics card is still at. Running on
// regardless is always right, only slower: the next call waits for the card.

/** To the end, waiting for shaders to be built but not for a fence: for a page that is loading, with no frames to keep up. */
export async function inTime(pieces) {
  for (const wait of pieces) while (wait && !wait.fence && !wait()) await new Promise(r => setTimeout(r, 10))
}

/** Says true once the card has done everything asked of it so far. */
export function fence(renderer) {
  const gl = renderer.getContext(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  const passed = () => {
    if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) return false
    gl.deleteSync(sync)
    return true
  }
  passed.fence = true
  return passed
}

/**
 * Every program asked for so far, ready to draw with. The driver builds them off
 * the main thread, but each still has a last step (50 ms, on a Mac) that it puts
 * off to the first time it is used: here, one a piece.
 */
export function* takeUp(renderer) {
  yield () => renderer.info.programs.every(p => p.isReady())
  for (const p of [...renderer.info.programs]) if (p.program) { p.getUniforms(); yield }
}

/**
 * three's maker of blurred reflections, for cubes `size` across, its programs
 * already asked for: left alone, it builds them as it draws with them. `target`:
 * anything but the screen, as they are drawn into.
 */
export function reflector(renderer, size, target) {
  const made = new THREE.PMREMGenerator(renderer)
  made._setSize(size)
  made._allocateTargets().dispose()
  renderer.setRenderTarget(target)
  made.compileCubemapShader()
  made._compileMaterial(made._blurMaterial)
  return made
}

const eye = new THREE.PerspectiveCamera()
export const drawable = o => o.isMesh || o.isPoints || o.isLine || o.isSprite

/**
 * Ask for the program of everything under `root`, a thing at a time, as `scene`
 * lights it. `target`: what it will be drawn into, which is part of a program
 * (main.js compileOffFrame).
 */
export function* compileEach(renderer, scene, target, root = scene) {
  const all = []
  root.traverse(o => { if (drawable(o) && [o.material].flat().some(m => m.visible)) all.push(o) })
  for (const o of all) {
    renderer.setRenderTarget(target)
    // The one object, and none of the lights under it: those are in the scene, and would count twice.
    renderer.compile({ traverse: f => f(o), traverseVisible() {} }, eye, scene)
    yield
  }
}
