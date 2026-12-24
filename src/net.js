// The client end of a room. One WebSocket to the room's Durable Object
// (server/worker.js), which relays everything and keeps the roster and score.
//
// Deliberately thin: this knows how to connect, how to send, and how to hand
// what arrives to whoever subscribed. What any message MEANS lives in match.js.

const NAME_KEY = 'rattleboom.name'

// What the room and this page agree a hello and a welcome mean. A tab loaded
// before a deploy reads the room's map by the old table and builds another
// arena in the same room, so the server (which imports this) turns away any
// other number. Bump it whenever a room would build differently.
export const PROTOCOL = 17 // 4: `in`. 5: host settings, start. 6: timed rounds, `end`, `now`. 7: `side`. 8: Big Star layouts. 9: LANE. 10: DEEP. 11: TORUS, 12: breacher, 13: class passives (fire `q`, `spot`), 14: 3m rounds, intermission pause & map vote, 15: retire compact, add airlock, 16: add lattice, 17: tighter airlock corridors & flush corner ducts

/** A room code: five letters nobody will misread over voice chat. */
export function newRoomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // no I or O
  let s = ''
  for (let i = 0; i < 5; i++) s += A[(Math.random() * A.length) | 0]
  return s
}

export function roomFromLocation() {
  const q = new URLSearchParams(location.search).get('room')
  return q && /^[A-Za-z0-9]{3,12}$/.test(q) ? q.toUpperCase() : null
}

export function savedName() {
  try { return localStorage.getItem(NAME_KEY) || '' } catch { return '' }
}

export function saveName(n) {
  try { localStorage.setItem(NAME_KEY, n) } catch {}
}

/** The link you hand a friend. */
export function inviteLink(code) {
  const u = new URL(location.href)
  u.search = ''
  u.hash = ''
  u.searchParams.set('room', code)
  return u.href
}

export class Net {
  constructor(code) {
    this.code = code
    this.ws = null
    this.you = null
    this.seed = 0
    this.host = null
    this.roster = []
    this.scores = {}
    this.round = null
    this.mode = 'dm'
    this.map = null
    this.started = false // the host has pressed START (server, `start`)
    this.pending = null  // { map, mode } the host has set for the next round
    this.votes = {}      // human id -> map key, during intermission
    this.next = null     // { map, mode, seed } of the next round, once the room has settled it
    this.teams = null // [CYAN, AMBER] kills, in team mode
    this.skew = 0        // the room's clock minus ours, ms (rounds end on ITS clock)
    this.cap = 8
    this.handlers = new Map()
    this.open = false
    this.rtt = 0
  }

  get isHost() { return this.host === this.you }

  /** Resolves with the welcome, or rejects with a reason a person can read. */
  connect(name, map = null, cls = 'assault', mode = 'dm') {
    // Relative to the page like every other file, so the build finds its rooms
    // wherever it is served — at the domain root or under a subpath.
    const u = new URL(`room/${this.code}`, document.baseURI)
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = u.href
    return new Promise((resolve, reject) => {
      let ws
      try { ws = this.ws = new WebSocket(url) } catch (e) { reject(e.message); return }
      const fail = setTimeout(() => { reject('the room did not answer'); try { ws.close() } catch {} }, 8000)
      // `map` and `mode` are only proposals: they seed a new room's settings,
      // which are the host's after that (`settings`). `cls` is yours alone;
      // the room puts it on the roster.
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, name, map, mode, cls }))
      // Not a rejection: the close that always follows says why (a full room
      // refuses the upgrade, and only onclose is there to say so).
      ws.onerror = () => {}
      ws.onclose = e => {
        clearTimeout(fail)
        clearInterval(this._pingT)
        this._pingT = null
        this.open = false
        if (!this.you) reject(e.code === 1006 ? 'room full, or no room server here' : `closed (${e.code})`)
        this._emit('close', e)
      }
      ws.onmessage = e => {
        if (e.data === 'pong') {
          if (this._pingAt) this.rtt = Math.round(performance.now() - this._pingAt)
          return
        }
        let msg
        try { msg = JSON.parse(e.data) } catch { return }
        if (msg.t === 'reload') { clearTimeout(fail); reject('a new version is out, reload the page'); return }
        if (msg.t === 'welcome') {
          clearTimeout(fail)
          Object.assign(this, { you: msg.you, scores: msg.scores, round: msg.round, votes: msg.votes ?? {}, next: msg.next ?? null, cap: msg.cap })
          this._clock(msg)
          this._arena(msg)
          this.open = true
          // Zero-wake DO auto-response keepalive & RTT measurement
          this._pingT = setInterval(() => {
            if (!this.open || this.ws.readyState !== 1) return
            this._pingAt = performance.now()
            try { this.ws.send('ping') } catch {}
          }, 15000)
          resolve(msg)
          return
        }
        if (msg.t === 'roster') { this.host = msg.host; this.roster = msg.roster; this.scores = msg.scores }
        if (msg.t === 'votes') { this.votes = msg.votes ?? {} }
        if (msg.t === 'next') {
          this.next = { map: msg.map, mode: msg.mode, seed: msg.seed >>> 0 }
          if (this.round && msg.until) this.round.until = msg.until // the host's START NOW brings it nearer
          this._clock(msg)
        }
        if (msg.t === 'died' || msg.t === 'round') {
          this.scores = msg.scores ?? this.scores
          this.teams = msg.teams ?? this.teams
        }
        if (msg.t === 'round') {
          this.round = msg.round
          this.next = null
          if (msg.started) this.started = true
          if ('pending' in msg) this.pending = msg.pending
          this.votes = msg.votes ?? (msg.round?.over ? this.votes : {})
          this._clock(msg)
        }
        // A settings change, or a round that brings the host's pending one:
        // the arena itself. Match compares the seed to what it built.
        if (msg.t === 'settings' || (msg.t === 'round' && msg.seed != null)) this._arena(msg)
        this._emit(msg.t, msg)
      }
    })
  }

  /** The room's arena and setup, from a welcome, a settings or a round. */
  _arena(m) {
    Object.assign(this, {
      seed: m.seed >>> 0, map: m.map, mode: m.mode ?? 'dm',
      started: !!m.started, pending: m.pending ?? null, host: m.host, roster: m.roster,
      teams: m.teams ?? null,
    })
  }

  _clock(m) { if (m.now) this.skew = m.now - Date.now() }

  /** Seconds left in the running round, or null (setup, intermission). */
  get timeLeft() {
    const r = this.round
    if (!this.started || !r || r.over || !r.ends) return null
    return Math.max(0, (r.ends - (Date.now() + this.skew)) / 1e3)
  }

  /** Seconds left in an intermission pause, or null. */
  get intermissionLeft() {
    const r = this.round
    if (!this.started || !r || !r.over || !r.until) return null
    return Math.max(0, (r.until - (Date.now() + this.skew)) / 1e3)
  }

  /** Leave this room: no more messages to anyone, and a clean close. */
  close() {
    clearInterval(this._pingT)
    this._pingT = null
    this.handlers.clear()
    this.open = false
    try { this.ws?.close(1000, 'switching room') } catch {}
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, [])
    this.handlers.get(type).push(fn)
  }

  _emit(type, msg) {
    for (const fn of this.handlers.get(type) ?? []) {
      try { fn(msg) } catch (err) { console.error(`[net] ${type} handler`, err) }
    }
  }

  send(msg) {
    if (!this.open || this.ws.readyState !== 1) return
    this.ws.send(JSON.stringify(msg))
  }

  /** 0 or 1 in team mode; undefined in a deathmatch, or for nobody we know. */
  teamOf(id) {
    return this.roster.find(r => r.id === id)?.team
  }

  nameOf(id) {
    return this.roster.find(r => r.id === id)?.name ?? this.scores[id]?.name ?? '?'
  }
}
