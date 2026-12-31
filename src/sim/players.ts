/* ================================================================== */
/*  Who is being played. One player, or two in one world.              */
/*                                                                     */
/*  The rules are written for "the player": `state.playerChar`, their  */
/*  map, their line in the water, the wounds of their fight. The       */
/*  second player's share of all that is kept in `state.other`.        */
/*  `asPlayer` puts one player in the middle for as long as something  */
/*  of theirs is worked out, so both live by the very same rules.      */
/*  With one player it does nothing at all.                            */
/* ================================================================== */

import { emptyMap } from './mapping';
import type { AgentState, CharId, GameState, InputIntent, OtherPlayer } from './types';
import type { World } from './world';
import { distance } from './math';

export const IDLE_INTENT: InputIntent = { move: { x: 0, y: 0 }, look: { yaw: 0, pitch: 0 }, jump: false, sprint: false, interact: false, focus: null, affordance: null };

/** What a player has asked for and is in the middle of. Not saved. */
export interface Control {
  /** Intents received and not yet applied, oldest first. */
  inbox: InputIntent[];
  /** The last intent applied. Held between ticks so movement continues. */
  held: InputIntent;
  travel: World['travel'];
  attending: World['attending'];
}

export function newControl(): Control {
  return { inbox: [], held: IDLE_INTENT, travel: null, attending: null };
}

export function newOther(charId: CharId): OtherPlayer {
  return { charId, map: emptyMap(), fishing: null, engage: null, hurtAt: -99, poison: null, safeUntil: 0, acting: false };
}

/** The lovers someone is playing: one, or two in co-op. A lover whose player has dropped out is not one of them. */
export function players(state: GameState): AgentState[] {
  const ids = [state.playerChar, state.other?.charId];
  return ids.flatMap((id) => (id && (id === state.playerChar || state.agents[id].kind === 'player') ? [state.agents[id]] : []));
}

export function isPlayer(state: GameState, id: string | null | undefined): boolean {
  return Boolean(id) && (id === state.playerChar || (id === state.other?.charId && state.agents[id as CharId].kind === 'player'));
}

/** The player closest to a point, or null when nobody is playing. */
export function nearestPlayer(state: GameState, at: { x: number; z: number }): AgentState | null {
  const [one, two] = players(state);
  if (!two) return one ?? null;
  const gap = ({ body }: AgentState): number => distance(body.x, body.z, at.x, at.z);
  return gap(two) < gap(one) ? two : one;
}

/** The two players' shares change places. Doing it twice changes nothing. */
function trade(world: World, other: OtherPlayer): void {
  const { state, second } = world;
  const { combat } = state;
  [state.playerChar, other.charId] = [other.charId, state.playerChar as CharId];
  [state.map, other.map] = [other.map, state.map];
  [state.fishing, other.fishing] = [other.fishing, state.fishing];
  [combat.engage, other.engage] = [other.engage, combat.engage];
  [combat.playerHurtAt, other.hurtAt] = [other.hurtAt, combat.playerHurtAt];
  [combat.playerPoison, other.poison] = [other.poison, combat.playerPoison];
  [combat.safeUntil, other.safeUntil] = [other.safeUntil, combat.safeUntil];
  [world.inbox, second.inbox] = [second.inbox, world.inbox];
  [world.held, second.held] = [second.held, world.held];
  [world.travel, second.travel] = [second.travel, world.travel];
  [world.attending, second.attending] = [second.attending, world.attending];
}

/** Works something out with this lover as "the player". What it tells of is told to them alone. */
export function asPlayer<T>(world: World, id: string, run: () => T): T {
  const { other } = world.state;
  if (!other) return run();
  const swap = other.charId === id;
  const was = other.acting;
  if (swap) trade(world, other);
  other.acting = true;
  try {
    return run();
  } finally {
    other.acting = was;
    if (swap) trade(world, other);
  }
}

/** The same world from the other player's side. Shares everything with the state it is made from. */
export function fromOtherSide(state: GameState): GameState {
  const { other, combat, playerChar } = state;
  if (!other || !playerChar) return state;
  return {
    ...state,
    playerChar: other.charId,
    map: other.map,
    fishing: other.fishing,
    combat: { ...combat, engage: other.engage, playerHurtAt: other.hurtAt, playerPoison: other.poison, safeUntil: other.safeUntil },
    other: { charId: playerChar, map: state.map, fishing: state.fishing, engage: combat.engage, hurtAt: combat.playerHurtAt, poison: combat.playerPoison, safeUntil: combat.safeUntil, acting: false },
  };
}
