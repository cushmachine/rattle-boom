// Rattle Boom's room server. One Durable Object per room, WebSocket hibernation.
//
// It is a RELAY with a scoreboard, not a simulation. BACKLOG.md made the call:
// host-authoritative rather than server-authoritative, because eight friends are
// not cheating at your game and it halves the work. So:
//
//   - each client owns its own body and says where it is (`s`, ~20 Hz);
//   - a shooter owns its own shots and says what it hit (`hit`), and the body
//     that was hit applies the damage and says when it died (`died`);
//   - the HOST (oldest human in the room) also runs the bots, so a bot is just
//     a body some client owns;
//   - this object only relays, keeps the roster, the seed and the score, and
//     decides who is host.
//
// Everything a client sends is broadcast to everyone else with `from` stamped
// on it. The only messages this object reads are the ones that change what it
// owns: hello, in, cls, bots, died, settings, start. A hello from another build (PROTOCOL in
// src/net.js) gets `reload` and a closed socket instead of a welcome.
//
// A hello puts you in the room, on the roster and (team mode) on a side; `in`
// is the first time you leave the lobby for the arena (main.js, deploy). Only
// humans who are in count toward the CAP, so a player sitting in the lobby
// pushes no bot out (2026-10-23). The sides count every human on the roster,
// in or not (2026-10-26), so each bot added evens them up as the roster shows
// them. In is for good: ESC back to the lobby
// leaves the body out there (match.js, deployed), so it keeps its slot.
//
// A room starts with company (2026-12-16): the first human into a room with no
// humans and no bots, brand new or emptied, finds START_BOTS AI pilots, so
// pressing START alone is not an empty arena. From then on the count is the
// host's, 0 included.
//
// The room's GAME and MAP are the host's (2026-10-23, protocol 5). The first
// hello proposes them (a `?map=`/`?mode=` link, or the creator's last pick);
// after that only the host changes them, with `settings`. Before the host
// sends `start` a change applies at once: a new seed, everyone's arena rebuilt
// in place (main.js setArena). Once started it waits for the next round and
// arrives on the `round` message, so nobody's arena changes under a fight.
// Until `start`, nothing scores: bots may already be fighting in the backdrop.
// Once started, the host can also cut a round short: `end` (END ROUND, same
// arena) or `settings` with `now` (SWITCH NOW: end it, and the next round is
// the new arena). Either way it is the normal result and a short intermission.
//
// The next round's arena is settled before the break is over (2026-12-24), so
// that a client can build it off screen instead of freezing as the round starts:
// map, mode and seed, kept in storage as `next` and sent as `{ t: 'next' }`. A
// break with a vote settles LEAD before its end, and that locks the vote; one
// after a host's change knows its map, so it settles as it begins; `skip` settles
// at once and starts SKIP_LEAD later. What is settled is what the round gets:
// votes after it are dropped, and a host's change after it waits for the round
// after. `next` also names an arena that is not changing (same seed): then there
// is nothing to build, and it only says the vote is over. A joiner finds it in
// the welcome. Clients never send it.
//
// The alarm has four jobs and the room's state says which: nobody here, it
// is the retirement the last departure set; a round over and no `next`, it
// settles one; a round over and `next` there, it ends the intermission; a round
// running, it is that round's clock running out.
//
// Two modes: 'dm', everybody for themselves, and 'team', two sides named after
// the gates (0 CYAN, 1 AMBER).
//
// Sides (2026-10-26, protocol 7). The room deals them — a joining human to
// the side with fewer humans, a new bot to the smaller side, a removed bot
// off the bigger one — and evens them up by moving bots when people leave.
// Until somebody places a body BY HAND (`side`: the host moves a bot, or a
// human moves themselves): from then on the room (`manual`) moves nobody,
// and uneven sides are allowed. It still deals new arrivals. It forgets the
// flag when it empties, or when the host changes the mode and everyone is
// dealt again. In team mode this object deals the sides: a human joins
// the side with fewer humans and keeps it; bots go where they even things up,
// and are the only bodies that ever move (_balance).

import { DurableObject } from 'cloudflare:workers'
import { PROTOCOL } from '../src/net.js'
import { CLASS_KEYS as CLASSES, MODE_KEYS as MODES, MAP_KEYS as MAPS } from '../src/constants.js'

const CAP = 8            // bodies in a room, humans and bots together
const START_BOTS = 3     // AI pilots the first human into a room finds (2026-12-16)
const ROOM_PATH = /^\/room\/([A-Za-z0-9]{3,12})$/ // the socket; the code is the room's name
// Rounds are timed (2026-10-23; shortened to 3 min 2026-12-04). There is no
// kill limit: the round runs ROUND_SECONDS from START or from the last
// intermission, and then the most kills win — a side's total in Team, a
// player's in Deathmatch — and a level top is a DRAW. A dial:
// `--var ROUND_SECONDS:6` under wrangler dev.
const ROUND_SECONDS = 180
const INTERMISSION = 15e3     // ms on the end-of-round pause & next-map vote
const HOST_INTERMISSION = 4e3 // ...after SWITCH NOW or a host-queued NEXT ROUND
const LEAD = 3.5e3       // ms before the end of a vote that the next arena is settled (at most a quarter of it)
const SKIP_LEAD = 1.5e3  // ms a settled arena has had, at the least, when the host's `skip` starts it
const SETTINGS_GAP = 250 // ms between two arena rebuilds a host can cause (see `settings`)
const END_GAP = 2e3      // ms between two rounds a host can end early (`end`, `settings` now)
const RETIRE = 60 * 60e3  // ms an empty room is kept before its storage is wiped
const HELLO_TIMEOUT = 10e3 // ms an un-greeted WebSocket may hold a room slot
const MAX_FRAME = 4096    // max WebSocket JSON payload size in bytes
const MAX_HIT_DMG = 300   // ceiling across all weapons including shotgun + headshots

const validCls = c => CLASSES.includes(c)
const validMap = m => typeof m === 'string' && MAPS.includes(m)
const RELAY_TYPES = new Set(['s', 'fire', 'hit', 'spot'])
const WEAPON_KEYS = new Set(['ar', 'sniper', 'pistol', 'shotgun'])
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function allowedOrigin(req, env) {
  const origin = req.headers.get('Origin')
  if (!origin) return true // non-browser clients (e.g. CLI test harnesses)
  let oUrl, rUrl
  try {
    oUrl = new URL(origin)
    rUrl = new URL(req.url)
  } catch {
    return false
  }
  if (oUrl.host === rUrl.host) return true
  if (LOCAL_HOSTS.has(rUrl.hostname) && LOCAL_HOSTS.has(oUrl.hostname)) return true
  if (env?.ALLOWED_ORIGINS) {
    for (const entry of String(env.ALLOWED_ORIGINS).split(',')) {
      const s = entry.trim()
      if (!s) continue
      if (s === oUrl.origin || s === oUrl.host || s === oUrl.hostname) return true
    }
  }
  return false
}

const finiteVec3 = a => Array.isArray(a) && a.length === 3 && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2])

const BOT_NAMES = ['Kestrel', 'Moth', 'Ratchet', 'Juno', 'Pike', 'Sable', 'Halcyon', 'Gizmo',
  'Wren', 'Cobalt', 'Tango', 'Vesper']

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this._meta = new Map()
    this._rates = new WeakMap()
    // Zero-wake hibernation keepalive: client sends 'ping', runtime replies 'pong'.
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')) } catch {}
    // Everything that must survive hibernation is in storage. Loaded once, then
    // written through on every change — the rule is persist first, cache second.
    ctx.blockConcurrencyWhile(() => this._load())
  }

  _getMeta(ws) {
    let m = this._meta.get(ws)
    if (m === undefined) {
      m = ws.deserializeAttachment() ?? null
      if (m) this._meta.set(ws, m)
    }
    return m
  }

  _setMeta(ws, m) {
    this._meta.set(ws, m)
    ws.serializeAttachment(m)
  }

  _rateOk(ws) {
    const now = Date.now()
    let b = this._rates.get(ws)
    if (!b) { b = { tokens: 60, at: now }; this._rates.set(ws, b) }
    b.tokens = Math.min(60, b.tokens + ((now - b.at) / 1000) * 50)
    b.at = now
    if (b.tokens < 1) return false
    b.tokens -= 1
    return true
  }

  async _load() {
    const st = this.ctx.storage
    const got = await st.get([
      'seed', 'bots', 'scores', 'round', 'nextId', 'map', 'mode',
      'teamKills', 'started', 'pending', 'manual', 'votes', 'next',
    ])
    this.seed = got.get('seed') ?? ((Math.random() * 4294967296) >>> 0)
    this.bots = got.get('bots') ?? []   // [{id, name, cls}]
    this.scores = got.get('scores') ?? {} // id -> {k, d, name}
    this.round = got.get('round') ?? { n: 1, over: false, winner: null }
    this.nextId = got.get('nextId') ?? 1
    this.map = got.get('map') ?? null // set by the first hello (see there)
    this.mode = got.get('mode') ?? null // likewise
    this.teamKills = got.get('teamKills') ?? [0, 0]
    this.started = got.get('started') ?? false // the host has pressed START
    this.pending = got.get('pending') ?? null  // { map, mode } for the next round
    this.manual = got.get('manual') ?? false   // somebody has placed a side by hand
    this.votes = got.get('votes') ?? {}        // human id -> map key, during intermission
    this.next = got.get('next') ?? null        // { map, mode, seed, at }: the next round's arena, once settled
    // A round running from before rounds had a clock (protocol 5) has no end:
    // it would run forever. Give it one from now, once, and arm it.
    if (this.started && !this.round.over && !this.round.ends) {
      this.round.ends = Date.now() + (Number(this.env.ROUND_SECONDS) || ROUND_SECONDS) * 1e3
      await st.put('round', this.round)
      await st.setAlarm(this.round.ends)
    }
  }

  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected a websocket', { status: 426 })
    }
    if (!allowedOrigin(req, this.env)) {
      return new Response('forbidden origin', { status: 403 })
    }
    // Evict stale un-greeted sockets first so idle connections cannot squat CAP.
    this._pruneUngreeted()
    // Count ALL open sockets (not just greeted ones) so un-greeted connections
    // cannot bypass CAP or block room retirement.
    const open = this.ctx.getWebSockets().filter(w => w.readyState === 1)
    if (open.length >= CAP) return new Response('room full', { status: 409 })

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    const id = 'p' + this.nextId++
    const now = Date.now()
    // The seed is written on every join, not at construction: a room that was
    // retired (see alarm) and is opened again picks a new seed in memory, and
    // this is where it becomes the room's for everyone who follows.
    await this.ctx.storage.put({ nextId: this.nextId, seed: this.seed })
    // No name yet: `hello` carries it. The attachment is what survives
    // hibernation, so everything we know about a socket lives on it.
    // The room code and country ride along for the play stats (see _play).
    // The code is on the socket because ctx.id.name is not promised after a
    // hibernated room wakes for a close.
    const room = new URL(req.url).pathname.match(ROOM_PATH)[1].toUpperCase()
    this._setMeta(server, { id, name: 'pilot', joined: now, ready: false, room, country: req.cf?.country ?? 'XX' })
    this.ctx.acceptWebSocket(server)
    const deadline = now + HELLO_TIMEOUT
    const curAlarm = await this.ctx.storage.getAlarm()
    if (!curAlarm || curAlarm > deadline) await this.ctx.storage.setAlarm(deadline)
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Close any open socket that has not completed `hello` within HELLO_TIMEOUT. */
  _pruneUngreeted() {
    const cutoff = Date.now() - HELLO_TIMEOUT
    for (const ws of this.ctx.getWebSockets()) {
      const m = this._getMeta(ws)
      if (m && !m.ready && (m.joined ?? 0) <= cutoff) {
        this._meta.delete(ws)
        try { ws.close(4008, 'hello timeout') } catch {}
      }
    }
  }

  // ------------------------------------------------------------------ sockets

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_FRAME) return
    if (!this._rateOk(ws)) return
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    if (!msg || typeof msg !== 'object') return
    const me = this._getMeta(ws)
    if (!me || me.left) return
    if (!me.ready && msg.t !== 'hello') return

    switch (msg.t) {
      case 'hello': {
        if (me.ready) return
        // Another build, or one from before there was a number: turned away
        // rather than let in to build its own arena. Its page says reload.
        if (msg.v !== PROTOCOL) {
          ws.send(JSON.stringify({ t: 'reload' }))
          ws.close(4000, 'new version, reload')
          return
        }
        me.name = clean(msg.name) || me.name
        me.cls = validCls(msg.cls) ? msg.cls : 'assault'
        // The first person in picks the arena; it stays with the room, like
        // the seed, so everyone after builds the same one.
        if (!this.map) {
          this.map = validMap(msg.map) ? msg.map : 'blocks'
          this.mode = MODES.includes(msg.mode) ? msg.mode : 'dm'
          await this.ctx.storage.put({ map: this.map, mode: this.mode })
        }
        // A room opened before there were modes has a map and no mode: it was
        // a deathmatch, so it still is.
        this.mode ??= 'dm'
        // Your side, dealt once, before you count as here. Humans never move.
        if (this.mode === 'team') me.team ??= this._joinSide()
        me.ready = true
        this._setMeta(ws, me)
        // Company for a first arrival. Only now that this human has a side and
        // is counted, so the bots are dealt round them.
        if (this._humans().length === 1 && !this.bots.length) {
          for (let i = 0; i < START_BOTS; i++) this._addBot()
          await this.ctx.storage.put({ bots: this.bots, scores: this.scores, nextId: this.nextId })
        }
        // A human always gets in if there is a body to give up: bots make room.
        await this._fit()
        if (this._balance()) await this.ctx.storage.put('bots', this.bots)
        this.scores[me.id] ??= { k: 0, d: 0 }
        this.scores[me.id].name = me.name
        await this.ctx.storage.put('scores', this.scores)
        ws.send(JSON.stringify({
          t: 'welcome', you: me.id, cap: CAP, scores: this.scores, round: this.round, votes: this.votes, now: Date.now(),
          ...this._arena(), host: this._host()?.id ?? me.id, next: this._nextArena(),
        }))
        this._broadcastRoster()
        this._play('join', me, this._humans().length)
        return
      }

      case 'in': {
        if (me.in) return
        me.in = true
        this._setMeta(ws, me)
        // Now a body: a bot makes room if the room is at the cap, and the
        // sides even up round the new arrival.
        await this._fit()
        if (this._balance()) await this.ctx.storage.put('bots', this.bots)
        this._broadcastRoster()
        return
      }

      case 'settings': {
        // The host's game and map. Anything else it names is the current one.
        if (this._host()?.id !== me.id) return
        // Once the next arena is settled, a change is to that one, for the round after it.
        const from = this.next ?? this
        const map = validMap(msg.map) ? msg.map : from.map
        const mode = MODES.includes(msg.mode) ? msg.mode : from.mode
        const same = map === from.map && mode === from.mode
        if (!this.started) {
          // A no-op re-rolls nothing. And a rebuild is everybody's whole arena,
          // so at most one per SETTINGS_GAP: the host's client already holds a
          // burst of clicks back to its last one (lobby.js), and anything
          // faster than that is not a person.
          if (same) return
          const now = Date.now()
          if (now - (this.lastApply ?? 0) < SETTINGS_GAP) return
          this.lastApply = now
          await this._apply(map, mode)
        } else if (msg.now && !same && !this.round.over) {
          // SWITCH NOW: the change is pending for exactly as long as the short
          // intermission the end of this round starts; the alarm applies it.
          if (!this._endGap()) return
          this.pending = { map, mode }
          await this.ctx.storage.put('pending', this.pending)
          await this._endRound('switch', this._hostIntermissionMs())
          return
        } else {
          const pending = same ? null : { map, mode }
          if (JSON.stringify(pending) === JSON.stringify(this.pending)) return
          this.pending = pending
          await this.ctx.storage.put('pending', this.pending)
        }
        this._send(null, { t: 'settings', ...this._arena() })
        return
      }

      case 'end': {
        // END ROUND: the host stops this round where it stands. Opens the
        // intermission vote unless the host already queued a NEXT ROUND change.
        if (this._host()?.id !== me.id || !this.started || this.round.over || !this._endGap()) return
        await this._endRound('host', this.pending ? this._hostIntermissionMs() : this._intermissionMs())
        return
      }

      case 'vote': {
        // Next-map vote during the end-of-round pause. Humans only; null clears.
        if (!this.started || !this.round.over || !this.round.vote || this.next) return
        const next = msg.map == null || msg.map === '' ? null : validMap(msg.map) ? msg.map : undefined
        if (next === undefined) return
        if ((this.votes[me.id] ?? null) === next) return
        if (next == null) delete this.votes[me.id]
        else this.votes[me.id] = next
        await this.ctx.storage.put('votes', this.votes)
        this._send(null, { t: 'votes', votes: this.votes })
        return
      }

      case 'skip': {
        // Host ends the intermission pause early: now, if there is no arena to
        // build or it has been known for SKIP_LEAD, else as soon as it has.
        if (this._host()?.id !== me.id || !this.started || !this.round.over) return
        const now = Date.now(), settled = !!this.next
        this.next ??= this._pickNext()
        const until = this.next.seed === this.seed ? now : Math.min(this.round.until ?? now, this.next.at + SKIP_LEAD)
        if (until <= now) await this._startNextRound()
        else if (!settled || until < this.round.until) await this._lock(until)
        return
      }

      case 'start': {
        // The first round, from scratch: whatever the bots did in the backdrop
        // before this never counted (died, below) and the board starts at 0.
        if (this._host()?.id !== me.id || this.started) return
        this.started = true
        // The setup as the host saw it when they pressed: their last pick may
        // not have come yet, or came too soon after the one before (SETTINGS_GAP).
        const map = validMap(msg.map) ? msg.map : this.map
        const mode = MODES.includes(msg.mode) ? msg.mode : this.mode
        if (map !== this.map || mode !== this.mode) {
          await this._apply(map, mode)
          this._send(null, { t: 'settings', ...this._arena() })
        }
        this.round = this._newRound(1)
        this.votes = {}
        for (const sc of Object.values(this.scores)) { sc.k = 0; sc.d = 0 }
        this.teamKills = [0, 0]
        await this.ctx.storage.put({ started: true, round: this.round, scores: this.scores, teamKills: this.teamKills, votes: this.votes })
        await this.ctx.storage.setAlarm(this.round.ends)
        this._send(null, { t: 'round', round: this.round, scores: this.scores, ...this._teams(), started: true, now: Date.now() })
        return
      }

      case 'side': {
        // Over to the other side. A bot, by the host; yourself, by anybody.
        // Never somebody else. The client times its own: at once before it
        // is in or before START, at its next spawn mid-round (main.js).
        if (this.mode !== 'team') return
        const id = idOf(msg.id ?? me.id)
        const isBot = this.bots.some(b => b.id === id)
        if (isBot ? this._host()?.id !== me.id : id !== me.id) return
        const now = Date.now()
        this.sideAt ??= new Map()
        if (now - (this.sideAt.get(id) ?? 0) < SETTINGS_GAP) return
        this.sideAt.set(id, now)
        const body = isBot ? this.bots.find(b => b.id === id) : me
        const team = msg.team === 0 || msg.team === 1 ? msg.team : 1 - (body.team ?? 0)
        if (body.team === team) return
        body.team = team
        if (!isBot) this._setMeta(ws, me)
        // Its kills stay with the side it left; its row starts over here.
        const sc = this.scores[id]
        if (sc) sc.k = sc.d = 0
        this.manual = true
        await this.ctx.storage.put({ bots: this.bots, scores: this.scores, manual: true })
        this._broadcastRoster()
        return
      }

      case 'cls': {
        // A class change. Kept on the roster and not relayed: the change
        // itself applies at the player's next spawn (main.js), and the roster
        // is how everyone, including the player, learns of it.
        if (!validCls(msg.c)) return
        me.cls = msg.c
        this._setMeta(ws, me)
        this._broadcastRoster()
        return
      }

      case 'bots': {
        // Only the host decides how many bots there are — it is also the one
        // that has to run them.
        if (this._host()?.id !== me.id) return
        const want = Math.max(0, Math.min(CAP - this._playing().length, msg.n | 0))
        while (this.bots.length < want) this._addBot()
        while (this.bots.length > want) this._dropBot()
        this._balance()
        await this.ctx.storage.put({ bots: this.bots, scores: this.scores, nextId: this.nextId })
        this._broadcastRoster()
        return
      }

      case 'died': {
        // The victim's owner reports its own death; `by` is whoever it says
        // killed it. Scores only move while a round is live.
        if (this.round.over) return
        const victim = idOf(msg.id ?? me.id)
        const by = idOf(msg.by) || null
        if (!this._owns(me, victim)) return
        const weapon = typeof msg.w === 'string' && WEAPON_KEYS.has(msg.w) ? msg.w : undefined
        const wField = weapon ? { w: weapon } : {}
        // Before START the death still goes out — it is what throws a bot's
        // corpse and fills the feed on everybody else's backdrop — but it
        // pays and counts nothing.
        if (!this.started) {
          this._send(null, { t: 'died', id: victim, by, ...wField, hs: msg.hs ? 1 : 0, scores: this.scores, ...this._teams(), from: me.id })
          return
        }
        const sv = this.scores[victim] ??= { k: 0, d: 0 }
        sv.d++
        // In team mode a teammate's kill counts the death and pays nobody.
        // Friendly fire is off on every client, so this only happens if one
        // of them is lying or out of date; the room does not take its word.
        const team = this.mode === 'team'
        const side = by && this._teamOf(by)
        const paid = by && by !== victim && Object.hasOwn(this.scores, by) && !(team && side === this._teamOf(victim))
        if (paid) {
          this.scores[by].k++
          if (team && side != null) this.teamKills[side]++
        }
        // No limit to reach: the clock ends the round (alarm, _endRound).
        await this.ctx.storage.put({ scores: this.scores, teamKills: this.teamKills })
        this._send(null, { t: 'died', id: victim, by, ...wField, hs: msg.hs ? 1 : 0, scores: this.scores, ...this._teams(), from: me.id })
        return
      }

      default: {
        // Strict allowlist of relayed gameplay messages + ownership/shape checks.
        if (!RELAY_TYPES.has(msg.t)) return
        if (msg.t === 's') {
          if (!Array.isArray(msg.b) || !msg.b.length) return
          const owned = []
          for (let i = 0; i < msg.b.length && owned.length < CAP; i++) {
            const e = msg.b[i]
            if (e && typeof e.id === 'string' && this._owns(me, e.id)) owned.push(e)
          }
          if (!owned.length) return
          msg.b = owned
        } else if (msg.t === 'fire') {
          if (!this._owns(me, idOf(msg.id))) return
          if (!finiteVec3(msg.o) || !finiteVec3(msg.d)) return
        } else if (msg.t === 'hit') {
          if (!this._owns(me, idOf(msg.by))) return
          if (typeof msg.to !== 'string' || typeof msg.dmg !== 'number' || !Number.isFinite(msg.dmg) || msg.dmg <= 0) return
          msg.dmg = Math.min(MAX_HIT_DMG, msg.dmg)
          if (msg.src != null && !finiteVec3(msg.src)) delete msg.src
        } else if (msg.t === 'spot') {
          if (!this._owns(me, idOf(msg.by))) return
        }
        msg.from = me.id
        this._send(ws, msg)
      }
    }
  }

  async webSocketClose(ws) { await this._left(ws) }
  async webSocketError(ws) { await this._left(ws) }

  async _left(ws) {
    const me = this._getMeta(ws)
    try { ws.close(1000, 'bye') } catch {}
    if (!me || me.left) return
    me.left = true
    this._setMeta(ws, me)
    this._meta.delete(ws)
    this.sideAt?.delete(me.id)
    if (!me.ready) {
      // Un-greeted socket: only arm retirement if no sockets remain at all.
      if (!this.ctx.getWebSockets().some(w => w !== ws && w.readyState === 1)) {
        await this.ctx.storage.setAlarm(Date.now() + (Number(this.env.RETIRE_MS) || RETIRE))
      }
      return
    }
    delete this.scores[me.id]
    const voted = me.id in this.votes
    if (voted) delete this.votes[me.id]
    // Nobody left: forget the bots too, so an empty room does not come back
    // with the last crowd's count a week later; the next one in gets what a
    // new room does (hello). The seed stays — the link still means the same
    // arena.
    const humans = this._humans(ws).length
    const empty = !humans
    if (empty) {
      this.bots = []
      this.scores = {}
      this.round = { n: 1, over: false, winner: null }
      this.teamKills = [0, 0]
      // Back to setup: whoever opens it next is the host, and starts it.
      this.started = false
      this.pending = null
      this.manual = false
      this.votes = {}
      this.next = null
    } else this._balance(ws)
    this._play('leave', me, humans, Math.round((Date.now() - me.joined) / 1000))
    // The team totals stay: a side's kills are the side's, not the leaver's.
    await this.ctx.storage.put({
      scores: this.scores, bots: this.bots, round: this.round, teamKills: this.teamKills,
      started: this.started, pending: this.pending, manual: this.manual, votes: this.votes, next: this.next,
    })
    // ...and retire it in an hour if nobody comes back (see alarm). Replaces a
    // pending intermission, which an empty room has no use for.
    if (empty) await this.ctx.storage.setAlarm(Date.now() + (Number(this.env.RETIRE_MS) || RETIRE))
    this._send(ws, { t: 'left', id: me.id })
    if (!empty && voted && this.round.over && this.round.vote) {
      this._send(ws, { t: 'votes', votes: this.votes })
    }
    this._broadcastRoster(ws)
  }

  /**
   * One alarm, four jobs, and the room's own state says which.
   *
   *   nobody here  — the retirement the last departure set up: every key goes,
   *                  so the rooms anyone ever opened do not pile up forever,
   *                  and the object starts over in memory. Opening the link
   *                  again after that is a fresh room with a new seed.
   *   round over, `next` not settled
   *                — LEAD before the end of an intermission: tally any map vote
   *                  (or pick a random different map if nobody voted), settle
   *                  the next arena and tell everybody. Early (a hello timeout
   *                  took the alarm) it re-arms; too late, it starts the round.
   *   round over, `next` settled
   *                — the end of the intermission: start the next round with
   *                  scores at zero, and arm its clock.
   *   round on     — its clock, if it has run out: the round ends on the
   *                  score as it stands. Early (a retirement alarm in a room
   *                  that emptied and filled again) it re-arms the clock.
   *
   * There is only ever one alarm, so each job sets the next one. The clock
   * survives hibernation because it is the stored round's `ends`/`until`, not memory.
   */
  async alarm() {
    this._pruneUngreeted()
    // Any remaining socket counts, not just greeted ones: someone halfway
    // through joining within HELLO_TIMEOUT is not an empty room.
    const live = this.ctx.getWebSockets().filter(w => w.readyState === 1)
    if (!live.length) {
      await this.ctx.storage.deleteAll()
      await this._load()
      return
    }
    if (!this.started) return // a refilled room in setup: no clock yet
    if (!this.round.over) {
      if (!this.round.ends) return
      if (Date.now() < this.round.ends - 50) { await this.ctx.storage.setAlarm(this.round.ends); return }
      await this._endRound('time', this.pending ? this._hostIntermissionMs() : this._intermissionMs())
      return
    }
    const now = Date.now(), until = this.round.until ?? 0, lock = until - this._leadMs()
    if (!this.next && now < lock - 50) await this.ctx.storage.setAlarm(lock)
    else if (now >= until - 50) await this._startNextRound()
    else if (this.next) await this.ctx.storage.setAlarm(until)
    else await this._lock(until)
  }

  _intermissionMs() { return Number(this.env.INTERMISSION_MS) || INTERMISSION }
  _leadMs() { return Math.min(LEAD, this._intermissionMs() / 4) }
  _hostIntermissionMs() { return Number(this.env.HOST_INTERMISSION_MS) || HOST_INTERMISSION }

  /**
   * Decide the next map when a vote intermission ends: most human votes wins
   * (ties broken randomly). If nobody voted, advance to a random map different
   * from the one just played.
   */
  _pickVotedMap() {
    const here = new Set(this._humans().map(h => h.id))
    const tally = new Map()
    for (const [id, map] of Object.entries(this.votes)) {
      if (!here.has(id) || !validMap(map)) continue
      tally.set(map, (tally.get(map) ?? 0) + 1)
    }
    if (tally.size > 0) {
      let top = 0
      for (const n of tally.values()) if (n > top) top = n
      const winners = [...tally.entries()].filter(([, n]) => n === top).map(([m]) => m)
      return winners[(Math.random() * winners.length) | 0]
    }
    const others = MAPS.filter(m => m !== this.map)
    const pool = others.length ? others : MAPS
    return pool[(Math.random() * pool.length) | 0]
  }

  /**
   * The next round's arena: the host's pending change first, otherwise the map
   * vote (or a random different map when nobody voted). A new arena is a new
   * seed; the one we are in keeps its own.
   */
  _pickNext() {
    const { map, mode } = this.pending ?? { map: this.round.vote ? this._pickVotedMap() : this.map, mode: this.mode }
    const same = map === this.map && mode === this.mode
    return { map, mode, seed: same ? this.seed : (Math.random() * 4294967296) >>> 0, at: Date.now() }
  }

  /** `next`, as clients are told it, or null. */
  _nextArena() { return this.next && { map: this.next.map, mode: this.next.mode, seed: this.next.seed } }

  /** Settle the next arena, if it is not yet, and start its round at `until`. */
  async _lock(until) {
    this.next ??= this._pickNext()
    this.round.until = until
    await this.ctx.storage.put({ next: this.next, round: this.round })
    await this.ctx.storage.setAlarm(until)
    this._sendNext()
  }

  _sendNext() { this._send(null, { t: 'next', ...this._nextArena(), until: this.round.until, now: Date.now() }) }

  /** Leave the intermission and start the next round (from alarm or host `skip`). */
  async _startNextRound() {
    for (const s of Object.values(this.scores)) { s.k = 0; s.d = 0 }
    this.teamKills = [0, 0]
    const next = this.next ?? this._pickNext(), change = next.seed !== this.seed
    // A change the host made after this was settled stays, for the round after.
    if (this.pending?.map === next.map && this.pending.mode === next.mode) this.pending = null
    this.next = null
    this.votes = {}
    this.round = this._newRound(this.round.n + 1)
    if (change) await this._apply(next.map, next.mode, next.seed)
    await this.ctx.storage.put({ scores: this.scores, round: this.round, teamKills: this.teamKills, votes: this.votes, pending: this.pending, next: null })
    await this.ctx.storage.setAlarm(this.round.ends)
    this._send(null, { t: 'round', round: this.round, scores: this.scores, ...this._teams(), ...(change ? this._arena() : {}), votes: this.votes, now: Date.now() })
  }

  /** A fresh round `n`, its clock running from now. */
  _newRound(n) {
    const secs = Number(this.env.ROUND_SECONDS) || ROUND_SECONDS
    return { n, over: false, winner: null, ends: Date.now() + secs * 1e3 }
  }

  /** May the host end a round early now? At most one per END_GAP. */
  _endGap() {
    const now = Date.now()
    if (now - (this.lastEnd ?? 0) < END_GAP) return false
    this.lastEnd = now
    return true
  }

  /**
   * End the running round on the score as it stands — the clock (`time`),
   * END ROUND (`host`) or SWITCH NOW (`switch`, with the host's change in
   * `pending`) — and arm the intermission: its vote's end, or if there is none
   * the next arena is settled here. The most kills win: a side's total
   * in Team, a player's in Deathmatch. Level at the top is a draw, and so is
   * a round nobody scored in. `winner` is a player id, `team` a side.
   */
  async _endRound(reason, wait) {
    const until = Date.now() + wait
    const vote = reason !== 'switch' && !this.pending
    const r = { n: this.round.n, over: true, winner: null, reason, until, ...(vote ? { vote: true } : {}) }
    if (this.mode === 'team') {
      const [c, a] = this.teamKills
      if (c === a) r.draw = true
      else r.team = c > a ? 0 : 1
    } else {
      const here = new Set(this._roster().map(x => x.id))
      const rows = Object.entries(this.scores).filter(([id]) => here.has(id)).map(([id, sc]) => [id, sc.k])
      const top = Math.max(0, ...rows.map(([, k]) => k))
      const leaders = rows.filter(([, k]) => k === top)
      if (top === 0 || leaders.length !== 1) r.draw = true
      else r.winner = leaders[0][0]
    }
    if (this.pending) r.next = this.pending
    this.round = r
    this.votes = {}
    this.next = vote ? null : this._pickNext()
    await this.ctx.storage.put({ round: this.round, pending: this.pending, votes: this.votes, next: this.next })
    await this.ctx.storage.setAlarm(vote ? until - this._leadMs() : until)
    this._send(null, { t: 'round', round: this.round, scores: this.scores, ...this._teams(), pending: this.pending, votes: this.votes, now: Date.now() })
    if (this.next) this._sendNext()
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Play stats: one log line per join and leave, and one Analytics Engine row
   * where PLAYS is bound (production only). No IP, no name. SQL depends on the
   * column order: index1 room; blob1 play, blob2 map, blob3 mode, blob4 class,
   * blob5 country; double1 humans and double2 bots after the event, double3
   * seconds since the socket opened (lobby included), double4 1 if the player ever got a body.
   */
  _play(play, me, humans, seconds = 0) {
    const ev = {
      play, room: me.room, map: this.map, mode: this.mode, cls: me.cls, country: me.country,
      humans, bots: this.bots.length, seconds, played: me.in ? 1 : 0,
    }
    console.log(JSON.stringify(ev))
    // A stats write must never cost anyone a join.
    try {
      this.env.PLAYS?.writeDataPoint({
        indexes: [ev.room],
        blobs: [play, ev.map, ev.mode, ev.cls, ev.country],
        doubles: [humans, ev.bots, seconds, ev.played],
      })
    } catch (e) { console.error('play stats:', e.message) }
  }

  /** Connected, greeted humans, oldest first. `without` is a socket on its way out. */
  _humans(without = null) {
    const out = []
    for (const w of this.ctx.getWebSockets()) {
      if (w === without || w.readyState !== 1) continue
      const a = this._getMeta(w)
      if (!a || !a.ready || a.left) continue
      out.push({ ws: w, ...a })
    }
    // Two joins in one tick share a timestamp; the id breaks the tie, or the
    // host flips on every join and the bots are rebuilt each time.
    return out.sort((a, b) => a.joined - b.joined || a.id.slice(1) - b.id.slice(1))
  }

  _host(without = null) { return this._humans(without)[0] ?? null }

  /** The humans who are bodies: been in at least once (see `in`). */
  _playing(without = null) { return this._humans(without).filter(h => h.in) }

  /** A human may report deaths for itself; the host also for the bots. */
  _owns(me, id) {
    if (id === me.id) return true
    return this._host()?.id === me.id && this.bots.some(b => b.id === id)
  }

  async _fit() {
    let changed = false
    while (this._playing().length + this.bots.length > CAP && this.bots.length) {
      this._dropBot()
      changed = true
    }
    if (changed) await this.ctx.storage.put({ bots: this.bots, scores: this.scores })
  }

  /** Everything a client builds its arena and its lobby from. */
  _arena() {
    return {
      map: this.map, mode: this.mode, seed: this.seed,
      started: this.started, pending: this.pending,
      host: this._host()?.id ?? null, roster: this._roster(), ...this._teams(),
    }
  }

  /**
   * Make `map` and `mode` the room's: a fresh seed unless one was settled (a new
   * arena, not the old rocks in a new room), and, if the mode changed, everyone dealt again —
   * sides for a team game, none for a deathmatch. Team totals start over.
   */
  async _apply(map, mode, seed = (Math.random() * 4294967296) >>> 0) {
    const was = this.mode
    this.map = map
    this.mode = mode
    this.seed = seed
    this.teamKills = [0, 0]
    if (mode !== was) {
      const humans = this._humans()
      for (const h of humans) { delete h.team; this._attach(h) }
      for (const b of this.bots) delete b.team
      this.manual = false // everyone is dealt again, so nobody's placement stands
      if (mode === 'team') {
        // In arrival order, the way they would have been dealt joining.
        for (const h of humans) { h.team = this._joinSide(); this._attach(h) }
        this._balance()
      }
    }
    await this.ctx.storage.put({
      map, mode, seed, teamKills: this.teamKills, bots: this.bots, manual: this.manual,
    })
  }

  /** Write a _humans() entry back onto its socket. */
  _attach(h) {
    const { ws, ...me } = h
    this._setMeta(ws, me)
  }

  /** The team totals, for a message, in team mode only. */
  _teams() { return this.mode === 'team' ? { teams: this.teamKills } : {} }

  /** 0 or 1 for anybody on the roster, else null. */
  _teamOf(id, without = null) {
    return this._humans(without).find(h => h.id === id)?.team ?? this.bots.find(b => b.id === id)?.team ?? null
  }

  /**
   * [humans, bodies] per side. A human on the roster counts as a body whether
   * or not they are in yet (2026-10-26, Charles: every bot you add should even
   * the sides up): the sides are balanced as the roster shows them, not as the
   * field happens to look while someone is still choosing a loadout.
   */
  _count(without = null) {
    const n = [[0, 0], [0, 0]]
    for (const h of this._humans(without)) if (h.team != null) { n[h.team][0]++; n[h.team][1]++ }
    for (const b of this.bots) if (b.team != null) n[b.team][1]++
    return n
  }

  /** The side with fewer bodies; a tie is CYAN. */
  _smaller(without = null) {
    const n = this._count(without)
    return n[1][1] < n[0][1] ? 1 : 0
  }

  /**
   * Where a joining human goes: fewer humans, then fewer bodies, then CYAN.
   * Humans first because bots will move to even out the bodies and people
   * will not, so the humans are the split that sticks.
   */
  _joinSide() {
    const n = this._count()
    if (n[0][0] !== n[1][0]) return n[1][0] < n[0][0] ? 1 : 0
    return this._smaller()
  }

  /**
   * Bots only, from the bigger side to the smaller, until the sides are within
   * one. Last in, first moved, with its kills and deaths zeroed. A side of
   * humans bigger by two or more stays that way: nobody is moved off a team
   * they joined. `without` is a socket on its way out. Writes nothing;
   * returns whether it moved anybody.
   */
  _balance(without = null) {
    if (this.mode !== 'team') return false
    let moved = false
    for (const b of this.bots) if (b.team == null) { b.team = this._smaller(without); moved = true }
    if (this.manual) return moved // placed by hand: nobody is moved back
    for (;;) {
      const n = this._count(without)
      const big = n[0][1] > n[1][1] ? 0 : 1
      if (n[big][1] - n[1 - big][1] <= 1) break
      const bot = this.bots.findLast(b => b.team === big)
      if (!bot) break
      bot.team = 1 - big
      // Its kills went to the side it left; its row starts over on this one.
      const s = this.scores[bot.id]
      if (s) s.k = s.d = 0
      moved = true
    }
    return moved
  }

  /** One bot in, on the smaller side in team mode. The caller persists. */
  _addBot() {
    const used = new Set(this.bots.map(b => b.name))
    const name = BOT_NAMES.find(n => !used.has(n)) ?? 'Bot ' + this.nextId
    // A fair pick each, so a room of bots is a mix of all the classes.
    const bot = { id: 'b' + this.nextId++, name, cls: CLASSES[(Math.random() * CLASSES.length) | 0] }
    // A new bot evens the sides up.
    if (this.mode === 'team') bot.team = this._smaller()
    this.bots.push(bot)
    this.scores[bot.id] = { k: 0, d: 0, name, bot: true }
  }

  /**
   * One bot out: the last one in, or in team mode the last one on the bigger
   * side, so taking bots away never makes the sides more uneven.
   */
  _dropBot() {
    let i = this.bots.length - 1
    if (this.mode === 'team') {
      const n = this._count()
      const big = n[0][1] > n[1][1] ? 0 : n[1][1] > n[0][1] ? 1 : null
      if (big != null) {
        const j = this.bots.findLastIndex(b => b.team === big)
        if (j >= 0) i = j
      }
    }
    const [bot] = this.bots.splice(i, 1)
    delete this.scores[bot.id]
  }

  _roster(without = null) {
    return [
      ...this._humans(without).map(h => ({ id: h.id, name: h.name, bot: false, cls: h.cls ?? 'assault', ...side(h), ...(h.in ? { in: true } : {}) })),
      // ?? because a room stored before classes has bots without one.
      ...this.bots.map(b => ({ id: b.id, name: b.name, bot: true, cls: b.cls ?? 'assault', ...side(b) })),
    ]
  }

  _broadcastRoster(without = null) {
    this._send(without, {
      t: 'roster', host: this._host(without)?.id ?? null,
      roster: this._roster(without), scores: this.scores,
    })
  }

  /** To every greeted socket except `skip`. */
  _send(skip, msg) {
    const s = JSON.stringify(msg)
    for (const w of this.ctx.getWebSockets()) {
      if (w === skip || w.readyState !== 1) continue
      const a = this._getMeta(w)
      if (!a?.ready || a.left) continue
      try { w.send(s) } catch {}
    }
  }
}

// `team` only where there is one: a deathmatch roster is exactly what it was.
const side = x => x.team != null ? { team: x.team } : {}

// An id off the wire: anything but a string or a number is nobody's.
const idOf = v => typeof v === 'string' || typeof v === 'number' ? String(v) : ''
const clean = s => (typeof s === 'string' ? s : '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16)

export default {
  async fetch(req, env) {
    // /room/<code> is the socket. Everything else is the static game, which
    // the assets binding serves before this handler ever runs.
    const url = new URL(req.url)
    const m = url.pathname.match(ROOM_PATH)
    if (m) {
      // Reject non-WebSocket and disallowed origins before waking a Durable Object.
      if (req.headers.get('Upgrade') !== 'websocket') {
        return new Response('expected a websocket', { status: 426 })
      }
      if (!allowedOrigin(req, env)) {
        return new Response('forbidden origin', { status: 403 })
      }
      return env.ROOMS.getByName(m[1].toUpperCase()).fetch(req)
    }
    // Only a path with no file gets this far. dist/_headers keeps all of app/ for
    // a year, a 404 too: whoever came while a deploy was going out, new page and
    // old files, was left without a stylesheet for good.
    const res = await env.ASSETS.fetch(req)
    if (res.status !== 404) return res
    const headers = new Headers(res.headers)
    headers.set('Cache-Control', 'no-store')
    return new Response(res.body, { status: 404, headers })
  },
}
