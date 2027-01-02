/* The world as the motor sees it: the ground, what stands in the way, and how high the river is now. */

import { MOTOR } from '../data/rules';
import { overHull } from './boating';
import type { MotorEnv } from './controller';
import { getLayout } from './layout';
import { solidsNear, type Solid } from './solids';
import { surfaceHeight } from './terrain';
import { groundHeight } from './terrain';
import type { GameState } from './types';

/** The same, as a running game has it. */
export interface WorldEnv extends MotorEnv {
  /** Stems of the young trees near a point, on a screen that draws them. */
  young?: (x: number, z: number) => readonly Solid[];
}

export function createEnv(state: GameState): WorldEnv {
  const colliders = getLayout().colliders;
  const env: WorldEnv = {
    get waterLevel() {
      return state.world.waterLevel;
    },
    ground: groundHeight,
    surface: (x, z, bodyY) => surfaceHeight(x, z, bodyY, MOTOR.stepUp),
    resolve: (x, z, radius, y) => colliders.resolve(x, z, radius, state.world.waterLevel, y),
    pads: true,
    boatAt: (x, z) => Object.values(state.canoes).some((canoe) => overHull(canoe, x, z)),
    rocks: true,
    solids: (body) => solidsNear(state, body, env.young),
  };
  return env;
}

