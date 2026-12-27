/* ================================================================== */
/*  Small things left in the world to be taken: the map on its stake.  */
/*  Each is its own little group, hidden once someone has taken it.    */
/* ================================================================== */

import * as THREE from 'three';
import { findObject, getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { isTaken } from '../sim/stats';
import { waterOf } from '../sim/useObjects';
import type { GameState, ObjectType, WorldObject } from '../sim/types';
import { Batch, chance, log, tint, v3 } from './geo';
import type { Materials, Stuff } from './materials';

export interface Finds {
  update(state: GameState, time: number): void;
}

/** A stake with a cross-piece, and a roll of bark cloth hung from it by two cords. */
function mapStake(): { stand: Batch<Stuff>; prize: Batch<Stuff> } {
  const stand = new Batch<Stuff>();
  stand.add('timber', log(v3(0, -0.25, 0), v3(0.02, 1.3, 0), 0.034, { sides: 7, bend: 0.01, color: '#8c6f52' }), log(v3(-0.3, 1.2, 0), v3(0.3, 1.23, 0), 0.02, { sides: 6, color: '#8c6f52' }));
  const prize = new Batch<Stuff>();
  const roll = new THREE.CylinderGeometry(0.052, 0.052, 0.46, 12).rotateZ(Math.PI / 2).translate(0, 0.98, 0.03);
  prize.add('cloth', tint(roll, '#d2b383'));
  for (const x of [-0.13, 0.13]) {
    prize.add('cloth', tint(new THREE.CylinderGeometry(0.056, 0.056, 0.035, 12).rotateZ(Math.PI / 2).translate(x, 0.98, 0.03), '#9c3320'));
    prize.add('rope', log(v3(x, 1.21, 0), v3(x, 1.03, 0.03), 0.006, { sides: 5, color: '#b79a6c' }));
  }
  return { stand, prize };
}

const KITS: Partial<Record<ObjectType, () => { stand: Batch<Stuff>; prize: Batch<Stuff> }>> = { map_roll: mapStake };

/* ------------------------- River and forest ------------------------ */
/*  These never change, so the whole world's worth is one mesh for     */
/*  each material.                                                     */

type Maker = (object: WorldObject, seed: number) => Array<[Stuff, THREE.BufferGeometry]>;

const shell = (x: number, z: number, turn: number, size: number, dark: boolean): THREE.BufferGeometry =>
  tint(new THREE.SphereGeometry(0.11 * size, 7, 4).scale(1, 0.36, 0.6).rotateY(turn).translate(x, 0.035, z), dark ? '#2f2d2a' : '#6a6254');

const FIXED: Partial<Record<ObjectType, Maker>> = {
  /** A leaning stake at the water's edge, with a coil of line and a gourd float. */
  fishing_spot: () => [
    ['timber', log(v3(0, -0.3, 0), v3(0.1, 1.55, 0.04), 0.03, { sides: 6, bend: 0.02, color: '#7d6248' })],
    ['timber', log(v3(-0.2, -0.2, 0.15), v3(0.06, 0.9, 0.02), 0.022, { sides: 6, color: '#7d6248' })],
    ['rope', new THREE.TorusGeometry(0.09, 0.018, 5, 12).rotateX(Math.PI / 2).translate(0.08, 1.12, 0.03)],
    ['pottery', tint(new THREE.SphereGeometry(0.07, 8, 6).translate(0.1, 0.98, 0.1), '#c79a52')],
  ],
  /** Dark mussels half sunk in the mud, and a few reeds. */
  shell_bed: (_, seed) => [
    ...Array.from({ length: 13 }, (__, i): [Stuff, THREE.BufferGeometry] => {
      const [turn, far] = [chance(seed + i) * 6.283, 0.15 + chance(seed + i * 3) * 0.7];
      return ['rock', shell(Math.cos(turn) * far, Math.sin(turn) * far, chance(seed + i * 7) * 3, 0.8 + chance(seed + i * 5) * 0.7, i % 3 !== 0)];
    }),
    ...Array.from({ length: 4 }, (__, i): [Stuff, THREE.BufferGeometry] => ['leaf', tint(new THREE.CylinderGeometry(0.006, 0.014, 0.7 + i * 0.12, 4).translate(-0.6 + i * 0.13, 0.35, 0.5 - i * 0.07), '#6f8a3c')]),
  ],
  /** A ring of stakes bound with two bands, to keep the mussels in and the rays out. */
  shell_pen: (_, seed) => [
    ...Array.from({ length: 11 }, (__, i): [Stuff, THREE.BufferGeometry] => {
      const turn = (i / 11) * 6.283;
      return ['timber', log(v3(Math.cos(turn) * 0.9, -0.3, Math.sin(turn) * 0.9), v3(Math.cos(turn) * 0.92, 0.75 + chance(seed + i) * 0.25, Math.sin(turn) * 0.92), 0.024, { sides: 5, color: '#806650' })];
    }),
    ['rope', new THREE.TorusGeometry(0.91, 0.016, 5, 22).rotateX(Math.PI / 2).translate(0, 0.3, 0)],
    ['rope', new THREE.TorusGeometry(0.915, 0.016, 5, 22).rotateX(Math.PI / 2).translate(0, 0.58, 0)],
  ],
  /** A cut in the bank where grey clay shows, and the stick it is dug with. */
  clay_bank: () => [
    ['clay', tint(new THREE.SphereGeometry(0.95, 12, 6).scale(1, 0.22, 0.8).translate(0, 0.02, 0), '#a59a8f')],
    ['clay', tint(new THREE.SphereGeometry(0.3, 8, 5).scale(1, 0.5, 1).translate(0.45, 0.12, 0.3), '#b3a89c')],
    ['timber', log(v3(-0.5, 0.05, -0.2), v3(-0.25, 0.85, -0.05), 0.022, { sides: 5, color: '#7d6248' })],
  ],
  /** A slanting cut in the bark, and a gourd cup hung under it. */
  copaiba: (object) => {
    const [dx, dz] = [object.standX - object.x, object.standZ - object.z];
    const far = Math.hypot(dx, dz);
    const [ux, uz, skin] = [dx / far, dz / far, far - 0.72];
    return [
      ['pottery', tint(new THREE.SphereGeometry(0.085, 8, 6, 0, 6.283, 0.9, 2.3).translate(ux * (skin + 0.07), 1.0, uz * (skin + 0.07)), '#b98b52')],
      ['bark', log(v3(ux * skin - uz * 0.12, 1.34, uz * skin + ux * 0.12), v3(ux * (skin + 0.02) + uz * 0.02, 1.12, uz * (skin + 0.02) - ux * 0.02), 0.014, { sides: 4, color: '#1f1712' })],
    ];
  },
  /** Two clubs left leaning on the root, for whoever needs to be heard. */
  drum_root: () => [
    ['timber', log(v3(0, 0, 0), v3(-0.12, 0.72, -0.1), 0.028, { sides: 6, color: '#6f573f' })],
    ['timber', log(v3(0.14, 0, 0.05), v3(-0.02, 0.7, -0.12), 0.028, { sides: 6, color: '#6f573f' })],
  ],
};

/** Where a fixed thing's shapes are set down: at the thing, or where you stand to use it. */
const AT_STAND: ReadonlySet<ObjectType> = new Set<ObjectType>([]);

export function createFinds(scene: THREE.Scene, materials: Materials): Finds {
  const prizes: Array<{ object: WorldObject; group: THREE.Group }> = [];
  const fixed = new Batch<Stuff>();
  getLayout().objects.forEach((object, index) => {
    const make = FIXED[object.type];
    if (!make) return;
    const [x, z] = AT_STAND.has(object.type) ? [object.standX, object.standZ] : [object.x, object.z];
    for (const [stuff, geometry] of make(object, index * 13 + 5)) fixed.add(stuff, geometry.translate(x, standingHeight(x, z), z));
  });
  scene.add(fixed.build(materials, (stuff) => stuff === 'timber'));
  for (const object of getLayout().objects) {
    const kit = KITS[object.type]?.();
    if (!kit) continue;
    const holder = new THREE.Group();
    holder.position.set(object.x, standingHeight(object.x, object.z), object.z);
    holder.rotation.y = object.x * 1.7;
    const prize = kit.prize.build(materials);
    holder.add(kit.stand.build(materials), prize);
    scene.add(holder);
    prizes.push({ object, group: prize });
  }
  // The float on the water while someone fishes. It bobs, and goes under at the bite.
  const float = new THREE.Mesh(tint(new THREE.SphereGeometry(0.09, 10, 8), '#d8b06a'), materials.pottery);
  float.visible = false;
  scene.add(float);
  return {
    update(state, time) {
      for (const { object, group } of prizes) group.visible = !isTaken(state, object.id);
      const line = state.fishing;
      const spot = line ? findObject(line.spotId) : undefined;
      float.visible = spot !== undefined;
      if (!line || !spot) return;
      const biting = state.clock.seconds >= line.biteAt;
      const water = waterOf(spot);
      float.position.set(water.x + Math.sin(time * 0.9) * 0.05, state.world.waterLevel + (biting ? -0.09 + Math.sin(time * 26) * 0.03 : 0.03 + Math.sin(time * 2.3) * 0.015), water.z);
    },
  };
}
