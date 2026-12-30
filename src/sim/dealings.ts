/* ================================================================== */
/*  Dealing with people as they are: answering or not, trading,        */
/*  favours, and false word and how it comes out.                      */
/*                                                                     */
/*  The rule for false word: it is only ever about where the other     */
/*  lover was seen. Never about the flood, the crossings, or anything  */
/*  the story asks for. The place named can be walked to and back, it  */
/*  is seen through on arrival, and nobody misleads the same lover     */
/*  again once found out.                                              */
/* ================================================================== */

import { findTool, findItem } from '../data/items';
import { LANDMARKS, nearestLandmark } from '../data/places';
import { LOVERS, RESIDENTS } from '../data/residents';
import { DEALINGS } from '../data/temperaments';
import { registerInteraction, type InteractionContext } from './affordances';
import { narrate } from './config';
import { between, handle } from './handling';
import { addJournal, pose, speak, warm } from './interactions';
import { findPath } from './nav';
import { whatFits } from './pack';
import { drawRange } from './rng';
import { bumpStat, flagKey, partnerOf } from './stats';
import { standingHeight } from './state';
import { answerOf, feelingToward, refusalOf, temperamentOf, voiceOf, willTrade } from './temperament';
import { changeHands, judge, listed, readDeal } from './trading';
import { routeStatus } from './water';
import type { AgentState, CharId, GameState, WorldEvent } from './types';

/** Which resident's false word is on the map (their place in RESIDENTS, from 1), and the hour it was given for. */
const FALSE_BY = 'false_by';
const FALSE_AT = 'false_at';

const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const partnerName = (charId: CharId): string => LOVERS[partnerOf(charId)].name;

/* ------------------------------ Turned away ------------------------ */

/** Says no in their own way. They notice who keeps coming back. */
export function refuse(context: InteractionContext, npc: AgentState): void {
  warm(npc, context.actor.id, DEALINGS.persistence);
  pose(context.state, context.actor, 'talk', 2, npc.id);
  pose(context.state, npc, 'foldArms', 4, context.actor.id);
  speak(context, npc, refusalOf(npc), { name: context.actor.name }, 4.5);
}

/** Someone whose false word was found out says so, once, the next time they are spoken to. */
export function ownUp(context: InteractionContext, npc: AgentState): boolean {
  const { state, charId, actor } = context;
  const key = flagKey(charId, `caught_${npc.id}`);
  if (state.flags[key] !== 1) return false;
  state.flags[key] = 2;
  pose(state, actor, 'talk', 3, npc.id);
  pose(state, npc, 'talk', 7, actor.id);
  speak(context, npc, voiceOf(npc.id, 'caught_*', 'no_anyone'), { name: actor.name }, 7);
  return true;
}

/** Where this person last saw the lover that `charId` is looking for. */
const seenBy = (state: GameState, npc: AgentState, charId: CharId): AgentState['sighting'] => (state.other ? npc.sightings?.[partnerOf(charId)] ?? null : npc.sighting);

/* ------------------------- Where was she seen? --------------------- */

/** A place to name instead of the true one: dry, a real walk away, and somewhere the other lover is not. Nearest first. */
export function falsePlace(state: GameState, npc: AgentState, charId: CharId): { x: number; z: number; name: string } | null {
  const [asker, other] = [state.agents[charId].body, state.agents[partnerOf(charId)].body];
  const level = state.world.waterLevel;
  const seen = seenBy(state, npc, charId);
  const places = LANDMARKS.filter((mark) => mark.id !== 'island' && mark.id !== 'river' && level < standingHeight(mark.x, mark.z))
    .filter((mark) => apart(mark, asker) > DEALINGS.falseBy && apart(mark, other) > DEALINGS.falseBy && (!seen || apart(mark, seen) > DEALINGS.falseBy))
    .sort((a, b) => apart(a, asker) - apart(b, asker));
  return places.find((mark) => findPath(npc.body, mark, { level }) !== null) ?? null;
}

/** Puts a sighting into words, the journal and the map. */
function tell(context: InteractionContext, npc: AgentState, lineId: string, at: { x: number; z: number; hours: number }, whenId?: string): void {
  const { state, charId } = context;
  const ago = Math.max(1, Math.round(state.clock.hours - at.hours));
  const vars = { partner: partnerName(charId), where: nearestLandmark(at.x, at.z).name, when: narrate(whenId ?? (ago <= 2 ? 'when_recent' : 'when_earlier'), { ago: String(ago) }), teller: npc.name };
  speak(context, npc, lineId, vars, 6);
  addJournal(state, 'rumor', 'journal_told', vars);
  state.map.rumour = at;
}

/** Answers a question about the other lover, as this person would. */
export function answer(context: InteractionContext, npc: AgentState): void {
  const { state, charId, actor } = context;
  const manner = answerOf(state, npc, charId);
  if (manner === 'guarded') return refuse(context, npc);
  pose(state, actor, 'talk', 3, npc.id);
  pose(state, npc, 'talk', 4.5, actor.id);
  const lineId = voiceOf(npc.id, 'tell_*', 'ask_seen_recent');
  if (manner === 'misleads' && mislead(context, npc, lineId)) return;
  const seen = seenBy(state, npc, charId);
  if (!seen) return speak(context, npc, 'ask_not_seen', { partner: partnerName(charId) }, 5);
  if (manner !== 'muddled') return tell(context, npc, lineId, { x: seen.x, z: seen.z, hours: seen.hours });
  const off = (): number => drawRange(state.meta, -DEALINGS.muddle, DEALINGS.muddle);
  tell(context, npc, lineId, { x: seen.x + off(), z: seen.z + off(), hours: seen.hours }, 'when_unsure');
}

function mislead(context: InteractionContext, npc: AgentState, lineId: string): boolean {
  const { state, charId } = context;
  const who = RESIDENTS.findIndex((person) => person.id === npc.id) + 1;
  const [byKey, atKey] = [flagKey(charId, FALSE_BY), flagKey(charId, FALSE_AT)];
  const told = state.map.rumour;
  // Asked twice, they keep to their story.
  if (told && state.flags[byKey] === who && told.hours === state.flags[atKey]) {
    tell(context, npc, lineId, told);
    return true;
  }
  const place = falsePlace(state, npc, charId);
  if (!place || who === 0) return false;
  const hours = state.clock.hours - 0.75;
  tell(context, npc, lineId, { x: place.x, z: place.z, hours });
  state.flags[byKey] = who;
  state.flags[atKey] = hours;
  return true;
}

/**
 * Call about once a second. A false word comes out when the player stands at the place and nobody is there,
 * when truer word replaces it, or when the other lover is found.
 */
export function stepHearsay(state: GameState, emit: (event: WorldEvent) => void): void {
  const charId = state.playerChar;
  if (!charId || state.phase !== 'playing') return;
  const byKey = flagKey(charId, FALSE_BY);
  const liar = RESIDENTS[(state.flags[byKey] ?? 0) - 1];
  if (!liar) return;
  const [player, other] = [state.agents[charId].body, state.agents[partnerOf(charId)].body];
  const told = state.map.rumour;
  const standing = told !== null && told.hours === state.flags[flagKey(charId, FALSE_AT)];
  const found = apart(player, other) < 12;
  const arrived = standing && apart(player, told) < DEALINGS.seenThrough;
  if (standing && !found && !arrived) return;
  state.flags[byKey] = 0;
  // By luck they came that way after all. Nothing to find out.
  if (standing && apart(told, other) < DEALINGS.falseBy / 2) return;
  if (standing) state.map.rumour = null;
  state.flags[flagKey(charId, `caught_${liar.id}`)] = 1;
  const vars = { teller: liar.name, partner: partnerName(charId) };
  addJournal(state, 'rumor', 'journal_misled', vars);
  emit({ type: 'toast', proseId: 'toast_misled', vars });
}

/* ------------------------------- Trade ----------------------------- */

/** The healer and the port elder have the fever themselves, until it is broken. */
const laidLow = (state: GameState, npcId: string): boolean => (state.flags['story.fever'] ?? 0) > 0 && !state.goals.done.fever && (npcId === 'ubirajara' || npcId === 'yacy');

function sayFevered(context: InteractionContext, npc: AgentState): void {
  pose(context.state, npc, 'idle', 4, context.actor.id);
  pose(context.state, context.actor, 'talk', 2, npc.id);
  speak(context, npc, 'fever_low', {}, 5);
}

function barter(context: InteractionContext): void {
  const { state, charId, actor } = context;
  const npc = context.target.agent;
  if (!npc || npc.kind !== 'resident') return;
  if (laidLow(state, npc.id)) return sayFevered(context, npc);
  if (!willTrade(npc, charId)) return refuse(context, npc);
  const deal = readDeal(context.arg);
  if (!deal) return;
  const verdict = judge(state, charId, npc.id, deal);
  if (verdict === 'full') return context.emit({ type: 'toast', proseId: 'toast_pack_full' });
  if (verdict !== 'fair') {
    pose(state, npc, 'foldArms', 3, actor.id);
    pose(state, actor, 'talk', 2, npc.id);
    return speak(context, npc, 'barter_low', {}, 4);
  }
  changeHands(state, charId, deal);
  for (const { itemId } of deal.get) state.flags[`sold_${npc.id}_${itemId}`] = state.clock.hours + DEALINGS.restockHours;
  warm(npc, actor.id, DEALINGS.tradeWarmth);
  const at = between(actor, npc);
  const [gave, got] = [deal.give[0].itemId, deal.get[0].itemId];
  handle(state, actor, 'exchange', gave, at, { other: got, targetId: npc.id });
  handle(state, npc, 'exchange_back', gave, at, { other: got, targetId: actor.id });
  speak(context, npc, voiceOf(npc.id, 'deal_*', 'deal_anyone'), { name: actor.name }, 4.5);
  context.emit({ type: 'forage', proseId: 'toast_bartered', vars: { gave: listed(deal.give), item: listed(deal.get), giver: npc.name } });
}

/* ------------------------------ Favours ---------------------------- */

/** Which way across is open. Whoever is asked, this is true. */
export function crossingNow(state: GameState): string {
  const level = state.world.waterLevel;
  const [causeway, ford] = ['causeway', 'ford'].map((id) => routeStatus(id, level, 'foot').open);
  if (causeway) return ford ? 'crossing_all' : 'crossing_causeway';
  return ford ? 'crossing_ford' : 'crossing_none';
}

function favour(context: InteractionContext): void {
  const { state, charId, actor } = context;
  const npc = context.target.agent;
  if (!npc || npc.kind !== 'resident') return;
  if (laidLow(state, npc.id)) return sayFevered(context, npc);
  const deed = temperamentOf(npc.id).favour;
  if (feelingToward(npc, charId) < deed.from) return refuse(context, npc);

  const readyKey = flagKey(charId, `favour_${npc.id}`);
  const other = state.agents[partnerOf(charId)];
  const vars: Record<string, string> = { name: actor.name, partner: other.name, where: nearestLandmark(other.body.x, other.body.z).name };
  const attend = (lineId: string): void => {
    pose(state, actor, 'talk', 2, npc.id);
    pose(state, npc, 'gesture', 4, actor.id);
    speak(context, npc, lineId, vars, 5.5);
  };
  if ((state.flags[readyKey] ?? 0) > state.clock.hours) return attend('favour_wait');
  if ('track' in deed && apart(actor.body, other.body) < 40) return attend('favour_beside');

  const { tools, inventory } = state.characters[charId];
  const tool = 'tool' in deed && !tools.includes(deed.tool) ? findTool(deed.tool) : undefined;
  const item = findItem('item' in deed ? deed.item : 'tool' in deed ? deed.otherwise : '');
  if (!tool && item && whatFits(state, charId, [item.id]).length === 0) return context.emit({ type: 'toast', proseId: 'toast_pack_full' });

  state.flags[readyKey] = state.clock.hours + deed.hours;
  attend(voiceOf(npc.id, 'favour_*', 'favour_anyone'));
  if (tool) {
    tools.push(tool.id);
    context.emit({ type: 'tool', targetId: tool.id, proseId: 'toast_tool', vars: { tool: tool.name, use: tool.use } });
  } else if (item) {
    inventory.push(item.id);
    context.emit({ type: 'forage', proseId: 'toast_given', vars: { giver: npc.name, item: item.name } });
  } else if ('endurance' in deed) {
    bumpStat(state, charId, 'endurance', deed.endurance);
    context.emit({ type: 'stat', proseId: 'toast_tended' });
  } else if ('crossings' in deed) {
    const proseId = crossingNow(state);
    addJournal(state, 'note', proseId);
    context.emit({ type: 'toast', proseId });
  } else if ('track' in deed) {
    state.map.rumour = { x: other.body.x, z: other.body.z, hours: state.clock.hours };
    addJournal(state, 'rumor', 'journal_told', { ...vars, teller: npc.name, when: narrate('when_recent') });
  }
}

export function registerDealings(): void {
  registerInteraction('barter', barter);
  registerInteraction('favour', favour);
}
