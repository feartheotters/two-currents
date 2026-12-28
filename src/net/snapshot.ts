/* ================================================================== */
/*  Snapshots: where everyone is, many times a second, in as few bytes */
/*  as will do. Places to the centimetre, turns to a hundredth of a    */
/*  degree. A lost one is never sent again; the next is on its way.    */
/* ================================================================== */

import type { AnimKey, Climb, MoveMode } from '../sim/types';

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
const TURN = 32767 / Math.PI;

const clamp = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, Math.round(value)));
const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

export function encode(snapshot: Snapshot): ArrayBuffer {
  const climbers = snapshot.poses.filter(({ climb }) => climb).length;
  const buffer = new ArrayBuffer(HEAD + snapshot.poses.length * POSE + climbers * CLIMB);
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
    view.setUint8(at + 14, MODES.indexOf(pose.mode) | (pose.grounded ? 4 : 0) | (pose.climb ? 8 : 0));
    view.setUint8(at + 15, ANIM_ORDER[pose.anim]);
    view.setUint8(at + 16, pose.climb ? (pose.climb.ready ? 1 : 0) | (pose.climb.sliding ? 2 : 0) : 0);
    at += POSE;
    if (!pose.climb) continue;
    view.setUint16(at, pose.climb.tree);
    view.setInt16(at + 2, clamp(wrap(pose.climb.angle) * TURN, 32767));
    view.setInt16(at + 4, clamp(pose.climb.height * 100, 32767));
    at += CLIMB;
  }
  return buffer;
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
      mode: MODES[flags & 3], grounded: (flags & 4) > 0, anim: ANIMS[view.getUint8(at + 15)] ?? 'idle', climb: null,
    };
    at += POSE;
    if (flags & 8) {
      if (at + CLIMB > buffer.byteLength) return null;
      pose.climb = { tree: view.getUint16(at), angle: view.getInt16(at + 2) / TURN, height: view.getInt16(at + 4) / 100, ready: (held & 1) > 0, sliding: (held & 2) > 0 };
      at += CLIMB;
    }
    snapshot.poses.push(pose);
  }
  return snapshot;
}
