/* ================================================================== */
/*  Makes src/assets/sounds/calls/ from field recordings of animals.   */
/*  Usage: node tools/pack_calls.mjs <folder with the recordings>      */
/*  Needs ffmpeg. Who recorded what, and the licences: CREDITS.md.     */
/* ================================================================== */

import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 32000;
const OUT = 'src/assets/sounds/calls';
const from = process.argv[2];
if (!from) throw new Error('Give the folder that holds the recordings.');

/** Loudest 50 ms of each. The calls made from numbers that these stand in for are about as loud. */
const LOUD = 0.3;
/** What to keep: the file, from and to in seconds, and the pitches the animal uses. The rest is wind, insects and the recorder. */
const CALLS = {
  howl_deep_0: ['howl_a.ogg', 4.4, 9.9, 90, 4000],
  howl_high_0: ['howl_a.ogg', 16.0, 21.9, 90, 4000],
};

mkdirSync(OUT, { recursive: true });
for (const [name, [file, start, end, low, high]] of Object.entries(CALLS)) {
  const long = end - start;
  const clean = `highpass=f=${low},highpass=f=${low},lowpass=f=${high},lowpass=f=${high},afftdn=nr=12:nf=-45,afade=t=in:d=${Math.min(0.35, long * 0.1)},afade=t=out:st=${long - Math.min(0.9, long * 0.25)}:d=${Math.min(0.9, long * 0.25)}`;
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(start), '-t', String(long), '-i', join(from, file), '-ac', '1', '-ar', String(RATE), '-af', clean, '-f', 'f32le', '-'], { maxBuffer: 1e8 });
  const sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const span = RATE * 0.05;
  let [loud, top] = [1e-9, 1e-9];
  for (let at = 0; at < sound.length; at += span) {
    let square = 0;
    for (const v of sound.subarray(at, at + span)) {
      square += v * v;
      top = Math.max(top, Math.abs(v));
    }
    loud = Math.max(loud, Math.sqrt(square / span));
  }
  const size = Math.min(LOUD / loud, 0.95 / top);
  const data = sound.map((v) => v * size);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '56k', join(OUT, `${name}.mp3`)], { input: Buffer.from(data.buffer) });
}
