/* ================================================================== */
/*  What a place beyond the first valley is made of. To add one: a     */
/*  file beside this one, and a line in index.ts. Everything that has  */
/*  to know about it (ground, forest, route finding, map, rumours, the */
/*  moment of finding it) reads it from there.                         */
/* ================================================================== */

import type { ObjectType } from '../../sim/types';
import type { Vec2 } from '../../sim/math';
import type { Species } from '../../sim/layout';

/** What the ground is, each 0 to 1. What is left is forest floor. */
export interface GroundLook {
  /** Trodden or bare earth. */
  earth?: number;
  /** Bleached: white sand, salt, a beach. Lies on top of earth. */
  pale?: number;
  /** Bare stone. */
  rock?: number;
}

export interface RegionThing {
  id: string;
  type: ObjectType;
  label: string;
  /** Metres from the middle of the place, east and south. */
  at: readonly [number, number];
  /** Where to stand to use it. A step to the south if left out. */
  stand?: readonly [number, number];
  lift?: number;
  tag?: string;
  /** Radius of something to bump into. */
  solid?: number;
}

export interface RegionPlant {
  species: Species;
  at: readonly [number, number];
  scale?: number;
}

export interface Region {
  id: string;
  /** As written on the map. */
  title: string;
  /** As people say it: "seen near …". */
  place: string;
  x: number;
  z: number;
  /** Beyond this many metres from its middle, nothing is changed. */
  reach: number;
  /** Someone this near has found it. */
  found: number;
  /** The height of the ground, given what it would be otherwise. `dx`, `dz` are metres from the middle. `rough` and `fine` are noise, -1 to 1. */
  shape?(h: number, dx: number, dz: number, rough: number, fine: number): number;
  look?(dx: number, dz: number): GroundLook;
  /** How much of the usual forest grows, 0 to 1. */
  forest?(dx: number, dz: number): number;
  /** Trails that lead here, in world coordinates. They may run on past the seam: -1300 is the same as 900. */
  trails?: Record<string, Vec2[]>;
  things?: readonly RegionThing[];
  plants?: readonly RegionPlant[];
  /** Stones to climb over and shelter by: x, z, size in metres. */
  boulders?: ReadonlyArray<readonly [number, number, number]>;
  /** Houses that stand here. `turn` is the way of the long side. */
  houses?: ReadonlyArray<{ id: string; at: readonly [number, number]; turn: number }>;
}
