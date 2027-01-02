/* ================================================================== */
/*  The map's memory: which ground has been walked, the pin, and the   */
/*  last rumour of the other lover. Pure; the picture is drawn in the  */
/*  overlay from this and from the terrain.                            */
/* ================================================================== */

import { gap, WORLD_HALF, WORLD_SIZE, wrap } from '../data/planet';
import { groundHeight } from './terrain';
import type { CharId, GameState, MapRecord } from './types';

/** Metres a side of one square of the map. Saves are counted in these, so it stays as it is when the world grows. */
export const MAP_CELL = 20;
/** The world is cut into this many squares a side. */
export const MAP_CELLS = WORLD_SIZE / MAP_CELL;
/** Squares kept in one number. */
const BITS = 30;
/** Numbers to a row. */
const WORDS = Math.ceil(MAP_CELLS / BITS);
export const MAP_TOOL = 'bark_map';
/** How far a walker sees for the map, and how much farther from high ground. */
const SIGHT = { near: 34, perMetreUp: 4.5, far: 110 };

export function emptyMap(): MapRecord {
  return { seen: new Array<number>(MAP_CELLS * WORDS).fill(0), pin: null, rumour: null, hearths: [] };
}

export function hasMap(state: GameState, charId: CharId): boolean {
  return state.characters[charId].tools.includes(MAP_TOOL);
}

const cellOf = (v: number): number => Math.min(MAP_CELLS - 1, Math.floor((wrap(v) + WORLD_HALF) / MAP_CELL));
const wordOf = (i: number, j: number): number => j * WORDS + Math.floor(i / BITS);

export function isSeenCell(map: MapRecord, i: number, j: number): boolean {
  return ((map.seen[wordOf(i, j)] ?? 0) & (1 << i % BITS)) !== 0;
}

export function isSeen(map: MapRecord, x: number, z: number): boolean {
  return isSeenCell(map, cellOf(x), cellOf(z));
}

/** Share of the world walked, 0 to 1. */
export function seenShare(map: MapRecord): number {
  let count = 0;
  for (let word of map.seen) for (; word !== 0; word &= word - 1) count += 1;
  return count / (MAP_CELLS * MAP_CELLS);
}

/** How far the map fills in around someone standing here. A hilltop shows more. */
export function sightFrom(x: number, z: number, waterLevel: number): number {
  return Math.min(SIGHT.far, SIGHT.near + Math.max(0, groundHeight(x, z) - Math.max(waterLevel, 0) - 2) * SIGHT.perMetreUp);
}

/** Marks the ground around a point as walked. True if anything new came into view. */
export function reveal(map: MapRecord, x: number, z: number, radius: number): boolean {
  let fresh = false;
  const reach = Math.min(MAP_CELLS / 2, Math.ceil(radius / MAP_CELL) + 1);
  for (let dj = -reach; dj <= reach; dj += 1) {
    for (let di = -reach; di <= reach; di += 1) {
      const [i, j] = [cellOf(x + di * MAP_CELL), cellOf(z + dj * MAP_CELL)];
      const [cx, cz] = [(i + 0.5) * MAP_CELL - WORLD_HALF, (j + 0.5) * MAP_CELL - WORLD_HALF];
      if (Math.hypot(gap(cx - x), gap(cz - z)) > radius + MAP_CELL * 0.5 || isSeenCell(map, i, j)) continue;
      map.seen[wordOf(i, j)] |= 1 << i % BITS;
      fresh = true;
    }
  }
  return fresh;
}

/** Fits what was walked in a smaller world into this one. The old land is still in the middle of it. */
export function refit(seen: unknown): number[] {
  const { seen: fitted } = emptyMap();
  if (!Array.isArray(seen) || !seen.every(Number.isInteger)) return fitted;
  if (seen.length === fitted.length) return seen;
  let side = BITS;
  while (side < MAP_CELLS && side * Math.ceil(side / BITS) !== seen.length) side += 1;
  if (side >= MAP_CELLS) return fitted;
  const [words, shift] = [Math.ceil(side / BITS), Math.floor((MAP_CELLS - side) / 2)];
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) if (seen[j * words + Math.floor(i / BITS)] & (1 << i % BITS)) fitted[wordOf(i + shift, j + shift)] |= 1 << (i + shift) % BITS;
  }
  return fitted;
}

/** Puts the pin down, or takes it up with null. */
export function setPin(map: MapRecord, at: { x: number; z: number } | null): void {
  map.pin = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: wrap(at.x), z: wrap(at.z) } : null;
}

/** Metres to the pin and the compass bearing to it, in radians from north (-z), turning east. */
export function toPin(map: MapRecord, x: number, z: number): { distance: number; bearing: number } | null {
  if (!map.pin) return null;
  const [dx, dz] = [gap(map.pin.x - x), gap(map.pin.z - z)];
  return { distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) };
}
