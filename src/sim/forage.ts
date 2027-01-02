/* ================================================================== */
/*  Plants that are picked and grow back. When each is ready again is  */
/*  a flag in the state, so both players in a room see the same.       */
/* ================================================================== */

import type { GameState } from './types';

/** Whether a plant has something on it to pick. */
export const inFruit = (state: GameState, id: string): boolean => (state.flags[`forage_ready_${id}`] ?? 0) <= state.clock.hours;
