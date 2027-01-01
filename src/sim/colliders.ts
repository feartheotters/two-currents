/* ================================================================== */
/*  Static collision: tree trunks, posts, walls, palisade.             */
/*  Circles, thick segments and boulders in a spatial hash. Bodies are */
/*  circles.                                                           */
/* ================================================================== */

import { gap, WORLD_SIZE } from '../data/planet';
import { MOTOR } from '../data/rules';
import { outline, type Boulder } from './boulders';
import { distance, segmentDistance } from './math';

export type Collider = (
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'segment'; ax: number; az: number; bx: number; bz: number; r: number }
  /** `r` is as far as any of it reaches. */
  | { kind: 'boulder'; x: number; z: number; r: number; stone: Boulder }
) & {
  /** The river's height at which the thing floats off and is no longer in the way. */
  floatsAt?: number;
  /** The height of the deck it stands on. It is not in the way of anyone passing underneath. */
  floor?: number;
  /** Not a thing at all, but where the deck at `floor` comes down too low to pass under: only whoever is below it is stopped. */
  low?: true;
};

/** Room that someone needs between their feet and the boards over them. */
export const UNDER_DECK = 1.6;

/** Whether a collider has nothing to do with a body whose feet are at `y`, because there is a deck in between. Without `y`, the body is on top. */
function floorApart({ floor, low }: Collider, y: number | undefined): boolean {
  if (floor === undefined) return false;
  if (low) return y === undefined || y > floor - 0.5;
  return y !== undefined && y < floor - UNDER_DECK;
}

const CELL = 8;
/** How much of a standing body can bump into a boulder, from its feet up. */
const TALL = 1.8;
/** Swinging arms and a bent head reach a little past the body's circle. */
const ELBOWS = 0.07;

/** Cells a side, all the way round the world. */
const AROUND = WORLD_SIZE / CELL;

function cellKey(cx: number, cz: number): number {
  return (((cx % AROUND) + AROUND) % AROUND) * AROUND + (((cz % AROUND) + AROUND) % AROUND);
}

/** How far from a boulder's middle a body must stay on one side of it. 0 where nothing of it is in the way. */
function roomBeside(stone: Boulder, angle: number, radius: number, y?: number): number {
  const [low, high] = y === undefined ? [-Infinity, Infinity] : [y + MOTOR.stepUp, y + TALL];
  const reach = outline(stone, angle, low, high);
  if (reach === 0) return 0;
  // Where the side runs at a slant to the line from the middle, a body needs more room along that line.
  const slant = (outline(stone, angle + 0.12, low, high) - outline(stone, angle - 0.12, low, high)) / (0.24 * reach);
  return reach + (radius + ELBOWS) * Math.min(1.6, Math.hypot(1, slant));
}

export class ColliderField {
  private readonly cells = new Map<number, Collider[]>();
  readonly all: Collider[] = [];

  add(collider: Collider): void {
    this.all.push(collider);
    const reach = collider.r + 0.5;
    const minX = collider.kind !== 'segment' ? collider.x : Math.min(collider.ax, collider.bx);
    const maxX = collider.kind !== 'segment' ? collider.x : Math.max(collider.ax, collider.bx);
    const minZ = collider.kind !== 'segment' ? collider.z : Math.min(collider.az, collider.bz);
    const maxZ = collider.kind !== 'segment' ? collider.z : Math.max(collider.az, collider.bz);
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

  /** Distance from a point to the nearest collider surface (negative when inside). Without `boulders`, only what goes on up over anyone's head counts. With `y`, the height of the feet, what is on a deck overhead does not. */
  clearance(x: number, z: number, boulders = true, y?: number): number {
    let best = Infinity;
    for (const collider of this.near(x, z)) {
      if (floorApart(collider, y)) continue;
      if (collider.kind === 'boulder') {
        if (boulders) best = Math.min(best, distance(x, z, collider.x, collider.z) - outline(collider.stone, Math.atan2(gap(z - collider.z), gap(x - collider.x))));
        continue;
      }
      const d = collider.kind === 'circle' ? distance(x, z, collider.x, collider.z) : segmentDistance(x, z, collider.ax, collider.az, collider.bx, collider.bz).d;
      best = Math.min(best, d - collider.r);
    }
    return best;
  }

  /**
   * Pushes a body circle out of anything it overlaps. Two passes settle corners. What floats at this water level gives way.
   * With `y`, the height of the body's feet, a boulder is only in the way where it stands higher than a step, and what stands on a deck only to those on the deck.
   */
  resolve(x: number, z: number, radius: number, level = -Infinity, y?: number): { x: number; z: number; hit: boolean } {
    let px = x;
    let pz = z;
    let hit = false;
    for (let pass = 0; pass < 2; pass += 1) {
      for (const collider of this.near(px, pz)) {
        if (collider.floatsAt !== undefined && level > collider.floatsAt) continue;
        if (floorApart(collider, y)) continue;
        let nx: number;
        let nz: number;
        let r = collider.r;
        if (collider.kind !== 'segment') {
          nx = gap(px - collider.x);
          nz = gap(pz - collider.z);
        } else {
          const { t } = segmentDistance(px, pz, collider.ax, collider.az, collider.bx, collider.bz);
          nx = gap(px - (collider.ax + (collider.bx - collider.ax) * t));
          nz = gap(pz - (collider.az + (collider.bz - collider.az) * t));
        }
        const d = Math.hypot(nx, nz);
        if (collider.kind === 'boulder') {
          if (d > r + radius) continue;
          r = roomBeside(collider.stone, Math.atan2(nz, nx), radius, y);
          if (r === 0) continue;
          r -= radius;
        }
        const overlap = r + radius - d;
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
