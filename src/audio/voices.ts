/* ================================================================== */
/*  How every sound is made. Pitches, lengths and patterns follow what  */
/*  is known of the living animals; none of it is a recording.         */
/*  Low sounds use fewer samples a second, which saves memory.         */
/* ================================================================== */

import type { VoiceId } from '../data/sounds';
import { createRng } from '../sim/rng';
import { band, bubble, dense, finish, highpass, hiss, knock, line, looped, lowpass, shape, strain, sum, Tape, throat, wander, whistle, type Line, type Rng } from './synth';

export interface Voice {
  rate: number;
  loop: boolean;
  data: Float32Array;
}

const LOW = 16000;
const FULL = 32000;

/** Phone speakers play nothing much below 200 Hz. Big animals keep their size through what lies above it. */
function forSmallSpeakers(sound: Float32Array, rate: number): Float32Array {
  return highpass(highpass(sound, rate, 170), rate, 170);
}

/* ------------------------------ Mammals ---------------------------- */

/** The roar of a howler: grunts that speed up, then long hoarse breaths through a hollow throat bone. */
function howl(rng: Rng, deep: boolean): Float32Array {
  const [rate, seconds] = [LOW, 7.4];
  const n = seconds * rate;
  const size = deep ? 1 : 1.32;
  const pitch = wander(n, rate, 5, rng).map((v) => (62 + v * 12) * size);
  const buzz = throat(pitch, rate, 0.75, rng);
  const breath = shape(hiss(n, rng), lowpass(buzz.map(Math.abs), rate, 300), new Float32Array([1]));
  const source = sum([buzz, 0.55], [breath, 1.7]);
  // Jaw and throat open as the roar grows.
  const open: Line = [[0, 330], [1.4, 380], [2.2, 520], [3.4, 560], [3.7, 420], [4.1, 550], [5.6, 540], [6.6, 400], [7.4, 320]];
  const first = line(open.map(([t, f]) => [t, f * size] as const), n, rate);
  const voiced = sum([band(source, rate, first, 5), 1], [band(source, rate, first.map((f) => f * 1.86), 6), 0.95], [band(source, rate, 1500 * size, 4), 0.4]);
  const grunts: Array<[number, number]> = [[0, 0]];
  let at = 0.06;
  for (let i = 0; i < 6; i += 1) {
    const long = 0.13 + i * 0.012;
    grunts.push([at, 0.02], [at + 0.03, 0.35 + i * 0.09], [at + long, 0.1 + i * 0.05]);
    at += 0.32 - i * 0.03;
  }
  const loud = line([...grunts, [1.75, 0.75], [2.4, 1], [3.3, 0.95], [3.62, 0.42], [3.95, 0.95], [5.3, 1], [6.1, 0.7], [6.35, 0.4], [6.6, 0.55], [7.35, 0]], n, rate);
  const shake = wander(n, rate, 11, rng).map((v) => 1 + v * 0.22);
  return finish(dense(shape(strain(forSmallSpeakers(voiced, rate), 3.2), loud, shake)), rate);
}

/** Rasping calls in flight. A macaw's voice is mostly roughness. */
function macaw(rng: Rng, calls: ReadonlyArray<readonly [number, number, number]>, seconds: number): Float32Array {
  const rate = FULL;
  const tape = new Tape(seconds, rate);
  for (const [at, long, hz] of calls) {
    const n = Math.round(long * rate);
    const jitter = wander(n, rate, 160, rng);
    const pitch = line([[0, hz * 0.86], [long * 0.18, hz * 1.12], [long * 0.6, hz], [long, hz * 0.7]], n, rate).map((f, i) => f * (1 + jitter[i] * 0.09));
    const buzz = sum([throat(pitch, rate, 0.35, rng), 1], [hiss(n, rng), 0.5]);
    const rasp = wander(n, rate, 85, rng).map((v) => 0.62 + v * 0.5);
    const mouth = highpass(highpass(sum([band(buzz, rate, 1450, 3), 1], [band(buzz, rate, 2700, 4), 1.9], [band(buzz, rate, 4100, 4), 1.4]), rate, 900), rate, 900);
    tape.add(shape(strain(mouth, 2.6), rasp, line([[0, 0], [0.018, 1], [long * 0.65, 0.85], [long, 0]], n, rate)), at);
  }
  return finish(tape.data, rate);
}

/** Low muttering, almost words. */
function chatter(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(2.1, rate);
  let at = 0.03;
  while (at < 1.8) {
    const long = 0.07 + rng() * 0.13;
    const n = Math.round(long * rate);
    const hz = 230 + rng() * 210;
    const buzz = sum([throat(line([[0, hz], [long, hz * (0.8 + rng() * 0.4)]], n, rate), rate, 0.45, rng), 1], [hiss(n, rng), 0.25]);
    const vowel = line([[0, 700 + rng() * 500], [long, 800 + rng() * 900]], n, rate);
    tape.add(shape(sum([band(buzz, rate, vowel, 5), 1], [band(buzz, rate, 2300, 4), 0.5]), line([[0, 0], [0.012, 1], [long, 0]], n, rate)), at, 0.5 + rng() * 0.5);
    at += long + 0.03 + rng() * (rng() > 0.7 ? 0.35 : 0.08);
  }
  return finish(tape.data, rate);
}

function droplets(tape: Tape, rng: Rng, from: number, to: number, count: number, level: number, round = false): void {
  for (let i = 0; i < count; i += 1) tape.add(bubble(420 + rng() * rng() * 1900, 0.02 + rng() * 0.05, tape.rate), from + rng() * (to - from), level * (0.3 + rng() * 0.7), round);
}

/** Out through the blowhole, then a quick breath in. */
function blow(rng: Rng): Float32Array {
  const rate = FULL;
  const n = Math.round(1.1 * rate);
  const air = hiss(n, rng);
  const out = shape(sum([band(air, rate, line([[0, 1300], [0.35, 620]], n, rate), 1.1), 1], [band(air, rate, 2900, 1), 0.45]), line([[0, 0], [0.018, 1], [0.12, 0.7], [0.34, 0]], n, rate));
  const back = shape(band(air, rate, line([[0.42, 900], [0.66, 2100]], n, rate), 1.6), line([[0.42, 0], [0.5, 0.42], [0.62, 0.35], [0.68, 0]], n, rate));
  const tape = new Tape(1.1, rate).add(out, 0).add(back, 0);
  droplets(tape, rng, 0.05, 0.95, 16, 0.1);
  return finish(tape.data, rate);
}

function slosh(rng: Rng, seconds: number, tone: number, drops: number): Float32Array {
  const rate = FULL;
  const n = Math.round(seconds * rate);
  const water = hiss(n, rng);
  const wash = shape(sum([band(water, rate, line([[0, tone], [seconds, tone * 0.5]], n, rate), 0.9), 1], [band(water, rate, tone * 3.2, 0.8), 0.22]), line([[0, 0], [seconds * 0.07, 1], [seconds * 0.3, 0.45], [seconds, 0]], n, rate));
  const tape = new Tape(seconds, rate).add(wash, 0);
  droplets(tape, rng, seconds * 0.1, seconds * 0.9, drops, 0.22);
  return finish(tape.data, rate);
}

/** Wavering cries, the family keeping in touch. */
function otterCall(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(2.5, rate);
  for (const [at, long, hz] of [[0.02, 0.62, 720], [0.78, 0.55, 860], [1.48, 0.9, 780]] as const) {
    const n = Math.round(long * rate);
    const tremble = wander(n, rate, 22, rng);
    const pitch = line([[0, hz * 0.75], [long * 0.3, hz * 1.35], [long * 0.7, hz * 1.2], [long, hz * 0.8]], n, rate).map((f, i) => f * (1 + 0.05 * Math.sin((i / rate) * Math.PI * 2 * 10) + tremble[i] * 0.04));
    const cry = sum([whistle(pitch, rate, [1, 0.7, 0.45, 0.3, 0.16, 0.08]), 1], [band(hiss(n, rng), rate, 2400, 1.5), 0.25]);
    tape.add(shape(cry, tremble.map((v) => 0.8 + v * 0.25), line([[0, 0], [0.05, 1], [long * 0.7, 0.8], [long, 0]], n, rate)), at);
  }
  return finish(tape.data, rate);
}

/** A thin squeal that slides up and wavers. A big animal with a very small voice. */
function tapirWhistle(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(1.5, rate);
  for (const [at, hz, long] of [[0.02, 1500, 0.62], [0.8, 1750, 0.42]]) {
    const n = Math.round(long * rate);
    const waver = wander(n, rate, 11, rng);
    const pitch = line([[0, hz * 0.8], [long * 0.35, hz * 1.25], [long, hz * 0.95]], n, rate).map((f, i) => f * (1 + waver[i] * 0.05));
    tape.add(shape(sum([whistle(pitch, rate, [1, 0.35, 0.12]), 1], [band(hiss(n, rng), rate, 2100, 3), 0.25]), line([[0, 0], [0.06, 0.8], [long * 0.6, 1], [long, 0]], n, rate)), at);
  }
  return finish(tape.data, rate);
}

/** Three long falling screams, lower and rougher than any bird of an ordinary size. */
function eagleScream(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(2.6, rate);
  for (const [at, hz, long, level] of [[0.02, 1250, 0.95, 1], [1.05, 1120, 0.7, 0.8], [1.8, 1020, 0.6, 0.6]]) {
    const n = Math.round(long * rate);
    const rough = wander(n, rate, 42, rng);
    const pitch = line([[0, hz * 0.7], [0.07, hz * 1.2], [long * 0.4, hz], [long, hz * 0.62]], n, rate).map((f, i) => f * (1 + rough[i] * 0.06));
    const cry = sum([whistle(pitch, rate, [1, 0.75, 0.55, 0.35, 0.2]), 1], [band(hiss(n, rng), rate, 2600, 1.4), 0.4]);
    tape.add(shape(cry, rough.map((v) => 0.75 + v * 0.3), line([[0, 0], [0.04, 1], [long * 0.6, 0.75], [long, 0]], n, rate)), at, level);
  }
  return finish(tape.data, rate);
}

function otterSnort(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(0.55, rate);
  for (const at of [0.01, 0.27]) {
    const n = Math.round(0.17 * rate);
    const huff = sum([hiss(n, rng), 0.8], [throat(line([[0, 210], [0.17, 130]], n, rate), rate, 0.6, rng), 0.8]);
    tape.add(shape(sum([band(huff, rate, 950, 2), 1], [band(huff, rate, 2500, 1.5), 0.6]), line([[0, 0], [0.012, 1], [0.06, 0.6], [0.17, 0]], n, rate)), at, at > 0.1 ? 0.7 : 1);
  }
  return finish(tape.data, rate);
}

function caimanHiss(rng: Rng): Float32Array {
  const rate = FULL;
  const n = Math.round(1.7 * rate);
  const air = hiss(n, rng);
  const rattle = lowpass(throat(line([[0, 34], [1.7, 26]], n, rate), rate, 0.6, rng), rate, 420);
  const breath = sum([band(air, rate, line([[0, 900], [0.6, 1700], [1.7, 1000]], n, rate), 0.8), 1], [band(air, rate, 4200, 0.8), 0.4], [rattle, 0.5]);
  return finish(shape(breath, line([[0, 0], [0.35, 0.8], [0.8, 1], [1.7, 0]], n, rate), wander(n, rate, 30, rng).map((v) => 0.85 + v * 0.18)), rate);
}

/** Air pushed out past the windpipe: one long breath with no voice in it. */
function snakeHiss(rng: Rng): Float32Array {
  const rate = LOW;
  const n = Math.round(1.3 * rate);
  const air = hiss(n, rng);
  const breath = sum([band(air, rate, line([[0, 2400], [0.4, 3400], [1.3, 2600]], n, rate), 0.7), 1], [band(air, rate, 6400, 0.9), 0.5]);
  return finish(shape(breath, line([[0, 0], [0.12, 0.7], [0.5, 1], [1.3, 0]], n, rate), wander(n, rate, 9, rng).map((v) => 0.85 + v * 0.2)), rate);
}

/** No rattle on a lancehead: it shakes its tail against the litter, some forty times a second. */
function leafRattle(rng: Rng): Float32Array {
  const rate = LOW;
  const n = Math.round(1.2 * rate);
  const dry = hiss(n, rng);
  const leaves = sum([band(dry, rate, 2100, 1.2), 1], [band(dry, rate, 5200, 1), 0.7]);
  const beats = Float32Array.from({ length: n }, (_, i) => Math.pow(Math.abs(Math.sin((i / rate) * Math.PI * (36 + 5 * Math.sin((i / rate) * 7)))), 5));
  return finish(shape(leaves, line([[0, 0], [0.08, 1], [0.8, 0.9], [1.2, 0]], n, rate), beats), rate);
}

/** Breath with the shapes of words in it, and no words. */
function snakeWhisper(rng: Rng): Float32Array {
  const rate = LOW;
  const n = Math.round(2.6 * rate);
  const air = hiss(n, rng);
  const mouth = sum(
    [band(air, rate, line([[0, 700], [0.5, 1500], [0.9, 800], [1.4, 1900], [1.9, 900], [2.6, 600]], n, rate), 3), 1.4],
    [band(air, rate, line([[0, 2300], [0.6, 3100], [1.2, 2200], [1.8, 3300], [2.6, 2500]], n, rate), 3), 0.7],
  );
  return finish(shape(mouth, line([[0, 0], [0.15, 1], [0.5, 0.3], [0.65, 1], [1.15, 0.2], [1.3, 0.9], [1.8, 0.25], [1.95, 0.8], [2.6, 0]], n, rate)), rate);
}

/** Mostly too low to hear. What is left is a rumble with a growl on top. */
function caimanBellow(rng: Rng): Float32Array {
  const rate = LOW;
  const tape = new Tape(3.6, rate);
  for (const [at, long] of [[0.05, 1.3], [1.75, 1.7]] as const) {
    const n = Math.round(long * rate);
    const buzz = throat(line([[0, 44], [long * 0.4, 52], [long, 36]], n, rate), rate, 0.4, rng);
    tape.add(shape(strain(forSmallSpeakers(sum([band(buzz, rate, 240, 2.5), 1], [band(buzz, rate, 430, 3), 1.6], [band(buzz, rate, 820, 3), 1.1]), rate), 3), line([[0, 0], [long * 0.25, 1], [long * 0.7, 0.8], [long, 0]], n, rate)), at);
  }
  return finish(tape.data, rate);
}

/** The jaguar's call is called sawing: hoarse strokes, out and in, that speed up and fade. */
function jaguarSaw(rng: Rng): Float32Array {
  const rate = LOW;
  const tape = new Tape(4.3, rate);
  let at = 0.04;
  for (let i = 0; i < 9; i += 1) {
    const out = i % 2 === 0;
    const long = out ? 0.3 : 0.2;
    const n = Math.round(long * rate);
    const buzz = throat(line([[0, 58], [long * 0.4, 74], [long, 50]], n, rate), rate, 0.55, rng);
    const source = sum([buzz, 1], [shape(hiss(n, rng), lowpass(buzz.map(Math.abs), rate, 200)), out ? 0.9 : 1.9]);
    const chest = out ? sum([band(source, rate, 330, 3.5), 1], [band(source, rate, 680, 4), 1.3], [band(source, rate, 1300, 3), 0.7]) : sum([band(source, rate, 480, 3), 0.7], [band(source, rate, 1150, 3), 0.6]);
    const strength = Math.min(1, 0.55 + i * 0.12) * (i > 6 ? 1 - (i - 6) * 0.25 : 1) * (out ? 1 : 0.5);
    tape.add(shape(dense(forSmallSpeakers(chest, rate)), line([[0, 0], [long * 0.2, 1], [long * 0.6, 0.8], [long, 0]], n, rate)), at, strength);
    at += 0.52 - Math.min(i, 5) * 0.025;
  }
  return finish(tape.data, rate);
}

function jaguarGrowl(rng: Rng): Float32Array {
  const rate = LOW;
  const n = Math.round(2.1 * rate);
  const buzz = throat(line([[0, 34], [0.8, 46], [2.1, 30]], n, rate), rate, 0.65, rng);
  const source = sum([buzz, 1], [shape(hiss(n, rng), lowpass(buzz.map(Math.abs), rate, 150)), 0.8]);
  const chest = sum([band(source, rate, 260, 2.5), 0.9], [band(source, rate, line([[0, 480], [0.9, 640], [2.1, 430]], n, rate), 4), 1.5], [band(source, rate, 1200, 3), 0.8]);
  return finish(shape(dense(forSmallSpeakers(chest, rate)), line([[0, 0], [0.4, 0.7], [0.95, 1], [1.5, 0.7], [2.1, 0]], n, rate)), rate);
}

/* ------------------------------- Birds ------------------------------ */

/** One whistled note that follows a line of [seconds, Hz]. */
function note(tape: Tape, at: number, pitch: Line, level = 1, overtones: readonly number[] = [1, 0.06, 0.02], warble: readonly [number, number] = [0, 0]): void {
  const long = pitch[pitch.length - 1][0];
  const n = Math.round(long * tape.rate);
  // No bird holds a pitch or a loudness as steady as a machine does.
  const rng = createRng(Math.round(at * 977 + pitch[0][1]));
  const [unsure, breath] = [wander(n, tape.rate, 28, rng), wander(n, tape.rate, 14, rng)];
  const hz = line(pitch, n, tape.rate).map((f, i) => f * (1 + warble[1] * Math.sin((i / tape.rate) * Math.PI * 2 * warble[0]) + unsure[i] * 0.004));
  const soft = Math.min(0.03, long * 0.25);
  const air = band(hiss(n, rng), tape.rate, hz, 6);
  tape.add(shape(sum([whistle(hz, tape.rate, overtones), 1], [air, 0.07]), breath.map((v) => 0.86 + v * 0.14), line([[0, 0], [soft, 0.9], [long * 0.4, 1], [long * 0.75, 0.75], [long, 0]], n, tape.rate)), at, level);
}

/** The sound of the Amazon in every film: two groans, then wheet-WHEE-oh. */
function piha(): Float32Array {
  const tape = new Tape(2.3, FULL);
  for (const at of [0.02, 0.38]) note(tape, at, [[0, 380], [0.12, 520], [0.26, 420]], 0.12, [1, 0.6, 0.35, 0.2], [38, 0.05]);
  note(tape, 0.86, [[0, 1750], [0.12, 2350], [0.26, 2500]], 0.55, [1, 0.12, 0.05]);
  note(tape, 1.2, [[0, 2300], [0.09, 3950], [0.17, 3700], [0.36, 1750], [0.44, 1550]], 1, [1, 0.12, 0.05]);
  return finish(tape.data, FULL);
}

function tinamou(): Float32Array {
  const tape = new Tape(4.2, LOW);
  note(tape, 0.03, [[0, 1120], [0.7, 1160]], 0.6, [1, 0.03], [9, 0.006]);
  note(tape, 1.05, [[0, 1240], [0.85, 1290]], 0.9, [1, 0.03], [9, 0.009]);
  note(tape, 2.2, [[0, 1200], [0.5, 1230], [1.8, 1090]], 1, [1, 0.03], [10, 0.014]);
  return finish(tape.data, LOW);
}

function toucan(): Float32Array {
  const tape = new Tape(2.9, FULL);
  note(tape, 0.02, [[0, 1250], [0.07, 1620], [0.3, 1080]], 1, [1, 0.4, 0.16, 0.05]);
  for (let i = 0; i < 6; i += 1) note(tape, 0.52 + i * 0.37, [[0, 1180], [0.04, 1430], [0.15, 1130]], 0.85 - i * 0.05, [1, 0.38, 0.14, 0.04]);
  return finish(tape.data, FULL);
}

/** Clear, slow, and oddly like someone picking out a tune. */
function wren(rng: Rng): Float32Array {
  const tape = new Tape(3.1, FULL);
  const tune = [2349, 3136, 2637, 3520, 2349, 1976, 2960, 2637, 3951, 3136];
  let at = 0.03;
  tune.forEach((hz, i) => {
    const long = [0.24, 0.13, 0.2, 0.12, 0.32, 0.22, 0.12, 0.26, 0.12, 0.36][i];
    note(tape, at, [[0, hz * 0.985], [0.02, hz], [long, hz * 0.995]], 0.75 + rng() * 0.25);
    at += long + 0.05 + rng() * 0.05;
  });
  return finish(tape.data, FULL);
}

/** Two fingers in the mouth: a short note that slides up, then a long one that rises and falls away. */
function fingers(rng: Rng): Float32Array {
  const tape = new Tape(1.35, FULL);
  note(tape, 0.02, [[0, 1350], [0.06, 1750], [0.2, 2250]], 0.8, [1, 0.12, 0.05]);
  note(tape, 0.3, [[0, 1650], [0.12, 2450], [0.5, 2620], [0.86, 1500]], 1, [1, 0.12, 0.05]);
  const n = Math.round(1.2 * FULL);
  tape.add(shape(band(hiss(n, rng), FULL, 2600, 3), line([[0, 0], [0.03, 0.12], [0.9, 0.08], [1.2, 0]], n, FULL)), 0);
  return finish(tape.data, FULL);
}

/** Water poured from a bottle, by a bird hanging upside down. */
function oropendola(): Float32Array {
  const tape = new Tape(1.45, FULL);
  const [rate, n] = [FULL, Math.round(0.95 * FULL)];
  const sweep = line([[0, 620], [0.3, 900], [0.62, 1900], [0.8, 2700], [0.95, 1500]], n, rate);
  const speed = line([[0, 24], [0.95, 46]], n, rate);
  let turn = 0;
  const pitch = sweep.map((f, i) => {
    turn += speed[i] / rate;
    return f * (1 + 0.24 * Math.sin(turn * Math.PI * 2));
  });
  tape.add(shape(whistle(pitch, rate, [1, 0.3, 0.1]), line([[0, 0], [0.1, 0.5], [0.7, 1], [0.95, 0]], n, rate)), 0.02);
  note(tape, 1.05, [[0, 480], [0.07, 1450], [0.2, 760]], 0.9, [1, 0.35, 0.12]);
  return finish(tape.data, FULL);
}

function antbird(): Float32Array {
  const tape = new Tape(2.4, FULL);
  let at = 0.02;
  for (let i = 0; i < 14; i += 1) {
    const hz = 2750 - i * 75;
    note(tape, at, [[0, hz * 0.94], [0.025, hz], [0.07, hz * 0.88]], Math.min(1, 0.4 + i * 0.09) * (i > 11 ? 0.7 : 1), [1, 0.16, 0.04]);
    at += 0.27 - Math.min(i, 10) * 0.0175;
  }
  return finish(tape.data, FULL);
}

/** Five sad notes going down. People on the river have ghost stories about it. */
function potoo(): Float32Array {
  const tape = new Tape(4.4, LOW);
  [[880, 0.75], [740, 0.62], [620, 0.55], [510, 0.5], [430, 0.5]].forEach(([hz, long], i) => note(tape, 0.03 + i * 0.84, [[0, hz * 0.93], [0.07, hz * 1.03], [long * 0.6, hz * 0.96], [long, hz * 0.8]], 1 - i * 0.14, [1, 0.1, 0.03]));
  return finish(tape.data, LOW);
}

function nightjar(): Float32Array {
  const tape = new Tape(1.9, FULL);
  for (const at of [0.02, 0.34, 0.66]) note(tape, at, [[0, 1100], [0.05, 1650], [0.09, 1300]], 0.4, [1, 0.25, 0.1]);
  note(tape, 1.02, [[0, 1150], [0.16, 2350], [0.3, 2250], [0.62, 1150]], 1, [1, 0.3, 0.1, 0.04], [52, 0.035]);
  return finish(tape.data, FULL);
}

/* ------------------------- Insects and frogs ------------------------- */

/** A wing case shaken so fast it sings. It winds up, holds, and runs down. */
function sirenCicada(rng: Rng): Float32Array {
  const [rate, seconds] = [FULL, 6];
  const n = seconds * rate;
  const pitch = line([[0, 2500], [1.4, 3350], [4.6, 3420], [6, 2300]], n, rate);
  const buzz = line([[0, 60], [1.4, 118], [4.6, 122], [6, 50]], n, rate);
  let turn = 0;
  const pulse = buzz.map((f) => {
    turn += f / rate;
    return 0.45 + 0.55 * Math.max(0, Math.sin(turn * Math.PI * 2));
  });
  return finish(shape(sum([whistle(pitch, rate, [1, 0.28, 0.06]), 1], [band(hiss(n, rng), rate, 4800, 3), 0.7]), pulse, line([[0, 0], [1.3, 0.8], [2.4, 1], [4.6, 0.9], [6, 0]], n, rate)), rate, 0.9, 0.05);
}

function toadTrill(): Float32Array {
  const [rate, seconds] = [LOW, 4.2];
  const n = Math.round(seconds * rate);
  const beat = Float32Array.from({ length: n }, (_, i) => Math.max(0, Math.sin((i / rate) * Math.PI * 2 * 15)) ** 1.5);
  return finish(shape(whistle(line([[0, 590], [0.5, 625], [seconds, 615]], n, rate), rate, [1, 0.35, 0.1]), beat, line([[0, 0], [0.5, 1], [3.8, 1], [4.2, 0]], n, rate)), rate);
}

/** Two choirs of cicadas, one near and one far, swelling and sinking. */
function cicadas(rng: Rng): Float32Array {
  const [rate, seconds] = [FULL, 8];
  const n = seconds * rate;
  const whole = (perLoop: number, i: number) => (i / n) * Math.PI * 2 * perLoop;
  const make = (hz: number, q: number, buzz: number, swell: number, start: number) => {
    const noise = band(band(hiss(n + rate, rng), rate, hz, q), rate, hz, q);
    return looped(noise, rate, 1).map((v, i) => v * (0.55 + 0.45 * Math.sin(whole(buzz * seconds, i))) * (0.55 + 0.45 * Math.sin(whole(swell, i) + start)));
  };
  return finish(sum([make(5200, 12, 96, 2, 0), 1], [make(4300, 14, 74, 3, 2), 0.8], [make(6900, 9, 140, 1, 4), 0.4]), rate, 0.9, 0);
}

function crickets(rng: Rng): Float32Array {
  const tape = new Tape(8, FULL);
  const [rate, n] = [FULL, Math.round(0.014 * FULL)];
  for (const [hz, perLoop, pulses, level, start] of [[4350, 14, 3, 1, 0], [4720, 11, 4, 0.6, 0.21], [3880, 9, 5, 0.45, 0.47], [5150, 19, 2, 0.3, 0.1]] as const) {
    for (let i = 0; i < perLoop; i += 1) {
      for (let k = 0; k < pulses; k += 1) {
        const f = hz * (1 + (rng() - 0.5) * 0.006);
        tape.add(shape(whistle(line([[0, f]], n, rate), rate, [1, 0.05]), line([[0, 0], [0.003, 1], [0.014, 0]], n, rate)), start + (i / perLoop) * 8 + k * 0.026 + rng() * 0.004, level * (0.8 + rng() * 0.2), true);
      }
    }
  }
  return finish(tape.data, rate, 0.9, 0);
}

function frogs(rng: Rng): Float32Array {
  const tape = new Tape(9, LOW);
  const rate = LOW;
  for (let i = 0; i < 34; i += 1) {
    const at = rng() * 9;
    const level = 0.25 + rng() * 0.75;
    const kind = rng();
    if (kind < 0.45) {
      // Tock-tock, like a mallet on a hollow log.
      const hz = 780 + rng() * 260;
      for (let k = 0; k < 2 + Math.floor(rng() * 2); k += 1) tape.add(knock([[hz, 1, 0.09], [hz * 2.02, 0.3, 0.05]], 0.1, rate), at + k * 0.19, level, true);
    } else if (kind < 0.8) {
      const n = Math.round(0.1 * rate);
      const hz = 1350 + rng() * 500;
      tape.add(shape(whistle(line([[0, hz], [0.1, hz * 1.7]], n, rate), rate, [1, 0.2]), line([[0, 0], [0.01, 1], [0.1, 0]], n, rate)), at, level * 0.6, true);
    } else {
      const n = Math.round(0.34 * rate);
      const croak = throat(line([[0, 52], [0.34, 70]], n, rate), rate, 0.2, rng);
      tape.add(shape(sum([band(croak, rate, 620, 5), 1], [band(croak, rate, 1500, 5), 0.5]), line([[0, 0], [0.05, 1], [0.34, 0]], n, rate)), at, level * 0.5, true);
    }
  }
  return finish(tape.data, rate, 0.9, 0);
}

/* --------------------------- Air, water, fire ------------------------ */

function leaves(rng: Rng): Float32Array {
  const [rate, n] = [FULL, 11 * FULL];
  const air = hiss(n, rng);
  const rush = lowpass(sum([band(air, rate, 900, 0.7), 1], [band(air, rate, 2700, 0.9), 0.8], [lowpass(air, rate, 300, 2), 0.6]), rate, 3800, 2);
  const slow = wander(n, rate, 0.7, rng);
  const quick = wander(n, rate, 6, rng);
  return finish(looped(rush.map((v, i) => v * (0.72 + 0.2 * slow[i] + 0.12 * quick[i])), rate, 1), rate, 0.9, 0);
}

/** A big slow river: hardly a sound, except along its edges. */
function river(rng: Rng): Float32Array {
  const rate = LOW;
  const n = 11 * rate;
  const deep = lowpass(hiss(n, rng), rate, 260, 2);
  const wash = band(hiss(n, rng), rate, 700, 0.7);
  const swell = wander(n, rate, 0.9, rng);
  const tape = new Tape(10, rate).add(looped(sum([highpass(deep, rate, 120), 0.8], [shape(wash, swell.map((v) => 0.5 + 0.45 * v)), 0.7]), rate, 1), 0);
  for (let i = 0; i < 46; i += 1) tape.add(bubble(190 + rng() * 420, 0.05 + rng() * 0.1, rate), rng() * 10, 0.1 + rng() * 0.2, true);
  // Laps against the bank, uneven.
  for (const at of [0.6, 2.7, 4.3, 6.5, 8.6]) {
    const m = Math.round(0.9 * rate);
    tape.add(shape(band(hiss(m, rng), rate, line([[0, 500], [0.35, 1100], [0.9, 420]], m, rate), 1.2), line([[0, 0], [0.3, 1], [0.9, 0]], m, rate)), at + rng() * 0.5, 0.35 + rng() * 0.25, true);
  }
  return finish(tape.data, rate, 0.9, 0);
}

function fire(rng: Rng): Float32Array {
  const rate = FULL;
  const tape = new Tape(6, rate);
  const air = highpass(lowpass(hiss(7 * rate, rng), rate, 520, 2), rate, 140);
  tape.add(looped(shape(air, wander(7 * rate, rate, 5, rng).map((v) => 0.8 + 0.4 * v)), rate, 1), 0, 1.05);
  for (let i = 0; i < 105; i += 1) {
    const n = Math.round((0.004 + rng() * 0.012) * rate);
    const snap = shape(band(hiss(n, rng), rate, 1400 + rng() * 4600, 1.2), line([[0, 1], [n / rate, 0]], n, rate));
    tape.add(snap, rng() * 6, 0.12 + 0.95 * rng() ** 4, true);
  }
  return finish(tape.data, rate, 0.9, 0);
}

/* ------------------------------- Steps ------------------------------- */

function step(rng: Rng, ground: 'earth' | 'leaf' | 'wood'): Float32Array {
  const rate = FULL;
  const tape = new Tape(0.32, rate);
  const n = Math.round(0.1 * rate);
  const pat = shape(lowpass(hiss(n, rng), rate, ground === 'wood' ? 900 : 480, 2), line([[0, 0], [0.006, 1], [0.1, 0]], n, rate));
  tape.add(pat, 0, ground === 'wood' ? 1.4 : 3);
  if (ground === 'wood') tape.add(knock([[168, 0.8, 0.16], [297, 0.5, 0.11], [512, 0.22, 0.06]], 0.3, rate), 0.002);
  if (ground === 'earth') tape.add(knock([[92, 0.5, 0.09]], 0.12, rate), 0);
  // Heel, then toe. Dry leaves break in many small snaps.
  const crumbs = ground === 'leaf' ? 46 : ground === 'earth' ? 9 : 3;
  for (let i = 0; i < crumbs; i += 1) {
    const m = Math.round((0.002 + rng() * 0.007) * rate);
    tape.add(shape(band(hiss(m, rng), rate, 1800 + rng() * 4200, 1), line([[0, 1], [m / rate, 0]], m, rate)), 0.005 + rng() * 0.2, (ground === 'leaf' ? 0.55 : 0.18) * rng());
  }
  return finish(tape.data, rate);
}

/* ------------------------------- Fights ------------------------------ */

/** Air parting round something swung: a band that rises and falls. */
function swing(rng: Rng): Float32Array {
  const [rate, n] = [FULL, Math.round(0.34 * FULL)];
  return finish(shape(band(hiss(n, rng), rate, line([[0, 420], [0.15, 1500], [0.34, 500]], n, rate), 1.6), line([[0, 0], [0.13, 1], [0.34, 0]], n, rate)), rate);
}

/** A dull slap with some wood in it. */
function impact(rng: Rng, low: number, seconds: number): Float32Array {
  const rate = FULL;
  const tape = new Tape(seconds, rate);
  const n = Math.round(0.09 * rate);
  tape.add(shape(lowpass(hiss(n, rng), rate, 1300, 2), line([[0, 0], [0.003, 1], [0.09, 0]], n, rate)), 0, 2.2);
  tape.add(knock([[low, 1, 0.12], [low * 1.83, 0.6, 0.08], [low * 3.1, 0.25, 0.04]], seconds - 0.02, rate), 0.002);
  return finish(tape.data, rate);
}

/** Down in two parts, and the leaves they land on. */
function bodyFall(rng: Rng): Float32Array {
  const tape = new Tape(0.8, FULL);
  tape.add(impact(rng, 150, 0.3), 0.01, 0.7).add(impact(rng, 118, 0.35), 0.19, 1);
  for (let i = 0; i < 26; i += 1) {
    const m = Math.round((0.003 + rng() * 0.008) * FULL);
    tape.add(shape(band(hiss(m, rng), FULL, 1600 + rng() * 3600, 1), line([[0, 1], [m / FULL, 0]], m, FULL)), 0.18 + rng() * 0.45, 0.3 * rng());
  }
  return finish(tape.data, FULL);
}

function bowLoose(rng: Rng): Float32Array {
  const tape = new Tape(0.5, FULL);
  tape.add(knock([[196, 1, 0.2], [393, 0.6, 0.13], [588, 0.35, 0.09], [1190, 0.2, 0.04]], 0.45, FULL), 0.004);
  return finish(tape.add(swing(rng), 0.02, 0.35).data, FULL);
}

function dartPuff(rng: Rng): Float32Array {
  const [rate, n] = [FULL, Math.round(0.2 * FULL)];
  return finish(shape(band(hiss(n, rng), rate, line([[0, 1500], [0.2, 620]], n, rate), 2.4), line([[0, 0], [0.008, 1], [0.05, 0.5], [0.2, 0]], n, rate)), rate);
}

function shaftStick(rng: Rng): Float32Array {
  const tape = new Tape(0.42, FULL);
  // The shaft goes on humming after the point has stopped.
  return finish(tape.add(impact(rng, 310, 0.15), 0, 1).add(knock([[142, 0.8, 0.3], [286, 0.3, 0.18]], 0.38, FULL), 0.01).data, FULL);
}

/** A breath knocked out of someone. */
function grunt(rng: Rng): Float32Array {
  const [rate, n] = [FULL, Math.round(0.28 * FULL)];
  const voice = throat(line([[0, 168], [0.08, 190], [0.28, 112]], n, rate), rate, 0.25, rng);
  return finish(shape(sum([band(voice, rate, 620, 4), 1], [band(voice, rate, 1080, 5), 0.6], [band(hiss(n, rng), rate, 1500, 1), 0.12]), line([[0, 0], [0.02, 1], [0.12, 0.7], [0.28, 0]], n, rate)), rate);
}

/** A quick breath in, with a little voice at the end of it. */
function gasp(rng: Rng): Float32Array {
  const [rate, n] = [FULL, Math.round(0.42 * FULL)];
  const air = hiss(n, rng);
  const open = line([[0, 900], [0.2, 1500], [0.42, 1900]], n, rate);
  const breath = shape(sum([band(air, rate, open, 3), 1], [band(air, rate, 3100, 2), 0.4]), line([[0, 0], [0.16, 0.8], [0.27, 1], [0.34, 0.12], [0.42, 0]], n, rate));
  const voice = throat(line([[0, 210], [0.42, 300]], n, rate), rate, 0.2, rng);
  return finish(sum([breath, 1], [shape(band(voice, rate, 760, 4), line([[0, 0], [0.16, 0], [0.26, 0.4], [0.34, 0]], n, rate)), 0.8]), rate);
}

/** Ha, ha, ha: short breaths out, each with a push of voice, falling and slowing as the air goes. */
function laugh(rng: Rng, hz: number, size: number): Float32Array {
  const rate = FULL;
  const tape = new Tape(1.75, rate);
  let at = 0.03;
  for (let i = 0; i < 7; i += 1) {
    const long = 0.13 + i * 0.006 + rng() * 0.02;
    const n = Math.round(long * rate);
    const top = hz * (i === 0 ? 1.06 : 1.22 - i * 0.055) * (0.97 + rng() * 0.06);
    const voice = throat(line([[0, top * 1.05], [long * 0.3, top], [long, top * 0.8]], n, rate), rate, 0.18, rng);
    const air = hiss(n, rng);
    const mouth = sum([band(voice, rate, 740 * size, 4), 1], [band(voice, rate, 1230 * size, 5), 0.7], [band(voice, rate, 2600 * size, 5), 0.25], [band(air, rate, 1500 * size, 1.2), 0.22]);
    // The h comes first, then the a.
    tape.add(shape(mouth, line([[0, 0], [0.025, 0.35], [0.05, 1], [long * 0.6, 0.6], [long, 0]], n, rate)).map((v) => v * (1 - i * 0.1)), at);
    at += 0.185 + i * 0.012 + rng() * 0.02;
  }
  return finish(tape.data, rate);
}

/* ------------------------------- List -------------------------------- */

const MAKERS: Record<VoiceId, readonly [rate: number, make: (rng: Rng) => Float32Array, loop?: true]> = {
  howl_deep: [LOW, (rng) => howl(rng, true)],
  howl_high: [LOW, (rng) => howl(rng, false)],
  macaw_1: [FULL, (rng) => macaw(rng, [[0.02, 0.46, 560], [0.66, 0.4, 590], [1.24, 0.5, 530]], 1.8)],
  macaw_2: [FULL, (rng) => macaw(rng, [[0.02, 0.34, 640], [0.5, 0.52, 600]], 1.1)],
  macaw_chat: [FULL, chatter],
  boto_blow: [FULL, blow],
  whistle: [FULL, fingers],
  boto_dive: [FULL, (rng) => slosh(rng, 0.9, 640, 20)],
  otter_call: [FULL, otterCall],
  otter_snort: [FULL, otterSnort],
  tapir_whistle: [FULL, tapirWhistle],
  eagle_scream: [FULL, eagleScream],
  snake_hiss: [LOW, snakeHiss],
  snake_rattle: [LOW, leafRattle],
  snake_whisper: [LOW, snakeWhisper],
  caiman_hiss: [FULL, caimanHiss],
  caiman_bellow: [LOW, caimanBellow],
  jaguar_saw: [LOW, jaguarSaw],
  jaguar_growl: [LOW, jaguarGrowl],
  piha: [FULL, piha],
  tinamou: [LOW, tinamou],
  toucan: [FULL, toucan],
  wren: [FULL, wren],
  oropendola: [FULL, oropendola],
  antbird: [FULL, antbird],
  potoo: [LOW, potoo],
  nightjar: [FULL, nightjar],
  siren_cicada: [FULL, sirenCicada],
  frog_trill: [LOW, toadTrill],
  swing: [FULL, swing],
  blow_land: [FULL, (rng) => impact(rng, 190, 0.28)],
  body_fall: [FULL, bodyFall],
  bow_loose: [FULL, bowLoose],
  dart_puff: [FULL, dartPuff],
  shaft_stick: [FULL, shaftStick],
  grunt: [FULL, grunt],
  gasp: [FULL, gasp],
  laugh_low: [FULL, (rng) => laugh(rng, 150, 0.95)],
  laugh_high: [FULL, (rng) => laugh(rng, 265, 1.13)],
  step_earth: [FULL, (rng) => step(rng, 'earth')],
  step_leaf: [FULL, (rng) => step(rng, 'leaf')],
  step_wood: [FULL, (rng) => step(rng, 'wood')],
  step_wade: [FULL, (rng) => slosh(rng, 0.42, 900, 9)],
  paddle: [FULL, (rng) => slosh(rng, 0.85, 520, 16)],
  leaves: [FULL, leaves, true],
  river: [LOW, river, true],
  cicadas: [FULL, cicadas, true],
  crickets: [FULL, crickets, true],
  frogs: [LOW, frogs, true],
  fire: [FULL, fire, true],
};

/** Beds and steps first: they are needed as soon as the player can walk. */
export const VOICE_ORDER: readonly VoiceId[] = (['step_earth', 'step_leaf', 'step_wood', 'step_wade', 'leaves', 'river', 'fire', 'crickets', 'cicadas', 'frogs'] as VoiceId[]).concat((Object.keys(MAKERS) as VoiceId[]).filter((id) => !MAKERS[id][2] && !id.startsWith('step_')));

export function makeVoice(id: VoiceId): Voice {
  const [rate, make, loop = false] = MAKERS[id];
  // Its own seed, from its name, so every game and every test hears the same one.
  let seed = 7;
  for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) | 0;
  return { rate, loop, data: make(createRng(seed)) };
}
