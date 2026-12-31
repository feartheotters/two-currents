/* ================================================================== */
/*  How much a lover can carry. Things of one kind lie together and    */
/*  take one place between them, however many there are. Baskets and    */
/*  pots take none and make more, up to three of each. The inventory   */
/*  itself stays a plain list with one entry for each thing.           */
/* ================================================================== */

import { findItem } from '../data/items';
import { USES } from '../data/uses';
import type { CharId, GameState } from './types';

export interface Stack {
  itemId: string;
  count: number;
}

/** What is in the pack, one row for each kind, in the order they were first put in. */
export function stacksOf(inventory: readonly string[]): Stack[] {
  const counts = new Map<string, number>();
  for (const itemId of inventory) counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
  return [...counts].map(([itemId, count]) => ({ itemId, count }));
}

/** How many kinds of thing these can be carried with: what two arms hold, and more for each basket and pot. */
function placesIn(inventory: readonly string[]): number {
  return stacksOf(inventory).reduce((sum, { itemId, count }) => sum + (findItem(itemId)?.room ?? 0) * Math.min(count, USES.carriersInUse), USES.packBase as number);
}

/** How many of those places these fill. Baskets and pots in use fill none: the other things are in them. */
function filledBy(inventory: readonly string[]): number {
  return stacksOf(inventory).filter(({ itemId, count }) => !findItem(itemId)?.room || count > USES.carriersInUse).length;
}

export function packLimit(state: GameState, charId: CharId): number {
  return placesIn(state.characters[charId].inventory);
}

/** How many places have something in them. */
export function packFilled(state: GameState, charId: CharId): number {
  return filledBy(state.characters[charId].inventory);
}

/** Places with nothing in them yet. */
export function packRoom(state: GameState, charId: CharId): number {
  return Math.max(0, packLimit(state, charId) - packFilled(state, charId));
}

function without(inventory: readonly string[], going: readonly string[]): string[] {
  const left = [...inventory];
  for (const itemId of going) if (left.includes(itemId)) left.splice(left.indexOf(itemId), 1);
  return left;
}

/** Which of `coming` there is a place for, once `going` has been taken out. */
export function whatFits(state: GameState, charId: CharId, coming: readonly string[], going: readonly string[] = []): string[] {
  let held = without(state.characters[charId].inventory, going);
  // What makes room comes first, so that a basket got along with a fish can hold the fish.
  const fits = new Map<string, number>();
  for (const itemId of [...coming].sort((a, b) => (findItem(b)?.room ?? 0) - (findItem(a)?.room ?? 0))) {
    const next = [...held, itemId];
    if (filledBy(next) > placesIn(next) && filledBy(next) > filledBy(held)) continue;
    held = next;
    fits.set(itemId, (fits.get(itemId) ?? 0) + 1);
  }
  return coming.filter((itemId) => {
    const left = fits.get(itemId) ?? 0;
    fits.set(itemId, left - 1);
    return left > 0;
  });
}

/** Whether parting with `going` would leave things with nothing to carry them in: a basket has to be emptied first. */
export function wouldSpill(state: GameState, charId: CharId, going: readonly string[], coming: readonly string[] = []): boolean {
  const { inventory } = state.characters[charId];
  const after = [...without(inventory, going), ...coming];
  const over = filledBy(after) - placesIn(after);
  return over > 0 && over > filledBy(inventory) - placesIn(inventory);
}
