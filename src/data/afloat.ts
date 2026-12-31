/* ================================================================== */
/*  What rising water does to things that stand on the ground. Wood,   */
/*  mats and baskets float; clay, stone and whatever is set in the     */
/*  earth stay where they are. Metres and hours.                       */
/* ================================================================== */

import type { DecorKind } from '../sim/decor';

export interface FloatRule {
  /** How deep the water has to be over the ground before the thing comes loose. */
  start: number;
  /** How much of it is under water while it floats. */
  draught: number;
  /** How far it is carried from its place, at most. */
  drift: number;
}

/** Things not named here do not float. */
export const FLOATS: Partial<Record<DecorKind, FloatRule>> = {
  firewood: { start: 0.2, draught: 0.07, drift: 0.9 },
  basket_fruit: { start: 0.1, draught: 0.1, drift: 1.6 },
  basket_roots: { start: 0.14, draught: 0.14, drift: 1.4 },
  basket_stack: { start: 0.06, draught: 0.06, drift: 1.7 },
  fish_basket: { start: 0.08, draught: 0.08, drift: 1.6 },
  stool: { start: 0.12, draught: 0.12, drift: 1.4 },
  mortar: { start: 0.4, draught: 0.4, drift: 1 },
  floor_mat: { start: 0.03, draught: 0, drift: 1.2 },
  drying_mat: { start: 0.03, draught: 0, drift: 1.2 },
  rolled_mats: { start: 0.08, draught: 0.08, drift: 1.5 },
  trade_mat: { start: 0.04, draught: 0, drift: 1.3 },
  // It lies on rollers, so the water has to reach its hull first. Too heavy to be carried off.
  stock_canoe: { start: 0.34, draught: 0.14, drift: 0 },
};

/** A split log for sitting on. */
export const SEAT_FLOATS: FloatRule = { start: 0.12, draught: 0.1, drift: 1.4 };

/** Things out of a pack that go to the bottom. All the others float. */
export const SINKS: ReadonlySet<string> = new Set(['clay', 'unfired_pot', 'painted_pot', 'mussels', 'steamed_mussels', 'greenstone_bead', 'manioc_root', 'fish_broth', 'hunters_stew', 'peach_palm_mash', 'cacao_porridge']);

/** From the depth at which a thing comes loose to the depth at which it floats freely. */
export const LOOSENS = 0.08;

export const FIRE = {
  /** Height of the clay bed under a fire on boards. */
  bed: 0.07,
  /** Water this deep over the bed of a fire has put it out. Less makes it small and smoky. */
  drowns: 0.05,
  /** Hours the ashes have to dry before the town has the fire going again. A player with firewood need not wait. */
  dries: 6,
  /** How near a player has to be to be told that a fire has gone out. */
  noticed: 20,
} as const;

/** Someone sitting or lying gets up when the water over their place is this deep. */
export const SOAKED = 0.1;
