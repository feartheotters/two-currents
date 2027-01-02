/* ================================================================== */
/*  Turns the world's props into things that can be used, and adds     */
/*  the things of the river and forest: fishing stakes, mussel beds    */
/*  and pens, clay banks, arumã cane, copaíba trees to tap, and the drumming root. */
/*  Pure data, worked out from the terrain, the same in every game.    */
/* ================================================================== */

import { BLUFF, ISLAND, PORT, VALLEY_ROUTES } from '../data/places';
import { WATER } from '../data/rules';
import { PROP_USES } from '../data/uses';
import type { Layout } from './layout';
import { polylineDistance } from './math';
import { deckAt, groundHeight } from './terrain';
import { peakWaterLevel } from './water';
import type { ObjectType, Settlement, WorldObject } from './types';

const PEAK = peakWaterLevel();
/** Ground this low is under water by the first evening. */
const FLOOD_POOL = WATER.startLevel + 0.6;
/** Ground this low is under water from the first morning. */
const ALWAYS_WET = WATER.startLevel - 0.3;
/** The weir stands on ground that comes out of the water once the flood has fallen a little over a metre. */
const WEIR_BAR = 1.85;
const level = (x: number, z: number): number => deckAt(x, z) ?? groundHeight(x, z);

export function settlementAt(x: number, z: number): Settlement | null {
  if (Math.hypot(x - BLUFF.x, z - BLUFF.z) < BLUFF.flatRadius + 12) return 'ita_mirim';
  if (Math.hypot(x - PORT.x, z - PORT.z) < 75 || Math.hypot(x - PORT.bayX, z - PORT.bayZ) < 55) return 'igapo_acu';
  return null;
}

function object(id: string, type: ObjectType, label: string, at: { x: number; z: number }, stand: { x: number; z: number }, lift: number, tag = ''): WorldObject {
  return { id, type, x: at.x, z: at.z, lift, yaw: 0, standX: stand.x, standZ: stand.z, label, settlement: settlementAt(at.x, at.z), tag };
}

/** Somewhere to stand beside a thing: on the same footing, clear of walls, as close as that allows. */
function standBeside(layout: Layout, x: number, z: number, toward: { x: number; z: number } | null): { x: number; z: number } {
  const base = level(x, z);
  const first = toward ? Math.atan2(toward.x - x, toward.z - z) : 0;
  let best = { x, z };
  let bestScore = -Infinity;
  for (const reach of [0.85, 1.15, 1.5]) {
    for (let turn = 0; turn < 8; turn += 1) {
      const angle = first + (turn % 2 ? -1 : 1) * Math.ceil(turn / 2) * (Math.PI / 4);
      const spot = { x: x + Math.sin(angle) * reach, z: z + Math.cos(angle) * reach };
      if (Math.abs(level(spot.x, spot.z) - base) > 0.45) continue;
      const score = Math.min(0.5, layout.colliders.clearance(spot.x, spot.z)) - reach * 0.15 - turn * 0.02;
      if (score > bestScore) [best, bestScore] = [spot, score];
    }
  }
  return best;
}

/** The nearest bare ground of a given height to a point, searching outward in rings. */
function shoreNear(layout: Layout, x: number, z: number, height: number, taken: ReadonlyArray<{ x: number; z: number }>, fits: (spot: { x: number; z: number }) => boolean = () => true, reach = 70): { x: number; z: number } | null {
  for (let r = 2; r <= reach; r += 1.5) {
    const steps = Math.max(12, Math.round(r * 2));
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2 + r * 0.37;
      const spot = { x: x + Math.cos(angle) * r, z: z + Math.sin(angle) * r };
      if (Math.abs(spot.x) > 285 || Math.abs(spot.z) > 285 || deckAt(spot.x, spot.z) !== null) continue;
      if (Math.abs(groundHeight(spot.x, spot.z) - height) > 0.12 || layout.colliders.clearance(spot.x, spot.z) < 0.9) continue;
      if (taken.some((other) => Math.hypot(other.x - spot.x, other.z - spot.z) < 7)) continue;
      if (Object.values(VALLEY_ROUTES).some((points) => polylineDistance(spot.x, spot.z, points) < 2.5)) continue;
      if (fits(spot)) return spot;
    }
  }
  return null;
}

/** From a place on the bank, the nearest ground lower than `bed`: by default, water that never dries. */
function waterBelow(x: number, z: number, reach: number, bed = ALWAYS_WET): { x: number; z: number } | null {
  for (let r = 2; r <= reach; r += 0.75) {
    const steps = Math.max(16, Math.round(r * 3));
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2;
      const spot = { x: x + Math.cos(angle) * r, z: z + Math.sin(angle) * r };
      if (deckAt(spot.x, spot.z) === null && groundHeight(spot.x, spot.z) < bed) return spot;
    }
  }
  return null;
}

/** The driest place to stand beside a pen. */
function upBank(layout: Layout, { x, z }: { x: number; z: number }): { x: number; z: number } {
  const places = Array.from({ length: 12 }, (_, i) => ({ x: x + Math.cos(i * 0.5236) * 1.35, z: z + Math.sin(i * 0.5236) * 1.35 })).filter((spot) => layout.colliders.clearance(spot.x, spot.z) > 0.4);
  return places.sort((a, b) => groundHeight(b.x, b.z) - groundHeight(a.x, a.z))[0] ?? { x, z };
}

/** Where the line goes in: the water a fishing stake looks out on. */
export function waterOf(stake: Pick<WorldObject, 'x' | 'z' | 'tag'>): { x: number; z: number } {
  const [x, z] = stake.tag.split(',').map(Number);
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : { x: stake.x, z: stake.z };
}

/** Every prop in and around the houses, from this one in the list on. */
export function addPropObjects(layout: Layout, from: number): void {
  layout.decor.forEach((prop, index) => {
    if (index < from) return;
    const use = PROP_USES[prop.kind];
    const home = layout.buildings.find((b) => b.id === prop.site) ?? null;
    layout.objects.push({ ...object(`${use.type}_${index}`, use.type, use.label, prop, standBeside(layout, prop.x, prop.z, home), prop.lift + use.lift, use.tag ?? ''), yaw: prop.yaw, settlement: home?.settlement ?? settlementAt(prop.x, prop.z) });
  });
}

export function addUseObjects(layout: Layout): void {
  const add = (entry: WorldObject): void => void layout.objects.push(entry);
  addPropObjects(layout, 0);
  layout.racks.forEach((rack, index) => add(object(`drying_rack_${index}`, 'drying', 'Fish-drying rack', rack, standBeside(layout, rack.x, rack.z - 1.2, null), 1.3)));

  // Fishing stakes: one off the end of the pier, the rest on banks that stay dry all through the flood.
  const stakes: Array<{ x: number; z: number }> = [];
  // Off the west corner of the drying deck, clear of the racks.
  const pierEnd = { x: PORT.pierX - 11.6, z: PORT.pierEndZ + 5 };
  const stake = (at: { x: number; z: number }, water: { x: number; z: number }): void => {
    // You stand a step back from the stake, on the landward side.
    const far = Math.hypot(water.x - at.x, water.z - at.z) || 1;
    const stand = { x: at.x - ((water.x - at.x) / far) * 0.8, z: at.z - ((water.z - at.z) / far) * 0.8 };
    add(object(`fishing_spot_${stakes.length}`, 'fishing_spot', 'Fishing stake', at, stand, 1.0, `${water.x.toFixed(1)},${water.z.toFixed(1)}`));
    stakes.push(at);
  };
  stake(pierEnd, { x: pierEnd.x - 4, z: pierEnd.z });
  const banks = [{ x: PORT.x - 14, z: PORT.z - 14 }, { x: -156, z: 40 }, { x: 140, z: 126 }, { x: 0, z: 150 }, { x: ISLAND.x - 6, z: ISLAND.z + 8 }, { x: ISLAND.x + 8, z: ISLAND.z - 6 }, { x: -134, z: -30 }, { x: 60, z: 196 }];
  for (const bank of banks) {
    // The stake stands where the flood, at its height, comes to the knee. On the bluff side the hollows only fill with the flood.
    const bed = bank.x < -100 && bank.z < 100 ? FLOOD_POOL : ALWAYS_WET;
    const stand = shoreNear(layout, bank.x, bank.z, PEAK - 0.45, stakes, (spot) => waterBelow(spot.x, spot.z, 14, bed) !== null);
    const water = stand && waterBelow(stand.x, stand.z, 14, bed);
    if (!stand || !water) continue;
    stake(stand, water);
  }

  // Mussel beds at three heights, so that some can be reached at every stage of the flood. Pens high on the bank, and clay above it.
  const beds: Array<{ x: number; z: number }> = [];
  const place = (type: ObjectType, label: string, near: { x: number; z: number }, height: number, lift: number): void => {
    const spot = shoreNear(layout, near.x, near.z, height, [...beds, ...stakes]);
    if (!spot) return;
    add(object(`${type}_${beds.length}`, type, label, spot, type === 'shell_pen' ? upBank(layout, spot) : spot, lift));
    beds.push(spot);
  };
  const waters = [{ x: PORT.bayX + 30, z: PORT.bayZ - 34 }, { x: ISLAND.x, z: ISLAND.z }, { x: 20, z: 150 }, { x: -150, z: 20 }];
  for (const water of waters) for (const height of [0.35, 1.25, 2.15]) place('shell_bed', 'Mussel bed', water, height, 0.25);
  for (const water of waters.slice(0, 2)) place('shell_pen', 'Mussel pen', water, PEAK - 0.5, 0.5);
  for (const bank of [{ x: -150, z: -20 }, { x: 40, z: 150 }]) place('clay_bank', 'Clay bank', bank, PEAK + 0.6, 0.3);

  // The copaíbas closest to a trail, for their oil.
  const byTrail = (tree: { x: number; z: number }) => Math.min(...Object.values(VALLEY_ROUTES).map((points) => polylineDistance(tree.x, tree.z, points)));
  layout.trees.filter((tree) => tree.species === 'copaiba').sort((a, b) => byTrail(a) - byTrail(b)).slice(0, 6).forEach((tree, index) => {
    const reach = 0.45 * tree.scale + 0.75;
    add(object(`copaiba_${index}`, 'copaiba', 'Copaíba tree', tree, { x: tree.x + Math.sin(tree.yaw) * reach, z: tree.z + Math.cos(tree.yaw) * reach }, 1.2));
  });
  add(object('drum_root', 'drum_root', 'Drumming root', { x: ISLAND.x + 3.4, z: ISLAND.z + 2.6 }, { x: ISLAND.x + 4.6, z: ISLAND.z + 3.5 }, 1.2));

  // What the story after the flood needs: wood the river left on the island, a place for a roof, a place for a feast, and the gravel bar where a weir can stand.
  const isle = (dx: number, dz: number) => ({ x: ISLAND.x + dx, z: ISLAND.z + dz });
  add(object('island_driftwood', 'driftwood', 'Driftwood', isle(11.5, 1.5), isle(10.4, 1), 0.5));
  add(object('island_shelter', 'shelter_site', 'Level ground between the roots', isle(-9, 4.5), isle(-7.4, 3.6), 1.1));
  add(object('island_feast', 'feast_site', 'Leaves by the fire', isle(8.4, -8.8), isle(7.5, -7.7), 0.3));
  // A pen on the island's own shore, where the flood at its height comes to the knee.
  for (let r = 14; r < 40; r += 0.25) {
    const spot = isle(Math.sin(0.35) * r, Math.cos(0.35) * r);
    if (groundHeight(spot.x, spot.z) > PEAK - 0.5) continue;
    add(object('shell_pen_island', 'shell_pen', 'Mussel pen', spot, isle(Math.sin(0.35) * (r - 1.35), Math.cos(0.35) * (r - 1.35)), 0.5));
    break;
  }
  const bar = shoreNear(layout, 146, 134, WEIR_BAR, [...beds, ...stakes], (spot) => waterBelow(spot.x, spot.z, 12, WEIR_BAR - 1.1) !== null);
  const pool = bar && waterBelow(bar.x, bar.z, 12, WEIR_BAR - 1.1);
  // Arumã grows in wet ground above the flood. After everything else, so that nothing already placed moves.
  let stands = 0;
  for (const near of [{ x: PORT.x + 34, z: PORT.z - 22 }, { x: PORT.x - 30, z: PORT.z - 26 }, { x: -150, z: -38 }, { x: -30, z: 140 }, { x: 120, z: 120 }, { x: ISLAND.x + 10, z: ISLAND.z + 12 }]) {
    const spot = shoreNear(layout, near.x, near.z, PEAK + 0.35, [...beds, ...stakes]);
    if (!spot) continue;
    add(object(`aruma_${stands}`, 'aruma', 'Arumã cane', spot, standBeside(layout, spot.x, spot.z, near), 1.0));
    beds.push(spot);
    stands += 1;
  }
  if (bar && pool) add(object('ford_weir', 'weir_site', 'Gravel bar at the ford', bar, bar, 0.8, `${pool.x.toFixed(1)},${pool.z.toFixed(1)}`));
}
