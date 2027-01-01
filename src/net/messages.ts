/* ================================================================== */
/*  What the two players' games say to each other. Everything that     */
/*  comes in from outside is checked here before the game touches it.  */
/* ================================================================== */

import { WORLD_HALF } from '../data/planet';
import { LAYER_IDS, type InputIntent, type LayerId, type WorldEvent } from '../sim/types';
import type { Sighting } from '../sim/combat';
import { LONGEST_DEAL } from '../sim/trading';
import type { Op } from './patch';

declare const __BUILD__: string | undefined;
/** Which version of the game this is. Two different ones cannot share a world. */
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

export type Order =
  | { do: 'pin'; at: { x: number; z: number } | null }
  | { do: 'wear'; layer: LayerId; garment: string | null }
  | { do: 'undress'; on: boolean }
  | { do: 'goOn' }
  | { do: 'follow'; road: string };

export type FromGuest =
  | { k: 'hello'; build: string; token: string }
  /** `m`: move x, y, look yaw, pitch, and 1 jump + 2 sprint + 4 down. The rest of the intent goes in `act`. */
  | { k: 'i'; s: number; m: [number, number, number, number, number]; attend?: string }
  | { k: 'act'; s: number; m: [number, number, number, number, number]; attend?: string; act: Partial<InputIntent> }
  | { k: 'animals'; seen: Sighting[] }
  | { k: 'busy'; on: boolean }
  | { k: 'seen'; sceneId: string; choices: string[] }
  | { k: 'order'; order: Order }
  | { k: 'bye' };

export type Refusal = 'version' | 'full';

export type FromHost =
  | { k: 'refuse'; why: Refusal }
  /** The whole world as the guest has it, as a save. `names` are the numbers people and animals go by in snapshots. */
  | { k: 'full'; state: string; fresh: boolean; names: Record<string, number> }
  | { k: 'patch'; ops: Op[]; names?: Record<string, number> }
  | { k: 'events'; events: WorldEvent[] }
  /** The host's world is standing still, or going again. */
  | { k: 'hold'; on: boolean }
  | { k: 'bye' };

/* ------------------------------ Checking --------------------------- */

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const number = (value: unknown, limit: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(limit, Math.max(-limit, value)) : 0);
const word = (value: unknown, most: number): string | null => (typeof value === 'string' && value.length > 0 && value.length <= most ? value : null);
const name = (value: unknown): string | null => word(value, 80);

function parse(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) && typeof value.k === 'string' ? value : null;
  } catch {
    return null;
  }
}

const spot = (value: unknown): { x: number; z: number } | null => (isRecord(value) ? { x: number(value.x, WORLD_HALF), z: number(value.z, WORLD_HALF) } : null);

/** An intent rebuilt field by field from what was sent. */
export function readIntent(raw: Json): InputIntent {
  const m = Array.isArray(raw.m) ? raw.m : [];
  let [x, y] = [number(m[0], 1), number(m[1], 1)];
  const length = Math.hypot(x, y);
  if (length > 1) [x, y] = [x / length, y / length];
  const held = number(m[4], 7);
  const intent: InputIntent = { move: { x, y }, look: { yaw: number(m[2], 1e4), pitch: number(m[3], 4) }, jump: (held & 1) > 0, sprint: (held & 2) > 0, sink: (held & 4) > 0, interact: false, focus: null, affordance: null, attend: name(raw.attend) };
  if (!isRecord(raw.act)) return intent;
  const { act } = raw;
  const [targetId, affordanceId] = isRecord(act.affordance) ? [name(act.affordance.targetId), name(act.affordance.affordanceId)] : [null, null];
  if (targetId && affordanceId) intent.affordance = { targetId, affordanceId, arg: word((act.affordance as Json).arg, LONGEST_DEAL) ?? undefined };
  intent.interact = act.interact === true;
  intent.focus = name(act.focus);
  intent.travel = spot(act.travel);
  intent.attack = act.attack === true;
  intent.agree = act.agree === true;
  intent.whistle = act.whistle === true;
  if (act.wield === null || name(act.wield)) intent.wield = name(act.wield);
  return intent;
}

function readOrder(raw: unknown): Order | null {
  if (!isRecord(raw)) return null;
  if (raw.do === 'pin') return { do: 'pin', at: spot(raw.at) };
  if (raw.do === 'undress') return { do: 'undress', on: raw.on === true };
  if (raw.do === 'goOn') return { do: 'goOn' };
  if (raw.do === 'follow') return { do: 'follow', road: name(raw.road) ?? '' };
  const layer = LAYER_IDS.find((id) => id === raw.layer);
  return raw.do === 'wear' && layer ? { do: 'wear', layer, garment: name(raw.garment) } : null;
}

const SPECIES: ReadonlyArray<Sighting['species']> = ['jaguar', 'caiman', 'otter', 'boto', 'howler', 'macaw', 'morpho', 'tapir', 'eagle', 'boa', 'anaconda', 'viper', 'coral'];

function readAnimals(raw: unknown): Sighting[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 32).flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const id = name(entry.id);
    const species = SPECIES.find((known) => known === entry.species);
    return id && species && !(id in Object.prototype) ? [{ id, species, x: number(entry.x, WORLD_HALF), y: number(entry.y, 400), z: number(entry.z, WORLD_HALF), yaw: number(entry.yaw, 1e4) }] : [];
  });
}

/** What a guest sent, or null if it makes no sense. */
export type Asked = Exclude<FromGuest, { k: 'i' | 'act' }> | { k: 'intent'; seq: number; acts: boolean; intent: InputIntent };

export function readFromGuest(text: string): Asked | null {
  const raw = parse(text);
  if (!raw) return null;
  switch (raw.k) {
    case 'hello':
      return { k: 'hello', build: name(raw.build) ?? '', token: name(raw.token) ?? '' };
    case 'i':
    case 'act':
      return { k: 'intent', seq: number(raw.s, 4e9), acts: raw.k === 'act', intent: readIntent(raw) };
    case 'animals':
      return { k: 'animals', seen: readAnimals(raw.seen) };
    case 'busy':
      return { k: 'busy', on: raw.on === true };
    case 'seen':
      return { k: 'seen', sceneId: name(raw.sceneId) ?? '', choices: Array.isArray(raw.choices) ? raw.choices.slice(0, 50).flatMap((id) => name(id) ?? []) : [] };
    case 'order': {
      const order = readOrder(raw.order);
      return order && { k: 'order', order };
    }
    case 'bye':
      return { k: 'bye' };
    default:
      return null;
  }
}

/** The host's word is taken for the world itself. Only its outline is checked. */
export function readFromHost(text: string): FromHost | null {
  const raw = parse(text);
  if (!raw) return null;
  const fits: Record<string, boolean> = {
    refuse: raw.why === 'version' || raw.why === 'full',
    full: typeof raw.state === 'string' && isRecord(raw.names),
    patch: Array.isArray(raw.ops),
    events: Array.isArray(raw.events),
    hold: typeof raw.on === 'boolean',
    bye: true,
  };
  return Object.hasOwn(fits, raw.k as string) && fits[raw.k as string] ? (raw as unknown as FromHost) : null;
}
