/* ================================================================== */
/*  Who can be fought, who is in a fight, and what they have in hand.  */
/*  Only questions: nothing here changes the state.                    */
/* ================================================================== */

import { fighterOf, isWeapon, WEAPONS, type WeaponDef } from '../data/weapons';
import { maxOf } from './stats';
import type { AnimalRecord, GameState } from './types';

/** A macaw flying to someone, sitting on them, or flying home. */
const TAME: ReadonlySet<AnimalRecord['mode']> = new Set(['come', 'perch', 'leave']);

export function weaponOf(state: GameState, id: string): WeaponDef {
  const held = state.combat.wielding[id];
  return WEAPONS[isWeapon(held) ? held : 'fists'];
}

/** Lying where they fell, or only just getting up. */
export function isDown(state: GameState, id: string): boolean {
  const move = state.combat.moves[id];
  return (move?.kind === 'down' || move?.kind === 'rise') && move.until > state.clock.seconds;
}

export function inFight(state: GameState, id: string): boolean {
  return isDown(state, id) || Boolean(state.combat.people[id]?.foe);
}

/** Residents and living animals. Never one of the two lovers: the story is about them finding each other. */
export function canBeFought(state: GameState, id: string): boolean {
  const animal = state.combat.animals[id];
  // Nobody strikes a butterfly, or the bird on their own shoulder.
  if (animal) return animal.mode !== 'down' && animal.mode !== 'gone' && animal.species !== 'morpho' && !(animal.species === 'macaw' && TAME.has(animal.mode));
  const agent = state.agents[id];
  return agent !== undefined && agent.kind === 'resident' && !isDown(state, id);
}

/** Someone's health as a share of what they have when well. */
export function healthShare(state: GameState, id: string): number {
  const agent = state.agents[id];
  if (agent?.charId) return state.characters[agent.charId].stats.health / maxOf(state, agent.charId, 'health');
  return (state.combat.people[id]?.health ?? fighterOf(id).health) / fighterOf(id).health;
}

export function isPoisoned(state: GameState, id: string): boolean {
  const poison = id === state.other?.charId ? state.other.poison : id === state.playerChar ? state.combat.playerPoison : state.combat.people[id]?.poison;
  return Boolean(poison && poison.until > state.clock.seconds);
}
