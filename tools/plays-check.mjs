// Check for play stats (2026-12-11): playRow keeps the documented column
// layout, and record never throws and logs exactly one JSON line, with or
// without the PLAYS binding.
//
//   node tools/plays-check.mjs
//
// Node 22+. No server, no dependencies. Lives in tools/, which .assetsignore
// keeps off the public site.

import { playRow, record } from '../server/plays.js'

let failed = 0
function check(ok, what) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`)
  if (!ok) failed++
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const join = { play: 'join', room: 'ABC123', map: 'blocks', mode: 'dm', cls: 'assault', country: 'US', humans: 2, bots: 3, seconds: 0, played: 0 }
const leave = { ...join, play: 'leave', cls: 'sniper', country: 'XX', humans: 1, bots: 0, seconds: 42, played: 1 }

check(same(playRow(join), {
  indexes: ['ABC123'],
  blobs: ['join', 'blocks', 'dm', 'assault', 'US'],
  doubles: [2, 3, 0, 0],
}), 'playRow lays out a join')
check(same(playRow(leave), {
  indexes: ['ABC123'],
  blobs: ['leave', 'blocks', 'dm', 'sniper', 'XX'],
  doubles: [1, 0, 42, 1],
}), 'playRow lays out a leave')

// Capture console.log while running fn.
function logged(fn) {
  const lines = []
  const orig = console.log
  console.log = s => lines.push(s)
  try { fn() } finally { console.log = orig }
  return lines
}

let lines = logged(() => record({}, leave))
let parsed = lines.length === 1 ? JSON.parse(lines[0]) : null
check(lines.length === 1 && parsed !== null, 'record without PLAYS logs exactly one JSON line')
check(parsed && same(parsed, {
  play: 'leave', room: 'ABC123', map: 'blocks', mode: 'dm', cls: 'sniper', country: 'XX',
  humans: 1, bots: 0, seconds: 42, played: 1,
}), 'the log line carries every field')

let threw = false
try { logged(() => record(undefined, join)) } catch { threw = true }
check(!threw, 'record with no env does not throw')

threw = false
try { logged(() => record({ PLAYS: { writeDataPoint() { throw new Error('boom') } } }, join)) } catch { threw = true }
check(!threw, 'record with a throwing writeDataPoint does not throw')

const points = []
logged(() => record({ PLAYS: { writeDataPoint: p => points.push(p) } }, leave))
check(points.length === 1 && same(points[0], playRow(leave)), 'record writes exactly one data point equal to playRow')

process.exit(failed ? 1 : 0)
