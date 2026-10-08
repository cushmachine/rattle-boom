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
// owns: hello, bots, died.

import { DurableObject } from 'cloudflare:workers'

const CAP = 8            // bodies in a room, humans and bots together
const KILL_LIMIT = 25    // first to this wins the round
const INTERMISSION = 8e3 // ms on the scoreboard before the next round
const RETIRE = 60 * 60e3  // ms an empty room is kept before its storage is wiped

const BOT_NAMES = ['Wiggin', 'Bean', 'Petra', 'Alai', 'Dink', 'Crazy Tom', 'Shen', 'Hot Soup',
  'Bonzo', 'Fly Molo', 'Carn', 'Vlad']

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    // Everything that must survive hibernation is in storage. Loaded once, then
    // written through on every change — the rule is persist first, cache second.
    ctx.blockConcurrencyWhile(() => this._load())
  }

  async _load() {
    const st = this.ctx.storage
    this.seed = (await st.get('seed')) ?? ((Math.random() * 4294967296) >>> 0)
    this.bots = (await st.get('bots')) ?? []   // [{id, name}]
    this.scores = (await st.get('scores')) ?? {} // id -> {k, d, name}
    this.round = (await st.get('round')) ?? { n: 1, over: false, winner: null }
    this.nextId = (await st.get('nextId')) ?? 1
    this.map = (await st.get('map')) ?? null // set by the first hello (see there)
    this.rules = (await st.get('rules')) ?? null // likewise
  }

  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected a websocket', { status: 426 })
    }
    const humans = this._humans()
    if (humans.length >= CAP) return new Response('room full', { status: 409 })

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    const id = 'p' + this.nextId++
    // The seed is written on every join, not at construction: a room that was
    // retired (see alarm) and is opened again picks a new seed in memory, and
    // this is where it becomes the room's for everyone who follows.
    await this.ctx.storage.put({ nextId: this.nextId, seed: this.seed })
    // No name yet: `hello` carries it. The attachment is what survives
    // hibernation, so everything we know about a socket lives on it.
    server.serializeAttachment({ id, name: 'pilot', joined: Date.now(), ready: false })
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  // ------------------------------------------------------------------ sockets

  async webSocketMessage(ws, raw) {
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    const me = ws.deserializeAttachment()
    if (!me) return

    switch (msg.t) {
      case 'hello': {
        me.name = clean(msg.name) || me.name
        // The first person in picks the arena; it stays with the room, like
        // the seed, so everyone after builds the same one.
        if (!this.map) {
          this.map = typeof msg.map === 'string' && /^[a-z]{3,16}$/.test(msg.map) ? msg.map : 'classic'
          await this.ctx.storage.put('map', this.map)
        }
        if (!this.rules) {
          this.rules = typeof msg.rules === 'string' && /^[a-z]{3,16}$/.test(msg.rules) ? msg.rules : 'arena'
          await this.ctx.storage.put('rules', this.rules)
        }
        me.ready = true
        ws.serializeAttachment(me)
        // A human always gets in if there is a body to give up: bots make room.
        await this._fit()
        this.scores[me.id] ??= { k: 0, d: 0 }
        this.scores[me.id].name = me.name
        await this.ctx.storage.put('scores', this.scores)
        ws.send(JSON.stringify({
          t: 'welcome', you: me.id, seed: this.seed, map: this.map, rules: this.rules, cap: CAP, limit: KILL_LIMIT,
          host: this._host()?.id ?? me.id, roster: this._roster(), scores: this.scores,
          round: this.round,
        }))
        this._broadcastRoster()
        return
      }

      case 'bots': {
        // Only the host decides how many bots there are — it is also the one
        // that has to run them.
        if (this._host()?.id !== me.id) return
        const want = Math.max(0, Math.min(CAP - this._humans().length, msg.n | 0))
        while (this.bots.length < want) {
          const used = new Set(this.bots.map(b => b.name))
          const name = BOT_NAMES.find(n => !used.has(n)) ?? 'Bot ' + this.nextId
          const bot = { id: 'b' + this.nextId++, name }
          this.bots.push(bot)
          this.scores[bot.id] = { k: 0, d: 0, name, bot: true }
        }
        while (this.bots.length > want) delete this.scores[this.bots.pop().id]
        await this.ctx.storage.put({ bots: this.bots, scores: this.scores, nextId: this.nextId })
        this._broadcastRoster()
        return
      }

      case 'died': {
        // The victim's owner reports its own death; `by` is whoever it says
        // killed it. Scores only move while a round is live.
        if (this.round.over) return
        const victim = String(msg.id ?? me.id)
        const by = msg.by ? String(msg.by) : null
        if (!this._owns(me, victim)) return
        const sv = this.scores[victim] ??= { k: 0, d: 0 }
        sv.d++
        if (by && by !== victim && this.scores[by]) this.scores[by].k++
        const winner = by && this.scores[by]?.k >= KILL_LIMIT ? by : null
        if (winner) this.round = { n: this.round.n, over: true, winner }
        await this.ctx.storage.put({ scores: this.scores, round: this.round })
        this._send(null, { t: 'died', id: victim, by, w: msg.w, scores: this.scores, from: me.id })
        if (winner) {
          this._send(null, { t: 'round', round: this.round, scores: this.scores })
          await this.ctx.storage.setAlarm(Date.now() + INTERMISSION)
        }
        return
      }

      default:
        // Everything else is the clients talking to each other.
        msg.from = me.id
        this._send(ws, msg)
    }
  }

  async webSocketClose(ws) { await this._left(ws) }
  async webSocketError(ws) { await this._left(ws) }

  async _left(ws) {
    const me = ws.deserializeAttachment()
    try { ws.close(1000, 'bye') } catch {}
    if (!me) return
    delete this.scores[me.id]
    // Nobody left: forget the bots too, so an empty room does not come back
    // populated by strangers a week later. The seed stays — the link still
    // means the same arena.
    const empty = !this._humans(ws).length
    if (empty) {
      this.bots = []
      this.scores = {}
      this.round = { n: 1, over: false, winner: null }
    }
    await this.ctx.storage.put({ scores: this.scores, bots: this.bots, round: this.round })
    // ...and retire it in an hour if nobody comes back (see alarm). Replaces a
    // pending intermission, which an empty room has no use for.
    if (empty) await this.ctx.storage.setAlarm(Date.now() + (Number(this.env.RETIRE_MS) || RETIRE))
    this._send(ws, { t: 'left', id: me.id })
    this._broadcastRoster(ws)
  }

  /**
   * One alarm, two jobs. With nobody here it is the retirement the last
   * departure set up: every key goes, so the rooms anyone ever opened do not
   * pile up forever, and the object starts over in memory. Opening the link
   * again after that is a fresh room with a new seed. With people here it is
   * the end of an intermission: next round, scores to zero, same people.
   */
  async alarm() {
    // Any socket at all counts, not just ones that have said hello: someone
    // halfway through joining is not an empty room.
    if (!this.ctx.getWebSockets().length) {
      await this.ctx.storage.deleteAll()
      await this._load()
      return
    }
    for (const s of Object.values(this.scores)) { s.k = 0; s.d = 0 }
    this.round = { n: this.round.n + 1, over: false, winner: null }
    await this.ctx.storage.put({ scores: this.scores, round: this.round })
    this._send(null, { t: 'round', round: this.round, scores: this.scores })
  }

  // ------------------------------------------------------------------ helpers

  /** Connected, greeted humans, oldest first. `without` is a socket on its way out. */
  _humans(without = null) {
    return this.ctx.getWebSockets()
      .filter(w => w !== without && w.readyState === 1)
      .map(w => ({ ws: w, ...w.deserializeAttachment() }))
      .filter(a => a.ready)
      .sort((a, b) => a.joined - b.joined)
  }

  _host(without = null) { return this._humans(without)[0] ?? null }

  /** A human may report deaths for itself; the host also for the bots. */
  _owns(me, id) {
    if (id === me.id) return true
    return this._host()?.id === me.id && this.bots.some(b => b.id === id)
  }

  async _fit() {
    let changed = false
    while (this._humans().length + this.bots.length > CAP && this.bots.length) {
      delete this.scores[this.bots.pop().id]
      changed = true
    }
    if (changed) await this.ctx.storage.put({ bots: this.bots, scores: this.scores })
  }

  _roster(without = null) {
    return [
      ...this._humans(without).map(h => ({ id: h.id, name: h.name, bot: false })),
      ...this.bots.map(b => ({ id: b.id, name: b.name, bot: true })),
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
      if (!w.deserializeAttachment()?.ready) continue
      try { w.send(s) } catch {}
    }
  }
}

const clean = s => String(s ?? '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16)

// On afterschoolgames.club this Worker owns /rattle-boom and /rattle-boom/*
// and nothing else; the front door and every other game are other Workers. A
// path route does not strip its prefix, so the prefix comes off here: the game
// is built to run from any directory, and the files sit at the root of the
// asset upload exactly as they do on localhost. That is why run_worker_first
// names the prefix: an asset request has to come through here to be found.
const PREFIX = '/rattle-boom'

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.pathname === PREFIX) {
      url.pathname = PREFIX + '/'
      return Response.redirect(url.href, 301)
    }
    const prefixed = url.pathname.startsWith(PREFIX + '/')
    if (prefixed) url.pathname = url.pathname.slice(PREFIX.length)

    // /room/<code> is the socket.
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9]{3,12})$/)
    if (m) return env.ROOMS.getByName(m[1].toUpperCase()).fetch(req)

    // Everything else is the static game. Unprefixed, the assets binding has
    // already answered before this handler ran; prefixed, it answers here, and
    // a redirect it gives back (/index.html to /) gets its prefix put back.
    const res = await env.ASSETS.fetch(new Request(url, req))
    const loc = res.headers.get('Location')
    if (!prefixed || !loc?.startsWith('/')) return res
    const out = new Response(res.body, res)
    out.headers.set('Location', PREFIX + loc)
    return out
  },
}
