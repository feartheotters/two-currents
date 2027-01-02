/* ================================================================== */
/*  Character motor. One function moves any body, player or NPC:       */
/*  acceleration and braking, turning, jump with coyote time and       */
/*  buffering, slopes and steps, wading and swimming. Canoes are in    */
/*  boating.ts, trunks in climb.ts, rock in rockClimb.ts, pads in      */
/*  pads.ts, dives in dive.ts, riding an animal in riding.ts, and      */
/*  vines in swing.ts.                                                 */
/*  It reads a MoveCommand, never raw input.                           */
/* ================================================================== */

import { wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { stepCanoe } from './boating';
import { ON_ROCK, stepClimb } from './climb';
import { stepPerch } from './perching';
import { diveFromAir, divesSoon, stepDive, tryDive } from './dive';
import { approach, approachAngle, clamp, yawOf } from './math';
import { padFloor, skirtPads, stepHaul } from './pads';
import { stepRide } from './riding';
import { catchBrow, stepRock } from './rockClimb';
import { stopAtSolids, type Solid } from './solids';
import { stepLeap } from './steeds';
import { stepSwing } from './swing';
import type { Body, Landing, MoveCommand } from './types';

/** The world as the motor sees it. */
export interface MotorEnv {
  waterLevel: number;
  ground(x: number, z: number): number;
  surface(x: number, z: number, bodyY: number): number;
  /** `y` is the height of the feet: what is no higher than a step above them is not in the way. */
  resolve(x: number, z: number, radius: number, y?: number): { x: number; z: number; hit: boolean };
  /** Whether lily pads float here. A bare test world has none. */
  pads?: boolean;
  /** Whether a canoe lies on the water here. */
  boatAt?(x: number, z: number): boolean;
  /** Whether steep rock is held on to. */
  rocks?: boolean;
  /** What else this body cannot pass through: see solids.ts. */
  solids?(body: Body): readonly Solid[];
}

export const NO_MOVE: MoveCommand = { dirX: 0, dirZ: 0, sprint: false, jump: false, jumpHeld: false, speed: MOTOR.runSpeed };

export function createBody(x: number, y: number, z: number, yaw = 0): Body {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw, grounded: true, mode: 'foot', airTime: 0, jumpBuffer: 0, canoeId: null };
}

export function horizontalSpeed(body: Body): number {
  return Math.hypot(body.vx, body.vz);
}

/* ---------------------------- Horizontal --------------------------- */

function steer(body: Body, cmd: MoveCommand, topSpeed: number, accel: number, decel: number, dt: number): void {
  const magnitude = clamp(Math.hypot(cmd.dirX, cmd.dirZ), 0, 1);
  const targetX = magnitude > 0.01 ? (cmd.dirX / Math.max(magnitude, 1e-5)) * magnitude * topSpeed : 0;
  const targetZ = magnitude > 0.01 ? (cmd.dirZ / Math.max(magnitude, 1e-5)) * magnitude * topSpeed : 0;
  const dx = targetX - body.vx;
  const dz = targetZ - body.vz;
  const change = Math.hypot(dx, dz);
  if (change < 1e-6) return;
  const rate = magnitude > 0.01 ? accel : decel;
  const step = Math.min(change, rate * dt);
  body.vx += (dx / change) * step;
  body.vz += (dz / change) * step;
}

function face(body: Body, cmd: MoveCommand, rate: number, dt: number): void {
  if (Math.hypot(cmd.dirX, cmd.dirZ) < 0.05) return;
  if (cmd.facing !== undefined) {
    body.yaw = approachAngle(body.yaw, cmd.facing, rate * dt);
    return;
  }
  body.yaw = approachAngle(body.yaw, yawOf(cmd.dirX, cmd.dirZ), rate * dt);
}

const SLOPE_PROBE = 0.5;

/** A grounded body cannot climb a rise steeper than maxSlope, measured half a metre ahead. */
function blockedBySlope(body: Body, env: MotorEnv, mx: number, mz: number, length: number): boolean {
  if (!body.grounded) return false;
  const px = body.x + (mx / length) * SLOPE_PROBE;
  const pz = body.z + (mz / length) * SLOPE_PROBE;
  return env.surface(px, pz, body.y) - body.y > MOTOR.maxSlope * SLOPE_PROBE;
}

/** Tries a move, then each axis alone, so bodies slide along walls and steep banks. */
function slide(body: Body, env: MotorEnv, dx: number, dz: number): { x: number; z: number } {
  const tries: Array<[number, number]> = [[dx, dz], [dx, 0], [0, dz]];
  for (const [mx, mz] of tries) {
    const length = Math.hypot(mx, mz);
    if (length < 1e-6 || blockedBySlope(body, env, mx, mz, length)) continue;
    return env.resolve(body.x + mx, body.z + mz, MOTOR.radius, body.y);
  }
  return { x: body.x, z: body.z };
}

/* ------------------------------ Modes ------------------------------ */

function stepSwim(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  steer(body, cmd, MOTOR.swimSpeed, 6, 4, dt);
  face(body, cmd, 5, dt);
  const from = { x: body.x, z: body.z };
  const next = slide(body, env, body.vx * dt, body.vz * dt);
  body.x = next.x;
  body.z = next.z;
  stopAtSolids(body, from, cmd, env, dt);
  if (env.pads) skirtPads(body, env, dt);
  body.y = approach(body.y, env.waterLevel - MOTOR.swimSubmerge, 2.5 * dt);
  body.vy = 0;
  body.grounded = false;
  body.airTime = 0;
}

function tryJump(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  body.jumpBuffer = cmd.jump ? MOTOR.jumpBuffer : Math.max(0, body.jumpBuffer - dt);
  const canJump = body.grounded || body.airTime < MOTOR.coyoteTime;
  if (body.jumpBuffer > 0 && canJump && body.vy <= 0.01) {
    if (body.grounded && tryDive(body, cmd, env)) return;
    if (body.grounded && divesSoon(body, cmd, env)) {
      body.jumpBuffer = MOTOR.jumpBuffer;
      return;
    }
    body.vy = MOTOR.jumpSpeed;
    body.grounded = false;
    body.airTime = MOTOR.coyoteTime;
    body.jumpBuffer = 0;
  }
  if (!cmd.jumpHeld && body.vy > MOTOR.jumpCutSpeed) body.vy = MOTOR.jumpCutSpeed;
}

function stepFoot(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): Landing | null {
  const depth = Math.max(0, env.waterLevel - body.y);
  const drag = 1 - MOTOR.wadeDrag * clamp(depth / MOTOR.wadeDepth, 0, 1);
  const top = (cmd.sprint && depth < 0.3 ? MOTOR.sprintSpeed : cmd.speed) * drag;
  steer(body, cmd, top, body.grounded ? MOTOR.accel : MOTOR.airAccel, body.grounded ? MOTOR.decel : 1.5, dt);
  face(body, cmd, MOTOR.turnRate, dt);
  if (!body.grounded && cmd.jumpHeld && diveFromAir(body, env)) return stepDive(body, cmd, env, dt);
  tryJump(body, cmd, env, dt);
  if (body.dive) return stepDive(body, cmd, env, dt);

  const from = { x: body.x, z: body.z };
  const next = slide(body, env, body.vx * dt, body.vz * dt);
  body.x = next.x;
  body.z = next.z;
  stopAtSolids(body, from, cmd, env, dt);
  if (env.pads) skirtPads(body, env, dt);
  const floor = Math.max(env.surface(body.x, body.z, body.y), (env.pads ? padFloor(body, env.waterLevel) : null) ?? -Infinity);

  if (body.grounded && floor >= body.y - MOTOR.stepUp) {
    body.y = floor;
    body.vy = 0;
    body.airTime = 0;
    body.peak = floor;
    return null;
  }
  body.grounded = false;
  body.airTime += dt;
  body.vy -= MOTOR.gravity * dt;
  body.y += body.vy * dt;
  body.peak = Math.max(body.peak ?? body.y, body.y);
  if (body.y <= floor && body.vy <= 0) {
    const drop = body.peak - floor;
    body.y = floor;
    body.vy = 0;
    body.grounded = true;
    body.airTime = 0;
    body.peak = floor;
    return { drop, depth: Math.max(0, env.waterLevel - floor) };
  }
  return null;
}

/* ------------------------------ Entry ------------------------------ */

/** Whether the water here is too deep to stand in for a body at this height. */
export function shouldSwim(body: Body, env: MotorEnv): boolean {
  const floor = Math.max(env.surface(body.x, body.z, body.y), (env.pads ? padFloor(body, env.waterLevel) : null) ?? -Infinity);
  const depth = env.waterLevel - floor;
  return depth > MOTOR.wadeDepth && body.y <= env.waterLevel - MOTOR.wadeDepth + 0.25;
}

/** Advances one body by `dt` seconds. Returns how it landed, on the tick that it does. Whoever crosses the seam of the world comes in on its other side. */
export function stepMotor(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): Landing | null {
  const landing = move(body, cmd, env, dt);
  body.x = wrap(body.x);
  body.z = wrap(body.z);
  return landing;
}

function move(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): Landing | null {
  if (body.mode === 'canoe') {
    stepCanoe(body, cmd, env, dt);
    return null;
  }
  // However someone left their canoe, they no longer sit in it.
  if (body.boat) body.boat = null;
  if (body.mode === 'ride') {
    stepRide(body, cmd, env, dt);
    return null;
  }
  if (body.mode === 'climb') {
    if (body.climb?.tree === ON_ROCK) stepRock(body, cmd.climb, env, dt);
    else if (body.climb?.perch) stepPerch(body, cmd.climb, dt);
    else stepClimb(body, cmd.climb, env.waterLevel, dt);
    return null;
  }
  if (body.mode === 'swing') {
    stepSwing(body, cmd, env, dt);
    return null;
  }
  if (body.haul) {
    stepHaul(body, env, dt);
    return null;
  }
  if (body.dive) return stepDive(body, cmd, env, dt);
  if (body.leap) {
    stepLeap(body, dt);
    return null;
  }
  const falling = body.mode === 'foot' && !body.grounded;
  body.mode = shouldSwim(body, env) ? 'swim' : 'foot';
  if (body.mode === 'foot') {
    const stood = body.grounded;
    const landing = stepFoot(body, cmd, env, dt);
    if (env.rocks) catchBrow(body, env, stood);
    return landing;
  }
  const drop = (body.peak ?? body.y) - env.waterLevel;
  stepSwim(body, cmd, env, dt);
  body.peak = body.y;
  return falling && drop > 0 ? { drop, depth: env.waterLevel - env.ground(body.x, body.z) } : null;
}
