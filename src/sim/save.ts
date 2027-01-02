/* ================================================================== */
/*  Save, load and migrate. The whole game is one JSON object.         */
/*  Loading always goes through migrateSave, then fills any missing    */
/*  keys from a fresh state, so a stat added to the registry later     */
/*  appears in old saves by itself. Saves are keyed by sessionId.      */
/* ================================================================== */

import { adoptOldStory } from './goals';
import { recallHearths } from './hearths';
import { refit } from './mapping';
import { RULES } from '../data/rules';
import { MOMENTARY, statKey, STATS, type StatDefinition } from '../data/stats';
import { nudityOf } from './appearance';
import { waterLevelAt } from './water';
import { SAVE_VERSION, createInitialState, startGame, standingHeight } from './state';
import { CHAR_IDS, LAYER_IDS, type AppearanceRecord, type CharId, type Clue, type GameState, type Riding } from './types';

export const SAVE_PREFIX = 'two-currents-3d/save/';
export const LATEST_KEY = 'two-currents-3d/latest';

type Json = Record<string, unknown>;

/* ------------------------------ Guards ----------------------------- */

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCharId(value: unknown): value is CharId {
  return CHAR_IDS.some((id) => id === value);
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/* --------------------------- Version 1 shape ----------------------- */
/*  v1 was flat, with no meta block and no session id:                 */
/*                                                                     */
/*  { version: 1, seed, rng, player, hours, resonance, trust, heat,    */
/*    yara: { x, z, endurance, longing, warmth, items },               */
/*    kaue: { x, z, endurance, longing, warmth, items },               */
/*    clues: [{ anchor, author, type, meaning, at, found }] }          */

function migrateV1Lover(state: GameState, charId: CharId, old: unknown): void {
  if (!isRecord(old)) return;
  const body = state.agents[charId].body;
  body.x = num(old.x, body.x);
  body.z = num(old.z, body.z);
  body.y = standingHeight(body.x, body.z);
  const record = state.characters[charId];
  record.stats.endurance = num(old.endurance, record.stats.endurance);
  record.personal.longing = num(old.longing, record.personal.longing);
  record.personal.warmth = num(old.warmth, record.personal.warmth);
  const items = Array.isArray(old.items) ? old.items.filter((item): item is string => typeof item === 'string') : [];
  record.inventory = items.slice(0, RULES.inventoryMax);
}

function migrateV1Clues(old: unknown): Clue[] {
  if (!Array.isArray(old)) return [];
  const clues: Clue[] = [];
  old.forEach((entry, index) => {
    if (!isRecord(entry) || !isCharId(entry.author) || typeof entry.anchor !== 'string') return;
    clues.push({
      id: `clue_v1_${index}`,
      anchorId: entry.anchor,
      author: entry.author,
      type: str(entry.type, 'buriti_knot') as Clue['type'],
      meaning: str(entry.meaning, 'by_water') as Clue['meaning'],
      placedAt: num(entry.at, 6),
      discovered: entry.found === true,
    });
  });
  return clues;
}

function v1ToV2(old: unknown): unknown {
  if (!isRecord(old)) return null;
  const seed = num(old.seed, 1);
  const player: CharId = isCharId(old.player) ? old.player : 'yara';
  const state = startGame(createInitialState(seed), player, seed);
  state.meta.rngState = num(old.rng, seed);
  state.config.content.heat = old.heat === 'warm' ? 'warm' : 'plain';
  state.clock.hours = num(old.hours, state.clock.hours);
  state.world.trailResonance = num(old.resonance, 0);
  state.world.communityTrust = num(old.trust, 0);
  state.world.waterLevel = waterLevelAt(state.clock.hours);
  migrateV1Lover(state, 'yara', old.yara);
  migrateV1Lover(state, 'kaue', old.kaue);
  state.clues = migrateV1Clues(old.clues);
  return state;
}

/* ----------------------------- Migration --------------------------- */

/** One upgrade step per version. To add v3, add `2: v2ToV3` and bump SAVE_VERSION. */
const MIGRATIONS: Record<number, (old: unknown) => unknown> = {
  1: v1ToV2,
};

/** Keeps loaded values, and fills anything missing or mistyped from the defaults. */
function fillDefaults(loaded: unknown, defaults: unknown): unknown {
  if (isRecord(defaults)) {
    if (!isRecord(loaded)) return structuredClone(defaults);
    const merged: Json = { ...loaded };
    for (const [key, value] of Object.entries(defaults)) merged[key] = fillDefaults(loaded[key], value);
    return merged;
  }
  if (loaded === undefined) return defaults;
  if (defaults === null) return loaded;
  const sameKind = typeof loaded === typeof defaults && Array.isArray(loaded) === Array.isArray(defaults);
  return sameKind ? loaded : defaults;
}

/** Everywhere a stat is kept: once for the world, or once for each lover. */
function bagsOf(state: GameState, { scope }: StatDefinition): Array<Record<string, number>> {
  if (scope === 'world') return [state.world];
  return CHAR_IDS.map((id) => (scope === 'personal' ? state.characters[id].personal : state.characters[id].stats));
}

const momentary = (): StatDefinition[] => STATS.filter((stat) => MOMENTARY.includes(stat.path));

function hydrate(raw: unknown): GameState | null {
  if (!isRecord(raw) || !isRecord(raw.meta)) return null;
  const defaults = createInitialState(num(raw.meta.seed, 1));
  const state = fillDefaults(raw, defaults) as GameState;
  if (state.playerChar !== null && !isCharId(state.playerChar)) return null;
  // Whatever the file says, a "right now" stat does not outlive the moment.
  for (const stat of momentary()) for (const bag of bagsOf(state, stat)) bag[statKey(stat.path)] = stat.initial;
  for (const map of [state.map, state.other?.map]) if (map) map.seen = refit(map.seen);
  recallOldHearths(state, raw);
  hydrateClothes(state, raw);
  // The carrying basket used to be a tool. Now it is a thing like any other, that can be traded or put down.
  for (const { tools, inventory } of CHAR_IDS.map((id) => state.characters[id])) {
    if (!tools.includes('carry_basket')) continue;
    tools.splice(tools.indexOf('carry_basket'), 1);
    inventory.push('carry_basket');
  }
  // Dolphins were once the only animals to ride.
  for (const { body } of Object.values(state.agents)) {
    const ride = body.ride as (Riding & { dolphin?: string }) | null | undefined;
    if (ride && !ride.mount) ride.mount = ride.dolphin ?? '';
  }
  if (!isRecord(raw.goals)) adoptOldStory(state);
  state.meta.version = SAVE_VERSION;
  return state;
}

/** Saves from before hearths were remembered: whoever has seen the ground a fire stands on is taken to have been there. */
function recallOldHearths(state: GameState, raw: Json): void {
  const other = isRecord(raw.other) ? raw.other.map : null;
  for (const [map, was] of [[state.map, raw.map], [state.other?.map, other]] as const) if (map && !(isRecord(was) && Array.isArray(was.hearths))) map.hearths = recallHearths(map);
}

/**
 * Clothes as they were saved. An empty layer is a choice, not a gap, so the defaults must not fill it.
 * Older saves keep a yes-or-no `undressed` instead of a state. Any other value is worked out from the clothes.
 */
function hydrateClothes(state: GameState, raw: Json): void {
  const saved = isRecord(raw.agents) ? raw.agents : {};
  for (const [id, { appearance }] of Object.entries(state.agents)) {
    const was = saved[id];
    const layers = isRecord(was) && isRecord(was.appearance) && isRecord(was.appearance.layers) ? was.appearance.layers : {};
    for (const layer of LAYER_IDS) if (layers[layer] === null) appearance.layers[layer] = null;
    const loaded = appearance as Partial<AppearanceRecord> & { undressed?: unknown };
    const under = loaded.undressed === undefined ? loaded.nudity === 'under' : loaded.undressed === true;
    delete loaded.undressed;
    appearance.nudity = under ? 'under' : nudityOf(appearance.layers);
  }
}

export function detectVersion(raw: unknown): number | null {
  if (!isRecord(raw)) return null;
  if (isRecord(raw.meta) && typeof raw.meta.version === 'number') return raw.meta.version;
  return typeof raw.version === 'number' ? raw.version : null;
}

/** Upgrades a parsed save from `fromVersion` to the current shape. Null if it cannot be read. */
export function migrateSave(old: unknown, fromVersion: number): GameState | null {
  if (fromVersion > SAVE_VERSION) return null;
  let current = old;
  for (let version = fromVersion; version < SAVE_VERSION; version += 1) {
    const step = MIGRATIONS[version];
    if (!step) return null;
    current = step(current);
  }
  return hydrate(current);
}

/* --------------------------- Serialisation ------------------------- */

/** The save as text. The live state is not touched. */
export function serialize(state: GameState): string {
  const lover = (id: CharId) => ({ ...state.characters[id], stats: { ...state.characters[id].stats }, personal: { ...state.characters[id].personal } });
  const kept: GameState = { ...state, world: { ...state.world }, characters: { yara: lover('yara'), kaue: lover('kaue') } };
  for (const stat of momentary()) for (const bag of bagsOf(kept, stat)) delete bag[statKey(stat.path)];
  return JSON.stringify(kept);
}

export function deserialize(text: string): GameState | null {
  try {
    const raw: unknown = JSON.parse(text);
    const version = detectVersion(raw);
    return version === null ? null : migrateSave(raw, version);
  } catch {
    return null;
  }
}

/* ------------------------------ Storage ---------------------------- */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStorage(): StorageLike {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  };
}

/** localStorage when the browser allows it, otherwise an in-memory stand-in. */
export function browserStorage(): StorageLike {
  try {
    const storage = window.localStorage;
    storage.setItem(`${SAVE_PREFIX}probe`, '1');
    storage.removeItem(`${SAVE_PREFIX}probe`);
    return storage;
  } catch {
    return memoryStorage();
  }
}

export function saveKey(sessionId: string): string {
  return `${SAVE_PREFIX}${sessionId}`;
}

/** Writes the save under its session id and marks that session as the latest. */
export function saveGame(storage: StorageLike, state: GameState): boolean {
  try {
    storage.setItem(saveKey(state.meta.sessionId), serialize(state));
    storage.setItem(LATEST_KEY, state.meta.sessionId);
    return true;
  } catch {
    return false;
  }
}

/** Loads a session's save, or the latest one when no id is given. */
export function loadGame(storage: StorageLike, sessionId?: string): GameState | null {
  try {
    const id = sessionId ?? storage.getItem(LATEST_KEY);
    const text = id ? storage.getItem(saveKey(id)) : null;
    return text === null ? null : deserialize(text);
  } catch {
    return null;
  }
}

export function clearSave(storage: StorageLike): void {
  try {
    const id = storage.getItem(LATEST_KEY);
    if (id) storage.removeItem(saveKey(id));
    storage.removeItem(LATEST_KEY);
  } catch {
    return;
  }
}
