/* ================================================================== */
/*  Climbing rock: boulders, and cliffs of bare stone. Unlike a trunk, */
/*  rock has any shape, so the climber feels for it: the nearest face, */
/*  and which way it lies. The body keeps a little way off the face    */
/*  and tips to lie along it. Where it is gentle enough they stand up. */
/*  Only the motor and the world call this. Numbers: data/trunks.ts.   */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { ROCK } from '../data/trunks';
import { boulderGap, bouldersNear, boulderTop } from './boulders';
import { leapClear, letGo, ON_ROCK } from './climb';
import type { MotorEnv } from './controller';
import { angleDelta, approach, approachAngle, clamp } from './math';
import { bareRock, groundHeight } from './terrain';
import type { Body, Climb, MoveCommand } from './types';

interface Point {
  x: number;
  y: number;
  z: number;
}

/* ------------------------------ The face --------------------------- */

export interface Face {
  /** Metres from the point to the face. Less than nothing inside it. */
  gap: number;
  /** Straight out of the face. */
  nx: number;
  ny: number;
  nz: number;
  /** A boulder or bare stone. Otherwise it is earth. */
  rock: boolean;
}

/** How far apart the points are from which the lie of a face is read. */
const FEEL = 0.09;

const standingHeight = (x: number, z: number): number => Math.max(groundHeight(x, z), boulderTop(x, z) ?? -Infinity);

/** The nearest face to a point: of a boulder, or of the ground. */
export function faceAt(x: number, y: number, z: number): Face {
  const h = groundHeight(x, z);
  const [dx, dz] = [groundHeight(x + FEEL, z) - groundHeight(x - FEEL, z), groundHeight(x, z + FEEL) - groundHeight(x, z - FEEL)].map((rise) => rise / (2 * FEEL));
  const long = Math.hypot(dx, 1, dz);
  let best: Face = { gap: (y - h) / long, nx: -dx / long, ny: 1 / long, nz: -dz / long, rock: false };
  let bare = true;
  for (const stone of bouldersNear(x, z, 2)) {
    const here = boulderGap(stone, x, y, z);
    if (here / 1.6 > best.gap) continue;
    const [gx, gy, gz] = [boulderGap(stone, x + FEEL, y, z) - boulderGap(stone, x - FEEL, y, z), boulderGap(stone, x, y + FEEL, z) - boulderGap(stone, x, y - FEEL, z), boulderGap(stone, x, y, z + FEEL) - boulderGap(stone, x, y, z - FEEL)].map((rise) => rise / (2 * FEEL));
    const steep = Math.hypot(gx, gy, gz) || 1;
    if (here / steep > best.gap) continue;
    best = { gap: here / steep, nx: gx / steep, ny: gy / steep, nz: gz / steep, rock: true };
    bare = false;
  }
  if (bare) best.rock = bareRock(x, z) > 0.5;
  return best;
}

/** Up along the body of someone who leans this far in to a face that looks out along `angle`. */
function along(angle: number, lean: number): Point {
  return { x: -Math.cos(angle) * Math.sin(lean), y: Math.cos(lean), z: -Math.sin(angle) * Math.sin(lean) };
}

const step = (from: Point, way: Point, far: number): Point => ({ x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far });

/** The lie of the face over the length of a body, so that a climber does not jerk at every bump. */
function lieAt(feet: Point, up: Point): Face {
  const faces = [0.45, 0.9, 1.4].map((far) => {
    const at = step(feet, up, far);
    return faceAt(at.x, at.y, at.z);
  });
  const sum = (key: 'nx' | 'ny' | 'nz'): number => faces[0][key] * 0.7 + faces[1][key] + faces[2][key];
  const long = Math.hypot(sum('nx'), sum('ny'), sum('nz')) || 1;
  return { gap: faces[1].gap, nx: sum('nx') / long, ny: sum('ny') / long, nz: sum('nz') / long, rock: faces.some(({ rock }) => rock) };
}

const leanOf = ({ ny }: Face): number => clamp(Math.asin(clamp(ny, -1, 1)), ROCK.leansBack, ROCK.leansIn);

/* ------------------------------ Taking hold ------------------------ */

function takeRock(body: Body, face: Face): void {
  const climb: Climb = { tree: ON_ROCK, angle: Math.atan2(face.nz, face.nx), height: Math.max(0, body.y - groundHeight(body.x, body.z)), ready: false, sliding: false, lean: 0 };
  body.mode = 'climb';
  body.climb = climb;
  Object.assign(body, { vx: 0, vy: 0, vz: 0, grounded: false, airTime: 0, jumpBuffer: 0 });
}

/** The face someone is heading into, if it is rock, steep, and higher than they could step up. */
export function rockAhead(body: Body, dirX: number, dirZ: number, reach: number = ROCK.grab): (Face & Point) | null {
  const length = Math.hypot(dirX, dirZ);
  if (length < 0.2) return null;
  const [hx, hz] = [dirX / length, dirZ / length];
  // Most of the time there is no rock for a long way round.
  if (bouldersNear(body.x, body.z, reach).length === 0 && bareRock(body.x + hx * reach, body.z + hz * reach) <= 0.5) return null;
  for (const high of [1, 0.6]) {
    for (let far = 0; far <= reach; far += 0.12) {
      const at = { x: body.x + hx * far, y: body.y + high, z: body.z + hz * far };
      const face = faceAt(at.x, at.y, at.z);
      if (face.gap > 0.06) continue;
      const flat = Math.hypot(face.nx, face.nz);
      const facing = flat > 0 ? -(face.nx * hx + face.nz * hz) / flat : 0;
      if (!face.rock || flat < face.ny * ROCK.gentle || facing < 0.5) break;
      if (standingHeight(at.x - (face.nx / flat) * 0.5, at.z - (face.nz / flat) * 0.5) - body.y < ROCK.least) break;
      return { ...face, ...at };
    }
  }
  return null;
}

/** Whether there is a real drop on one side of someone. The low side of a small stone is only a big step down. */
function dropsAway(body: Body, env: MotorEnv, ox: number, oz: number): boolean {
  return env.surface(body.x + ox * 0.9, body.z + oz * 0.9, body.y) <= body.y - ROCK.least;
}

/** Takes hold of the rock in front of a body. False if there is none. */
export function holdRock(body: Body, dirX: number, dirZ: number, reach?: number): boolean {
  const face = rockAhead(body, dirX, dirZ, reach);
  if (face) takeRock(body, face);
  return face !== null;
}

/** Nobody stands on the side of a rock. Whoever walks over a brow, or comes down on a face, turns to it and holds on. At a run they go over. */
export function catchBrow(body: Body, env: MotorEnv, stood: boolean): void {
  if (body.mode !== 'foot') return;
  if (!body.grounded) {
    // One step took them off an edge as sharp as a wall. The face is behind them, a little lower down.
    if (!stood || body.vy > 0 || Math.hypot(body.vx, body.vz) > ROCK.holdsBelow || bouldersNear(body.x, body.z).length === 0) return;
    const edge = faceAt(body.x, body.y - 0.4, body.z);
    const wall = Math.hypot(edge.nx, edge.nz);
    if (edge.rock && edge.gap < 0.6 && wall > edge.ny * ROCK.steep && dropsAway(body, env, edge.nx / wall, edge.nz / wall)) takeRock(body, edge);
    return;
  }
  if (bareRock(body.x, body.z) <= 0.5 && boulderTop(body.x, body.z) === null) return;
  const face = faceAt(body.x, body.y, body.z);
  const flat = Math.hypot(face.nx, face.nz);
  if (!face.rock || face.gap > 0.1 || flat < face.ny * ROCK.steep) return;
  const [ox, oz] = [face.nx / flat, face.nz / flat];
  if (!dropsAway(body, env, ox, oz)) return;
  // On the way up and off it already.
  if (body.vx * ox + body.vz * oz < -0.5 && flat < face.ny * ROCK.steep * 1.8) return;
  if (body.vx * ox + body.vz * oz > ROCK.holdsBelow) {
    Object.assign(body, { grounded: false, airTime: MOTOR.coyoteTime });
    return;
  }
  takeRock(body, face);
}

/* ------------------------------ Moving ----------------------------- */

/** Whether someone could stand with their feet here. */
function stands(feet: Point, env: MotorEnv): boolean {
  const floor = env.surface(feet.x, feet.z, feet.y);
  if (feet.y - floor > 0.2) return false;
  const rise = (dx: number, dz: number): number => (env.surface(feet.x + dx, feet.z + dz, feet.y) - env.surface(feet.x - dx, feet.z - dz, feet.y)) / 0.3;
  return Math.hypot(rise(0.15, 0), rise(0, 0.15)) < ROCK.gentle;
}

/** One tick on rock. */
export function stepRock(body: Body, command: MoveCommand['climb'], env: MotorEnv, dt: number): void {
  const { climb } = body;
  if (!climb) return letGo(body);
  const { up = 0, around = 0, leap = false, yaw = 0 } = command ?? {};
  if (!leap) climb.ready = true;
  else if (climb.ready) return leapClear(body, climb.angle, yaw);
  if (Math.abs(up) > 0.15 || Math.abs(around) > 0.15) climb.sliding = false;

  const lie = lieAt(body, along(climb.angle, climb.lean ?? 0));
  // Moved elsewhere by a scene or the dev panel.
  if (!lie.rock || Math.abs(lie.gap) > 2.6) return letGo(body);
  const before = { angle: climb.angle, lean: climb.lean ?? 0 };
  if (Math.hypot(lie.nx, lie.nz) > 0.15) climb.angle += clamp(angleDelta(climb.angle, Math.atan2(lie.nz, lie.nx)), -4 * dt, 4 * dt);
  climb.lean = approach(before.lean, leanOf(lie), 3 * dt);

  // Up is along the face, and left is the way the angle grows.
  const rise = climb.sliding ? -ROCK.slide : Math.abs(up) > 0.15 ? up * (up > 0 ? ROCK.up : ROCK.down) : 0;
  const left = Math.abs(around) > 0.15 ? -around * ROCK.around : 0;
  const upward = { x: -lie.nx * lie.ny, y: 1 - lie.ny * lie.ny, z: -lie.nz * lie.ny };
  const long = Math.hypot(upward.x, upward.y, upward.z) || 1;
  const [sin, cos] = [Math.sin(climb.angle), Math.cos(climb.angle)];
  const move = { x: (upward.x / long) * rise - sin * left, y: (upward.y / long) * rise, z: (upward.z / long) * rise + cos * left };

  // The hips stay where they were while the body tips about them.
  const [was, is] = [along(before.angle, before.lean), along(climb.angle, climb.lean)];
  const hips = step(step(body, was, 0.9), move, dt);
  const next = step(hips, is, -0.9);
  const sideways = left !== 0 && !faceAt(hips.x - lie.nx * 0.25, hips.y - lie.ny * 0.25, hips.z - lie.nz * 0.25).rock;
  if (sideways) Object.assign(next, step(step(body, was, 0.9), is, -0.9));

  // Off the face or back to it, until no part of the body has less than its room.
  let off = -Infinity;
  for (const [far, room] of ROCK.room) {
    const at = step(next, is, far);
    off = Math.max(off, room - faceAt(at.x, at.y, at.z).gap);
  }
  const shifted = step(next, { x: lie.nx, y: lie.ny, z: lie.nz }, clamp(off, -2.2 * dt, 3.5 * dt));
  Object.assign(body, { vx: (shifted.x - body.x) / dt, vy: (shifted.y - body.y) / dt, vz: (shifted.z - body.z) / dt });
  Object.assign(body, shifted, { grounded: false, airTime: 0, peak: shifted.y });
  body.yaw = approachAngle(body.yaw, Math.atan2(-Math.cos(climb.angle), -Math.sin(climb.angle)), 9 * dt);
  const ground = groundHeight(body.x, body.z);
  climb.height = Math.max(0, body.y - ground);

  const over = rise > 0 && lie.ny > Math.hypot(lie.nx, lie.nz) / ROCK.gentle;
  if (rise < 0 && env.waterLevel - body.y > MOTOR.wadeDepth) return stop(body, false);
  if ((over || (rise < 0 && !dropsAway(body, env, cos, sin))) && stands(body, env)) stop(body, true);
}

function stop(body: Body, grounded: boolean): void {
  Object.assign(body, { vx: 0, vy: 0, vz: 0 });
  letGo(body, grounded);
}

/* ------------------------------ Targets ---------------------------- */

const ROCK_ID = /^rock_(-?\d+)_(-?\d+)_(-?\d+)$/;

/** A name for the face at a point, as something to act on. It says where it is and which way it looks, so nothing has to be kept. */
export function rockId({ x, z }: { x: number; z: number }, nx: number, nz: number): string {
  return `rock_${Math.round(wrap(x) * 10)}_${Math.round(wrap(z) * 10)}_${Math.round(Math.atan2(nz, nx) * 100)}`;
}

/** Where such a face is, and where to stand to take hold of it. */
export function rockTarget(id: string): { x: number; y: number; z: number; standX: number; standZ: number } | null {
  const found = ROCK_ID.exec(id);
  if (!found) return null;
  const [x, z, angle] = [Number(found[1]) / 10, Number(found[2]) / 10, Number(found[3]) / 100];
  const [standX, standZ] = [x + Math.cos(angle) * 0.9, z + Math.sin(angle) * 0.9];
  return { x, z, y: groundHeight(standX, standZ) + 1.3, standX, standZ };
}

/** The foot of a rock that was pointed at, and its name. Null where it is not rock that can be climbed. A boulder is climbed from the side that `from` is on, and a cliff straight up. */
export function rockAtPoint(x: number, y: number, z: number, from: { x: number; z: number }): string | null {
  const face = faceAt(x, y, z);
  if (!face.rock) return null;
  const way = boulderTop(x, z) === null ? { x: face.nx, z: face.nz } : { x: gap(from.x - x), z: gap(from.z - z) };
  const flat = Math.hypot(way.x, way.z);
  if (flat < 0.2) return null;
  const [ox, oz] = [way.x / flat, way.z / flat];
  for (let far = 0; far < 14; far += 0.2) {
    const at = { x: x + ox * far, z: z + oz * far };
    const [foot, back] = [standingHeight(at.x, at.z), standingHeight(at.x - ox * 0.6, at.z - oz * 0.6)];
    if (standingHeight(at.x + ox * 0.5, at.z + oz * 0.5) < foot - 0.5 || back - foot > 1 || foot > y) continue;
    // Out from the foot of it, the rock behind is what they take hold of.
    const chest = rockAhead({ x: at.x, y: foot, z: at.z } as Body, -ox, -oz, ROCK.offer);
    if (chest) return rockId(chest, ox, oz);
  }
  return null;
}

/** The rock right in front of someone, looking one way. */
export function rockInReach(body: Body, yaw: number): string | null {
  const face = rockAhead(body, Math.sin(yaw), Math.cos(yaw), ROCK.offer);
  if (!face) return null;
  const flat = Math.hypot(face.nx, face.nz) || 1;
  return rockId(face, face.nx / flat, face.nz / flat);
}

/** Takes hold of a rock that was asked for by name, from beside it. */
export function holdRockAt(body: Body, target: { x: number; z: number }): boolean {
  const [dx, dz] = [gap(target.x - body.x), gap(target.z - body.z)];
  return Math.hypot(dx, dz) > 0.05 && holdRock(body, dx, dz, Math.max(ROCK.offer, Math.hypot(dx, dz) + 0.7));
}
