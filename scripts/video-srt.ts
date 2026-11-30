// Writes the subtitles of the demo video as SRT, from the subtitle clips the video build put in video/index.html
// (one <div class="clip cap" data-start data-duration><span>text</span></div> per subtitle, timed from the voice).
// Usage: node scripts/video-srt.ts [out file]   (default docs/hantar/video/kawal-demo.srt)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ?? join(root, 'docs', 'hantar', 'video', 'kawal-demo.srt');
const html = readFileSync(join(root, 'video', 'index.html'), 'utf8');

const unescape = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
const stamp = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

const cues = [...html.matchAll(/class="clip cap" data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*><span>([^<]*)<\/span>/g)]
  .map((m) => ({ start: Number(m[1]), end: Number(m[1]) + Number(m[2]), text: unescape(m[3]!) }))
  .sort((a, b) => a.start - b.start);
if (cues.length === 0) throw new Error('video/index.html has no subtitle clips; run the video build first');
// On screen a caption may fade out under the next one; in the SRT each ends when the next starts, so players never
// show two at once.
const timed = cues.map((c, i) => ({ ...c, end: Math.min(c.end, cues[i + 1]?.start ?? c.end) }));
writeFileSync(out, timed.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n'));
process.stdout.write(`${cues.length} subtitles -> ${out}\n`);
