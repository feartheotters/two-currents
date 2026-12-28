/* ================================================================== */
/*  Navigation: a 1.25 m grid over the whole map with A* on top.       */
/*  Static facts (height, decks, walls, trails) are baked once. The    */
/*  flood is not baked: every search takes the current water level,    */
/*  so rising water closes foot paths and opens canoe paths by itself. */
/* ================================================================== */

import { ROUTES, TRAILS, WORLD_HALF } from '../data/places';
import { MOTOR } from '../data/rules';
import { getLayout } from './layout';
import { polylineDistance, type Vec2 } from './math';
import { deckAt, groundHeight } from './terrain';

const CELL = 1.25;
const SIZE = Math.round((WORLD_HALF * 2) / CELL);
const COUNT = SIZE * SIZE;
/** Walls block every cell whose centre is within this distance. */
const WALL_MARGIN = 0.9;
/** Largest height change between neighbouring cells a walker can take. */
const MAX_STEP = 0.62;
const DECK_STEP = 0.36;

/** 'swim' is on foot, and swimming where it is too deep to stand. */
export type NavMode = 'foot' | 'canoe' | 'swim';

interface NavGrid {
  ground: Float32Array;
  /** Standing height: deck top where there is a deck, else ground. */
  surface: Float32Array;
  deck: Uint8Array;
  blocked: Uint8Array;
  trail: Uint8Array;
}

/* ------------------------------ Baking ----------------------------- */

function cellX(index: number): number {
  return ((index % SIZE) + 0.5) * CELL - WORLD_HALF;
}

function cellZ(index: number): number {
  return (Math.floor(index / SIZE) + 0.5) * CELL - WORLD_HALF;
}

function cellIndex(x: number, z: number): number {
  const cx = Math.min(SIZE - 1, Math.max(0, Math.floor((x + WORLD_HALF) / CELL)));
  const cz = Math.min(SIZE - 1, Math.max(0, Math.floor((z + WORLD_HALF) / CELL)));
  return cz * SIZE + cx;
}

function bake(): NavGrid {
  const layout = getLayout();
  const grid: NavGrid = { ground: new Float32Array(COUNT), surface: new Float32Array(COUNT), deck: new Uint8Array(COUNT), blocked: new Uint8Array(COUNT), trail: new Uint8Array(COUNT) };
  for (let i = 0; i < COUNT; i += 1) {
    const x = cellX(i);
    const z = cellZ(i);
    const ground = groundHeight(x, z);
    const deck = deckAt(x, z);
    grid.ground[i] = ground;
    grid.surface[i] = deck !== null && deck > ground ? deck : ground;
    grid.deck[i] = deck !== null && deck > ground ? 1 : 0;
    const edge = Math.abs(x) > WORLD_HALF - 4 || Math.abs(z) > WORLD_HALF - 4;
    grid.blocked[i] = edge || layout.colliders.clearance(x, z) < WALL_MARGIN - 0.25 ? 1 : 0;
  }
  for (const door of layout.doors) openDoor(grid, door);
  for (const name of TRAILS) markTrail(grid, ROUTES[name]);
  return grid;
}

/** Clears the cells along a doorway so paths can pass through thin walls. */
function openDoor(grid: NavGrid, door: { ax: number; az: number; bx: number; bz: number }): void {
  for (let t = 0; t <= 1.0001; t += 0.1) {
    grid.blocked[cellIndex(door.ax + (door.bx - door.ax) * t, door.az + (door.bz - door.az) * t)] = 0;
  }
}

function markTrail(grid: NavGrid, points: readonly Vec2[]): void {
  const minX = Math.min(...points.map((p) => p.x)) - 3;
  const maxX = Math.max(...points.map((p) => p.x)) + 3;
  const minZ = Math.min(...points.map((p) => p.z)) - 3;
  const maxZ = Math.max(...points.map((p) => p.z)) + 3;
  for (let z = minZ; z <= maxZ; z += CELL) {
    for (let x = minX; x <= maxX; x += CELL) {
      if (polylineDistance(x, z, points) < 2.2) grid.trail[cellIndex(x, z)] = 1;
    }
  }
}

let baked: NavGrid | null = null;

function grid(): NavGrid {
  baked ??= bake();
  return baked;
}

/* ---------------------------- Passability -------------------------- */

function passable(g: NavGrid, index: number, level: number, mode: NavMode): boolean {
  if (g.blocked[index]) return false;
  const depth = level - g.ground[index];
  if (mode === 'canoe') return !g.deck[index] && depth >= MOTOR.canoeDraft;
  return mode === 'swim' || g.deck[index] === 1 || depth <= MOTOR.wadeDepth;
}

/** Water over a walker's depth, with no deck above it. */
function deep(g: NavGrid, index: number, level: number): boolean {
  return !g.deck[index] && level - g.ground[index] > MOTOR.wadeDepth;
}

/** Whether a point is water too deep to stand in. */
export function isDeep(x: number, z: number, level: number): boolean {
  return deep(grid(), cellIndex(x, z), level);
}

function canStep(g: NavGrid, from: number, to: number, level: number, mode: NavMode): boolean {
  if (mode === 'canoe') return true;
  // A swimmer is held up by the water, so the shape of the river bed does not matter.
  const height = (index: number): number => (mode === 'swim' ? Math.max(g.surface[index], level - MOTOR.wadeDepth) : g.surface[index]);
  const rise = Math.abs(height(to) - height(from));
  const acrossDeckEdge = g.deck[from] !== g.deck[to];
  return rise <= (acrossDeckEdge ? DECK_STEP : MAX_STEP);
}

/** Whether a point can be stood on (or floated on) at this water level. */
export function isPassable(x: number, z: number, level: number, mode: NavMode = 'foot'): boolean {
  return passable(grid(), cellIndex(x, z), level, mode);
}

/** Nearest passable cell centre to a point, searching outward in rings. */
export function nearestPassable(x: number, z: number, level: number, mode: NavMode = 'foot', maxRings = 24): Vec2 | null {
  const g = grid();
  const start = cellIndex(x, z);
  const sx = start % SIZE;
  const sz = Math.floor(start / SIZE);
  for (let ring = 0; ring <= maxRings; ring += 1) {
    let best: number | null = null;
    let bestDistance = Infinity;
    for (let dz = -ring; dz <= ring; dz += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const cx = sx + dx;
        const cz = sz + dz;
        if (cx < 0 || cz < 0 || cx >= SIZE || cz >= SIZE) continue;
        const index = cz * SIZE + cx;
        if (!passable(g, index, level, mode)) continue;
        const d = Math.hypot(cellX(index) - x, cellZ(index) - z);
        if (d < bestDistance) {
          bestDistance = d;
          best = index;
        }
      }
    }
    if (best !== null) return { x: cellX(best), z: cellZ(best) };
  }
  return null;
}

/* -------------------------------- A* ------------------------------- */

const gScore = new Float32Array(COUNT);
const cameFrom = new Int32Array(COUNT);
const stamp = new Uint32Array(COUNT);
const closed = new Uint32Array(COUNT);
let generation = 0;

/** Binary min-heap of cell indices keyed by f-score. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    let i = this.items.length;
    this.items.push(item);
    this.keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= key) break;
      this.items[i] = this.items[parent];
      this.keys[i] = this.keys[parent];
      i = parent;
    }
    this.items[i] = item;
    this.keys[i] = key;
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop() as number;
    const lastKey = this.keys.pop() as number;
    const n = this.items.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= n) break;
      if (child + 1 < n && this.keys[child + 1] < this.keys[child]) child += 1;
      if (this.keys[child] >= lastKey) break;
      this.items[i] = this.items[child];
      this.keys[i] = this.keys[child];
      i = child;
    }
    this.items[i] = lastItem;
    this.keys[i] = lastKey;
    return top;
  }
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/** Swimming is slow and tiring: a walker goes a good way round to keep out of it. */
const SWIM_COST = 6;

/** Trails are cheap, wading is costly, so walkers keep to paths and dry ground. */
function cellCost(g: NavGrid, index: number, level: number, mode: NavMode): number {
  if (mode === 'canoe') return 1;
  const depth = level - g.ground[index];
  if (deep(g, index, level)) return SWIM_COST;
  const wet = !g.deck[index] && depth > 0.15 ? 1.6 + depth * 2 : 0;
  return (g.trail[index] || g.deck[index] ? 1 : 1.45) + wet;
}

function rebuild(goal: number, start: number): number[] {
  const cells: number[] = [];
  for (let at = goal; at !== start; at = cameFrom[at]) cells.push(at);
  cells.reverse();
  return cells;
}

function lineClear(g: NavGrid, from: number, to: number, level: number, mode: NavMode): boolean {
  const ax = cellX(from);
  const az = cellZ(from);
  const bx = cellX(to);
  const bz = cellZ(to);
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.5));
  let previous = from;
  for (let i = 1; i <= steps; i += 1) {
    const index = cellIndex(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps);
    if (index === previous) continue;
    if (!passable(g, index, level, mode) || !canStep(g, previous, index, level, mode)) return false;
    if (mode === 'swim' && deep(g, index, level) && !deep(g, from, level) && !deep(g, to, level)) return false;
    if (mode === 'foot' && !g.trail[index] !== !g.trail[from] && g.trail[to]) return false;
    previous = index;
  }
  return true;
}

/** Drops waypoints that can be skipped in a straight, clear line. */
function smooth(g: NavGrid, start: number, cells: number[], level: number, mode: NavMode): number[] {
  const kept: number[] = [];
  let anchor = start;
  let i = 0;
  while (i < cells.length) {
    let reach = i;
    const limit = Math.min(cells.length - 1, i + 24);
    for (let j = limit; j > i; j -= 1) {
      if (lineClear(g, anchor, cells[j], level, mode)) {
        reach = j;
        break;
      }
    }
    kept.push(cells[reach]);
    anchor = cells[reach];
    i = reach + 1;
  }
  return kept;
}

export interface PathOptions {
  level: number;
  mode?: NavMode;
  /** Give up after expanding this many cells. */
  maxExpand?: number;
}

/**
 * Shortest route between two points as a flat list x0, z0, x1, z1, ...
 * Returns null when the goal is cut off at this water level.
 */
export function findPath(from: Vec2, to: Vec2, options: PathOptions): number[] | null {
  const g = grid();
  const mode = options.mode ?? 'foot';
  const startAt = nearestPassable(from.x, from.z, options.level, mode, 6);
  const goalAt = nearestPassable(to.x, to.z, options.level, mode, 10);
  if (!startAt || !goalAt) return null;
  const start = cellIndex(startAt.x, startAt.z);
  const goal = cellIndex(goalAt.x, goalAt.z);
  if (start === goal) return [to.x, to.z];
  generation += 1;
  const goalX = goal % SIZE;
  const goalZ = Math.floor(goal / SIZE);
  const open = new Heap();
  gScore[start] = 0;
  stamp[start] = generation;
  open.push(start, 0);
  let expanded = 0;
  const budget = options.maxExpand ?? 140000;
  while (open.size > 0 && expanded < budget) {
    const current = open.pop();
    if (current === goal) return toPoints(smooth(g, start, rebuild(goal, start), options.level, mode), to, goalAt);
    if (closed[current] === generation) continue;
    closed[current] = generation;
    expanded += 1;
    const cx = current % SIZE;
    const cz = Math.floor(current / SIZE);
    for (const [dx, dz, length] of NEIGHBOURS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= SIZE || nz >= SIZE) continue;
      const next = nz * SIZE + nx;
      if (closed[next] === generation || !passable(g, next, options.level, mode) || !canStep(g, current, next, options.level, mode)) continue;
      if (dx !== 0 && dz !== 0 && (!passable(g, cz * SIZE + nx, options.level, mode) || !passable(g, nz * SIZE + cx, options.level, mode))) continue;
      const score = gScore[current] + length * cellCost(g, next, options.level, mode);
      if (stamp[next] === generation && score >= gScore[next]) continue;
      gScore[next] = score;
      stamp[next] = generation;
      cameFrom[next] = current;
      open.push(next, score + Math.hypot(goalX - nx, goalZ - nz));
    }
  }
  return null;
}

function toPoints(cells: number[], to: Vec2, goalAt: Vec2): number[] {
  const points: number[] = [];
  for (const cell of cells) points.push(cellX(cell), cellZ(cell));
  const exact = Math.hypot(to.x - goalAt.x, to.z - goalAt.z) < CELL;
  if (exact && points.length >= 2) {
    points[points.length - 2] = to.x;
    points[points.length - 1] = to.z;
  }
  return points;
}

export function pathLength(path: readonly number[]): number {
  let total = 0;
  for (let i = 2; i < path.length; i += 2) total += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
  return total;
}
