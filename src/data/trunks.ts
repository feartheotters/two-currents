/* ================================================================== */
/*  The trunks that can be climbed: their shape and how far up a       */
/*  climber gets. The view builds the bark from the same numbers, so   */
/*  hands and feet land on it. One unit is a metre at scale 1.         */
/* ================================================================== */

export interface TrunkForm {
  height: number;
  foot: number;
  top: number;
  /** How far the foot spreads into roots, as a share of its radius, and into how many. */
  flare?: number;
  roots?: number;
  lean?: number;
  seed: number;
}

export type ClimbKind = 'canopy_round' | 'canopy_tall' | 'canopy_flat' | 'copaiba' | 'igapo' | 'acai';

/* Not here: peach palms, whose trunks are ringed with long black spines, kapoks, which are far too broad to hold, and cacao, which is no taller than a person. */
export const TRUNKS: Record<ClimbKind, TrunkForm> = {
  canopy_round: { height: 13, foot: 0.36, top: 0.17, flare: 0.9, roots: 5, lean: 0.5, seed: 1.3 },
  canopy_tall: { height: 17, foot: 0.4, top: 0.17, flare: 1.5, roots: 4, lean: -0.6, seed: 4.1 },
  canopy_flat: { height: 12, foot: 0.33, top: 0.18, flare: 0.7, roots: 6, lean: 0.9, seed: 7.7 },
  copaiba: { height: 15, foot: 0.44, top: 0.2, flare: 0.8, roots: 5, lean: 0.5, seed: 6.4 },
  igapo: { height: 13.5, foot: 0.25, top: 0.12, flare: 0.2, roots: 5, lean: 0.8, seed: 2.6 },
  acai: { height: 9.4, foot: 0.094, top: 0.06, flare: 0.5, roots: 7, lean: 0.7, seed: 1 },
};

export interface ClimbForm {
  /** Share of the trunk's height where the way is barred, by boughs or by fronds, and how far below it the feet stop, in metres. */
  crown: number;
  below: number;
  /** Stilt roots round the foot: how far out they stand on the ground, and how high they meet the trunk. */
  stilts?: readonly [number, number];
  /** Sides of the trunk that are clear of other stems, in the tree's own turn, in radians. */
  sides?: readonly number[];
}

export const CLIMB_FORMS: Record<ClimbKind, ClimbForm> = {
  canopy_round: { crown: 0.62, below: 0.9 },
  canopy_tall: { crown: 0.62, below: 0.9 },
  canopy_flat: { crown: 0.62, below: 0.9 },
  copaiba: { crown: 0.62, below: 0.9 },
  igapo: { crown: 0.62, below: 0.9, stilts: [0.95, 2.4] },
  acai: { crown: 1, below: 2, sides: [0.95, 4.09] },
};

export const CLIMB = {
  /** Metres a second up, down, round the trunk, and letting yourself slide. */
  up: 1.35,
  down: 1.9,
  around: 0.9,
  slide: 3.6,
  /** From the bark to the middle of the climber's body. */
  standoff: 0.22,
  /** How near the trunk must be to take hold of it with a jump, and to be offered it by the Act key, in metres from the bark. */
  grab: 0.62,
  offer: 0.95,
  /** A leap from the trunk: speed away from it and upward. */
  leapOut: 3.3,
  leapUp: 3.4,
} as const;

/** Climbing boulders and cliffs. Metres, seconds and radians. */
export const ROCK = {
  /** No faster than a person can place one hand or foot at a time. `slide` is the way down with Act: also climbed, a little quicker. */
  up: 0.6,
  down: 0.7,
  around: 0.45,
  slide: 0.9,
  /** A face is climbed where it is steeper than this, and stood on where it is gentler than that: metres up for each metre along. */
  steep: 1.35,
  gentle: 1.05,
  /** Rock that ends less than this far above the feet is stepped or jumped onto, not climbed. */
  least: 1.1,
  /** How near the face must be to take hold of it with a jump, and to be offered it by the Act key, from the middle of the body. */
  grab: 1.05,
  offer: 1.5,
  /** The body tips this far back under a bulge, and this far forward over a brow. */
  leansBack: -0.12,
  leansIn: 0.8,
  /** Walking off a brow, someone turns and holds on. Faster than this they go over it. */
  holdsBelow: 4.6,
  /** How far off the face the body keeps: height along it from the feet, and the least room there. */
  room: [[0.1, 0.07], [0.5, 0.26], [0.9, 0.27], [1.3, 0.24], [1.62, 0.14]],
} as const;

/** What a drop costs. Heights are in metres, from the highest point to the landing. */
export const FALL = {
  /** No harm up to here. A standing jump is 0.8 m. */
  safe: 3,
  /** Health lost for each metre beyond that. Health is 0 to 100. */
  perMetre: 9,
  /** Water this deep takes all the harm out of any drop. */
  softWater: 1.6,
  /** From here the knees fold on landing, and from here a hurt body staggers. */
  crouch: 1.6,
  stagger: 5,
} as const;
