/* ================================================================== */
/*  Puts the household things in the world. Everything of one site is  */
/*  merged by material and dropped as one when it is far away.         */
/* ================================================================== */

import * as THREE from 'three';
import type { DecorDef } from '../sim/decor';
import { findBuilding, getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { floatsOf, type Floats } from './afloat';
import { Batch, placement } from './geo';
import type { Materials, Stuff } from './materials';
import { settle } from './thrift';
import type { Pieces } from './pieces';
import { fishRack, propKit } from './props';
import { PROP_USES } from '../data/uses';

/** Beyond this, things in the open are too small to miss. Indoors, walls hide them sooner. */
const SEEN = { open: 48, indoors: 20 } as const;
/** Beyond this, things in the open are drawn without their grain, all in one go. */
const PLAIN = 18;
/** Only things with some bulk throw a shadow worth drawing. */
export const BULKY: readonly Stuff[] = ['timber', 'pottery', 'weave', 'gear', 'bark', 'clay'];
/** These are drawn with them from far off. */
const SLIGHT: readonly Stuff[] = ['rope', 'leaf'];
/** The average colour of each material's picture, times its tint. Measured from the pictures. */
export const TONES: Partial<Record<Stuff, THREE.Color>> = {
  timber: new THREE.Color(0.96, 0.78, 0.61),
  pottery: new THREE.Color(0.36, 0.2, 0.1),
  weave: new THREE.Color(0.5, 0.27, 0.125),
  // The weave of the baskets. The few axes on the racks are close enough to it.
  gear: new THREE.Color(0.37, 0.25, 0.12),
  bark: new THREE.Color(0.44, 0.33, 0.18),
  clay: new THREE.Color(0.49, 0.46, 0.43),
  rope: new THREE.Color(0.155, 0.081, 0.022),
};

function floorOf(item: DecorDef): number {
  return findBuilding(item.site)?.floorY ?? standingHeight(item.x, item.z);
}

export function buildDecor(scene: THREE.Scene, materials: Materials, pieces: Pieces, floats: Floats): void {
  const layout = getLayout();
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const sites = new Map<string, DecorDef[]>();
  // The world object each thing is used through, named as in sim/useObjects.ts.
  const owners = new Map(layout.decor.map((item, index) => [item, `${PROP_USES[item.kind].type}_${index}`]));
  for (const item of layout.decor) {
    const key = `${item.site}:${item.indoors ? 'in' : 'out'}`;
    sites.set(key, [...(sites.get(key) ?? []), item]);
  }
  const drop = (batch: Batch<Stuff>, x: number, y: number, z: number, indoors: boolean) => {
    const lod = new THREE.LOD();
    // No sun reaches indoors, so nothing in there needs a shadow.
    const casts = (stuff: Stuff): boolean => !indoors && BULKY.includes(stuff);
    lod.addLevel(batch.build(materials, casts, indoors ? [] : SLIGHT), 0);
    if (!indoors) lod.addLevel(batch.distant(materials, casts, SLIGHT, TONES, plain), PLAIN);
    lod.addLevel(new THREE.Object3D(), indoors ? SEEN.indoors : SEEN.open);
    lod.userData.indoors = indoors;
    lod.position.set(x, y, z);
    scene.add(settle(lod));
    pieces.register(lod);
    floats.register(lod);
  };
  sites.forEach((items) => {
    const middle = items.reduce((sum, item) => ({ x: sum.x + item.x / items.length, z: sum.z + item.z / items.length }), { x: 0, z: 0 });
    const y0 = floorOf(items[0]);
    const batch = new Batch<Stuff>();
    for (const item of items) {
      const kit = propKit(item.kind, item.seed);
      // Hung things hang from the frame, which is level. The rest stand on the ground, which is not.
      const y = item.lift > 0 ? floorOf(item) : standingHeight(item.x, item.z);
      if (kit) batch.place(kit, placement(item.x - middle.x, y + item.lift - y0, item.z - middle.z, item.yaw), owners.get(item), undefined, item.lift > 0 ? undefined : floatsOf(item, owners.get(item) ?? ''));
    }
    drop(batch, middle.x, y0, middle.z, items[0].indoors);
  });
  layout.racks.forEach((rack, index) => {
    const kit = new Batch<Stuff>();
    fishRack(kit, index * 23 + 1);
    const turned = new Batch<Stuff>().place(kit, placement(0, 0, 0, rack.yaw), `drying_rack_${index}`);
    drop(turned, rack.x, rack.y, rack.z, false);
  });
}
