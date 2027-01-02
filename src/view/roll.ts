/* ================================================================== */
/*  Following the camera round the world. When it crosses the seam its */
/*  x or z jumps by the size of the world. Here the count goes on, so  */
/*  that what has been drawn for the ground behind and ahead can stay  */
/*  as it is.                                                          */
/* ================================================================== */

import { nearTo, WORLD_SIZE } from '../data/planet';
import { PATCH, PATCHES } from '../sim/woods';

/** Metres across the pictures of the land that shaders read (waterMesh.ts, canopy.ts). They repeat, and are painted anew as the camera moves. Goes evenly into the world. */
export const WINDOW = 550;
/** Patches in that picture that are kept right, to each side of the camera's own. */
export const WINDOW_REACH = 5;
/** Metres from the camera within which they can be trusted. */
export const WINDOW_TRUE = WINDOW_REACH * PATCH - 4;

/** Metres in one step that count as a leap. */
const LEAP = 60;

export class Roll {
  private started = false;
  x = 0;
  z = 0;
  /** Add these to a place counted this way to get where it is drawn. */
  offX = 0;
  offZ = 0;

  /** True after a leap to somewhere else. */
  follow(at: { x: number; z: number }): boolean {
    const [x, z] = [this.x, this.z];
    this.x = nearTo(at.x, x);
    this.z = nearTo(at.z, z);
    this.offX = Math.round((at.x - this.x) / WORLD_SIZE) * WORLD_SIZE;
    this.offZ = Math.round((at.z - this.z) / WORLD_SIZE) * WORLD_SIZE;
    const leapt = !this.started || Math.hypot(this.x - x, this.z - z) > LEAP;
    this.started = true;
    return leapt;
  }
}

export interface Patch {
  /** Counted from the middle of the world, without wrapping. */
  i: number;
  j: number;
}

/** Metres to the north-west corner of a patch, along one side. */
export const edgeOf = (cell: number): number => cell * PATCH;
export const mod = (value: number, by: number): number => ((value % by) + by) % by;
/** A patch as the simulation counts it (sim/woods.ts). */
export const inWorld = (cell: number): number => mod(cell + PATCHES / 2, PATCHES);

/** Patches around the camera, kept in a square of places that is written over as it moves. */
export class PatchWindow {
  readonly side: number;
  private readonly held: Array<Patch | null>;
  private readonly todo: Patch[] = [];
  private ci = Number.NaN;
  private cj = Number.NaN;

  constructor(readonly reach: number, side = reach * 2 + 1) {
    this.side = side;
    this.held = new Array<Patch | null>(side * side).fill(null);
  }

  slotOf({ i, j }: Patch): number {
    return mod(j, this.side) * this.side + mod(i, this.side);
  }

  has(patch: Patch): boolean {
    const held = this.held[this.slotOf(patch)];
    return held !== null && held.i === patch.i && held.j === patch.j;
  }

  /** Whether a patch lies near enough to be wanted. */
  wants({ i, j }: Patch): boolean {
    return Math.max(Math.abs(i - this.ci), Math.abs(j - this.cj)) <= this.reach;
  }

  /** Moves the middle. True if the list of patches still to do has changed. */
  move(x: number, z: number): boolean {
    const [i, j] = [Math.floor(x / PATCH), Math.floor(z / PATCH)];
    if (i === this.ci && j === this.cj) return false;
    [this.ci, this.cj] = [i, j];
    this.todo.length = 0;
    for (let dj = -this.reach; dj <= this.reach; dj += 1) for (let di = -this.reach; di <= this.reach; di += 1) if (!this.has({ i: i + di, j: j + dj })) this.todo.push({ i: i + di, j: j + dj });
    // The nearest last, where it is taken from.
    this.todo.sort((a, b) => Math.hypot(b.i - i, b.j - j) - Math.hypot(a.i - i, a.j - j));
    return true;
  }

  /** The nearest patch still to do. It is up to the caller to `keep` it once done. */
  next(): Patch | null {
    return this.todo[this.todo.length - 1] ?? null;
  }

  /** Whether any patch as near as this is still to do. */
  missesWithin(rings: number): boolean {
    const nearest = this.next();
    return nearest !== null && Math.max(Math.abs(nearest.i - this.ci), Math.abs(nearest.j - this.cj)) <= rings;
  }

  /** How many are still to do. */
  get left(): number {
    return this.todo.length;
  }

  keep(patch: Patch): void {
    this.held[this.slotOf(patch)] = patch;
    const at = this.todo.indexOf(patch);
    if (at >= 0) this.todo.splice(at, 1);
  }

  /** Patches that are held and still wanted, by slot. */
  each(visit: (patch: Patch, slot: number) => void): void {
    this.held.forEach((patch, slot) => patch && this.wants(patch) && visit(patch, slot));
  }
}

/* ------------------------------ Time ------------------------------- */
/*  New land is made a little at a time, or crossing from one patch to */
/*  the next would be felt. All who make it share the time of a frame. */

/** Milliseconds of a frame for new land, and after a leap, when much is missing at once. */
const BUDGET = { usual: 1.5, rush: 10 };
/** Patches this near the camera's own are never left for the next frame: more of them right after a leap. */
const AT_ONCE = { usual: 1, leap: 2 };
let [spent, busy, rush] = [0, false, true];

/** Whether the land round the camera is still being made after a leap to somewhere else. */
export const isLandNew = (): boolean => rush;

/** Call at the start of each frame. */
export function newFrame(): void {
  if (!busy) rush = false;
  [spent, busy] = [0, false];
}

/** Calls `step` until it has nothing left to do, or the time for this frame is up. `leapt` is for the first frame after a leap. */
export function spend(window: PatchWindow, step: () => boolean, leapt: boolean): void {
  busy = true;
  rush ||= leapt;
  const [start, before] = [performance.now(), spent];
  const near = AT_ONCE[leapt ? 'leap' : 'usual'];
  while (window.missesWithin(near) || spent < BUDGET[rush ? 'rush' : 'usual']) {
    if (!step()) return;
    spent = before + performance.now() - start;
  }
}
