/* ================================================================== */
/*  How much a lover can carry. Things of one kind lie together and    */
/*  take one place between them, however many there are. The inventory */
/*  itself stays a plain list with one entry for each thing.           */
/* ================================================================== */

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

/** How many kinds of thing the pack has places for. A carrying basket makes room for more. */
export function packLimit(state: GameState, charId: CharId): number {
  return state.characters[charId].tools.includes('carry_basket') ? USES.packWithBasket : USES.packBase;
}

/** Places with nothing in them yet. */
export function packRoom(state: GameState, charId: CharId): number {
  return packLimit(state, charId) - new Set(state.characters[charId].inventory).size;
}

/** Which of `coming` there is a place for, once `going` has been taken out. */
export function whatFits(state: GameState, charId: CharId, coming: readonly string[], going: readonly string[] = []): string[] {
  const left = [...state.characters[charId].inventory];
  for (const itemId of going) if (left.includes(itemId)) left.splice(left.indexOf(itemId), 1);
  const kinds = new Set(left);
  const limit = packLimit(state, charId);
  return coming.filter((itemId) => {
    if (!kinds.has(itemId) && kinds.size >= limit) return false;
    kinds.add(itemId);
    return true;
  });
}
