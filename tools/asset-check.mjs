#!/usr/bin/env node
// The pilot model's clips, read straight out of the .glb (no browser):
//
//   node tools/asset-check.mjs [assets/player.glb]
//
//   loop   every track a clip plays ends at the same time. three.js takes the
//          LONGEST track as the clip's length, so one track left running past
//          the loop plays the stride and then holds the legs still until it
//          ends (2026-12-07: the Walk loop is 3.033 s; three tracks ran to
//          3.3 and 15.183 s, and the walk stopped for 12 s in every 15)
//
// Exits 1 on any FAIL. Runs in CI.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = process.argv[2] || fileURLToPath(new URL('../assets/player.glb', import.meta.url))
const b = fs.readFileSync(file)
if (b.toString('utf8', 0, 4) !== 'glTF') { console.error(`${file} is not a .glb`); process.exit(2) }
const json = b.readUInt32LE(12), gltf = JSON.parse(b.toString('utf8', 20, 20 + json))
const bin = 20 + json + 8
// A track's last key time, read off the data and not the accessor's `max`:
// three.js sizes the clip from the data, and a hand-edited file can disagree.
const lastKey = i => {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView]
  return b.readFloatLE(bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + (a.count - 1) * (v.byteStride ?? 4))
}

let failed = 0
for (const clip of gltf.animations ?? []) {
  // Only the samplers a channel plays: an exporter can leave unused ones behind.
  const ends = clip.channels.map(c => lastKey(clip.samplers[c.sampler].input))
  const loop = Math.min(...ends), over = ends.filter(e => e - loop > 1e-4)
  const ok = over.length === 0
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  loop: every ${clip.name} track ends at ${loop.toFixed(3)} s` +
    (ok ? `  [${ends.length} tracks]` : `  [${over.length} run on, to ${[...new Set(over.map(e => e.toFixed(3)))].join(', ')} s]`))
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
