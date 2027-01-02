import { describe, expect, it } from 'vitest';
import { GpuTimer } from '../src/app/gpuTimer';
import { HELD_MS, LoadTest, LOADS, MOST_DOTS } from '../src/app/loadTest';
import type { FrameSample } from '../src/app/perf';
import { SharpnessControl, SHARPNESS, SHARPNESS_STEPS } from '../src/app/sharpness';

const BLURRIEST = SHARPNESS_STEPS[SHARPNESS_STEPS.length - 1];

/** A device whose chip takes `full` ms at full sharpness, on a 60 Hz screen. Plays for some seconds and lists each sharpness it passed through. */
function play(control: SharpnessControl, seconds: number, full: number, { tells = true, cpuMs = 5, beat = 1000 / 60 } = {}): number[] {
  const seen = [control.share];
  for (let ms = 0; ms < seconds * 1000; ) {
    const chip = full * control.share ** 2;
    const frameMs = Math.ceil(Math.max(chip, cpuMs) / beat) * beat;
    ms += frameMs;
    const share = control.next({ frameMs, cpuMs, gpuMs: tells ? chip : null });
    if (share !== seen[seen.length - 1]) seen.push(share);
  }
  return seen;
}

describe('automatic sharpness', () => {
  it('leaves a device with room to spare alone', () => {
    expect(play(new SharpnessControl(), 60, 9)).toEqual([1]);
    expect(play(new SharpnessControl(), 60, 9, { tells: false })).toEqual([1]);
  });

  it('acts before frames are missed where the chip’s time is known, and settles', () => {
    const control = new SharpnessControl();
    const seen = play(control, 120, 15.5);
    expect(seen).toHaveLength(2);
    expect(15.5 * control.share ** 2).toBeLessThanOrEqual(SHARPNESS.gpuMs);
    play(control, 60, 5);
    expect(control.share).toBe(1);
  });

  it('goes by missed frames where it is not, and finds the sharpest that holds', () => {
    const control = new SharpnessControl();
    play(control, 40, 20, { tells: false });
    expect(20 * control.share ** 2).toBeLessThan(1000 / 60);
    // Each step too far is tried less often.
    const early = play(control, 120, 20, { tells: false }).length;
    const late = play(control, 120, 20, { tells: false }).length;
    expect(late).toBeLessThanOrEqual(early);
    expect(late).toBeLessThanOrEqual(5);
  });

  it('goes back to sharp when fewer dots do not help, as when a phone saves power at 30', () => {
    const control = new SharpnessControl();
    expect(play(control, 30, 9, { tells: false, beat: 1000 / 30 })).toEqual([1, BLURRIEST, 1]);
    expect(control.share).toBe(1);
  });

  it('does not blur the picture for slow code, or for a hidden tab', () => {
    expect(play(new SharpnessControl(), 30, 9, { tells: false, cpuMs: 25 })).toEqual([1]);
    const control = new SharpnessControl();
    for (let i = 0; i < 20; i += 1) control.next({ frameMs: 5000, cpuMs: 5, gpuMs: null });
    expect(control.share).toBe(1);
  });
});

describe('the load test', () => {
  const sample = (at: number, frameMs: number, sharpness: number): FrameSample => ({ at, frameMs, cpuMs: 4, gpuMs: null, sharpness, calls: 1, tris: 1, actors: 1, drawn: 1 });
  const device = { browser: 'test', gpu: 'none', screen: '1x1', cores: 1 };
  /** Runs it on a chip that takes `full` ms at a load of 1. */
  function run(full: number, dots = 8e5, beat = 1000 / 60) {
    const test = new LoadTest(dots);
    let at = 0;
    const jumps = [];
    while (test.segmentAt(at)) {
      const jump = test.jump(at);
      if (jump) jumps.push(jump);
      const frameMs = Math.ceil((full * test.sharpness ** 2) / beat) * beat;
      at += frameMs;
      test.record(sample(at, frameMs, test.sharpness));
    }
    return { jumps, seconds: at / 1000, ...test.result(device, 'low') };
  }

  it('finds the most that holds 60, in both places, then stops', () => {
    const { places, jumps } = run(6);
    expect(jumps).toHaveLength(2);
    expect(places.map(({ most, reachedEnd }) => [most, reachedEnd])).toEqual([[2.5, false], [2.5, false]]);
    expect(places[0].steps.at(-1)).toMatchObject({ load: 3, held: false });
  });

  it('does not take a steady 55 a second on a fast screen for 60', () => {
    const { places } = run(6, 8e5, 1000 / 165);
    expect(places[0].most).toBe(2);
    expect(places[0].steps.at(-1)).toMatchObject({ load: 2.5, p95: 18.2, held: false });
  });

  it('stops short of filling the graphics memory of a big screen', () => {
    const { places } = run(1, 4.1e6);
    expect(places[0]).toMatchObject({ most: 3, reachedEnd: true });
    expect(3 * 4.1e6).toBeLessThanOrEqual(MOST_DOTS);
  });

  it('says so when the device never gives way, and when it cannot hold 60 at all', () => {
    const strong = run(1);
    expect(strong.places[0]).toMatchObject({ most: LOADS[LOADS.length - 1], reachedEnd: true });
    expect(strong.seconds).toBeLessThan(75);
    expect(run(20).places[0]).toMatchObject({ most: 0, reachedEnd: false });
    expect(HELD_MS).toBeGreaterThan(17);
  });
});

describe('the graphics timer', () => {
  /** Only what the timer calls. Answers arrive two frames late. */
  function chip(extension: object | null) {
    let made = 0;
    let ended = 0;
    const flags = { disjoint: false };
    const gl = {
      QUERY_RESULT: 1,
      QUERY_RESULT_AVAILABLE: 2,
      getExtension: () => extension,
      createQuery: () => (made += 1),
      deleteQuery: () => undefined,
      beginQuery: () => undefined,
      endQuery: () => (ended += 1),
      getParameter: () => flags.disjoint,
      getQueryParameter: (query: number, what: number) => (what === 2 ? ended - query >= 2 : query * 1e6),
    };
    return { flags, timer: new GpuTimer(gl as unknown as WebGL2RenderingContext) };
  }
  const frames = (timer: GpuTimer, count: number) => Array.from({ length: count }, () => (timer.begin(), timer.end(), timer.take()));

  it('hands each answer over once, when it comes', () => {
    expect(frames(chip({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }).timer, 5)).toEqual([null, null, 1, 2, 3]);
  });

  it('drops answers from across a change of speed, and says nothing in Safari', () => {
    const { flags, timer } = chip({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 });
    frames(timer, 2);
    flags.disjoint = true;
    expect(frames(timer, 1)).toEqual([null]);
    flags.disjoint = false;
    expect(frames(timer, 3)).toEqual([null, null, 4]);
    expect(frames(chip(null).timer, 3)).toEqual([null, null, null]);
  });
});
