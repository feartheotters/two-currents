/* ================================================================== */
/*  Affordances: what can be done to a target. Which affordances a     */
/*  target offers is data (data/affordances.ts): object types plus a   */
/*  small rule vocabulary. What an affordance does is an interaction   */
/*  handler, registered by id.                                         */
/* ================================================================== */

import { isSnake } from '../data/snakes';
import { SOAKED } from '../data/afloat';
import { CHAPTERS } from '../data/chapters';
import { ARMS_REACH } from '../data/handling';
import { RULES } from '../data/rules';
import { findItem } from '../data/items';
import { ANIMALS, WILD_ANIMALS } from '../data/species';
import { beastOf, TREATS, type Beast } from '../data/wildlife';
import { QUARRY, type Quarry } from '../data/weapons';
import { driftOf, pileHeight } from './afloat';
import { holdsTo, treeObject } from './climb';
import { isPerched, nextPerch, perchFor } from './perching';
import { rockTarget } from './rockClimb';
import { hangsOn } from './swing';
import { vineAt, vineObject } from './vines';
import { canPlaceClue, unreadClueAt } from './clues';
import { canHold, carriesPeople, holdsOn, nameFor, stageOf, trustOf } from './bonds';
import { canBeFought, inFight } from './fighters';
import { isLit } from './fires';
import { tapirBelow } from './herd';
import { findObject } from './layout';
import { padIndex, padObject, padUnder } from './pads';
import { floorBetween } from './floors';
import { standingHeight } from './state';
import { maxOf } from './stats';
import { introduce, willTrade } from './temperament';
import { canFloat } from './water';
import type { AgentState, AnimalRecord, CharId, GameState, ObjectType, WorldEvent } from './types';

/* ------------------------------ Targets ---------------------------- */

export interface Target {
  id: string;
  type: ObjectType;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  z: number;
  standX: number;
  standZ: number;
  agent: AgentState | null;
}

/** From what a pile lies on to where a hand takes hold of it. */
export const PILE_LIFT = 0.08;

/** Looks up anything targetable: a resident, the companion, or a world object. */
export function describeTarget(state: GameState, id: string, heightAt: (x: number, z: number) => number): Target | null {
  const agent = state.agents[id];
  if (agent) {
    return { id, type: 'npc', label: agent.name, sublabel: introduce(state, agent), x: agent.body.x, y: agent.body.y + 1.5, z: agent.body.z, standX: agent.body.x, standZ: agent.body.z, agent };
  }
  const animal = state.combat.animals[id];
  if (animal && animal.mode !== 'gone') {
    const kind = animal.species as Quarry;
    const knows = carriesPeople(kind) && animal.mode !== 'down' ? stageOf(trustOf(state, id, state.playerChar)) : '';
    return { id, type: 'animal', label: nameFor(state, id, state.playerChar) ?? [...ANIMALS, ...WILD_ANIMALS].find((entry) => entry.species === kind)?.name ?? kind, sublabel: animal.mode === 'stalk' ? (isSnake(animal.species) ? 'It has seen you' : 'Hunting you') : knows, x: animal.x, y: animal.y + (QUARRY[kind]?.middle ?? 0), z: animal.z, standX: animal.x, standZ: animal.z, agent: null };
  }
  const pad = padObject(id, state.world.waterLevel);
  if (pad) return { id, type: pad.type, label: pad.label, sublabel: '', x: pad.x, y: state.world.waterLevel + pad.lift, z: pad.z, standX: pad.standX, standZ: pad.standZ, agent: null };
  const pile = state.dropped[id];
  const dropped = pile && findItem(pile.item);
  if (dropped) {
    const { x, z, count } = pile;
    return { id, type: 'dropped', label: dropped.name, sublabel: count > 1 ? `× ${count}` : '', x, y: pileHeight(pile.item, heightAt(x, z), state.world.waterLevel) + PILE_LIFT, z, standX: x, standZ: z, agent: null };
  }
  const blaze = state.blazes[id];
  if (blaze) return { id, type: 'blaze', label: 'Small fire', sublabel: '', x: blaze.x, y: heightAt(blaze.x, blaze.z) + 0.3, z: blaze.z, standX: blaze.x, standZ: blaze.z, agent: null };
  const rock = rockTarget(id);
  if (rock) return { id, type: 'rock', label: 'Rock', sublabel: '', ...rock, agent: null };
  const object = findObject(id) ?? treeObject(id) ?? vineObject(id);
  if (!object) return null;
  const canoe = state.canoes[id];
  const drift = driftOf(id, state.world.waterLevel) ?? { x: 0, y: 0, z: 0 };
  const x = canoe ? canoe.x : object.x + drift.x;
  const z = canoe ? canoe.z : object.z + drift.z;
  const baseY = canoe ? Math.max(state.world.waterLevel, heightAt(x, z)) : heightAt(object.x, object.z) + drift.y;
  return { id, type: object.type, label: object.label, sublabel: '', x, y: baseY + object.lift, z, standX: canoe ? x : object.standX + drift.x, standZ: canoe ? z : object.standZ + drift.z, agent: null };
}

/* ----------------------------- Rule data --------------------------- */

/** Conditions an affordance can ask for. Every field present must hold. */
export interface AffordanceRule {
  /** The actor carries at least one item. */
  anyItem?: boolean;
  /** 'free': the actor has no sign here yet. 'unread': the partner's unread sign is here. */
  clue?: 'free' | 'unread';
  /** Whether the actor is in a canoe. */
  aboard?: boolean;
  /** Whether the target stands clear of the water, or in no more than wets the feet. */
  dry?: boolean;
  /** Whether the fire is burning. Says nothing about things that are not fires. */
  lit?: boolean;
  /** Whether the actor has a torch alight. */
  torch?: boolean;
  /** The canoe has enough water under it. */
  afloat?: boolean;
  /** Target NPC's feeling toward the actor is at least this. */
  relationshipMin?: number;
  /** Whether the target is a resident who will trade with the actor, or one who will not yet. */
  trades?: boolean;
  /** The target is a resident, not the other lover. */
  resident?: boolean;
  /** Actor's endurance is below its maximum, or they carry a dish that would raise a bar. */
  tired?: boolean;
  /** The actor has, or does not yet have, this tool. */
  hasTool?: string;
  lacksTool?: string;
  /** Only this lover knows how. */
  lover?: CharId;
  /** The actor carries this item. */
  hasItem?: string;
  /** A flag named `<this>_<target id>` is set, or is not. For things that are part-way through something. */
  targetFlag?: string;
  noTargetFlag?: string;
  /** Whether the actor has a line in the water at this target. */
  fishingHere?: boolean;
  /** The story is, or is not, waiting on this step (data/chapters.ts). */
  story?: string;
  notStory?: string;
  /** A counter in `state.flags` is at least, or at most, this. */
  flagMin?: readonly [string, number];
  flagMax?: readonly [string, number];
  /** The actor has a weapon out and this can be fought. */
  fightable?: boolean;
  /** An animal that has been brought down. */
  fallen?: boolean;
  /** The actor has lost health. */
  hurt?: boolean;
  /** Whether the actor is up this very tree, or on the rock. */
  climbing?: boolean;
  /** Up this tree: a bough is near enough to sit on, or they sit on one and there is another. */
  perch?: 'free' | 'another';
  /** Whether the actor is on this very vine. */
  hanging?: boolean;
  /** Whether the actor is on this very lily pad. */
  onPad?: boolean;
  /** What kind of animal it is, and what it is doing. Left alone, it is calm. */
  beast?: readonly Beast[];
  doing?: ReadonlyArray<AnimalRecord['mode']>;
  /** The actor carries something it would eat. */
  treat?: keyof typeof TREATS;
  /** Whether the actor is on this very animal. If not, it has to be one they could get on. */
  riding?: boolean;
  /** There is, or is not, a tapir under them that they could leap onto. While there is, one press does it. */
  leap?: boolean;
  /** The actor knows a hearth other than this one. */
  otherHearth?: boolean;
}

export interface AffordanceDef {
  id: string;
  label: string;
  /** One or two characters drawn on the wheel. */
  glyph: string;
  targets: ObjectType[];
  rule?: AffordanceRule;
  /** Id of the interaction handler to run on arrival. */
  interaction: string;
  /** Asks the wheel for a second pick: 'item' lists the pack, 'meaning' lists sign meanings, 'deal' opens the trade sheet, 'hearth' the map with the hearths they know. */
  ask?: 'item' | 'meaning' | 'deal' | 'hearth';
  /** How close the actor must stand. Defaults to the global interact range. */
  range?: number;
  /** It is done with the hands, so the actor walks right up to it first. */
  close?: boolean;
  /** There is no time to choose: the Act key does it at once, whatever else there is. */
  urgent?: boolean;
  /** It is done from where the actor stands, across water or up into a tree. */
  afar?: boolean;
}

/* ----------------------------- Registries -------------------------- */

const AFFORDANCES = new Map<string, AffordanceDef>();

export function registerAffordance(definition: AffordanceDef): void {
  AFFORDANCES.set(definition.id, definition);
}

export function getAffordance(id: string): AffordanceDef | undefined {
  return AFFORDANCES.get(id);
}

export function listAffordances(): AffordanceDef[] {
  return [...AFFORDANCES.values()];
}

export interface InteractionContext {
  state: GameState;
  actor: AgentState;
  /** The lover doing it. Interactions are only run for the two lovers. */
  charId: CharId;
  target: Target;
  /** The second pick from the wheel, if the affordance asked for one. */
  arg: string | null;
  emit(event: WorldEvent): void;
}

export type InteractionHandler = (context: InteractionContext) => void;

const INTERACTIONS = new Map<string, InteractionHandler>();

export function registerInteraction(id: string, handler: InteractionHandler): void {
  INTERACTIONS.set(id, handler);
}

export function getInteraction(id: string): InteractionHandler | undefined {
  return INTERACTIONS.get(id);
}

/* ---------------------------- Availability ------------------------- */

/** 'chapter.index' for a step id, so a rule can ask whether the story is waiting on it. */
function storyStepKey(stepId: string): string {
  for (const chapter of CHAPTERS) {
    const index = chapter.steps.findIndex((step) => step.id === stepId);
    if (index >= 0) return `${chapter.id}.${index}`;
  }
  return 'none';
}

function rulePasses(state: GameState, actor: AgentState, charId: CharId, target: Target, rule?: AffordanceRule): boolean {
  if (!rule) return true;
  const record = state.characters[charId];
  if (rule.lover && rule.lover !== charId) return false;
  if (rule.anyItem && record.inventory.length === 0) return false;
  if (rule.clue === 'free' && !canPlaceClue(state, charId, target.id)) return false;
  if (rule.clue === 'unread' && !unreadClueAt(state, charId, target.id)) return false;
  if (rule.aboard !== undefined && (actor.body.canoeId === target.id) !== rule.aboard) return false;
  if (rule.afloat && !canFloat(target.x, target.z, state.world.waterLevel)) return false;
  if (rule.dry !== undefined && state.world.waterLevel - standingHeight(target.x, target.z) < SOAKED !== rule.dry) return false;
  if (rule.lit !== undefined && (target.type === 'hearth' || target.type === 'blaze') && isLit(state, target) !== rule.lit) return false;
  if (rule.torch !== undefined && (record.torch.until !== null) !== rule.torch) return false;
  if (rule.relationshipMin !== undefined && (target.agent?.relationships[actor.id] ?? 0) < rule.relationshipMin) return false;
  if ((rule.resident || rule.trades !== undefined) && target.agent?.kind !== 'resident') return false;
  if (rule.trades !== undefined && target.agent && willTrade(target.agent, charId) !== rule.trades) return false;
  if (rule.tired && record.stats.endurance >= maxOf(state, charId, 'endurance') && !record.inventory.some((id) => findItem(id)?.lifts)) return false;
  if (rule.hasTool && !record.tools.includes(rule.hasTool)) return false;
  if (rule.lacksTool && record.tools.includes(rule.lacksTool)) return false;
  if (rule.hasItem && !record.inventory.includes(rule.hasItem)) return false;
  if (rule.targetFlag && (state.flags[`${rule.targetFlag}_${target.id}`] ?? 0) <= 0) return false;
  if (rule.noTargetFlag && (state.flags[`${rule.noTargetFlag}_${target.id}`] ?? 0) > 0) return false;
  const step = state.story ? `${state.story.chapter}.${state.story.step}` : '';
  if (rule.story && step !== storyStepKey(rule.story)) return false;
  if (rule.notStory && step === storyStepKey(rule.notStory)) return false;
  if (rule.flagMin && (state.flags[rule.flagMin[0]] ?? 0) < rule.flagMin[1]) return false;
  if (rule.flagMax && (state.flags[rule.flagMax[0]] ?? 0) > rule.flagMax[1]) return false;
  if (rule.fightable && (!state.combat.wielding[actor.id] || !canBeFought(state, target.id))) return false;
  if (rule.fallen && state.combat.animals[target.id]?.mode !== 'down') return false;
  if (rule.beast) {
    const animal = state.combat.animals[target.id];
    // One that can be ridden is asked about by `riding`, whatever it is doing.
    if (!animal || !rule.beast.includes(beastOf(animal.species, target.id)) || (rule.riding === undefined && !(rule.doing ?? ['calm']).includes(animal.mode))) return false;
  }
  if (rule.treat && !TREATS[rule.treat].some((id) => record.inventory.includes(id))) return false;
  if (rule.hurt && record.stats.health >= maxOf(state, charId, 'health')) return false;
  if (rule.climbing !== undefined && holdsTo(actor.body, target) !== rule.climbing) return false;
  if (rule.perch === 'free' && (actor.body.climb?.perch || !perchFor(actor.body))) return false;
  if (rule.perch === 'another' && (!isPerched(actor.body) || nextPerch(actor.body) === null)) return false;
  if (rule.hanging !== undefined && (hangsOn(actor.body, target.id) !== rule.hanging || (!rule.hanging && (vineAt(target.id)?.y ?? 0) - 4.8 < state.world.waterLevel))) return false;
  if (rule.onPad !== undefined && (actor.body.mode === 'canoe' || Boolean(actor.body.haul) || (padUnder(actor.body, state.world.waterLevel)?.index === padIndex(target.id)) !== rule.onPad)) return false;
  if (rule.riding !== undefined && !(rule.riding ? holdsOn(actor, target.id) : canHold(state, actor, target.id))) return false;
  if (rule.leap !== undefined && rule.leap !== (tapirBelow(state, actor) !== null)) return false;
  if (rule.otherHearth && !state.map.hearths.some((id) => id !== target.id)) return false;
  if (rule.fishingHere !== undefined && (state.fishing?.charId === charId && state.fishing.spotId === target.id) !== rule.fishingHere) return false;
  return true;
}

/** Whether the boards of a pier or a stilt house lie between the actor and the target. */
export function isCutOff(state: GameState, actor: AgentState, target: Target): boolean {
  // Whoever is on an animal can always get off it.
  if (target.type === 'self' || holdsOn(actor, target.id)) return false;
  // A canoe lies on the water, whatever is built over it.
  const y = target.agent ? target.agent.body.y : target.type === 'canoe' ? state.world.waterLevel : target.y;
  return floorBetween(actor.body, { x: target.x, y, z: target.z }, target.agent !== null);
}

/** The affordances valid right now for one actor on one target, in registration order. */
export function affordancesFor(state: GameState, actor: AgentState, target: Target): AffordanceDef[] {
  if (isCutOff(state, actor, target)) return [];
  const charId = actor.charId;
  if (!charId) return [];
  // Both hands are busy holding on.
  if (actor.body.mode === 'ride' && target.type !== 'self') return listAffordances().filter(({ rule }) => rule?.riding && rulePasses(state, actor, charId, target, rule));
  // Nobody chats in the middle of a fight, or flat on their back.
  const fighting = target.agent !== null && inFight(state, target.id);
  // The other lover, played by someone: a wave or a gift. They have their own words.
  if (target.agent?.kind === 'player' && target.agent !== actor) return listAffordances().filter(({ id, rule }) => (id === 'greet' || id === 'give') && rulePasses(state, actor, charId, target, rule));
  return listAffordances().filter((entry) => (!fighting || entry.id === 'attack') && entry.targets.includes(target.type) && rulePasses(state, actor, charId, target, entry.rule));
}

/** The actor as a target, for things done from the pack: eating, drinking, making camp. */
export const SELF = 'self';

export function selfTarget(actor: AgentState): Target {
  const { x, y, z } = actor.body;
  return { id: SELF, type: 'self', label: actor.name, sublabel: '', x, y, z, standX: x, standZ: z, agent: null };
}

export function reachOf(affordance: AffordanceDef): number {
  return affordance.range ?? (affordance.close ? ARMS_REACH : RULES.interactRange);
}
