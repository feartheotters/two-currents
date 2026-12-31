/* ================================================================== */
/*  Generic stat access by path, so a new stat needs no new code.      */
/*                                                                     */
/*  'communityTrust'    world stat                                     */
/*  'endurance'         character stat of the acting lover             */
/*  'personal.warmth'   personal key of the acting lover               */
/*  'flag.name'         numeric flag owned by the acting lover         */
/*  'pair.warmth'       read-only sum of both lovers' personal key     */
/* ================================================================== */

import { FLAG_RANGE, OPEN_RANGE, findStat } from '../data/stats';
import { clamp } from './math';
import { CHAR_IDS, type CharId, type GameState, type RaisedStat } from './types';

export function partnerOf(charId: CharId): CharId {
  return charId === 'yara' ? 'kaue' : 'yara';
}

export function flagKey(actor: CharId, name: string): string {
  return `${actor}.${name}`;
}

interface StatRef {
  bag: Record<string, number>;
  key: string;
  min: number;
  max: number;
}

/** The most of a stat there can be right now. A strengthening dish raises it for a while. */
export function maxOf(state: GameState, actor: CharId, path: string): number {
  const raised = state.characters[actor].raised[path as RaisedStat]?.by ?? 0;
  return (findStat(path) ?? OPEN_RANGE).max + raised;
}

function locateStat(state: GameState, actor: CharId, path: string): StatRef {
  const range = findStat(path) ?? OPEN_RANGE;
  if (path.startsWith('personal.')) return { bag: state.characters[actor].personal, key: path.slice('personal.'.length), min: range.min, max: range.max };
  if (path.startsWith('flag.')) return { bag: state.flags, key: flagKey(actor, path.slice('flag.'.length)), ...FLAG_RANGE };
  const bag = findStat(path)?.scope === 'character' ? state.characters[actor].stats : state.world;
  return { bag, key: path, min: range.min, max: maxOf(state, actor, path) };
}

export function readStat(state: GameState, actor: CharId, path: string): number {
  if (path.startsWith('pair.')) {
    const key = path.slice('pair.'.length);
    return CHAR_IDS.reduce((sum, charId) => sum + (state.characters[charId].personal[key] ?? 0), 0);
  }
  const ref = locateStat(state, actor, path);
  return ref.bag[ref.key] ?? 0;
}

/** Changes a stat in place, clamped to its range. Pair stats are read-only. */
export function bumpStat(state: GameState, actor: CharId, path: string, delta: number): void {
  if (path.startsWith('pair.')) return;
  const ref = locateStat(state, actor, path);
  ref.bag[ref.key] = clamp((ref.bag[ref.key] ?? 0) + delta, ref.min, ref.max);
}

export function setStat(state: GameState, actor: CharId, path: string, value: number): void {
  if (path.startsWith('pair.')) return;
  const ref = locateStat(state, actor, path);
  ref.bag[ref.key] = clamp(value, ref.min, ref.max);
}

/** Things that can be taken once, such as the map on its stake. */
export function isTaken(state: GameState, objectId: string): boolean {
  return (state.flags[`taken_${objectId}`] ?? 0) > 0;
}

export function markTaken(state: GameState, objectId: string): void {
  state.flags[`taken_${objectId}`] = 1;
}
