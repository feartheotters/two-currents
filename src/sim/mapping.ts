/* ================================================================== */
/*  The map's memory: which ground has been walked, the pin, and the   */
/*  last rumour of the other lover. Pure; the picture is drawn in the  */
/*  overlay from this and from the terrain.                            */
/* ================================================================== */

import { WORLD_HALF } from '../data/places';
import { groundHeight } from './terrain';
import type { CharId, GameState, MapRecord } from './types';

/** The world is cut into this many cells a side. 30 fits a row in one number. */
export const MAP_CELLS = 30;
export const MAP_CELL = (WORLD_HALF * 2) / MAP_CELLS;
export const MAP_TOOL = 'bark_map';
/** How far a walker sees for the map, and how much farther from high ground. */
const SIGHT = { near: 34, perMetreUp: 4.5, far: 110 };

export function emptyMap(): MapRecord {
  return { seen: new Array<number>(MAP_CELLS).fill(0), pin: null, rumour: null };
}

export function hasMap(state: GameState, charId: CharId): boolean {
  return state.characters[charId].tools.includes(MAP_TOOL);
}

const cellOf = (v: number): number => Math.min(MAP_CELLS - 1, Math.max(0, Math.floor((v + WORLD_HALF) / MAP_CELL)));

export function isSeen(map: MapRecord, x: number, z: number): boolean {
  return ((map.seen[cellOf(z)] ?? 0) & (1 << cellOf(x))) !== 0;
}

/** Share of the world walked, 0 to 1. */
export function seenShare(map: MapRecord): number {
  let count = 0;
  for (let row of map.seen) for (; row !== 0; row &= row - 1) count += 1;
  return count / (MAP_CELLS * MAP_CELLS);
}

/** How far the map fills in around someone standing here. A hilltop shows more. */
export function sightFrom(x: number, z: number, waterLevel: number): number {
  return Math.min(SIGHT.far, SIGHT.near + Math.max(0, groundHeight(x, z) - Math.max(waterLevel, 0) - 2) * SIGHT.perMetreUp);
}

/** Marks the ground around a point as walked. True if anything new came into view. */
export function reveal(map: MapRecord, x: number, z: number, radius: number): boolean {
  let fresh = false;
  for (let j = cellOf(z - radius); j <= cellOf(z + radius); j += 1) {
    for (let i = cellOf(x - radius); i <= cellOf(x + radius); i += 1) {
      const [cx, cz] = [(i + 0.5) * MAP_CELL - WORLD_HALF, (j + 0.5) * MAP_CELL - WORLD_HALF];
      if (Math.hypot(cx - x, cz - z) > radius + MAP_CELL * 0.5) continue;
      const bit = 1 << i;
      if (((map.seen[j] ?? 0) & bit) !== 0) continue;
      map.seen[j] = (map.seen[j] ?? 0) | bit;
      fresh = true;
    }
  }
  return fresh;
}

/** Puts the pin down, or takes it up with null. Kept inside the world. */
export function setPin(map: MapRecord, at: { x: number; z: number } | null): void {
  const clamp = (v: number) => Math.min(WORLD_HALF - 2, Math.max(-WORLD_HALF + 2, v));
  map.pin = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: clamp(at.x), z: clamp(at.z) } : null;
}

/** Metres to the pin and the compass bearing to it, in radians from north (-z), turning east. */
export function toPin(map: MapRecord, x: number, z: number): { distance: number; bearing: number } | null {
  if (!map.pin) return null;
  const [dx, dz] = [map.pin.x - x, map.pin.z - z];
  return { distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) };
}
