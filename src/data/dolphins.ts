/* ================================================================== */
/*  The river dolphins that can be ridden: their names, where each one */
/*  lives, and every number of the riding. They are like wild horses:  */
/*  they fight whoever takes hold, and get used to one rider at a      */
/*  time, the longer that rider has been on their back.                */
/* ================================================================== */

import { ANIMALS, WILD_ANIMALS } from './species';

export interface Dolphin {
  id: string;
  /** What the rider calls it, once it is tame. */
  name: string;
  /** The middle of its own stretch of water. */
  x: number;
  z: number;
}

const NAMES = ['Pitanga', 'Murici', 'Guará', 'Bacuri', 'Tucumã', 'Cupuí', 'Ingá', 'Jurema'];

/** In the order the view counts them, which is how they get their ids. New pods go at the end. */
export const DOLPHINS: readonly Dolphin[] = [...ANIMALS, ...WILD_ANIMALS]
  .filter(({ species }) => species === 'boto')
  .flatMap(({ x, z, count }) => Array.from({ length: count }, () => ({ x, z })))
  .map(({ x, z }, i) => ({ id: `boto_${i + 1}`, name: NAMES[i % NAMES.length], x, z }));

export const findDolphin = (id: string): Dolphin | undefined => DOLPHINS.find((dolphin) => dolphin.id === id);

/** Metres, seconds and radians. A pair is for a wild one and for one that is all but tame. */
export const RIDE = {
  /** Seconds on its back until a dolphin is tame. */
  tameAfter: 90,
  /** Seconds for the rider to settle in behind the fin. */
  mount: 0.6,
  /** How near a hand must be to the dolphin to take hold. */
  reach: 2.4,
  /** Seconds a swimmer goes after one before giving up. */
  chase: 14,
  /** Its own pace while it fights, and a tame one's pace, steered, at ease and with Run. */
  wildSpeed: 4.6,
  cruise: 4.4,
  fast: 7.4,
  accel: 3.6,
  turnRate: 1.7,
  /** Extra turn as it lurches to a side. */
  lurch: 2.3,
  /** Share of the grip lost in each second of a lurch, a dive or a leap. */
  slip: [0.42, 0.13],
  /** Pushing the way it throws you saves this share of that. Pushing the other way costs this much more. */
  lean: 0.68,
  against: 0.5,
  /** Grip won back in each quiet second. */
  recover: 0.16,
  /** How long each fit lasts, and the quiet between two of them. */
  fit: [1.5, 1.0],
  quiet: [0.9, 6.5],
  dive: 1.5,
  leap: 1.15,
  /** Water it needs, and how far ahead it looks for it. */
  depth: 1.05,
  ahead: 4,
  /** How far under the surface its middle is while it carries someone, and while it waits: its back and fin show. */
  swimsAt: -0.04,
  waitsAt: 0.14,
  /** What an attack costs in trust. */
  betrayed: 0.6,
} as const;

/** Coming to a whistle. */
export const WHISTLE = {
  /** Seconds between two. */
  every: 2,
  /** Deep water has to be this near. */
  shore: 12,
  /** Out of sight, it comes from this far off along the water. */
  from: 45,
  speed: 8.5,
  /** Seconds before it gives up on finding its rider. */
  patience: 45,
  /** Seconds a tame one stays around, and one that has just thrown its rider. */
  stays: 180,
  lingers: 45,
  /** It goes home when its rider is this far off. */
  leash: 45,
} as const;

/** What to say of how far along it is. The last one whose trust has been reached. */
export const TRUST_STAGES: ReadonlyArray<{ from: number; text: string }> = [
  { from: 0, text: 'Wild' },
  { from: 0.15, text: 'Wary of you' },
  { from: 0.45, text: 'Getting used to you' },
  { from: 0.8, text: 'Nearly tame' },
  { from: 1, text: 'Tame. It knows your whistle.' },
];
