/* ================================================================== */
/*  Having someone's attention. Tapping a person who is close greets   */
/*  them: they stop at once, turn, answer, and wait while the player   */
/*  chooses what to do. When the choice is made or dropped, they go    */
/*  back to what they were doing.                                      */
/* ================================================================== */

import { gap } from '../data/planet';
import { RULES } from '../data/rules';
import { getAffordance, getInteraction } from './affordances';
import { inFight, isDown } from './fighters';
import { floorBetween } from './floors';
import { clearPath, distanceTo } from './mover';
import { askToWait, emit, isAsleep, stopResting, targetOf, type World } from './world';
import type { AgentState, GameState } from './types';

/** How long someone goes on standing there after the last tick that asked them to, in seconds. */
const LINGER = 0.8;
/** Two people on different levels, such as a pier and the water under it, are not face to face. */
const MAX_RISE = 2.5;

function within(player: AgentState, npc: AgentState, range: number): boolean {
  return distanceTo(player, npc.body.x, npc.body.z) <= range && Math.abs(player.body.y - npc.body.y) < MAX_RISE && !floorBetween(player.body, npc.body, true);
}

/** On their feet, in the water or in a canoe: not lying beaten, and not up a tree. */
function canTalk(state: GameState, player: AgentState): boolean {
  return !isDown(state, player.id) && player.body.mode !== 'climb' && player.body.mode !== 'swing' && player.body.mode !== 'ride';
}

/** Whether a tap on this person greets them, rather than only showing what could be done. */
export function canHail(state: GameState, player: AgentState, npc: AgentState): boolean {
  return npc.kind !== 'player' && !isAsleep(npc) && canTalk(state, player) && !inFight(state, npc.id) && within(player, npc, RULES.hailRange);
}

/** Whether someone already greeted is still near enough to be spoken to, and no blow has come between them. */
export function stillWith(state: GameState, player: AgentState, npc: AgentState): boolean {
  return canTalk(state, player) && !inFight(state, npc.id) && within(player, npc, RULES.hailLeave);
}

function facePlayer(player: AgentState, npc: AgentState): void {
  if (npc.body.mode !== 'canoe') npc.body.yaw = Math.atan2(gap(player.body.x - npc.body.x), gap(player.body.z - npc.body.z));
}

function hail(world: World, player: AgentState, npc: AgentState): void {
  const greet = getAffordance('greet');
  const target = targetOf(world, npc.id);
  if (!greet || !target || !player.charId) return;
  stopResting(world, player);
  clearPath(player);
  player.pending = null;
  world.travel = null;
  world.state.combat.engage = null;
  if (player.body.mode !== 'canoe') player.body.yaw = Math.atan2(gap(npc.body.x - player.body.x), gap(npc.body.z - player.body.z));
  askToWait(world, npc, player);
  npc.body.vx = 0;
  npc.body.vz = 0;
  // They have said hello now, so they do not call it out again as the player walks off.
  npc.greetReadyAt = world.state.clock.seconds + RULES.greetCooldownSec;
  getInteraction(greet.interaction)?.({ state: world.state, actor: player, charId: player.charId, target, arg: null, emit: (event) => emit(world, event) });
  world.attending = { id: npc.id, greetedUntil: npc.task.kind === 'wait' ? npc.task.until : 0 };
}

function release(world: World, player: AgentState): void {
  const npc = world.attending ? world.state.agents[world.attending.id] : null;
  world.attending = null;
  // Someone the player is now walking up to, or has just begun to talk with, goes on waiting.
  if (!npc || player.pending?.targetId === npc.id || npc.task.kind !== 'wait' || npc.task.targetId !== player.id) return;
  npc.task.until = Math.min(npc.task.until, world.state.clock.seconds + LINGER);
}

/** One tick of holding someone's attention. `npcId` is who the player is choosing for, or null. */
export function stepAttention(world: World, player: AgentState, npcId: string | null): void {
  const now = world.state.clock.seconds;
  if (world.attending && world.attending.id !== npcId) release(world, player);
  const npc = npcId ? world.state.agents[npcId] : null;
  if (!npc) return;
  if (!world.attending) {
    if (canHail(world.state, player, npc)) hail(world, player, npc);
    return;
  }
  if (!stillWith(world.state, player, npc)) return;
  if (npc.task.kind !== 'wait') askToWait(world, npc, player);
  npc.task.targetId = player.id;
  npc.task.until = Math.max(npc.task.until, now + LINGER);
  if (now >= world.attending.greetedUntil) npc.task.anim = 'idle';
  facePlayer(player, npc);
}
