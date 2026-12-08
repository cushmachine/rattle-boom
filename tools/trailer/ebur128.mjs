// A file's loudness, its loudness range and its true peak, by ffmpeg's EBU R128
// meter (the platforms' measure): { I: LUFS, LRA: LU, TP: dBTP }.
import { spawnSync } from 'node:child_process'

export function measure(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  const sum = r.slice(r.lastIndexOf('Summary'))
  return { I: +sum.match(/I:\s+(-?[\d.]+)/)[1], LRA: +sum.match(/LRA:\s+(-?[\d.]+)/)[1], TP: +sum.match(/Peak:\s+(-?[\d.inf]+)/)[1] }
}
