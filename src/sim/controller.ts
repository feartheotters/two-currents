/* ================================================================== */
/*  Character motor. One function moves any body, player or NPC:       */
/*  acceleration and braking, turning, jump with coyote time and       */
/*  buffering, slopes and steps, wading, swimming, and paddling.       */
/*  It reads a MoveCommand, never raw input.                           */
/* ================================================================== */

import { WORLD_HALF } from '../data/places';
import { MOTOR } from '../data/rules';
import { stepClimb } from './climb';
import { approach, approachAngle, clamp, yawOf } from './math';
import type { Body, Landing, MoveCommand } from './types';

/** The world as the motor sees it. */
export interface MotorEnv {
  waterLevel: number;
  ground(x: number, z: number): number;
  surface(x: number, z: number, bodyY: number): number;
  resolve(x: number, z: number, radius: number): { x: number; z: number; hit: boolean };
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
  const gap = Math.hypot(dx, dz);
  if (gap < 1e-6) return;
  const rate = magnitude > 0.01 ? accel : decel;
  const step = Math.min(gap, rate * dt);
  body.vx += (dx / gap) * step;
  body.vz += (dz / gap) * step;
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
    const nx = clamp(body.x + mx, -WORLD_HALF + 3, WORLD_HALF - 3);
    const nz = clamp(body.z + mz, -WORLD_HALF + 3, WORLD_HALF - 3);
    return env.resolve(nx, nz, MOTOR.radius);
  }
  return { x: body.x, z: body.z };
}

/* ------------------------------ Modes ------------------------------ */

function stepCanoe(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  steer(body, cmd, MOTOR.canoeSpeed * (cmd.boost ?? 1), MOTOR.canoeAccel, MOTOR.canoeAccel * 0.6, dt);
  face(body, cmd, MOTOR.canoeTurnRate, dt);
  const nx = clamp(body.x + body.vx * dt, -WORLD_HALF + 3, WORLD_HALF - 3);
  const nz = clamp(body.z + body.vz * dt, -WORLD_HALF + 3, WORLD_HALF - 3);
  const afloat = env.waterLevel - env.ground(nx, nz) >= MOTOR.canoeDraft;
  const pushed = env.resolve(nx, nz, 0.9);
  if (afloat && !pushed.hit) {
    body.x = nx;
    body.z = nz;
  } else {
    body.vx = 0;
    body.vz = 0;
  }
  body.y = env.waterLevel + 0.08;
  body.vy = 0;
  body.grounded = true;
}

function stepSwim(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  steer(body, cmd, MOTOR.swimSpeed, 6, 4, dt);
  face(body, cmd, 5, dt);
  const next = slide(body, env, body.vx * dt, body.vz * dt);
  body.x = next.x;
  body.z = next.z;
  body.y = approach(body.y, env.waterLevel - MOTOR.swimSubmerge, 2.5 * dt);
  body.vy = 0;
  body.grounded = false;
  body.airTime = 0;
}

function tryJump(body: Body, cmd: MoveCommand, dt: number): void {
  body.jumpBuffer = cmd.jump ? MOTOR.jumpBuffer : Math.max(0, body.jumpBuffer - dt);
  const canJump = body.grounded || body.airTime < MOTOR.coyoteTime;
  if (body.jumpBuffer > 0 && canJump && body.vy <= 0.01) {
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
  tryJump(body, cmd, dt);

  const next = slide(body, env, body.vx * dt, body.vz * dt);
  body.x = next.x;
  body.z = next.z;
  const floor = env.surface(body.x, body.z, body.y);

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
  const floor = env.surface(body.x, body.z, body.y);
  const depth = env.waterLevel - floor;
  return depth > MOTOR.wadeDepth && body.y <= env.waterLevel - MOTOR.wadeDepth + 0.25;
}

/** Advances one body by `dt` seconds. Returns how it landed, on the tick that it does. */
export function stepMotor(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): Landing | null {
  if (body.mode === 'canoe') {
    stepCanoe(body, cmd, env, dt);
    return null;
  }
  if (body.mode === 'climb') {
    stepClimb(body, cmd.climb, env.waterLevel, dt);
    return null;
  }
  const falling = body.mode === 'foot' && !body.grounded;
  body.mode = shouldSwim(body, env) ? 'swim' : 'foot';
  if (body.mode === 'foot') return stepFoot(body, cmd, env, dt);
  const drop = (body.peak ?? body.y) - env.waterLevel;
  stepSwim(body, cmd, env, dt);
  body.peak = body.y;
  return falling && drop > 0 ? { drop, depth: env.waterLevel - env.ground(body.x, body.z) } : null;
}
