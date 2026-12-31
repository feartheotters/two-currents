/* ================================================================== */
/*  Two players in one world: how such a game starts, and what becomes */
/*  of a lover whose player has gone. They go on by themselves, the    */
/*  way the other lover does when one person plays, until their player */
/*  is back.                                                           */
/* ================================================================== */

import { ISLAND } from '../data/places';
import { makeForShore } from './boating';
import { letGo } from './climb';
import { dropOff } from './swing';
import { companionPlan, disembark, updateCompanion } from './companion';
import { NO_MOVE } from './controller';
import { findObject } from './layout';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkTo } from './mover';
import { nearestPassable } from './nav';
import { newOther } from './players';
import { advanceScene, availableChoices, beginScene, chooseOption, getScene, isChoiceBeat } from './scenes';
import { idleTask, startGame } from './state';
import { flagKey, partnerOf } from './stats';
import { MOTOR } from '../data/rules';
import { letGoOfMount } from './riding';
import type { AgentState, CharId, GameState, MoveCommand } from './types';
import type { World } from './world';
import { distance } from './math';

/** Starts a game for two. The one who opens the room is `state.playerChar`; the other one is `state.other`. */
export function startTogether(previous: GameState, hostChar: CharId, seed: number): GameState {
  const state = startGame(previous, hostChar, seed);
  const guestChar = partnerOf(hostChar);
  state.agents[guestChar].kind = 'player';
  state.other = newOther(guestChar);
  return state;
}

const STRAY = 'stray';

/** Their player is gone. From here they find their own way, starting at whatever stop on their road is nearest. */
export function takeOver(world: World, charId: CharId): void {
  const { state } = world;
  const agent = state.agents[charId];
  if (agent.kind !== 'player') return;
  agent.kind = 'companion';
  world.absent.delete(charId);
  for (const flag of ['resting', 'agrees']) state.flags[flagKey(charId, flag)] = 0;
  letGoOfEverything(agent);
  if (agent.body.mode === 'climb') letGo(agent.body);
  if (agent.body.mode === 'swing') dropOff(agent.body);
  if (agent.body.mode === 'ride') letGoOfMount(agent.body, state.world.waterLevel);
  state.flags[flagKey(charId, STRAY)] = agent.body.mode === 'canoe' || agent.body.mode === 'swim' ? 1 : 0;
  let nearest = Infinity;
  companionPlan(charId).forEach((leg, index) => {
    const at = leg.kind === 'visit' ? findObject(leg.objectId) : undefined;
    const gap = at ? distanceTo(agent, at.standX, at.standZ) : Infinity;
    if (gap >= nearest) return;
    nearest = gap;
    state.flags[flagKey(charId, 'leg')] = index;
  });
}

function letGoOfEverything(agent: AgentState): void {
  clearPath(agent);
  agent.pending = null;
  agent.task = idleTask(agent.body.x, agent.body.z);
}

/** Their player is back, and takes them up where they are. */
export function handBack(world: World, charId: CharId): void {
  const { state } = world;
  const agent = state.agents[charId];
  if (agent.kind === 'player') return;
  agent.kind = 'player';
  state.flags[flagKey(charId, STRAY)] = 0;
  letGoOfEverything(agent);
  // They may have been sitting behind the other one in a canoe that is not theirs.
  const { body } = agent;
  if (body.mode === 'canoe' && state.canoes[body.canoeId ?? '']?.riderId !== charId) Object.assign(body, { mode: 'foot', canoeId: null });
}

/** One tick of a lover who goes by themselves. Someone left out on the water comes ashore first. */
export function goAlone(world: World, agent: AgentState, dt: number): MoveCommand {
  const { state } = world;
  const key = flagKey(agent.charId as CharId, STRAY);
  if ((state.flags[key] ?? 0) <= 0) return updateCompanion(world, agent, dt);
  const level = state.world.waterLevel;
  const { body } = agent;
  if (body.mode === 'canoe') {
    if (hasPath(agent)) return steerAlongPath(agent, MOTOR.canoeCruise, dt);
    if (body.boat?.step || body.boat?.ashore || makeForShore(state, body)) return NO_MOVE;
    if (state.meta.tick % 60 === 0) {
      const shore = nearestPassable(ISLAND.x, ISLAND.z, level, 'canoe', 48);
      // Nowhere to go but the nearest bank, however far.
      if (!shore || distance(shore.x, shore.z, body.x, body.z) < 4 || !walkTo(agent, shore.x, shore.z, level, 'canoe')) disembark(world, agent);
    }
    return NO_MOVE;
  }
  if (body.mode !== 'swim' && body.grounded) {
    state.flags[key] = 0;
    clearPath(agent);
    return NO_MOVE;
  }
  if (!hasPath(agent) && state.meta.tick % 30 === 0) {
    const shore = nearestPassable(body.x, body.z, level, 'foot', 60);
    if (shore) walkTo(agent, shore.x, shore.z, level, 'swim');
  }
  return hasPath(agent) ? steerAlongPath(agent, MOTOR.swimSpeed, dt) : NO_MOVE;
}

/** Works out what a scene changed for someone who watched it on their own screen and chose `choices`. Call it as that player. */
export function settleScene(state: GameState, sceneId: string, actor: CharId, choices: readonly string[]): void {
  const definition = getScene(sceneId);
  if (!definition) return;
  const picked = [...choices];
  let runner = beginScene(definition, state, actor);
  for (let i = 0; i < 200 && !runner.finished; i += 1) {
    if (!isChoiceBeat(runner)) {
      runner = advanceScene(runner, state);
      continue;
    }
    const open = availableChoices(runner, state);
    const choice = open.find(({ id }) => id === picked[0]) ?? open[0];
    picked.shift();
    if (!choice) return;
    runner = chooseOption(runner, state, choice.id);
  }
}
