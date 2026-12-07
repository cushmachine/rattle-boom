# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Rattle Boom (such as an XSS bug, Worker/Durable Object DoS vector, origin bypass, or dependency issue), please report it privately rather than opening a public issue:

- Use **GitHub Private Vulnerability Reporting** under the repository's **Security** tab (`https://github.com/cushmachine/rattle-boom/security/advisories/new`).

Please include reproduction steps and the affected file(s) or endpoint.

---

## Multiplayer Trust Model (By Design)

Rattle Boom's multiplayer rooms (`server/worker.js`) are designed for casual, zero-latency games with friends on Cloudflare Workers + Durable Objects:

- **Client-authoritative gameplay:** Clients simulate their own movement, hit detection, and AI bots (run by the room host), and relay position (`s`), fire (`fire`), damage (`hit`), spot (`spot`), and death (`died`) messages through the Durable Object.
- **What this means:** A modified client in a room can spoof movement, hits, or deaths. Full server-side anti-cheat / physics simulation is intentionally out of scope.
- **What the server *does* enforce:**
  - Same-origin WebSocket upgrades (plus optional `ALLOWED_ORIGINS` allowlist; non-browser clients without an `Origin` header are permitted for CLI test harnesses).
  - Pre-DO `Upgrade` and `Origin` validation to prevent unauthenticated Durable Object wakeups.
  - Strict frame size limits (`MAX_FRAME = 4096`), message type allowlists, entity ownership checks (`_owns`), damage clamping (`MAX_HIT_DMG = 300`), player name sanitization (`clean()`), room capacity caps (`CAP = 8`), and an un-greeted WebSocket handshake timeout (`HELLO_TIMEOUT = 10 s`).
  - Client-side HTML escaping (`esc()`) on all untrusted strings rendered into the DOM, plus strict `Content-Security-Policy` and security headers in production builds (`dist/_headers`).
