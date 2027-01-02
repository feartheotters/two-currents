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

/** The crown of a broadleaf tree: clumps of leaves round the top of the trunk, each at the end of a bough. */
export interface CrownForm {
  wide: number;
  tall: number;
  low: number;
  clumps: number;
  radius: number;
  flat?: number;
  /** Radius of a bough where it leaves the trunk. */
  branch: number;
}

/** The crowns of the trees that have boughs and can be climbed. The view grows the trees from these, and people sit on them. */
export const CROWNS: Record<Exclude<ClimbKind, 'acai'>, CrownForm> = {
  canopy_round: { wide: 3.7, tall: 2.2, low: 9.4, clumps: 13, radius: 1.65, branch: 0.13 },
  canopy_tall: { wide: 3.1, tall: 3.3, low: 11.0, clumps: 13, radius: 1.6, branch: 0.13 },
  canopy_flat: { wide: 4.6, tall: 1.3, low: 10.2, clumps: 13, radius: 1.6, flat: 1, branch: 0.13 },
  copaiba: { wide: 3.5, tall: 2.6, low: 10.8, clumps: 12, radius: 2.0, branch: 0.14 },
  igapo: { wide: 3.2, tall: 1.7, low: 9.6, clumps: 11, radius: 1.3, branch: 0.1 },
};

/** Boughs leave the trunk from this share of its height upward. */
export const BOUGHS_FROM = 0.62;
/** How far each tree's crown is bent out of the shape of its kind, in metres. */
export const LOOSE = 0.95;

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

/** Sitting on a bough. Metres and seconds. */
export const PERCH = {
  /** From the bark of the trunk to the middle of whoever sits nearest it, and how far out from there anyone goes. */
  fromTrunk: 0.34,
  longest: 1.5,
  /** How much further out than that they first sit down, where there is room. Right against the trunk it fills half the view. */
  settles: 0.55,
  /** The thinnest wood anyone trusts, as a radius, and the steepest bough: metres up for each metre along. */
  thinnest: 0.055,
  steepest: 0.5,
  /** How far above the top of the bare trunk the seat may be: they climb on up among the boughs to it. */
  reach: [-0.6, 3.8],
  /** From the top of the wood down to where the feet would be if they stood this high: what makes the hips come to rest on it. */
  hips: 0.87,
  /** Anyone holding the trunk this near the top of their climb is offered a seat. */
  offer: 2.5,
  /** How far round the trunk from the bough they hold on before they swing over, in radians, how long that takes, and how far they heave themselves up on the way. */
  beside: 0.8,
  mount: 1.15,
  heave: 0.1,
  /** Metres a second along it, and quarter turns a second from one side to the other. */
  shuffle: 0.45,
  turns: 2.4,
  /** How far the back turns with ease, in radians. */
  twist: 1.55,
  /** Seconds of steering toward the trunk before they take hold of it. */
  leaves: 0.35,
  /** Room for the back and head, and to either side. */
  headroom: 1.05,
  elbowRoom: 0.3,
} as const;
