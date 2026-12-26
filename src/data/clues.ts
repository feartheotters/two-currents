/* ================================================================== */
/*  Trail signs: what they are made of and what they can say.          */
/* ================================================================== */

import type { ClueMeaning, ClueType } from '../sim/types';

export interface ClueTypeDefinition {
  id: ClueType;
  name: string;
  color: string;
}

export const CLUE_TYPES: readonly ClueTypeDefinition[] = [
  { id: 'buriti_knot', name: 'Buriti palm knot', color: '#c9a660' },
  { id: 'painted_potsherd', name: 'Painted potsherd', color: '#b4532a' },
  { id: 'bark_spiral', name: 'Carved bark spiral', color: '#e8dcc0' },
];

export interface ClueMeaningDefinition {
  id: ClueMeaning;
  /** Prose id of the label when leaving a sign. */
  leaveLabelId: string;
  /** Prose id of the label when guessing a sign. */
  guessLabelId: string;
}

export const CLUE_MEANINGS: readonly ClueMeaningDefinition[] = [
  { id: 'by_water', leaveLabelId: 'clue_leave_by_water', guessLabelId: 'clue_guess_by_water' },
  { id: 'by_ridge', leaveLabelId: 'clue_leave_by_ridge', guessLabelId: 'clue_guess_by_ridge' },
  { id: 'wait_samauma', leaveLabelId: 'clue_leave_wait_samauma', guessLabelId: 'clue_guess_wait_samauma' },
];

/** Which kind of sign suits an anchor. Keyed by object id first, then by object type. */
export const CLUE_TYPE_BY_ANCHOR: Record<string, ClueType> = {
  post: 'buriti_knot',
  doorframe: 'painted_potsherd',
  island_root: 'bark_spiral',
  plaza_post: 'bark_spiral',
};

export function clueSceneIdFor(type: ClueType, meaning: ClueMeaning): string {
  return `sign_${type}_${meaning}`;
}

export function clueProseIdFor(type: ClueType, meaning: ClueMeaning): string {
  return `clue_desc_${type}_${meaning}`;
}
