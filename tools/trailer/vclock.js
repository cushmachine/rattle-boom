// Injected before any page script (playwright addInitScript). Replaces the
// browser's clock and frame pump with a virtual one, so the game advances
// exactly as far as the capture script says per frame, however long a frame
// takes to render and read back. Math.random is seeded too: with the world's
// own play stream (reseeded by cine.setup), a take can be re-run frame for
// frame.
//
// Nothing runs until __vt.step(ms) is called: main.js's loop is a
// requestAnimationFrame chain (three's setAnimationLoop), and rAF here only
// queues. Date.now and setTimeout stay real; nothing in the sim reads them.
(() => {
  const seed = (globalThis.__CINE_SEED ?? 0x5eed1234) >>> 0
  let a = seed
  const reseed = s => { a = s >>> 0 }
  Math.random = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const vt = { now: 1000, q: [], id: 0 }
  performance.now = () => vt.now
  globalThis.requestAnimationFrame = cb => { const id = ++vt.id; vt.q.push([id, cb]); return id }
  globalThis.cancelAnimationFrame = id => { vt.q = vt.q.filter(([i]) => i !== id) }
  vt.step = ms => {
    vt.now += ms
    const q = vt.q
    vt.q = []
    for (const [, cb] of q) cb(vt.now)
  }
  // Sound picks variants with Math.random, and only once a sample has finished
  // decoding, which is real time: cine.js reseeds here and gives each bot a
  // stream of its own, so nothing the battle draws depends on load order.
  vt.reseed = reseed
  globalThis.__vt = vt
})()
