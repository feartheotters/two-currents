/* ================================================================== */
/*  Going somewhere by oneself. A double click or double tap names a   */
/*  place; the player finds a way there on foot, swims where there is  */
/*  no dry way, or paddles if they are in a canoe. Any steering ends   */
/*  it: the player's own hand always comes first.                      */
/* ================================================================== */

import { gap } from '../data/planet';
import { MOTOR, RULES } from '../data/rules';
import { NO_MOVE } from './controller';
import { isDown } from './fighters';
import { isUnder } from './floors';
import { clearPath, hasPath, steerAlongPath, walkTo, wayTo } from './mover';
import { isDeep, nearestPassable, pathLength, type NavMode } from './nav';
import { idleTask } from './state';
import { padNear, padUnder } from './pads';
import { emit, requestAffordance, stopResting, type World } from './world';
import type { AgentState, MoveCommand } from './types';
import { distance } from './math';

export interface Travel {
  /** Where the way ends. This can be a little off the place asked for, if that is inside a wall or a trunk. */
  x: number;
  z: number;
  speed: number;
}

/** How far out from the place asked for a canoe looks for water to float on, in cells. */
const SHORE_RINGS = 48;

/** Metres of the player's route that have to be swum. */
function swimMetres(agent: AgentState, level: number, mode: NavMode): number {
  let total = 0;
  let from = { x: agent.body.x, z: agent.body.z };
  for (let i = 0; i < agent.path.length; i += 2) {
    const to = { x: agent.path[i], z: agent.path[i + 1] };
    const length = distance(to.x, to.z, from.x, from.z);
    const parts = Math.max(1, Math.ceil(length));
    for (let p = 0; p < parts; p += 1) {
      const t = (p + 0.5) / parts;
      if (isDeep(from.x + gap(to.x - from.x) * t, from.z + gap(to.z - from.z) * t, level, mode)) total += length / parts;
    }
    from = to;
  }
  return total;
}

function plan(player: AgentState, x: number, z: number, level: number): boolean {
  if (player.body.mode === 'canoe') {
    const water = nearestPassable(x, z, level, 'canoe', SHORE_RINGS);
    return water !== null && walkTo(player, water.x, water.z, level, 'canoe');
  }
  // What they can see and tap from under a deck is down there with them.
  if (isUnder(player.body)) return walkTo(player, x, z, level, 'under');
  const wet = player.body.mode === 'swim' || isDeep(x, z, level);
  return (!wet && walkTo(player, x, z, level)) || walkTo(player, x, z, level, 'swim');
}

/** Sets the player on the way to a place, breaking off any attack. Returns false, and says why, if they cannot get there. */
export function travelTo(world: World, player: AgentState, x: number, z: number): boolean {
  const { state } = world;
  if (isDown(state, player.id)) return false;
  if (player.body.mode === 'climb' || player.body.mode === 'swing') {
    emit(world, { type: 'toast', proseId: 'toast_up_a_tree' });
    return false;
  }
  const level = state.world.waterLevel;
  if (player.body.haul || player.body.mode === 'ride') return false;
  const pad = player.body.mode === 'canoe' ? null : padNear(x, z, level);
  if (pad && padUnder(player.body, level)?.index !== pad.index) {
    state.combat.engage = null;
    return requestAffordance(world, player, `pad_${pad.index}`, 'climb_pad');
  }
  world.travel = null;
  state.combat.engage = null;
  player.pending = null;
  stopResting(world, player);
  if (player.body.boat) player.body.boat.ashore = null;
  if (player.task.kind === 'wait') player.task = idleTask(player.body.x, player.body.z);
  const refuse = (proseId: string): boolean => {
    clearPath(player);
    emit(world, { type: 'toast', proseId });
    return false;
  };
  const way = wayTo(player, x, z, 'swim');
  if (!plan(player, x, z, level)) return refuse('toast_no_way');
  if (player.charId && player.body.mode !== 'canoe') {
    const cost = swimMetres(player, level, way) / MOTOR.swimSpeed / RULES.swimEnduranceSec;
    if (cost > 0 && cost > state.characters[player.charId].stats.endurance - 0.3) return refuse('toast_too_far_to_swim');
  }
  const { path, body } = player;
  const near = pathLength([body.x, body.z, ...path]) < RULES.strollMetres;
  world.travel = { x: path[path.length - 2], z: path[path.length - 1], speed: near ? MOTOR.walkSpeed : MOTOR.runSpeed };
  return true;
}

/** How to move this tick to get there. Holding or switching on Run makes it a sprint. */
export function travelCommand(world: World, player: AgentState, sprint: boolean, dt: number): MoveCommand {
  if (!world.travel) return NO_MOVE;
  const command = steerAlongPath(player, world.travel.speed, dt);
  if (!hasPath(player)) world.travel = null;
  return { ...command, sprint };
}
