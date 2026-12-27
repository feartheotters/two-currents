/* How much a lover can carry. A carrying basket makes room for more. */

import { USES } from '../data/uses';
import type { CharId, GameState } from './types';

export function packLimit(state: GameState, charId: CharId): number {
  return state.characters[charId].tools.includes('carry_basket') ? USES.packWithBasket : USES.packBase;
}

export function packRoom(state: GameState, charId: CharId): number {
  return packLimit(state, charId) - state.characters[charId].inventory.length;
}
