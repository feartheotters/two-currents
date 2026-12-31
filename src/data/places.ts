/* ================================================================== */
/*  Where things are. x runs east, z south. The first valley, with the */
/*  two towns and the island, is the 600 m in the middle. The places   */
/*  beyond it are in data/regions. The terrain, the layout generator,  */
/*  nav and tests all read this.                                       */
/* ================================================================== */

import type { Vec2 } from '../sim/math';
import { apart } from './planet';
import { REGIONS } from './regions';

export { WORLD_HALF, WORLD_SIZE, VALLEY_HALF } from './planet';

/** Itá-Mirim: upland bluff town. */
export const BLUFF = { x: -150, z: -165, flatRadius: 88, fall: 40, height: 14, plazaRadius: 22, ringRadius: 34, palisadeRadius: 52, ditchRadius: 57.5 };

/** Igapó-Açu: stilt port over the blackwater bay. */
export const PORT = { x: -165, z: 148, padRadius: 34, bayX: -165, bayZ: 198, bayRadius: 36, deckHeight: 3.6, pierX: -165, pierStartZ: 150, pierEndZ: 226 };

/** Island of the Great Samaúma, in the confluence basin. */
export const ISLAND = { x: 186, z: 180, flatRadius: 16, fall: 22, height: 5.2, arriveRadius: 30 };

export const BASIN = { x: 218, z: 218, inner: 72, outer: 102 };

/** The first valley's own routes. The forest there was planted round these, so they stay as they are. */
export const VALLEY_ROUTES: Record<string, Vec2[]> = {
  causeway: [{ x: -160, z: 126 }, { x: -157, z: 60 }, { x: -154, z: 0 }, { x: -152, z: -40 }],
  ridge: [{ x: -62, z: -165 }, { x: 0, z: -140 }, { x: 70, z: -100 }, { x: 112, z: -25 }, { x: 126, z: 55 }, { x: 130, z: 114 }],
  ford: [{ x: 130, z: 114 }, { x: 148, z: 138 }, { x: 165, z: 159 }],
  portage: [{ x: -135, z: 150 }, { x: -60, z: 152 }, { x: 20, z: 150 }, { x: 80, z: 132 }, { x: 118, z: 84 }, { x: 126, z: 55 }],
  bluff_south: [{ x: -152, z: -40 }, { x: -150, z: -113 }, { x: -150, z: -143 }],
  bluff_east: [{ x: -62, z: -165 }, { x: -98, z: -165 }, { x: -128, z: -165 }],
  /** Canoe line through the flooded forest, port bay to the bluff foot. */
  igapo_channel: [{ x: -140, z: 176 }, { x: -118, z: 120 }, { x: -122, z: 40 }, { x: -134, z: -30 }],
  /** Canoe line down the blackwater river to the island's south shore. */
  river_run: [{ x: -150, z: 236 }, { x: 0, z: 244 }, { x: 120, z: 240 }, { x: 178, z: 214 }],
};

/** Named routes. Flood gating and the companion's planning use these. */
export const ROUTES: Record<string, Vec2[]> = Object.assign({}, VALLEY_ROUTES, ...REGIONS.map((region) => region.trails ?? {}));

const VALLEY_TRAILS = ['causeway', 'ridge', 'ford', 'portage', 'bluff_south', 'bluff_east'];
export const TRAILS: readonly string[] = [...VALLEY_TRAILS, ...REGIONS.flatMap((region) => Object.keys(region.trails ?? {}))];

export const SETTLEMENT_SPAWN = {
  yara: { x: -165, z: 146, yaw: 0 },
  kaue: { x: -150, z: -150, yaw: 0 },
} as const;

/** Named places, for rumours ("seen near …") and scene camera targets. */
export const LANDMARKS: ReadonlyArray<{ id: string; name: string; x: number; z: number; /** Outside the first valley. */ far?: boolean }> = [
  { id: 'bluff', name: 'the plaza of Itá-Mirim', x: BLUFF.x, z: BLUFF.z },
  { id: 'port', name: 'the landing at Igapó-Açu', x: PORT.x, z: PORT.z },
  { id: 'pier', name: 'the stilt houses', x: PORT.pierX, z: 195 },
  { id: 'causeway', name: 'the old causeway', x: -156, z: 40 },
  { id: 'ridge_west', name: 'the western ridge trail', x: -20, z: -145 },
  { id: 'ridge_east', name: 'the eastern ridge trail', x: 105, z: -40 },
  { id: 'ford', name: 'the gravel ford', x: 140, z: 126 },
  { id: 'portage', name: 'the portage flats', x: 0, z: 150 },
  { id: 'river', name: 'the blackwater river', x: 20, z: 244 },
  { id: 'island', name: 'the Island of the Great Samaúma', x: ISLAND.x, z: ISLAND.z },
  ...REGIONS.map(({ id, place, x, z }) => ({ id, name: place, x, z, far: true })),
];

export function nearestLandmark(x: number, z: number): { id: string; name: string; x: number; z: number } {
  let best = LANDMARKS[0];
  for (const mark of LANDMARKS) {
    if (apart(mark, { x, z }) < apart(best, { x, z })) best = mark;
  }
  return best;
}
