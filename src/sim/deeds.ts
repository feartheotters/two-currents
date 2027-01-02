/* ================================================================== */
/*  What has been done so far, and how far along that puts a step.     */
/*  Both the chapters of the story and the roads to the seven goals    */
/*  are made of the same kinds of goal, and are measured here.         */
/* ================================================================== */

import { GIFT_GROUPS, type Goal, type Step } from '../data/chapters';
import { GOALS, WONDERS } from '../data/goals';
import { findItem, findTool } from '../data/items';
import { ISLAND, LANDMARKS } from '../data/places';
import { RESIDENTS } from '../data/residents';
import { CLOCK } from '../data/rules';
import { CARVINGS } from '../data/uses';
import { findObject } from './layout';
import { distanceTo } from './mover';
import { flagKey, partnerOf } from './stats';
import { floodPeakHours } from './water';
import type { AgentState, CharId, GameState, WorldEvent } from './types';

/* ----------------------------- Remembering ------------------------- */

/** Marks something as done just now, for a step that asks for it. */
export function stamp(state: GameState, name: string): void {
  state.flags[`stamp.${name}`] = state.clock.hours;
}

/** Remembers who was given what, and at what hour, for the steps that ask for it. */
export function noteGift(state: GameState, itemId: string, npcId: string): void {
  const names = [itemId, ...Object.keys(GIFT_GROUPS).filter((group) => GIFT_GROUPS[group].includes(itemId))];
  for (const name of names) for (const who of [npcId, 'anyone']) state.flags[`gave.${name}.${who}`] = state.clock.hours;
}

/** The actions some road counts. Nothing else is remembered. */
const COUNTED: ReadonlySet<string> = new Set(GOALS.flatMap(({ routes }) => routes.flatMap(({ steps }) => steps.flatMap(({ goals }) => goals.flatMap((goal) => ('did' in goal ? goal.did : []))))));

/** Remembers an action once it has run. `did` is whether it came to anything: the actor's hands were set moving. */
export function noteDid(state: GameState, charId: CharId, affordanceId: string, targetId: string, events: readonly WorldEvent[], did: boolean): void {
  if (did && COUNTED.has(affordanceId)) {
    const key = flagKey(charId, `did_${affordanceId}`);
    state.flags[key] = (state.flags[key] ?? 0) + 1;
    state.flags[flagKey(charId, `at_${affordanceId}`)] = state.clock.hours;
  }
  if (affordanceId === 'chat' && events.some(({ type, agentId }) => type === 'social' && agentId === targetId)) state.flags[flagKey(charId, `talked_${targetId}`)] = state.clock.hours;
  if (affordanceId === 'barter' && events.some(({ proseId }) => proseId === 'toast_bartered')) state.flags[flagKey(charId, `traded_${targetId}`)] = 1;
}

/* ------------------------------ Measuring -------------------------- */

const sunrises = (hours: number): number => Math.floor((hours - CLOCK.sunrise) / 24);

export function onIsland(agent: AgentState): boolean {
  return agent.body.mode === 'foot' && distanceTo(agent, ISLAND.x, ISLAND.z) < ISLAND.arriveRadius;
}

/** Whether something has been given: ever, or only since the step or the given hour if the goal asks for that. */
function given(state: GameState, goal: Extract<Goal, { gave: readonly string[] }>, what: string, since: number): boolean {
  const at = state.flags[`gave.${what.replace('>', '.')}`] ?? 0;
  const from = goal.fresh ? since : goal.after ? state.flags[goal.after] ?? Infinity : 0;
  return at > 0 && at >= from;
}

function countSigns(state: GameState, charId: CharId, which: 'read' | 'left' | 'answered'): number {
  const author = which === 'read' ? partnerOf(charId) : charId;
  return state.clues.filter((clue) => clue.author === author && (which === 'left' || clue.discovered)).length;
}

const has = (state: GameState, charId: CharId, name: string): boolean => (state.flags[flagKey(charId, name)] ?? 0) > 0;
const knotsIn = (state: GameState): number => GOALS.filter(({ id }) => state.goals.done[id]).length;

/** How far along a goal is: what is had, and what is wanted. `since` is when its step began. */
function measure(state: GameState, charId: CharId, goal: Goal, since: number): [number, number] {
  const player = state.agents[charId];
  const { inventory, tools } = state.characters[charId];
  const upTo = (have: number, want: number): [number, number] => [Math.min(have, want), want];
  const yes = (met: boolean): [number, number] => [met ? 1 : 0, 1];
  if ('carry' in goal) return upTo(inventory.filter((id) => goal.carry.includes(id)).length, goal.count);
  if ('flag' in goal) return upTo(state.flags[goal.flag] ?? 0, goal.min);
  if ('gave' in goal) return [goal.gave.filter((what) => given(state, goal, what, since)).length, goal.gave.length];
  if ('at' in goal) return yes(onIsland(player));
  if ('fed' in goal) return yes((state.flags[`fed_${goal.fed}`] ?? 0) > state.clock.hours);
  if ('stamp' in goal) return yes((state.flags[`stamp.${goal.stamp}`] ?? -1) >= since);
  if ('dawn' in goal) return yes(sunrises(state.clock.hours) > sunrises(since));
  if ('resting' in goal) return yes(player.task.kind === 'rest' && player.task.targetId === goal.resting);
  if ('waterBelow' in goal) return yes(state.clock.hours > floodPeakHours() && state.world.waterLevel < goal.waterBelow);
  if ('knots' in goal) return upTo(knotsIn(state), goal.knots);
  if ('signs' in goal) return upTo(countSigns(state, charId, goal.signs), goal.count);
  if ('friends' in goal) return upTo(RESIDENTS.filter(({ id, settlement }) => (goal.friends === 'any' || settlement === goal.friends) && (state.agents[id]?.relationships[charId] ?? 0) >= goal.feeling).length, goal.count);
  if ('feels' in goal) return yes((state.agents[goal.feels]?.relationships[charId] ?? 0) >= goal.min);
  if ('did' in goal) {
    if (goal.fresh) return yes(goal.did.some((id) => (state.flags[flagKey(charId, `at_${id}`)] ?? -1) >= since));
    return upTo(goal.did.reduce((sum, id) => sum + (state.flags[flagKey(charId, `did_${id}`)] ?? 0), 0), goal.count);
  }
  if ('talked' in goal) return [goal.talked.filter((id) => (state.flags[flagKey(charId, `talked_${id}`)] ?? -1) >= (goal.fresh ? since : 0)).length, goal.talked.length];
  if ('traded' in goal) return upTo(RESIDENTS.filter(({ id, settlement }) => settlement === goal.traded && has(state, charId, `traded_${id}`)).length, goal.count);
  if ('caught' in goal) return upTo(state.flags[`caught_${charId}`] ?? 0, goal.caught);
  if ('tools' in goal) return [goal.tools.filter((id) => tools.includes(id)).length, goal.tools.length];
  if ('anyTool' in goal) return yes(goal.anyTool.some((id) => tools.includes(id)));
  if ('carvings' in goal) return upTo(CARVINGS.filter((id) => has(state, charId, `read_${id}`)).length, goal.carvings);
  return upTo(WONDERS.filter((id) => (state.flags[`wonder_${id}`] ?? 0) > 0).length, goal.wonders);
}

/** With two players, whoever of them is further along counts. */
function best(state: GameState, charId: CharId, goal: Goal, since: number): [number, number] {
  const mine = measure(state, charId, goal, since);
  const theirs = state.other ? measure(state, partnerOf(charId), goal, since) : mine;
  return theirs[0] > mine[0] ? theirs : mine;
}

export function goalMet(state: GameState, charId: CharId, goal: Goal, since: number): boolean {
  const [have, want] = best(state, charId, goal, since);
  return have >= want;
}

export function stepMet(state: GameState, charId: CharId, step: Step, since: number): boolean {
  return step.goals.every((goal) => goalMet(state, charId, goal, since));
}

/** "Palm fibre 2/3 · Firewood 1/3", for the goals that count something. */
export function progressOf(state: GameState, charId: CharId, step: Step, since: number): string {
  return step.goals
    .map((goal) => {
      const [have, want] = best(state, charId, goal, since);
      if ('carry' in goal) return `${goal.label ?? findItem(goal.carry[0])?.name ?? ''} ${have}/${want}`.trim();
      if ('tools' in goal) return goal.tools.map((id) => `${findTool(id)?.name ?? id} ${state.characters[charId].tools.includes(id) ? '✓' : '–'}`).join(' · ');
      return 'flag' in goal || want > 1 ? `${have}/${want}` : '';
    })
    .filter((part) => part !== '')
    .join(' · ');
}

/* ------------------------------ Where to go ------------------------ */

export interface Place {
  x: number;
  z: number;
  /** Who or what is there, for the screen. */
  name: string;
}

function placeOf(state: GameState, id: string): Place | null {
  const agent = state.agents[id];
  if (agent) return { x: agent.body.x, z: agent.body.z, name: agent.name };
  const object = findObject(id);
  if (object) return { x: object.x, z: object.z, name: object.label };
  const place = LANDMARKS.find((mark) => mark.id === id);
  return place ? { x: place.x, z: place.z, name: capital(place.name.replace(/^the /, '')) } : null;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The places a step names. Someone who has had everything they were to be given is no longer somewhere to go. */
export function marksOf(state: GameState, step: Step, ids: readonly string[], since: number): Place[] {
  const gifts = step.goals.flatMap((goal) => ('gave' in goal ? goal.gave.map((what) => ({ what, done: given(state, goal, what, since) })) : []));
  const waiting = (id: string): boolean => {
    const theirs = gifts.filter(({ what }) => what.endsWith(`>${id}`));
    return theirs.length === 0 || theirs.some(({ done }) => !done);
  };
  return ids.filter(waiting).map((id) => placeOf(state, id)).filter((at): at is Place => at !== null);
}
