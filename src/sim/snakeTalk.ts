/* ================================================================== */
/*  What snakes know. Whoever stands still near one and listens may be */
/*  told something, and everything they say is true: where a thing     */
/*  lies hidden, who does not speak the truth, when the river will     */
/*  crest. Often they say nothing. Each secret is told once.           */
/* ================================================================== */

import { apart, wrap } from '../data/planet';
import { FEVER_AFTER_HOURS } from '../data/goals';
import { findItem } from '../data/items';
import { LANDMARKS, nearestLandmark } from '../data/places';
import { LOVERS, RESIDENTS } from '../data/residents';
import { BOA, CACHE, isSnake, LISTEN, MOTHER, type SnakeKind } from '../data/snakes';
import { TEMPERAMENTS } from '../data/temperaments';
import { FLYWAYS } from '../data/wildlife';
import { registerInteraction, type InteractionContext } from './affordances';
import { horizontalSpeed } from './controller';
import { layDown } from './drops';
import { addJournal } from './interactions';
import { buildingAt, getLayout } from './layout';
import { findPath, nearestPassable, pathLength } from './nav';
import { asPlayer } from './players';
import { draw } from './rng';
import { calmDown } from './snakes';
import { idleTask, standingHeight } from './state';
import { bumpStat, flagKey, partnerOf } from './stats';
import { isCaught } from './temperament';
import type { AgentState, AnimalRecord, CharId, GameState } from './types';
import { settlementAt } from './useObjects';
import { floodPeakHours } from './water';
import { headingTo } from './waterways';
import { become, compass, resting, tell } from './wildlife';
import { emit, type World } from './world';

interface Secret {
  proseId: string;
  vars: Record<string, string>;
}
type Teller = (state: GameState, charId: CharId, listener: AgentState) => Secret | null;

/** True the first time only. What a snake has said it does not say again. */
function once(state: GameState, what: string): boolean {
  const key = `snake.told_${what}`;
  if ((state.flags[key] ?? 0) > 0) return false;
  state.flags[key] = 1;
  return true;
}

/** Any one of them, in an order that is not always the same. */
function shuffled<T>(state: GameState, all: readonly T[]): T[] {
  return all.map((one) => ({ one, at: draw(state.meta) })).sort((a, b) => a.at - b.at).map(({ one }) => one);
}

const nameOf = (npc: string): string => RESIDENTS.find(({ id }) => id === npc)?.name ?? npc;

/** Marks a place on the listener's bark map, if they have one with no mark of their own on it. */
function mark(state: GameState, charId: CharId, { x, z }: { x: number; z: number }): boolean {
  if (!state.characters[charId].tools.includes('bark_map') || state.map.pin) return false;
  state.map.pin = { x, z };
  return true;
}

/** Something lies hidden a short walk off, and from now on it does. */
const cache: Teller = (state, charId, { body }) => {
  const level = state.world.waterLevel;
  for (let i = 0; i < 14; i += 1) {
    const [turn, far] = [draw(state.meta) * Math.PI * 2, CACHE.least + 6 + draw(state.meta) * (CACHE.most - CACHE.least - 12)];
    const at = nearestPassable(wrap(body.x + Math.sin(turn) * far), wrap(body.z + Math.cos(turn) * far), level, 'foot', 4);
    if (!at || standingHeight(at.x, at.z) < level + 0.6 || buildingAt(at.x, at.z) || settlementAt(at.x, at.z) || getLayout().colliders.clearance(at.x, at.z) < 0.3) continue;
    const off = apart(at, body);
    if (off < CACHE.least || off > CACHE.most) continue;
    const way = findPath(body, at, { level, maxExpand: 20000 });
    if (!way || pathLength(way) > CACHE.most * 2) continue;
    const item = CACHE.things[Math.floor(draw(state.meta) * CACHE.things.length)];
    layDown(state, item, 1, at);
    const pinned = mark(state, charId, at);
    return { proseId: pinned ? 'snake_cache_pin' : 'snake_cache', vars: { item: findItem(item)?.name ?? item, way: compass(body, at), far: String(Math.round(off / 5) * 5) } };
  }
  return null;
};

/** Whoever does not speak the truth is found out, so that from now on they answer plainly. */
const liar: Teller = (state, charId) => {
  if (state.story) return null;
  const npc = shuffled(state, Object.keys(TEMPERAMENTS).filter((id) => TEMPERAMENTS[id].honesty === 'misleads' && state.agents[id] && !isCaught(state, charId, id)))[0];
  if (!npc) return null;
  state.flags[flagKey(charId, `caught_${npc}`)] = 1;
  return { proseId: 'snake_liar', vars: { who: nameOf(npc) } };
};

const likes: Teller = (state, charId) => {
  for (const npc of shuffled(state, Object.keys(TEMPERAMENTS).filter((id) => TEMPERAMENTS[id].likes.length > 0 && state.agents[id]))) {
    if (!once(state, `likes_${charId}_${npc}`)) continue;
    const things = TEMPERAMENTS[npc].likes.slice(0, 2).map((id) => (findItem(id)?.name ?? id).toLowerCase());
    return { proseId: 'snake_likes', vars: { who: nameOf(npc), things: things.join(' and ') } };
  }
  return null;
};

const clockOf = (hours: number): string => `${Math.floor(hours % 24)}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}`;

const river: Teller = (state, charId) => {
  const left = floodPeakHours() - state.clock.hours;
  if (left < 2 || !once(state, `river_${charId}`)) return null;
  return { proseId: 'snake_river', vars: { day: String(Math.floor(floodPeakHours() / 24) + 1), hour: clockOf(floodPeakHours()), left: String(Math.round(left)) } };
};

const place: Teller = (state, charId, { body }) => {
  const unseen = FLYWAYS.filter(({ id }) => (state.flags[`found_${id}`] ?? 0) <= 0).sort((a, b) => apart(a, body) - apart(b, body))[0];
  if (!unseen || !once(state, `place_${charId}_${unseen.id}`)) return null;
  return { proseId: mark(state, charId, unseen) ? 'snake_place_pin' : 'snake_place', vars: { way: compass(body, unseen), where: LANDMARKS.find(({ id }) => id === unseen.id)?.name ?? '' } };
};

const heart: Teller = (state, charId) => {
  if (state.story || state.other) return null;
  const partner = partnerOf(charId);
  const { body } = state.agents[partner];
  state.map.rumour = { x: body.x, z: body.z, hours: state.clock.hours };
  bumpStat(state, charId, 'personal.warmth', 1);
  return { proseId: 'snake_heart', vars: { partner: LOVERS[partner].name, where: nearestLandmark(body.x, body.z).name } };
};

const fever: Teller = (state, charId) => {
  if (state.clock.hours > floodPeakHours() + FEVER_AFTER_HOURS || !once(state, `fever_${charId}`)) return null;
  return { proseId: 'snake_fever', vars: {} };
};

/** When there is nothing left to tell, there is still what snakes say of themselves. */
const lore = (state: GameState): Secret => ({ proseId: `snake_lore_${1 + Math.floor(draw(state.meta) * 3)}`, vars: {} });

/** What each kind knows about: it hears what goes on where it lives. */
const KNOWS: Record<SnakeKind, readonly Teller[]> = {
  boa: [liar, likes, place],
  anaconda: [river, place, likes],
  viper: [fever, cache],
  coral: [cache, heart, likes],
};

/** Where the people came from. Whoever has heard it is known to every snake. */
function mother(world: World, charId: CharId): Secret {
  const { state } = world;
  state.flags['snake.mother'] = 1;
  bumpStat(state, charId, 'trailResonance', 3);
  bumpStat(state, charId, 'endurance', 99);
  return { proseId: 'snake_mother', vars: {} };
}

function knownTo(kind: SnakeKind, state: GameState, charId: CharId, listener: AgentState): Secret {
  for (const teller of shuffled(state, KNOWS[kind])) {
    const secret = teller(state, charId, listener);
    if (secret) return secret;
  }
  return lore(state);
}

function answer(world: World, id: string, snake: AnimalRecord, listener: AgentState): void {
  const { state } = world;
  const { charId } = listener;
  if (!charId || !isSnake(snake.species)) return;
  const kind = snake.species;
  const first = id === MOTHER.id && (state.flags['snake.mother'] ?? 0) <= 0;
  const speaks = first || (state.flags['snake.mother'] ?? 0) > 0 || draw(state.meta) < LISTEN.tells[kind];
  state.flags[`snake.quiet_${id}`] = state.clock.hours + (speaks ? LISTEN.rests : LISTEN.sulks);
  // Time enough to walk away from it.
  calmDown(state, id, snake, 1);
  if (!speaks) return tell(world, listener, `snake_silent_${kind}`);
  asPlayer(world, listener.id, () => {
    const secret = first ? mother(world, charId) : knownTo(kind, state, charId, listener);
    state.flags['snake.secrets'] = (state.flags['snake.secrets'] ?? 0) + 1;
    addJournal(state, 'event', secret.proseId, secret.vars);
    emit(world, { type: 'surprise', targetId: 'snake', ...secret, for: charId });
  });
}

/** One that is being listened to. It wants them still. */
export function stepTalk(world: World, id: string, snake: AnimalRecord, listener: AgentState | undefined): void {
  const { state } = world;
  const kind = snake.species as SnakeKind;
  if (!listener || apart(listener.body, snake) > LISTEN.range[kind] + 1.5) return calmDown(state, id, snake, 0);
  if (state.clock.seconds - snake.since > 0.6 && horizontalSpeed(listener.body) > LISTEN.still && listener.body.mode === 'foot') {
    tell(world, listener, 'snake_moved');
    return calmDown(state, id, snake, 0);
  }
  if (state.clock.seconds > snake.nextBite) answer(world, id, snake, listener);
}

function listen({ state, actor, charId, target, emit: say }: InteractionContext): void {
  const snake = state.combat.animals[target.id];
  if (!snake || !isSnake(snake.species) || !['calm', 'stalk'].includes(snake.mode)) return;
  if ((state.flags['snake.feud'] ?? 0) > state.clock.hours) return say({ type: 'toast', proseId: 'snake_feud' });
  if ((state.flags[`snake.quiet_${target.id}`] ?? 0) > state.clock.hours) return say({ type: 'toast', proseId: 'snake_done' });
  // Nobody listens long with a boa straight above them.
  if (snake.species === 'boa' && actor.body.mode === 'foot' && !resting(state, target.id) && apart(actor.body, snake) < BOA.under) return say({ type: 'toast', proseId: 'snake_too_near' });
  if (snake.species === 'viper' && apart(actor.body, snake) < 1.5) return say({ type: 'toast', proseId: 'snake_too_near' });
  become(state, snake, 'speak', charId, LISTEN.takes);
  Object.assign(snake, { biteAt: -99 });
  if (actor.body.mode === 'foot') {
    Object.assign(actor.body, { vx: 0, vz: 0, yaw: headingTo(actor.body, snake) });
    actor.task = { ...idleTask(actor.body.x, actor.body.z), kind: 'wait', anim: 'idle', until: state.clock.seconds + LISTEN.takes };
  }
  say({ type: 'fight', sound: { voice: 'snake_whisper', x: snake.x, y: snake.y, z: snake.z } });
  say({ type: 'toast', proseId: 'snake_listening' });
}

export function registerSnakes(): void {
  registerInteraction('listen_snake', listen);
  // Someone who is held cannot do anything else, so world.ts takes whatever they press for this.
  registerInteraction('break_free', () => undefined);
}
