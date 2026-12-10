// Cuts the takes together in plan order and lays the mix under them.
//
//   node tools/trailer/edit.mjs <plan.json> <mix.wav> <out.mp4>
//   node tools/trailer/edit.mjs <plan.json> none <out.mp4>      the picture alone, for a preview
//
// Every take was rendered at exactly its length in frames, so the cut is a
// straight concatenation; each is trimmed to `frames` anyway, in case a take
// was rendered long for handles. The opening fades up from black over the
// first 0.8 s (plan.fadeIn, in seconds; 0 for no fade from black); the end
// card fades itself out (cine.title). A rendered take with `in` starts that many
// frames into its file (cut B takes a second from the middle of a flyover).
// A rendered take's `hold`, [frame, ...] in its own file's numbering, puts the
// frame before over each one: a single-frame glitch the render could not
// avoid (clish RB-6, a gun or a body flashing to a huge white square).
//
// plan.supers, [{ text, from, to }] in seconds: on-screen feature text laid over
// the cut (supers.mjs renders it in Chromium, so PLAYWRIGHT_DIR is needed). It
// is not baked into the takes: the wording changes with a re-encode. An end
// within a frame of a cut snaps to the cut.
//
// A take with `clip: { src, in }` is real gameplay footage instead: read from
// `src` starting `in` seconds, retimed to 60 fps, scaled to cover 1920x1080 and
// centre-cropped, and held on its last frame if the recording runs short.
//
// Made for phones and the platforms' transcoders (2026-12-08), which misread
// what this used to be (full range, BT.601, no primaries or transfer, an ICC
// profile): limited range 4:2:0 tagged BT.709 throughout, no ICC, H.264 High
// 4.2 with at most 4 references and a closed 2 s GOP, the index up front. The
// rendered takes are Chrome's JPEGs, full range BT.601 (JFIF) of sRGB, whose
// primaries are BT.709's: the matrix and the range are converted, in YUV so
// the chroma is not resampled, and the transfer is only labelled. Each input
// is converted from the range and matrix its own frames carry; one with no
// matrix stops the cut rather than be guessed at.
//
// The sound goes in last, through a true-peak limiter, and the encoded file is
// measured: it must come out at or under TP_MAX dBTP and -14 LUFS +-0.5.
import { readFileSync, unlinkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { measure } from './ebur128.mjs'
import { STRIP_Y } from './supers.mjs'

const [planPath, mixPath, outPath] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(planPath, 'utf8'))
const takes = [...plan.takes].sort((a, b) => a.T - b.T)
const FADE_IN = plan.fadeIn ?? 0.8
const inputs = takes.flatMap(t => t.clip ? ['-ss', String(t.clip.in ?? 0), '-i', t.clip.src] : ['-i', join(t.dir ?? plan.out, 'takes', `${t.name}.mp4`)]) // t.dir: a take shot under another plan
const BT709 = 'colorspace=iprimaries=bt709:itrc=bt709:all=bt709:range=tv:format=yuv420p'
const held = (k, t) => (t.hold ?? []).map((f, j) => `split[h${k}_${j}a][h${k}_${j}b];[h${k}_${j}a][h${k}_${j}b]freezeframes=first=${f}:last=${f}:replace=${f - 1},`).join('')
const parts = takes.map((t, k) => t.clip
  ? `[${k}:v]fps=60,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,tpad=stop_mode=clone:stop=-1,trim=start_frame=0:end_frame=${t.frames},setpts=PTS-STARTPTS,${BT709}[v${k}]`
  : `[${k}:v]${held(k, t)}trim=start_frame=${t.in ?? 0}:end_frame=${(t.in ?? 0) + t.frames},setpts=PTS-STARTPTS,fps=60,setsar=1,${BT709}[v${k}]`)
const total = takes.reduce((n, t) => n + t.frames, 0)

// The supers: frames from seconds, an end within a frame of a cut snapped to it.
const cuts = takes.map((_, k) => takes.slice(0, k + 1).reduce((n, t) => n + t.frames, 0))
const supers = (plan.supers ?? []).map(s => {
  const to = Math.round(s.to * 60), cut = cuts.find(c => Math.abs(c - s.to * 60) <= 1)
  return { text: s.text, from: Math.round(s.from * 60), to: cut ?? to }
})
const sup = supers.length ? await (await import('./supers.mjs')).renderSupers(supers, outPath.replace(/\.mp4$/, '') + '.supers') : null
const supInputs = sup ? sup.supers.flatMap(s => ['-framerate', '60', '-i', join(s.dir, '%04d.png')]) : []
// The overlay goes to the picture's own BT.709 limited range, so the text keeps its colour.
const supParts = sup ? sup.supers.map((s, k) => `[${takes.length + k}:v]scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuva420p,setpts=PTS+${s.from}/60/TB[s${k}]`) : []
const supChain = sup ? sup.supers.map((_, k) => `[b${k}][s${k}]overlay=0:${STRIP_Y}:eof_action=pass:format=yuv420[b${k + 1}]`) : []
const head = takes.map((_, k) => `[v${k}]`).join('') + `concat=n=${takes.length}:v=1:a=0${FADE_IN > 0 ? `,fade=t=in:st=0:d=${FADE_IN}` : ''}`
const filter = [...parts, ...(sup ? [...supParts, `${head}[b0]`, ...supChain, `[b${sup.supers.length}]sidedata=mode=delete:type=ICC_PROFILE[v]`] : [`${head},sidedata=mode=delete:type=ICC_PROFILE[v]`])].join(';')
console.log(`${takes.length} takes, ${total} frames (${(total / 60).toFixed(3)} s)`)

const ffmpeg = args => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
const picOnly = mixPath === 'none'
const video = picOnly ? outPath : outPath.replace(/\.mp4$/, '') + '.video.mp4'
ffmpeg([...inputs, ...supInputs, '-filter_complex', filter, '-map', '[v]', '-an',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-profile:v', 'high', '-level:v', '4.2', '-refs', '4',
  '-g', '120', '-sc_threshold', '0', '-flags', '+cgop', '-maxrate', '50M', '-bufsize', '62500k', '-r', '60',
  '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', video])
if (sup) rmSync(outPath.replace(/\.mp4$/, '') + '.supers', { recursive: true })
if (picOnly) process.exit(0)

// The AAC encoder overshoots the mix's own true peak on hard transients, by
// anything from 0.1 to 2.7 dB on v5 depending only on where a transient falls
// in its frames (a -3.4 dBTP mix came out at -0.7). So the limiter's ceiling is
// not guessed but found: it starts 1.5 dB under TP_MAX and comes down by each
// overshoot measured on the encoded file. At 4x (192 kHz) the limiter's sample
// peak is the true peak; with the mix's own peaks under its ceiling it does
// nothing at all. Every sound goes through it together, so the balance holds.
const TP_MAX = -1.5
let ceiling = TP_MAX - 1.5, got
for (let pass = 1; ; pass++) {
  ffmpeg(['-i', video, '-i', mixPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
    '-af', `aresample=192000,alimiter=limit=${Math.pow(10, ceiling / 20).toFixed(5)}:attack=1:release=80:level=false:latency=true,aresample=48000`,
    '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-movflags', '+faststart', '-shortest', outPath])
  got = measure(outPath)
  console.log(`limiter at ${ceiling.toFixed(2)} dBTP: ${got.I} LUFS, LRA ${got.LRA} LU, true peak ${got.TP} dBTP`)
  if (got.TP <= TP_MAX - 0.1) break // the meter rounds to 0.1 dB: clear it by one step
  if (pass === 6) { console.error(`still ${got.TP} dBTP after ${pass} passes`); process.exit(1) }
  ceiling -= got.TP - TP_MAX + 0.2
}
unlinkSync(video)
if (Math.abs(got.I + 14) > 0.5) { console.error(`${got.I} LUFS, not -14 +-0.5`); process.exit(1) }
