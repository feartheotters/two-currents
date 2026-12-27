/* ================================================================== */
/*  Reads data/temperaments.ts against the state: how someone feels    */
/*  about a lover, whether they will talk, trade or tell the truth,    */
/*  and what they would give for a thing. Changes nothing.             */
/*                                                                     */
/*  What is remembered sits in `state.flags`, so the save is the same: */
/*    <lover>.caught_<npc>     their false word has been found out     */
/*    <lover>.favour_<npc>     hours when they will do another favour  */
/*    sold_<npc>_<item>        hours when they have that item again    */
/* ================================================================== */

import { getProse } from '../data/prose';
import { findItem, type ItemDefinition } from '../data/items';
import { DEALINGS, PLAIN_FOLK, REGARD, TEMPERAMENTS, type Honesty, type Temperament } from '../data/temperaments';
import { flagKey } from './stats';
import type { AgentState, CharId, GameState } from './types';

export function temperamentOf(id: string): Temperament {
  return TEMPERAMENTS[id] ?? PLAIN_FOLK;
}

export function feelingToward(npc: AgentState, charId: CharId): number {
  return npc.relationships[charId] ?? 0;
}

/** A resident's own line, or the one anybody would say. */
export function voiceOf(npcId: string, own: string, anyone: string): string {
  return getProse(own.replace('*', npcId)) ? own.replace('*', npcId) : anyone;
}

export function greetingOf(npc: AgentState, charId: CharId): string {
  return feelingToward(npc, charId) >= 10 ? voiceOf(npc.id, 'greet_*_warm', 'greet_warm_1') : voiceOf(npc.id, 'greet_*_cool', 'greet_cool_1');
}

export function refusalOf(npc: AgentState): string {
  return voiceOf(npc.id, 'no_*', 'no_anyone');
}

/** Kindness counts for more with some people than with others. Harm counts the same with everyone. */
export function felt(npc: AgentState, amount: number): number {
  return amount > 0 ? amount * temperamentOf(npc.id).warms : amount;
}

/* ------------------------------ Answers ---------------------------- */

export function isCaught(state: GameState, charId: CharId, npcId: string): boolean {
  return (state.flags[flagKey(charId, `caught_${npcId}`)] ?? 0) > 0;
}

/**
 * How this person will answer this lover right now. Trust brings the truth out of anyone.
 * So does being found out, and so does the flood's end: nobody misleads once the story after it has begun.
 */
export function answerOf(state: GameState, npc: AgentState, charId: CharId): Honesty {
  const { honesty, trusts } = temperamentOf(npc.id);
  if (feelingToward(npc, charId) >= trusts) return 'plain';
  if (honesty === 'misleads' && (state.story || isCaught(state, charId, npc.id))) return 'plain';
  return honesty;
}

/* ------------------------------- Trade ----------------------------- */

const prized = (npcId: string, item: ItemDefinition): boolean => temperamentOf(npcId).likes.includes(item.id);

/** What a gift of this is worth to them. */
export function giftWorth(npcId: string, item: ItemDefinition): { worth: number; prized: boolean } {
  const loved = prized(npcId, item);
  return { worth: item.gift * (loved ? DEALINGS.prized : 1), prized: loved };
}

export function willTrade(npc: AgentState, charId: CharId): boolean {
  return npc.kind === 'resident' && feelingToward(npc, charId) >= temperamentOf(npc.id).trade.from;
}

/** What they have on them to trade right now. */
export function waresOf(state: GameState, npcId: string): ItemDefinition[] {
  return temperamentOf(npcId)
    .trade.goods.filter((id) => (state.flags[`sold_${npcId}_${id}`] ?? 0) <= state.clock.hours)
    .map(findItem)
    .filter((item) => item !== undefined);
}

/** The best thing they would hand over for this, or null if it is not worth any of what they have. */
export function offerFor(state: GameState, npcId: string, item: ItemDefinition): ItemDefinition | null {
  const purse = giftWorth(npcId, item).worth * temperamentOf(npcId).trade.rate;
  const fair = waresOf(state, npcId).filter((ware) => ware.id !== item.id && ware.gift <= purse);
  return fair.reduce<ItemDefinition | null>((best, ware) => (!best || ware.gift > best.gift ? ware : best), null);
}

/* ----------------------------- On screen --------------------------- */

/** "Healer · patient, honest to a fault · civil". The middle part has to be learned by talking. */
export function introduce(state: GameState, npc: AgentState): string {
  const charId = state.playerChar;
  if (!charId || npc.kind !== 'resident') return npc.role;
  const met = (state.flags[flagKey(charId, `chats_${npc.id}`)] ?? 0) > 0;
  const feeling = feelingToward(npc, charId);
  const regard = REGARD.find((row) => feeling >= row.from)?.label ?? '';
  return [npc.role, met ? temperamentOf(npc.id).nature : '', regard].filter((part) => part !== '').join(' · ');
}
