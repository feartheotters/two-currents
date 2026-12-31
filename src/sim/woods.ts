/* ================================================================== */
/*  Trees by the square of ground they stand on. There are far too     */
/*  many round the world to go through them all to find a few nearby.  */
/* ================================================================== */

import { WORLD_HALF, WORLD_SIZE, wrap } from '../data/planet';
import { getLayout } from './layout';

/** Metres a side of a square. The view draws the land and the forest by the same squares. */
export const PATCH = 50;
/** Squares each way round the world. */
export const PATCHES = WORLD_SIZE / PATCH;

export const patchOf = (v: number): number => Math.floor((wrap(v) + WORLD_HALF) / PATCH) % PATCHES;
const around = (cell: number): number => ((cell % PATCHES) + PATCHES) % PATCHES;

let patches: number[][] | null = null;

/** Numbers of the trees in one square, in order. Squares are counted from the north-west, and go round. */
export function treesIn(across: number, down: number): readonly number[] {
  if (!patches) {
    patches = Array.from({ length: PATCHES * PATCHES }, () => []);
    for (const [index, tree] of getLayout().trees.entries()) patches[patchOf(tree.z) * PATCHES + patchOf(tree.x)].push(index);
  }
  return patches[around(down) * PATCHES + around(across)];
}

/** Numbers of the trees in every square that comes within `range` of a point. Some are farther off than that. */
export function treesNear(x: number, z: number, range: number): number[] {
  const found: number[] = [];
  const [cx, cz, reach] = [patchOf(x), patchOf(z), Math.ceil(range / PATCH)];
  for (let j = -reach; j <= reach; j += 1) for (let i = -reach; i <= reach; i += 1) found.push(...treesIn(cx + i, cz + j));
  return found;
}
