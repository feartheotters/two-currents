/* ================================================================== */
/*  Keeps play smooth by drawing fewer dots when the graphics chip     */
/*  falls behind, and gives them back when it has room. Where the      */
/*  browser says how long the chip takes, it acts before frames are    */
/*  missed. Where it does not (Safari), it goes by missed frames.      */
/* ================================================================== */

import { percentile } from './perf';

/** Dots along each side, as a share of what the graphics setting asks for. The last is about half the dots. */
export const SHARPNESS_STEPS = [1, 0.92, 0.85, 0.77, 0.7] as const;
const LAST = SHARPNESS_STEPS.length - 1;

export const SHARPNESS = {
  /** The most the graphics chip may take, ms. 60 frames a second allows 16.7, and the browser needs some of it. */
  gpuMs: 13,
  /** Where the chip's time is not known: a frame longer than this was missed. */
  frameMs: 20,
  /** Where the chip's time is not known: when our own code takes this long, fewer dots will not help. */
  cpuMs: 12,
  /** It looks at this much play at a time, ms. */
  window: 1000,
  /** After a change, ms to leave out: answers still arriving are about the old size. */
  settle: 400,
  /** Calm needed before trying a step sharper, ms. Doubles each time that proves too much, up to `longest`. */
  calm: 8000,
  longest: 128000,
  /** After fewer dots did not help, ms before trying again. Doubles likewise, up to `longestRest`. */
  rest: 60000,
  longestRest: 960000,
} as const;

/** A gap this long is a hidden tab or a load, not a slow frame. */
const GAP_MS = 400;

export interface FrameCost {
  frameMs: number;
  cpuMs: number;
  /** Null when no answer came this frame. */
  gpuMs: number | null;
}

const dots = (index: number): number => SHARPNESS_STEPS[index] ** 2;

export class SharpnessControl {
  private index = 0;
  private frames: FrameCost[] = [];
  private seen = 0;
  private settling = 0;
  private calm = 0;
  private wait: number = SHARPNESS.calm;
  private resting = 0;
  private rest: number = SHARPNESS.rest;
  /** The last change was up, and has not yet lasted. */
  private climbing = false;
  /** A drop on trial: where it came from, and how slow frames were. */
  private trial: { from: number; cost: number } | null = null;

  get share(): number {
    return SHARPNESS_STEPS[this.index];
  }

  /** Call every frame. Answers the share of dots to draw from the next frame on. */
  next(cost: FrameCost): number {
    if (cost.frameMs > GAP_MS) {
      this.clearWindow();
      return this.share;
    }
    if (this.settling > 0) {
      this.settling -= cost.frameMs;
      return this.share;
    }
    this.frames.push(cost);
    this.seen += cost.frameMs;
    if (this.seen < SHARPNESS.window) return this.share;
    const { frames, seen } = this;
    this.clearWindow();
    this.resting = Math.max(0, this.resting - seen);
    const gpu = frames.flatMap(({ gpuMs }) => (gpuMs === null ? [] : [gpuMs]));
    if (gpu.length >= frames.length / 4) this.byChip(percentile(gpu, 0.8), seen);
    else this.byFrames(percentile(frames.map(({ frameMs }) => frameMs), 0.8), percentile(frames.map(({ cpuMs }) => cpuMs), 0.8), seen);
    return this.share;
  }

  reset(): void {
    Object.assign(this, new SharpnessControl());
  }

  private clearWindow(): void {
    this.frames = [];
    this.seen = 0;
  }

  private go(index: number): void {
    this.climbing = index < this.index;
    this.index = index;
    this.calm = 0;
    this.settling = SHARPNESS.settle;
  }

  private byChip(cost: number, seen: number): void {
    const at = (index: number): number => (cost * dots(index)) / dots(this.index);
    if (cost > SHARPNESS.gpuMs) {
      if (this.index === LAST) return;
      this.backOff();
      let to = this.index + 1;
      while (to < LAST && at(to) > SHARPNESS.gpuMs * 0.95) to += 1;
      this.go(to);
    } else if (this.index > 0 && at(this.index - 1) < SHARPNESS.gpuMs * 0.85) this.climb(seen);
    else this.calm = 0;
  }

  private byFrames(cost: number, cpu: number, seen: number): void {
    const missing = cost > SHARPNESS.frameMs;
    const { trial } = this;
    this.trial = null;
    if (!missing) {
      if (trial) this.rest = SHARPNESS.rest;
      if (this.index > 0) this.climb(seen);
      return;
    }
    this.calm = 0;
    if (trial && cost > trial.cost * 0.9) {
      // Half the dots and no faster: a browser holding itself to 30, or our own code. Sharp and slow beats blurred and slow.
      this.go(trial.from);
      this.climbing = false;
      this.resting = this.rest;
      this.rest = Math.min(SHARPNESS.longestRest, this.rest * 2);
    } else if (this.climbing) {
      this.backOff();
      this.go(this.index + 1);
    } else if (this.index < LAST && this.resting === 0 && cpu < SHARPNESS.cpuMs) {
      // The screen shows a frame on time or a whole beat late, so a small step may show nothing. Take the biggest and climb back.
      this.trial = { from: this.index, cost };
      this.go(LAST);
    }
  }

  /** The step up that was just taken was too much. Leave longer before the next. */
  private backOff(): void {
    if (this.climbing) this.wait = Math.min(SHARPNESS.longest, this.wait * 2);
  }

  private climb(seen: number): void {
    this.calm += seen;
    if (this.calm >= this.wait) this.go(this.index - 1);
    else if (this.climbing && this.calm >= SHARPNESS.calm / 2) {
      // It held, so the next step up may be tried as soon as ever.
      this.climbing = false;
      this.wait = SHARPNESS.calm;
    }
  }
}
