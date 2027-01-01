/* ================================================================== */
/*  Where feet go in the hill town, and where they do not. Paths run   */
/*  from every front door to the plaza fire, in front of the houses    */
/*  and out of both gates. Weeds come up where nobody walks, and water */
/*  stands in the low spots beside the paths. Pure data, no three.js.  */
/* ================================================================== */

import { BLUFF } from '../data/places';
import { roundFbm, smoothstep } from './math';

export interface Trodden {
  /** Beaten hard and pale by feet, 0 to 1. */
  worn: number;
  /** Grown over, 0 to 1. */
  weeds: number;
  /** How low it lies, for water to stand in, 0 to 1. */
  damp: number;
}

const NOWHERE: Trodden = { worn: 0, weeds: 0, damp: 0 };
/** Houses stand this far apart round the ring, the first half of it from the east gate. */
const APART = Math.PI / 4;
/** The plaza path passes the front doors here, in metres from the fire. */
const PAST_DOORS = BLUFF.ringRadius - 7;

/** Where people work in the open, from the fire (decor.ts). They picked dry ground and keep it clear. */
const WORKED: ReadonlyArray<readonly [number, number]> = [[-12, 18], [14, -17], [-17, -0.5], [0, -17.5], [12.4, 12.8], [7.5, 17], [41.5, 14]];

/** Metres to the nearest path. */
function toPath(dx: number, dz: number, away: number): number {
  const around = Math.atan2(dz, dx);
  const fromDoor = Math.abs(((((around - APART / 2) % APART) + APART * 1.5) % APART) - APART / 2);
  const spoke = away < PAST_DOORS + 3 ? away * Math.sin(fromDoor) : Infinity;
  const ring = Math.abs(away - PAST_DOORS);
  const east = dx > 0 ? Math.abs(dz) - 0.5 : Infinity;
  const south = dz > 0 ? Math.abs(dx) - 0.5 : Infinity;
  return Math.min(spoke, ring, east, south);
}

export function troddenAt(x: number, z: number): Trodden {
  const [dx, dz] = [x - BLUFF.x, z - BLUFF.z];
  const away = Math.hypot(dx, dz);
  if (away > BLUFF.palisadeRadius + 2) return NOWHERE;
  // Nobody walks a ruled line.
  const wander = roundFbm(x, z, 11, 23) * 4;
  const path = 1 - smoothstep(0.9, 2.9, toPath(dx, dz, away) + wander * 0.5);
  const hearth = 1 - smoothstep(5.5, 9, away + wander);
  const worked = 1 - smoothstep(2, 4.5, Math.min(...WORKED.map(([wx, wz]) => Math.hypot(dx - wx, dz - wz))));
  const worn = Math.max(path, hearth, worked * 0.8);
  const patch = roundFbm(x, z, 14, 31);
  // The plaza is swept. Behind the houses and along the palisade, less so.
  const wild = 0.08 * smoothstep(9, 20, away) + 0.26 * smoothstep(BLUFF.ringRadius + 3, BLUFF.palisadeRadius - 3, away);
  const weeds = smoothstep(0.22, 0.4, patch + wild) * (1 - worn);
  const damp = smoothstep(0.1, 0.42, roundFbm(x, z, 9, 47)) * (1 - hearth) * (1 - worked) * (1 - weeds) * (1 - path * 0.45);
  return { worn, weeds, damp };
}
