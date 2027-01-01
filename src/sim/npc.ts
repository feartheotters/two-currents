/* ================================================================== */
/*  Resident simulation. Each resident has needs (rest, hunger,        */
/*  social), follows a daily schedule, keeps feelings toward others,   */
/*  and picks what to do next: work, eat, sleep, wander, drift toward  */
/*  friends, chat, and greet the player. Nobody stands still as a prop.*/
/* ================================================================== */

import { gap } from '../data/planet';
import { BLUFF, PORT } from '../data/places';
import { activityAt, findPerson, type Activity } from '../data/residents';
import { CLOCK, NEEDS, RULES } from '../data/rules';
import { NO_MOVE } from './controller';
import { isLit } from './fires';
import { findObject, getLayout } from './layout';
import { clamp } from './math';
import { shuns } from './reactions';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkSpeedFor, walkTo } from './mover';
import { bedTaken, freeBed, layOnGround } from './repose';
import { chance, draw, drawRange, pick } from './rng';
import { nearestPlayer } from './players';
import { idleTask, standingHeight } from './state';
import { greetingOf, temperamentOf, voiceOf } from './temperament';
import { hourOfDay, say, type World } from './world';
import { CHAR_IDS, type AgentState, type AnimKey, type MoveCommand, type Task, type WorldObject } from './types';

/** Hours before they change to other work. */
const HOURS_A_CHORE = 2.5;
const WORK_ANIM: Record<string, AnimKey> = { work: 'work', harvest: 'harvest', sit: 'sit', foldArms: 'foldArms' };
const AMBIENT_LINES = ['ambient_1', 'ambient_2', 'ambient_3', 'ambient_4', 'ambient_5', 'ambient_6'];

/* ------------------------------ Needs ------------------------------ */

function decayNeeds(agent: AgentState, dt: number): void {
  const hours = (dt * 24) / CLOCK.dayLengthSec;
  agent.needs.rest = clamp(agent.needs.rest - NEEDS.restDecay * hours, 0, 1);
  agent.needs.hunger = clamp(agent.needs.hunger - NEEDS.hungerDecay * hours, 0, 1);
  agent.needs.social = clamp(agent.needs.social - NEEDS.socialDecay * hours, 0, 1);
}

/** What the agent gains while it holds a task's pose. */
function satisfy(agent: AgentState, dt: number): void {
  const hours = (dt * 24) / CLOCK.dayLengthSec;
  if (agent.task.kind === 'sleep' || agent.task.kind === 'rest') agent.needs.rest = clamp(agent.needs.rest + NEEDS.restGain * hours, 0, 1);
  if (agent.task.kind === 'eat') agent.needs.hunger = clamp(agent.needs.hunger + NEEDS.eatGain * hours * 6, 0, 1);
  if (agent.task.kind === 'chat') agent.needs.social = clamp(agent.needs.social + NEEDS.chatGain * hours * 8, 0, 1);
}

/* ------------------------------ Places ----------------------------- */

function dry(world: World, x: number, z: number): boolean {
  return world.state.world.waterLevel - standingHeight(x, z) < 0.25;
}

function gatherCentre(world: World, agent: AgentState): { x: number; z: number } {
  if (agent.settlement === 'ita_mirim') return { x: BLUFF.x, z: BLUFF.z + 4 };
  const landing = { x: PORT.x - 6, z: PORT.z - 4 };
  return dry(world, landing.x, landing.z) ? landing : { x: PORT.pierX, z: PORT.pierEndZ + 5 };
}

function nearestHearth(world: World, agent: AgentState): WorldObject | null {
  let best: WorldObject | null = null;
  let bestDistance = Infinity;
  for (const object of getLayout().objects) {
    if (object.type !== 'hearth' || object.settlement !== agent.settlement || !dry(world, object.standX, object.standZ) || !isLit(world.state, object)) continue;
    const d = distanceTo(agent, object.standX, object.standZ);
    if (d < bestDistance) {
      bestDistance = d;
      best = object;
    }
  }
  return best;
}

/* ------------------------------ Tasks ------------------------------ */

function task(kind: Task['kind'], world: World, at: { x: number; z: number }, anim: AnimKey, seconds: number, targetId: string | null = null): Task {
  return { kind, until: world.state.clock.seconds + seconds, anim, targetId, x: at.x, z: at.z, arrived: false };
}

/** Sends an agent to a task. If the way is cut, it idles a while and tries again. */
function begin(world: World, agent: AgentState, next: Task): void {
  agent.task = next;
  if (distanceTo(agent, next.x, next.z) < 0.6) {
    clearPath(agent);
    return;
  }
  if (!walkTo(agent, next.x, next.z, world.state.world.waterLevel)) {
    agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'wait', anim: 'foldArms', until: world.state.clock.seconds + 6 };
  }
}

function sleepTask(world: World, agent: AgentState): Task {
  const bed = freeBed(world.state, agent);
  const home = bed ?? findObject(agent.homeId);
  const at = home ? { x: home.standX, z: home.standZ } : { x: agent.body.x, z: agent.body.z };
  return task('sleep', world, at, 'lie', 40 + draw(world.state.meta) * 20, bed?.id ?? null);
}

/** At the bedside. If someone has taken the bed since they set out, they look for another. */
function settle(world: World, agent: AgentState): void {
  const { targetId } = agent.task;
  if (targetId && bedTaken(world.state, targetId, agent)) begin(world, agent, sleepTask(world, agent));
  else if (!targetId) layOnGround(world.state, agent);
}

function eatTask(world: World, agent: AgentState): Task {
  const hearth = nearestHearth(world, agent);
  const at = hearth ? { x: hearth.standX + drawRange(world.state.meta, -1.2, 1.2), z: hearth.standZ + drawRange(world.state.meta, -0.6, 0.9) } : gatherCentre(world, agent);
  return task('eat', world, at, 'eat', 16 + draw(world.state.meta) * 8, hearth?.id ?? null);
}

/** Where they work at this hour. Who works away from town is back in the plaza for part of the day. */
function workplace(world: World, agent: AgentState): string {
  const person = findPerson(agent.id);
  const places = [agent.workId, ...(person?.chores ?? [])];
  return places[Math.floor(world.state.clock.hours / HOURS_A_CHORE + (person?.shift ?? 0)) % places.length];
}

function workTask(world: World, agent: AgentState): Task {
  const spot = findObject(workplace(world, agent));
  if (!spot || !dry(world, spot.standX, spot.standZ)) return wanderTask(world, agent);
  // Close enough to a seat to sit on it.
  const jitter = spot.tag === 'harvest' ? 3.5 : spot.tag === 'sit' ? 0.3 : 0.5;
  const at = { x: spot.standX + drawRange(world.state.meta, -jitter, jitter), z: spot.standZ + drawRange(world.state.meta, -jitter, jitter) };
  return task('work', world, at, WORK_ANIM[spot.tag] ?? 'work', 22 + draw(world.state.meta) * 30, spot.id);
}

/** The best-liked resident nearby, for wandering toward. */
function favourite(world: World, agent: AgentState): AgentState | null {
  let best: AgentState | null = null;
  let bestScore = -Infinity;
  for (const other of Object.values(world.state.agents)) {
    if (other === agent || other.kind !== 'resident' || other.settlement !== agent.settlement) continue;
    const score = (agent.relationships[other.id] ?? 0) - distanceTo(agent, other.body.x, other.body.z) * 0.8;
    if (score > bestScore) {
      bestScore = score;
      best = other;
    }
  }
  return best;
}

/** A stroll near the gathering place, pulled toward a friend. */
function wanderTask(world: World, agent: AgentState): Task {
  const centre = gatherCentre(world, agent);
  const friend = favourite(world, agent);
  const pull = friend && chance(world.state.meta, 0.6) ? 0.55 : 0;
  const radius = agent.settlement === 'ita_mirim' ? 15 : 5;
  const at = {
    x: centre.x * (1 - pull) + (friend?.body.x ?? centre.x) * pull + drawRange(world.state.meta, -radius, radius),
    z: centre.z * (1 - pull) + (friend?.body.z ?? centre.z) * pull + drawRange(world.state.meta, -radius, radius),
  };
  const pose: AnimKey = chance(world.state.meta, 0.75 - 0.6 * temperamentOf(agent.id).outgoing) ? 'foldArms' : 'idle';
  return task('wander', world, at, pose, 10 + draw(world.state.meta) * 12);
}

function freeToChat(world: World, other: AgentState): boolean {
  const busy = other.task.kind === 'sleep' || other.task.kind === 'chat' || other.task.kind === 'wait' || other.task.kind === 'greet' || other.task.kind === 'react';
  return other.kind === 'resident' && !busy && !world.interrupted.has(other.id);
}

/** Looks for someone nearby to talk to and, if found, sets both of them to it. */
function tryChat(world: World, agent: AgentState): boolean {
  let partner: AgentState | null = null;
  let bestScore = -Infinity;
  for (const other of Object.values(world.state.agents)) {
    if (other === agent || other.settlement !== agent.settlement || !freeToChat(world, other)) continue;
    const d = distanceTo(agent, other.body.x, other.body.z);
    if (d > 32 || Math.abs(other.body.y - agent.body.y) > 2.5) continue;
    const score = (agent.relationships[other.id] ?? 0) * 0.4 - d;
    if (score > bestScore) {
      bestScore = score;
      partner = other;
    }
  }
  if (!partner) return false;
  clearPath(partner);
  partner.task = { kind: 'chat', until: world.state.clock.seconds + 30, anim: 'idle', targetId: agent.id, x: partner.body.x, z: partner.body.z, arrived: true };
  begin(world, agent, task('chat', world, { x: partner.body.x, z: partner.body.z }, 'idle', 30, partner.id));
  return agent.task.kind === 'chat';
}

function chooseTask(world: World, agent: AgentState): void {
  const person = findPerson(agent.id);
  const activity: Activity = activityAt(hourOfDay(world.state), person?.shift ?? 0);
  if (activity === 'sleep') return begin(world, agent, sleepTask(world, agent));
  if (agent.needs.hunger < NEEDS.low || (activity === 'eat' && agent.needs.hunger < 0.85)) return begin(world, agent, eatTask(world, agent));
  const lonely = agent.needs.social < NEEDS.low;
  if ((lonely || activity === 'gather' || chance(world.state.meta, 0.18)) && chance(world.state.meta, lonely ? 0.9 : 0.2 + 0.6 * temperamentOf(agent.id).outgoing) && tryChat(world, agent)) return;
  if (activity === 'gather' || (activity === 'eat' && chance(world.state.meta, 0.5))) return begin(world, agent, wanderTask(world, agent));
  if (agent.task.kind === 'work' && chance(world.state.meta, 0.35)) return begin(world, agent, wanderTask(world, agent));
  begin(world, agent, workTask(world, agent));
}

/* ------------------------------- Chat ------------------------------ */

function face(agent: AgentState, x: number, z: number): void {
  agent.body.yaw = Math.atan2(gap(x - agent.body.x), gap(z - agent.body.z));
}

function stepChat(world: World, agent: AgentState): void {
  const partner = agent.task.targetId ? world.state.agents[agent.task.targetId] : null;
  const mutual = partner && partner.task.kind === 'chat' && partner.task.targetId === agent.id;
  if (!partner || !mutual) {
    agent.task.until = 0;
    return;
  }
  const gap = distanceTo(agent, partner.body.x, partner.body.z);
  const talking = agent.task.anim !== 'idle';
  if (gap < 1.9 && !talking) {
    const until = world.state.clock.seconds + RULES.chatSeconds + draw(world.state.meta) * 4;
    clearPath(agent);
    agent.task = { ...agent.task, arrived: true, anim: 'talk', until };
    partner.task = { ...partner.task, arrived: true, anim: 'gesture', until };
    agent.relationships[partner.id] = clamp((agent.relationships[partner.id] ?? 0) + 3, -100, 100);
    partner.relationships[agent.id] = clamp((partner.relationships[agent.id] ?? 0) + 3, -100, 100);
    say(world, agent, chance(world.state.meta, 0.5) ? voiceOf(agent.id, 'mutter_*', 'ambient_1') : pick(world.state.meta, AMBIENT_LINES), {}, 4);
  }
  if (gap < 2.4) {
    face(agent, partner.body.x, partner.body.z);
  }
}

/* ---------------------------- Reactions ---------------------------- */

/**
 * Stops, turns and greets when the player comes close. Warmth depends on the relationship.
 * Outgoing people call out from further off and more often. Reserved ones say nothing to someone they hardly know.
 */
function maybeGreet(world: World, agent: AgentState): void {
  const player = nearestPlayer(world.state, agent.body);
  const now = world.state.clock.seconds;
  if (!player || now < agent.greetReadyAt || agent.task.kind === 'sleep' || agent.task.kind === 'chat' || agent.task.kind === 'wait') return;
  const { outgoing } = temperamentOf(agent.id);
  if (distanceTo(agent, player.body.x, player.body.z) > RULES.greetRange * (0.6 + 0.7 * outgoing) || Math.abs(player.body.y - agent.body.y) > 1.6) return;
  agent.greetReadyAt = now + RULES.greetCooldownSec * (1.7 - outgoing);
  const feeling = agent.relationships[player.id] ?? 0;
  if (!player.charId || shuns(world.state, agent, player.id) || feeling < -40 || (outgoing < 0.35 && feeling < 10)) return;
  if (!world.interrupted.has(agent.id)) world.interrupted.set(agent.id, agent.task);
  clearPath(agent);
  agent.task = { kind: 'greet', until: now + 2.4, anim: 'gesture', targetId: player.id, x: agent.body.x, z: agent.body.z, arrived: true };
  say(world, agent, greetingOf(agent, player.charId), { name: player.name }, 3.2);
}

/** Remembers where the travelling lover was last seen, for rumours. */
function noteSighting(world: World, agent: AgentState): void {
  // Two players: either may come and ask after the other.
  if (world.state.other) {
    for (const id of CHAR_IDS) {
      const { x, z } = world.state.agents[id].body;
      if (distanceTo(agent, x, z) <= 24) agent.sightings = { ...agent.sightings, [id]: { hours: world.state.clock.hours, x, z } };
    }
    return;
  }
  for (const other of Object.values(world.state.agents)) {
    if (other.kind !== 'companion' || distanceTo(agent, other.body.x, other.body.z) > 24) continue;
    agent.sighting = { hours: world.state.clock.hours, x: other.body.x, z: other.body.z };
  }
}

/** Goes back to whatever was set aside, if there is still time for it. */
export function resume(world: World, agent: AgentState): void {
  const previous = world.interrupted.get(agent.id);
  world.interrupted.delete(agent.id);
  if (previous && previous.until > world.state.clock.seconds && previous.kind !== 'chat') begin(world, agent, { ...previous, arrived: false });
  else agent.task = { ...agent.task, until: 0 };
}

/* ------------------------------ Entry ------------------------------ */

/** One tick of a resident's life. Returns how it wants to move. */
export function updateResident(world: World, agent: AgentState, dt: number): MoveCommand {
  const now = world.state.clock.seconds;
  decayNeeds(agent, dt);
  if (world.state.meta.tick % 20 === 0) noteSighting(world, agent);
  maybeGreet(world, agent);

  const held = agent.task.kind === 'greet' || agent.task.kind === 'wait';
  if (held) {
    const toward = agent.task.targetId ? world.state.agents[agent.task.targetId] : null;
    if (toward) face(agent, toward.body.x, toward.body.z);
    if (now >= agent.task.until) resume(world, agent);
    return NO_MOVE;
  }
  if (agent.task.kind === 'chat') stepChat(world, agent);
  if (now >= agent.task.until) chooseTask(world, agent);

  if (hasPath(agent)) return steerAlongPath(agent, walkSpeedFor(agent.needs.hunger < 0.12), dt);
  if (!agent.task.arrived && agent.task.kind !== 'chat') {
    agent.task.arrived = true;
    const object = agent.task.targetId ? findObject(agent.task.targetId) : undefined;
    if (object) face(agent, object.x, object.z);
    if (agent.task.kind === 'sleep') settle(world, agent);
  }
  if (agent.task.arrived) satisfy(agent, dt);
  return NO_MOVE;
}
