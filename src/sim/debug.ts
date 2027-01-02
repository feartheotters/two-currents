/* ================================================================== */
/*  Helpers behind the debug handle: move an agent, add a resident.    */
/*  Plain state edits, so tests and tools can use them too.            */
/* ================================================================== */

import { LANDMARKS } from '../data/places';
import { fallbackLook, type PersonDef } from '../data/residents';
import { EAGLE, EAGLES } from '../data/steeds';
import { findObject } from './layout';
import { noteAnimals } from './combat';
import { clearPath } from './mover';
import { takeSeat } from './steeds';
import { createAgent, idleTask, standingHeight } from './state';
import type { AgentState, GameState, Settlement, Variant } from './types';

/** Resolves a place name: a landmark id, a world object id, or an agent id. */
export function findPlace(state: GameState, place: string): { x: number; z: number } | null {
  const landmark = LANDMARKS.find((entry) => entry.id === place);
  if (landmark) return { x: landmark.x, z: landmark.z };
  const object = findObject(place);
  if (object) return { x: object.standX, z: object.standZ };
  const agent = state.agents[place];
  return agent ? { x: agent.body.x + 1.2, z: agent.body.z } : null;
}

/** Puts an agent somewhere at once, on its feet. Returns false if the agent or place is unknown. */
export function teleport(state: GameState, agentId: string, to: string | { x: number; z: number }): boolean {
  const agent = state.agents[agentId];
  const spot = typeof to === 'string' ? findPlace(state, to) : to;
  if (!agent || !spot) return false;
  if (agent.body.canoeId && state.canoes[agent.body.canoeId]) state.canoes[agent.body.canoeId].riderId = null;
  clearPath(agent);
  Object.assign(agent.body, { x: spot.x, z: spot.z, y: standingHeight(spot.x, spot.z), vx: 0, vy: 0, vz: 0, mode: 'foot', canoeId: null, ride: null, grounded: true });
  agent.task = idleTask(spot.x, spot.z);
  return true;
}

/** Puts an agent on a tame eagle in the air, `up` metres above the ground, already flying. */
export function setFlying(state: GameState, agentId: string, { x, z, up, yaw }: { x: number; z: number; up: number; yaw: number }): boolean {
  if (!teleport(state, agentId, { x, z })) return false;
  const { body } = state.agents[agentId];
  const { id } = EAGLES[0];
  const y = standingHeight(x, z) + up;
  state.bonds[id] = { ...state.bonds[id], [agentId]: 1 };
  noteAnimals(state, [{ id, species: 'eagle', x, y, z, yaw }]);
  const bird = state.combat.animals[id];
  Object.assign(bird, { mode: 'carry', with: agentId, x, y, z, yaw });
  takeSeat(body, id, 1, bird);
  Object.assign(body, { grounded: false, y: y + EAGLE.seat, yaw });
  if (body.ride) body.ride.speed = EAGLE.cruise;
  return true;
}

export interface SpawnOptions {
  id?: string;
  name?: string;
  variant?: Variant;
  x: number;
  z: number;
  settlement?: Settlement;
  role?: string;
}

/** Adds a resident who then lives by the same schedule and needs as everyone else. */
export function spawnNpc(state: GameState, options: SpawnOptions): AgentState {
  state.meta.spawnSeq += 1;
  const id = options.id ?? `spawn_${state.meta.spawnSeq}`;
  const settlement = options.settlement ?? 'ita_mirim';
  const person: PersonDef = {
    id,
    name: options.name ?? `Visitor ${state.meta.spawnSeq}`,
    variant: options.variant ?? (state.meta.spawnSeq % 2 === 0 ? 'masc' : 'fem'),
    settlement,
    role: options.role ?? 'Traveller',
    homeId: settlement === 'ita_mirim' ? 'maloca_0_hammock_a' : 'stilt_1_hammock',
    workId: settlement === 'ita_mirim' ? 'work_garden' : 'work_racks',
    shift: (state.meta.spawnSeq % 5) * 0.3,
    look: fallbackLook(id),
  };
  const agent = createAgent(person, 'resident', { x: options.x, z: options.z });
  state.agents[id] = agent;
  return agent;
}
