/* ================================================================== */
/*  The single state object: its initial shape and how a game starts.  */
/*  Stat values are seeded from the stat registry, never hard-coded.   */
/* ================================================================== */

import { TORCH } from '../data/fires';
import { STARTING_ITEMS } from '../data/items';
import { SETTLEMENT_SPAWN } from '../data/places';
import { LOVERS, RESIDENTS, type PersonDef } from '../data/residents';
import { CLOCK } from '../data/rules';
import { statKey, statsOfScope, type StatScope } from '../data/stats';
import { boulderTop } from './boulders';
import { DEFAULT_HEAT } from './config';
import { emptyMap } from './mapping';
import { createBody } from './controller';
import { findObject, getLayout } from './layout';
import { deckAt, groundHeight, surfaceHeight } from './terrain';
import { waterLevelAt } from './water';
import type { AgentState, CharId, CharacterRecord, CombatRecord, GameState, Task } from './types';
import { temperamentOf } from './temperament';

export const SAVE_VERSION = 2;

/* ----------------------------- Builders ---------------------------- */

function seedBag(scope: StatScope): Record<string, number> {
  return Object.fromEntries(statsOfScope(scope).map((stat) => [statKey(stat.path), stat.initial]));
}

/** Top walkable height at a point: a deck or a boulder if there is one, else the ground. */
export function standingHeight(x: number, z: number): number {
  const ground = groundHeight(x, z);
  const deck = deckAt(x, z);
  return Math.max(ground, deck ?? -Infinity, boulderTop(x, z) ?? -Infinity);
}

/** Height an animal lies at in or beside the water: under a deck it stays under it. */
export function shallowsHeight(x: number, z: number, y: number, waterLevel: number): number {
  return Math.max(surfaceHeight(x, z, y, 0) + 0.2, waterLevel - 0.05);
}

export function idleTask(x: number, z: number): Task {
  return { kind: 'idle', until: 0, anim: 'idle', targetId: null, x, z, arrived: true };
}

export function createAgent(person: PersonDef, kind: AgentState['kind'], at: { x: number; z: number; yaw?: number }): AgentState {
  const charId: CharId | null = person.id === 'yara' || person.id === 'kaue' ? person.id : null;
  return {
    id: person.id,
    kind,
    charId,
    name: person.name,
    variant: person.variant,
    settlement: person.settlement,
    role: person.role,
    homeId: person.homeId,
    workId: person.workId,
    body: createBody(at.x, standingHeight(at.x, at.z), at.z, at.yaw ?? 0),
    anim: 'idle',
    appearance: structuredClone(person.look),
    needs: { rest: 0.9, hunger: 0.8, social: 0.6 },
    relationships: {},
    task: idleTask(at.x, at.z),
    path: [],
    pathIndex: 0,
    pending: null,
    speech: null,
    greetReadyAt: 0,
    stuckFor: 0,
    sighting: null,
  };
}

function createCharacterRecord(charId: CharId): CharacterRecord {
  return { stats: seedBag('character') as CharacterRecord['stats'], personal: seedBag('personal') as CharacterRecord['personal'], raised: {}, inventory: [...STARTING_ITEMS[charId]], tools: [], torch: { until: null, left: TORCH.hours } };
}

function seedRelationships(agents: Record<string, AgentState>): void {
  const all = Object.values(agents);
  for (const a of all) {
    for (const b of all) {
      if (a === b) continue;
      const sameTown = a.settlement === b.settlement;
      a.relationships[b.id] = sameTown ? 35 : -5;
      if (a.charId) continue;
      const { regard, close } = temperamentOf(a.id);
      if (b.charId) a.relationships[b.id] += regard[sameTown ? 0 : 1];
      else if (close?.includes(b.id)) a.relationships[b.id] += 25;
    }
  }
  agents.yara.relationships.kaue = 95;
  agents.kaue.relationships.yara = 95;
}

function createAgents(): Record<string, AgentState> {
  const agents: Record<string, AgentState> = {};
  for (const person of RESIDENTS) {
    const home = findObject(person.homeId);
    agents[person.id] = createAgent(person, 'resident', home ? { x: home.standX, z: home.standZ } : { x: 0, z: 0 });
  }
  agents.yara = createAgent(LOVERS.yara, 'companion', SETTLEMENT_SPAWN.yara);
  agents.kaue = createAgent(LOVERS.kaue, 'companion', SETTLEMENT_SPAWN.kaue);
  seedRelationships(agents);
  return agents;
}

function newSessionId(seed: number): string {
  return `tc-${(seed >>> 0).toString(36)}-${Date.now().toString(36)}`;
}

export function emptyCombat(): CombatRecord {
  return { wielding: {}, moves: {}, people: {}, animals: {}, shots: [], engage: null, playerHurtAt: -99, playerPoison: null, safeUntil: 0 };
}

/* --------------------------- Initial state ------------------------- */

/** The world before a lover is chosen: both towns alive, the menu over the top. */
export function createInitialState(seed: number): GameState {
  const canoes: GameState['canoes'] = {};
  for (const canoe of getLayout().canoes) canoes[canoe.id] = { x: canoe.x, z: canoe.z, yaw: canoe.yaw, riderId: null };
  return {
    meta: { version: SAVE_VERSION, seed, rngState: seed | 0, sessionId: newSessionId(seed), tick: 0, journalSeq: 1, spawnSeq: 0 },
    config: { content: { heat: DEFAULT_HEAT } },
    phase: 'menu',
    playerChar: null,
    clock: { hours: CLOCK.startHour, seconds: 0, speed: 1 },
    world: { ...(seedBag('world') as { trailResonance: number; communityTrust: number }), waterLevel: waterLevelAt(CLOCK.startHour) },
    characters: { yara: createCharacterRecord('yara'), kaue: createCharacterRecord('kaue') },
    agents: createAgents(),
    clues: [],
    canoes,
    journal: [{ id: 0, hours: CLOCK.startHour, kind: 'note', proseId: 'journal_sign_code', vars: {} }],
    gallery: [],
    flags: {},
    ending: null,
    map: emptyMap(),
    fishing: null,
    story: null,
    goals: { roads: {}, done: {}, follow: {} },
    combat: emptyCombat(),
    other: null,
    reactions: {},
    dropped: {},
    bonds: {},
    talons: {},
    blazes: {},
  };
}

/** Starts play as one lover. The other becomes the simulated companion. Tone and gallery carry over. */
export function startGame(previous: GameState, playerChar: CharId, seed: number): GameState {
  const state = createInitialState(seed);
  state.config = structuredClone(previous.config);
  state.gallery = [...previous.gallery];
  state.phase = 'playing';
  state.playerChar = playerChar;
  state.agents[playerChar].kind = 'player';
  return state;
}

export function playerAgent(state: GameState): AgentState | null {
  return state.playerChar ? state.agents[state.playerChar] : null;
}

export function companionAgent(state: GameState): AgentState | null {
  if (!state.playerChar) return null;
  return state.agents[state.playerChar === 'yara' ? 'kaue' : 'yara'];
}
