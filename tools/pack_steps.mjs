/* ================================================================== */
/*  Makes src/assets/sounds/: bare feet on earth, leaves and boards,   */
/*  five of each, mixed from Kenney's recorded footsteps (CC0).        */
/*  Usage: node tools/pack_steps.mjs <folder with footstep_*.mp3>      */
/*  Needs ffmpeg. Where the recordings come from: tools/README.md.     */
/* ================================================================== */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const RATE = 32000;
const from = process.argv[2];
if (!from) throw new Error('Give the folder that holds footstep_carpet_000.mp3 and the rest.');

/** One recording, with only what lies between two pitches. */
function read(name, take, low, high) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-i', join(from, `footstep_${name}_00${take}.mp3`), '-af', `highpass=f=${low},lowpass=f=${high},lowpass=f=${high}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e8 });
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
}

/** Loudness of the loudest 50 ms. */
function loudness(sound) {
  const span = RATE * 0.05;
  let most = 0;
  for (let at = 0; at < sound.length; at += 160) {
    let square = 0;
    for (let i = at; i < Math.min(at + span, sound.length); i += 1) square += sound[i] ** 2;
    most = Math.max(most, Math.sqrt(square / span));
  }
  return most;
}

/* A bare foot is a soft pad with no heel or sole to click. The pat is a step on carpet, and the ground is laid over it. */
const GROUNDS = {
  earth: { seconds: 0.34, parts: (i) => [[read('carpet', i, 90, 1500), 1, 0], [read('grass', (i + 2) % 5, 500, 4200), 0.22, 0.012]] },
  leaf: { seconds: 0.6, parts: (i) => [[read('carpet', i, 90, 1100), 0.7, 0], [read('grass', i, 250, 5200), 0.75, 0.01]] },
  wood: { seconds: 0.3, parts: (i) => [[read('carpet', i, 120, 1300), 0.75, 0], [read('wood', i, 90, 900), 0.6, 0.002]] },
};

for (const [ground, { seconds, parts }] of Object.entries(GROUNDS)) {
  for (let take = 0; take < 5; take += 1) {
    const out = new Float32Array(Math.round(seconds * RATE));
    for (const [sound, level, late] of parts(take)) {
      const size = level / loudness(sound);
      const start = Math.round(late * RATE);
      for (let i = 0; i < sound.length && start + i < out.length; i += 1) out[start + i] += sound[i] * size;
    }
    // Skin gives: it comes down over a few thousandths of a second, and never ends in a cut.
    for (let i = 0; i < out.length; i += 1) out[i] *= Math.min(1, i / (0.004 * RATE)) * Math.min(1, (out.length - i) / (0.08 * RATE));
    const size = Math.min(0.12 / loudness(out), 0.95 / out.reduce((top, v) => Math.max(top, Math.abs(v)), 0));
    const data = out.map((v) => v * size);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '56k', join('src/assets/sounds', `${ground}_${take}.mp3`)], { input: Buffer.from(data.buffer) });
  }
}
