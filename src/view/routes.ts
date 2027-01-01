/* ================================================================== */
/*  Closed paths animals follow: round trunks, or only over water deep */
/*  enough for them even when the river is at its lowest.              */
/* ================================================================== */

import * as THREE from 'three';
import { getLayout } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import { chance } from './geo';

export interface Place {
  x: number;
  z: number;
  /** Direction of travel, as a turn about y. */
  heading: number;
  /** How sharply the path turns here: + is left. Radians a metre. */
  turn: number;
}

const POINTS = 40;

export class Route {
  readonly length: number;
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly at0 = new THREE.Vector3();
  private readonly at1 = new THREE.Vector3();

  constructor(points: THREE.Vector3[]) {
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    this.length = this.curve.getLength();
  }

  /** The place `metres` along. Goes round for ever, either way. */
  at(metres: number): Place {
    const share = (m: number) => THREE.MathUtils.euclideanModulo(m / this.length, 1);
    this.curve.getTangentAt(share(metres), this.at0);
    this.curve.getTangentAt(share(metres + 0.8), this.at1);
    const heading = Math.atan2(this.at0.x, this.at0.z);
    const next = Math.atan2(this.at1.x, this.at1.z);
    const turn = Math.atan2(Math.sin(next - heading), Math.cos(next - heading)) / 0.8;
    this.curve.getPointAt(share(metres), this.at0);
    return { x: this.at0.x, z: this.at0.z, heading, turn };
  }
}

/** An uneven ring. `fits` may move a point, or refuse it by returning null. */
function ring(x: number, z: number, radius: number, seed: number, fits: (x: number, z: number) => { x: number; z: number } | null): Route | null {
  const points: THREE.Vector3[] = [];
  const way = chance(seed) > 0.5 ? 1 : -1;
  for (let i = 0; i < POINTS; i += 1) {
    const a = (i / POINTS) * Math.PI * 2 * way;
    const r = radius * (0.82 + 0.13 * Math.sin(2 * a + seed) + 0.08 * Math.sin(3 * a + seed * 2.3));
    const spot = fits(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.85);
    if (!spot) return null;
    points.push(new THREE.Vector3(spot.x, 0, spot.z));
  }
  return new Route(points);
}

/** Open air: no obstacles. */
export function airRoute(x: number, z: number, radius: number, seed: number): Route {
  return ring(x, z, radius, seed, (px, pz) => ({ x: px, z: pz })) as Route;
}

/** Shrinks the ring until all of it is over water at least `depth` deep at `level`. */
export function waterRoute(x: number, z: number, radius: number, seed: number, level: number, depth: number): Route | null {
  for (let r = radius; r > 1.5; r *= 0.85) {
    const route = ring(x, z, r, seed, (px, pz) => (level - groundHeight(px, pz) >= depth ? { x: px, z: pz } : null));
    if (route) return route;
  }
  return null;
}

/** On land, stepping aside for trunks and walls. */
export function landRoute(x: number, z: number, radius: number, seed: number, room: number): Route {
  const { colliders } = getLayout();
  const clear = (px: number, pz: number) => colliders.clearance(px, pz) >= room;
  return ring(x, z, radius, seed, (px, pz) => {
    for (let away = 0; away < 6; away += 0.35) {
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2;
        const [qx, qz] = [px + Math.cos(a) * away, pz + Math.sin(a) * away];
        if (clear(qx, qz)) return { x: qx, z: qz };
      }
    }
    return { x: px, z: pz };
  }) as Route;
}

/** The lowest ground near a spot that is still dry at first light. */
export function mudbank(x: number, z: number, level: number): { x: number; z: number; heading: number } {
  let best = { x, z, heading: 0, cost: Infinity };
  for (let i = -14; i <= 14; i += 1) {
    for (let j = -14; j <= 14; j += 1) {
      const [px, pz] = [x + i, z + j];
      const h = groundHeight(px, pz) - level;
      const [sx, sz] = [groundHeight(px + 1, pz) - groundHeight(px - 1, pz), groundHeight(px, pz + 1) - groundHeight(px, pz - 1)];
      const cost = Math.abs(h - 0.35) * 4 + Math.hypot(sx, sz) * 3 + Math.hypot(i, j) * 0.05;
      // Facing the water, a little aslant.
      if (cost < best.cost) best = { x: px, z: pz, heading: Math.atan2(-sx, -sz) + 0.5, cost };
    }
  }
  return best;
}
