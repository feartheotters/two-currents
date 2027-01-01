/* ================================================================== */
/*  Snapshots: where everyone is, many times a second, in as few bytes */
/*  as will do. Places to the centimetre, turns to a hundredth of a    */
/*  degree. A lost one is never sent again; the next is on its way.    */
/* ================================================================== */

import { mountKind, type MountKind } from '../sim/bonds';
import type { AnimKey, Boating, BoatStep, Climb, Dive, Haul, MoveMode, Perch, Riding, Swing } from '../sim/types';
import { ON_ROCK } from '../sim/climb';

/** The number each animation goes by. The type asks for every one, so a new animation has to be added here, at the end. */
const ANIM_ORDER = { idle: 0, walk: 1, run: 2, sprint: 3, jump: 4, fall: 5, land: 6, climb: 7, swim: 8, swimIdle: 9, sit: 10, sitTalk: 11, talk: 12, gesture: 13, interact: 14, pickup: 15, work: 16, harvest: 17, foldArms: 18, carry: 19, eat: 20, paddle: 21, sitGround: 22, lie: 23 } satisfies Record<AnimKey, number>;
const ANIMS = Object.keys(ANIM_ORDER) as AnimKey[];
/** The first two bits hold the mode. Someone riding an animal is told by this one instead. */
const RIDING = 64;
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
  /** What someone on an animal's back is going through. */
  ride?: Riding | null;
  /** How someone holds a vine, or flies to one. */
  swing?: Swing | null;
  /** How far someone is through a dive. */
  dive?: Dive | null;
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
const POSE = 21;
const CLIMB = 8;
/** More about someone who sits on a bough, and how the last byte says that it follows. */
const PERCH = 8;
const PERCHED = 16;
const PERCH_STAGES: ReadonlyArray<Perch['stage']> = ['reach', 'mount', 'sit', 'off'];
const BOAT = 5;
const STEP = 16;
const HAUL = 5;
const DIVE = 15;
/** The last bit of the flags. */
const DIVING = 128;
const STAGES: ReadonlyArray<Dive['stage']> = ['gather', 'fly', 'under'];
const STARTS: ReadonlyArray<Dive['from']> = ['stand', 'run', 'air', 'boat'];
const RIDE = 24;
const SWING = 18;
/** In the byte of how things are held. There is no room left for it in the flags. */
const SWINGING = 4;
/** Stands for no goal. */
const NOWHERE = 2147483647;
/** What someone rides, in two bits. */
const KINDS: readonly MountKind[] = ['boto', 'tapir', 'eagle'];
const FITS: ReadonlyArray<Riding['fit']> = ['none', 'left', 'right', 'dive', 'leap'];
const STROKES: ReadonlyArray<Boating['stroke']> = ['rest', 'drive', 'back'];
const BY: ReadonlyArray<BoatStep['by']> = ['step', 'ladder', 'water'];
const TURN = 32767 / Math.PI;

const clamp = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, Math.round(value)));
const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

export function encode(snapshot: Snapshot): ArrayBuffer {
  const climbers = snapshot.poses.filter(({ climb }) => climb).length;
  const boats = snapshot.poses.reduce((bytes, { boat }) => bytes + (boat ? BOAT + (boat.step ? STEP : 0) : 0), 0);
  const riders = snapshot.poses.filter(({ ride }) => ride).length;
  const divers = snapshot.poses.filter(({ dive }) => dive).length;
  const swingers = snapshot.poses.filter(({ swing }) => swing).length;
  const perched = snapshot.poses.filter(({ climb }) => climb?.perch).length;
  const buffer = new ArrayBuffer(HEAD + perched * PERCH + swingers * SWING + divers * DIVE + riders * RIDE + snapshot.poses.length * POSE + climbers * CLIMB + boats + snapshot.poses.filter(({ haul }) => haul).length * HAUL);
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
    // The world is wider than two bytes of centimetres.
    view.setInt32(at + 2, Math.round(pose.x * 100));
    view.setInt32(at + 6, Math.round(pose.z * 100));
    view.setInt16(at + 10, clamp(pose.y * 100, 32767));
    view.setInt16(at + 12, clamp(wrap(pose.yaw) * TURN, 32767));
    view.setInt8(at + 14, clamp(pose.vx * 10, 127));
    view.setInt16(at + 15, clamp(pose.vy * 100, 32767));
    view.setInt8(at + 17, clamp(pose.vz * 10, 127));
    view.setUint8(at + 18, (pose.ride ? RIDING : Math.max(0, MODES.indexOf(pose.mode))) | (pose.grounded ? 4 : 0) | (pose.climb ? 8 : 0) | (pose.boat ? 16 : 0) | (pose.haul ? 32 : 0) | (pose.dive ? DIVING : 0));
    view.setUint8(at + 19, ANIM_ORDER[pose.anim]);
    view.setUint8(at + 20, pose.climb ? (pose.climb.ready ? 1 : 0) | (pose.climb.sliding ? 2 : 0) | (pose.climb.perch ? PERCHED : 0) : pose.swing ? SWINGING | (pose.swing.ready ? 1 : 0) | (pose.swing.sliding ? 2 : 0) | (pose.swing.stage === 'fly' ? 8 : 0) : 0);
    at += POSE;
    if (pose.boat) at = putBoat(view, at, pose.boat);
    if (pose.haul) {
      view.setUint8(at, pose.haul.pad);
      view.setUint16(at + 1, clamp(pose.haul.t * 65535, 65535));
      view.setInt16(at + 3, clamp(wrap(pose.haul.angle) * TURN, 32767));
      at += HAUL;
    }
    if (pose.ride) at = putRide(view, at, pose.ride);
    if (pose.dive) at = putDive(view, at, pose.dive);
    if (pose.swing) at = putSwing(view, at, pose.swing);
    if (!pose.climb) continue;
    // Rock has no number of its own: it goes as the last one there is.
    view.setUint16(at, pose.climb.tree === ON_ROCK ? 65535 : pose.climb.tree);
    view.setInt16(at + 2, clamp(wrap(pose.climb.angle) * TURN, 32767));
    view.setInt16(at + 4, clamp(pose.climb.height * 100, 32767));
    view.setInt16(at + 6, clamp((pose.climb.lean ?? 0) * TURN, 32767));
    at += CLIMB;
    if (pose.climb.perch) at = putPerch(view, at, pose.climb.perch);
  }
  return buffer;
}

function putPerch(view: DataView, at: number, perch: Perch): number {
  view.setUint8(at, perch.bough);
  view.setUint8(at + 1, PERCH_STAGES.indexOf(perch.stage) | ((perch.side + 1) << 2));
  view.setUint16(at + 2, clamp(perch.t * 1000, 65535));
  view.setUint16(at + 4, clamp(perch.along * 1000, 65535));
  view.setInt8(at + 6, clamp(perch.turn * 100, 127));
  view.setInt8(at + 7, perch.then === null ? -1 : perch.then === 'down' ? -2 : perch.then);
  return at + PERCH;
}

function takePerch(view: DataView, at: number): Perch {
  const kind = view.getUint8(at + 1);
  const side = ((kind >> 2) & 3) - 1;
  const then = view.getInt8(at + 7);
  return { bough: view.getUint8(at), stage: PERCH_STAGES[kind & 3], t: view.getUint16(at + 2) / 1000, along: view.getUint16(at + 4) / 1000, side: side > 0 ? 1 : side < 0 ? -1 : 0, turn: view.getInt8(at + 6) / 100, then: then === -2 ? 'down' : then < 0 ? null : then };
}

function putRide(view: DataView, at: number, ride: Riding): number {
  view.setUint8(at, Number(ride.mount.slice(ride.mount.indexOf('_') + 1)));
  view.setUint8(at + 1, FITS.indexOf(ride.fit) | (ride.free ? 8 : 0) | (KINDS.indexOf(mountKind(ride.mount) ?? 'boto') << 4));
  view.setUint16(at + 2, Math.round(ride.trust * 65535));
  view.setUint16(at + 4, clamp(Math.max(0, ride.grip) * 65535, 65535));
  view.setUint16(at + 6, Math.min(65535, Math.round(ride.t * 50)));
  view.setInt16(at + 8, clamp(ride.speed * 1000, 32767));
  view.setInt16(at + 10, clamp(ride.turn * 1000, 32767));
  view.setUint16(at + 12, clamp(ride.at * 1000, 65535));
  view.setInt16(at + 14, clamp(ride.quiet * 1000, 32767));
  view.setUint16(at + 16, ride.count);
  view.setInt16(at + 18, clamp(ride.deep * 100, 32767));
  view.setInt16(at + 20, clamp(ride.offX * 100, 32767));
  view.setInt16(at + 22, clamp(ride.offZ * 100, 32767));
  return at + RIDE;
}

function takeRide(view: DataView, at: number): Riding {
  const flags = view.getUint8(at + 1);
  return {
    mount: `${KINDS[(flags >> 4) & 3] ?? 'boto'}_${view.getUint8(at)}`, fit: FITS[flags & 7] ?? 'none', free: (flags & 8) > 0, trust: view.getUint16(at + 2) / 65535, grip: view.getUint16(at + 4) / 65535, t: view.getUint16(at + 6) / 50,
    speed: view.getInt16(at + 8) / 1000, turn: view.getInt16(at + 10) / 1000, at: view.getUint16(at + 12) / 1000, quiet: view.getInt16(at + 14) / 1000, count: view.getUint16(at + 16), deep: view.getInt16(at + 18) / 100, offX: view.getInt16(at + 20) / 100, offZ: view.getInt16(at + 22) / 100,
  };
}

function putSwing(view: DataView, at: number, swing: Swing): number {
  view.setInt32(at, swing.vine);
  view.setInt32(at + 4, swing.goal ?? NOWHERE);
  view.setUint16(at + 8, Math.min(65535, Math.round(swing.t * 1000)));
  view.setUint16(at + 10, clamp(swing.seconds * 1000, 65535));
  view.setUint16(at + 12, clamp(swing.hold * 1000, 65535));
  view.setInt16(at + 14, clamp(swing.leanX * 32767, 32767));
  view.setInt16(at + 16, clamp(swing.leanZ * 32767, 32767));
  return at + SWING;
}

function takeSwing(view: DataView, at: number, held: number): Swing {
  const goal = view.getInt32(at + 4);
  return {
    vine: view.getInt32(at), stage: held & 8 ? 'fly' : 'hold', t: view.getUint16(at + 8) / 1000, seconds: view.getUint16(at + 10) / 1000, hold: view.getUint16(at + 12) / 1000,
    leanX: view.getInt16(at + 14) / 32767, leanZ: view.getInt16(at + 16) / 32767, goal: goal === NOWHERE ? null : goal, ready: (held & 1) > 0, sliding: (held & 2) > 0,
  };
}

function putDive(view: DataView, at: number, dive: Dive): number {
  view.setUint8(at, STAGES.indexOf(dive.stage) | (STARTS.indexOf(dive.from) << 2));
  view.setUint16(at + 1, clamp(dive.t * 1000, 65535));
  view.setUint16(at + 3, clamp(dive.seconds * 1000, 65535));
  view.setInt16(at + 5, clamp(wrap(dive.yaw) * TURN, 32767));
  view.setUint16(at + 7, clamp(dive.speed * 1000, 65535));
  view.setInt16(at + 9, clamp(dive.y * 100, 32767));
  view.setInt16(at + 11, clamp(dive.vy * 1000, 32767));
  view.setUint16(at + 13, clamp(dive.sinks * 1000, 65535));
  return at + DIVE;
}

function takeDive(view: DataView, at: number, { x, z }: { x: number; z: number }): Dive {
  const kind = view.getUint8(at);
  return {
    stage: STAGES[kind & 3] ?? 'fly', from: STARTS[(kind >> 2) & 3] ?? 'stand', t: view.getUint16(at + 1) / 1000, seconds: Math.max(0.01, view.getUint16(at + 3) / 1000),
    yaw: view.getInt16(at + 5) / TURN, speed: view.getUint16(at + 7) / 1000, y: view.getInt16(at + 9) / 100, vy: view.getInt16(at + 11) / 1000, sinks: view.getUint16(at + 13) / 1000, x, z,
  };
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
  view.setInt32(next + 3, Math.round(step.x * 100));
  view.setInt16(next + 7, clamp(step.y * 100, 32767));
  view.setInt32(next + 9, Math.round(step.z * 100));
  view.setInt16(next + 13, clamp(wrap(step.yaw) * TURN, 32767));
  view.setInt8(next + 15, clamp(step.along * 40, 127));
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
    x: view.getInt32(next + 3) / 100, y: view.getInt16(next + 7) / 100, z: view.getInt32(next + 9) / 100, yaw: view.getInt16(next + 13) / TURN, along: view.getInt8(next + 15) / 40,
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
    const [flags, held] = [view.getUint8(at + 18), view.getUint8(at + 20)];
    const pose: Pose = {
      n: view.getUint16(at), x: view.getInt32(at + 2) / 100, y: view.getInt16(at + 10) / 100, z: view.getInt32(at + 6) / 100, yaw: view.getInt16(at + 12) / TURN,
      vx: view.getInt8(at + 14) / 10, vy: view.getInt16(at + 15) / 100, vz: view.getInt8(at + 17) / 10,
      mode: held & SWINGING ? 'swing' : flags & RIDING ? 'ride' : MODES[flags & 3], grounded: (flags & 4) > 0, anim: ANIMS[view.getUint8(at + 19)] ?? 'idle', climb: null, boat: null,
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
    if (flags & RIDING) {
      if (at + RIDE > buffer.byteLength) return null;
      pose.ride = takeRide(view, at);
      at += RIDE;
    }
    if (flags & DIVING) {
      if (at + DIVE > buffer.byteLength) return null;
      pose.dive = takeDive(view, at, pose);
      at += DIVE;
    }
    if (held & SWINGING) {
      if (at + SWING > buffer.byteLength) return null;
      pose.swing = takeSwing(view, at, held);
      at += SWING;
    }
    if (flags & 8) {
      if (at + CLIMB > buffer.byteLength) return null;
      const tree = view.getUint16(at);
      pose.climb = { tree, angle: view.getInt16(at + 2) / TURN, height: view.getInt16(at + 4) / 100, ready: (held & 1) > 0, sliding: (held & 2) > 0 };
      if (tree === 65535) Object.assign(pose.climb, { tree: ON_ROCK, lean: view.getInt16(at + 6) / TURN });
      at += CLIMB;
      if (held & PERCHED) {
        if (at + PERCH > buffer.byteLength) return null;
        pose.climb.perch = takePerch(view, at);
        at += PERCH;
      }
    }
    snapshot.poses.push(pose);
  }
  return snapshot;
}
