/* ================================================================== */
/*  The two rivers. Each runs right round the world and closes on      */
/*  itself; they cross once, at the confluence. In the first valley    */
/*  they run as they always have (sim/terrain.ts). Beyond it they wind.*/
/*  And the hollow that carries the flood round behind the port.       */
/* ================================================================== */

import { WORLD_SIZE } from './planet';
import { smoothstep, type Vec2 } from '../sim/math';

/** They run straight through the valley and start to wind past these. */
const WINDS = [340, 640] as const;
const turn = (v: number): number => (v / WORLD_SIZE) * Math.PI * 2;
const winds = (v: number): number => smoothstep(WINDS[0], WINDS[1], Math.abs(v));

/** The blackwater runs east and west. Where its middle lies (z) at a given x. */
export function blackwaterAt(x: number): number {
  return 268 + winds(x) * (70 * Math.sin(turn(x) * 2 - 1) + 25 * Math.sin(turn(x) * 3));
}

/** The clear river runs north and south. Where its middle lies (x) at a given z. */
export function clearwaterAt(z: number): number {
  return 274 + winds(z) * (60 * Math.sin(turn(z) * 2 - 1.2) + 20 * Math.sin(turn(z) * 3 + 0.5));
}

/** Half the width of each river at a point along it. */
export function halfWidth(along: number): number {
  return 48 + winds(along) * 11 * Math.sin(turn(along) * 5 + 0.7);
}

/**
 * The flooded forest between the towns runs on west of the valley and bends down to the blackwater. The high flood has to
 * cut the towns off from each other by land, and without this there would be a dry way round.
 */
export const WEST_HOLLOW: { points: readonly Vec2[]; half: number; height: number } = { points: [{ x: -285, z: 55 }, { x: -345, z: 62 }, { x: -392, z: 110 }, { x: -404, z: 180 }, { x: -396, z: 250 }], half: 24, height: 0.35 };
