/* ================================================================== */
/*  Endings. Pure functions of the state.                              */
/*                                                                     */
/*  A  Joined Greenstone   both on the island, resonance >= 6, trust >= 1 */
/*  B  Shelter in Storm    both on the island, resonance >= 6, trust <  1 */
/*  C  Echoes on Water     resonance < 6, or the solstice flood peaked */
/*                         before both reached the island              */
/* ================================================================== */

import { ISLAND } from '../data/places';
import { RULES } from '../data/rules';
import { readStat } from './stats';
import { floodPeakHours } from './water';
import type { Coda, EndingId, EndingResolution, GameState } from './types';
import { distance } from './math';

function onIsland(state: GameState, agentId: string): boolean {
  const body = state.agents[agentId].body;
  return body.mode !== 'canoe' && !(body.mode === 'ride' && !body.grounded) && distance(body.x, body.z, ISLAND.x, ISLAND.z) <= ISLAND.arriveRadius && body.y > state.world.waterLevel - 0.6;
}

export function bothAtIsland(state: GameState): boolean {
  return onIsland(state, 'yara') && onIsland(state, 'kaue');
}

export function pickEndingId(world: { trailResonance: number; communityTrust: number }, converged: boolean): EndingId {
  if (!converged || world.trailResonance < RULES.resonanceGoal) return 'ending_c';
  return world.communityTrust >= RULES.trustGoal ? 'ending_a' : 'ending_b';
}

/** The colour of the last lines, read from both lovers' personal state. */
export function pickCoda(state: GameState): Coda {
  return readStat(state, 'yara', 'pair.warmth') >= readStat(state, 'yara', 'pair.longing') ? 'tender' : 'aching';
}

export function resolveEnding(state: GameState): EndingResolution {
  const converged = bothAtIsland(state);
  return { id: pickEndingId(state.world, converged), converged, coda: pickCoda(state) };
}

/** The ending to trigger now, or null to keep playing. */
export function dueEnding(state: GameState): EndingResolution | null {
  if (state.phase !== 'playing' || state.ending) return null;
  if (bothAtIsland(state) || state.clock.hours >= floodPeakHours()) return resolveEnding(state);
  return null;
}
