// Protocol check for classes (2026-10-23): hello carries `cls`, the roster
// carries it back, `{ t: 'cls' }` changes it, bots get one each (all three
// classes turn up among them), and anything that is not a class comes back as
// Assault.
//
//   npm run dev                       (or wrangler dev on any port)
//   node tools/check-classes.mjs [http://localhost:8787]
//
// Node 22+ for the global WebSocket. No dependencies. Lives in tools/, which
// .assetsignore keeps off the public site.

import { PROTOCOL } from '../src/net.js'

const base = new URL(process.argv[2] ?? 'http://localhost:8787')
base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
const room = 'CLS' + Math.random().toString(36).slice(2, 7).toUpperCase()

function client(hello) {
  const ws = new WebSocket(new URL(`room/${room}`, base))
  const inbox = []
  const waiters = []
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    const i = waiters.findIndex(w => w.test(m))
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m)
    else inbox.push(m)
  }
  const next = (test, ms = 4000) => {
    const i = inbox.findIndex(test)
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0])
    return new Promise((resolve, reject) => {
      const w = { test, resolve }
      waiters.push(w)
      setTimeout(() => {
        const i = waiters.indexOf(w)
        if (i >= 0) { waiters.splice(i, 1); reject(new Error('timed out')) }
      }, ms)
    })
  }
  const opened = new Promise(r => { ws.onopen = r })
  return {
    ws, next,
    drain: () => { inbox.length = 0 },
    send: m => ws.send(JSON.stringify(m)),
    async hello() { await opened; ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, ...hello })); return next(m => m.t === 'welcome' || m.t === 'reload') },
  }
}

let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }
const entry = (roster, id) => roster.find(r => r.id === id)

// A tab from before the version check sends no `v` and must not get in.
check((await client({ name: 'Old', v: undefined }).hello()).t === 'reload', 'hello with no v -> reload')
check((await client({ name: 'Odd', v: PROTOCOL + 1 }).hello()).t === 'reload', 'hello with another v -> reload')

const a = client({ name: 'A', map: 'blocks', cls: 'marksman' })
const wa = await a.hello()
check(entry(wa.roster, wa.you)?.cls === 'marksman', 'hello { cls: marksman } -> own roster entry is marksman')

const b = client({ name: 'B', cls: 'sniper-with-a-hat' })
const wb = await b.hello()
check(entry(wb.roster, wb.you)?.cls === 'assault', 'garbage cls -> assault')
check(entry(wb.roster, wa.you)?.cls === 'marksman', "B's welcome shows A as marksman")

const c = client({ name: 'C' })
const wc = await c.hello()
check(entry(wc.roster, wc.you)?.cls === 'assault', 'no cls at all -> assault')

const d = client({ name: 'D', cls: 'breacher' })
const wd = await d.hello()
check(entry(wd.roster, wd.you)?.cls === 'breacher', 'hello { cls: breacher } -> own roster entry is breacher')
// Gone again before the bots: the room holds 8 bodies, humans and bots together.
await b.next(m => m.t === 'roster' && entry(m.roster, wd.you))
b.drain() // a roster with D still queued would satisfy the wait below
d.ws.close()
await b.next(m => m.t === 'roster' && !entry(m.roster, wd.you))

c.send({ t: 'cls', c: 'breacher' })
const rc = await b.next(m => m.t === 'roster' && entry(m.roster, wc.you)?.cls === 'breacher')
check(!!rc, "{ t: 'cls', c: 'breacher' } -> B's roster shows C as breacher")

a.send({ t: 'cls', c: 'assault' })
const rb = await b.next(m => m.t === 'roster' && entry(m.roster, wa.you)?.cls === 'assault')
check(!!rb, "{ t: 'cls', c: 'assault' } -> B's roster shows A as assault")

b.drain()
a.send({ t: 'cls', c: 'tank' })
let moved = false
try { await b.next(m => m.t === 'roster', 600); moved = true } catch {}
check(!moved, 'an invalid cls is ignored (no roster broadcast)')
let relayed = false
try { await b.next(m => m.t === 'cls', 600); relayed = true } catch {}
check(!relayed, 'cls is not relayed to the other clients')

a.send({ t: 'bots', n: 5 })
const rbots = await b.next(m => m.t === 'roster' && m.roster.filter(r => r.bot).length === 5)
const botCls = rbots.roster.filter(r => r.bot).map(r => r.cls)
const CLASSES = ['assault', 'marksman', 'breacher']
check(botCls.every(k => CLASSES.includes(k)), `every bot has a class: ${botCls.join(', ')}`)

// Each bot is an independent draw, so a few dozen of them leave a class out
// about once in 10^10 runs. Drop to none and back to five until all three show.
const seen = new Set(botCls)
let drawn = botCls.length
for (let i = 0; i < 15 && seen.size < CLASSES.length; i++) {
  b.drain()
  a.send({ t: 'bots', n: 0 })
  await b.next(m => m.t === 'roster' && !m.roster.some(r => r.bot))
  b.drain()
  a.send({ t: 'bots', n: 5 })
  const r = await b.next(m => m.t === 'roster' && m.roster.filter(r => r.bot).length === 5)
  for (const x of r.roster.filter(r => r.bot)) { seen.add(x.cls); drawn++ }
}
check(CLASSES.every(k => seen.has(k)) && [...seen].every(k => CLASSES.includes(k)), `bots draw all three classes (${drawn} bots: ${[...seen].join(', ')})`)

// Class passives (protocol 13): `spot` (assault's SPOTTER) and `q` on a fire
// (marksman's QUIET) are relayed like any client message, `from` stamped. A
// spot is dropped unless the sender owns `by` (as for a hit).
b.drain()
a.send({ t: 'spot', id: wb.you, by: wa.you })
const sp = await b.next(m => m.t === 'spot').catch(() => null)
check(!!sp && sp.id === wb.you && sp.by === wa.you && sp.from === wa.you, `spot from its owner is relayed with from stamped and id/by intact: ${JSON.stringify(sp)}`)

b.drain()
a.send({ t: 'spot', id: wa.you, by: wb.you }) // A claiming B's hit: forged
a.send({ t: 'spot', id: wc.you, by: wa.you }) // then a real one, so the wait below has an end
const got = []
for (let i = 0; i < 2; i++) { const m = await b.next(m => m.t === 'spot', i ? 700 : 4000).catch(() => null); if (m) got.push(m); else break }
check(got.some(m => m.by === wa.you && m.id === wc.you), `the real spot after a forged one still arrives: ${JSON.stringify(got)}`)
check(!got.some(m => m.by === wb.you), 'a spot whose by is someone else\'s is dropped (never reaches the other client)')

b.drain()
a.send({ t: 'fire', id: wa.you, w: 'SNIPER', o: [0, 0, 0], d: [0, 0, 1], q: 1 })
const fq = await b.next(m => m.t === 'fire').catch(() => null)
check(!!fq && fq.q === 1 && fq.id === wa.you && fq.w === 'SNIPER' && fq.from === wa.you, `fire with q: 1 is relayed with q intact: ${JSON.stringify(fq)}`)

for (const x of [a, b, c]) x.ws.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
