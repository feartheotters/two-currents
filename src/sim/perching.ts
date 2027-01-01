/* ================================================================== */
/*  A bird that flies by itself to a place and comes down on it. It    */
/*  turns in on banked wings, sheds speed as it nears, throws its      */
/*  wings up at the last and sets its feet down. One that is too close */
/*  to turn in flies past and comes round again. It is never still in  */
/*  the air. What its wings can do is in flight.ts.                    */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import type { Wings } from '../data/flight';
import { fly, onward, slowest, turnLimit, turnToward } from './flight';
import { buildingAt, getLayout } from './layout';
import { clamp, lerp } from './math';
import type { MotorEnv } from './controller';
import { inFront, openWay, press } from './steeds';
import { standingHeight } from './state';
import type { AnimalRecord } from './types';

export interface Perch {
  x: number;
  /** Where the middle of its body is once it stands there. */
  y: number;
  z: number;
}

export interface Manner {
  cruise: number;
  /** How far over the place it comes in from a long way off, and the metres down for each metre on after that. */
  high: number;
  slope: number;
  /** Metres it goes below a perch on the way in, to come up to it with the last of its speed. */
  dips: number;
  /** How near to the middle of the place is there. */
  near: number;
  /** It is big enough to have to go round trunks and houses. */
  wide: boolean;
}

/** How hard it slows on the way in, in m/s². */
const SLOWS = 3.2;
const AIR: Pick<MotorEnv, 'resolve' | 'ground'> = { ground: standingHeight, resolve: (x, z, radius, y) => getLayout().colliders.resolve(x, z, radius, undefined, y) };

/** One tick of the way there. True once it stands on the place. */
export function alightOn(bird: AnimalRecord, wings: Wings, to: Perch, how: Manner, least: number, dt: number): boolean {
  // Off its feet, it starts with the speed of its leap.
  if (!bird.air && !how.wide) bird.yaw = Math.atan2(gap(to.x - bird.x), gap(to.z - bird.z));
  const air = (bird.air ??= { speed: wings.lands + 1, vy: wings.lands, turn: 0, flown: 0 });
  air.flown += dt;
  const [ahead, aside] = inFront(bird, bird.yaw, to);
  const away = Math.hypot(ahead, aside);
  const over = bird.y - to.y;
  // After a few tries it is less particular.
  const near = how.near + Math.max(0, air.flown - 18) * 0.12;
  if (away < near && Math.abs(over) < near + 0.5) {
    // The last of it is done with its legs.
    const go = Math.min(1, ((wings.lands + 0.4) * dt) / Math.max(0.001, Math.hypot(away, over)));
    bird.x = wrap(bird.x + (Math.sin(bird.yaw) * ahead + Math.cos(bird.yaw) * aside) * go);
    bird.z = wrap(bird.z + (Math.cos(bird.yaw) * ahead - Math.sin(bird.yaw) * aside) * go);
    bird.y -= over * go;
    Object.assign(air, { speed: wings.lands, vy: 0, turn: 0 });
    if (go < 1) return false;
    delete bird.air;
    return true;
  }
  const slow = slowest(wings);
  const off = Math.abs(Math.atan2(aside, ahead));
  const reach = (how.cruise ** 2 - wings.lands ** 2) / (2 * SLOWS);
  const lined = off < 0.5 || (off < 1.1 && away < near * 3);
  const comes = lined && away < reach * 1.25 && over < away * how.slope * 1.6 + 2;
  const speed = comes ? clamp(Math.sqrt(wings.lands ** 2 + 2 * SLOWS * Math.max(0, away - near)), wings.lands, how.cruise) : how.cruise;
  const perches = (comes && speed < slow * 1.05) || air.flown < 1;
  const share = clamp(away / reach, 0, 1);
  const wanted = comes ? to.y + Math.min(how.high, away * how.slope) * Math.min(1, share * 3) - how.dips * Math.sin(share * Math.PI) : to.y + (off < 1 ? clamp(away * how.slope, 3, how.high) : Math.min(how.high, 9 + away * 0.1));
  const limit = turnLimit(wings, air.speed, 1, perches);
  let turn = comes ? clamp(Math.atan2(aside, ahead) * 3, -limit, limit) : turnToward(ahead, aside, air.speed, limit);
  const closing = comes && away < 7;
  const way = how.wide && !closing ? openWay(bird, bird.yaw, air.turn, air.speed, bird.y, AIR) : 0;
  if (way !== 0) turn = way * limit;
  const seconds = comes ? Math.max(0.35, away / Math.max(2, air.speed) * 0.6) : 1;
  fly(air, wings, { turn, climb: clamp((wanted - bird.y) / seconds, -9, 8), speed, perches }, 1, dt);
  bird.yaw += air.turn * dt;
  const go = onward(air) * dt;
  const next = how.wide ? press(bird, bird as AnimalRecord, go, bird.y, AIR) : { x: bird.x + Math.sin(bird.yaw) * go, z: bird.z + Math.cos(bird.yaw) * go, stuck: false };
  bird.x = wrap(next.x);
  bird.z = wrap(next.z);
  const floor = Math.max(least, standingHeight(bird.x, bird.z)) + lerp(0.5, 0, buildingAt(bird.x, bird.z) ? 1 : 0);
  bird.y = Math.max(how.wide ? floor + 0.78 : Math.min(floor, to.y), bird.y + air.vy * dt + (next.stuck ? 6 * dt : 0));
  return false;
}
