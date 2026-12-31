/* ================================================================== */
/*  Holding on to a dolphin. The body in mode 'ride' is the rider, and */
/*  where the dolphin is follows from it, so the two never part. What  */
/*  the dolphin does next is worked out from the ride alone, with no   */
/*  dice of the world's: a guest foresees the same lurches as the host.*/
/* ================================================================== */

import { RIDE } from '../data/dolphins';
import { MOTOR } from '../data/rules';
import type { MotorEnv } from './controller';
import { angleDelta, approach, chance, clamp, lerp, smoothstep, yawOf } from './math';
import type { Body, MoveCommand, Riding } from './types';

/** How much of a say the rider has in where it goes, 0 to 1. */
export function sayOf(trust: number): number {
  return lerp(0.1, 1, smoothstep(0.12, 0.92, trust));
}

const between = ([wild, tame]: readonly [number, number], trust: number): number => lerp(wild, tame, trust);
const fitLength = (trust: number): number => between(RIDE.fit, trust);

/** Takes hold of a dolphin that is at `at`. The rider is drawn in to it over the first moments. */
export function takeFin(body: Body, dolphin: string, trust: number, at: { x: number; y: number; z: number; yaw: number }, off: { x: number; z: number }, level: number): void {
  const deep = clamp(level - RIDE.swimsAt - at.y, 0, 2);
  const ride: Riding = { dolphin, trust, grip: 1, t: 0, speed: 1.5, turn: 0, fit: 'none', at: 0, quiet: RIDE.quiet[0] + trust * 2, count: Math.floor(trust * 1000), deep, offX: off.x, offZ: off.z, free: false };
  Object.assign(body, { mode: 'ride', ride, yaw: at.yaw, vx: 0, vy: 0, vz: 0, grounded: false, airTime: 0, jumpBuffer: 0, canoeId: null, boat: null, haul: null });
}

/** How high it is over its ordinary place at the surface: under it in a dive, out of the water in a leap. */
function heightOf({ fit, at, trust, deep }: Riding): number {
  const share = clamp(at / fitLength(trust), 0, 1);
  if (fit === 'dive') return -deep - RIDE.dive * Math.sin(share * Math.PI) ** 1.5;
  if (fit === 'leap') return -deep + (share < 0.32 ? -0.6 * Math.sin((share / 0.32) * Math.PI) : RIDE.leap * Math.sin(((share - 0.32) / 0.68) * Math.PI));
  return -deep;
}

export interface Mount {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Nose down is positive. */
  pitch: number;
  /** Over to its right is positive. */
  roll: number;
}

/** Where the dolphin under a rider is, and how it lies. */
export function mountOf(body: Body, level: number): Mount | null {
  const { ride } = body;
  if (body.mode !== 'ride' || !ride) return null;
  const step = 0.05;
  const climb = ride.fit === 'none' ? 0 : (heightOf({ ...ride, at: ride.at + step }) - heightOf({ ...ride, at: Math.max(0, ride.at - step) })) / (ride.at < step ? step + ride.at : step * 2);
  return {
    x: body.x - ride.offX,
    y: level - RIDE.swimsAt + heightOf(ride),
    z: body.z - ride.offZ,
    yaw: body.yaw,
    pitch: -Math.atan2(climb, Math.max(2.5, ride.speed)),
    roll: clamp(-ride.turn * 0.24, -0.7, 0.7),
  };
}

/** Which way to push to stay on, as a turn from north like `yaw`. Null while there is nothing to hold against. */
export function pushFor(body: Body): number | null {
  const fit = body.ride?.fit ?? 'none';
  if (fit === 'none') return null;
  return body.yaw + (fit === 'left' ? Math.PI / 2 : fit === 'right' ? -Math.PI / 2 : Math.PI);
}

function nextFit(ride: Riding): Riding['fit'] {
  const dice = chance(ride.count * 7.31 + Number(ride.dolphin.slice(5)) * 3.7);
  if (dice < 0.37) return 'left';
  if (dice < 0.74) return 'right';
  return dice < 0.87 ? 'dive' : 'leap';
}

/** Fits of temper come and go until it is tame. */
function stepTemper(body: Body, ride: Riding, cmd: MoveCommand, dt: number): void {
  if (ride.fit === 'none') {
    ride.grip = Math.min(1, ride.grip + RIDE.recover * dt);
    if (ride.trust >= 1) return;
    ride.quiet -= dt;
    if (ride.quiet > 0) return;
    ride.count += 1;
    Object.assign(ride, { fit: nextFit(ride), at: 0 });
    return;
  }
  ride.at += dt;
  const push = pushFor(body) as number;
  const along = clamp(cmd.dirX * Math.sin(push) + cmd.dirZ * Math.cos(push), -1, 1);
  ride.grip -= between(RIDE.slip, ride.trust) * (along > 0 ? 1 - RIDE.lean * along : 1 - RIDE.against * along) * dt;
  if (ride.at < fitLength(ride.trust)) return;
  Object.assign(ride, { fit: 'none', at: 0, quiet: between(RIDE.quiet, ride.trust ** 1.3) * (0.75 + 0.5 * chance(ride.count * 3.17)) });
}

/** The way it goes: its own, the rider's, or some of each. It never runs aground. */
function stepWay(body: Body, ride: Riding, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const say = sayOf(ride.trust);
  const push = Math.min(1, Math.hypot(cmd.dirX, cmd.dirZ));
  const steered = push > 0.1 ? clamp(angleDelta(body.yaw, yawOf(cmd.dirX, cmd.dirZ)) * 2.4, -RIDE.turnRate, RIDE.turnRate) : 0;
  const own = 0.55 * Math.sin(ride.t * 0.8 + ride.count);
  const lurch = (ride.fit === 'left' ? 1 : ride.fit === 'right' ? -1 : 0) * RIDE.lurch * Math.sin(clamp(ride.at / fitLength(ride.trust), 0, 1) * Math.PI);
  let turn = steered * say + own * (1 - say) + lurch;

  const deepEnough = (yaw: number, ahead: number): boolean => env.waterLevel - env.ground(body.x + Math.sin(yaw) * ahead, body.z + Math.cos(yaw) * ahead) >= RIDE.depth;
  let slow = 1;
  if (!deepEnough(body.yaw, RIDE.ahead)) {
    const side = [0.6, -0.6, 1.2, -1.2, 1.9, -1.9].find((off) => deepEnough(body.yaw + off, RIDE.ahead)) ?? 2.6;
    turn = Math.sign(side) * 2.6;
    slow = 0.4;
  }
  ride.turn = approach(ride.turn, turn, 9 * dt);
  body.yaw += ride.turn * dt;
  const asked = push > 0.1 ? push * (cmd.sprint ? RIDE.fast : RIDE.cruise) : 0;
  const wild = RIDE.wildSpeed * (ride.fit === 'none' ? 1 : 1.2);
  ride.speed = approach(ride.speed, lerp(wild, asked, say) * slow, RIDE.accel * (slow < 1 ? 3 : 1) * dt);

  const [fx, fz] = [Math.sin(body.yaw), Math.cos(body.yaw)];
  const at = { x: body.x - ride.offX, z: body.z - ride.offZ };
  const next = env.resolve(at.x + fx * ride.speed * dt, at.z + fz * ride.speed * dt, 0.45);
  const [here, there] = [env.ground(at.x, at.z), env.ground(next.x, next.z)];
  // Into the shallows only if it is shallower still where it is.
  const goes = env.waterLevel - there >= RIDE.depth * 0.85 || there <= here;
  const to = goes ? next : at;
  if (!goes) ride.speed = Math.min(ride.speed, 0.6);
  Object.assign(body, { vx: fx * ride.speed, vz: fz * ride.speed });
  const left = Math.exp(-dt * 7);
  ride.offX *= left;
  ride.offZ *= left;
  body.x = to.x + ride.offX;
  body.z = to.z + ride.offZ;
}

/** Off its back, to one side of it, and into the water or down to it. */
export function letGoOfFin(body: Body, level: number): void {
  const { ride } = body;
  if (!ride) return;
  const high = heightOf(ride);
  const side = ride.turn > 0 ? -1 : 1;
  body.x += Math.cos(body.yaw) * 0.75 * side;
  body.z -= Math.sin(body.yaw) * 0.75 * side;
  body.y = level - MOTOR.swimSubmerge + high;
  body.vx *= 0.35;
  body.vz *= 0.35;
  // Thrown out of a leap, they come down like anyone else.
  if (high > 0.35) Object.assign(body, { mode: 'foot', vy: 1.2 });
  else Object.assign(body, { mode: 'swim', vy: 0 });
  Object.assign(body, { ride: null, grounded: false, airTime: 1, jumpBuffer: 0, peak: body.y });
}

/** One tick on a dolphin's back. The mode is no longer 'ride' once they are off it. */
export function stepRide(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const { ride } = body;
  if (!ride) {
    body.mode = 'swim';
    return;
  }
  ride.t += dt;
  ride.trust = Math.min(1, ride.trust + dt / RIDE.tameAfter);
  ride.deep = approach(ride.deep, 0, 1.6 * dt);
  stepTemper(body, ride, cmd, dt);
  stepWay(body, ride, cmd, env, dt);
  body.y = env.waterLevel - MOTOR.swimSubmerge + heightOf(ride);
  body.vy = 0;
  body.peak = body.y;
  // The press that took hold has to end before another can let go.
  if (!cmd.jump) ride.free = true;
  if (ride.grip <= 0 || (cmd.jump && ride.free)) letGoOfFin(body, env.waterLevel);
}
