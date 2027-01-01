/* ================================================================== */
/*  How long each way of handling a thing takes, and the moments that  */
/*  matter in it, as shares of the whole. The sim says who is doing    */
/*  which to what (Task.using). The motion is in src/view/handling.ts. */
/* ================================================================== */

import type { ObjectType } from '../sim/types';

export interface HandlingDef {
  seconds: number;
  /** When the thing leaves where it was: a pile, a tree, someone's hand. */
  taken?: number;
  /** When it comes to rest where it was put. */
  placed?: number;
}

export const HANDLING = {
  /** Reach, take hold, lift, look, and put away. */
  take: { seconds: 1.9, taken: 0.36 },
  /** Out of the pack and down somewhere. */
  put: { seconds: 1.9, placed: 0.66 },
  /** Out of the pack and into a fire, a pot, or the water. */
  drop: { seconds: 1.8, placed: 0.6 },
  /** One thing down, another up. */
  swap: { seconds: 3.2, taken: 0.62, placed: 0.38 },
  /** From one person's hand to another's. */
  give: { seconds: 2.2 },
  receive: { seconds: 2.2 },
  exchange: { seconds: 3.2 },
  exchange_back: { seconds: 3.2 },
  eat: { seconds: 2.8 },
  /** Dips a cup and drinks. */
  drink: { seconds: 2.7 },
  /** Drinks from what they carry. */
  sip: { seconds: 2.3 },
  /** Puts something in, tends it, and takes out what it has become. */
  cook: { seconds: 4.2, taken: 0.82, placed: 0.22 },
  pound: { seconds: 4, taken: 0.8 },
  weave: { seconds: 3.6 },
  /** Works a thing between both hands until it is something else. */
  shape: { seconds: 4.4 },
  chop: { seconds: 3.4 },
  drum: { seconds: 2.8 },
  dig: { seconds: 3.4, taken: 0.72 },
  /** A blade in one hand, and what is being cut in the other. */
  cut: { seconds: 2.8, taken: 0.3 },
  tap: { seconds: 3 },
  dress: { seconds: 3.4, taken: 0.72 },
  /** Raises a length of wood and ties it. */
  build: { seconds: 3.4, placed: 0.42 },
  /** Two dishes set down, one after the other. */
  lay: { seconds: 3.4, placed: 0.7 },
  tend: { seconds: 2.4 },
  /** Holds a torch down to something that burns, or to what is to burn. */
  kindle: { seconds: 2.6, placed: 0.5 },
  /** Fingers over a carving, a mark or a sign. */
  touch: { seconds: 1.8 },
  /** Holds a line, a net or a bow over the water. As long as the fish takes. */
  angle: { seconds: 6 },
  /** Brings in whatever was on it. */
  haul: { seconds: 2.2, taken: 0.1 },
} as const satisfies Record<string, HandlingDef>;

export type HandlingId = keyof typeof HANDLING;

/** From the point you tap on a thing to where a hand goes in it, in metres up. A jar is tapped on its side and dipped into at the top. */
export const HAND_AT: Partial<Record<ObjectType, number>> = {
  jar: 0.22,
  basket: -0.13,
  trade_mat: -0.08,
  driftwood: -0.25,
  shell_bed: -0.15,
  shell_pen: -0.3,
  feast_site: -0.18,
  kiln: -0.35,
  flood_marker: -0.45,
  // Pulled up by the foot of the stem.
  manioc: -1.05,
};

/** From the middle of a thing to its near side, in metres, where a hand meets it. */
export const HAND_NEAR: Partial<Record<ObjectType, number>> = {
  kiln: 0.95,
  copaiba: 0.44,
  acai: 0.15,
  peach_palm: 0.19,
  cacao: 0.17,
  hearth: 0.2,
  blaze: 0.2,
  hull: 0.3,
  jar: 0.1,
  post: 0.19,
  doorframe: 0.15,
  carved_post: 0.17,
  flood_marker: 0.15,
};
/** What is right underfoot is reached for this far in front. */
export const HAND_AHEAD = 0.42;

/** Things used from here have to be within arm's reach, so whoever uses them walks right up. */
export const ARMS_REACH = 0.4;
