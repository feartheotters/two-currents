/* ================================================================== */
/*  Clues: physical signs left on posts and doorframes. One lover      */
/*  places them; the other finds them. Finding and reading them        */
/*  rightly feeds trailResonance.                                      */
/* ================================================================== */

import { CLUE_TYPE_BY_ANCHOR } from '../data/clues';
import { RULES } from '../data/rules';
import { findObject } from './layout';
import { bumpStat, partnerOf } from './stats';
import type { CharId, Clue, ClueMeaning, ClueType, GameState } from './types';
import { distance } from './math';

export function isAnchor(objectId: string): boolean {
  const object = findObject(objectId);
  return object?.type === 'post' || object?.type === 'doorframe';
}

export function cluesAt(state: GameState, anchorId: string): Clue[] {
  return state.clues.filter((clue) => clue.anchorId === anchorId);
}

export function ownClueAt(state: GameState, charId: CharId, anchorId: string): Clue | undefined {
  return state.clues.find((clue) => clue.anchorId === anchorId && clue.author === charId);
}

/** The partner's sign on this anchor that this lover has not yet read. */
export function unreadClueAt(state: GameState, charId: CharId, anchorId: string): Clue | undefined {
  return state.clues.find((clue) => clue.anchorId === anchorId && clue.author === partnerOf(charId) && !clue.discovered);
}

export function canPlaceClue(state: GameState, charId: CharId, anchorId: string): boolean {
  return isAnchor(anchorId) && ownClueAt(state, charId, anchorId) === undefined;
}

export function clueTypeFor(anchorId: string): ClueType {
  const object = findObject(anchorId);
  return CLUE_TYPE_BY_ANCHOR[object?.id ?? ''] ?? CLUE_TYPE_BY_ANCHOR[object?.type ?? ''] ?? 'buriti_knot';
}

/** Places a sign on an anchor. One sign per author per anchor. */
export function placeClue(state: GameState, charId: CharId, anchorId: string, meaning: ClueMeaning, type: ClueType = clueTypeFor(anchorId)): Clue | null {
  if (!canPlaceClue(state, charId, anchorId)) return null;
  const clue: Clue = { id: `clue_${state.clues.length}_${charId}_${anchorId}`, anchorId, author: charId, type, meaning, placedAt: state.clock.hours, discovered: false };
  state.clues.push(clue);
  return clue;
}

/**
 * The simulated companion notices the other lover's signs within `radius` and takes them to heart.
 * Each one found raises trailResonance. Returns the clues found.
 */
export function discoverCluesNear(state: GameState, finder: CharId, x: number, z: number, radius: number): Clue[] {
  const found: Clue[] = [];
  for (const clue of state.clues) {
    if (clue.discovered || clue.author === finder) continue;
    const anchor = findObject(clue.anchorId);
    if (!anchor || distance(anchor.x, anchor.z, x, z) > radius) continue;
    clue.discovered = true;
    bumpStat(state, finder, 'trailResonance', RULES.companionReadResonance);
    bumpStat(state, finder, 'personal.warmth', 1);
    found.push(clue);
  }
  return found;
}

/** The player reads a partner's sign and guesses its meaning. A sign can be read once. */
export function readClue(state: GameState, reader: CharId, clueId: string, guess: ClueMeaning): boolean {
  const clue = state.clues.find((entry) => entry.id === clueId);
  if (!clue || clue.author === reader || clue.discovered) return false;
  clue.discovered = true;
  const correct = guess === clue.meaning;
  if (correct) {
    bumpStat(state, reader, 'trailResonance', RULES.clueReadResonance);
    bumpStat(state, reader, 'personal.warmth', 1);
  } else {
    bumpStat(state, reader, 'personal.longing', RULES.clueMisreadLonging);
  }
  return correct;
}
