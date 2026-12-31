/* ================================================================== */
/*  Static collision: tree trunks, posts, walls, palisade.             */
/*  Circles and thick segments in a spatial hash. Bodies are circles.  */
/* ================================================================== */

import { gap, WORLD_SIZE } from '../data/planet';
import { distance, segmentDistance } from './math';

export type Collider = (
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'segment'; ax: number; az: number; bx: number; bz: number; r: number }
) & {
  /** The river's height at which the thing floats off and is no longer in the way. */
  floatsAt?: number;
};

const CELL = 8;

/** Cells a side, all the way round the world. */
const AROUND = WORLD_SIZE / CELL;

function cellKey(cx: number, cz: number): number {
  return (((cx % AROUND) + AROUND) % AROUND) * AROUND + (((cz % AROUND) + AROUND) % AROUND);
}

export class ColliderField {
  private readonly cells = new Map<number, Collider[]>();
  readonly all: Collider[] = [];

  add(collider: Collider): void {
    this.all.push(collider);
    const reach = collider.r + 0.5;
    const minX = collider.kind === 'circle' ? collider.x : Math.min(collider.ax, collider.bx);
    const maxX = collider.kind === 'circle' ? collider.x : Math.max(collider.ax, collider.bx);
    const minZ = collider.kind === 'circle' ? collider.z : Math.min(collider.az, collider.bz);
    const maxZ = collider.kind === 'circle' ? collider.z : Math.max(collider.az, collider.bz);
    for (let cx = Math.floor((minX - reach) / CELL); cx <= Math.floor((maxX + reach) / CELL); cx += 1) {
      for (let cz = Math.floor((minZ - reach) / CELL); cz <= Math.floor((maxZ + reach) / CELL); cz += 1) {
        const key = cellKey(cx, cz);
        const bucket = this.cells.get(key);
        if (bucket) bucket.push(collider);
        else this.cells.set(key, [collider]);
      }
    }
  }

  /** Takes away the round thing that stands exactly here. */
  clear(x: number, z: number): void {
    const here = (collider: Collider): boolean => collider.kind === 'circle' && collider.x === x && collider.z === z;
    for (const list of [this.all, ...this.cells.values()]) {
      const at = list.findIndex(here);
      if (at >= 0) list.splice(at, 1);
    }
  }

  near(x: number, z: number): readonly Collider[] {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  /** Distance from a point to the nearest collider surface (negative when inside). */
  clearance(x: number, z: number): number {
    let best = Infinity;
    for (const collider of this.near(x, z)) {
      const d = collider.kind === 'circle' ? distance(x, z, collider.x, collider.z) : segmentDistance(x, z, collider.ax, collider.az, collider.bx, collider.bz).d;
      best = Math.min(best, d - collider.r);
    }
    return best;
  }

  /** Pushes a body circle out of anything it overlaps. Two passes settle corners. What floats at this water level gives way. */
  resolve(x: number, z: number, radius: number, level = -Infinity): { x: number; z: number; hit: boolean } {
    let px = x;
    let pz = z;
    let hit = false;
    for (let pass = 0; pass < 2; pass += 1) {
      for (const collider of this.near(px, pz)) {
        if (collider.floatsAt !== undefined && level > collider.floatsAt) continue;
        let nx: number;
        let nz: number;
        if (collider.kind === 'circle') {
          nx = gap(px - collider.x);
          nz = gap(pz - collider.z);
        } else {
          const { t } = segmentDistance(px, pz, collider.ax, collider.az, collider.bx, collider.bz);
          nx = gap(px - (collider.ax + (collider.bx - collider.ax) * t));
          nz = gap(pz - (collider.az + (collider.bz - collider.az) * t));
        }
        const d = Math.hypot(nx, nz);
        const overlap = collider.r + radius - d;
        if (overlap <= 0) continue;
        hit = true;
        if (d < 1e-5) {
          px += overlap;
        } else {
          px += (nx / d) * overlap;
          pz += (nz / d) * overlap;
        }
      }
    }
    return { x: px, z: pz, hit };
  }
}
