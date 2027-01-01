/* ================================================================== */
/*  Household things: what stands where in and around the houses, the  */
/*  kiln, the landing and the work spots. Pure data. The view builds   */
/*  meshes from it, and the bigger things also get a collider so       */
/*  nobody walks through them.                                         */
/* ================================================================== */

import { FLOATS } from '../data/afloat';
import { BLUFF, PORT } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import type { ColliderField } from './colliders';
import { toWorld, type BuildingDef } from './layout';
import { createRng } from './rng';
import { deckAt, groundHeight } from './terrain';

export type DecorKind =
  | 'jar_big'
  | 'jar_trio'
  | 'cook_set'
  | 'firewood'
  | 'mortar'
  | 'platform'
  | 'basket_fruit'
  | 'basket_roots'
  | 'basket_stack'
  | 'fish_basket'
  | 'stool'
  | 'floor_mat'
  | 'drying_mat'
  | 'rolled_mats'
  | 'paddles'
  | 'bow'
  | 'weapon_rack'
  | 'hanging_gourds'
  | 'hanging_basket'
  | 'hanging_herbs'
  | 'net_frame'
  | 'pots_drying'
  | 'trade_mat'
  | 'loom'
  | 'herb_rack'
  | 'kiln'
  | 'stock_canoe'
  | 'maloca_post';

export interface DecorDef {
  kind: DecorKind;
  /** What it belongs to. Things of one site are drawn, and dropped, together. */
  site: string;
  /** Indoors things are only drawn from close by. */
  indoors: boolean;
  x: number;
  z: number;
  /** Turn round the vertical, in the same sense as a mesh's rotation.y. */
  yaw: number;
  /** Height of its base above the floor. */
  lift: number;
  seed: number;
}

/** Circles in the thing's own space (x along it): [x, z, radius]. */
const SOLID: Partial<Record<DecorKind, ReadonlyArray<readonly [number, number, number]>>> = {
  jar_big: [[0, 0, 0.32]],
  jar_trio: [[0, 0, 0.5]],
  firewood: [[-0.35, 0, 0.3], [0.35, 0, 0.3]],
  mortar: [[0, 0, 0.24]],
  platform: [[-0.55, 0, 0.42], [0, 0, 0.42], [0.55, 0, 0.42]],
  basket_fruit: [[0, 0, 0.26]],
  basket_roots: [[0, 0, 0.3]],
  basket_stack: [[0, 0, 0.3]],
  fish_basket: [[0, 0, 0.28]],
  net_frame: [[-1.1, 0, 0.1], [1.1, 0, 0.1]],
  pots_drying: [[-0.5, 0, 0.35], [0.5, 0, 0.35]],
  loom: [[-0.75, 0, 0.09], [0, 0, 0.09], [0.75, 0, 0.09]],
  weapon_rack: [[-0.8, 0, 0.1], [0, 0, 0.1], [0.8, 0, 0.1]],
  herb_rack: [[-0.85, 0, 0.09], [0.85, 0, 0.09]],
  stock_canoe: [[-2.0, 0, 0.32], [-1.0, 0, 0.42], [0, 0, 0.45], [1.0, 0, 0.42], [2.0, 0, 0.32]],
  maloca_post: [[0, 0, 0.17]],
};

type Slot = readonly [DecorKind | readonly DecorKind[], number, number, number?, number?];

/** Slots are [kind or choices, along the house, across it, yaw, lift] in building space. */
const MALOCA_ROOM: readonly Slot[] = [
  ['maloca_post', -3.4, -2.5],
  ['maloca_post', -3.4, 2.5],
  ['maloca_post', 3.4, -2.5],
  ['maloca_post', 3.4, 2.5],
  ['platform', -5.9, 0, Math.PI / 2],
  ['jar_trio', -4.5, 2.15],
  ['firewood', -4.5, -2.15, 0.5],
  ['cook_set', -2.6, 0],
  ['floor_mat', -2.5, -1.45, 0.1],
  [['basket_fruit', 'basket_stack', 'basket_roots'], 5.7, 1.5],
  [['mortar', 'basket_roots', 'jar_big'], 2.35, -3.0],
  [['paddles', 'bow'], 2.1, 3.62, Math.PI],
  [['rolled_mats', 'bow'], -1.9, -3.66],
  [['hanging_gourds', 'hanging_basket'], -3.4, -1.3, 0.4, 2.78],
  [['hanging_basket', 'hanging_herbs'], -3.4, 1.1, 1.1, 2.78],
  [['hanging_herbs', 'hanging_gourds'], 1.25, -1.7, 0, 2.78],
];

const MALOCA_YARD: readonly Slot[] = [
  [['jar_big', 'mortar'], 2.15, 4.5],
  ['firewood', -3.3, 4.2, 0.17],
  [['stool', 'basket_stack'], -2.0, 4.75, 0.3],
  [['drying_mat', 'pots_drying', 'drying_mat'], 4.4, 6.0, 0.35],
  [['basket_roots', 'jar_big', 'basket_stack'], 3.0, -4.35],
];

/** `side` of a slot is measured from the door, so both rows of houses face the pier. */
const HOUSE_ROOM: readonly Slot[] = [
  ['platform', 2.72, -1.35, Math.PI / 2],
  ['jar_trio', 2.6, 2.05],
  [['basket_fruit', 'basket_stack'], -2.8, 2.3],
  [['rolled_mats', 'paddles'], -0.4, -2.62],
  [['hanging_gourds', 'hanging_basket'], 3.3, 0.6, 0.2, 2.0],
  [['hanging_herbs', 'hanging_basket'], 0.1, -2.6, 0.8, 2.0],
  ['floor_mat', 0.5, -0.9, 0.05],
];

const HOUSE_YARD: readonly Slot[] = [
  ['net_frame', -3.7, 5.4, 0.12],
  [['jar_big', 'basket_stack'], 1.75, 3.4],
  [['fish_basket', 'basket_fruit'], 3.4, 5.6, 0.5],
  [['paddles', 'bow'], -2.0, 3.12, Math.PI],
  [['firewood', 'basket_roots'], 3.9, 1.4, Math.PI / 2],
];

function pick(kind: Slot[0], random: () => number): DecorKind {
  return typeof kind === 'string' ? kind : kind[Math.floor(random() * kind.length)];
}

/** What stands in and around each house. */
export function furnishHouses(buildings: readonly BuildingDef[], random: () => number): DecorDef[] {
  const decor: DecorDef[] = [];
  const furnish = (b: BuildingDef, slots: readonly Slot[], facing: number, indoors: boolean) => {
    for (const [kind, along, across, yaw = 0, lift = 0] of slots) {
      const at = toWorld(b, along, across * facing);
      const turn = (facing > 0 ? yaw : Math.PI - yaw) - b.theta;
      decor.push({ kind: pick(kind, random), site: b.id, indoors, x: at.x, z: at.z, yaw: turn, lift, seed: Math.floor(random() * 1000) });
    }
  };
  for (const b of buildings) {
    if (b.kind === 'maloca') {
      furnish(b, MALOCA_ROOM, 1, true);
      furnish(b, MALOCA_YARD, 1, false);
    } else {
      const facing = b.x > PORT.pierX ? 1 : -1;
      furnish(b, HOUSE_ROOM, facing, true);
      furnish(b, HOUSE_YARD, facing, false);
    }
  }
  return decor;
}

export function buildDecor(buildings: readonly BuildingDef[]): DecorDef[] {
  // Its own random stream, so adding a pot never moves a tree.
  const random = createRng(WORLD_SEED + 41);
  const decor = furnishHouses(buildings, random);
  const put = (site: string, kind: DecorKind, x: number, z: number, yaw = 0) => decor.push({ kind, site, indoors: false, x, z, yaw, lift: 0, seed: Math.floor(random() * 1000) });
  const { x: bx, z: bz } = BLUFF;
  put('kiln', 'kiln', bx + 43, bz + 14, -Math.PI / 2);
  put('kiln', 'pots_drying', bx + 41.2, bz + 17.2, 0.5);
  put('kiln', 'pots_drying', bx + 38.6, bz + 16.4, -0.2);
  put('kiln', 'firewood', bx + 43.6, bz + 10.9, 0.3);
  put('kiln', 'jar_trio', bx + 40.6, bz + 10.6);
  put('weaving', 'loom', bx - 12, bz + 18, Math.PI);
  put('weaving', 'basket_stack', bx - 10.4, bz + 18.3);
  put('weaving', 'rolled_mats', bx - 13.6, bz + 18.1);
  put('herbs', 'herb_rack', bx + 14, bz - 17);
  put('herbs', 'mortar', bx + 15.6, bz - 16.6);
  put('herbs', 'basket_fruit', bx + 12.3, bz - 17.2);
  put('landing', 'stock_canoe', PORT.x + 12, PORT.z - 2);
  put('landing', 'trade_mat', PORT.x - 3, PORT.z + 3.5, 0.1);
  put('landing', 'trade_mat', PORT.x - 5.4, PORT.z + 1.8, 1.4);
  put('landing', 'firewood', PORT.x - 11.4, PORT.z - 6.6, 1.2);
  put('landing', 'fish_basket', PORT.x + 12.2, PORT.z - 8.6);
  put('landing', 'jar_trio', PORT.x - 7.2, PORT.z + 3.4);
  put('dock', 'fish_basket', PORT.pierX - 6.1, PORT.pierEndZ + 8.6);
  put('dock', 'fish_basket', PORT.pierX + 2.4, PORT.pierEndZ + 9.8);
  put('dock', 'basket_stack', PORT.pierX + 10.6, PORT.pierEndZ + 1.6);
  put('dock', 'net_frame', PORT.pierX + 6.5, PORT.pierEndZ + 1.5, 0);
  put('dock', 'jar_trio', PORT.pierX - 10.8, PORT.pierEndZ + 1.6);
  put('watch', 'weapon_rack', bx + 7.5, bz + 17, -0.5);
  put('landing', 'weapon_rack', PORT.x + 5.5, PORT.z - 6, -0.4);
  // Work in the open, between the paths of the plaza (trodden.ts).
  put('roots', 'mortar', bx - 16, bz + 0.6);
  put('roots', 'drying_mat', bx - 17.8, bz - 1.6, 0.3);
  put('roots', 'drying_mat', bx - 15.2, bz - 2.2, 0.15);
  put('roots', 'basket_roots', bx - 17.4, bz + 1.5);
  put('roots', 'jar_trio', bx - 19, bz + 0.6);
  put('fruit', 'drying_mat', bx - 1.3, bz - 17.4, 1.5);
  put('fruit', 'drying_mat', bx + 1.2, bz - 17.9, 1.65);
  put('fruit', 'basket_fruit', bx + 2.6, bz - 16.2);
  put('carving', 'floor_mat', bx + 12.4, bz + 12.2, 0.7);
  put('carving', 'stool', bx + 13.9, bz + 12.9, 0.2);
  put('carving', 'bow', bx + 12.5, bz + 12.3, 0.7);
  put('hearth', 'firewood', bx - 4.6, bz - 5.2, 0.8);
  return decor;
}

/** Gives the solid things something to bump into. */
export function addDecorColliders(decor: readonly DecorDef[], colliders: ColliderField): void {
  for (const item of decor) {
    const floats = FLOATS[item.kind];
    // What is carried off leaves the way clear. A hull that only lifts does not.
    const floatsAt = floats && floats.drift > 0 ? (deckAt(item.x, item.z) ?? groundHeight(item.x, item.z)) + floats.start : undefined;
    for (const [x, z, r] of SOLID[item.kind] ?? []) {
      const c = Math.cos(item.yaw);
      const s = Math.sin(item.yaw);
      colliders.add({ kind: 'circle', x: item.x + x * c + z * s, z: item.z - x * s + z * c, r, floatsAt, floor: deckAt(item.x, item.z) ?? undefined });
    }
  }
}
