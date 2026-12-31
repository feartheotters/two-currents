/* ================================================================== */
/*  What the animals that can be ridden make of the two lovers: how    */
/*  well each knows whom, what it is called, and who is on it. Kept in */
/*  `state.bonds`, by the animal's own id.                             */
/* ================================================================== */

import { DOLPHINS, findDolphin, TRUST_STAGES } from '../data/dolphins';
import { findSteed, STEEDS } from '../data/steeds';
import { clamp } from './math';
import type { AgentState, CharId, GameState } from './types';

export type MountKind = 'boto' | 'tapir' | 'eagle';

/** What kind of animal an id is of, if it is one that carries people. */
export function mountKind(id: string): MountKind | null {
  const kind = id.slice(0, id.indexOf('_'));
  return kind === 'boto' || kind === 'tapir' || kind === 'eagle' ? kind : null;
}

export const carriesPeople = (species: string): boolean => species === 'boto' || species === 'tapir' || species === 'eagle';

export const findMount = (id: string): { id: string; name: string; x: number; z: number } | undefined => findDolphin(id) ?? findSteed(id);

export function trustOf(state: GameState, id: string, charId: CharId | null): number {
  return (charId && state.bonds[id]?.[charId]) || 0;
}

export const isTame = (state: GameState, id: string, charId: CharId | null): boolean => trustOf(state, id, charId) >= 1;

/** Everything tame that would come to this lover's whistle. */
export function tameOnes(state: GameState, charId: CharId | null, kind?: MountKind): string[] {
  return [...DOLPHINS, ...STEEDS].filter(({ id }) => (!kind || mountKind(id) === kind) && isTame(state, id, charId)).map(({ id }) => id);
}

export function stageOf(trust: number): string {
  return TRUST_STAGES.reduce((text, stage) => (trust >= stage.from ? stage.text : text), '');
}

export function setTrust(state: GameState, id: string, charId: CharId, trust: number): void {
  state.bonds[id] = { ...state.bonds[id], [charId]: clamp(trust, 0, 1) };
}

/** What someone calls it: by its name once it is tame. */
export const nameFor = (state: GameState, id: string, charId: CharId | null): string | null => (isTame(state, id, charId) ? findMount(id)?.name ?? null : null);

export const riderOf = (state: GameState, id: string): AgentState | null => Object.values(state.agents).find(({ body }) => body.mode === 'ride' && body.ride?.mount === id) ?? null;

export const holdsOn = (actor: AgentState, id: string): boolean => actor.body.mode === 'ride' && actor.body.ride?.mount === id;

/** Living, with nobody on it, not already on its way home, and the actor free to get on. */
export function canHold(state: GameState, actor: AgentState, id: string): boolean {
  const animal = state.combat.animals[id];
  if (!animal || !mountKind(id) || !['calm', 'stay', 'come'].includes(animal.mode)) return false;
  const { body } = actor;
  if (body.mode === 'ride' || body.mode === 'climb' || body.mode === 'swing' || body.haul || body.leap) return false;
  // Only a dolphin can be reached from a canoe.
  return body.mode !== 'canoe' || (animal.species === 'boto' && body.boat?.seat === 'stern' && !body.boat.step);
}

/** Records what a ride has taught an animal about its rider. True on the tick that makes it tame. */
export function learn(state: GameState, id: string, charId: CharId, trust: number, off: boolean): boolean {
  const before = trustOf(state, id, charId);
  // In steps, so that a guest is not told of it on every tick.
  if (trust >= 1 || off || trust - before >= 0.01) setTrust(state, id, charId, Math.max(before, trust));
  return trust >= 1 && before < 1;
}
