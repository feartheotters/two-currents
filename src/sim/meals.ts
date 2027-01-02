/* ================================================================== */
/*  Eating, and the dishes that raise how much health or endurance a   */
/*  lover can have for a while.                                        */
/* ================================================================== */

import type { Dish } from '../data/dishes';
import { findItem, type ItemDefinition, type Lift } from '../data/items';
import { whatFits } from './pack';
import { bumpStat, maxOf, readStat, setStat } from './stats';
import type { CharId, GameState, RaisedStat } from './types';

export const RAISED_STATS: readonly RaisedStat[] = ['health', 'endurance'];

/** A bar this near the top counts as full. */
const FULL = 0.05;

const isFull = (state: GameState, charId: CharId, stat: RaisedStat): boolean => readStat(state, charId, stat) >= maxOf(state, charId, stat) - FULL;

/** A weaker dish does not take the place of a stronger one that is still at work. */
const takesHold = (state: GameState, charId: CharId, lift: Lift): boolean => lift.by >= (state.characters[charId].raised[lift.stat]?.by ?? 0);

/** Whether eating this now would do anything. */
export function wouldHelp(state: GameState, charId: CharId, item: ItemDefinition): boolean {
  if (item.food > 0 && !isFull(state, charId, 'endurance')) return true;
  return item.lifts !== undefined && (takesHold(state, charId, item.lifts) || !isFull(state, charId, item.lifts.stat));
}

/** What eating does, once the food is out of the pack. Returns the line that tells of it. */
export function nourish(state: GameState, charId: CharId, item: ItemDefinition): { proseId: string; vars: Record<string, string> } {
  const { lifts } = item;
  bumpStat(state, charId, 'endurance', item.food);
  if (item.leaves) {
    const kept = whatFits(state, charId, [item.leaves]);
    state.characters[charId].inventory.push(...kept);
    return { proseId: `toast_ate_${item.id}${kept.length > 0 ? '' : '_full'}`, vars: {} };
  }
  if (!lifts) return { proseId: 'toast_ate', vars: { item: item.name } };
  const holds = takesHold(state, charId, lifts);
  if (holds) state.characters[charId].raised[lifts.stat] = { by: lifts.by, until: state.clock.seconds + lifts.minutes * 60 };
  setStat(state, charId, lifts.stat, maxOf(state, charId, lifts.stat));
  return { proseId: holds ? `toast_raised_${lifts.stat}` : 'toast_ate', vars: { item: item.name, by: String(lifts.by), minutes: String(lifts.minutes) } };
}

/** Brings a bar back to its own size once its dish has worn off. Returns those that have. */
export function wearOff(state: GameState, charId: CharId): RaisedStat[] {
  const { raised } = state.characters[charId];
  return RAISED_STATS.filter((stat) => {
    const lift = raised[stat];
    if (!lift || state.clock.seconds < lift.until) return false;
    delete raised[stat];
    bumpStat(state, charId, stat, 0);
    return true;
  });
}

/** What in the pack would go into a dish, or null if something is missing. Of several that would do, the least valuable. */
export function ingredientsFor(inventory: readonly string[], dish: Dish): string[] | null {
  const used: string[] = [];
  for (const { anyOf, count } of dish.needs) {
    const held = inventory.filter((id) => anyOf.includes(id)).sort((a, b) => (findItem(a)?.value ?? 0) - (findItem(b)?.value ?? 0));
    if (held.length < count) return null;
    used.push(...held.slice(0, count));
  }
  return used;
}
