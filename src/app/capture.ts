/* ================================================================== */
/*  The performance capture. An autopilot plays a fixed route, using   */
/*  the same InputIntents a player sends: walk the plaza, sprint it,   */
/*  enter a longhouse, turn on the spot in the middle of the pier, the */
/*  heaviest view in the world, then run a trail through the thick of  */
/*  the forest, and fly an eagle over it. Same seed, hour and route    */
/*  every time. New legs go on the end, so results can be compared     */
/*  with older phone captures.                                         */
/* ================================================================== */

import { BLUFF, PORT, ROUTES } from '../data/places';
import { angleDelta } from '../sim/math';
import { findPath } from '../sim/nav';
import { playerAgent } from '../sim/state';
import { IDLE_INTENT } from '../sim/world';
import type { GameState, InputIntent } from '../sim/types';
import type { QualityLevel } from '../view/quality';
import { summarise, type DeviceInfo, type FrameSample, type PerfSummary } from './perf';

export const CAPTURE_SEED = 1300;
export const CAPTURE_HOUR = 9;
const LOOP_RADIUS = 25;
const LOOP_POINTS = 8;
const DOOR = 'maloca_2_door';
/** Stick held about a third of the way: a stroll rather than a run. */
const WALK_STICK = 0.42;

export type SegmentId = 'walk' | 'sprint' | 'enter' | 'pier' | 'forest' | 'flight';

export const SEGMENTS: ReadonlyArray<{ id: SegmentId; name: string; seconds: number }> = [
  { id: 'walk', name: 'Walk the plaza of Itá-Mirim', seconds: 20 },
  { id: 'sprint', name: 'Sprint the same loop', seconds: 20 },
  { id: 'enter', name: 'Enter a longhouse and look around', seconds: 20 },
  { id: 'pier', name: 'Turn on the spot in the middle of the pier', seconds: 20 },
  { id: 'forest', name: 'Run the ridge trail through the forest', seconds: 20 },
  { id: 'flight', name: 'Fly an eagle high over the forest', seconds: 20 },
];

export const CAPTURE_SECONDS = SEGMENTS.reduce((sum, segment) => sum + segment.seconds, 0);

/** The forest leg follows this trail from its western end. */
const TRAIL = ROUTES.ridge;

export interface Jump {
  x: number;
  z: number;
  /** On an eagle, so many metres up and facing this way. */
  flying?: { up: number; yaw: number };
}

/** The flight goes from the hill town over the forest to the river, as high as an eagle will. */
const FLIGHT = { from: { x: BLUFF.x, z: BLUFF.z }, yaw: 0.75, up: 42 };

/** Jumps the autopilot makes between legs. */
const JUMPS: Partial<Record<SegmentId, Jump>> = { pier: { x: PORT.pierX, z: 187 }, forest: TRAIL[0], flight: { ...FLIGHT.from, flying: FLIGHT } };

export interface CaptureResult {
  kind: 'two-currents-perf-capture';
  /** 1: mannequins, three legs. 2: realistic Kauê, pier leg added. 3: everyone realistic. 4: faces blink and talk. 5: forest leg added. 6: says which graphics setting was on. 7: time on the graphics chip, and automatic sharpness. 8: flight leg added. */
  version: 8;
  graphics: QualityLevel;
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

/** Something that plays by itself in a throwaway world and measures as it goes. */
export interface Autopilot {
  /** What it is doing, or null once it has finished. */
  segmentAt(now: number): { name: string } | null;
  jump(now: number): Jump | null;
  intent(state: GameState, now: number, dt: number): InputIntent;
  record(sample: FrameSample): void;
  /** The sharpness it wants. Without one, sharpness looks after itself, as in play. */
  readonly sharpness?: number;
}

export class Capture implements Autopilot {
  private readonly samples = new Map<SegmentId, FrameSample[]>(SEGMENTS.map((segment) => [segment.id, []]));
  private startedAt: number | null = null;
  private waypoints: Array<{ x: number; z: number }> = [];
  private nextLoop = 1;
  private nextTrail = 1;
  private yaw = 0;
  private doorAsked = false;
  private aloft = false;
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
  jump(now: number): Jump | null {
    const next = this.segmentAt(now)?.id ?? null;
    if (next === this.leg) return null;
    this.leg = next;
    const to = (next && JUMPS[next]) ?? null;
    if (to) this.waypoints = [];
    return to;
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
    if (segment.id === 'flight') {
      this.yaw = FLIGHT.yaw;
      // Up is asked for anew, not held from before, or the bird does not listen.
      const jump = this.aloft;
      this.aloft = true;
      return { ...IDLE_INTENT, look: look(), move: { x: 0, y: 1 }, sprint: true, jump };
    }
    this.refill(state, player.body.x, player.body.z, segment.id === 'forest');
    const next = this.waypoints[0];
    if (!next) return { ...IDLE_INTENT, look: look() };
    this.yaw += angleDelta(this.yaw, Math.atan2(next.x - player.body.x, next.z - player.body.z)) * (1 - Math.exp(-6 * dt));
    return { ...IDLE_INTENT, look: look(), move: { x: 0, y: segment.id === 'walk' ? WALK_STICK : 1 }, sprint: segment.id === 'sprint' };
  }

  /** Drops reached waypoints and plans the next stretch of the loop, or of the trail, when the list runs out. */
  private refill(state: GameState, x: number, z: number, onTrail: boolean): void {
    while (this.waypoints.length > 0 && Math.hypot(this.waypoints[0].x - x, this.waypoints[0].z - z) < 1.3) this.waypoints.shift();
    if (this.waypoints.length > 0) return;
    const angle = (this.nextLoop / LOOP_POINTS) * Math.PI * 2;
    const goal = onTrail ? TRAIL[Math.min(this.nextTrail, TRAIL.length - 1)] : { x: BLUFF.x + Math.cos(angle) * LOOP_RADIUS, z: BLUFF.z + Math.sin(angle) * LOOP_RADIUS };
    if (onTrail) this.nextTrail += 1;
    else this.nextLoop += 1;
    const path = findPath({ x, z }, goal, { level: state.world.waterLevel, mode: 'foot' }) ?? [];
    for (let i = 0; i + 1 < path.length; i += 2) this.waypoints.push({ x: path[i], z: path[i + 1] });
  }

  result(device: DeviceInfo, heap: number | null, graphics: QualityLevel, fullDetail: boolean): CaptureResult {
    const segments = SEGMENTS.map((segment) => summarise(segment.name, this.samples.get(segment.id) ?? []));
    const all = SEGMENTS.flatMap((segment) => this.samples.get(segment.id) ?? []);
    return { kind: 'two-currents-perf-capture', version: 8, graphics, fullDetail, seed: CAPTURE_SEED, device, heapMb: heap, segments, total: summarise('Whole capture', all) };
  }
}
