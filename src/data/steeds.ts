/* ================================================================== */
/*  The two animals of the land and the air that can be ridden: the    */
/*  tapir, and the giant harpy eagle the stories call the uiraçu.      */
/*  Where each one lives, what it is called once it is tame, and every */
/*  number of the riding. They fight whoever climbs on, as dolphins do */
/*  (data/dolphins.ts), and get used to one rider at a time.           */
/* ================================================================== */

import { ANIMALS, WILD_ANIMALS } from './species';

export type SteedKind = 'tapir' | 'eagle';

export interface Steed {
  id: string;
  kind: SteedKind;
  /** What the rider calls it, once it is tame. */
  name: string;
  /** The middle of its own ground. An eagle stands on this very spot. */
  x: number;
  z: number;
}

const NAMES: Record<SteedKind, readonly string[]> = {
  tapir: ['Caju', 'Umbu', 'Cambuí', 'Araçá', 'Mangaba'],
  eagle: ['Ibitu', 'Araci', 'Jaci'],
};

/** In the order the view counts them, which is how they get their ids. New ones go at the end. */
const every = (kind: SteedKind): Steed[] => [...ANIMALS, ...WILD_ANIMALS]
  .filter(({ species }) => species === kind)
  .flatMap(({ x, z, count }) => Array.from({ length: count }, () => ({ x, z })))
  .map(({ x, z }, i) => ({ id: `${kind}_${i + 1}`, kind, name: NAMES[kind][i % NAMES[kind].length], x, z }));

export const TAPIRS: readonly Steed[] = every('tapir');
export const EAGLES: readonly Steed[] = every('eagle');
export const STEEDS: readonly Steed[] = [...TAPIRS, ...EAGLES];

export const findSteed = (id: string): Steed | undefined => STEEDS.find((steed) => steed.id === id);

/** What fighting a rider is like. The dolphins' RIDE has the same fields. A pair is for a wild one and for one that is all but tame. */
export interface Temper {
  tameAfter: number;
  slip: readonly [number, number];
  lean: number;
  against: number;
  recover: number;
  fit: readonly [number, number];
  quiet: readonly [number, number];
}

/** Metres, seconds and radians. */
export const TAPIR = {
  /** Seconds on its back until it is tame. */
  tameAfter: 45,
  slip: [0.4, 0.13],
  lean: 0.7,
  against: 0.5,
  recover: 0.18,
  fit: [1.4, 0.9],
  quiet: [1, 6],
  /** How near someone must be to climb on, and how long after it they go before giving up. */
  reach: 2.3,
  chase: 14,
  /** From the ground under its feet to the feet of whoever sits on it. */
  seat: 0.17,
  /** Its own pace while it fights, and a tame one's, with and without Run. */
  wildSpeed: 5.2,
  cruise: 4.6,
  fast: 8.6,
  swims: 2.6,
  accel: 7,
  turnRate: 2.4,
  lurch: 2.6,
  /** Height of a buck. */
  buck: 0.42,
  /** Deeper than this it swims, with its back just out of the water. */
  floats: 0.82,
  /** The steepest it goes up or down. */
  slope: 1.25,
  /** What an attack costs in trust. */
  betrayed: 0.6,
} as const;

export const EAGLE = {
  tameAfter: 75,
  slip: [0.36, 0.12],
  lean: 0.7,
  against: 0.5,
  recover: 0.17,
  fit: [1.6, 1.1],
  quiet: [1.1, 6.5],
  reach: 3,
  chase: 14,
  /** From the middle of its body to the feet of whoever sits on it, and from the ground to the middle of its body while it stands. */
  seat: -0.42,
  stands: 1.28,
  /** How far it stands from level with someone on it. */
  stoops: -0.3,
  /** How fast it likes to go: wild, with someone it knows, with Run, and on the way down. In the air it never stops. What its wings allow is in data/flight.ts. */
  wildSpeed: 12,
  cruise: 13,
  fast: 18.5,
  swoops: 22,
  /** On the ground. */
  walks: 1.7,
  /** The most it is asked to turn. How much of that it can do depends on its speed. */
  turnRate: 1.35,
  lurch: 1.7,
  /** How fast it turns while it waits for its rider to choose a way. */
  circles: 0.42,
  /** Speed upward off its legs, and how high up it begins to lean back to land. */
  leaps: 4,
  flares: 4.5,
  /** A dive or a rearing up, in metres. */
  dive: 3,
  rear: 1.6,
  /** How high above the ground a wild one flies, and how high any can. */
  wildHeight: 10,
  ceiling: 46,
  /** It keeps this far above the ground unless it is told to go down, and this far above water always. */
  clears: 2.6,
  overWater: 1.2,
  /** Below this it goes round walls as well as trunks. */
  walls: 7,
  /** A wild one turns back when it is this far from home. */
  roams: 70,
  /** Seconds after someone climbs on before a wild one takes off. */
  startled: 0.9,
  betrayed: 0.6,
} as const;

/** Leaping onto a tapir. */
export const LEAP = {
  /** Speed upward at the start, and the most across, from a tree and from the eagle. */
  up: 3.6,
  fromTree: 7.5,
  fromEagle: 10,
  /** It has to be this much lower. */
  drop: 1.2,
  /** Someone who falls this near to a tapir's back lands on it. */
  lands: 1.05,
  /** What it does for the tapir's trust to be dropped in on like that. */
  daring: 0.12,
  /** The highest anyone will jump off the eagle over hard ground, when there is no tapir. */
  dares: 6,
} as const;

/** Coming when called, and waiting. */
export const CALLED = {
  /** Out of sight, they come from this far off. */
  tapirFrom: 42,
  eagleFrom: 80,
  tapirSpeed: 7.5,
  /** How the eagle comes in to land: see sim/perching.ts. */
  flies: { cruise: 13.5, high: 24, slope: 0.45, dips: 0, near: 0.9, wide: true },
  /** How near they come, and how far out the eagle looks for a place to land. */
  stops: 2.6,
  lands: 22,
  /** Room it needs to come down. */
  room: 1.6,
  patience: 45,
  /** Seconds a tame one waits, and a wild tapir that has just thrown its rider. */
  stays: 420,
  lingers: 40,
  /** It goes home when its rider is this far off. */
  leash: 160,
  /** Out of everyone's sight. */
  gone: 70,
} as const;
