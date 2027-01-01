/* ================================================================== */
/*  Diving in head first. Any jump that would come down in water deep  */
/*  enough for it becomes a dive: gather, fly, and glide under water   */
/*  to the surface, where swimming takes over. The way is worked out   */
/*  before the feet leave the ground, so the body can turn over at an  */
/*  even rate and go in along its own line. Numbers: DIVE in           */
/*  data/rules.ts. The view works out the limbs: view/divePose.ts.     */
/* ================================================================== */

import { gap } from '../data/planet';
import { DIVE, MOTOR } from '../data/rules';
import type { MotorEnv } from './controller';
import { approachAngle, clamp, lerp, smoothstep, yawOf } from './math';
import { padNear, padUnder, skirtPads } from './pads';
import type { Body, Dive, Landing, MoveCommand } from './types';

/* ----------------------------- The way in -------------------------- */

interface Flight {
  seconds: number;
  /** Vertical speed as the hands touch. */
  vy: number;
}

/** How long it takes until the hands of someone who dives from height `y` touch the water. */
function flightFrom(y: number, vy: number, speed: number, level: number): Flight | null {
  // Along the line of the body, the hands go in ahead of the hips by the length of the arms and back.
  let above = DIVE.reach * 0.85;
  let seconds = 0;
  let end = vy;
  for (let i = 0; i < 5; i += 1) {
    const inside = vy * vy + 2 * DIVE.gravity * (y + DIVE.hips - level - above);
    if (inside <= 0) return null;
    end = -Math.sqrt(inside);
    seconds = (vy - end) / DIVE.gravity;
    above = (DIVE.reach * -end) / Math.hypot(end, speed);
  }
  return { seconds, vy: end };
}

interface Start {
  x: number;
  y: number;
  z: number;
  vy: number;
}

/** How far down the hips can go on a dive along this line, or null where it would hit something or is too shallow. */
function roomFor(from: Start, yaw: number, speed: number, flight: Flight, env: MotorEnv): number | null {
  const level = env.waterLevel;
  const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)];
  const lands = speed * flight.seconds;
  // Through the air, everything must stay under the body, and nothing stand in its way.
  for (let i = 1; i <= 8; i += 1) {
    const t = (flight.seconds * i) / 8;
    const [x, z] = [from.x + dx * speed * t, from.z + dz * speed * t];
    const hips = from.y + DIVE.hips + from.vy * t - (DIVE.gravity * t * t) / 2;
    if (env.surface(x, z, hips) > hips - lerp(DIVE.hips, 0.4, Math.min(1, i / 4)) + 0.02) return null;
    // The hands go ahead, and are the first to come down.
    const lean = lerp(DIVE.lean, Math.atan2(speed, flight.vy), i / 8);
    const [hx, hz, hands] = [x + dx * DIVE.reach * Math.sin(lean), z + dz * DIVE.reach * Math.sin(lean), hips + DIVE.reach * Math.cos(lean)];
    if (i < 8 && env.surface(hx, hz, hips) > hands - 0.25) return null;
    if (env.resolve(x, z, MOTOR.radius * 0.8, hips - DIVE.hips).hit) return null;
  }
  const drop = Math.max(0, from.y - level);
  const need = Math.min(DIVE.deepest, DIVE.shallowest + DIVE.deeper * drop);
  let depth = Infinity;
  for (const ahead of [0.3, DIVE.reach * 0.7, 1.6, 2.4, 3.2]) {
    const [x, z] = [from.x + dx * (lands + ahead), from.z + dz * (lands + ahead)];
    depth = Math.min(depth, level - env.surface(x, z, level));
    if (depth < need) return null;
    if (env.resolve(x, z, MOTOR.radius, level - DIVE.lowest).hit) return null;
    if (ahead < 2 && ((env.pads && padNear(x, z, level, 0.45)) || env.boatAt?.(x, z))) return null;
  }
  return Math.min(DIVE.under + DIVE.deeper * drop, DIVE.lowest, depth - DIVE.offBottom);
}

/** Where someone who pushes off from here would go in. Tries the asked way first, then a little to each side, and a harder push if the water is further off. */
function findDive(from: Start, yaw: number, speeds: readonly number[], env: MotorEnv, turns: readonly number[] = [0, 0.3, -0.3]): { yaw: number; speed: number; flight: Flight; sinks: number } | null {
  for (const turn of turns) {
    for (const speed of speeds) {
      const flight = flightFrom(from.y, from.vy, speed, env.waterLevel);
      const sinks = flight && roomFor(from, yaw + turn, speed, flight, env);
      if (flight && sinks !== null) return { yaw: yaw + turn, speed, flight, sinks };
    }
  }
  return null;
}

/* ----------------------------- Setting off ------------------------- */

const push = (body: Body, by: number, yaw: number): { x: number; z: number } => ({ x: body.x + Math.sin(yaw) * by, z: body.z + Math.cos(yaw) * by });

function begin(body: Body, dive: Omit<Dive, 't' | 'x' | 'z'>): void {
  body.dive = { ...dive, t: 0, x: body.x, z: body.z };
  Object.assign(body, { jumpBuffer: 0, peak: body.y });
}

/** Turns a jump off something solid into a dive, if there is water to dive into. False leaves it an ordinary jump. */
export function tryDive(body: Body, cmd: MoveCommand, env: MotorEnv): boolean {
  if (env.waterLevel - body.y > DIVE.wades) return false;
  const asked = Math.hypot(cmd.dirX, cmd.dirZ) > 0.15;
  // A lily pad has water on every side: without a way to go, it is a hop on the pad.
  if (!asked && env.pads && padUnder(body, env.waterLevel)) return false;
  const pace = Math.hypot(body.vx, body.vz);
  const running = asked && pace > DIVE.runs;
  const yaw = asked ? yawOf(cmd.dirX, cmd.dirZ) : body.yaw;
  const own = clamp(pace, DIVE.speed[0], DIVE.speed[1]);
  const vy = running ? DIVE.up.run : DIVE.up.stand;
  // On the run it is one more step, if there is room for that. Standing, the feet stay where they are until the push.
  const carried = running ? pace * DIVE.gather.run : (own * DIVE.push) / 2;
  let step: number = running ? DIVE.gather.run : DIVE.gather.stand;
  let at = push(body, carried, yaw);
  if (running && Math.abs(env.surface(at.x, at.z, body.y) - body.y) > 0.25) [step, at] = [0.02, body];
  if (running && env.surface(at.x + Math.sin(yaw) * DIVE.edge, at.z + Math.cos(yaw) * DIVE.edge, body.y) > Math.max(env.waterLevel, body.y - 0.3)) return false;
  const found = findDive({ ...at, y: body.y, vy }, yaw, [own, ...DIVE.tries.filter((speed) => speed > own)], env);
  if (!found) return false;
  begin(body, { stage: 'gather', from: running ? 'run' : 'stand', seconds: step, yaw: found.yaw, speed: found.speed, y: body.y, vy, sinks: found.sinks });
  return true;
}

/** Whether someone who runs on like this for a moment comes to where they could dive. Then the jump they asked for waits for it. */
export function divesSoon(body: Body, cmd: MoveCommand, env: MotorEnv): boolean {
  if (Math.hypot(cmd.dirX, cmd.dirZ) < 0.15 || Math.hypot(body.vx, body.vz) < DIVE.runs) return false;
  return DIVE.runUp.some((t) => {
    const [x, z] = [body.x + body.vx * t, body.z + body.vz * t];
    return Math.abs(env.surface(x, z, body.y) - body.y) < 0.25 && tryDive({ ...body, x, z }, cmd, env);
  });
}

/** Someone already in the air, off a tree or a bird, who holds Jump: they turn over and go in head first. */
export function diveFromAir(body: Body, env: MotorEnv): boolean {
  const speed = Math.max(1.2, Math.hypot(body.vx, body.vz));
  const yaw = Math.hypot(body.vx, body.vz) > 0.5 ? yawOf(body.vx, body.vz) : body.yaw;
  // A hop along a pier stays one.
  if (body.y - Math.max(env.waterLevel, env.surface(body.x, body.z, body.y)) < 0.8) return false;
  const found = findDive({ x: body.x, y: body.y, z: body.z, vy: body.vy }, yaw, [speed], env, [0]);
  if (!found || found.flight.seconds < DIVE.time) return false;
  const { peak } = body;
  begin(body, { stage: 'fly', from: 'air', seconds: found.flight.seconds, yaw, speed, y: body.y, vy: body.vy, sinks: found.sinks });
  body.peak = Math.max(peak ?? body.y, body.y);
  return true;
}

/** Stands up in a canoe and dives over its side. `seat` is where they stand, `yaw` the way they go. */
export function diveFromBoat(body: Body, seat: { x: number; y: number; z: number }, yaw: number, env: MotorEnv): boolean {
  const speed = DIVE.speed[0];
  const at = push({ ...body, ...seat }, (speed * DIVE.push) / 2, yaw);
  const found = findDive({ ...at, y: seat.y, vy: DIVE.up.stand }, yaw, [speed], env);
  if (!found) return false;
  Object.assign(body, seat, { mode: 'foot', canoeId: null, boat: null, vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0 });
  begin(body, { stage: 'gather', from: 'boat', seconds: DIVE.gather.boat, yaw: found.yaw, speed, y: seat.y, vy: DIVE.up.stand, sinks: found.sinks });
  return true;
}

/* ------------------------------ On the way ------------------------- */

/** Seconds a dive takes to come up again. */
const glides = (dive: Pick<Dive, 'sinks'>): number => DIVE.glide + 0.3 * Math.max(0, dive.sinks - DIVE.under);

/** Height and vertical speed under water, `t` seconds after the hands touched. */
function underAt(dive: Dive, level: number, t: number): number {
  const lowest = level - DIVE.hips - dive.sinks;
  const slows = Math.max(0.05, (dive.y - lowest) / Math.max(0.5, -dive.vy));
  const sunk = dive.y + dive.vy * slows * (1 - Math.exp(-t / slows));
  const share = clamp((t / dive.seconds - 0.12) / 0.88, 0, 1);
  const rises = share * share * share * (share * (share * 6 - 15) + 10);
  return lerp(sunk, level - MOTOR.swimSubmerge, rises);
}

/** How fast someone goes forward under water. */
const wayAt = (dive: Dive, t: number, end: number): number => end + (dive.speed - end) * Math.exp(-t / DIVE.drag);

/** How far the line of the body leans from upright, in radians: past a right angle, the head is lower than the feet. */
export function diveLean(dive: Dive, level: number): number {
  if (dive.stage === 'gather') return 0;
  const line = (forward: number, up: number): number => Math.min(DIVE.steepest, Math.atan2(forward, up));
  if (dive.stage === 'under') {
    const h = 0.01;
    return line(wayAt(dive, dive.t, DIVE.after), (underAt(dive, level, dive.t + h) - underAt(dive, level, dive.t)) / h);
  }
  const first = dive.from === 'air' ? 0 : DIVE.lean;
  const s = clamp(dive.t / dive.seconds, 0, 1);
  // Nearly even, as a body turns in the air, and all but done when the hands touch.
  const turned = (s ** 3 - 2 * s * s + s) * 1.35 + (3 * s * s - 2 * s ** 3) + (s ** 3 - s * s) * 0.4;
  return lerp(first, line(dive.speed, dive.vy - DIVE.gravity * dive.seconds), turned);
}

/** How far the hips have moved since the push began, for someone who dives from a stand. The feet are still where they were. */
export function pushedOff(dive: Dive): number {
  const t = Math.max(0, dive.t - (dive.seconds - DIVE.push));
  return dive.from === 'run' ? 0 : (dive.speed * t * t) / (2 * DIVE.push);
}

function finish(body: Body): null {
  body.dive = null;
  body.jumpBuffer = 0;
  return null;
}

/** One tick of a dive. Says how they came down on the tick that they touch the water. */
export function stepDive(body: Body, cmd: MoveCommand, env: MotorEnv, dt: number): Landing | null {
  const { dive } = body;
  // Moved elsewhere by a scene or the dev panel.
  if (!dive || Math.hypot(gap(body.x - dive.x), gap(body.z - dive.z)) > 1.5) return finish(body);
  const level = env.waterLevel;
  const before = pushedOff(dive);
  dive.t += dt;
  let landing: Landing | null = null;
  const go = (length: number): void => {
    body.x += Math.sin(dive.yaw) * length;
    body.z += Math.cos(dive.yaw) * length;
  };
  const face = (speed: number): void => {
    Object.assign(body, { vx: Math.sin(dive.yaw) * speed, vz: Math.cos(dive.yaw) * speed });
  };

  if (dive.stage === 'gather') {
    body.yaw = approachAngle(body.yaw, dive.yaw, 9 * dt);
    if (dive.from === 'run') {
      go(dive.speed * dt);
      face(dive.speed);
    } else {
      go(pushedOff(dive) - before);
      face(0);
    }
    Object.assign(body, { mode: 'foot', grounded: true, vy: 0, y: dive.y, airTime: 0 });
    if (dive.t >= dive.seconds) {
      const flight = flightFrom(dive.y, dive.vy, dive.speed, level);
      if (!flight) return finish(body);
      Object.assign(dive, { stage: 'fly', t: dive.t - dive.seconds, seconds: flight.seconds });
      Object.assign(body, { y: dive.y + dive.vy * dive.t, vy: dive.vy, grounded: false });
    }
  } else if (dive.stage === 'fly') {
    body.yaw = approachAngle(body.yaw, dive.yaw, 6 * dt);
    go(dive.speed * dt);
    face(dive.speed);
    const t = Math.min(dive.t, dive.seconds);
    body.y = dive.y + dive.vy * t - (DIVE.gravity * t * t) / 2;
    Object.assign(body, { mode: 'foot', grounded: false, vy: dive.vy - DIVE.gravity * t, airTime: body.airTime + dt, peak: Math.max(body.peak ?? body.y, body.y) });
    if (dive.t >= dive.seconds) {
      landing = { drop: (body.peak ?? body.y) - level, depth: level - env.ground(body.x, body.z) };
      Object.assign(dive, { stage: 'under', t: dive.t - dive.seconds, y: body.y, vy: body.vy });
      dive.seconds = glides(dive);
      Object.assign(body, { mode: 'swim', peak: level, y: underAt(dive, level, dive.t) });
    }
  } else {
    const asks = Math.hypot(cmd.dirX, cmd.dirZ) > 0.15;
    // Once the first rush is over they can turn as they glide.
    if (asks) dive.yaw = approachAngle(dive.yaw, yawOf(cmd.dirX, cmd.dirZ), 2.2 * smoothstep(0.2, 0.6, dive.t / dive.seconds) * dt);
    body.yaw = approachAngle(body.yaw, dive.yaw, 6 * dt);
    const speed = wayAt(dive, dive.t, asks ? MOTOR.swimSpeed : DIVE.after);
    const [x, z] = [body.x + Math.sin(dive.yaw) * speed * dt, body.z + Math.cos(dive.yaw) * speed * dt];
    // They stop short of the shallows, where they would have to stand.
    const open = level - env.surface(x, z, level) > MOTOR.wadeDepth + 0.15;
    if (open) {
      const free = env.resolve(x, z, MOTOR.radius, body.y);
      Object.assign(body, { x: free.x, z: free.z });
    }
    face(open ? speed : 0);
    if (env.pads) skirtPads(body, env, dt);
    const y = dive.t >= dive.seconds ? level - MOTOR.swimSubmerge : underAt(dive, level, dive.t);
    body.y = Math.max(y, Math.min(level - MOTOR.swimSubmerge, env.ground(body.x, body.z) + DIVE.offBottom * 0.6 - DIVE.hips));
    Object.assign(body, { mode: 'swim', grounded: false, vy: 0, airTime: 0, peak: body.y });
    if (dive.t >= dive.seconds) return finish(body);
  }
  dive.x = body.x;
  dive.z = body.z;
  return landing;
}
