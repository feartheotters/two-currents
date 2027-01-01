/* ================================================================== */
/*  Small fires in the forest: how far one has crept and how strongly  */
/*  it burns, worked out from when it was lit. Nothing about one       */
/*  changes from tick to tick in the state, so co-op sends it once.    */
/* ================================================================== */

import { BLAZE } from '../data/fires';
import { clamp } from './math';
import type { Blaze, CharId, GameState } from './types';

/** What a fire that started quick and slowed would still have had to go. */
const SHORT = 1 - Math.exp(-BLAZE.creeps / BLAZE.slows);

/** How many metres the line has crept, this many hours after it was lit. */
export function creptTo(age: number): number {
  return (BLAZE.reach * (1 - Math.exp(-clamp(age, 0, BLAZE.creeps) / BLAZE.slows))) / SHORT;
}

/** The other way about: how many hours it takes to get that far. */
export function creepsIn(metres: number): number {
  return -BLAZE.slows * Math.log(1 - (clamp(metres, 0, BLAZE.reach) / BLAZE.reach) * SHORT);
}

export interface BlazeNow {
  /** How far out the line of flame is, in metres, and how much of it burns, 0 to 1. */
  reach: number;
  line: number;
  /** How strongly the heap in the middle burns, 0 to 1. */
  heap: number;
  /** How plainly the burnt ground is seen, 0 to 1. */
  scar: number;
}

export function blazeNow({ lit, until, out = Infinity }: Blaze, hours: number): BlazeNow {
  const age = Math.min(hours, out) - lit;
  const wet = 1 - clamp((hours - out) / BLAZE.quenched, 0, 1);
  const caught = clamp(age / BLAZE.catches, 0, 1);
  const ends = Math.min(out, Math.max(until, lit + BLAZE.creeps + BLAZE.fades));
  return {
    reach: creptTo(age),
    line: caught * wet * clamp(1 - (age - BLAZE.creeps) / BLAZE.fades, 0, 1),
    heap: caught * wet * clamp((until - hours) / BLAZE.sinks, 0, 1),
    scar: clamp((ends + BLAZE.scar - hours) / (BLAZE.scar * 0.4), 0, 1),
  };
}

export const isBurning = (blaze: Blaze, hours: number): boolean => {
  const { line, heap } = blazeNow(blaze, hours);
  return line > 0 || heap > 0;
};

export const isTorchLit = (state: GameState, charId: CharId): boolean => state.characters[charId].torch.until !== null;

/** Hours of burning left in someone's torch, lit or not. */
export function torchLeft(state: GameState, charId: CharId): number {
  const { until, left } = state.characters[charId].torch;
  return until === null ? left : Math.max(0, until - state.clock.hours);
}
