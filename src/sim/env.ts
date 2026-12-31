/* The world as the motor sees it: the ground, what stands in the way, and how high the river is now. */

import { MOTOR } from '../data/rules';
import { overHull } from './boating';
import type { MotorEnv } from './controller';
import { getLayout } from './layout';
import { surfaceHeight } from './terrain';
import { groundHeight } from './terrain';
import type { GameState } from './types';

export function createEnv(state: GameState): MotorEnv {
  const colliders = getLayout().colliders;
  return {
    get waterLevel() {
      return state.world.waterLevel;
    },
    ground: groundHeight,
    surface: (x, z, bodyY) => surfaceHeight(x, z, bodyY, MOTOR.stepUp),
    resolve: (x, z, radius, y) => colliders.resolve(x, z, radius, state.world.waterLevel, y),
    pads: true,
    boatAt: (x, z) => Object.values(state.canoes).some((canoe) => overHull(canoe, x, z)),
    rocks: true,
  };
}

