/* ================================================================== */
/*  Snapshots: where everyone is, many times a second, in as few bytes */
/*  as will do. Places to the centimetre, turns to a hundredth of a    */
/*  degree. A lost one is never sent again; the next is on its way.    */
/* ================================================================== */

import type { AnimKey, Boating, BoatStep, Climb, Haul, MoveMode } from '../sim/types';

/** The number each animation goes by. The type asks for every one, so a new animation has to be added here, at the end. */
const ANIM_ORDER = { idle: 0, walk: 1, run: 2, sprint: 3, jump: 4, fall: 5, land: 6, climb: 7, swim: 8, swimIdle: 9, sit: 10, sitTalk: 11, talk: 12, gesture: 13, interact: 14, pickup: 15, work: 16, harvest: 17, foldArms: 18, carry: 19, eat: 20, paddle: 21, sitGround: 22, lie: 23 } satisfies Record<AnimKey, number>;
const ANIMS = Object.keys(ANIM_ORDER) as AnimKey[];
const MODES: readonly MoveMode[] = ['foot', 'swim', 'canoe', 'climb'];

export interface Pose {
  /** The number this person or animal goes by. */
  n: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  mode: MoveMode;
  grounded: boolean;
  anim: AnimKey;
  climb: Climb | null;
  /** What someone in a canoe is doing in it. */
  boat?: Boating | null;
  /** How far someone is in climbing onto a lily pad. */
  haul?: Haul | null;
}

export interface Snapshot {
  seq: number;
  /** The host's own clock, in milliseconds. Says when this was, for drawing it at an even pace. */
  at: number;
  hours: number;
  seconds: number;
  speed: number;
  /** The last of the guest's intents the host has acted on, and for how many milliseconds. */
  ack: number;
  ackAge: number;
  /** What moves the guest's own person: their own steering, something they asked for, or something that has them in its hold. */
  led: Led;
  poses: Pose[];
}

export const LED = ['free', 'led', 'held'] as const;
export type Led = (typeof LED)[number];

const HEAD = 41;
const POSE = 17;
const CLIMB = 7;
const BOAT = 5;
const STEP = 12;
const HAUL = 5;
const STROKES: ReadonlyArray<Boating['stroke']> = ['rest', 'drive', 'back'];
const BY: ReadonlyArray<BoatStep['by']> = ['step', 'ladder', 'water'];
const TURN = 32767 / Math.PI;

const clamp = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, Math.round(value)));
const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

export function encode(snapshot: Snapshot): ArrayBuffer {
  const climbers = snapshot.poses.filter(({ climb }) => climb).length;
  const boats = snapshot.poses.reduce((bytes, { boat }) => bytes + (boat ? BOAT + (boat.step ? STEP : 0) : 0), 0);
  const buffer = new ArrayBuffer(HEAD + snapshot.poses.length * POSE + climbers * CLIMB + boats + snapshot.poses.filter(({ haul }) => haul).length * HAUL);
  const view = new DataView(buffer);
  view.setUint32(0, snapshot.seq);
  view.setFloat64(4, snapshot.at);
  view.setFloat64(12, snapshot.hours);
  view.setFloat64(20, snapshot.seconds);
  view.setFloat32(28, snapshot.speed);
  view.setUint32(32, snapshot.ack);
  view.setUint16(36, Math.min(65535, Math.round(snapshot.ackAge)));
  view.setUint8(38, LED.indexOf(snapshot.led));
  view.setUint16(39, snapshot.poses.length);
  let at = HEAD;
  for (const pose of snapshot.poses) {
    view.setUint16(at, pose.n);
    view.setInt16(at + 2, clamp(pose.x * 100, 32767));
    view.setInt16(at + 4, clamp(pose.y * 100, 32767));
    view.setInt16(at + 6, clamp(pose.z * 100, 32767));
    view.setInt16(at + 8, clamp(wrap(pose.yaw) * TURN, 32767));
    view.setInt8(at + 10, clamp(pose.vx * 10, 127));
    view.setInt16(at + 11, clamp(pose.vy * 100, 32767));
    view.setInt8(at + 13, clamp(pose.vz * 10, 127));
    view.setUint8(at + 14, MODES.indexOf(pose.mode) | (pose.grounded ? 4 : 0) | (pose.climb ? 8 : 0) | (pose.boat ? 16 : 0) | (pose.haul ? 32 : 0));
    view.setUint8(at + 15, ANIM_ORDER[pose.anim]);
    view.setUint8(at + 16, pose.climb ? (pose.climb.ready ? 1 : 0) | (pose.climb.sliding ? 2 : 0) : 0);
    at += POSE;
    if (pose.boat) at = putBoat(view, at, pose.boat);
    if (pose.haul) {
      view.setUint8(at, pose.haul.pad);
      view.setUint16(at + 1, clamp(pose.haul.t * 65535, 65535));
      view.setInt16(at + 3, clamp(wrap(pose.haul.angle) * TURN, 32767));
      at += HAUL;
    }
    if (!pose.climb) continue;
    view.setUint16(at, pose.climb.tree);
    view.setInt16(at + 2, clamp(wrap(pose.climb.angle) * TURN, 32767));
    view.setInt16(at + 4, clamp(pose.climb.height * 100, 32767));
    at += CLIMB;
  }
  return buffer;
}

/** What a paddler is doing: the stroke, and how far they are in or out. Where the boat goes next is the host's business. */
function putBoat(view: DataView, at: number, boat: Boating): number {
  const { step } = boat;
  view.setUint8(at, STROKES.indexOf(boat.stroke) | (boat.side > 0 ? 4 : 0) | (boat.seat === 'bow' ? 8 : 0) | (step ? 16 : 0) | (Math.min(7, boat.count) << 5));
  view.setInt8(at + 1, clamp(boat.phase * 100, 127));
  view.setUint8(at + 2, Math.min(255, Math.round(boat.sweep * 255)));
  view.setInt16(at + 3, clamp(boat.spin * 1000, 32767));
  const next = at + BOAT;
  if (!step) return next;
  view.setUint8(next, (step.way === 'in' ? 1 : 0) | ((step.side + 1) << 1) | (BY.indexOf(step.by) << 3));
  view.setUint16(next + 1, Math.min(65535, Math.round(step.t * 1000)));
  view.setInt16(next + 3, clamp(step.x * 100, 32767));
  view.setInt16(next + 5, clamp(step.y * 100, 32767));
  view.setInt16(next + 7, clamp(step.z * 100, 32767));
  view.setInt16(next + 9, clamp(wrap(step.yaw) * TURN, 32767));
  view.setInt8(next + 11, clamp(step.along * 40, 127));
  return next + STEP;
}

/** Reads what `putBoat` wrote. Null if the message ends too soon. */
function takeBoat(view: DataView, at: number): { boat: Boating; next: number } | null {
  if (at + BOAT > view.byteLength) return null;
  const flags = view.getUint8(at);
  const boat: Boating = { seat: flags & 8 ? 'bow' : 'stern', stroke: STROKES[flags & 3] ?? 'rest', side: flags & 4 ? 1 : -1, phase: view.getInt8(at + 1) / 100, sweep: view.getUint8(at + 2) / 255, count: flags >> 5, spin: view.getInt16(at + 3) / 1000, step: null, ashore: null };
  const next = at + BOAT;
  if (!(flags & 16)) return { boat, next };
  if (next + STEP > view.byteLength) return null;
  const kind = view.getUint8(next);
  const side = ((kind >> 1) & 3) - 1;
  boat.step = {
    way: kind & 1 ? 'in' : 'out', side: side > 0 ? 1 : side < 0 ? -1 : 0, by: BY[(kind >> 3) & 3] ?? 'step', t: view.getUint16(next + 1) / 1000,
    x: view.getInt16(next + 3) / 100, y: view.getInt16(next + 5) / 100, z: view.getInt16(next + 7) / 100, yaw: view.getInt16(next + 9) / TURN, along: view.getInt8(next + 11) / 40,
  };
  return { boat, next: next + STEP };
}

export function decode(buffer: ArrayBuffer): Snapshot | null {
  if (buffer.byteLength < HEAD) return null;
  const view = new DataView(buffer);
  const snapshot: Snapshot = {
    seq: view.getUint32(0), at: view.getFloat64(4), hours: view.getFloat64(12), seconds: view.getFloat64(20), speed: view.getFloat32(28),
    ack: view.getUint32(32), ackAge: view.getUint16(36), led: LED[view.getUint8(38)] ?? 'free', poses: [],
  };
  if (![snapshot.at, snapshot.hours, snapshot.seconds, snapshot.speed].every(Number.isFinite)) return null;
  const count = view.getUint16(39);
  let at = HEAD;
  for (let i = 0; i < count; i += 1) {
    if (at + POSE > buffer.byteLength) return null;
    const [flags, held] = [view.getUint8(at + 14), view.getUint8(at + 16)];
    const pose: Pose = {
      n: view.getUint16(at), x: view.getInt16(at + 2) / 100, y: view.getInt16(at + 4) / 100, z: view.getInt16(at + 6) / 100, yaw: view.getInt16(at + 8) / TURN,
      vx: view.getInt8(at + 10) / 10, vy: view.getInt16(at + 11) / 100, vz: view.getInt8(at + 13) / 10,
      mode: MODES[flags & 3], grounded: (flags & 4) > 0, anim: ANIMS[view.getUint8(at + 15)] ?? 'idle', climb: null, boat: null,
    };
    at += POSE;
    if (flags & 16) {
      const read = takeBoat(view, at);
      if (!read) return null;
      pose.boat = read.boat;
      at = read.next;
    }
    if (flags & 32) {
      if (at + HAUL > buffer.byteLength) return null;
      // Where they began is the host's business. The limbs need only the rest.
      pose.haul = { pad: view.getUint8(at), t: view.getUint16(at + 1) / 65535, angle: view.getInt16(at + 3) / TURN, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw };
      at += HAUL;
    }
    if (flags & 8) {
      if (at + CLIMB > buffer.byteLength) return null;
      pose.climb = { tree: view.getUint16(at), angle: view.getInt16(at + 2) / TURN, height: view.getInt16(at + 4) / 100, ready: (held & 1) > 0, sliding: (held & 2) > 0 };
      at += CLIMB;
    }
    snapshot.poses.push(pose);
  }
  return snapshot;
}
