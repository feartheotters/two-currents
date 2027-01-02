/* ================================================================== */
/*  World layout. Generates, from the fixed world seed, everything     */
/*  that stands on the terrain: buildings, decks, palisade, trees,     */
/*  posts, hearths, hammocks, canoes, forage plants and work spots.    */
/*  The simulation reads it for collision and targets; the view reads  */
/*  the same data to build meshes. Pure data, no three.js.             */
/* ================================================================== */

import { BLUFF, ISLAND, PORT, ROUTES, SETTLEMENT_SPAWN, VALLEY_ROUTES } from '../data/places';
import { gap, wrap } from '../data/planet';
import { WORLD_SEED } from '../data/rules';
import type { Boulder } from './boulders';
import { ColliderField } from './colliders';
import { addDecorColliders, buildDecor, type DecorDef } from './decor';
import { distance, pointAlong, polylineDistance, polylineLength, type Vec2 } from './math';
import { createRng } from './rng';
import { addDeadwood } from './deadwood';
import { addUseObjects } from './useObjects';
import { deckAt, groundHeight, registerDeck, riverMask, type Deck } from './terrain';
import type { ObjectType, Settlement, WorldObject } from './types';
import { addWilds, clearFarTrails } from './wilds';

/* ------------------------------ Shapes ----------------------------- */

export interface BuildingDef {
  id: string;
  kind: 'maloca' | 'stilt_house';
  /** Null for a house that belongs to neither town. */
  settlement: Settlement | null;
  x: number;
  z: number;
  /** Direction of the long axis, radians from +x toward +z. */
  theta: number;
  halfLength: number;
  halfWidth: number;
  /** Floor height: ground for malocas, deck height for stilt houses. */
  floorY: number;
}

/** 'felled' was cut for a trail: there is nothing there, but it keeps its number. */
export type Species = 'great_samauma' | 'samauma' | 'canopy' | 'igapo_tree' | 'acai' | 'peach_palm' | 'cacao' | 'copaiba' | 'manioc' | 'felled';

export interface TreeDef {
  species: Species;
  x: number;
  z: number;
  scale: number;
  yaw: number;
}

/** A ladder down the edge of a high deck, to a canoe moored below. */
export interface LadderDef {
  /** On the edge of the deck. */
  x: number;
  z: number;
  /** Height of the deck. */
  top: number;
  /** The way out over the water. */
  outX: number;
  outZ: number;
}

export interface CanoeDef {
  id: string;
  x: number;
  z: number;
  yaw: number;
}

export interface Layout {
  buildings: BuildingDef[];
  decks: Deck[];
  trees: TreeDef[];
  /** The first of the trees outside the valley (wilds.ts). */
  wildFrom: number;
  lilies: Vec2[];
  /** Stones too big to step over: middle, and half the width. */
  boulders: Boulder[];
  /** Palisade post positions (visual) on the ring. */
  palisade: Vec2[];
  racks: Array<{ x: number; z: number; y: number; yaw: number }>;
  /** Doorway centre lines, outside to inside. Nav keeps these open. */
  doors: Array<{ ax: number; az: number; bx: number; bz: number }>;
  canoes: CanoeDef[];
  ladders: LadderDef[];
  objects: WorldObject[];
  /** Pots, baskets, firewood, looms. Scenery with colliders, not targets. */
  decor: DecorDef[];
  colliders: ColliderField;
}

/* ----------------------------- Helpers ----------------------------- */

/** Building-local (lx along the long axis, lz across it) to world. */
export function toWorld(b: { x: number; z: number; theta: number }, lx: number, lz: number): Vec2 {
  const c = Math.cos(b.theta);
  const s = Math.sin(b.theta);
  return { x: b.x + lx * c - lz * s, z: b.z + lx * s + lz * c };
}

interface ObjectSpec {
  id: string;
  type: ObjectType;
  at: Vec2;
  stand: Vec2;
  label: string;
  lift?: number;
  yaw?: number;
  settlement?: Settlement | null;
  tag?: string;
}

export function makeObject(spec: ObjectSpec): WorldObject {
  return {
    id: spec.id,
    type: spec.type,
    x: spec.at.x,
    z: spec.at.z,
    lift: spec.lift ?? 1.2,
    yaw: spec.yaw ?? 0,
    standX: spec.stand.x,
    standZ: spec.stand.z,
    label: spec.label,
    settlement: spec.settlement ?? null,
    tag: spec.tag ?? '',
  };
}

/* ----------------------------- Itá-Mirim --------------------------- */

const MALOCA_COUNT = 8;
const MALOCA = { halfLength: 7.5, halfWidth: 4, doorHalf: 1.15 };

/** A longhouse with its walls, doors, hearth and hammocks. `theta` is the way of its long side; the front door is on its local +z. */
export function addMaloca(layout: Layout, place: Pick<BuildingDef, 'id' | 'x' | 'z' | 'theta' | 'settlement'>): void {
  const b: BuildingDef = { ...place, kind: 'maloca', halfLength: MALOCA.halfLength, halfWidth: MALOCA.halfWidth, floorY: groundHeight(place.x, place.z) };
  layout.buildings.push(b);

  // Oval wall, open at the plaza door (local +z) and the back door (local -z).
  const steps = 24;
  for (let i = 0; i < steps; i += 1) {
    const t0 = (i / steps) * Math.PI * 2;
    const t1 = ((i + 1) / steps) * Math.PI * 2;
    const midX = Math.cos((t0 + t1) / 2) * b.halfLength;
    if (Math.abs(midX) < MALOCA.doorHalf + 0.5) continue;
    const p0 = toWorld(b, Math.cos(t0) * b.halfLength, Math.sin(t0) * b.halfWidth);
    const p1 = toWorld(b, Math.cos(t1) * b.halfLength, Math.sin(t1) * b.halfWidth);
    layout.colliders.add({ kind: 'segment', ax: p0.x, az: p0.z, bx: p1.x, bz: p1.z, r: 0.22 });
  }

  for (const side of [-1, 1]) {
    const out = toWorld(b, 0, side * (b.halfWidth + 1.8));
    const inside = toWorld(b, 0, side * (b.halfWidth - 1.8));
    layout.doors.push({ ax: out.x, az: out.z, bx: inside.x, bz: inside.z });
  }
  const common = { settlement: b.settlement, tag: b.id };
  layout.objects.push(
    makeObject({ ...common, id: `${b.id}_door`, type: 'doorframe', label: 'Maloca doorframe', at: toWorld(b, MALOCA.doorHalf + 0.15, b.halfWidth), stand: toWorld(b, 0.4, b.halfWidth + 1.3), lift: 1.5 }),
    makeObject({ ...common, id: `${b.id}_hearth`, type: 'hearth', label: 'Hearth', at: toWorld(b, -2.6, 0), stand: toWorld(b, -2.6, 1.2), lift: 0.4 }),
    makeObject({ ...common, id: `${b.id}_hammock_a`, type: 'hammock', label: 'Hammock', at: toWorld(b, 3.2, 1.1), stand: toWorld(b, 3.2, 0.1), lift: 0.8 }),
    makeObject({ ...common, id: `${b.id}_hammock_b`, type: 'hammock', label: 'Hammock', at: toWorld(b, 4.8, -0.9), stand: toWorld(b, 4.0, 0.1), lift: 0.8 }),
  );
}

function addPalisade(layout: Layout): void {
  const posts = 300;
  const gateHalf = 0.11;
  const isGate = (a: number) => Math.abs(a) < gateHalf || Math.abs(a - Math.PI / 2) < gateHalf || Math.abs(a - Math.PI * 2) < gateHalf;
  let previous: Vec2 | null = null;
  for (let i = 0; i <= posts; i += 1) {
    const a = (i / posts) * Math.PI * 2;
    if (isGate(a)) {
      previous = null;
      continue;
    }
    const p = { x: BLUFF.x + Math.cos(a) * BLUFF.palisadeRadius, z: BLUFF.z + Math.sin(a) * BLUFF.palisadeRadius };
    if (i < posts) layout.palisade.push(p);
    if (previous) layout.colliders.add({ kind: 'segment', ax: previous.x, az: previous.z, bx: p.x, bz: p.z, r: 0.28 });
    previous = p;
  }
}

function addBluffTown(layout: Layout): void {
  for (let i = 0; i < MALOCA_COUNT; i += 1) {
    const angle = ((22.5 + 45 * i) * Math.PI) / 180;
    addMaloca(layout, { id: `maloca_${i}`, settlement: 'ita_mirim', x: BLUFF.x + Math.cos(angle) * BLUFF.ringRadius, z: BLUFF.z + Math.sin(angle) * BLUFF.ringRadius, theta: angle + Math.PI / 2 });
  }
  addPalisade(layout);
  const town = { settlement: 'ita_mirim' as const };
  const at = (dx: number, dz: number): Vec2 => ({ x: BLUFF.x + dx, z: BLUFF.z + dz });
  layout.objects.push(
    makeObject({ ...town, id: 'plaza_fire', type: 'hearth', label: 'Plaza fire', at: at(0, 0), stand: at(0, 1.6), lift: 0.4 }),
    makeObject({ ...town, id: 'plaza_post', type: 'post', label: 'Plaza post', at: at(5, -4), stand: at(5, -2.8), lift: 1.5 }),
    makeObject({ ...town, id: 'south_gate_post', type: 'post', label: 'South gate post', at: at(6.6, BLUFF.palisadeRadius), stand: at(5.2, BLUFF.palisadeRadius + 1), lift: 1.5 }),
    makeObject({ ...town, id: 'east_gate_post', type: 'post', label: 'East gate post', at: at(BLUFF.palisadeRadius, -6.6), stand: at(BLUFF.palisadeRadius + 1, -5.2), lift: 1.5 }),
    makeObject({ ...town, id: 'work_council', type: 'workspot', label: 'Council bench', at: at(-4, 3), stand: at(-4, 3), tag: 'sit' }),
    makeObject({ ...town, id: 'work_council_b', type: 'workspot', label: 'Council bench', at: at(4, 3.5), stand: at(4, 3.5), tag: 'sit' }),
    makeObject({ ...town, id: 'work_kiln', type: 'workspot', label: 'Pottery kiln', at: at(43, 14), stand: at(41.6, 14), tag: 'work' }),
    makeObject({ ...town, id: 'work_weave', type: 'workspot', label: 'Weaving frame', at: at(-12, 18), stand: at(-12, 16.8), tag: 'work' }),
    makeObject({ ...town, id: 'work_herbs', type: 'workspot', label: 'Herb racks', at: at(14, -17), stand: at(14, -15.8), tag: 'work' }),
    makeObject({ ...town, id: 'work_garden', type: 'workspot', label: 'Manioc garden', at: at(30, 66), stand: at(30, 66), tag: 'harvest' }),
    makeObject({ ...town, id: 'work_orchard', type: 'workspot', label: 'Peach-palm orchard', at: at(72, 14), stand: at(72, 14), tag: 'harvest' }),
    makeObject({ ...town, id: 'work_roots', type: 'workspot', label: 'Manioc mortar', at: at(-16, 0.6), stand: at(-15.1, 0.9), tag: 'work' }),
    makeObject({ ...town, id: 'work_fruit', type: 'workspot', label: 'Fruit-drying mats', at: at(0, -17.6), stand: at(0, -16), tag: 'harvest' }),
    makeObject({ ...town, id: 'work_carving', type: 'workspot', label: 'Bow-carving mat', at: at(12.4, 12.2), stand: at(11.7, 11.4), tag: 'sit' }),
    makeObject({ ...town, id: 'work_gate', type: 'workspot', label: 'South gate watch', at: at(-3.5, BLUFF.palisadeRadius + 3), stand: at(-3.5, BLUFF.palisadeRadius + 3), tag: 'foldArms' }),
  );
  layout.colliders.add({ kind: 'circle', x: BLUFF.x, z: BLUFF.z, r: 0.9 });
  layout.colliders.add({ kind: 'circle', x: BLUFF.x + 43, z: BLUFF.z + 14, r: 1.1 });
}

/* ----------------------------- Igapó-Açu --------------------------- */

const PIER_HALF = 1.6;
/** How far up the shore someone can go underneath the ramp. */
const RAMP_LOW = 148.2;
const HOUSE = { halfLength: 3.4, halfWidth: 2.9, doorHalf: 0.85 };

function addDeck(layout: Layout, deck: Deck): void {
  layout.decks.push(deck);
  registerDeck(deck);
}

function addStiltHouse(layout: Layout, index: number, side: -1 | 1, z: number): void {
  const top = PORT.deckHeight;
  const inner = PORT.pierX + side * PIER_HALF;
  const outer = PORT.pierX + side * (PIER_HALF + 12.6);
  addDeck(layout, { id: `deck_house_${index}`, x0: Math.min(inner, outer), x1: Math.max(inner, outer), z0: z - 5, z1: z + 5, y0: top, y1: top, axis: 'z' });
  const b: BuildingDef = { id: `stilt_${index}`, kind: 'stilt_house', settlement: 'igapo_acu', x: PORT.pierX + side * (PIER_HALF + 7.4), z, theta: Math.PI / 2, halfLength: HOUSE.halfLength, halfWidth: HOUSE.halfWidth, floorY: top };
  layout.buildings.push(b);

  // Local +z of a house with theta 90° points to -x; the door faces the pier.
  const doorSide = side === 1 ? 1 : -1;
  const corners: Array<[number, number]> = [[-b.halfLength, -b.halfWidth], [b.halfLength, -b.halfWidth], [b.halfLength, b.halfWidth], [-b.halfLength, b.halfWidth]];
  const wall = (ax: number, az: number, bx: number, bz: number) => {
    const p0 = toWorld(b, ax, az);
    const p1 = toWorld(b, bx, bz);
    layout.colliders.add({ kind: 'segment', ax: p0.x, az: p0.z, bx: p1.x, bz: p1.z, r: 0.18, floor: top });
  };
  for (let i = 0; i < 4; i += 1) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % 4];
    const isDoorWall = az === bz && Math.sign(az) === doorSide;
    if (!isDoorWall) wall(ax, az, bx, bz);
    else {
      wall(ax, az, -HOUSE.doorHalf * Math.sign(bx - ax), az);
      wall(HOUSE.doorHalf * Math.sign(bx - ax), az, bx, bz);
    }
  }
  const doorOut = toWorld(b, 0, doorSide * (b.halfWidth + 1.8));
  const doorIn = toWorld(b, 0, doorSide * (b.halfWidth - 1.8));
  layout.doors.push({ ax: doorOut.x, az: doorOut.z, bx: doorIn.x, bz: doorIn.z });
  const port = { settlement: 'igapo_acu' as const, tag: b.id };
  layout.objects.push(
    makeObject({ ...port, id: `${b.id}_door`, type: 'doorframe', label: 'Stilt-house doorframe', at: toWorld(b, HOUSE.doorHalf + 0.1, doorSide * b.halfWidth), stand: toWorld(b, 0.2, doorSide * (b.halfWidth + 1.2)), lift: 1.5 }),
    makeObject({ ...port, id: `${b.id}_hammock`, type: 'hammock', label: 'Hammock', at: toWorld(b, -1.6, -doorSide * 1.2), stand: toWorld(b, -1.6, 0), lift: 0.8 }),
  );
}

/** From the edge of a deck to the middle of a canoe alongside it, and from the ladder to the middle of the hull, toward the bow. */
const MOORED = { off: 0.86, ahead: 0.6 };

/** Where a canoe lies at the foot of a ladder: along the deck, pointing whichever of the two ways is nearer `yaw`. */
export function mooringAt(ladder: LadderDef, yaw: number): { x: number; z: number; yaw: number } {
  const along = Math.atan2(-ladder.outZ, ladder.outX);
  const heading = Math.cos(yaw - along) >= 0 ? along : along + Math.PI;
  return { x: ladder.x + ladder.outX * MOORED.off + Math.sin(heading) * MOORED.ahead, z: ladder.z + ladder.outZ * MOORED.off + Math.cos(heading) * MOORED.ahead, yaw: Math.atan2(Math.sin(heading), Math.cos(heading)) };
}

function addPort(layout: Layout): void {
  const top = PORT.deckHeight;
  const x0 = PORT.pierX - PIER_HALF;
  const x1 = PORT.pierX + PIER_HALF;
  addDeck(layout, { id: 'deck_ramp', x0, x1, z0: 138, z1: PORT.pierStartZ, y0: groundHeight(PORT.pierX, 138), y1: top, axis: 'z' });
  addDeck(layout, { id: 'deck_pier', x0, x1, z0: PORT.pierStartZ, z1: PORT.pierEndZ, y0: top, y1: top, axis: 'z' });
  addDeck(layout, { id: 'deck_racks', x0: PORT.pierX - 12, x1: PORT.pierX + 12, z0: PORT.pierEndZ, z1: PORT.pierEndZ + 12, y0: top, y1: top, axis: 'z' });
  for (const side of [-1, 1] as const) {
    const x = PORT.pierX + side * PIER_HALF;
    // In short pieces up the ramp, for each has its own height.
    for (let z = 141; z < PORT.pierStartZ; z += 1) layout.colliders.add({ kind: 'segment', ax: x, az: z, bx: x, bz: z + 1, r: 0.12, floor: deckAt(x, z + 0.5) ?? top });
    layout.colliders.add({ kind: 'segment', ax: x, az: PORT.pierStartZ, bx: x, bz: PORT.pierStartZ + 14, r: 0.12, floor: top });
  }
  // Under the ramp there is soon no room left for a head.
  layout.colliders.add({ kind: 'segment', ax: x0, az: RAMP_LOW, bx: x1, bz: RAMP_LOW, r: 0.12, floor: deckAt(PORT.pierX, RAMP_LOW) ?? top, low: true });
  const houses: Array<[-1 | 1, number]> = [[-1, 170], [1, 179], [-1, 188], [1, 197], [-1, 206], [1, 215]];
  houses.forEach(([side, z], index) => addStiltHouse(layout, index, side, z));

  const port = { settlement: 'igapo_acu' as const };
  const rackZ = PORT.pierEndZ + 7;
  [-8, 0, 8].forEach((dx, i) => {
    layout.racks.push({ x: PORT.pierX + dx, z: rackZ + 2.2, y: top, yaw: 0 });
    layout.objects.push(makeObject({ ...port, id: `work_racks_${i}`, type: 'workspot', label: 'Fish-drying rack', at: { x: PORT.pierX + dx, z: rackZ + 2.2 }, stand: { x: PORT.pierX + dx, z: rackZ + 0.9 }, tag: 'work' }));
  });
  layout.racks.push({ x: PORT.x + 14, z: PORT.z - 8, y: groundHeight(PORT.x + 14, PORT.z - 8), yaw: 0.6 });
  layout.objects.push(
    makeObject({ ...port, id: 'port_hearth', type: 'hearth', label: 'Deck hearth', at: { x: PORT.pierX - 5, z: PORT.pierEndZ + 3 }, stand: { x: PORT.pierX - 5, z: PORT.pierEndZ + 4.3 }, lift: 0.4 }),
    makeObject({ ...port, id: 'landing_hearth', type: 'hearth', label: 'Landing fire', at: { x: PORT.x - 9, z: PORT.z - 6 }, stand: { x: PORT.x - 9, z: PORT.z - 4.6 }, lift: 0.4 }),
    makeObject({ ...port, id: 'pier_post', type: 'post', label: 'Pier post', at: { x: x1 - 0.1, z: 162 }, stand: { x: PORT.pierX, z: 162 }, lift: 1.5 }),
    makeObject({ ...port, id: 'landing_post', type: 'post', label: 'Landing post', at: { x: PORT.x + 6, z: PORT.z - 14 }, stand: { x: PORT.x + 6, z: PORT.z - 12.8 }, lift: 1.5 }),
    makeObject({ ...port, id: 'flood_marker', type: 'flood_marker', label: 'Flood marker', at: { x: PORT.x - 5, z: 136 }, stand: { x: PORT.x - 5, z: 134.8 }, lift: 1.5 }),
    makeObject({ ...port, id: 'work_nets', type: 'workspot', label: 'Net-mending bench', at: { x: PORT.pierX, z: 190 }, stand: { x: PORT.pierX, z: 190 }, tag: 'sit' }),
    makeObject({ ...port, id: 'work_hull', type: 'workspot', label: 'Canoe on the stocks', at: { x: PORT.x + 12, z: PORT.z - 2 }, stand: { x: PORT.x + 12, z: PORT.z - 3.2 }, tag: 'work' }),
    makeObject({ ...port, id: 'work_fish', type: 'workspot', label: 'Fishing spot', at: { x: PORT.pierX + 9, z: PORT.pierEndZ + 11 }, stand: { x: PORT.pierX + 9, z: PORT.pierEndZ + 11 }, tag: 'foldArms' }),
    makeObject({ ...port, id: 'work_trade', type: 'workspot', label: 'Trade mats', at: { x: PORT.x - 3, z: PORT.z + 2 }, stand: { x: PORT.x - 3, z: PORT.z + 2 }, tag: 'sit' }),
  );
  // The deck stands over three metres above the dawn river, so each mooring has its ladder. The last is for visitors.
  layout.ladders.push(
    { x: PORT.pierX + PIER_HALF + 12.6, z: 193.6, top, outX: 1, outZ: 0 },
    { x: PORT.pierX + 12, z: PORT.pierEndZ + 4, top, outX: 1, outZ: 0 },
    { x: PORT.pierX - 12, z: PORT.pierEndZ + 4, top, outX: -1, outZ: 0 },
    { x: PORT.pierX - 4, z: PORT.pierEndZ + 12, top, outX: 0, outZ: 1 },
  );
  layout.canoes.push(
    ...['canoe_port_a', 'canoe_port_b', 'canoe_port_c'].map((id, i): CanoeDef => ({ id, ...mooringAt(layout.ladders[i], 0) })),
    { id: 'canoe_bluff', x: -137, z: -22, yaw: 0.2 },
  );
}

/* ------------------------- Trails and island ----------------------- */

export function addTrailPosts(layout: Layout, routeId: string, spacing: number, label: string, settlement: Settlement | null = null): void {
  const points = ROUTES[routeId];
  const length = polylineLength(points);
  let index = 0;
  for (let along = spacing / 2; along < length; along += spacing) {
    const p = pointAlong(points, along);
    const q = pointAlong(points, Math.min(length, along + 1));
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const norm = Math.hypot(dx, dz) || 1;
    const beside = (off: number): Vec2 => ({ x: wrap(p.x - (dz / norm) * off), z: wrap(p.z + (dx / norm) * off) });
    const [at, stand] = [beside(3.1), beside(1.9)];
    layout.objects.push(makeObject({ id: `${routeId}_post_${index}`, type: 'post', label, at, stand, lift: 1.5, settlement }));
    index += 1;
  }
}

function addIsland(layout: Layout): void {
  layout.trees.push({ species: 'great_samauma', x: ISLAND.x, z: ISLAND.z, scale: 1, yaw: 0.4 });
  layout.colliders.add({ kind: 'circle', x: ISLAND.x, z: ISLAND.z, r: 3.1 });
  const at = (dx: number, dz: number): Vec2 => ({ x: ISLAND.x + dx, z: ISLAND.z + dz });
  layout.objects.push(
    makeObject({ id: 'island_root', type: 'post', label: 'Buttress root', at: at(-3.6, -2.4), stand: at(-4.9, -3.3), lift: 1.4 }),
    makeObject({ id: 'island_post', type: 'post', label: 'Island post', at: at(-12, -10), stand: at(-11, -9), lift: 1.5 }),
    makeObject({ id: 'island_fire', type: 'hearth', label: 'Camp fire ring', at: at(6, -7), stand: at(6, -5.6), lift: 0.4 }),
  );
}

/* ------------------------------- Flora ----------------------------- */

export const TRUNK_RADIUS: Record<Species, number> = { great_samauma: 3.1, samauma: 1.5, canopy: 0.5, igapo_tree: 0.32, acai: 0.16, peach_palm: 0.2, cacao: 0.18, copaiba: 0.45, manioc: 0, felled: 0 };

function nearTrail(x: number, z: number, margin: number): boolean {
  return Object.values(VALLEY_ROUTES).some((points) => polylineDistance(x, z, points) < margin);
}

function freeSpot(layout: Layout, x: number, z: number, margin: number): boolean {
  if (Math.abs(x) > 292 || Math.abs(z) > 292) return false;
  if (distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.ditchRadius + 4) return false;
  if (distance(x, z, PORT.x, PORT.z) < 26 || distance(x, z, ISLAND.x, ISLAND.z) < 9) return false;
  if (layout.decks.some((d) => x > d.x0 - 2 && x < d.x1 + 2 && z > d.z0 - 2 && z < d.z1 + 2)) return false;
  return !nearTrail(x, z, margin) && layout.colliders.clearance(x, z) > 1.2;
}

export function plant(layout: Layout, species: Species, x: number, z: number, scale: number, yaw: number): void {
  layout.trees.push({ species, x, z, scale, yaw });
  if (TRUNK_RADIUS[species] > 0) layout.colliders.add({ kind: 'circle', x, z, r: TRUNK_RADIUS[species] * scale });
}

/** Forest on a jittered grid: species chosen by how wet and how high the ground is. */
function addForest(layout: Layout, random: () => number): void {
  const cell = 9.5;
  for (let gx = -290; gx < 290; gx += cell) {
    for (let gz = -290; gz < 290; gz += cell) {
      const x = gx + random() * cell;
      const z = gz + random() * cell;
      const roll = random();
      const h = groundHeight(x, z);
      if (riverMask(x, z) > 0.25 || h < -0.35 || !freeSpot(layout, x, z, 4.2)) continue;
      const onBluff = distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.flatRadius + 6;
      const scale = 0.8 + random() * 0.5;
      const yaw = random() * Math.PI * 2;
      if (onBluff) continue;
      if (h < 1.1) {
        if (roll < 0.34) plant(layout, 'igapo_tree', x, z, scale, yaw);
        else if (roll < 0.62) plant(layout, 'acai', x, z, scale, yaw);
      } else if (h < 2.6) {
        if (roll < 0.3) plant(layout, 'acai', x, z, scale, yaw);
        else if (roll < 0.62) plant(layout, 'canopy', x, z, scale, yaw);
      } else if (roll < 0.012) plant(layout, 'samauma', x, z, 0.9 + random() * 0.3, yaw);
      else if (roll < 0.05) plant(layout, 'copaiba', x, z, scale, yaw);
      else if (roll < 0.62) plant(layout, 'canopy', x, z, scale, yaw);
    }
  }
}

/** Dark-earth orchards and gardens on the bluff, outside the ditch. */
function addOrchards(layout: Layout, random: () => number): void {
  for (let i = 0; i < 150; i += 1) {
    const a = random() * Math.PI * 2;
    const r = BLUFF.ditchRadius + 6 + random() * 24;
    const x = BLUFF.x + Math.cos(a) * r;
    const z = BLUFF.z + Math.sin(a) * r;
    if (nearTrail(x, z, 4) || layout.colliders.clearance(x, z) < 2.2) continue;
    if (distance(x, z, BLUFF.x + 72, BLUFF.z + 14) < 2.5) continue;
    plant(layout, random() < 0.45 ? 'cacao' : 'peach_palm', x, z, 0.85 + random() * 0.35, random() * 6.28);
  }
  for (const plot of [{ x: BLUFF.x - 20, z: BLUFF.z - 70 }, { x: BLUFF.x + 30, z: BLUFF.z + 66 }]) {
    for (let row = -4; row <= 4; row += 1) {
      for (let col = -5; col <= 5; col += 1) {
        if (row === 0 && Math.abs(col) < 2) continue;
        plant(layout, 'manioc', plot.x + col * 1.5 + random() * 0.3, plot.z + row * 1.6 + random() * 0.3, 0.85 + random() * 0.3, random() * 6.28);
      }
    }
  }
}

function addUnderstory(layout: Layout, random: () => number): void {
  const ridgeLength = polylineLength(ROUTES.ridge);
  for (let along = 12; along < ridgeLength; along += 13) {
    const p = pointAlong(ROUTES.ridge, along);
    const side = random() < 0.5 ? -1 : 1;
    const x = p.x + side * (4.5 + random() * 4);
    const z = p.z + (random() - 0.5) * 6;
    if (layout.colliders.clearance(x, z) > 1.5 && !nearTrail(x, z, 3.4)) plant(layout, 'cacao', x, z, 0.9 + random() * 0.3, random() * 6.28);
  }
}

function addLilies(layout: Layout, random: () => number): void {
  for (let i = 0; i < 700 && layout.lilies.length < 90; i += 1) {
    const inBay = random() < 0.35;
    const x = inBay ? PORT.bayX + (random() - 0.5) * 70 : -150 + (random() - 0.5) * 170;
    const z = inBay ? PORT.bayZ + (random() - 0.5) * 60 : 35 + (random() - 0.5) * 200;
    const h = groundHeight(x, z);
    const underDeck = layout.decks.some((d) => x > d.x0 - 1 && x < d.x1 + 1 && z > d.z0 - 1 && z < d.z1 + 1);
    if (h > 0.25 || h < -1.4 || underDeck || nearTrail(x, z, 6)) continue;
    layout.lilies.push({ x, z });
  }
}

/** Marks a handful of each food plant as forageable targets. */
function addForage(layout: Layout): void {
  const want: Array<{ species: Species; type: ObjectType; label: string; item: string; count: number }> = [
    { species: 'acai', type: 'acai', label: 'Açaí palm', item: 'acai_berries', count: 10 },
    { species: 'cacao', type: 'cacao', label: 'Wild cacao', item: 'cacao_pods', count: 10 },
    { species: 'peach_palm', type: 'peach_palm', label: 'Peach palm', item: 'peach_palm_fruit', count: 8 },
    { species: 'manioc', type: 'manioc', label: 'Manioc', item: 'manioc_root', count: 8 },
  ];
  for (const entry of want) {
    const all = layout.trees.filter((tree) => tree.species === entry.species);
    const stride = Math.max(1, Math.floor(all.length / entry.count));
    for (let i = 0, n = 0; i < all.length && n < entry.count; i += stride, n += 1) {
      const tree = all[i];
      const stand = { x: tree.x + Math.sin(tree.yaw) * 1.1, z: tree.z + Math.cos(tree.yaw) * 1.1 };
      layout.objects.push(makeObject({ id: `${entry.type}_${n}`, type: entry.type, label: entry.label, at: { x: tree.x, z: tree.z }, stand, lift: 1.3, tag: entry.item }));
    }
  }
}

/* ------------------------------ Build ------------------------------ */

/** Things left out for whoever sets out: a map by each lover's door. */
function addFinds(layout: Layout): void {
  for (const [who, spawn] of Object.entries(SETTLEMENT_SPAWN)) {
    // In plain view a few steps ahead, on the same footing, and out of the middle of the way.
    const level = (x: number, z: number) => deckAt(x, z) ?? groundHeight(x, z);
    const spots = [[1.0, 3.4], [-1.0, 3.4], [0.8, 2.6], [1.6, 3.0]].map(([dx, dz]) => ({ x: spawn.x + dx, z: spawn.z + dz }));
    const at = spots.find((spot) => Math.abs(level(spot.x, spot.z) - level(spawn.x, spawn.z)) < 0.35 && layout.colliders.clearance(spot.x, spot.z) > 0.3) ?? spots[0];
    layout.objects.push(makeObject({ id: `map_roll_${who}`, type: 'map_roll', label: 'Bark-cloth map', at, stand: { x: at.x - Math.sign(at.x - spawn.x) * 0.55, z: at.z - 0.8 }, lift: 1.05 }));
    layout.colliders.add({ kind: 'circle', x: at.x, z: at.z, r: 0.16 });
  }
}

function buildLayout(): Layout {
  const random = createRng(WORLD_SEED);
  const layout: Layout = { buildings: [], decks: [], trees: [], wildFrom: 0, lilies: [], boulders: [], palisade: [], racks: [], doors: [], canoes: [], ladders: [], objects: [], decor: [], colliders: new ColliderField() };
  addBluffTown(layout);
  addPort(layout);
  addIsland(layout);
  addTrailPosts(layout, 'causeway', 44, 'Causeway post');
  addTrailPosts(layout, 'ridge', 62, 'Ridge trail post');
  addTrailPosts(layout, 'portage', 70, 'Portage post');
  addTrailPosts(layout, 'ford', 60, 'Ford post');
  for (const object of layout.objects) {
    if (object.type === 'post' || object.type === 'flood_marker') layout.colliders.add({ kind: 'circle', x: object.x, z: object.z, r: 0.18, floor: deckAt(object.x, object.z) ?? undefined });
  }
  addOrchards(layout, random);
  addUnderstory(layout, random);
  addForest(layout, random);
  clearFarTrails(layout);
  addLilies(layout, random);
  addForage(layout);
  // Last, so that a new pot by a door cannot change where the forest grows.
  addFinds(layout);
  layout.decor = buildDecor(layout.buildings);
  addDecorColliders(layout.decor, layout.colliders);
  addUseObjects(layout);
  for (const canoe of layout.canoes) {
    layout.objects.push(makeObject({ id: canoe.id, type: 'canoe', label: 'Dugout canoe', at: { x: canoe.x, z: canoe.z }, stand: { x: canoe.x, z: canoe.z }, lift: 0.5, yaw: canoe.yaw }));
  }
  addWilds(layout);
  addDeadwood(layout.colliders);
  return layout;
}

let cached: Layout | null = null;

/** The world layout. Built once; the same in every game. */
export function getLayout(): Layout {
  cached ??= buildLayout();
  return cached;
}

let byId: Map<string, WorldObject> | null = null;

export function findObject(id: string): WorldObject | undefined {
  byId ??= new Map(getLayout().objects.map((object) => [object.id, object]));
  return byId.get(id);
}

export function findBuilding(id: string): BuildingDef | undefined {
  return getLayout().buildings.find((building) => building.id === id);
}

/** The building whose footprint contains a point, if any. */
export function buildingAt(x: number, z: number, y = Infinity): BuildingDef | null {
  for (const b of getLayout().buildings) {
    if (y < b.floorY - 1) continue;
    const dx = gap(x - b.x);
    const dz = gap(z - b.z);
    if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
    const lx = dx * Math.cos(b.theta) + dz * Math.sin(b.theta);
    const lz = -dx * Math.sin(b.theta) + dz * Math.cos(b.theta);
    const inside = b.kind === 'maloca' ? (lx / b.halfLength) ** 2 + (lz / b.halfWidth) ** 2 < 1 : Math.abs(lx) < b.halfLength && Math.abs(lz) < b.halfWidth;
    if (inside) return b;
  }
  return null;
}
