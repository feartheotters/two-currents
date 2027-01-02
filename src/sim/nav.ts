/* ================================================================== */
/*  Navigation: a 1.25 m grid right round the world with A* on top.    */
/*  Static facts (height, decks, walls, trails) are baked once. The    */
/*  flood is not baked: every search takes the current water level,    */
/*  so rising water closes foot paths and opens canoe paths by itself. */
/* ================================================================== */

import { gap, WORLD_HALF, WORLD_SIZE, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { UNDER_DECK } from './colliders';
import { getLayout } from './layout';
import { distance, type Vec2 } from './math';
import { distanceTo, standingNear } from './solids';
import { deckAt, groundHeight, listDecks, trailDistance } from './terrain';

const CELL = 1.25;
/** Cells each way round the world. */
const SIZE = Math.round(WORLD_SIZE / CELL);
const COUNT = SIZE * SIZE;
/** Cells a side of a tile. The grid is worked out a tile at a time, the first time anyone needs that ground, and numbered tile by tile so that only what is used takes up memory. */
const TILE = 44;
const TILES = SIZE / TILE;
const TILE_CELLS = TILE * TILE;
/** Walls block every cell whose centre is within this distance. */
const WALL_MARGIN = 0.9;
/** Largest height change between neighbouring cells a walker can take. */
const MAX_STEP = 0.62;
const DECK_STEP = 0.36;

/** 'swim' is on foot, and swimming where it is too deep to stand. 'under' is the same with every deck overhead: between its stilts, and never up on it. */
export type NavMode = 'foot' | 'canoe' | 'swim' | 'under';

interface NavGrid {
  ground: Float32Array;
  /** Standing height: deck top where there is a deck, else ground. */
  surface: Float32Array;
  deck: Uint8Array;
  /** ABOVE for someone at ground or deck height, BELOW for someone underneath the decks. */
  blocked: Uint8Array;
  trail: Uint8Array;
  /** Something from solids.ts stands there. */
  met: Uint8Array;
}

const ABOVE = 1;
const BELOW = 2;

/* ------------------------------ Baking ----------------------------- */

const column = (index: number): number => (Math.floor(index / TILE_CELLS) % TILES) * TILE + ((index % TILE_CELLS) % TILE);
const row = (index: number): number => Math.floor(index / (TILE_CELLS * TILES)) * TILE + Math.floor((index % TILE_CELLS) / TILE);
const around = (cell: number, size: number): number => (cell < 0 ? cell + size : cell >= size ? cell - size : cell);

/** The number of a cell. Up to once round the world out of range is brought back in. */
function indexOf(cellAcross: number, cellDown: number): number {
  const [cx, cz] = [around(cellAcross, SIZE), around(cellDown, SIZE)];
  const [tx, tz] = [Math.floor(cx / TILE), Math.floor(cz / TILE)];
  return (tz * TILES + tx) * TILE_CELLS + (cz - tz * TILE) * TILE + (cx - tx * TILE);
}

function cellX(index: number): number {
  return (column(index) + 0.5) * CELL - WORLD_HALF;
}

function cellZ(index: number): number {
  return (row(index) + 0.5) * CELL - WORLD_HALF;
}

function cellIndex(x: number, z: number): number {
  return indexOf(Math.floor((wrap(x) + WORLD_HALF) / CELL), Math.floor((wrap(z) + WORLD_HALF) / CELL));
}

const baked = new Uint8Array(TILES * TILES);
let doorways: Set<number> | null = null;

/** Cells along the doorways, kept open so paths can pass through thin walls. */
function openCells(): Set<number> {
  if (doorways) return doorways;
  doorways = new Set();
  for (const door of getLayout().doors) {
    for (let t = 0; t <= 1.0001; t += 0.1) doorways.add(cellIndex(door.ax + (door.bx - door.ax) * t, door.az + (door.bz - door.az) * t));
  }
  return doorways;
}

/** Whether a point lies so near a deck that something on its edge could be in the way. */
function deckNear(x: number, z: number): boolean {
  return listDecks().some((deck) => x > deck.x0 - WALL_MARGIN && x < deck.x1 + WALL_MARGIN && z > deck.z0 - WALL_MARGIN && z < deck.z1 + WALL_MARGIN);
}

/** Works out a tile, or some of its cells. */
function bakeTile(g: NavGrid, tile: number, from = 0, to = TILE_CELLS): void {
  if (to === TILE_CELLS) baked[tile] = 1;
  const { colliders } = getLayout();
  const doors = openCells();
  for (let index = tile * TILE_CELLS + from; index < tile * TILE_CELLS + to; index += 1) {
    const [x, z] = [cellX(index), cellZ(index)];
    const ground = groundHeight(x, z);
    const deck = deckAt(x, z);
    g.ground[index] = ground;
    g.surface[index] = deck !== null && deck > ground ? deck : ground;
    g.deck[index] = deck !== null && deck > ground ? 1 : 0;
    const near = (y?: number): boolean => colliders.clearance(x, z, true, y) < WALL_MARGIN - 0.25;
    const height = g.surface[index];
    const met = standingNear(x, z).some((solid) => solid.wide && height < solid.high && height + 1.7 > solid.low && distanceTo(solid, x, z) < MOTOR.radius);
    const above = !doors.has(index) && near();
    g.met[index] = met ? 1 : 0;
    // Colliders out in the open are the same for both.
    const below = g.deck[index] === 1 || deckNear(x, z) ? near(-Infinity) : above;
    g.blocked[index] = (above ? ABOVE : 0) | (below ? BELOW : 0);
    g.trail[index] = trailDistance(x, z, 2.2) < 2.2 ? 1 : 0;
  }
}

let made: NavGrid | null = null;

function grid(): NavGrid {
  if (made) return made;
  made = { ground: new Float32Array(COUNT), surface: new Float32Array(COUNT), deck: new Uint8Array(COUNT), blocked: new Uint8Array(COUNT), trail: new Uint8Array(COUNT), met: new Uint8Array(COUNT) };
  return made;
}

/** Cells worked out ahead in one go: a small part of a frame. */
const AHEAD = 90;
let begun = { tile: -1, cells: 0 };

/** Works out a little of the nearest ground to a point that has not been yet, so that whoever sets off does not wait for it. True if there was any within two tiles. */
export function readyGround(x: number, z: number): boolean {
  const g = grid();
  const [cx, cz] = [Math.floor((wrap(x) + WORLD_HALF) / CELL / TILE), Math.floor((wrap(z) + WORLD_HALF) / CELL / TILE)];
  for (let ring = 0; ring <= 2; ring += 1) {
    for (let dz = -ring; dz <= ring; dz += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        const tile = around(cz + dz, TILES) * TILES + around(cx + dx, TILES);
        if (baked[tile]) continue;
        if (begun.tile !== tile) begun = { tile, cells: 0 };
        const to = Math.min(TILE_CELLS, begun.cells + AHEAD);
        bakeTile(g, tile, begun.cells, to);
        begun.cells = to;
        return true;
      }
    }
  }
  return false;
}

/* ---------------------------- Passability -------------------------- */

function passable(g: NavGrid, index: number, level: number, mode: NavMode): boolean {
  const tile = Math.floor(index / TILE_CELLS);
  if (!baked[tile]) bakeTile(g, tile);
  if (g.blocked[index] & (mode === 'under' ? BELOW : ABOVE)) return false;
  if (mode === 'under') return !g.deck[index] || g.surface[index] - Math.max(g.ground[index], level - MOTOR.swimSubmerge) >= UNDER_DECK;
  const depth = level - g.ground[index];
  if (mode === 'canoe') return !g.deck[index] && depth >= MOTOR.canoeDraft;
  return mode === 'swim' || g.deck[index] === 1 || depth <= MOTOR.wadeDepth;
}

/** Whether someone here is up on a deck. */
function boarded(g: NavGrid, index: number, mode: NavMode): boolean {
  return mode !== 'under' && g.deck[index] === 1;
}

/** Water over a walker's depth, with no deck for them to walk on. */
function deep(g: NavGrid, index: number, level: number, mode: NavMode): boolean {
  const tile = Math.floor(index / TILE_CELLS);
  if (!baked[tile]) bakeTile(g, tile);
  return !boarded(g, index, mode) && level - g.ground[index] > MOTOR.wadeDepth;
}

/** Whether a point is water too deep to stand in. */
export function isDeep(x: number, z: number, level: number, mode: NavMode = 'swim'): boolean {
  return deep(grid(), cellIndex(x, z), level, mode);
}

function canStep(g: NavGrid, from: number, to: number, level: number, mode: NavMode): boolean {
  if (mode === 'canoe') return true;
  // A swimmer is held up by the water, so the shape of the river bed does not matter.
  const height = (index: number): number => {
    const stands = mode === 'under' ? g.ground[index] : g.surface[index];
    return mode === 'foot' ? stands : Math.max(stands, level - MOTOR.wadeDepth);
  };
  const rise = Math.abs(height(to) - height(from));
  const acrossDeckEdge = mode !== 'under' && g.deck[from] !== g.deck[to];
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
  const sx = column(start);
  const sz = row(start);
  for (let ring = 0; ring <= maxRings; ring += 1) {
    let best: number | null = null;
    let bestDistance = Infinity;
    for (let dz = -ring; dz <= ring; dz += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const index = indexOf(sx + dx, sz + dz);
        if (!passable(g, index, level, mode)) continue;
        const d = distance(cellX(index), cellZ(index), x, z);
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

/** Past a fire, a rack or a root there is always a way, if a narrow one, so cells with one in them are not shut. */
const MET_COST = 7;

/** Trails are cheap, wading is costly, so walkers keep to paths and dry ground. */
function cellCost(g: NavGrid, index: number, level: number, mode: NavMode): number {
  if (mode === 'canoe') return 1;
  const depth = level - g.ground[index];
  if (deep(g, index, level, mode)) return SWIM_COST;
  const wet = !boarded(g, index, mode) && depth > 0.15 ? 1.6 + depth * 2 : 0;
  return (g.trail[index] || boarded(g, index, mode) ? 1 : 1.45) + wet + g.met[index] * MET_COST;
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
  const [dx, dz] = [gap(cellX(to) - ax), gap(cellZ(to) - az)];
  const steps = Math.ceil(Math.hypot(dx, dz) / (CELL * 0.5));
  let previous = from;
  for (let i = 1; i <= steps; i += 1) {
    const index = cellIndex(ax + (dx * i) / steps, az + (dz * i) / steps);
    if (index === previous) continue;
    if (!passable(g, index, level, mode) || !canStep(g, previous, index, level, mode)) return false;
    if (g.met[index] && index !== to && (mode === 'foot' || mode === 'swim')) return false;
    if (mode !== 'foot' && mode !== 'canoe' && deep(g, index, level, mode) && !deep(g, from, level, mode) && !deep(g, to, level, mode)) return false;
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
  const [goalX, goalZ] = [column(goal), row(goal)];
  const left = (from: number, to: number): number => Math.min(Math.abs(to - from), SIZE - Math.abs(to - from));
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
    const [cx, cz] = [column(current), row(current)];
    for (const [dx, dz, length] of NEIGHBOURS) {
      const nx = around(cx + dx, SIZE);
      const nz = around(cz + dz, SIZE);
      const next = indexOf(nx, nz);
      if (closed[next] === generation || !passable(g, next, options.level, mode) || !canStep(g, current, next, options.level, mode)) continue;
      if (dx !== 0 && dz !== 0 && (!passable(g, indexOf(nx, cz), options.level, mode) || !passable(g, indexOf(cx, nz), options.level, mode))) continue;
      const score = gScore[current] + length * cellCost(g, next, options.level, mode);
      if (stamp[next] === generation && score >= gScore[next]) continue;
      gScore[next] = score;
      stamp[next] = generation;
      cameFrom[next] = current;
      open.push(next, score + Math.hypot(left(nx, goalX), left(nz, goalZ)));
    }
  }
  return null;
}

function toPoints(cells: number[], to: Vec2, goalAt: Vec2): number[] {
  const points: number[] = [];
  for (const cell of cells) points.push(cellX(cell), cellZ(cell));
  const exact = distance(to.x, to.z, goalAt.x, goalAt.z) < CELL;
  if (exact && points.length >= 2) {
    points[points.length - 2] = to.x;
    points[points.length - 1] = to.z;
  }
  return points;
}

export function pathLength(path: readonly number[]): number {
  let total = 0;
  for (let i = 2; i < path.length; i += 2) total += distance(path[i - 2], path[i - 1], path[i], path[i + 1]);
  return total;
}
