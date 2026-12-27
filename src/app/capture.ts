/* ================================================================== */
/*  The performance capture. An autopilot plays a fixed route, using   */
/*  the same InputIntents a player sends: walk the plaza, sprint it,   */
/*  enter a longhouse, then turn on the spot in the middle of the      */
/*  pier, the heaviest view in the world. Same seed, hour and route    */
/*  every time. The first three legs have not changed since the first  */
/*  phone capture, so results can be compared.                         */
/* ================================================================== */

import { BLUFF, PORT } from '../data/places';
import { angleDelta } from '../sim/math';
import { findPath } from '../sim/nav';
import { playerAgent } from '../sim/state';
import { IDLE_INTENT } from '../sim/world';
import type { GameState, InputIntent } from '../sim/types';
import { summarise, type DeviceInfo, type FrameSample, type PerfSummary } from './perf';

export const CAPTURE_SEED = 1300;
export const CAPTURE_HOUR = 9;
const LOOP_RADIUS = 25;
const LOOP_POINTS = 8;
const DOOR = 'maloca_2_door';
/** Stick held about a third of the way: a stroll rather than a run. */
const WALK_STICK = 0.42;

export type SegmentId = 'walk' | 'sprint' | 'enter' | 'pier';

export const SEGMENTS: ReadonlyArray<{ id: SegmentId; name: string; seconds: number }> = [
  { id: 'walk', name: 'Walk the plaza of Itá-Mirim', seconds: 20 },
  { id: 'sprint', name: 'Sprint the same loop', seconds: 20 },
  { id: 'enter', name: 'Enter a longhouse and look around', seconds: 20 },
  { id: 'pier', name: 'Turn on the spot in the middle of the pier', seconds: 20 },
];

/** Jumps the autopilot makes between legs. */
const JUMPS: Partial<Record<SegmentId, { x: number; z: number }>> = { pier: { x: PORT.pierX, z: 187 } };

export interface CaptureResult {
  kind: 'two-currents-perf-capture';
  /** 1: mannequins, three legs. 2: realistic Kauê, pier leg added. 3: everyone realistic. 4: faces blink and talk. */
  version: 4;
  /** False if the crowd version was used for everyone, even up close. */
  fullDetail: boolean;
  seed: number;
  device: DeviceInfo;
  heapMb: number | null;
  segments: PerfSummary[];
  total: PerfSummary;
}

/** Where the capture starts: on the loop, facing along it. */
export const CAPTURE_START = { x: BLUFF.x + LOOP_RADIUS, z: BLUFF.z };

export class Capture {
  private readonly samples = new Map<SegmentId, FrameSample[]>(SEGMENTS.map((segment) => [segment.id, []]));
  private startedAt: number | null = null;
  private waypoints: Array<{ x: number; z: number }> = [];
  private nextLoop = 1;
  private yaw = 0;
  private doorAsked = false;
  private leg: SegmentId | null = null;

  /** Seconds since the first frame. */
  private elapsed(now: number): number {
    if (this.startedAt === null) this.startedAt = now;
    return (now - this.startedAt) / 1000;
  }

  segmentAt(now: number): (typeof SEGMENTS)[number] | null {
    let left = this.elapsed(now);
    for (const segment of SEGMENTS) {
      if (left < segment.seconds) return segment;
      left -= segment.seconds;
    }
    return null;
  }

  /** Where to put the player as a new leg begins, if that leg starts somewhere else. Answers once per leg. */
  jump(now: number): { x: number; z: number } | null {
    const next = this.segmentAt(now)?.id ?? null;
    if (next === this.leg) return null;
    this.leg = next;
    return (next && JUMPS[next]) ?? null;
  }

  record(sample: FrameSample): void {
    const segment = this.segmentAt(sample.at);
    if (segment) this.samples.get(segment.id)?.push(sample);
  }

  /** The intent the autopilot sends this frame. */
  intent(state: GameState, now: number, dt: number): InputIntent {
    const segment = this.segmentAt(now);
    const player = playerAgent(state);
    if (!segment || !player) return IDLE_INTENT;
    const look = (): InputIntent['look'] => ({ yaw: this.yaw, pitch: 0.28 });
    if (segment.id === 'enter' || segment.id === 'pier') {
      this.yaw += dt * 0.45;
      if (this.doorAsked || segment.id === 'pier') return { ...IDLE_INTENT, look: look() };
      this.doorAsked = true;
      return { ...IDLE_INTENT, look: look(), affordance: { targetId: DOOR, affordanceId: 'enter' } };
    }
    this.refill(state, player.body.x, player.body.z);
    const next = this.waypoints[0];
    if (!next) return { ...IDLE_INTENT, look: look() };
    this.yaw += angleDelta(this.yaw, Math.atan2(next.x - player.body.x, next.z - player.body.z)) * (1 - Math.exp(-6 * dt));
    return { ...IDLE_INTENT, look: look(), move: { x: 0, y: segment.id === 'sprint' ? 1 : WALK_STICK }, sprint: segment.id === 'sprint' };
  }

  /** Drops reached waypoints and plans the next leg of the loop when the list runs out. */
  private refill(state: GameState, x: number, z: number): void {
    while (this.waypoints.length > 0 && Math.hypot(this.waypoints[0].x - x, this.waypoints[0].z - z) < 1.3) this.waypoints.shift();
    if (this.waypoints.length > 0) return;
    const angle = (this.nextLoop / LOOP_POINTS) * Math.PI * 2;
    this.nextLoop += 1;
    const goal = { x: BLUFF.x + Math.cos(angle) * LOOP_RADIUS, z: BLUFF.z + Math.sin(angle) * LOOP_RADIUS };
    const path = findPath({ x, z }, goal, { level: state.world.waterLevel, mode: 'foot' }) ?? [];
    for (let i = 0; i + 1 < path.length; i += 2) this.waypoints.push({ x: path[i], z: path[i + 1] });
  }

  result(device: DeviceInfo, heap: number | null, fullDetail: boolean): CaptureResult {
    const segments = SEGMENTS.map((segment) => summarise(segment.name, this.samples.get(segment.id) ?? []));
    const all = SEGMENTS.flatMap((segment) => this.samples.get(segment.id) ?? []);
    return { kind: 'two-currents-perf-capture', version: 4, fullDetail, seed: CAPTURE_SEED, device, heapMb: heap, segments, total: summarise('Whole capture', all) };
  }
}
