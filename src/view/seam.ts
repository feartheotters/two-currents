/* ================================================================== */
/*  Everyone and everything that moves, seen from one side of the seam */
/*  of the world. A person two steps away across it has an x that is   */
/*  off by the whole size of the world. Here they are put where they   */
/*  look to be, in a copy that is only for drawing.                    */
/* ================================================================== */

import { nearTo, WORLD_HALF } from '../data/planet';
import type { GameState } from '../sim/types';

/** Metres from the seam within which anyone across it could be seen. */
const SIGHT = 260;

const moved = <T extends { x: number; z: number }>(thing: T, x: number, z: number): T => {
  const [nx, nz] = [nearTo(thing.x, x), nearTo(thing.z, z)];
  return nx === thing.x && nz === thing.z ? thing : { ...thing, x: nx, z: nz };
};
const each = <T>(all: Record<string, T>, change: (one: T) => T): Record<string, T> => Object.fromEntries(Object.entries(all).map(([id, one]) => [id, change(one)]));

/** The state itself, unless the seam is near. */
export function seenFrom(state: GameState, { x, z }: { x: number; z: number }): GameState {
  if (Math.max(Math.abs(x), Math.abs(z)) < WORLD_HALF - SIGHT) return state;
  return {
    ...state,
    agents: each(state.agents, (agent) => {
      const body = moved(agent.body, x, z);
      return body === agent.body ? agent : { ...agent, body };
    }),
    canoes: each(state.canoes, (canoe) => moved(canoe, x, z)),
    blazes: each(state.blazes, (blaze) => moved(blaze, x, z)),
    dropped: each(state.dropped, (pile) => moved(pile, x, z)),
    combat: { ...state.combat, animals: each(state.combat.animals, (animal) => moved(animal, x, z)), shots: state.combat.shots.map((shot) => moved(shot, x, z)) },
  };
}
