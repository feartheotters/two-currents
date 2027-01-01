/* ================================================================== */
/*  Holding on to a dolphin. The body in mode 'ride' is the rider, and */
/*  where the dolphin is follows from it, so the two never part. What  */
/*  the dolphin does next is worked out from the ride alone. Tapirs    */
/*  and the eagle are in steeds.ts, and fits of temper in temper.ts.   */
/* ================================================================== */

import { RIDE } from '../data/dolphins';
import { MOTOR } from '../data/rules';
import { mountKind } from './bonds';
import type { MotorEnv } from './controller';
import { angleDelta, approach, clamp, lerp, yawOf } from './math';
import { getOffSteed, steedUnder, stepEagle, stepTapir, type Mount } from './steeds';
import { fitShare, newRide, sayOf, stepTemper, temperOf, wantedTurn } from './temper';
import type { Body, MoveCommand, Riding } from './types';

export type { Mount } from './steeds';
export { pushFor, sayOf } from './temper';

/** Takes hold of a dolphin that is at `at`. The rider is drawn in to it over the first moments. */
export function takeFin(body: Body, mount: string, trust: number, at: { x: number; y: number; z: number; yaw: number }, off: { x: number; z: number }, level: number): void {
  const deep = clamp(level - RIDE.swimsAt - at.y, 0, 2);
  const ride = newRide(mount, trust, off, deep);
  Object.assign(body, { mode: 'ride', ride, yaw: at.yaw, vx: 0, vy: 0, vz: 0, grounded: false, airTime: 0, jumpBuffer: 0, canoeId: null, boat: null, haul: null, dive: null });
}

/** How high it is over its ordinary place at the surface: under it in a dive, out of the water in a leap. */
function heightOf(ride: Riding): number {
  const { fit, deep } = ride;
  const share = fitShare(ride);
  if (fit === 'dive') return -deep - RIDE.dive * Math.sin(share * Math.PI) ** 1.5;
  if (fit === 'leap') return -deep + (share < 0.32 ? -0.6 * Math.sin((share / 0.32) * Math.PI) : RIDE.leap * Math.sin(((share - 0.32) / 0.68) * Math.PI));
  return -deep;
}

/** Where the animal under a rider is, and how it lies. */
export function mountOf(body: Body, level: number): Mount | null {
  const { ride } = body;
  if (body.mode !== 'ride' || !ride) return null;
  if (mountKind(ride.mount) !== 'boto') return steedUnder(body, ride);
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

/** The way it goes: its own, the rider's, or some of each. It never runs aground. */
function stepWay(body: Body, ride: Riding, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const say = sayOf(ride.trust);
  const push = Math.min(1, Math.hypot(cmd.dirX, cmd.dirZ));
  const steered = push > 0.1 ? clamp(angleDelta(body.yaw, yawOf(cmd.dirX, cmd.dirZ)) * 2.4, -RIDE.turnRate, RIDE.turnRate) : 0;
  let turn = wantedTurn(ride, steered, 0.55 * Math.sin(ride.t * 0.8 + ride.count), RIDE.lurch);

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
  const next = env.resolve(at.x + fx * ride.speed * dt, at.z + fz * ride.speed * dt, 0.45, env.waterLevel - 0.6);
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

/** Off its back, to one side of it, and into the water, down to it, or onto the ground. */
export function letGoOfMount(body: Body, level: number): void {
  const { ride } = body;
  if (!ride) return;
  if (mountKind(ride.mount) !== 'boto') return getOffSteed(body, ride);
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
  Object.assign(body, { ride: null, grounded: false, airTime: 1, jumpBuffer: 0, peak: body.y, spent: true });
}

/** One tick on an animal's back. The mode is no longer 'ride' once they are off it. */
export function stepRide(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const { ride } = body;
  if (!ride) {
    body.mode = 'swim';
    return;
  }
  ride.t += dt;
  ride.trust = Math.min(1, ride.trust + dt / temperOf(ride).tameAfter);
  const kind = mountKind(ride.mount);
  if (kind === 'tapir') return stepTapir(body, ride, cmd, env, dt);
  if (kind === 'eagle') return stepEagle(body, ride, cmd, env, dt);
  ride.deep = approach(ride.deep, 0, 1.6 * dt);
  stepTemper(body, ride, cmd, dt);
  stepWay(body, ride, cmd, env, dt);
  body.y = env.waterLevel - MOTOR.swimSubmerge + heightOf(ride);
  body.vy = 0;
  body.peak = body.y;
  // The press that took hold has to end before another can let go.
  if (!cmd.jump) ride.free = true;
  if (ride.grip <= 0 || (cmd.jump && ride.free)) letGoOfMount(body, env.waterLevel);
}
