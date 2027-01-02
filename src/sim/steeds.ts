/* ================================================================== */
/*  Riding a tapir over land, and the giant eagle through the air. As  */
/*  with a dolphin (riding.ts), the body in mode 'ride' is the rider,  */
/*  and where the animal is follows from it. An eagle stands while its */
/*  rider's body is `grounded`. Nothing here asks the world's dice.    */
/* ================================================================== */

import { gap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { TALONS, WINGS, type Wings } from '../data/flight';
import { EAGLE, findSteed, TAPIR } from '../data/steeds';
import { mountKind } from './bonds';
import type { MotorEnv } from './controller';
import { bankOf, fly, onward, slowest, turnLimit, turnToward } from './flight';
import { buildingAt, getLayout, TRUNK_RADIUS, type Species } from './layout';
import { angleDelta, approach, clamp, distance, lerp, smoothstep, yawOf } from './math';
import { fitShare, newRide, sayOf, stepTemper, wantedTurn } from './temper';
import { keepOut } from './solids';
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

/** Nose down is positive. Along the way it goes, and the slower it is the more it has to lean back on the air. */
export function liesAt(wings: Wings, speed: number, vy: number): number {
  const slow = slowest(wings);
  const back = 0.05 + 0.22 * smoothstep(slow * 1.35, slow * 0.95, speed) + 0.5 * smoothstep(slow * 0.9, wings.lands + 0.5, speed);
  return clamp(-Math.atan2(vy, Math.max(4, speed)) - back, -0.95, 0.85);
}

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
    return { ...at, pitch: liesAt(WINGS.eagle, ride.speed, body.vy + rise), roll: -bankOf(ride.speed, ride.turn) };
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
    const solids = env.solids?.(body);
    if (solids?.length) to = keepOut(solids, at, to, 0.45, y, dt);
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
    if (!stem) continue;
    const room = TRUNK_RADIUS[tree.species] * tree.scale + 0.8;
    const away = distance(at.x, at.z, tree.x, tree.z);
    if (away >= room || away < 1e-4 || y > groundHeight(tree.x, tree.z) + stem * tree.scale) continue;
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

/** The highest thing it would have to be over in the next few seconds. */
function highestAhead(at: Spot, yaw: number, speed: number, y: number, env: MotorEnv): number {
  let top = -Infinity;
  for (const seconds of [0.5, 1, 1.6, 2.3]) top = Math.max(top, floorAt(at.x + Math.sin(yaw) * speed * seconds, at.z + Math.cos(yaw) * speed * seconds, y, env).y);
  return top;
}

/** Whether there is dry, open ground for it to run out on. */
function canLand(at: Spot, yaw: number, speed: number, env: MotorEnv): boolean {
  return [0, speed * 0.5, speed].every((ahead) => floorAt(at.x + Math.sin(yaw) * ahead, at.z + Math.cos(yaw) * ahead, 99, env).dry);
}

/** A place as metres ahead of something and metres to its left. */
export function inFront(at: Spot, yaw: number, to: Spot): [ahead: number, aside: number] {
  const [dx, dz] = [gap(to.x - at.x), gap(to.z - at.z)];
  return [dx * Math.sin(yaw) + dz * Math.cos(yaw), dx * Math.cos(yaw) - dz * Math.sin(yaw)];
}

const WAYS = [0.35, -0.35, 0.75, -0.75, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3];

/** Which way to bank to miss what is in front: 1 left, -1 right, 0 when the way is open. It keeps to the side it is turning to already. */
export function openWay(at: Spot, yaw: number, turning: number, speed: number, y: number, env: Pick<MotorEnv, 'resolve' | 'ground'>): number {
  const open = (off: number): boolean => [0.35, 0.7, 1.1].every((seconds) => {
    const to = { x: at.x + Math.sin(yaw + off) * speed * seconds, z: at.z + Math.cos(yaw + off) * speed * seconds };
    const got = flyTo(at, to, y, env);
    return Math.hypot(gap(got.x - to.x), gap(got.z - to.z)) < 0.25;
  });
  if (open(0)) return 0;
  const side = turning < 0 ? -1 : 1;
  return Math.sign((WAYS.find((off) => open(off * side)) ?? 1) * side);
}

/** One step forward. Brushing past something, it is turned along it and keeps its speed: a bird does not stop in the air. */
export function press(at: Spot, bird: { yaw: number }, go: number, y: number, env: Pick<MotorEnv, 'resolve' | 'ground'>): Spot & { stuck: boolean } {
  for (const off of [0, 0.25, -0.25, 0.55, -0.55, 0.95, -0.95, 1.4, -1.4, 2, -2, 2.7, -2.7]) {
    const yaw = bird.yaw + off;
    const to = flyTo(at, { x: at.x + Math.sin(yaw) * go, z: at.z + Math.cos(yaw) * go }, y, env);
    const went = gap(to.x - at.x) * Math.sin(yaw) + gap(to.z - at.z) * Math.cos(yaw);
    if (went < go * 0.8) continue;
    bird.yaw += off * 0.35;
    return { ...to, stuck: false };
  }
  return { ...at, stuck: true };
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
    if (up || downed || (say < 0.6 && ride.t > EAGLE.startled)) {
      // A leap off its legs, already going forward.
      Object.assign(body, { grounded: false, vy: EAGLE.leaps });
      ride.speed = Math.max(ride.speed, WINGS.eagle.lands);
    }
    else body.vy = 0;
    // Nobody is hurt by sliding off one that stands.
    if (downed) return getOffSteed(body, ride);
  } else {
    const stoop = downed ? null : cmd.stoop ?? null;
    const load = downed ? 1 : cmd.load ?? 1;
    const wings = WINGS.eagle;
    const flight = { speed: ride.speed, vy: body.vy, turn: ride.turn };
    const home = findSteed(ride.mount) ?? at;
    const astray = distance(at.x, at.z, home.x, home.z) > EAGLE.roams;
    const own = astray ? clamp(angleDelta(body.yaw, Math.atan2(gap(home.x - at.x), gap(home.z - at.z))), -0.9, 0.9) : 0.28 + 0.45 * Math.sin(ride.t * 0.6 + ride.count);

    const floor = floorAt(at.x, at.z, y, env);
    // Too near the ground to dive, it rears up instead.
    if (ride.fit === 'dive' && ride.at === 0 && y - floor.y < EAGLE.dive + 0.4) ride.fit = 'leap';
    // What hangs from its feet has to clear the ground too.
    const clears = EAGLE.clears + (cmd.hangs ?? 0);
    const risesTo = Math.max(floor.y, highestAhead(at, body.yaw, ride.speed, y, env)) + clears;
    const comesDown = downed || (Boolean(cmd.sink) && ride.fit === 'none' && !up && !stoop && say > 0.5);
    const high = y - floor.y;
    const perches = comesDown && high < EAGLE.flares && canLand(at, body.yaw, ride.speed, env);

    let turns = wantedTurn(ride, turn, own, EAGLE.lurch);
    let lined = false;
    let speed = lerp(EAGLE.wildSpeed, push > 0.1 && cmd.sprint ? EAGLE.fast : EAGLE.cruise, say);
    const steered = up ? 99 : comesDown ? -99 : clamp((risesTo - y) * 1.6, 0, 99);
    const wild = clamp((risesTo - clears + EAGLE.wildHeight + 1.8 * Math.sin(ride.t * 0.7) - y) * 1.1, -4, 5.5);
    // Left to itself a bird that waits does not stop. It goes round in a wide circle.
    if (push <= 0.1 && !comesDown && say > 0.5 && ride.fit === 'none') turns = ride.turn < -0.05 ? -EAGLE.circles : EAGLE.circles;
    let climb = downed ? -99 : lerp(clamp(wild, -4, 9), clamp(steered, -18, 9), say);
    if (comesDown) {
      // Down as steeply as it can pull out of, and then along the ground.
      climb = Math.max(climb, -Math.sqrt(2 * 7 * Math.max(0, high)) * 0.9 - 0.5);
      speed = high > EAGLE.flares ? EAGLE.swoops : EAGLE.cruise;
    }
    if (perches) {
      speed = lerp(wings.lands, slowest(wings), clamp((high - 0.4) / (EAGLE.flares - 1), 0, 1));
      climb = Math.max(-high * 0.95 - 0.5, -5);
    }
    if (stoop) {
      const [ahead, aside] = inFront(at, body.yaw, stoop);
      const away = Math.max(0.01, Math.hypot(ahead, aside));
      const over = y - stoop.y;
      turns = turnToward(ahead, aside, ride.speed, turnLimit(wings, ride.speed, load));
      lined = Math.abs(Math.atan2(aside, ahead)) < TALONS.lined && over < away * TALONS.steep + 1.5;
      if (lined) {
        speed = Math.min(TALONS.stoops, Math.sqrt(TALONS.strikes ** 2 + 2 * 4.5 * away));
        const seconds = Math.max(0.25, away / Math.max(4, onward(flight)) - 0.35);
        climb = clamp(-over / seconds, -Math.sqrt(2 * TALONS.pulls * Math.max(0, over)) - 0.2, 5);
      } else {
        // Not in front of it, or too steep a way down: it goes round for another run at it.
        speed = EAGLE.cruise;
        climb = Math.max(clamp((stoop.y + TALONS.rounds - y) * 0.9, -6, 4), steered);
      }
    }
    if (cmd.heaves && !downed) climb = Math.max(climb, 5);
    climb = Math.min(climb, (env.ground(at.x, at.z) + EAGLE.ceiling - y) * 1.2);

    // It will not fly into a trunk or a wall, whoever asks for it.
    const closing = stoop && lined && distance(at.x, at.z, stoop.x, stoop.z) < 9;
    const way = closing ? 0 : openWay(at, body.yaw, turns, ride.speed, y, env);
    if (way !== 0) turns = way * 9;
    fly(flight, wings, { turn: turns, climb, speed, perches }, load, dt);
    if (stoop && lined) flight.vy = approach(body.vy, clamp(climb, -flight.speed * 0.72, 6), (climb > body.vy ? TALONS.pulls : 10) * dt);
    Object.assign(ride, { speed: flight.speed, turn: flight.turn });
    body.vy = flight.vy;
    body.yaw += ride.turn * dt;

    const moved = press(at, body, onward(flight) * dt, y, env);
    carry(body, ride, moved, dt);
    Object.assign(body, { vx: Math.sin(body.yaw) * onward(flight), vz: Math.cos(body.yaw) * onward(flight) });
    const under = floorAt(moved.x, moved.z, y, env);
    y += body.vy * dt;
    // Hemmed in on every side, the way out is up.
    if (moved.stuck) y += 6 * dt;
    if (y < under.y) {
      y = approach(y, under.y, 9 * dt);
      body.vy = Math.max(0, body.vy);
    }
    if (downed && y - under.y < 0.5) {
      Object.assign(body, { y: y + EAGLE.seat - ride.deep, grounded: under.dry });
      return getOffSteed(body, ride);
    }
    if (y <= under.y + 0.08 && under.dry && perches && say > 0.5) {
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
