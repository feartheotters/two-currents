/* ================================================================== */
/*  Coming on a place for the first time, and coming home from the     */
/*  other side of the world.                                           */
/* ================================================================== */

import { apart, VALLEY_HALF, WORLD_HALF } from '../data/planet';
import { REGIONS } from '../data/regions';
import { addJournal } from './interactions';
import type { AgentState, GameState, WorldEvent } from './types';

/** Which side of the seam each walker was on when last seen, and how they last crossed it. Not saved: a walk round is one sitting's. */
export type Laps = Map<string, { x: number; z: number; overX: boolean; overZ: boolean }>;

export const foundFlag = (regionId: string): string => `found_${regionId}`;

function first(state: GameState, flag: string, emit: (event: WorldEvent) => void, proseId: string, targetId: string): void {
  if ((state.flags[flag] ?? 0) > 0) return;
  state.flags[flag] = 1;
  addJournal(state, 'event', proseId);
  emit({ type: 'surprise', targetId, proseId });
}

/** Looks at where a player has got to. */
export function stepDiscovery(state: GameState, laps: Laps, player: AgentState, emit: (event: WorldEvent) => void): void {
  const { x, z } = player.body;
  const near = REGIONS.find((region) => apart(region, { x, z }) < region.found);
  if (near) first(state, foundFlag(near.id), emit, foundFlag(near.id), near.id);
  const lap = laps.get(player.id) ?? { x, z, overX: false, overZ: false };
  // From one edge of the square to the other in a moment: they have crossed the seam. Back again undoes it.
  if (Math.abs(x - lap.x) > WORLD_HALF) lap.overX = !lap.overX;
  if (Math.abs(z - lap.z) > WORLD_HALF) lap.overZ = !lap.overZ;
  [lap.x, lap.z] = [x, z];
  laps.set(player.id, lap);
  if (Math.max(Math.abs(x), Math.abs(z)) > VALLEY_HALF) return;
  if (lap.overX || lap.overZ) first(state, 'went_round', emit, 'went_round', 'went_round');
  lap.overX = lap.overZ = false;
}
