#!/usr/bin/env node
// Static server for local dev. file:// breaks ES modules (and audio later),
// so always come in through here.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PORT = Number(process.env.PORT) || 8123
const HOST = process.env.HOST || '127.0.0.1'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
}

const server = createServer(async (req, res) => {
  let url
  try {
    url = decodeURIComponent((req.url || '/').split('?')[0])
  } catch {
    res.writeHead(400).end('bad request')
    return
  }
  const rel = normalize(url === '/' ? '/index.html' : url).replace(/^(\.\.[/\\])+/, '')
  const file = join(ROOT, rel)

  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden')
    return
  }

  try {
    const body = await readFile(file)
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    }).end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
})

// Other projects squat common ports; walk forward rather than die.
let port = PORT
server.on('error', err => {
  if (err.code !== 'EADDRINUSE' || port > PORT + 20) throw err
  server.listen(++port, HOST)
})
server.on('listening', () => console.log(`rattle-boom → http://${HOST}:${port}`))
server.listen(port, HOST)
