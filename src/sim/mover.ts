/* ================================================================== */
/*  Path following. Players on auto-walk and every NPC use this to     */
/*  turn a nav path into MoveCommands for the motor.                   */
/* ================================================================== */

import { gap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { horizontalSpeed, NO_MOVE } from './controller';
import { isUnder } from './floors';
import { findPath, type NavMode } from './nav';
import { deckAt, listDecks } from './terrain';
import type { AgentState, MoveCommand } from './types';
import { distance } from './math';

const WAYPOINT_REACH = 0.5;
const FINAL_REACH = 0.3;
const STUCK_AFTER = 1.4;
/** A canoe takes this long to get going or to come round before it counts as stuck. */
const AGROUND_AFTER = 5;

export function clearPath(agent: AgentState): void {
  agent.path = [];
  agent.pathIndex = 0;
  agent.stuckFor = 0;
}

export function hasPath(agent: AgentState): boolean {
  return agent.pathIndex < agent.path.length;
}

/** How to go: whoever is not up on a deck, and does not want to be, can pass underneath it. */
export function wayTo({ body }: AgentState, x: number, z: number, mode: NavMode): NavMode {
  if (mode === 'canoe' || mode === 'under') return mode;
  if (isUnder(body)) return 'under';
  return mode === 'swim' && deckAt(body.x, body.z) === null && deckAt(x, z) === null ? 'under' : mode;
}

/** From under the decks up onto one: out to the foot of the ramp first, then as anyone would walk. */
function roundByRamp(from: { x: number; z: number }, to: { x: number; z: number }, level: number, mode: NavMode): number[] | null {
  const ramp = listDecks().find((deck) => deck.id === 'deck_ramp');
  if (!ramp) return null;
  const foot = { x: (ramp.x0 + ramp.x1) / 2, z: ramp.z0 - 1.5 };
  const out = findPath(from, foot, { level, mode: 'under' });
  const up = out && findPath(foot, to, { level, mode });
  return up && [...out, ...up];
}

/** Plans a route for an agent. Returns false when the goal is cut off right now. A goal where a deck is means on the deck, unless `mode` is 'under'. */
export function walkTo(agent: AgentState, x: number, z: number, level: number, mode: NavMode = 'foot'): boolean {
  const from = { x: agent.body.x, z: agent.body.z };
  const way = wayTo(agent, x, z, mode);
  const path = way === 'under' && mode !== 'under' && deckAt(x, z) !== null ? roundByRamp(from, { x, z }, level, mode) : findPath(from, { x, z }, { level, mode: way });
  if (!path) {
    clearPath(agent);
    return false;
  }
  agent.path = path;
  agent.pathIndex = 0;
  agent.stuckFor = 0;
  return true;
}

/** Sets a straight-line route through given points, for open water. */
export function followPoints(agent: AgentState, points: ReadonlyArray<{ x: number; z: number }>): void {
  agent.path = points.flatMap((p) => [p.x, p.z]);
  agent.pathIndex = 0;
  agent.stuckFor = 0;
}

/** Command toward the next waypoint. Advances along the path; clears it on arrival. */
export function steerAlongPath(agent: AgentState, speed: number, dt: number): MoveCommand {
  if (agent.body.mode === 'canoe') return paddleAlongPath(agent, speed, dt);
  while (hasPath(agent)) {
    const last = agent.pathIndex >= agent.path.length - 2;
    const dx = gap(agent.path[agent.pathIndex] - agent.body.x);
    const dz = gap(agent.path[agent.pathIndex + 1] - agent.body.z);
    const away = Math.hypot(dx, dz);
    if (away > (last ? FINAL_REACH : WAYPOINT_REACH)) {
      trackStuck(agent, dt);
      const ease = last ? Math.min(1, Math.max(0.35, away / 1.2)) : 1;
      return { dirX: (dx / away) * ease, dirZ: (dz / away) * ease, sprint: false, jump: false, jumpHeld: false, speed };
    }
    agent.pathIndex += 2;
  }
  clearPath(agent);
  return NO_MOVE;
}

/** A canoe cannot turn on the spot, so it is steered past each waypoint rather than onto it, and left to run on at the end. */
function paddleAlongPath(agent: AgentState, speed: number, dt: number): MoveCommand {
  const { body, path } = agent;
  while (hasPath(agent)) {
    const last = agent.pathIndex >= path.length - 2;
    const [dx, dz] = [gap(path[agent.pathIndex] - body.x), gap(path[agent.pathIndex + 1] - body.z)];
    const away = Math.hypot(dx, dz);
    const passing = away < 5 && dx * body.vx + dz * body.vz < 0;
    if (away > (last ? 1.4 : 2.4) && !passing) {
      agent.stuckFor = horizontalSpeed(body) < 0.12 ? agent.stuckFor + dt : 0;
      if (agent.stuckFor > AGROUND_AFTER && !last) {
        agent.stuckFor = 0;
        agent.pathIndex += 2;
        continue;
      }
      const ease = last ? Math.min(1, Math.max(0.22, away / 11)) : 1;
      return { dirX: (dx / away) * ease, dirZ: (dz / away) * ease, sprint: false, jump: false, jumpHeld: false, speed, hold: last };
    }
    agent.pathIndex += 2;
  }
  clearPath(agent);
  return NO_MOVE;
}

/** If a walker makes no headway, skip the waypoint it is snagged on. */
function trackStuck(agent: AgentState, dt: number): void {
  agent.stuckFor = horizontalSpeed(agent.body) < 0.15 ? agent.stuckFor + dt : 0;
  if (agent.stuckFor < STUCK_AFTER) return;
  agent.stuckFor = 0;
  agent.pathIndex += 2;
}

export function distanceTo(agent: AgentState, x: number, z: number): number {
  return distance(agent.body.x, agent.body.z, x, z);
}

export function walkSpeedFor(hurry: boolean): number {
  return hurry ? MOTOR.npcHurrySpeed : MOTOR.npcWalkSpeed;
}
