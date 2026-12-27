/* ================================================================== */
/*  A small sound kit. Everything is a list of numbers, one for each   */
/*  sample, so sounds can be made and measured without a browser.      */
/* ================================================================== */

export type Line = ReadonlyArray<readonly [number, number]>;
export type Rng = () => number;

const TAU = Math.PI * 2;

export class Tape {
  readonly data: Float32Array;

  constructor(readonly seconds: number, readonly rate: number) {
    this.data = new Float32Array(Math.round(seconds * rate));
  }

  get length(): number {
    return this.data.length;
  }

  /** Lays one sound over another from `at` seconds on. With `round`, what runs off the end comes back at the start. */
  add(sound: Float32Array, at: number, level = 1, round = false): this {
    const from = Math.round(at * this.rate);
    for (let i = 0; i < sound.length; i += 1) {
      let k = from + i;
      if (round) k = ((k % this.length) + this.length) % this.length;
      if (k >= 0 && k < this.length) this.data[k] += sound[i] * level;
    }
    return this;
  }
}

/** A line through points of [seconds, value], as one value for each sample. Flat before the first and after the last. */
export function line(points: Line, samples: number, rate: number): Float32Array {
  const out = new Float32Array(samples);
  let k = 0;
  for (let i = 0; i < samples; i += 1) {
    const t = i / rate;
    while (k < points.length - 1 && points[k + 1][0] <= t) k += 1;
    const [t0, v0] = points[k];
    const [t1, v1] = points[Math.min(k + 1, points.length - 1)];
    out[i] = t <= t0 || t1 === t0 ? v0 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return out;
}

export function hiss(samples: number, rng: Rng): Float32Array {
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) out[i] = rng() * 2 - 1;
  return out;
}

/** Slow wandering between -1 and 1, about `speed` changes a second. */
export function wander(samples: number, rate: number, speed: number, rng: Rng): Float32Array {
  const step = rate / speed;
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= samples / step + 2; i += 1) points.push([(i * step) / rate, rng() * 2 - 1]);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const k = Math.floor(i / step);
    const t = i / step - k;
    out[i] = points[k][1] + (points[k + 1][1] - points[k][1]) * t * t * (3 - 2 * t);
  }
  return out;
}

/** A whistle or hum: a sine that follows `pitch` in Hz, with overtones of the given strengths. */
export function whistle(pitch: Float32Array, rate: number, overtones: readonly number[] = [1]): Float32Array {
  const out = new Float32Array(pitch.length);
  let phase = 0;
  for (let i = 0; i < pitch.length; i += 1) {
    phase = (phase + pitch[i] / rate) % 1;
    for (let k = 0; k < overtones.length; k += 1) if (pitch[i] * (k + 1) < rate * 0.45) out[i] += overtones[k] * Math.sin(TAU * phase * (k + 1));
  }
  return out;
}

/** A throat: sharp pulses at `pitch`. `rough` makes each pulse early or late, strong or weak, which is what a growl is. */
export function throat(pitch: Float32Array, rate: number, rough: number, rng: Rng): Float32Array {
  const out = new Float32Array(pitch.length);
  let phase = 1;
  let strength = 1;
  let stretch = 1;
  let last = 0;
  for (let i = 0; i < pitch.length; i += 1) {
    phase += (pitch[i] * stretch) / rate;
    if (phase >= 1) {
      phase -= Math.floor(phase);
      strength = 1 - rough * rng() * 0.8;
      stretch = 1 + rough * (rng() - 0.5) * 0.7;
    }
    // Shut hard, open softly. The slope is what we hear.
    const flow = phase < 0.6 ? Math.sin((phase / 0.6) * Math.PI) ** 2 * (phase < 0.42 ? 1 : 1 - (phase - 0.42) * 1.8) : 0;
    out[i] = (flow * strength - last) * (rate / 1600);
    last = flow * strength;
  }
  return out;
}

/** Passes the band round `centre`. `q` is how narrow: 1 is wide, 20 rings like a bell. Both may change over time. */
export function band(sound: Float32Array, rate: number, centre: number | Float32Array, q: number): Float32Array {
  const out = new Float32Array(sound.length);
  let [s1, s2, g, a1, a2] = [0, 0, 0, 0, 0];
  const k = 1 / q;
  for (let i = 0; i < sound.length; i += 1) {
    if (i % 16 === 0) {
      const f = typeof centre === 'number' ? centre : centre[i];
      g = Math.tan(Math.PI * Math.min(0.45, f / rate));
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
    }
    const v3 = sound[i] - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + g * v1;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    out[i] = v1 * k;
  }
  return out;
}

export function lowpass(sound: Float32Array, rate: number, cut: number, passes = 1): Float32Array {
  const out = Float32Array.from(sound);
  const a = 1 - Math.exp((-TAU * cut) / rate);
  for (let p = 0; p < passes; p += 1) {
    let last = 0;
    for (let i = 0; i < out.length; i += 1) {
      last += a * (out[i] - last);
      out[i] = last;
    }
  }
  return out;
}

export function highpass(sound: Float32Array, rate: number, cut: number): Float32Array {
  const low = lowpass(sound, rate, cut);
  return low.map((v, i) => sound[i] - v);
}

/** Sound times shape, sample by sample. */
export function shape(sound: Float32Array, ...shapes: Float32Array[]): Float32Array {
  const out = Float32Array.from(sound);
  for (const one of shapes) for (let i = 0; i < out.length; i += 1) out[i] *= one[Math.min(i, one.length - 1)];
  return out;
}

export function sum(...parts: Array<readonly [Float32Array, number]>): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([sound]) => sound.length)));
  for (const [sound, level] of parts) for (let i = 0; i < sound.length; i += 1) out[i] += sound[i] * level;
  return out;
}

/** Pushes loud parts together, as a strained throat does. */
export function strain(sound: Float32Array, amount: number): Float32Array {
  return sound.map((v) => Math.tanh(v * amount));
}

/** Evens out spikes, so a roar is loud all through and not only at its sharpest instants. */
export function dense(sound: Float32Array): Float32Array {
  const sizes = Array.from(sound, Math.abs).sort((a, b) => a - b);
  const usual = Math.max(1e-6, sizes[Math.floor(sizes.length * 0.94)]);
  return sound.map((v) => Math.tanh((v / usual) * 0.9));
}

/** Sets the loudest moment to `peak`, and rounds off the ends so they do not click. */
export function finish(sound: Float32Array, rate: number, peak = 0.9, ends = 0.006): Float32Array {
  // A steady push on the speaker is not sound. Taking it out leaves room for what is.
  const clean = ends > 0 ? highpass(sound, rate, 30) : sound;
  const fade = Math.max(1, Math.round(ends * rate));
  const shaped = clean.map((v, i) => v * (ends > 0 ? Math.min(1, i / (fade * 0.2), (sound.length - 1 - i) / fade) : 1));
  let top = 1e-9;
  for (const v of shaped) top = Math.max(top, Math.abs(v));
  return shaped.map((v) => (v / top) * peak);
}

/** Makes a steady sound loop: the end is melted into the start over `seconds`. The result is that much shorter. */
export function looped(sound: Float32Array, rate: number, seconds: number): Float32Array {
  const lap = Math.round(seconds * rate);
  const out = sound.slice(0, sound.length - lap);
  for (let i = 0; i < lap; i += 1) {
    const t = i / lap;
    out[i] = sound[i] * Math.sqrt(t) + sound[out.length + i] * Math.sqrt(1 - t);
  }
  return out;
}

/** Something struck: a few tones that die away. `parts` are [Hz, level, seconds to fade]. */
export function knock(parts: ReadonlyArray<readonly [number, number, number]>, seconds: number, rate: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (const [hz, level, fade] of parts) for (let i = 0; i < out.length; i += 1) out[i] += level * Math.sin((TAU * hz * i) / rate) * Math.exp((-5 * i) / rate / fade);
  return out;
}

/** An air bubble in water: a small tone that rises as it nears the surface. */
export function bubble(hz: number, seconds: number, rate: number): Float32Array {
  const n = Math.round(seconds * rate);
  const pitch = line([[0, hz], [seconds, hz * 1.9]], n, rate);
  return shape(whistle(pitch, rate), line([[0, 0], [seconds * 0.12, 1], [seconds, 0]], n, rate));
}
