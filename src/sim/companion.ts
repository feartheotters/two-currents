/* ================================================================== */
/*  The companion: the lover the player did not choose. Simulated by   */
/*  the same motor, nav and tasks as everyone else. It travels to the  */
/*  island by its own road, leaves signs on the way, finds the         */
/*  player's signs, camps at night, and waits at the samaúma.          */
/* ================================================================== */

import { ISLAND, ROUTES } from '../data/places';
import { LOVERS } from '../data/residents';
import { boardings, getIn, makeForShore } from './boating';
import { canPlaceClue, discoverCluesNear, isAnchor, placeClue } from './clues';
import { NO_MOVE } from './controller';
import { findObject, getLayout } from './layout';
import { clearPath, distanceTo, followPoints, hasPath, steerAlongPath, walkTo } from './mover';
import { nearestPassable } from './nav';
import { lieDown } from './repose';
import { chance, draw } from './rng';
import { flagKey } from './stats';
import { idleTask, standingHeight } from './state';
import { addJournal, emit, hourOfDay, type World } from './world';
import type { AgentState, CharId, ClueMeaning, GameState, MoveCommand } from './types';

/** One stop on the companion's road. */
export type Leg =
  | { kind: 'visit'; objectId: string }
  | { kind: 'paddle'; canoeId: string; routeId: string };

const TRAVEL_SPEED = 2.4;
const DEPART_HOUR: Record<CharId, number> = { kaue: 6.4, yara: 8.5 };
const CAMP_FROM = 19.5;
const CAMP_UNTIL = 5.5;
const CLUE_CHANCE = 0.65;
const NOTICE_RADIUS = 8;

/* ------------------------------- Plan ------------------------------ */

function postsOf(routeId: string): Leg[] {
  return getLayout()
    .objects.filter((object) => object.id.startsWith(`${routeId}_post_`))
    .map((object): Leg => ({ kind: 'visit', objectId: object.id }));
}

/** The road each lover takes when simulated. */
export function companionPlan(charId: CharId): Leg[] {
  if (charId === 'kaue') {
    return [{ kind: 'visit', objectId: 'east_gate_post' }, ...postsOf('ridge'), ...postsOf('ford'), { kind: 'visit', objectId: 'island_post' }, { kind: 'visit', objectId: 'island_fire' }];
  }
  return [
    { kind: 'visit', objectId: 'landing_post' },
    { kind: 'visit', objectId: 'pier_post' },
    { kind: 'paddle', canoeId: 'canoe_port_b', routeId: 'river_run' },
    { kind: 'visit', objectId: 'island_root' },
    { kind: 'visit', objectId: 'island_fire' },
  ];
}

function legIndex(state: GameState, charId: CharId): number {
  return state.flags[flagKey(charId, 'leg')] ?? 0;
}

/** How far along its road the companion is, 0..1. */
export function companionProgress(state: GameState, charId: CharId): number {
  return Math.min(1, legIndex(state, charId) / companionPlan(charId).length);
}

/* ------------------------------ Signs ------------------------------ */

function meaningFor(world: World, charId: CharId): ClueMeaning {
  return chance(world.state.meta, 0.2) ? 'wait_samauma' : LOVERS[charId].routeMeaning;
}

function leaveSign(world: World, agent: AgentState, charId: CharId, anchorId: string, always: boolean): void {
  if (!isAnchor(anchorId) || !canPlaceClue(world.state, charId, anchorId)) return;
  if (!always && !chance(world.state.meta, CLUE_CHANCE)) return;
  const clue = placeClue(world.state, charId, anchorId, meaningFor(world, charId));
  if (clue) emit(world, { type: 'clue_placed', agentId: agent.id, targetId: anchorId });
}

function noticeSigns(world: World, agent: AgentState, charId: CharId): void {
  const found = discoverCluesNear(world.state, charId, agent.body.x, agent.body.z, NOTICE_RADIUS);
  for (const clue of found) {
    if (clue.meaning === 'wait_samauma') world.state.flags[flagKey(charId, 'hurry')] = 1;
    addJournal(world.state, 'sign', 'journal_sign_answered', { partner: agent.name });
    emit(world, { type: 'clue_found', agentId: agent.id, targetId: clue.anchorId, proseId: 'toast_sign_answered', vars: { partner: agent.name } });
  }
}

/* ------------------------------ Canoe ------------------------------ */

function board(world: World, agent: AgentState, canoeId: string, routeId: string): void {
  const canoe = world.state.canoes[canoeId];
  if (!canoe || canoe.riderId) return;
  canoe.riderId = agent.id;
  getIn(world.state, agent.body, canoeId);
  followPoints(agent, ROUTES[routeId]);
}

/** Seconds a paddler looks for a proper landing before stepping out onto the nearest ground there is. */
const PATIENCE = 24;

/** Brings a canoe in and steps out of it. Call every tick until it returns true: they are ashore. */
export function disembark(world: World, agent: AgentState): boolean {
  const { state } = world;
  const { body } = agent;
  if (body.mode !== 'canoe') return true;
  if (hasPath(agent)) clearPath(agent);
  if (body.boat?.step || makeForShore(state, body, 22)) return false;
  agent.stuckFor += 1 / 60;
  if (agent.stuckFor < PATIENCE) return false;
  const shore = nearestPassable(body.x, body.z, state.world.waterLevel, 'foot', 24);
  if (!shore) return false;
  Object.assign(body, { mode: 'foot', canoeId: null, boat: null, x: shore.x, z: shore.z, y: standingHeight(shore.x, shore.z), vx: 0, vz: 0 });
  clearPath(agent);
  return true;
}

/* ------------------------------ Travel ----------------------------- */

function isNight(state: GameState): boolean {
  const hour = hourOfDay(state);
  return hour >= CAMP_FROM || hour < CAMP_UNTIL;
}

function advance(world: World, charId: CharId): void {
  world.state.flags[flagKey(charId, 'leg')] = legIndex(world.state, charId) + 1;
}

function wait(world: World, agent: AgentState, seconds: number, anim: AgentState['task']['anim'] = 'idle'): void {
  agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'wait', anim, until: world.state.clock.seconds + seconds };
}

function arriveAt(world: World, agent: AgentState, charId: CharId, objectId: string, first: boolean): void {
  leaveSign(world, agent, charId, objectId, first);
  const hurry = (world.state.flags[flagKey(charId, 'hurry')] ?? 0) > 0;
  wait(world, agent, hurry ? 2 : 7 + draw(world.state.meta) * 6, isAnchor(objectId) ? 'interact' : 'idle');
  advance(world, charId);
}

function stepVisit(world: World, agent: AgentState, charId: CharId, objectId: string, index: number): void {
  const object = findObject(objectId);
  if (!object) return advance(world, charId);
  if (distanceTo(agent, object.standX, object.standZ) < 1.2) return arriveAt(world, agent, charId, objectId, index === 0);
  if (hasPath(agent)) return;
  if (!walkTo(agent, object.standX, object.standZ, world.state.world.waterLevel)) wait(world, agent, 6, 'foldArms');
}

function stepPaddle(world: World, agent: AgentState, charId: CharId, leg: Extract<Leg, { kind: 'paddle' }>): void {
  const canoe = world.state.canoes[leg.canoeId];
  if (!canoe) return advance(world, charId);
  if (agent.body.mode !== 'canoe') {
    // To the head of its ladder, or to the bank beside it.
    const [way] = boardings(world.state, canoe, agent.body);
    if (distanceTo(agent, way.x, way.z) < 0.9) return board(world, agent, leg.canoeId, leg.routeId);
    if (!hasPath(agent) && !walkTo(agent, way.x, way.z, world.state.world.waterLevel)) wait(world, agent, 6, 'foldArms');
    return;
  }
  if (agent.body.boat?.step?.way === 'in') return;
  // From here on `updateCompanion` brings the canoe in.
  if (!hasPath(agent)) advance(world, charId);
}

/* ------------------------------ Entry ------------------------------ */

/** One tick of the companion's journey. Returns how it wants to move. */
export function updateCompanion(world: World, agent: AgentState, dt: number): MoveCommand {
  const { state } = world;
  const charId = agent.charId as CharId;
  const plan = companionPlan(charId);
  const index = legIndex(state, charId);
  if (state.meta.tick % 30 === 0) noticeSigns(world, agent, charId);

  const waiting = agent.task.kind === 'wait' && state.clock.seconds < agent.task.until;
  const done = index >= plan.length;
  if (agent.body.mode === 'canoe' && plan[index]?.kind !== 'paddle') {
    disembark(world, agent);
    return NO_MOVE;
  }
  if (done) {
    if (!waiting) agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'rest', anim: 'sit', until: 1e12 };
    return NO_MOVE;
  }
  if (waiting) return NO_MOVE;
  const notYet = state.clock.hours < DEPART_HOUR[charId] && index === 0;
  // Nobody makes camp within sight of the fire they set out for.
  const almostThere = distanceTo(agent, ISLAND.x, ISLAND.z) < ISLAND.arriveRadius;
  const camping = isNight(state) && agent.body.mode === 'foot' && !almostThere;
  if (notYet || camping) {
    clearPath(agent);
    if (camping && agent.task.anim === 'lie') agent.task.until = state.clock.seconds + 4;
    else if (camping) lieDown(state, agent, 'wait', state.clock.seconds + 4);
    else wait(world, agent, 4);
    return NO_MOVE;
  }
  const leg = plan[index];
  if (leg.kind === 'visit') stepVisit(world, agent, charId, leg.objectId, index);
  else stepPaddle(world, agent, charId, leg);
  // On the river they paddle hard: it is a long way, and the light goes early.
  return hasPath(agent) ? { ...steerAlongPath(agent, TRAVEL_SPEED, dt), sprint: agent.body.mode === 'canoe' } : NO_MOVE;
}
