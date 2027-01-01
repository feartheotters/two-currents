/* ================================================================== */
/*  Things that stand still are merged into one mesh wherever that     */
/*  saves draws. In a world this size a mesh must not span it, or all  */
/*  of it is drawn when any of it is in view. So things are merged by  */
/*  zone, and a zone is left out once it is over the horizon.          */
/* ================================================================== */

import type * as THREE from 'three';
import { apart, nearTo, VALLEY_HALF } from '../data/planet';
import { resettle } from './thrift';

/** Metres a side of a zone outside the first valley, which is one zone by itself. */
const ACROSS = 240;
/** Nothing that people build, nor any boulder, shows over the horizon from here, or through the haze. */
const OUT_OF_SIGHT = 500;

export function zoneOf({ x, z }: { x: number; z: number }): string {
  return Math.max(Math.abs(x), Math.abs(z)) <= VALLEY_HALF ? 'valley' : `${Math.round(x / ACROSS)},${Math.round(z / ACROSS)}`;
}

export function byZone<T extends { x: number; z: number }>(things: readonly T[]): T[][] {
  const zones = new Map<string, T[]>();
  for (const thing of things) {
    const key = zoneOf(thing);
    const zone = zones.get(key);
    if (zone) zone.push(thing);
    else zones.set(key, [thing]);
  }
  return [...zones.values()];
}

export class Zones {
  private readonly parts: Array<{ object: THREE.Object3D; x: number; z: number; reach: number; /** Where the object itself is. */ home: readonly [number, number] }> = [];

  /** `things` are what the object is made of. Nothing else may set whether it is visible. */
  add<T extends THREE.Object3D>(object: T, things: ReadonlyArray<{ x: number; z: number }>, margin = 12): T {
    const [xs, zs] = [things.map(({ x }) => x), things.map(({ z }) => z)];
    const [x, z] = [xs, zs].map((all) => (Math.min(...all) + Math.max(...all)) / 2);
    this.parts.push({ object, x, z, reach: Math.max(...things.map((thing) => Math.hypot(thing.x - x, thing.z - z))) + margin, home: [object.position.x, object.position.z] });
    return object;
  }

  update(camera: { x: number; z: number }): void {
    for (const { object, x, z, reach, home } of this.parts) {
      object.visible = apart({ x, z }, camera) - reach < OUT_OF_SIGHT;
      // From across the seam, it is seen where it looks to be.
      const [atX, atZ] = [home[0] + nearTo(x, camera.x) - x, home[1] + nearTo(z, camera.z) - z];
      if (!object.visible || (object.position.x === atX && object.position.z === atZ)) continue;
      object.position.x = atX;
      object.position.z = atZ;
      resettle(object);
    }
  }
}
