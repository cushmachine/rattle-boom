// Cuts the takes together in plan order and lays the mix under them.
//
//   node tools/trailer/edit.mjs <plan.json> <mix.wav> <out.mp4>
//
// Every take was rendered at exactly its length in frames, so the cut is a
// straight concatenation; each is trimmed to `frames` anyway, in case a take
// was rendered long for handles. The opening fades up from black over the
// first 0.8 s; the end card fades itself out (cine.title).
//
// A take with `clip: { src, in }` is real gameplay footage instead: read from
// `src` starting `in` seconds, retimed to 60 fps, scaled to cover 1920x1080 and
// centre-cropped, and held on its last frame if the recording runs short.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const [planPath, mixPath, outPath] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(planPath, 'utf8'))
const takes = [...plan.takes].sort((a, b) => a.T - b.T)
const inputs = takes.flatMap(t => t.clip ? ['-ss', String(t.clip.in ?? 0), '-i', t.clip.src] : ['-i', join(t.dir ?? plan.out, 'takes', `${t.name}.mp4`)]) // t.dir: a take shot under another plan
const parts = takes.map((t, k) => t.clip
  ? `[${k}:v]fps=60,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,tpad=stop_mode=clone:stop=-1,trim=start_frame=0:end_frame=${t.frames},setpts=PTS-STARTPTS[v${k}]`
  : `[${k}:v]trim=start_frame=0:end_frame=${t.frames},setpts=PTS-STARTPTS,fps=60,setsar=1[v${k}]`)
const filter = [...parts, takes.map((_, k) => `[v${k}]`).join('') + `concat=n=${takes.length}:v=1:a=0,fade=t=in:st=0:d=0.8[v]`].join(';')
const total = takes.reduce((n, t) => n + t.frames, 0)
console.log(`${takes.length} takes, ${total} frames (${(total / 60).toFixed(3)} s)`)
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-i', mixPath, '-filter_complex', filter,
  '-map', '[v]', '-map', `${takes.length}:a`,
  '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '60',
  '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-movflags', '+faststart', '-shortest', outPath], { stdio: 'inherit' })
process.exit(r.status ?? 1)
