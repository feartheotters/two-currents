/* ================================================================== */
/*  Whether a fire burns. The river puts it out, and the ashes have    */
/*  to dry before it burns again. It follows from the clock and the    */
/*  water, and from the firewood a player has given it.                */
/* ================================================================== */

import { FIRE } from '../data/afloat';
import { blazeNow } from './blazes';
import { findObject, getLayout } from './layout';
import { smoothstep } from './math';
import { standingHeight } from './state';
import { deckAt } from './terrain';
import { waterLevelAt } from './water';
import type { GameState, WorldObject } from './types';

type Place = Pick<WorldObject, 'id' | 'x' | 'z'>;

function bedOf({ x, z }: Place): number {
  return standingHeight(x, z) + (deckAt(x, z) === null ? 0 : FIRE.bed);
}

/** What a fire has left with the water at this height: 1 is all of it, 0 is out. */
function above(bed: number, level: number): number {
  return 1 - smoothstep(0, FIRE.drowns, level - bed);
}

/** How strongly a fire burns, from 0 for one that is out to 1. */
export function flameOf(state: GameState, fire: Place): number {
  const blaze = state.blazes[fire.id];
  if (blaze) return blazeNow(blaze, state.clock.hours).heap;
  const bed = bedOf(fire);
  const now = above(bed, state.world.waterLevel);
  if (now === 0) return 0;
  const { hours } = state.clock;
  const tended = (state.flags[`fed_${fire.id}`] ?? 0) > hours;
  if (findObject(fire.id)?.tag === 'cold') return tended ? now : 0;
  // Rising water finds a dry fire. Falling water leaves a wet one.
  const soaked = above(bed, waterLevelAt(hours - FIRE.dries)) === 0;
  return soaked && !tended ? 0 : now;
}

export function isLit(state: GameState, fire: Place): boolean {
  return flameOf(state, fire) > 0;
}

/** The fires that went out as the water rose from `before` to where it is now. */
export function firesDrowned(state: GameState, before: number): WorldObject[] {
  const level = state.world.waterLevel;
  if (level <= before) return [];
  return getLayout().objects.filter((object) => object.type === 'hearth' && object.tag !== 'cold' && above(bedOf(object), before) > 0 && above(bedOf(object), level) === 0);
}
