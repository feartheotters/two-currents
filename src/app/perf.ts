/* ================================================================== */
/*  Performance measurement. Frame times over a rolling window, plus   */
/*  what the renderer drew. Off unless the page is opened with         */
/*  ?perf=1 or it is switched on in the dev panel.                     */
/* ================================================================== */

import { gpuName } from '../view/gpu';

export interface FrameSample {
  /** When the frame started, ms (performance.now clock). */
  at: number;
  /** Time since the previous frame, ms. Includes waiting for the display. */
  frameMs: number;
  /** Time our own code spent on the frame, ms. Excludes GPU work and waiting. */
  cpuMs: number;
  /** How long the graphics chip took over a frame a few before this one, ms. Null when the browser does not say. */
  gpuMs: number | null;
  /** Dots drawn along each side, as a share of what the graphics setting asks for. */
  sharpness: number;
  calls: number;
  tris: number;
  /** People simulated this frame. */
  actors: number;
  /** People inside the camera's view this frame. */
  drawn: number;
}

export interface PerfSnapshot {
  /** Median and 95th-percentile frame time over the window, ms. */
  p50: number;
  p95: number;
  calls: number;
  tris: number;
  actors: number;
  /** Median time on the graphics chip, ms, or null where the browser does not say. */
  gpuP50: number | null;
}

export interface PerfSummary extends PerfSnapshot {
  name: string;
  seconds: number;
  frames: number;
  cpuP50: number;
  cpuP95: number;
  gpuP95: number | null;
  /** The fewest dots drawn, as a share of each side. Below 1, the picture was softened to keep up. */
  sharpnessMin: number;
  callsMax: number;
  trisMax: number;
  drawnMax: number;
}

export const WINDOW_MS = 5000;

/** Nearest-rank percentile. `p` is 0 to 1. Returns 0 for an empty list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function summarise(name: string, samples: readonly FrameSample[]): PerfSummary {
  const frames = samples.map((sample) => sample.frameMs);
  const cpu = samples.map((sample) => sample.cpuMs);
  const gpu = samples.flatMap(({ gpuMs }) => (gpuMs === null ? [] : [gpuMs]));
  const last = samples[samples.length - 1];
  const calls = samples.map((sample) => sample.calls);
  const tris = samples.map((sample) => sample.tris);
  return {
    name,
    seconds: round(frames.reduce((sum, ms) => sum + ms, 0) / 1000),
    frames: samples.length,
    p50: round(percentile(frames, 0.5)),
    p95: round(percentile(frames, 0.95)),
    cpuP50: round(percentile(cpu, 0.5)),
    cpuP95: round(percentile(cpu, 0.95)),
    gpuP50: gpu.length ? round(percentile(gpu, 0.5)) : null,
    gpuP95: gpu.length ? round(percentile(gpu, 0.95)) : null,
    sharpnessMin: samples.reduce((least, sample) => Math.min(least, sample.sharpness), 1),
    calls: percentile(calls, 0.5),
    tris: percentile(tris, 0.5),
    actors: last?.actors ?? 0,
    callsMax: calls.reduce((max, value) => Math.max(max, value), 0),
    trisMax: tris.reduce((max, value) => Math.max(max, value), 0),
    drawnMax: samples.reduce((max, sample) => Math.max(max, sample.drawn), 0),
  };
}

/** Keeps the last five seconds of frames. */
export class PerfWindow {
  private samples: FrameSample[] = [];

  record(sample: FrameSample): void {
    this.samples.push(sample);
    const oldest = sample.at - WINDOW_MS;
    let drop = 0;
    while (drop < this.samples.length && this.samples[drop].at < oldest) drop += 1;
    if (drop > 0) this.samples.splice(0, drop);
  }

  get latest(): FrameSample | null {
    return this.samples[this.samples.length - 1] ?? null;
  }

  snapshot(): PerfSnapshot {
    const { p50, p95, gpuP50 } = summarise('window', this.samples);
    const latest = this.latest;
    return { p50, p95, gpuP50, calls: latest?.calls ?? 0, tris: latest?.tris ?? 0, actors: latest?.actors ?? 0 };
  }

  reset(): void {
    this.samples = [];
  }
}

/* ------------------------------ Device ----------------------------- */

export interface DeviceInfo {
  browser: string;
  gpu: string;
  screen: string;
  cores: number;
}

export function describeDevice(gl: WebGLRenderingContext | WebGL2RenderingContext): DeviceInfo {
  return { browser: navigator.userAgent, gpu: gpuName(gl), screen: `${window.innerWidth}x${window.innerHeight} at ${window.devicePixelRatio}x`, cores: navigator.hardwareConcurrency ?? 0 };
}

/** JavaScript heap in MB. Only Chromium reports it. */
export function heapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
}

/* -------------------------------- HUD ------------------------------ */

const HUD_STYLE = 'position:fixed;left:8px;top:112px;z-index:20;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.72);color:#b7f5cf;font:11px/1.45 ui-monospace,Menlo,monospace;white-space:pre;pointer-events:none;';

export class PerfHud {
  private readonly node = document.createElement('div');
  private lastDraw = 0;

  constructor() {
    this.node.style.cssText = HUD_STYLE;
    this.node.id = 'perf-hud';
    document.body.append(this.node);
  }

  update(perf: PerfWindow, now: number, note: string): void {
    if (now - this.lastDraw < 250) return;
    this.lastDraw = now;
    const { p50, p95, gpuP50, calls, tris, actors } = perf.snapshot();
    const heap = heapMb();
    const lines = [
      `frame p50 ${p50.toFixed(1)} ms  p95 ${p95.toFixed(1)} ms`,
      `graphics ${gpuP50 === null ? 'not told' : `${gpuP50.toFixed(1)} ms`}  sharpness ${Math.round((perf.latest?.sharpness ?? 1) * 100)}%`,
      `calls ${calls}  tris ${Math.round(tris / 1000)}k`,
      `actors ${actors}  in view ${perf.latest?.drawn ?? 0}${heap === null ? '' : `  heap ${heap} MB`}`,
    ];
    if (note) lines.push(note);
    this.node.textContent = lines.join('\n');
  }

  dispose(): void {
    this.node.remove();
  }
}
