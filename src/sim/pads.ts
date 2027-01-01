/* ================================================================== */
/*  Lily pads: where each one floats and how broad it is, standing on  */
/*  one, and hauling oneself out of the water onto it. A pad holds     */
/*  whoever is on it. Only the motor and the world move anyone here.   */
/*  Numbers: PAD in data/rules.ts. The view draws the pads to these.   */
/* ================================================================== */

import { gap } from '../data/planet';
import { MOTOR, PAD } from '../data/rules';
import type { MotorEnv } from './controller';
import { getLayout } from './layout';
import { approach, clamp, distance, lerp, smoothstep } from './math';
import { groundHeight } from './terrain';
import type { Body, WorldObject } from './types';

/* ------------------------------- Pads ------------------------------ */

export interface Pad {
  /** Its place in the layout's list of lilies. */
  index: number;
  x: number;
  z: number;
  /** Radius of the leaf while it floats. */
  r: number;
}

let pads: Array<Pad & { ground: number }> | null = null;

function allPads(): Array<Pad & { ground: number }> {
  return (pads ??= getLayout().lilies.map(({ x, z }, index) => ({ index, x, z, r: PAD.radius[index % PAD.radius.length], ground: groundHeight(x, z) })));
}

/** A pad by its number, or null where there is none or the river has not reached it. */
export function padOf(index: number, level: number): Pad | null {
  const pad = allPads()[index];
  return pad && level - pad.ground > PAD.floats ? pad : null;
}

/** The floating pad whose edge is nearest a point, if that is within `reach`. Inside the edge counts as less than nothing. */
export function padNear(x: number, z: number, level: number, reach = 0): Pad | null {
  let best: Pad | null = null;
  let least = reach;
  for (const pad of allPads()) {
    if (Math.abs(gap(pad.x - x)) > pad.r + reach || Math.abs(gap(pad.z - z)) > pad.r + reach || level - pad.ground <= PAD.floats) continue;
    const away = distance(pad.x, pad.z, x, z) - pad.r;
    if (away <= least) [best, least] = [pad, away];
  }
  return best;
}

/** The floating pads whose middle is within `range` of a point. */
export function padsNear(x: number, z: number, level: number, range: number): Pad[] {
  return allPads().filter((pad) => level - pad.ground > PAD.floats && distance(pad.x, pad.z, x, z) <= range);
}

/** Height of the leaf under someone's feet. */
export function padTop(level: number): number {
  return level - PAD.sinks;
}

/** The pad someone is standing, sitting or lying on. Null for anyone still climbing up. */
export function padUnder(body: Body, level: number): Pad | null {
  if (body.mode !== 'foot' || body.haul || !body.grounded || Math.abs(body.y - padTop(level)) > 0.12) return null;
  return padNear(body.x, body.z, level);
}

/* ------------------------------ Targets ---------------------------- */

const PAD_ID = /^pad_(\d+)$/;

export function padIndex(id: string): number {
  return Number(PAD_ID.exec(id)?.[1] ?? -1);
}

/** Any floating pad as something to act on. */
export function padObject(id: string, level: number): WorldObject | null {
  const pad = padOf(padIndex(id), level);
  return pad && { id, type: 'lily_pad', x: pad.x, z: pad.z, lift: 0.05, yaw: 0, standX: pad.x, standZ: pad.z, label: 'Lily pad', settlement: null, tag: '' };
}

/** Where to swim to before climbing on: just off the edge, on the side they come from. */
export function besidePad(pad: Pad, from: { x: number; z: number }): { x: number; z: number } {
  const [dx, dz] = [gap(from.x - pad.x), gap(from.z - pad.z)];
  const away = Math.hypot(dx, dz) || 1;
  const out = pad.r + PAD.clear + 0.1;
  return { x: pad.x + (dx / away) * out, z: pad.z + (dz / away) * out };
}

/* --------------------------- Under and around ---------------------- */

/** The leaf as a floor for a body here, or null. Someone low in the water is under it, and a long fall goes through it. */
export function padFloor(body: Body, level: number): number | null {
  const top = padTop(level);
  if (top > body.y + MOTOR.stepUp || body.vy < -PAD.breaks) return null;
  return padNear(body.x, body.z, level) && top;
}

/** Keeps someone in the water from passing through the leaves: they are turned aside at the edge. */
export function skirtPads(body: Body, env: MotorEnv, dt: number): void {
  if (padTop(env.waterLevel) <= body.y + MOTOR.stepUp) return;
  const clear = body.mode === 'swim' ? PAD.clear : MOTOR.radius;
  const pad = padNear(body.x, body.z, env.waterLevel, clear);
  if (!pad) return;
  const [dx, dz] = [gap(body.x - pad.x), gap(body.z - pad.z)];
  const away = Math.hypot(dx, dz);
  const [nx, nz] = away > 1e-3 ? [dx / away, dz / away] : [1, 0];
  const push = Math.min(pad.r + clear - away, PAD.turnsAside * dt);
  const next = env.resolve(body.x + nx * push, body.z + nz * push, MOTOR.radius, body.y);
  body.x = next.x;
  body.z = next.z;
}

/* ----------------------------- Climbing on ------------------------- */

/** The pad a body in the water is right beside and heading for, if there is one to climb onto. Without a heading, the way they face counts. */
export function padAhead(body: Body, level: number, dirX: number, dirZ: number): Pad | null {
  if (body.haul || (body.mode !== 'swim' && !(body.mode === 'foot' && body.grounded)) || padTop(level) <= body.y + MOTOR.stepUp) return null;
  const pad = padNear(body.x, body.z, level, PAD.reach);
  if (!pad) return null;
  const length = Math.hypot(dirX, dirZ);
  const [hx, hz] = length > 0.2 ? [dirX / length, dirZ / length] : [Math.sin(body.yaw), Math.cos(body.yaw)];
  const away = distance(pad.x, pad.z, body.x, body.z) || 1;
  return (gap(pad.x - body.x) * hx + gap(pad.z - body.z) * hz) / away > 0.4 ? pad : null;
}

/** Puts both hands on the edge. The motor does the rest. */
export function startHaul(body: Body, pad: Pad): void {
  const angle = Math.atan2(gap(body.x - pad.x), gap(body.z - pad.z));
  body.haul = { pad: pad.index, t: 0, angle, x: body.x, y: body.y, z: body.z, yaw: body.yaw };
  Object.assign(body, { mode: 'foot', vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0, jumpBuffer: 0 });
}

/** How far in from the edge someone ends up standing. */
export function haulEnd(r: number): number {
  return Math.min(r, PAD.stand);
}

/** One tick of climbing on. The body's own place goes from the water to where they will stand; the view works out the limbs. */
export function stepHaul(body: Body, env: MotorEnv, dt: number): void {
  const { haul } = body;
  const pad = haul && padOf(haul.pad, env.waterLevel);
  // Moved elsewhere by a scene or the dev panel, or the river has left the pad on the mud.
  if (!haul || !pad || distance(body.x, body.z, pad.x, pad.z) > pad.r + 2.5) {
    body.haul = null;
    body.grounded = false;
    return;
  }
  haul.t = Math.min(1, haul.t + dt / PAD.seconds);
  const out = pad.r - haulEnd(pad.r);
  const [endX, endZ] = [pad.x + Math.sin(haul.angle) * out, pad.z + Math.cos(haul.angle) * out];
  const along = smoothstep(0.05, 0.88, haul.t);
  body.x = lerp(haul.x, endX, along);
  body.z = lerp(haul.z, endZ, along);
  body.y = lerp(haul.y, padTop(env.waterLevel), smoothstep(0.12, 0.74, haul.t));
  const inward = haul.angle + Math.PI;
  body.yaw = haul.yaw + Math.atan2(Math.sin(inward - haul.yaw), Math.cos(inward - haul.yaw)) * smoothstep(0, 0.16, haul.t);
  Object.assign(body, { vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0, peak: padTop(env.waterLevel) });
  if (haul.t >= 1) body.haul = null;
}

/* ------------------------------ The leaf --------------------------- */

/** How a leaf lies: height of its middle above the water, and how much it rises for each metre along x and z. */
export interface Lie {
  up: number;
  tiltX: number;
  tiltZ: number;
}

export const AT_REST: Lie = { up: PAD.rides, tiltX: 0, tiltZ: 0 };

/** Where someone's weight is on a pad, and how much of it, 0 to 1. Null if they are not on one. */
export function loadOf(body: Body, level: number): { pad: Pad; x: number; z: number; share: number } | null {
  const { haul } = body;
  if (!haul) {
    const pad = padUnder(body, level);
    return pad && { pad, x: body.x, z: body.z, share: 1 };
  }
  const pad = padOf(haul.pad, level);
  if (!pad) return null;
  // The hands press the edge down first, and the rest of them follows.
  const inside = clamp(pad.r - 0.15 - smoothstep(0.35, 0.9, haul.t) * haulEnd(pad.r), 0, pad.r);
  return { pad, x: pad.x + Math.sin(haul.angle) * inside, z: pad.z + Math.cos(haul.angle) * inside, share: smoothstep(0.1, 0.55, haul.t) };
}

/** How a leaf lies with people on it: down where they are, and up a little on the far side. */
export function lieUnder(pad: Pad, loads: ReadonlyArray<{ x: number; z: number; share: number }>): Lie {
  const weight = loads.reduce((sum, { share }) => sum + share, 0);
  if (weight <= 0) return AT_REST;
  const x = loads.reduce((sum, load) => sum + load.x * load.share, 0) / weight - pad.x;
  const z = loads.reduce((sum, load) => sum + load.z * load.share, 0) / weight - pad.z;
  const down = Math.min(1, weight);
  const [tiltX, tiltZ] = [(-x / pad.r) * PAD.tilts * down, (-z / pad.r) * PAD.tilts * down];
  // The leaf passes right under their feet, which the sim keeps at `padTop`.
  return { up: lerp(PAD.rides, -PAD.sinks, down) - tiltX * x - tiltZ * z, tiltX, tiltZ };
}

/** Moves one lie toward another as water lets a leaf move. */
export function settle(lie: Lie, to: Lie, dt: number): Lie {
  const ease = (from: number, want: number): number => approach(from + (want - from) * (1 - Math.exp(-7 * dt)), want, 0.0005 * dt);
  return { up: ease(lie.up, to.up), tiltX: ease(lie.tiltX, to.tiltX), tiltZ: ease(lie.tiltZ, to.tiltZ) };
}
