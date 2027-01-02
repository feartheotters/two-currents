/* ================================================================== */
/*  How much graphics power is left over. A phone's screen stops at    */
/*  60 frames a second, so a frame rate cannot say. This stands still  */
/*  at two heavy places and draws more and more dots until 60 no       */
/*  longer holds. The same picture, only finer, so our own code does   */
/*  no more work and what gives way is the graphics chip.              */
/* ================================================================== */

import { PORT, ROUTES } from '../data/places';
import { IDLE_INTENT } from '../sim/world';
import type { GameState, InputIntent } from '../sim/types';
import type { QualityLevel } from '../view/quality';
import type { Autopilot } from './capture';
import { percentile, type DeviceInfo, type FrameSample } from './perf';

/** Dots drawn, as a multiple of what the graphics setting draws in play. */
export const LOADS = [1, 1.25, 1.5, 2, 2.5, 3, 3.5, 4, 5] as const;
/** Never more dots than this, or a big screen would need gigabytes of graphics memory. A phone never gets near it. */
export const MOST_DOTS = 14e6;
const STEP_MS = 4000;
/** The start of each step is left out: the new size is still being set up. */
const SETTLE_MS = 1000;
/** 60 a second holds if 95 frames in 100 are no longer than this. Safari counts in whole milliseconds, so 16.7 reads as 17. */
export const HELD_MS = 18.5;
/** And only if the average frame is this short too. A 165 Hz screen shows frames in steps of 6 ms, so one that never beats 18.2 would pass the first test at 55 a second. */
export const AVERAGE_MS = 17;

const TRAIL = ROUTES.ridge;
interface Place {
  name: string;
  at: { x: number; z: number };
  look: { x: number; z: number };
}
const PLACES: readonly Place[] = [
  { name: 'The pier, looking back at the town', at: { x: PORT.pierX, z: PORT.pierEndZ - 3 }, look: { x: PORT.pierX, z: PORT.pierStartZ } },
  { name: 'The ridge trail, looking along it', at: { x: (TRAIL[1].x + TRAIL[2].x) / 2, z: (TRAIL[1].z + TRAIL[2].z) / 2 }, look: TRAIL[2] },
];

export interface LoadStep {
  /** Dots drawn, as a multiple of play. */
  load: number;
  p50: number;
  p95: number;
  cpuP95: number;
  gpuP50: number | null;
  held: boolean;
}

export interface LoadTestResult {
  kind: 'two-currents-load-test';
  version: 1;
  graphics: QualityLevel;
  device: DeviceInfo;
  /** `most` is the highest load that held 60 frames a second, or 0 if none did. `reachedEnd`: it could do more still. */
  places: Array<{ name: string; most: number; reachedEnd: boolean; steps: LoadStep[] }>;
}

export class LoadTest implements Autopilot {
  readonly start = PLACES[0].at;
  private readonly results = PLACES.map(({ name }) => ({ name, steps: [] as LoadStep[] }));
  private place = 0;
  private step = 0;
  private since: number | null = null;
  private arrived = -1;
  private samples: FrameSample[] = [];
  private readonly loads: readonly number[];

  /** `dots` is how many the screen takes at a load of 1. */
  constructor(dots: number) {
    this.loads = LOADS.filter((load) => load === 1 || load * dots <= MOST_DOTS);
  }

  get sharpness(): number {
    return Math.sqrt(this.loads[this.step]);
  }

  segmentAt(_now: number): { name: string } | null {
    const place = PLACES.at(this.place);
    return this.place < PLACES.length && place ? { name: `${this.loads[this.step]}x dots. ${place.name}` } : null;
  }

  jump(_now: number): { x: number; z: number } | null {
    if (this.place >= PLACES.length || this.arrived === this.place) return null;
    this.arrived = this.place;
    return PLACES[this.place].at;
  }

  intent(_state: GameState, _now: number, _dt: number): InputIntent {
    const { at, look } = PLACES[Math.min(this.place, PLACES.length - 1)];
    return { ...IDLE_INTENT, look: { yaw: Math.atan2(look.x - at.x, look.z - at.z), pitch: 0.2 } };
  }

  record(sample: FrameSample): void {
    if (this.place >= PLACES.length) return;
    this.since ??= sample.at;
    const into = sample.at - this.since;
    if (into >= SETTLE_MS) this.samples.push(sample);
    if (into < STEP_MS) return;
    const held = this.close();
    this.since = null;
    this.samples = [];
    if (held && this.step + 1 < this.loads.length) this.step += 1;
    else {
      this.place += 1;
      this.step = 0;
    }
  }

  private close(): boolean {
    const round = (value: number): number => Math.round(value * 10) / 10;
    const frames = this.samples.map(({ frameMs }) => frameMs);
    const gpu = this.samples.flatMap(({ gpuMs }) => (gpuMs === null ? [] : [gpuMs]));
    const p95 = percentile(frames, 0.95);
    const held = p95 <= HELD_MS && frames.reduce((sum, ms) => sum + ms, 0) / frames.length <= AVERAGE_MS;
    this.results[this.place].steps.push({ load: this.loads[this.step], p50: round(percentile(frames, 0.5)), p95: round(p95), cpuP95: round(percentile(this.samples.map(({ cpuMs }) => cpuMs), 0.95)), gpuP50: gpu.length ? round(percentile(gpu, 0.5)) : null, held });
    return held;
  }

  result(device: DeviceInfo, graphics: QualityLevel): LoadTestResult {
    const places = this.results.map(({ name, steps }) => {
      const held = steps.filter((step) => step.held);
      return { name, most: held.at(-1)?.load ?? 0, reachedEnd: held.length === this.loads.length, steps };
    });
    return { kind: 'two-currents-load-test', version: 1, graphics, device, places };
  }
}
