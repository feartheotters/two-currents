/* ================================================================== */
/*  Which waters are one water. A coarse look at the whole world: from */
/*  a square deep enough for a dolphin to every other one it can reach */
/*  at this level. Used when a dolphin is called from out of sight.    */
/* ================================================================== */

import { apart, gap, WORLD_HALF, WORLD_SIZE, wrap } from '../data/planet';
import type { Vec2 } from './math';
import { groundHeight } from './terrain';

const CELL = 5;
const SIZE = WORLD_SIZE / CELL;
/** Enough for a dolphin to get along, if not to play. */
const DEPTH = 0.85;
/** Ground heights, worked out as they are needed. They never change. */
let ground: Float32Array | null = null;

const round = (n: number): number => ((n % SIZE) + SIZE) % SIZE;
const middle = (n: number): number => wrap((n + 0.5) * CELL - WORLD_HALF);
const cellOf = (at: Vec2): [number, number] => [round(Math.floor((wrap(at.x) + WORLD_HALF) / CELL)), round(Math.floor((wrap(at.z) + WORLD_HALF) / CELL))];

function wet(cx: number, cz: number, level: number): boolean {
  ground ??= new Float32Array(SIZE * SIZE).fill(NaN);
  const i = cz * SIZE + cx;
  if (Number.isNaN(ground[i])) ground[i] = groundHeight(middle(cx), middle(cz));
  return level - ground[i] >= DEPTH;
}

function wetNear(at: Vec2, level: number): number | null {
  const [cx, cz] = cellOf(at);
  let best: number | null = null;
  let least = Infinity;
  for (let dz = -3; dz <= 3; dz += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const [x, z] = [round(cx + dx), round(cz + dz)];
      const away = Math.hypot(dx, dz);
      if (away >= least || !wet(x, z, level)) continue;
      [best, least] = [z * SIZE + x, away];
    }
  }
  return best;
}

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** The way by water from one place to another, in steps of a few metres, or null if they are not joined. */
export function waterway(from: Vec2, to: Vec2, level: number): Vec2[] | null {
  const [start, goal] = [wetNear(to, level), wetNear(from, level)];
  if (start === null || goal === null) return null;
  // Outward from where it ends, so that each step already knows the next one.
  const next = new Int32Array(SIZE * SIZE).fill(-1);
  next[start] = start;
  const queue = [start];
  for (let i = 0; i < queue.length && next[goal] < 0; i += 1) {
    const [cx, cz] = [queue[i] % SIZE, Math.floor(queue[i] / SIZE)];
    for (const [dx, dz] of AROUND) {
      const [x, z] = [round(cx + dx), round(cz + dz)];
      const cell = z * SIZE + x;
      if (next[cell] >= 0 || !wet(x, z, level)) continue;
      next[cell] = queue[i];
      queue.push(cell);
    }
  }
  if (next[goal] < 0) return null;
  const way: Vec2[] = [];
  for (let at = goal; ; at = next[at]) {
    way.push({ x: middle(at % SIZE), z: middle(Math.floor(at / SIZE)) });
    if (at === start) return way;
  }
}

/** The end of a way: its last `metres`, or all of it. */
export function lastOf(way: readonly Vec2[], metres: number): Vec2[] {
  let [from, left] = [way.length - 1, metres];
  while (from > 0 && left > 0) {
    left -= apart(way[from], way[from - 1]);
    from -= 1;
  }
  return way.slice(from);
}

/** The nearest place to `at` with water this deep, no further than `within`. */
export function deepNear(at: Vec2, level: number, depth: number, within: number): Vec2 | null {
  for (let r = 0; r <= within; r += 1) {
    const turns = r === 0 ? 1 : Math.ceil(r * 5);
    for (let k = 0; k < turns; k += 1) {
      const a = (k / turns) * Math.PI * 2;
      const spot = { x: wrap(at.x + Math.sin(a) * r), z: wrap(at.z + Math.cos(a) * r) };
      if (level - groundHeight(spot.x, spot.z) >= depth) return spot;
    }
  }
  return null;
}

/** Toward `to` from `from`, the short way round the world. */
export const headingTo = (from: Vec2, to: Vec2): number => Math.atan2(gap(to.x - from.x), gap(to.z - from.z));
