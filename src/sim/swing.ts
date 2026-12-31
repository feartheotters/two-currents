/* ================================================================== */
/*  Swinging: taking hold of a vine, swinging on it, and leaping from  */
/*  it to the next one or into a tree. On the vine the hands are the   */
/*  weight of a pendulum and the body trails under them. A leap is     */
/*  worked out before the hands let go, so it always ends on what they */
/*  reached for. Where vines hang is in vines.ts, numbers are in       */
/*  data/vines.ts, and the limbs are the view's: view/swingPose.ts.    */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { CLIMB } from '../data/trunks';
import { SWING } from '../data/vines';
import { barkAt, takeHold, trunkOf, trunksNear, type Trunk } from './climb';
import type { MotorEnv } from './controller';
import { approachAngle, clamp, distance, yawOf } from './math';
import { getLayout } from './layout';
import type { Body, MoveCommand, Swing } from './types';
import { vineOf, vinesNear, type Vine } from './vines';

interface Vec {
  x: number;
  y: number;
  z: number;
}

/* ------------------------------ The body --------------------------- */

/** Where the hands are, given the feet and the lean of the body. */
export function handsOf(body: Body): Vec {
  const { leanX = 0, leanZ = 0 } = body.swing ?? {};
  return { x: body.x - leanX * SWING.reach, y: body.y + upright(leanX, leanZ) * SWING.reach, z: body.z - leanZ * SWING.reach };
}

const upright = (x: number, z: number): number => Math.sqrt(Math.max(0.05, 1 - x * x - z * z));

function hangFrom(body: Body, swing: Swing, hands: Vec): void {
  body.x = wrap(hands.x + swing.leanX * SWING.reach);
  body.y = hands.y - upright(swing.leanX, swing.leanZ) * SWING.reach;
  body.z = wrap(hands.z + swing.leanZ * SWING.reach);
}

/** How low and how high hands can hold this vine with the river as it is. Null if none of it is left clear. */
function holdable(vine: Vine, env: MotorEnv): { low: number; high: number } | null {
  const low = Math.max(vine.ground, env.waterLevel) + SWING.reach + SWING.clear;
  const high = vine.y - SWING.below;
  return high > low + 0.3 ? { low, high } : null;
}

/* ------------------------------ Leaps ------------------------------ */

/** What a leap ends on: a vine by its number, or a tree by its own, counted down from -1. */
type Goal = number;
const treeGoal = (trunk: Trunk): Goal => -1 - trunk.index;

interface Launch {
  vx: number;
  vy: number;
  vz: number;
  seconds: number;
}

/** The speed that takes hands from one place to another in this time. */
function throwTo(from: Vec, to: Vec, seconds: number): Launch {
  return { vx: gap(to.x - from.x) / seconds, vy: (to.y - from.y) / seconds + (SWING.gravity * seconds) / 2, vz: gap(to.z - from.z) / seconds, seconds };
}

/** Whether nothing is in the way of a body on this line. */
function isOpen(from: Vec, launch: Launch, env: MotorEnv, last = 1): boolean {
  const steps = Math.max(4, Math.ceil(launch.seconds / 0.09));
  for (let i = 1; i <= steps; i += 1) {
    const t = (launch.seconds * i * last) / steps;
    const feet = from.y + launch.vy * t - (SWING.gravity * t * t) / 2 - SWING.reach;
    const [x, z] = [from.x + launch.vx * t, from.z + launch.vz * t];
    if (env.surface(x, z, feet) > feet + 0.12 || env.resolve(x, z, 0.27, feet).hit) return false;
  }
  return true;
}

/** Heights on a goal that hands could come to, the nearest to `y` first, and where that is. */
function holdsOn(goal: Goal, from: Vec, env: MotorEnv): Vec[] {
  if (goal >= 0) {
    const vine = vineOf(goal);
    const room = vine && holdable(vine, env);
    if (!vine || !room) return [];
    const ys = [from.y + 0.3, from.y - 0.6, from.y - 1.5, room.low].map((y) => clamp(y, room.low, room.high));
    return ys.map((y) => ({ x: vine.x, y, z: vine.z }));
  }
  const trunk = trunkOf(-1 - goal);
  if (!trunk) return [];
  const angle = Math.atan2(gap(from.z - trunk.z), gap(from.x - trunk.x));
  return [from.y - SWING.reach, from.y - SWING.reach - 1.2].map((feet) => {
    const height = clamp(feet - trunk.y, Math.max(0.6, env.waterLevel - trunk.y), trunk.top);
    const { x, y, z } = barkAt(trunk, angle, height + 0.9);
    return { x: x + Math.cos(angle) * (CLIMB.standoff + 0.1), y: y - 0.9 + SWING.reach, z: z + Math.sin(angle) * (CLIMB.standoff + 0.1) };
  });
}

/** The easiest leap from where the hands are now, at the speed they have, or null if the goal is out of reach for the moment. */
function leapFrom(from: Vec, body: Body, goal: Goal, env: MotorEnv): Launch | null {
  let best: Launch | null = null;
  let least = Infinity;
  for (const to of holdsOn(goal, from, env)) {
    for (let t: number = SWING.flight[0]; t <= SWING.flight[1]; t += 0.06) {
      const launch = throwTo(from, to, t);
      const [push, up] = [Math.hypot(launch.vx - body.vx, launch.vz - body.vz), launch.vy - body.vy];
      if (push > SWING.push || up > SWING.up || up < -SWING.down) continue;
      const cost = push + Math.abs(up) * 0.7;
      if (cost < least) [best, least] = [launch, cost];
    }
  }
  return best && isOpen(from, best, env, goal < 0 ? 0.8 : 1) ? best : null;
}

/** Whether a body could go straight from one place to another, as high as it swings. */
function isClear(from: { x: number; z: number }, to: { x: number; z: number }, stop: number): boolean {
  const [dx, dz] = [gap(to.x - from.x), gap(to.z - from.z)];
  const away = Math.hypot(dx, dz);
  for (let d = 0.6; d < away - stop; d += 0.5) if (getLayout().colliders.clearance(wrap(from.x + (dx * d) / away), wrap(from.z + (dz * d) / away), false) < 0.32) return false;
  return true;
}

/** What someone on this vine would leap to, looking this way: the next vine if there is one, or else a tree. */
export function nextFrom(vine: Vine, yaw: number, env: MotorEnv): Goal | null {
  const way = { x: Math.sin(yaw), z: Math.cos(yaw) };
  let best: Goal | null = null;
  let least = Infinity;
  const weigh = (goal: Goal, at: { x: number; z: number }, extra: number, stop: number): void => {
    const [dx, dz] = [gap(at.x - vine.x), gap(at.z - vine.z)];
    const away = Math.hypot(dx, dz);
    const ahead = (dx * way.x + dz * way.z) / away;
    const cost = away + (1 - ahead) * 14 + extra;
    if (ahead < 0.62 || cost >= least || !isClear(vine, at, stop)) return;
    [best, least] = [goal, cost];
  };
  for (const other of vinesNear(vine.x, vine.z, SWING.far)) {
    const room = holdable(other, env);
    if (other.id !== vine.id && room && room.low < vine.y - 1.5) weigh(other.id, other, 0, 0);
  }
  for (const trunk of trunksNear(vine.x, vine.z, SWING.tree)) if (!trunk.climb.sides && trunk.top > 2) weigh(treeGoal(trunk), trunk, 5, trunk.girth + 0.7);
  return best;
}

/** Where on screen to point out what someone would leap to. */
function goalPlace(goal: Goal, body: Body): Vec | null {
  if (goal < 0) {
    const trunk = trunkOf(-1 - goal);
    return trunk && { x: trunk.x, y: Math.min(trunk.y + trunk.top, body.y + 1.6), z: trunk.z };
  }
  const vine = vineOf(goal);
  return vine && { x: vine.x, y: Math.min(vine.y - SWING.below, body.y + 1.8), z: vine.z };
}

/* ---------------------------- Taking hold -------------------------- */

function setOff(body: Body, goal: Goal, launch: Launch): void {
  const { leanX = 0, leanZ = 0 } = body.swing ?? {};
  body.mode = 'swing';
  body.climb = null;
  body.dive = null;
  body.swing = { vine: goal, stage: 'fly', t: 0, seconds: launch.seconds, hold: 0, leanX, leanZ, goal: null, ready: false, sliding: false };
  Object.assign(body, { vx: launch.vx, vy: launch.vy, vz: launch.vz, grounded: false, airTime: 0, jumpBuffer: 0 });
}

/** Jumps for a vine that hangs near. False if the river has it, or something is in the way. */
export function jumpForVine(body: Body, vine: Vine, env: MotorEnv): boolean {
  const room = holdable(vine, env);
  if (!room) return false;
  const from = { ...handsOf({ ...body, swing: null }) };
  const away = distance(vine.x, vine.z, body.x, body.z);
  const to = { x: vine.x, y: clamp(from.y + 0.25, room.low, room.high), z: vine.z };
  const launch = throwTo(from, to, clamp(away / SWING.dash, 0.32, SWING.flight[1]));
  if (launch.vy > 7 || !isOpen(from, launch, env)) return false;
  body.swing = null;
  setOff(body, vine.id, launch);
  return true;
}

const facing = (body: Body, vine: Vine, x: number, z: number): number => {
  const away = distance(vine.x, vine.z, body.x, body.z);
  return away < 0.35 ? 1 : (gap(vine.x - body.x) * x + gap(vine.z - body.z) * z) / (away * (Math.hypot(x, z) || 1));
};

/** The vine someone on their feet or in the water is making for, or looks at while they stand, near enough for a jump. */
export function vineAhead(body: Body, { dirX, dirZ }: MoveCommand, yaw: number): Vine | null {
  if (Math.hypot(dirX, dirZ) < 0.2) [dirX, dirZ] = [Math.sin(yaw), Math.cos(yaw)];
  return vinesNear(body.x, body.z, SWING.jump)
    .filter((vine) => facing(body, vine, dirX, dirZ) > 0.8)
    .sort((a, b) => distance(a.x, a.z, body.x, body.z) - distance(b.x, b.z, body.x, body.z))[0] ?? null;
}

/** The vine someone up a tree would leap to, looking this way. */
export function vineFromTree(body: Body, yaw: number, env: MotorEnv): Vine | null {
  const { climb } = body;
  const trunk = climb && trunkOf(climb.tree);
  if (body.mode !== 'climb' || !climb || !trunk) return null;
  const [x, z] = [Math.sin(yaw), Math.cos(yaw)];
  const found = vinesNear(body.x, body.z, SWING.fromTree)
    .map((vine) => ({ vine, ahead: facing(body, vine, x, z), away: distance(vine.x, vine.z, body.x, body.z) }))
    // Not round the trunk they are holding.
    .filter(({ vine, ahead }) => ahead > 0.6 && facing(body, vine, Math.cos(climb.angle), Math.sin(climb.angle)) > 0.1)
    .sort((a, b) => a.away - a.ahead * 6 - (b.away - b.ahead * 6));
  return found.find(({ vine }) => jumpForVine({ ...body }, vine, env))?.vine ?? null;
}

/** Whether a body hangs on this very vine. */
export function hangsOn(body: Body, id: string): boolean {
  return body.mode === 'swing' && body.swing?.stage === 'hold' && id === `vine_${body.swing.vine}`;
}

/** What Jump would take them to from a vine or a tree, looking this way. `set`: they have made up their mind, and wait for the swing. */
export function leapAhead(body: Body, yaw: number, env: MotorEnv): (Vec & { to: 'vine' | 'tree'; set: boolean }) | null {
  const { swing } = body;
  const held = body.mode === 'swing' && swing?.stage === 'hold' ? vineOf(swing.vine) : null;
  const goal = held && swing ? swing.goal ?? nextFrom(held, yaw, env) : body.mode === 'climb' ? vineFromTree(body, yaw, env)?.id ?? null : null;
  const place = goal === null ? null : goalPlace(goal, body);
  return place && goal !== null ? { ...place, to: goal < 0 ? 'tree' : 'vine', set: held !== null && swing?.goal !== null } : null;
}

/* ------------------------------ Letting go ------------------------- */

/** Hands off, with the speed they have. The body falls, or stands if it is at the ground. */
export function dropOff(body: Body, env?: MotorEnv): void {
  const stands = env ? body.y - env.surface(body.x, body.z, body.y + 0.3) < 0.08 : false;
  body.mode = 'foot';
  body.swing = null;
  Object.assign(body, { grounded: stands, airTime: MOTOR.coyoteTime, jumpBuffer: 0, peak: body.y });
}

/* ------------------------------ One tick --------------------------- */

function stepFlight(body: Body, swing: Swing, env: MotorEnv, dt: number): void {
  const left = swing.seconds - swing.t;
  const step = Math.min(dt, left);
  const hands = handsOf(body);
  hands.x += body.vx * step;
  hands.z += body.vz * step;
  hands.y += body.vy * step - (SWING.gravity * step * step) / 2;
  body.vy -= SWING.gravity * step;
  swing.t += step;
  // The legs come forward for the next hold.
  const eases = 1 - Math.exp(-4 * dt);
  swing.leanX -= swing.leanX * eases;
  swing.leanZ -= swing.leanZ * eases;
  hangFrom(body, swing, hands);
  if (Math.hypot(body.vx, body.vz) > 0.5) body.yaw = approachAngle(body.yaw, yawOf(body.vx, body.vz), 7 * dt);
  if (swing.t < swing.seconds - 1e-6) return;
  if (swing.vine < 0) {
    const trunk = trunkOf(-1 - swing.vine);
    dropOff(body);
    if (trunk) takeHold(body, trunk);
    return;
  }
  const vine = vineOf(swing.vine);
  if (!vine) return dropOff(body, env);
  Object.assign(swing, { stage: 'hold', t: 0, hold: Math.max(1.5, vine.y - hands.y) });
}

/** The way someone on a vine is asking to go: the stick, or what they have made up their mind to leap to. */
function wish(cmd: MoveCommand, swing: Swing, vine: Vine): { x: number; z: number } | null {
  const place = swing.goal === null ? null : swing.goal < 0 ? trunkOf(-1 - swing.goal) : vineOf(swing.goal);
  const pushed = Math.hypot(cmd.dirX, cmd.dirZ);
  if (place) {
    const [x, z] = [gap(place.x - vine.x), gap(place.z - vine.z)];
    const away = Math.hypot(x, z) || 1;
    // Steering well away from it is a change of mind.
    if (pushed < 0.3 || (cmd.dirX * x + cmd.dirZ * z) / (pushed * away) > 0.2) return { x: x / away, z: z / away };
    swing.goal = null;
  }
  return pushed > 0.15 ? { x: cmd.dirX / pushed, z: cmd.dirZ / pushed } : null;
}

function stepHold(body: Body, swing: Swing, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const vine = vineOf(swing.vine);
  if (!vine) return dropOff(body, env);
  const hands = handsOf(body);
  swing.t += dt;
  const way = wish(cmd, swing, vine);

  if (!cmd.jump) swing.ready = true;
  else if (swing.ready && (swing.goal === null || swing.t > SWING.twice)) {
    swing.ready = false;
    // Asked again, they let go whatever they were waiting for.
    const next = swing.goal === null ? nextFrom(vine, way ? yawOf(way.x, way.z) : cmd.aim ?? body.yaw, env) : null;
    if (next === null) {
      body.vy += SWING.hop;
      return dropOff(body);
    }
    Object.assign(swing, { goal: next, sliding: false, t: 0 });
  }
  if (swing.goal !== null) {
    const launch = leapFrom(hands, body, swing.goal, env);
    if (launch) return setOff(body, swing.goal, launch);
  }
  if (way && swing.goal === null && Math.hypot(cmd.dirX, cmd.dirZ) > 0.5) swing.sliding = false;

  // The weight of the body, and what the legs put into it: always along with the swing, whichever way it is going.
  const across = way ? body.vx * way.x + body.vz * way.z : 0;
  const deep = clamp((env.waterLevel - body.y) / 1.2, 0, 1);
  body.vy -= SWING.gravity * dt;
  if (way && !swing.sliding) {
    const energy = (body.vx ** 2 + body.vy ** 2 + body.vz ** 2) / 2 + SWING.gravity * (swing.hold - (vine.y - hands.y));
    const widest = SWING.gravity * swing.hold * (1 - Math.cos(swing.goal === null ? SWING.widest : SWING.widestLeap));
    const out = gap(hands.x - vine.x) * way.x + gap(hands.z - vine.z) * way.z;
    // Nearly still at the end of a swing, they wait for it to come back. Hanging still, they kick off.
    const sign = Math.abs(across) > 0.25 ? Math.sign(across) : Math.abs(out) > 0.6 ? -Math.sign(out) : 1;
    const pump = SWING.pump * sign * clamp((1 - energy / widest) * 4, 0, 1) * (1 - deep);
    body.vx += way.x * pump * dt;
    body.vz += way.z * pump * dt;
    // The rest of the swing dies down, so that it comes round to the way they steer.
    const fade = 1 - Math.exp(-SWING.across * dt);
    body.vx -= (body.vx - across * way.x) * fade;
    body.vz -= (body.vz - across * way.z) * fade;
    const side = { x: gap(hands.x - vine.x) - out * way.x, z: gap(hands.z - vine.z) - out * way.z };
    body.vx -= side.x * 1.2 * dt;
    body.vz -= side.z * 1.2 * dt;
  }
  const kept = Math.exp(-(SWING.drag + (way || swing.goal !== null ? 0 : 0.12) + (swing.sliding ? 1.2 : 0) + SWING.water * deep) * dt);
  for (const axis of ['vx', 'vy', 'vz'] as const) body[axis] *= kept;

  /* Up or down the vine. */
  const room = holdable(vine, env);
  const end = vine.length - 0.15;
  if (swing.sliding) swing.hold = Math.min(end, swing.hold + SWING.slide * dt);
  else if (room && vine.y - swing.hold < room.low) swing.hold = Math.max(vine.y - room.low, swing.hold - SWING.haul * dt);

  hands.x += body.vx * dt;
  hands.y += body.vy * dt;
  hands.z += body.vz * dt;
  /** Brings the hands back to the length of the vine, and takes away whatever speed would stretch it. */
  const tighten = (): void => {
    const [x, y, z] = [gap(hands.x - vine.x), Math.min(hands.y - vine.y, -0.2), gap(hands.z - vine.z)];
    const long = Math.hypot(x, y, z);
    Object.assign(hands, { x: vine.x + (x / long) * swing.hold, y: vine.y + (y / long) * swing.hold, z: vine.z + (z / long) * swing.hold });
    const pull = (body.vx * x + body.vy * y + body.vz * z) / (long * long);
    body.vx -= pull * x;
    body.vy -= pull * y;
    body.vz -= pull * z;
  };
  tighten();
  // The body trails a little behind the line of the vine.
  const eases = 1 - Math.exp(-SWING.trails * dt);
  swing.leanX += (gap(hands.x - vine.x) / swing.hold - swing.leanX) * eases;
  swing.leanZ += (gap(hands.z - vine.z) / swing.hold - swing.leanZ) * eases;
  hangFrom(body, swing, hands);

  const bumped = env.resolve(body.x, body.z, 0.3, body.y);
  if (bumped.hit) {
    const [px, pz] = [gap(bumped.x - body.x), gap(bumped.z - body.z)];
    const deepIn = Math.hypot(px, pz) || 1;
    const into = (body.vx * px + body.vz * pz) / deepIn;
    if (into < 0) {
      body.vx -= (1.3 * into * px) / deepIn;
      body.vz -= (1.3 * into * pz) / deepIn;
    }
    hands.x += px;
    hands.z += pz;
    tighten();
    hangFrom(body, swing, hands);
  }
  const floor = env.surface(body.x, body.z, body.y + 0.4);
  if (body.y < floor) {
    if (swing.sliding) {
      body.y = floor;
      return dropOff(body, env);
    }
    // Where the ground comes up to meet them they pull their feet up over it.
    swing.hold = Math.max(1.6, swing.hold - (floor - body.y));
    body.y = floor;
  }
  if (swing.sliding && (swing.hold >= end || body.y - floor < 0.06)) return dropOff(body, env);
  if (env.waterLevel > hands.y - 0.3) return dropOff(body);

  const heading = way ? yawOf(way.x, way.z) : cmd.aim;
  if (heading !== undefined && (way || swing.goal !== null)) body.yaw = approachAngle(body.yaw, heading, 5 * dt);
}

/** One tick of someone on a vine, or in the air on the way to one. */
export function stepSwing(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const { swing } = body;
  if (!swing) return dropOff(body);
  body.grounded = false;
  body.airTime = 0;
  if (swing.stage === 'fly') stepFlight(body, swing, env, dt);
  else stepHold(body, swing, cmd, env, dt);
}
