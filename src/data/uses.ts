/* ================================================================== */
/*  What every household thing is for. Each kind of prop in            */
/*  sim/decor.ts becomes a target of one of these types, and           */
/*  data/affordances.ts says what can be done with each type. To give  */
/*  a new prop a use, add it here and add a row there.                 */
/* ================================================================== */

import type { DecorKind } from '../sim/decor';
import type { ObjectType } from '../sim/types';
import type { ItemDefinition } from './items';
import { REMEDIES } from './weapons';

export interface PropUse {
  type: ObjectType;
  label: string;
  /** Height of the point to tap, above the thing's base. */
  lift: number;
  /** Tells things of one type apart: what a basket holds, which tool a rack gives. */
  tag?: string;
}

export const PROP_USES: Record<DecorKind, PropUse> = {
  jar_big: { type: 'jar', label: 'Water jar', lift: 0.6 },
  jar_trio: { type: 'jar', label: 'Water jars', lift: 0.5 },
  cook_set: { type: 'cook_set', label: 'Cooking pots', lift: 0.4 },
  firewood: { type: 'firewood', label: 'Firewood', lift: 0.35 },
  mortar: { type: 'mortar', label: 'Mortar and pestle', lift: 0.7 },
  platform: { type: 'platform', label: 'Sleeping platform', lift: 0.6 },
  basket_fruit: { type: 'basket', label: 'Basket of fruit', lift: 0.45, tag: 'fruit' },
  basket_roots: { type: 'basket', label: 'Basket of manioc', lift: 0.45, tag: 'roots' },
  basket_stack: { type: 'basket', label: 'Stack of baskets', lift: 0.6, tag: 'stack' },
  hanging_basket: { type: 'basket', label: 'Hanging basket', lift: -0.35, tag: 'hanging' },
  fish_basket: { type: 'fish_basket', label: 'Fish basket', lift: 0.4 },
  stool: { type: 'seat', label: 'Carved stool', lift: 0.4 },
  floor_mat: { type: 'floor_mat', label: 'Floor mat', lift: 0.15 },
  drying_mat: { type: 'drying', label: 'Drying mat', lift: 0.2 },
  rolled_mats: { type: 'mats', label: 'Rolled mats', lift: 0.6 },
  paddles: { type: 'paddles', label: 'Paddles', lift: 1.0 },
  bow: { type: 'bow_rack', label: 'Bow and arrows', lift: 1.0 },
  weapon_rack: { type: 'weapon_rack', label: 'Weapon rack', lift: 1.0 },
  hanging_gourds: { type: 'gourds', label: 'Hanging gourds', lift: -0.35 },
  hanging_herbs: { type: 'herbs', label: 'Drying herbs', lift: -0.3 },
  herb_rack: { type: 'herbs', label: 'Herb rack', lift: 1.1 },
  net_frame: { type: 'net_frame', label: 'Net frame', lift: 1.0 },
  pots_drying: { type: 'pots', label: 'Pots drying', lift: 0.35 },
  trade_mat: { type: 'trade_mat', label: 'Trading mat', lift: 0.2 },
  loom: { type: 'loom', label: 'Loom', lift: 1.0 },
  kiln: { type: 'kiln', label: 'Kiln', lift: 0.9 },
  stock_canoe: { type: 'hull', label: 'Canoe on the stocks', lift: 0.7 },
  maloca_post: { type: 'carved_post', label: 'Carved house post', lift: 1.5 },
};

/** Numbers that shape how things are used. Hours are game hours. */
export const USES = {
  packBase: 8,
  /** How many of one kind of carrier make room. Any beyond that are goods like the rest, and take a place. */
  carriersInUse: 3,
  drinkGain: 1.5,
  jarRefillHours: 1,
  gourdDrinks: 2,
  gourdGain: 2,
  basketRefillHours: 8,
  baitRefillHours: 2,
  herbRefillHours: 6,
  fibreRefillHours: 4,
  caneRefillHours: 4,
  caneYield: 3,
  oilRefillHours: 24,
  dryingHours: 4,
  fedFireHours: 6,
  /** Rest by a fed fire restores this many times faster. */
  fedFireRest: 2,
  bedRefillHours: 8,
  bedYield: 2,
  penSeed: 2,
  penHours: 10,
  penYield: 5,
  paddleBoost: 1.25,
  drumHours: 12,
  drumRange: 330,
} as const;

/** What a basket gives, by its tag. One is drawn at random. */
export const BASKET_YIELD: Record<string, readonly string[]> = {
  fruit: ['acai_berries', 'peach_palm_fruit', 'cacao_pods'],
  roots: ['manioc_root'],
  hanging: ['palm_fibre', 'bait', 'herbs'],
};

/** What lies on the trading mats at the port. There is always more of it. */
export const TRADE_GOODS: readonly string[] = ['painted_pot', 'carry_basket', 'woven_band', 'copaiba_oil', 'dried_fish', 'farinha', 'cacao_pods', 'cacao_seeds', 'herbs', 'manioc_root', 'palm_fibre', 'firewood'];

export const TRADE = {
  /** Two sides of a trade are comparable when they differ by no more than this share of the larger, or by `slack`. */
  within: 0.15,
  slack: 1,
  /** The most of one kind that changes hands at once. */
  mostOfAKind: 4,
} as const;

/** Which things in the pack the wheel offers for each action that asks for one. */
export const ASK_FILTER: Record<string, (item: ItemDefinition) => boolean> = {
  eat: (item) => item.food > 0,
  eat_here: (item) => item.food > 0,
  cook: (item) => item.cooksTo !== undefined,
  pound: (item) => item.poundsTo !== undefined,
  hang_fish: (item) => item.driesTo !== undefined,
  tend_wounds: (item) => item.id in REMEDIES,
};

/** What is cut into the house posts. Each post tells one of these. */
export const CARVINGS: readonly string[] = ['carving_frog', 'carving_flood', 'carving_boto', 'carving_samauma'];

/** Which of them this post tells. */
export function carvingOf(postId: string): string {
  let sum = 0;
  for (const ch of postId) sum += ch.charCodeAt(0);
  return CARVINGS[sum % CARVINGS.length];
}

/* ------------------------------ Fishing ---------------------------- */

export type FishingMethod = 'bow' | 'cast_net' | 'hand_line';

export interface FishingRule {
  tool: FishingMethod;
  /** Bows need light to shoot by. */
  dayOnly: boolean;
  /** Uses up one bait. */
  bait: boolean;
  /** Seconds the fish stays on, to strike in. */
  window: number;
  /** How many come up at once. */
  count: number;
  /** What bites, with its share of the bites, by day and by night. */
  day: ReadonlyArray<readonly [string, number]>;
  night: ReadonlyArray<readonly [string, number]>;
}

/** Tried in this order: the first tool carried that works right now is the one used. */
export const FISHING: readonly FishingRule[] = [
  { tool: 'bow', dayOnly: true, bait: false, window: 1.5, count: 1, day: [['tucunare', 7], ['piaba', 2], ['pirarucu', 1]], night: [] },
  { tool: 'cast_net', dayOnly: false, bait: false, window: 1.9, count: 2, day: [['piaba', 9], ['tucunare', 1]], night: [['piaba', 10]] },
  { tool: 'hand_line', dayOnly: false, bait: true, window: 1.6, count: 1, day: [['tucunare', 5], ['piaba', 3], ['pirarucu', 2]], night: [['surubim', 7], ['pirarucu', 2], ['piaba', 1]] },
];

/** Seconds before a bite: at least the first, at most the sum. */
export const BITE_WAIT = [2.4, 4.6] as const;
