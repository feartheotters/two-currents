/* ================================================================== */
/*  Path following. Players on auto-walk and every NPC use this to     */
/*  turn a nav path into MoveCommands for the motor.                   */
/* ================================================================== */

import { MOTOR } from '../data/rules';
import { horizontalSpeed, NO_MOVE } from './controller';
import { findPath, type NavMode } from './nav';
import type { AgentState, MoveCommand } from './types';

const WAYPOINT_REACH = 0.5;
const FINAL_REACH = 0.3;
const STUCK_AFTER = 1.4;

export function clearPath(agent: AgentState): void {
  agent.path = [];
  agent.pathIndex = 0;
  agent.stuckFor = 0;
}

export function hasPath(agent: AgentState): boolean {
  return agent.pathIndex < agent.path.length;
}

/** Plans a route for an agent. Returns false when the goal is cut off right now. */
export function walkTo(agent: AgentState, x: number, z: number, level: number, mode: NavMode = 'foot'): boolean {
  const path = findPath({ x: agent.body.x, z: agent.body.z }, { x, z }, { level, mode });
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
  while (hasPath(agent)) {
    const last = agent.pathIndex >= agent.path.length - 2;
    const dx = agent.path[agent.pathIndex] - agent.body.x;
    const dz = agent.path[agent.pathIndex + 1] - agent.body.z;
    const gap = Math.hypot(dx, dz);
    if (gap > (last ? FINAL_REACH : WAYPOINT_REACH)) {
      trackStuck(agent, dt);
      const ease = last ? Math.min(1, Math.max(0.35, gap / 1.2)) : 1;
      return { dirX: (dx / gap) * ease, dirZ: (dz / gap) * ease, sprint: false, jump: false, jumpHeld: false, speed };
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
  return Math.hypot(agent.body.x - x, agent.body.z - z);
}

export function walkSpeedFor(hurry: boolean): number {
  return hurry ? MOTOR.npcHurrySpeed : MOTOR.npcWalkSpeed;
}
