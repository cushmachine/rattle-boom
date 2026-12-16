// Protocol check for modes and teams (2026-10-23): the first hello's `mode`
// stays with the room, team mode puts a `team` on every roster entry, the
// sides stay within one of each other through joins, leaves and bot changes
// (bots move, humans never do), a teammate's kill pays nobody, and the round
// ends on the team total. Since the teams review (2026-10-23): a bot that
// crosses starts its row over, the room's own messages and a hit credited to
// somebody else are not relayed, and a refilled room's retirement alarm ends
// no round (that one only with RETIRE_MS set, see below). Since protocol 4: a
// human is a BODY only once they send `in` (the client does when it leaves
// the lobby for the arena), so one still in the lobby pushes no bot out at the
// cap and holds no slot on their side. Every client here goes in straight
// after its welcome unless the test says otherwise. Since protocol 5: nothing
// scores until the host sends `start`, and the game and map are the host's
// (`settings`): at once before the start, at the next round after it.
// Since protocol 6: rounds are timed, not to a kill limit; the host can end
// one early (`end`) or switch the arena now (`settings` with `now`), and the
// result is VICTORY/DEFEAT/DRAW on the score as it stands. Since protocol 7:
// `side` places a body by hand (the host a bot, anybody themselves, nobody
// another human), and after that the room moves nobody on its own. Since
// 2026-12-16 the first human into a room with no humans and no bots finds three
// AI pilots there.
//
//   npm run dev                       (or wrangler dev on any port)
//   node tools/check-teams.mjs [http://localhost:8787]
//
// Run the server with `--var ROUND_SECONDS:8` for the timed-round section
// (skipped when a round is longer than 20 s) and `--var RETIRE_MS:3000` with
// RETIRE_MS=3000 here for the retirement ones. Node 22+ for the
// global WebSocket. No dependencies. Lives in tools/, which .assetsignore
// keeps off the public site.

import { PROTOCOL } from '../src/net.js'

const base = new URL(process.argv[2] ?? 'http://localhost:8787')
base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
const code = tag => tag + Math.random().toString(36).slice(2, 7).toUpperCase()

function client(room, hello) {
  const ws = new WebSocket(new URL(`room/${room}`, base))
  const inbox = []
  const waiters = []
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    const i = waiters.findIndex(w => w.test(m))
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m)
    else inbox.push(m)
  }
  const next = (test, ms = 8000) => { // 8 s: a cold wrangler dev DO has taken over 4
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
    ws, next, inbox,
    drain: () => { inbox.length = 0 },
    send: m => ws.send(JSON.stringify(m)),
    async hello({ enter = true } = {}) {
      await opened
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, ...hello }))
      const w = await next(m => m.t === 'welcome')
      if (enter) ws.send(JSON.stringify({ t: 'in' }))
      return w
    },
  }
}

let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }
const entry = (roster, id) => roster.find(r => r.id === id)
// A side's size as the roster shows it: its bots and all its humans, in or not.
const sides = roster => [0, 1].map(t => roster.filter(r => r.team === t).length)
const fair = roster => Math.abs(sides(roster)[0] - sides(roster)[1]) <= 1 && roster.every(r => r.team === 0 || r.team === 1)
const show = roster => roster.map(r => `${r.id}${r.bot ? '(bot)' : ''}:${r.team}`).join(' ')
const roster = (c, test, ms) => c.next(m => m.t === 'roster' && test(m.roster), ms).then(m => m.roster, () => null)
const bots = ro => ro.filter(x => x.bot)
// For a test that builds its bots up from none: send a new room's three away.
async function noBots(c) {
  c.send({ t: 'bots', n: 0 })
  await c.next(m => m.t === 'roster' && !bots(m.roster).length)
  c.drain()
}

// ---- Team room -------------------------------------------------------------
const T = code('TM')
const a = client(T, { name: 'A', map: 'blocks', mode: 'team' })
const wa = await a.hello()
check(wa.mode === 'team', `first hello { mode: team } -> welcome.mode = ${wa.mode}`)
check(Array.isArray(wa.teams) && wa.teams.join() === '0,0', `welcome.teams = ${JSON.stringify(wa.teams)}`)
check(!('limit' in wa) && !wa.round.ends && Number.isFinite(wa.now), 'welcome: no kill limit, no clock before START, the room\'s time')
check(entry(wa.roster, wa.you)?.team === 0, 'first human -> CYAN (0)')
check(bots(wa.roster).length === 3 && sides(wa.roster).join() === '2,2' && bots(wa.roster).every(x => wa.scores[x.id]?.bot),
  `a new room: 3 bots with score rows, 2v2 round the first human: ${show(wa.roster)}`)

await noBots(a)
a.send({ t: 'bots', n: 3 })
let r = await roster(a, ro => ro.filter(x => x.bot).length === 3)
check(r && sides(r).join() === '2,2', `1 human + 3 bots -> 2v2: ${r && show(r)}`)

const b = client(T, { name: 'B', mode: 'dm' })
const wb = await b.hello()
check(wb.mode === 'team', `a later joiner asking for dm still gets team (${wb.mode})`)
check(entry(wb.roster, wb.you)?.team === 1, 'second human -> the side with fewer humans (AMBER)')
check(fair(wb.roster), `sides within one after B: ${show(wb.roster)}`)

const c = client(T, { name: 'C', mode: 'team' })
const wc = await c.hello()
const humans0 = id => entry(wc.roster, id)?.team
check(humans0(wa.you) === 0 && humans0(wb.you) === 1, 'humans never switch on a join')
check(fair(wc.roster), `sides within one after C (${humans0(wc.you)}): ${show(wc.roster)}`)

for (const n of [5, 1, 0, 4]) {
  a.drain()
  a.send({ t: 'bots', n })
  r = await roster(a, ro => ro.filter(x => x.bot).length === n)
  const humansStay = r && entry(r, wa.you)?.team === 0 && entry(r, wb.you)?.team === 1 && entry(r, wc.you)?.team === humans0(wc.you)
  check(r && fair(r) && humansStay, `bots ${n}: ${r && show(r)}`)
}

a.drain()
c.ws.close()
r = await roster(a, ro => !entry(ro, wc.you))
check(r && fair(r), `C leaves -> bots rebalance: ${r && show(r)}`)

// ---- Credit ----------------------------------------------------------------
// A death before the start counts for nothing; the host starts the round.
a.drain(); b.drain()
a.send({ t: 'died', id: r.find(x => x.bot).id, by: wa.you })
const early = await b.next(m => m.t === 'died', 2000).catch(() => null)
check(early && !(early.scores[early.id]?.d) && !(early.scores[wa.you]?.k), 'a death before START is relayed (corpses, feed) but scores nothing')
b.send({ t: 'start' })
const notHost = await a.next(m => m.t === 'round', 600).catch(() => null)
check(!notHost, 'START from a guest is ignored')
a.send({ t: 'start' })
const go = await b.next(m => m.t === 'round' && m.started).catch(() => null)
await a.next(m => m.t === 'round' && m.started) // the host's copy, so the push below waits for the END
check(go?.round?.n === 1 && !go.round.over && go.teams?.join() === '0,0', `the host's START -> round 1 from 0: ${JSON.stringify(go?.round)}`)
const friendOf = (id, t) => r.find(x => x.id !== id && x.team === t)
const v = bots(r)[0]
const mate = friendOf(v.id, v.team)
const foe = friendOf(v.id, 1 - v.team)
a.drain(); b.drain()
a.send({ t: 'died', id: v.id, by: mate.id })
let d = await b.next(m => m.t === 'died' && m.id === v.id)
check(d.teams?.join() === '0,0', `a teammate's kill (${mate.id} on ${v.id}) -> teams unchanged ${JSON.stringify(d.teams)}`)
check((d.scores[mate.id]?.k ?? 0) === 0 && d.scores[v.id].d === 1, 'the death counts, the kill does not')

b.send({ t: 'died', id: wb.you, by: entry(r, wb.you) && r.find(x => x.team === 1 && x.id !== wb.you)?.id })
d = await a.next(m => m.t === 'died' && m.id === wb.you)
check(d.teams?.join() === '0,0', 'a forged death "by my teammate" from a client pays nobody')

a.send({ t: 'died', id: v.id, by: foe.id })
d = await b.next(m => m.t === 'died' && m.id === v.id)
const want = [0, 0]; want[foe.team] = 1
check(d.teams?.join() === want.join(), `an enemy's kill -> teams ${JSON.stringify(d.teams)} (${foe.id} is ${foe.team})`)

// END ROUND: a guest's is ignored; the host's ends it now on the score as it
// stands (foe's side 1, the other 0), and the next round starts from 0.
check(go?.round?.ends > go?.now, `START arms the clock: ${Math.round((go?.round?.ends - go?.now) / 1e3)} s`)
b.send({ t: 'end' })
check(!(await a.next(m => m.t === 'round', 800).catch(() => null)), "a guest's END ROUND is refused")
a.send({ t: 'end' })
const round = await b.next(m => m.t === 'round' && m.round.over).catch(() => null)
check(round?.round?.reason === 'host' && round.round.team === foe.team && !round.round.draw && round.round.vote === true && round.round.until > round.now,
  `the host's END ROUND -> over now (vote open, ${Math.round((round?.round?.until - round?.now) / 1e3)} s), ${foe.team === 0 ? 'CYAN' : 'AMBER'} wins ${JSON.stringify(round?.teams)}`)
const waitEnd = round?.round?.until ? Math.max(6000, round.round.until - round.now + 5000) : 25000
const nextRound = await b.next(m => m.t === 'round' && !m.round.over, waitEnd).catch(() => null)
check(nextRound?.teams?.join() === '0,0' && nextRound.round.n === 2 && nextRound.round.ends > nextRound.now,
  `after the intermission: round ${nextRound?.round?.n}, teams ${JSON.stringify(nextRound?.teams)}, clock armed`)
check(nextRound?.map && nextRound.map !== 'blocks', `no votes cast -> advanced to random different map (${nextRound?.map})`)
const wd = client(T, { name: 'D' })
const wdw = await wd.hello()
check(wdw.teams?.join() === '0,0', 'a joiner after the reset sees teams 0,0')
for (const x of [a, b, wd]) x.ws.close()

// ---- The lobby is not a body -----------------------------------------------
// A full team room, then a second human who has only said hello. They are on
// the roster and dealt a side, and count toward the sides at once (a bot
// crosses to keep them within one), but push no bot out until they go in;
// then the last bot makes room and the sides even up round them.
const L = code('LB')
let lr
const la = client(L, { name: 'A', map: 'blocks', mode: 'team' })
await la.hello()
la.send({ t: 'bots', n: 7 })
lr = await roster(la, ro => ro.filter(x => x.bot).length === 7)
check(lr && sides(lr).join() === '4,4', `1 human in + 7 bots -> 4v4: ${lr && show(lr)}`)
const lb = client(L, { name: 'B', mode: 'team' })
const lwb = await lb.hello({ enter: false })
const lme = entry(lwb.roster, lwb.you)
lr = await roster(la, ro => entry(ro, lwb.you) && fair(ro), 3000)
check(lr && lr.filter(x => x.bot).length === 7 && !entry(lr, lwb.you).in && entry(lr, lwb.you).team === 1 && fair(lr),
  `B in the lobby: dealt AMBER, pushes no bot out, sides within one: ${lr && show(lr)}`)
la.drain()
la.send({ t: 'bots', n: 7 })
lr = await roster(la, ro => ro.filter(x => x.bot).length === 7)
check(!!lr, 'the host asking for 7 bots still gets 7 beside a lobby human')
la.drain()
lb.send({ t: 'in' })
lr = await roster(la, ro => entry(ro, lwb.you)?.in)
check(lr && lr.filter(x => x.bot).length === 6 && sides(lr).join() === '4,4' && entry(lr, lwb.you).team === 1,
  `B goes in -> one bot makes room, 4v4 with B on AMBER: ${lr && show(lr)}`)
for (const x of [la, lb]) x.ws.close()

// ---- Two leave from one side: a bot has to cross ---------------------------
const M = code('MV')
// Opened one at a time: the host is the oldest SOCKET, not the first hello,
// and four sockets opened at once reach a deployed room in any order.
const ms = [], mw = []
for (const n of ['A', 'B', 'C', 'D']) {
  const x = client(M, { name: n, map: 'blocks', mode: 'team' })
  ms.push(x); mw.push(await x.hello())
}
ms[0].send({ t: 'bots', n: 4 })
ms[0].send({ t: 'start' })
// Each `in` rides its own socket, so the bots' roster can beat the last one.
r = await roster(ms[1], ro => ro.filter(x => x.bot).length === 4 && ro.filter(x => x.in).length === 4)
check(r && sides(r).join() === '4,4', `4 humans + 4 bots -> 4v4: ${r && show(r)}`)
const cyanHumans = mw.filter(w => entry(r, w.you)?.team === 0)
const amberHumans = mw.filter(w => entry(r, w.you)?.team === 1)
const stay = ms.filter((x, i) => entry(r, mw[i].you)?.team === 1)
const before = r
// Every AMBER bot kills a CYAN bot first, so the one that crosses has a row.
const cyanBots = r.filter(x => x.bot && x.team === 0)
for (const [i, x] of r.filter(x => x.bot && x.team === 1).entries()) {
  ms[0].send({ t: 'died', id: cyanBots[i % cyanBots.length].id, by: x.id })
  await ms[1].next(m => m.t === 'died' && m.by === x.id)
}
for (const x of stay) x.drain()
for (const [i, x] of ms.entries()) if (entry(r, mw[i].you)?.team === 0) x.ws.close()
const moved = await stay[0].next(m => m.t === 'roster' && m.roster.filter(x => !x.bot).length === 2).catch(() => null)
r = moved?.roster
const crossers = r ? r.filter(x => x.bot && entry(before, x.id)?.team !== x.team) : []
check(r && fair(r) && crossers.length === 1 && amberHumans.every(w => entry(r, w.you)?.team === 1),
  `both CYAN humans (${cyanHumans.length}) leave -> one bot crosses (${crossers.length}), humans stay: ${r && show(r)}`)
const row = crossers[0] && moved.scores[crossers[0].id]
check(row && row.k === 0 && row.d === 0, `the bot that crossed starts its row over: ${JSON.stringify(row)}`)
for (const x of stay) x.ws.close()

// ---- Settings: the host's -------------------------------------------------
// The first hello seeds them; a guest's are ignored; the host's apply at once
// before START (a new seed, sides dealt for a team game) and wait for the next
// round after it, arriving on the round message; the host's job passes on.
const G = code('ST')
const ga = client(G, { name: 'A', map: 'corner', mode: 'dm' })
const gwa = await ga.hello()
check(gwa.map === 'corner' && gwa.mode === 'dm' && gwa.started === false && !gwa.pending,
  `the first hello seeds the room: ${gwa.map}/${gwa.mode}, started ${gwa.started}`)
const gb = client(G, { name: 'B', map: 'blocks', mode: 'team' })
const gwb = await gb.hello()
check(gwb.map === 'corner' && gwb.mode === 'dm', 'a later hello proposes nothing')
ga.drain(); gb.drain()
gb.send({ t: 'settings', map: 'airlock', mode: 'team' })
check(!(await ga.next(m => m.t === 'settings', 800).catch(() => null)), "a guest's settings are refused (nothing broadcast)")
ga.send({ t: 'bots', n: 2 })
await roster(ga, ro => ro.filter(x => x.bot).length === 2)
ga.send({ t: 'settings', map: 'bigstar', mode: 'team' })
const s1 = await gb.next(m => m.t === 'settings').catch(() => null)
check(s1?.map === 'bigstar' && s1.mode === 'team' && s1.seed !== gwa.seed && !s1.pending && fair(s1.roster),
  `the host's, before START: at once, new seed, sides dealt: ${s1 && show(s1.roster)}`)
const nap = ms => new Promise(r => setTimeout(r, ms))
await nap(300)
gb.drain()
ga.send({ t: 'settings', map: 'bigstar', mode: 'team' })
check(!(await gb.next(m => m.t === 'settings', 800).catch(() => null)), 'the same map and game again before START: no new seed, no rebuild')
ga.send({ t: 'settings', map: 'airlock', mode: 'team' })
ga.send({ t: 'settings', map: 'corner', mode: 'team' })
const burst = await gb.next(m => m.t === 'settings').catch(() => null)
const second = await gb.next(m => m.t === 'settings', 800).catch(() => null)
check(burst?.map === 'airlock' && !second, `two changes inside 250 ms: one rebuild (${burst?.map}), the second dropped`)
await nap(300)
ga.send({ t: 'settings', map: 'bigstar', mode: 'team' })
const s1b = await gb.next(m => m.t === 'settings').catch(() => null)
check(s1b?.map === 'bigstar' && s1b.seed !== burst?.seed, 'after the gap a change goes through again')
ga.send({ t: 'start' })
await gb.next(m => m.t === 'round' && m.started)
ga.send({ t: 'settings', map: 'blocks', mode: 'dm' })
const s2 = await gb.next(m => m.t === 'settings').catch(() => null)
check(s2?.map === 'bigstar' && s2.seed === s1b.seed && s2.pending?.map === 'blocks' && s2.pending?.mode === 'dm',
  `the host's, after START: pending ${JSON.stringify(s2?.pending)}, arena unchanged`)
// SWITCH NOW: a guest's is refused; the host's ends the round at once (a
// kill on the board, so CYAN wins it), an END straight after does nothing,
// and the short intermission ends in round 2 on the new arena from 0.
const gr = s1b.roster
const gk = gr.find(x => x.bot && x.team === 0), gv = gr.find(x => x.bot && x.team === 1)
ga.send({ t: 'died', id: gv.id, by: gk.id })
await gb.next(m => m.t === 'died')
gb.send({ t: 'settings', map: 'airlock', mode: 'team', now: true })
check(!(await ga.next(m => (m.t === 'round' && m.round.over) || (m.t === 'settings' && m.pending?.map === 'airlock'), 800).catch(() => null)),
  "a guest's SWITCH NOW is refused")
ga.send({ t: 'settings', map: 'blocks', mode: 'dm', now: true })
ga.send({ t: 'end' })
const gover = await gb.next(m => m.t === 'round' && m.round.over).catch(() => null)
check(gover?.round?.reason === 'switch' && gover.round.next?.map === 'blocks' && gover.round.team === 0 && gover.pending?.mode === 'dm',
  `the host's SWITCH NOW -> over at once, CYAN wins it, next ${JSON.stringify(gover?.round?.next)}`)
check(!(await gb.next(m => m.t === 'round' && m.round.over, 600).catch(() => null)), 'an END ROUND right after it does nothing')
const t0 = Date.now()
const gnext = await gb.next(m => m.t === 'round' && !m.round.over, 12000).catch(() => null)
check(gnext?.map === 'blocks' && gnext.mode === 'dm' && gnext.seed !== s1b.seed && !gnext.pending &&
  gnext.roster.every(x => !('team' in x)) && gnext.round.n === 2 && Object.values(gnext.scores).every(x => !x.k && !x.d) &&
  Date.now() - t0 < 7000,
  `round 2 on the new arena after ${((Date.now() - t0) / 1e3).toFixed(1)} s: ${gnext?.map}/${gnext?.mode}, scores 0, no sides`)
ga.ws.close()
await gb.next(m => m.t === 'roster' && m.host === gwb.you)
gb.send({ t: 'settings', map: 'corner', mode: 'dm' })
const s3 = await gb.next(m => m.t === 'settings').catch(() => null)
check(s3?.pending?.map === 'corner', 'the host leaves -> the next one owns the settings')
gb.ws.close()

// ---- Sides by hand ---------------------------------------------------------
{
  const H = code('SD')
  const ha = client(H, { name: 'A', map: 'blocks', mode: 'team' })
  const hwa = await ha.hello()
  const hb = client(H, { name: 'B' })
  const hwb = await hb.hello()
  ha.send({ t: 'bots', n: 2 })
  let ro = await roster(hb, x => x.filter(y => y.bot).length === 2 && x.filter(y => y.in).length === 2)
  const [x1, x2] = ro.filter(y => y.bot)
  const teamOf = (r, id) => entry(r, id)?.team
  hb.drain()
  hb.send({ t: 'side', id: x1.id })
  check(!(await hb.next(m => m.t === 'roster', 700).catch(() => null)), "a guest cannot move a bot")
  hb.send({ t: 'side', id: hwa.you })
  check(!(await hb.next(m => m.t === 'roster', 700).catch(() => null)), "nobody can move another human")
  ha.send({ t: 'side', id: x1.id })
  ha.send({ t: 'side', id: x1.id }) // inside 250 ms: dropped, or it would go straight back
  ro = await roster(hb, r => teamOf(r, x1.id) !== x1.team)
  const back = await hb.next(m => m.t === 'roster' && teamOf(m.roster, x1.id) === x1.team, 700).catch(() => null)
  check(ro && !back, `the host moves a bot to the other side (once for a double click): ${ro && show(ro)}`)
  const lop = sides(ro)
  check(lop[0] !== lop[1], `uneven sides are allowed, nothing evens them: ${lop.join(' v ')}`)
  // A bot added goes to the smaller side; the hand-placed one stays put.
  ha.send({ t: 'bots', n: 3 })
  ro = await roster(hb, r => r.filter(y => y.bot).length === 3)
  check(ro && teamOf(ro, x1.id) === 1 - x1.team, `a new bot does not undo it: ${ro && show(ro)}`)
  // Yourself, before START: at once.
  const bt = teamOf(ro, hwb.you)
  hb.send({ t: 'side', id: hwb.you })
  ro = await roster(ha, r => teamOf(r, hwb.you) === 1 - bt)
  check(!!ro, `a human moves themselves before START: ${ro && show(ro)}`)
  // ...and mid-round, when its client sends it (at that player's next spawn): row zeroed.
  ha.send({ t: 'start' })
  await hb.next(m => m.t === 'round' && m.started)
  hb.send({ t: 'died', id: hwb.you, by: x2.id })
  await ha.next(m => m.t === 'died' && m.id === hwb.you)
  await new Promise(r => setTimeout(r, 300))
  ha.drain()
  hb.send({ t: 'side', id: hwb.you, team: bt })
  const mid = await ha.next(m => m.t === 'roster' && teamOf(m.roster, hwb.you) === bt).catch(() => null)
  check(mid && mid.roster.filter(y => y.bot).length === 3 && !mid.scores[hwb.you]?.d, `mid-round the switch lands when sent, and the row starts over: ${mid && JSON.stringify(mid.scores[hwb.you])}`)
  // B leaves: the room still moves nobody.
  const before = mid.roster
  ha.drain()
  hb.ws.close()
  ro = await roster(ha, r => !entry(r, hwb.you))
  const kept = ro && ro.filter(y => y.bot)
  check(kept?.length === 3 && kept.every(y => teamOf(ro, y.id) === teamOf(before, y.id)), `a leave rebalances nothing once sides are hand-placed: ${ro && show(ro)} (was ${show(before)})`)
  ha.ws.close()
}

// ---- Spoofing --------------------------------------------------------------
// The room's own messages are not relayed from a client, and a hit must come
// from whoever owns its shooter.
const S = code('SP')
const sa = client(S, { name: 'A', map: 'blocks', mode: 'team' })
const swa = await sa.hello()
const sb = client(S, { name: 'B' })
const swb = await sb.hello()
sa.drain()
for (const t of ['round', 'roster', 'welcome', 'left', 'reload', 'votes']) sb.send({ t, round: { n: 1, over: true, team: 1 }, roster: [], scores: {}, votes: {} })
sb.send({ t: 'hit', to: swa.you, by: 'b999', dmg: 1e4 })
sb.send({ t: 'hit', to: swa.you, by: swb.you, dmg: 1 })
const own = await sa.next(m => m.t === 'hit' && m.from === swb.you, 1500).catch(() => null)
check(own?.by === swb.you, "a client's hit for its own shot is relayed")
const forged = sa.inbox.filter(m => m.from === swb.you)
check(!forged.length, `room messages and a hit "by" someone else are dropped (${forged.map(m => m.t).join() || 'none relayed'})`)
for (const x of [sa, sb]) x.ws.close()

// ---- Retirement alarm, room refilled ---------------------------------------
// Needs the room's RETIRE_MS short: `wrangler dev --var RETIRE_MS:3000` and
// the same number here (RETIRE_MS=3000 node tools/check-teams.mjs).
const retire = Number(process.env.RETIRE_MS)
if (retire > 0) {
  const R = code('RT')
  const ra = client(R, { name: 'A', map: 'blocks', mode: 'team' })
  await ra.hello()
  ra.ws.close()
  await new Promise(res => setTimeout(res, 300))
  const rb = client(R, { name: 'B', mode: 'team' })
  const rwb = await rb.hello()
  rb.send({ t: 'bots', n: 1 })
  rb.send({ t: 'start' })
  await rb.next(m => m.t === 'round' && m.started)
  const ro = await roster(rb, x => bots(x).length === 1) // not the three it arrived to
  const foe = ro.find(x => x.bot && x.team !== entry(ro, rwb.you)?.team)
  rb.send({ t: 'died', id: rwb.you, by: foe.id })
  await rb.next(m => m.t === 'died')
  // Shorter than the round: it is the RETIREMENT alarm being checked here.
  const stray = await rb.next(m => m.t === 'round', Math.min(retire + 2000, 6000)).catch(() => null)
  rb.send({ t: 'died', id: rwb.you, by: foe.id })
  const d2 = await rb.next(m => m.t === 'died')
  check(!stray && d2.teams?.[foe.team] === 2,
    `the retirement alarm of a refilled room ends no round: ${stray ? 'round ' + JSON.stringify(stray.round) : 'none'}, teams ${JSON.stringify(d2.teams)}`)
  rb.ws.close()
} else console.log('SKIP  retirement alarm (set RETIRE_MS, and the same --var on the room)')

// ---- Timed rounds ----------------------------------------------------------
// The clock ends the round and the most kills win: a side's total in Team, a
// player's in Deathmatch, level at the top a DRAW. Then: a joiner mid-round
// gets the same end time (it is stored, so it survives the object sleeping),
// and a room that empties mid-round goes back to setup with no clock — its
// old round's alarm does not come back to end anything.
async function timed(mode) {
  const R = code('TT')
  const h = client(R, { name: 'H', map: 'blocks', mode })
  await h.hello()
  h.send({ t: 'bots', n: 2 })
  const ro = await roster(h, x => x.filter(y => y.bot).length === 2)
  const [b1, b2] = ro.filter(x => x.bot)
  h.send({ t: 'start' })
  const st = await h.next(m => m.t === 'round' && m.started)
  const dur = st.round.ends - st.now
  if (dur > 20e3) { h.ws.close(); return dur }
  h.send({ t: 'died', id: b2.id, by: b1.id })
  h.send({ t: 'died', id: b2.id, by: b1.id })
  h.send({ t: 'died', id: b1.id, by: b2.id })
  const j = client(R, { name: 'J' })
  const wj = await j.hello()
  check(wj.round.ends === st.round.ends, `${mode}: a joiner mid-round has the same end time`)
  const end = await h.next(m => m.t === 'round' && m.round.over, dur + 3000).catch(() => null)
  const won = mode === 'team' ? end?.round?.team === b1.team && !end.round.draw : end?.round?.winner === b1.id && !end.round.draw
  check(end?.round?.reason === 'time' && won, `${mode}: the clock ends it, ${mode === 'team' ? 'the side' : 'the player'} with more kills wins (${JSON.stringify(end?.round)})`)
  const waitNext = end?.round?.until ? Math.max(6000, end.round.until - end.now + 5000) : 25000
  const next = await h.next(m => m.t === 'round' && !m.round.over, waitNext).catch(() => null)
  check(next?.round?.n === 2 && next.round.ends > next.now, `${mode}: round 2, clock armed again`)
  h.send({ t: 'died', id: b2.id, by: b1.id })
  h.send({ t: 'died', id: b1.id, by: b2.id })
  const draw = await h.next(m => m.t === 'round' && m.round.over, dur + 3000).catch(() => null)
  check(draw?.round?.draw === true && draw.round.reason === 'time', `${mode}: level at the top -> DRAW`)
  for (const x of [h, j]) x.ws.close()
  return dur
}
const dur = await timed('team')
if (dur <= 20e3) {
  await timed('dm')
  // Emptied mid-round: back to setup, and no stray end.
  const E = code('EM')
  const e1 = client(E, { name: 'A', map: 'blocks', mode: 'dm' })
  await e1.hello()
  e1.send({ t: 'start' })
  await e1.next(m => m.t === 'round' && m.started)
  e1.ws.close()
  await new Promise(res => setTimeout(res, 300))
  const e2 = client(E, { name: 'B' })
  const we2 = await e2.hello()
  const stray = await e2.next(m => m.t === 'round', dur + 2000).catch(() => null)
  check(!we2.started && !stray, `a room emptied mid-round is back in setup and its clock never fires (${stray ? JSON.stringify(stray.round) : 'nothing'})`)
  e2.ws.close()
} else console.log(`SKIP  timed rounds (a round is ${Math.round(dur / 1e3)} s; run the room with --var ROUND_SECONDS:8)`)

// ---- Deathmatch room -------------------------------------------------------
const D = code('DM')
const p = client(D, { name: 'P', map: 'blocks', mode: 'dm' })
const wp = await p.hello()
check(wp.mode === 'dm' && !wp.teams, `dm room: mode ${wp.mode}, no teams`)
check(bots(wp.roster).length === 3, `a new dm room: 3 bots (${bots(wp.roster).length})`)
p.send({ t: 'bots', n: 2 })
r = await roster(p, ro => ro.filter(x => x.bot).length === 2)
check(r && r.every(x => !('team' in x)), 'dm roster has no team field')
const q = client(D, { name: 'Q', mode: 'team' })
check((await q.hello()).mode === 'dm', 'a later joiner asking for team still gets dm')
for (const x of [p, q]) x.ws.close()

// No mode at all (an old client) is a Deathmatch room.
const O = code('OL')
const o = client(O, { name: 'O', map: 'blocks' })
check((await o.hello()).mode === 'dm', 'no mode in the first hello -> dm')
o.ws.close()

// Every bot added evens the sides, counting a host still in setup.
const E = code('EV')
const e = client(E, { name: 'E', map: 'blocks', mode: 'team' })
await e.hello({ enter: false })
await noBots(e)
for (const n of [1, 2, 3]) {
  e.drain()
  e.send({ t: 'bots', n })
  const er = await roster(e, ro => ro.filter(x => x.bot).length === n)
  const want = n % 2 ? `${(n + 1) / 2},${(n + 1) / 2}` : null
  check(er && (want ? sides(er).join() === want : fair(er)), `host in setup + ${n} bot(s) -> sides within one: ${er && show(er)}`)
}
e.ws.close()

// ---- A new room's company ---------------------------------------------------
// The host's 0 stands while anybody is there; a room that empties and is opened
// again starts like a new one.
{
  const N = code('NB')
  const na = client(N, { name: 'A', map: 'blocks', mode: 'team' })
  await na.hello()
  await noBots(na)
  const nb = client(N, { name: 'B' })
  const nwb = await nb.hello()
  check(!bots(nwb.roster).length, `the host's 0 stands: a second human brings no bots: ${show(nwb.roster)}`)
  na.ws.close()
  nb.ws.close()
  await new Promise(r => setTimeout(r, 300))
  const nc = client(N, { name: 'C' })
  const nwc = await nc.hello()
  check(bots(nwc.roster).length === 3 && entry(nwc.roster, nwc.you)?.team === 0 && sides(nwc.roster).join() === '2,2',
    `an emptied room: 3 bots again, 2v2 round the first one back: ${show(nwc.roster)}`)
  nc.ws.close()
}

// ---- Next-map vote & skip --------------------------------------------------
{
  const V = code('VT')
  const va = client(V, { name: 'A', map: 'blocks', mode: 'dm' })
  const vwa = await va.hello()
  const vb = client(V, { name: 'B' })
  const vwb = await vb.hello()
  const vc = client(V, { name: 'C' })
  const vwc = await vc.hello()
  va.send({ t: 'start' })
  await vb.next(m => m.t === 'round' && m.started)
  // Vote while live is ignored.
  va.drain(); vb.drain()
  va.send({ t: 'vote', map: 'torus' })
  check(!(await vb.next(m => m.t === 'votes', 600).catch(() => null)), 'vote while round is live is ignored')
  va.send({ t: 'end' })
  const over = await vb.next(m => m.t === 'round' && m.round.over)
  check(over.round.vote === true && over.round.until > over.now, `vote opens on round end (${Math.round((over.round.until - over.now) / 1e3)} s)`)
  // Guest skip refused (checked right away while intermission clock has headroom).
  va.drain(); vb.drain()
  vb.send({ t: 'skip' })
  check(!(await va.next(m => m.t === 'round' && !m.round.over, 500).catch(() => null)), 'guest skip is refused')
  // Invalid map ignored; valid votes broadcast; joiner sees existing votes.
  va.send({ t: 'vote', map: 'nope' })
  check(!(await vb.next(m => m.t === 'votes', 400).catch(() => null)), 'invalid map vote is ignored')
  va.send({ t: 'vote', map: 'torus' })
  const v1 = await vb.next(m => m.t === 'votes')
  check(v1.votes[vwa.you] === 'torus', 'vote broadcast to room')
  vb.send({ t: 'vote', map: 'deep' })
  await va.next(m => m.t === 'votes' && m.votes[vwb.you] === 'deep')
  vc.send({ t: 'vote', map: 'torus' })
  await va.next(m => m.t === 'votes' && m.votes[vwc.you] === 'torus')
  const vd = client(V, { name: 'D' })
  const vwd = await vd.hello()
  check(vwd.votes?.[vwa.you] === 'torus' && vwd.votes?.[vwb.you] === 'deep' && vwd.round?.over, 'joiner mid-intermission receives live votes')
  // Voter leaving drops their vote; toggle-off clears own vote.
  vc.ws.close()
  const vdrop = await va.next(m => m.t === 'votes' && !(vwc.you in m.votes))
  check(!(vwc.you in vdrop.votes), 'leaver vote is removed and broadcast')
  vb.send({ t: 'vote', map: null })
  const vclr = await va.next(m => m.t === 'votes' && !(vwb.you in m.votes))
  check(!(vwb.you in vclr.votes) && vclr.votes[vwa.you] === 'torus', 'clearing vote removes only sender vote')
  // Host skip starts round 2 immediately on winning map (torus).
  va.send({ t: 'skip' })
  const r2 = await vb.next(m => m.t === 'round' && !m.round.over)
  check(r2.round.n === 2 && r2.map === 'torus' && r2.seed !== vwa.seed, `host skip starts round 2 on voted winner (${r2.map})`)
  // Rematch vote (voting for current map): stays on same map without changing map key.
  await new Promise(r => setTimeout(r, 2100)) // END_GAP
  va.send({ t: 'end' })
  await vb.next(m => m.t === 'round' && m.round.over)
  va.send({ t: 'vote', map: 'torus' })
  await vb.next(m => m.t === 'votes' && m.votes[vwa.you] === 'torus')
  va.send({ t: 'skip' })
  const r3 = await vb.next(m => m.t === 'round' && !m.round.over)
  check(r3.round.n === 3 && !r3.map, 'rematch vote keeps current arena cleanly')
  // No votes -> auto/random next map different from torus.
  await new Promise(r => setTimeout(r, 2100)) // END_GAP
  va.send({ t: 'end' })
  await vb.next(m => m.t === 'round' && m.round.over)
  va.send({ t: 'skip' })
  const r4 = await vb.next(m => m.t === 'round' && !m.round.over)
  check(r4.round.n === 4 && r4.map && r4.map !== 'torus', `0 votes -> random map different from current (${r4.map})`)
  for (const x of [va, vb, vd]) x.ws.close()
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
