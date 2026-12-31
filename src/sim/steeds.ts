/* ================================================================== */
/*  Riding a tapir over land, and the giant eagle through the air. As  */
/*  with a dolphin (riding.ts), the body in mode 'ride' is the rider,  */
/*  and where the animal is follows from it. An eagle stands while its */
/*  rider's body is `grounded`. Nothing here asks the world's dice.    */
/* ================================================================== */

import { gap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { EAGLE, findSteed, TAPIR } from '../data/steeds';
import { mountKind } from './bonds';
import type { MotorEnv } from './controller';
import { buildingAt, getLayout, TRUNK_RADIUS, type Species } from './layout';
import { angleDelta, approach, clamp, distance, lerp, yawOf } from './math';
import { fitShare, newRide, sayOf, stepTemper, wantedTurn } from './temper';
import { groundHeight, surfaceHeight } from './terrain';
import type { Body, MoveCommand, Riding } from './types';
import { treesNear } from './woods';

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

type Spot = { x: number; z: number };

const seatOf = (ride: Riding): number => (mountKind(ride.mount) === 'eagle' ? EAGLE.seat : TAPIR.seat);

/** Gets onto an animal that is at `at`. The rider is drawn in to their seat over the first moments. */
export function takeSeat(body: Body, mount: string, trust: number, at: { x: number; y: number; z: number; yaw: number }): void {
  const ride = newRide(mount, trust, { x: gap(body.x - at.x), z: gap(body.z - at.z) }, 0);
  ride.speed = 0;
  ride.deep = clamp(at.y + seatOf(ride) - body.y, -2, 3);
  Object.assign(body, { mode: 'ride', ride, yaw: at.yaw, vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0, jumpBuffer: 0, canoeId: null, boat: null, haul: null, leap: null, dive: null });
}

/** How far a fit of temper has it over, or under, where it would be. */
function fling(ride: Riding): number {
  const share = fitShare(ride);
  if (mountKind(ride.mount) === 'tapir') return ride.fit === 'leap' ? TAPIR.buck * Math.abs(Math.sin(share * Math.PI * 2)) : 0;
  if (ride.fit === 'dive') return -EAGLE.dive * Math.sin(share * Math.PI) ** 1.5;
  return ride.fit === 'leap' ? EAGLE.rear * Math.sin(share * Math.PI) : 0;
}

/** Where the animal under a rider is, and how it lies. */
export function steedUnder(body: Body, ride: Riding): Mount {
  const step = 0.05;
  const rise = ride.fit === 'none' ? 0 : (fling({ ...ride, at: ride.at + step }) - fling({ ...ride, at: Math.max(0, ride.at - step) })) / (Math.min(step, ride.at) + step);
  const at = { x: body.x - ride.offX, y: body.y - seatOf(ride) + ride.deep, z: body.z - ride.offZ, yaw: body.yaw };
  if (mountKind(ride.mount) === 'eagle') {
    if (body.grounded) return { ...at, pitch: EAGLE.stoops, roll: 0 };
    return { ...at, pitch: clamp(-Math.atan2(body.vy + rise, Math.max(7, ride.speed)), -0.8, 0.8), roll: clamp(-ride.turn * 0.42, -0.75, 0.75) };
  }
  // It kicks up behind on the way down.
  const buck = ride.fit === 'leap' ? Math.sin(fitShare(ride) * Math.PI * 4) * 0.32 : 0;
  const [fx, fz] = [Math.sin(body.yaw) * 0.6, Math.cos(body.yaw) * 0.6];
  const slope = body.grounded ? Math.atan2(surfaceHeight(at.x + fx, at.z + fz, at.y, 0.6) - surfaceHeight(at.x - fx, at.z - fz, at.y, 0.6), 1.2) : 0;
  return { ...at, pitch: clamp(-slope, -0.6, 0.6) - buck, roll: clamp(-ride.turn * 0.05, -0.16, 0.16) };
}

/** Off to one side, onto the ground beside it, or into whatever air is under it. */
export function getOffSteed(body: Body, ride: Riding): void {
  const mount = steedUnder(body, ride);
  const eagle = mountKind(ride.mount) === 'eagle';
  const side = (ride.turn > 0 ? -1 : 1) * (eagle ? 1.1 : 0.8);
  const y = eagle ? (body.grounded ? mount.y - EAGLE.stands : mount.y - 0.6) : mount.y;
  // The press that got them off would otherwise make them jump, and come down on its back again.
  Object.assign(body, { mode: 'foot', ride: null, x: mount.x + Math.cos(body.yaw) * side, z: mount.z - Math.sin(body.yaw) * side, y, vx: body.vx * 0.35, vy: 0, vz: body.vz * 0.35, grounded: false, airTime: 1, jumpBuffer: 0, peak: y, spent: true });
}

/** How far the stick is pushed, and the turn it asks for. */
function rein(body: Body, cmd: MoveCommand, rate: number): { push: number; turn: number } {
  const push = Math.min(1, Math.hypot(cmd.dirX, cmd.dirZ));
  return { push, turn: push > 0.1 ? clamp(angleDelta(body.yaw, yawOf(cmd.dirX, cmd.dirZ)) * 3, -rate, rate) : 0 };
}

/** Puts the rider back over the animal, which is now at `to`. */
function carry(body: Body, ride: Riding, to: Spot, dt: number): void {
  const left = Math.exp(-dt * 7);
  ride.offX *= left;
  ride.offZ *= left;
  Object.assign(body, { x: to.x + ride.offX, z: to.z + ride.offZ, vx: Math.sin(body.yaw) * ride.speed, vz: Math.cos(body.yaw) * ride.speed });
}

/* ------------------------------ The tapir -------------------------- */

export function stepTapir(body: Body, ride: Riding, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  let y = body.y - TAPIR.seat + ride.deep - fling(ride);
  ride.deep = approach(ride.deep, 0, 2.4 * dt);
  stepTemper(body, ride, cmd, dt);
  const at = { x: body.x - ride.offX, z: body.z - ride.offZ };
  // Where the water is over its back it swims, whatever the bottom does.
  const footing = (x: number, z: number): number => Math.max(env.surface(x, z, y), env.waterLevel - TAPIR.floats);
  const swims = env.waterLevel - env.surface(at.x, at.z, y) > TAPIR.floats;

  const say = sayOf(ride.trust);
  const { push, turn } = rein(body, cmd, TAPIR.turnRate);
  const open = (yaw: number, ahead: number): boolean => {
    const [x, z] = [at.x + Math.sin(yaw) * ahead, at.z + Math.cos(yaw) * ahead];
    return footing(x, z) - y <= TAPIR.slope * ahead && !env.resolve(x, z, 0.5, y).hit;
  };
  // By itself it goes round what is in its way. A rider who steers it at a trunk stops at the trunk.
  const own = open(body.yaw, 2.2) ? 0.7 * Math.sin(ride.t * 0.9 + ride.count) : ([0.6, -0.6, 1.2, -1.2, 1.9, -1.9].find((off) => open(body.yaw + off, 2.2)) ?? 2.6) * 3;
  ride.turn = approach(ride.turn, wantedTurn(ride, turn, own, TAPIR.lurch), 14 * dt);
  body.yaw += ride.turn * dt;

  const asked = push > 0.1 ? push * (cmd.sprint ? TAPIR.fast : TAPIR.cruise) : 0;
  const wild = TAPIR.wildSpeed * (ride.fit === 'none' ? 1 : 1.25) * Math.min(1, ride.t / 0.8);
  ride.speed = approach(ride.speed, Math.min(lerp(wild, asked, say), swims ? TAPIR.swims : 99), TAPIR.accel * dt);

  const go = ride.speed * dt;
  const [dx, dz] = [Math.sin(body.yaw) * go, Math.cos(body.yaw) * go];
  let to: Spot = at;
  // The whole step, or what is left of it along a bank or a wall.
  for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]]) {
    const length = Math.hypot(mx, mz);
    if (length < 1e-5) continue;
    const [nx, nz] = [(mx / length) * 0.6, (mz / length) * 0.6];
    if (footing(at.x + nx, at.z + nz) - y > TAPIR.slope * 0.6) continue;
    to = env.resolve(at.x + mx, at.z + mz, 0.45, y);
    break;
  }
  const went = Math.hypot(gap(to.x - at.x), gap(to.z - at.z));
  if (go > 0 && went < go * 0.6) ride.speed = Math.max(went / dt, Math.min(ride.speed, 1));
  carry(body, ride, to, dt);

  const floor = footing(to.x, to.z);
  y = y > floor + 0.45 ? Math.max(floor, y - 8 * dt) : approach(y, floor, 7 * dt);
  body.y = y + fling(ride) + TAPIR.seat - ride.deep;
  Object.assign(body, { vy: 0, grounded: !swims, peak: body.y });
  if (!cmd.jump) ride.free = true;
  if (ride.grip <= 0 || (cmd.jump && ride.free)) getOffSteed(body, ride);
}

/* ------------------------------ The eagle -------------------------- */

/** How high the bare trunk of each kind goes before its boughs begin. Above that it can fly through. */
const STEMS: Partial<Record<Species, number>> = { canopy: 8.5, copaiba: 9.5, igapo_tree: 8, samauma: 17, great_samauma: 30, acai: 8, peach_palm: 8 };
/** Nothing flies into a house, or lands on one. */
const OVER_ROOFS = 10.5;

function roundTrees(x: number, z: number, y: number): Spot {
  const at = { x, z };
  for (const index of treesNear(x, z, 4)) {
    const tree = getLayout().trees[index];
    const stem = STEMS[tree.species];
    if (!stem || y > groundHeight(tree.x, tree.z) + stem * tree.scale) continue;
    const room = TRUNK_RADIUS[tree.species] * tree.scale + 0.8;
    const away = distance(at.x, at.z, tree.x, tree.z);
    if (away >= room || away < 1e-4) continue;
    at.x = tree.x + (gap(at.x - tree.x) / away) * room;
    at.z = tree.z + (gap(at.z - tree.z) / away) * room;
  }
  return at;
}

interface Floor {
  /** The lowest the middle of its body can be here. */
  y: number;
  /** It could stand here. */
  dry: boolean;
}

function floorAt(x: number, z: number, y: number, env: MotorEnv): Floor {
  const ground = env.surface(x, z, y - EAGLE.stands);
  if (buildingAt(x, z)) return { y: ground + OVER_ROOFS, dry: false };
  const wet = env.waterLevel - ground > 0.35;
  return wet ? { y: env.waterLevel + EAGLE.overWater, dry: false } : { y: ground + EAGLE.stands, dry: true };
}

/** Whether there is air to fly in at a place: over it, or between the trunks. */
export function flyTo(from: Spot, to: Spot, y: number, env: Pick<MotorEnv, 'resolve' | 'ground'>): Spot {
  const over = y - env.ground(to.x, to.z);
  if (buildingAt(to.x, to.z) && over < OVER_ROOFS - 0.5 && !buildingAt(from.x, from.z)) return from;
  const clear = roundTrees(to.x, to.z, y);
  return over < EAGLE.walls ? env.resolve(clear.x, clear.z, 0.7, y - EAGLE.stands) : clear;
}

export function stepEagle(body: Body, ride: Riding, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  let y = body.y - EAGLE.seat + ride.deep - fling(ride);
  ride.deep = approach(ride.deep, 0, 2.4 * dt);
  // Whoever has lost their hold clings on as it goes down, and is tipped off when it is low.
  const wasDowned = ride.grip <= 0;
  if (!wasDowned && !body.grounded) stepTemper(body, ride, cmd, dt);
  const downed = ride.grip <= 0;
  if (downed) Object.assign(ride, { grip: 0, fit: 'none', at: 0 });
  if (!cmd.jump) ride.free = true;

  const at = { x: body.x - ride.offX, z: body.z - ride.offZ };
  const say = downed ? 0 : sayOf(ride.trust);
  const { push, turn } = rein(body, cmd, EAGLE.turnRate);
  const up = cmd.jumpHeld && ride.free;

  if (body.grounded) {
    ride.turn = approach(ride.turn, turn, 8 * dt);
    body.yaw += ride.turn * dt;
    ride.speed = approach(ride.speed, push * EAGLE.walks * say, 5 * dt);
    const to = env.resolve(at.x + Math.sin(body.yaw) * ride.speed * dt, at.z + Math.cos(body.yaw) * ride.speed * dt, 0.7, y - EAGLE.stands);
    const there = floorAt(to.x, to.z, y + 0.5, env);
    const goes = there.dry && Math.abs(there.y - y) < 0.5;
    carry(body, ride, goes ? to : at, dt);
    y = approach(y, goes ? there.y : floorAt(at.x, at.z, y + 0.5, env).y, 4 * dt);
    if (up || downed || (say < 0.6 && ride.t > EAGLE.startled)) Object.assign(body, { grounded: false, vy: 4 });
    else body.vy = 0;
    // Nobody is hurt by sliding off one that stands.
    if (downed) return getOffSteed(body, ride);
  } else {
    const home = findSteed(ride.mount) ?? at;
    const astray = distance(at.x, at.z, home.x, home.z) > EAGLE.roams;
    const own = astray ? clamp(angleDelta(body.yaw, Math.atan2(gap(home.x - at.x), gap(home.z - at.z))), -0.9, 0.9) : 0.28 + 0.45 * Math.sin(ride.t * 0.6 + ride.count);
    ride.turn = approach(ride.turn, wantedTurn(ride, turn, own, EAGLE.lurch), 5 * dt);
    body.yaw += ride.turn * dt;

    const floor = floorAt(at.x, at.z, y, env);
    // Too near the ground to dive, it rears up instead.
    if (ride.fit === 'dive' && ride.at === 0 && y - floor.y < EAGLE.dive + 0.4) ride.fit = 'leap';
    const ahead = floorAt(at.x + Math.sin(body.yaw) * 7, at.z + Math.cos(body.yaw) * 7, y, env);
    const clear = Math.max(floor.y, ahead.y) + EAGLE.clears;
    const low = clamp((y - floor.y) / 5, 0, 1);
    const asked = push > 0.1 ? push * (cmd.sprint ? EAGLE.fast : EAGLE.cruise) : 0;
    const pace = downed ? (floor.dry || env.waterLevel > floor.y - EAGLE.overWater - 0.01 ? EAGLE.downed * low : EAGLE.downed) : lerp(EAGLE.wildSpeed, asked, say) * (cmd.sink ? lerp(1, 0.35 + 0.65 * low, say) : 1);
    ride.speed = approach(ride.speed, pace, EAGLE.accel * dt);

    const steered = up ? EAGLE.rises : cmd.sink && ride.fit === 'none' ? -EAGLE.sinks : clamp((clear - y) * 2.2, 0, EAGLE.rises);
    const wild = clamp((Math.max(floor.y, ahead.y) + EAGLE.wildHeight + 1.8 * Math.sin(ride.t * 0.7) - y) * 1.1, -4, 5.5);
    let want = downed ? -EAGLE.sinks * 0.8 : lerp(wild, steered, say);
    want = Math.min(want, (env.ground(at.x, at.z) + EAGLE.ceiling - y) * 1.2);
    // It settles rather than drops onto the ground.
    if (want < 0) want = Math.max(want, -(y - floor.y) * 1.7 - 0.7);
    body.vy = approach(body.vy, want, (want < 0 && body.vy < want ? 3 : 1) * EAGLE.lift * dt);

    const wanted = { x: at.x + Math.sin(body.yaw) * ride.speed * dt, z: at.z + Math.cos(body.yaw) * ride.speed * dt };
    const to = flyTo(at, wanted, y, env);
    const went = Math.hypot(gap(to.x - at.x), gap(to.z - at.z));
    if (went < ride.speed * dt * 0.5) ride.speed = Math.max(1.2, went / dt);
    carry(body, ride, to, dt);
    const under = floorAt(to.x, to.z, y, env);
    y += body.vy * dt;
    if (y < under.y) {
      y = approach(y, under.y, 9 * dt);
      body.vy = Math.max(0, body.vy);
    }
    const down = y <= under.y + 0.08;
    if (downed && y - under.y < 0.5) {
      Object.assign(body, { y: y + EAGLE.seat - ride.deep, grounded: under.dry });
      return getOffSteed(body, ride);
    }
    if (down && under.dry && cmd.sink && say > 0.5) {
      Object.assign(body, { grounded: true, vy: 0 });
      Object.assign(ride, { fit: 'none', at: 0 });
    }
  }
  body.y = y + fling(ride) + EAGLE.seat - ride.deep;
  body.peak = body.y;
}

/* ------------------------------ Leaping ---------------------------- */

/** Seconds until someone who jumps `up` metres a second is `drop` lower. */
export const fallTime = (up: number, drop: number): number => (up + Math.sqrt(Math.max(0, up * up + 2 * MOTOR.gravity * drop))) / MOTOR.gravity;

/** One tick of a leap that has been aimed. */
export function stepLeap(body: Body, dt: number): void {
  const { leap } = body;
  if (!leap || leap.done) return;
  body.vy -= MOTOR.gravity * dt;
  const left = Math.max(dt, fallTime(body.vy, Math.max(0, body.y - leap.y)));
  Object.assign(body, { vx: gap(leap.x - body.x) / left, vz: gap(leap.z - body.z) / left });
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.y += body.vy * dt;
  body.airTime += dt;
  if (body.y > leap.y || body.vy > 0) return;
  Object.assign(body, { x: leap.x, y: leap.y, z: leap.z });
  leap.done = true;
}
