/* ================================================================== */
/*  Small things left in the world to be taken: the map on its stake.  */
/*  Each is its own little group, hidden once someone has taken it.    */
/* ================================================================== */

import * as THREE from 'three';
import { getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { isTaken } from '../sim/stats';
import type { GameState, ObjectType, WorldObject } from '../sim/types';
import { Batch, log, tint, v3 } from './geo';
import type { Materials, Stuff } from './materials';

export interface Finds {
  update(state: GameState): void;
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

export function createFinds(scene: THREE.Scene, materials: Materials): Finds {
  const prizes: Array<{ object: WorldObject; group: THREE.Group }> = [];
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
  return {
    update(state) {
      for (const { object, group } of prizes) group.visible = !isTaken(state, object.id);
    },
  };
}
