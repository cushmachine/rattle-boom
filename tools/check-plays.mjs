// Play stats check (2026-12-11): a join and a leave each log one line with the
// room, map, mode, class, country, the humans and bots after it, seconds since
// the socket opened and whether the player got a body, and nothing else (no
// IP, no name). The lines only show in wrangler's own output, so this starts
// its own `wrangler dev`, on the production config so the PLAYS binding is
// live too. Build first:
//
//   npm run build && node tools/check-plays.mjs
//
// Node 22+ for the global WebSocket. No dependencies.

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROTOCOL } from '../src/net.js'

const PORT = 8797
const KEYS = 'bots,cls,country,humans,map,mode,play,played,room,seconds'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }

const state = mkdtempSync(join(tmpdir(), 'rattle-boom-plays-'))
const dev = spawn('npx', ['wrangler', 'dev', '-c', 'wrangler.production.jsonc', '--port', String(PORT), '--persist-to', state],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
let out = ''
dev.stdout.on('data', d => { out += d })
dev.stderr.on('data', d => { out += d })
const stop = () => { try { process.kill(-dev.pid) } catch {} }

for (let t = 0; !/Ready on/.test(out); t += 250) {
  if (t > 60e3) { console.log(out); stop(); throw new Error('wrangler dev never came up') }
  await sleep(250)
}

async function visit(room, body, ms) {
  const ws = new WebSocket(`ws://localhost:${PORT}/room/${room}`)
  await new Promise(r => { ws.onopen = r })
  const welcome = new Promise(r => { ws.onmessage = e => { if (JSON.parse(e.data).t === 'welcome') r() } })
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, name: 'Probe', cls: 'marksman', map: 'lane', mode: 'team' }))
  await welcome
  if (body) ws.send(JSON.stringify({ t: 'in' }))
  await sleep(ms)
  ws.close()
  await sleep(500)
}

try {
  await visit('CHKPA', true, 2200)
  await visit('CHKPB', false, 100)
} finally { stop() }

const lines = out.split('\n').filter(l => l.includes('{"play"')).map(l => JSON.parse(l.slice(l.indexOf('{'))))
const [joinA, leaveA, joinB, leaveB] = lines
check(lines.map(l => `${l.play} ${l.room}`).join(', ') === 'join CHKPA, leave CHKPA, join CHKPB, leave CHKPB',
  'one join and one leave line per visit, in order')
check(lines.every(l => Object.keys(l).sort().join() === KEYS), `every line has exactly ${KEYS}`)
check(joinA?.map === 'lane' && joinA.mode === 'team' && joinA.cls === 'marksman' && /^[A-Z]{2}$/.test(joinA.country),
  'join carries the map, mode, class and a two-letter country')
check(joinA?.humans === 1 && joinA.seconds === 0 && joinA.played === 0, 'join counts the joiner, 0 seconds, no body yet')
check(leaveA?.humans === 0 && leaveA.seconds >= 2 && leaveA.played === 1, 'leave after `in`: room empty, seconds counted, played')
check(joinB && leaveB?.played === 0, 'leave without `in` is not played')
check(/env\.PLAYS/.test(out) && !/play stats:/.test(out), 'PLAYS binding live, and no write errors')

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
