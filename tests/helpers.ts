import '../src/sim/content';
import { randomSeed } from '../src/sim/rng';
import { createInitialState, startGame } from '../src/sim/state';
import { createWorld, stepWorld, type World } from '../src/sim/world';
import type { CharId, WorldEvent } from '../src/sim/types';

export function newWorld(playerChar: CharId = 'yara', seed = 1300): World {
  return createWorld(startGame(createInitialState(seed), playerChar, seed));
}

/** Steps the world for a stretch of sim seconds and returns every event emitted. */
export function run(world: World, seconds: number, dt = 1 / 30): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && world.state.phase === 'playing'; t += dt) events.push(...stepWorld(world, dt));
  return events;
}

export { randomSeed };

import { IDLE_INTENT, submitIntent } from '../src/sim/world';

/** Has the player do something to a target, walking there first, and returns what happened. */
export function act(world: World, targetId: string, affordanceId: string, arg?: string, seconds = 12): WorldEvent[] {
  submitIntent(world, { ...IDLE_INTENT, affordance: { targetId, affordanceId, arg } });
  return run(world, seconds);
}
