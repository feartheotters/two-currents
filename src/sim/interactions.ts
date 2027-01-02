/* ================================================================== */
/*  Built-in interaction handlers: what each affordance does when the  */
/*  actor arrives. New behaviour is added with registerInteraction();  */
/*  nothing here is wired to a specific target.                        */
/* ================================================================== */

import { clueProseIdFor, clueSceneIdFor } from '../data/clues';
import { findItem } from '../data/items';
import { BLUFF, PORT } from '../data/places';
import { LOVERS } from '../data/residents';
import { CLOCK, MOTOR, RULES } from '../data/rules';
import { DEALINGS } from '../data/temperaments';
import { registerInteraction, selfTarget, type InteractionContext } from './affordances';
import { getIn, makeForShore } from './boating';
import { takeHold, trunkAt } from './climb';
import { goToPerch, leavePerch, nextPerch, perchFor } from './perching';
import { placeClue, unreadClueAt } from './clues';
import { createEnv } from './env';
import { inFruit } from './forage';
import { findBuilding, findObject } from './layout';
import { between, handAt, handle } from './handling';
import { clamp, distance } from './math';
import { MAP_TOOL } from './mapping';
import { clearPath, followPoints, walkTo } from './mover';
import { whatFits, wouldSpill } from './pack';
import { padIndex, padOf, padTop, padUnder, startHaul } from './pads';
import { bedTaken, lieDown } from './repose';
import { nourish, wouldHelp } from './meals';
import { bumpStat, flagKey, markTaken, partnerOf } from './stats';
import { answer, ownUp, refuse } from './dealings';
import { noteGift } from './deeds';
import { holdRockAt } from './rockClimb';
import { jumpForVine } from './swing';
import { vineAt } from './vines';
import { idleTask, standingHeight } from './state';
import { felt, feelingToward, giftWorth, greetingOf, temperamentOf } from './temperament';
import { routeStatus } from './water';
import type { AgentState, AnimKey, ClueMeaning, GameState, Settlement } from './types';

/* ----------------------------- Helpers ----------------------------- */

export function addJournal(state: GameState, kind: 'note' | 'sign' | 'rumor' | 'event', proseId: string, vars: Record<string, string> = {}): void {
  const own = state.other?.acting && state.playerChar ? { for: state.playerChar } : {};
  state.journal.push({ id: state.meta.journalSeq, hours: state.clock.hours, kind, proseId, vars, ...own });
  state.meta.journalSeq += 1;
}

export function pose(state: GameState, agent: AgentState, anim: AnimKey, seconds: number, targetId: string | null = null): void {
  agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'wait', anim, until: state.clock.seconds + seconds, targetId };
}

export function speak(context: InteractionContext, speaker: AgentState, proseId: string, vars: Record<string, string> = {}, seconds = 5): void {
  speaker.speech = { proseId, vars, until: context.state.clock.seconds + seconds };
  context.emit({ type: 'speech', agentId: speaker.id, proseId, vars });
}

/** Moves a feeling. How far depends on who is feeling it. */
export function warm(npc: AgentState, towardId: string, amount: number): void {
  npc.relationships[towardId] = clamp((npc.relationships[towardId] ?? 0) + felt(npc, amount), -100, 100);
}

export function once(state: GameState, key: string): boolean {
  if ((state.flags[key] ?? 0) > 0) return false;
  state.flags[key] = 1;
  return true;
}

export function homeOf(context: InteractionContext): Settlement {
  return LOVERS[context.charId].settlement;
}

/** Which town's ground a point is on, if any. */
export function townAt(x: number, z: number): Settlement | null {
  if (distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.flatRadius + 12) return 'ita_mirim';
  if (distance(x, z, PORT.x, PORT.z) < 75 || distance(x, z, PORT.bayX, PORT.bayZ) < 55) return 'igapo_acu';
  return null;
}

/** True when someone in that town thinks well enough of the actor to vouch for them. */
export function welcomeIn(context: Pick<InteractionContext, 'state' | 'actor'>, town: Settlement): boolean {
  // A town that has opened its gate keeps it open.
  if (context.state.goals.done[town === 'ita_mirim' ? 'bluff' : 'port']) return true;
  return Object.values(context.state.agents).some((agent) => agent.kind === 'resident' && agent.settlement === town && (agent.relationships[context.actor.id] ?? 0) >= 45);
}

/* ------------------------------ Social ----------------------------- */

/** The other lover, when someone is playing them: a wave they are told of, and that is all. What they say to each other they leave in signs. */
function wave(context: InteractionContext, partner: AgentState): void {
  bumpStat(context.state, context.charId, 'personal.warmth', once(context.state, flagKey(context.charId, 'met_on_trail')) ? 1 : 0);
  pose(context.state, context.actor, 'gesture', 1.8, partner.id);
  context.emit({ type: 'social', agentId: partner.id, for: partner.charId ?? undefined, proseId: 'toast_partner_waves', vars: { who: context.actor.name } });
}

/** From one person's hand to another's. Whoever is on their way somewhere is not stopped for it. */
export function passTo(state: GameState, from: AgentState, to: AgentState, itemId: string): void {
  const at = between(from, to);
  handle(state, from, 'give', itemId, at, { targetId: to.id });
  if (to.kind !== 'player' || to.task.kind === 'idle' || (to.task.kind === 'wait' && state.clock.seconds >= to.task.until)) handle(state, to, 'receive', itemId, at, { targetId: from.id, hold: to.kind === 'player' ? 0 : 3 });
}

/** What one player gives the other goes from pack to pack. */
function handOver(context: InteractionContext, partner: AgentState): void {
  const { state, actor, charId } = context;
  const pack = state.characters[charId].inventory;
  const item = findItem(context.arg ?? pack[0] ?? '');
  if (!item || !partner.charId || !pack.includes(item.id)) return;
  const vars = { who: actor.name, partner: partner.name, item: item.name };
  if (whatFits(state, partner.charId, [item.id]).length === 0) return context.emit({ type: 'toast', proseId: 'toast_partner_full', vars });
  if (wouldSpill(state, charId, [item.id])) return context.emit({ type: 'toast', proseId: 'toast_holds_things', vars });
  pack.splice(pack.indexOf(item.id), 1);
  state.characters[partner.charId].inventory.push(item.id);
  passTo(state, actor, partner, item.id);
  context.emit({ type: 'forage', proseId: 'toast_partner_given', vars });
  context.emit({ type: 'forage', for: partner.charId, proseId: 'toast_partner_gave', vars });
}

function greet(context: InteractionContext): void {
  const npc = context.target.agent;
  if (!npc) return;
  if (npc.kind === 'player') return wave(context, npc);
  if (npc.kind === 'companion') return meetCompanion(context, npc);
  if (ownUp(context, npc)) return;
  const lineId = greetingOf(npc, context.charId);
  if (once(context.state, flagKey(context.charId, `greeted_${npc.id}_${Math.floor(context.state.clock.hours / 6)}`))) warm(npc, context.actor.id, 3);
  pose(context.state, context.actor, 'gesture', 1.8, npc.id);
  pose(context.state, npc, 'gesture', 2.4, context.actor.id);
  speak(context, npc, lineId, { name: context.actor.name }, 3.5);
}

function meetCompanion(context: InteractionContext, companion: AgentState): void {
  bumpStat(context.state, context.charId, 'personal.warmth', once(context.state, flagKey(context.charId, 'met_on_trail')) ? 1 : 0);
  pose(context.state, context.actor, 'talk', 3, companion.id);
  speak(context, companion, 'companion_on_trail', { name: context.actor.name }, 5);
}

function chat(context: InteractionContext): void {
  const npc = context.target.agent;
  if (!npc) return;
  if (npc.kind === 'companion') return meetCompanion(context, npc);
  if (ownUp(context, npc)) return;
  const feeling = feelingToward(npc, context.charId);
  if (feeling < temperamentOf(npc.id).talks) return refuse(context, npc);
  const key = flagKey(context.charId, `chats_${npc.id}`);
  const count = context.state.flags[key] ?? 0;
  // The third thing they have to say is for people they trust.
  const lines = feeling >= DEALINGS.confides ? 3 : 2;
  context.state.flags[key] = count + 1;
  warm(npc, context.actor.id, 5);
  npc.needs.social = clamp(npc.needs.social + 0.3, 0, 1);
  pose(context.state, context.actor, 'talk', RULES.chatSeconds, npc.id);
  pose(context.state, npc, 'talk', RULES.chatSeconds, context.actor.id);
  speak(context, npc, `chat_${npc.id}_${(count % lines) + 1}`, { name: context.actor.name, partner: LOVERS[partnerOf(context.charId)].name }, RULES.chatSeconds);
  context.emit({ type: 'social', agentId: npc.id, value: npc.relationships[context.actor.id] });
}

/** Asks after the other lover. Whether the answer is true depends on who is asked, and how they feel about it. */
function ask(context: InteractionContext): void {
  const npc = context.target.agent;
  if (!npc) return;
  if (npc.kind === 'companion') return meetCompanion(context, npc);
  if (ownUp(context, npc)) return;
  answer(context, npc);
}

/** A gift. The first gift to each person in the other town raises communityTrust. */
function give(context: InteractionContext): void {
  const npc = context.target.agent;
  if (npc?.kind === 'player') return handOver(context, npc);
  const record = context.state.characters[context.charId];
  const item = findItem(context.arg ?? record.inventory[0] ?? '');
  if (!npc || !item || !record.inventory.includes(item.id)) return;
  if (wouldSpill(context.state, context.charId, [item.id])) return context.emit({ type: 'toast', proseId: 'toast_holds_things', vars: { item: item.name } });
  record.inventory.splice(record.inventory.indexOf(item.id), 1);
  noteGift(context.state, item.id, npc.id);
  const { worth, prized } = giftWorth(npc.id, item);
  warm(npc, context.actor.id, worth);
  if (item.food > 0) npc.needs.hunger = clamp(npc.needs.hunger + 0.5, 0, 1);
  const acrossTheWater = npc.kind === 'resident' && npc.settlement !== homeOf(context);
  if (acrossTheWater && once(context.state, flagKey(context.charId, `gift_${npc.id}`))) {
    bumpStat(context.state, context.charId, 'communityTrust', 1);
    context.emit({ type: 'stat', proseId: 'toast_trust_up' });
  }
  passTo(context.state, context.actor, npc, item.id);
  speak(context, npc, prized ? 'give_loved' : item.food > 0 ? 'give_thanks_food' : 'give_thanks_gift', { name: context.actor.name, item: item.name }, 4.5);
}

/* ------------------------------- Signs ----------------------------- */

/** Where a new sign goes: on the near side of the post, a little above or below the other lover's. As in the view of it. */
function onPost({ charId, target }: InteractionContext): { x: number; y: number; z: number } {
  const [dx, dz] = [target.standX - target.x, target.standZ - target.z];
  const far = Math.hypot(dx, dz) || 1;
  return { x: target.x + (dx / far) * 0.19, y: target.y + (charId === 'yara' ? 0.16 : -0.16), z: target.z + (dz / far) * 0.19 };
}

function leaveClue(context: InteractionContext): void {
  const meaning = (context.arg ?? LOVERS[context.charId].routeMeaning) as ClueMeaning;
  const clue = placeClue(context.state, context.charId, context.target.id, meaning);
  if (!clue) return;
  handle(context.state, context.actor, 'put', clue.type, onPost(context), { targetId: context.target.id });
  context.emit({ type: 'clue_placed', agentId: context.actor.id, targetId: context.target.id, proseId: 'toast_clue_left' });
}

/** Finding a sign logs it and opens its reading scene. The scene's choice does the scoring. */
function readSign(context: InteractionContext): void {
  const clue = unreadClueAt(context.state, context.charId, context.target.id);
  if (!clue) return;
  clue.discovered = true;
  addJournal(context.state, 'sign', clueProseIdFor(clue.type, clue.meaning));
  handle(context.state, context.actor, 'touch', null, handAt(context.target, context.actor), { targetId: context.target.id });
  context.emit({ type: 'scene', sceneId: clueSceneIdFor(clue.type, clue.meaning), targetId: context.target.id });
}

/* ---------------------------- Rest and food ------------------------ */

function letTimeRun({ state, charId, actor, target }: InteractionContext): void {
  state.flags[flagKey(charId, 'resting')] = 1;
  state.clock.speed = CLOCK.restSpeed;
  actor.body.x = target.standX;
  actor.body.z = target.standZ;
}

/** Lies down: on the bed, or on the ground beside whatever else it is. */
function rest(context: InteractionContext): void {
  const { state, actor, target } = context;
  if (bedTaken(state, target.id, actor)) return context.emit({ type: 'toast', proseId: 'toast_bed_taken' });
  letTimeRun(context);
  lieDown(state, actor, 'rest', 1e12, target.id);
  context.emit({ type: 'rest', proseId: 'toast_resting' });
}

/** Sits: on the seat, or cross-legged on the ground when there is none. */
function sit(context: InteractionContext): void {
  const { state, actor, target } = context;
  if (actor.body.mode !== 'foot' || (!padUnder(actor.body, state.world.waterLevel) && state.world.waterLevel - standingHeight(target.standX, target.standZ) > 0.05)) return context.emit({ type: 'toast', proseId: 'toast_sit_wet' });
  letTimeRun(context);
  actor.task = { ...idleTask(actor.body.x, actor.body.z), kind: 'rest', anim: 'sit', until: 1e12, targetId: target.id };
  context.emit({ type: 'rest', proseId: 'toast_sitting' });
}

function eat(context: InteractionContext): void {
  const record = context.state.characters[context.charId];
  const wanted = findItem(context.arg ?? '');
  const item = wanted && wanted.food > 0 && record.inventory.includes(wanted.id) ? wanted : record.inventory.map(findItem).find((entry) => entry && entry.food > 0);
  if (!item) {
    context.emit({ type: 'toast', proseId: 'toast_nothing_to_eat' });
    return;
  }
  if (!wouldHelp(context.state, context.charId, item)) return context.emit({ type: 'toast', proseId: 'toast_not_hungry' });
  record.inventory.splice(record.inventory.indexOf(item.id), 1);
  const told = nourish(context.state, context.charId, item);
  handle(context.state, context.actor, 'eat', item.id, context.target, { targetId: context.target.id });
  context.emit({ type: 'forage', ...told });
}

/** Foraging in the other town's orchard without a friend there costs trust, once per town. */
function forage(context: InteractionContext): void {
  const { state, charId, target } = context;
  const record = state.characters[charId];
  const item = findItem(findObjectTag(target.id));
  const readyKey = `forage_ready_${target.id}`;
  if (!item) return;
  if (!inFruit(state, target.id)) return context.emit({ type: 'toast', proseId: target.type === 'cacao' ? 'toast_pods_gone' : 'toast_picked_clean' });
  if (whatFits(state, charId, [item.id]).length === 0) return context.emit({ type: 'toast', proseId: 'toast_pack_full' });
  record.inventory.push(item.id);
  state.flags[readyKey] = state.clock.hours + (target.type === 'cacao' ? RULES.forage.podsHours : RULES.forage.hours);
  handle(state, context.actor, 'take', item.id, handAt(target, context.actor), { targetId: target.id });
  context.emit({ type: 'forage', proseId: 'toast_foraged', vars: { item: item.name } });
  const town = townAt(target.x, target.z);
  if (town && town !== homeOf(context) && !welcomeIn(context, town) && once(state, flagKey(charId, `trespass_${town}`))) {
    bumpStat(state, charId, 'communityTrust', -1);
    context.emit({ type: 'stat', proseId: 'toast_trespass' });
  }
}

/** The layout's tag for an object: the item a plant yields, or the building a door belongs to. */
function findObjectTag(objectId: string): string {
  return findObject(objectId)?.tag ?? '';
}

/* ------------------------------ Moving ----------------------------- */

function enter(context: InteractionContext): void {
  const building = findBuilding(findObjectTag(context.target.id));
  if (building) walkTo(context.actor, building.x, building.z, context.state.world.waterLevel);
}

/** Taking a port canoe as an outsider, with no friend at the port, costs trust once. */
function board(context: InteractionContext): void {
  const { state, actor, target } = context;
  const canoe = state.canoes[target.id];
  if (!canoe || canoe.riderId) return;
  canoe.riderId = actor.id;
  clearPath(actor);
  getIn(state, actor.body, target.id);
  context.emit({ type: 'canoe', proseId: 'toast_boarded' });
  const fromPort = townAt(canoe.x, canoe.z) === 'igapo_acu';
  if (fromPort && homeOf(context) !== 'igapo_acu' && !welcomeIn(context, 'igapo_acu') && once(state, flagKey(context.charId, 'took_canoe'))) {
    bumpStat(state, context.charId, 'communityTrust', -1);
    context.emit({ type: 'stat', proseId: 'toast_took_canoe' });
  }
}

/** The paddler brings the boat in and steps out by themselves. The world says so when they are ashore. */
function land(context: InteractionContext): void {
  const { state, actor } = context;
  clearPath(actor);
  if (!makeForShore(state, actor.body)) context.emit({ type: 'toast', proseId: 'toast_no_shore' });
}

/** The flood marker reports which crossings are still open. */
function readFlood(context: InteractionContext): void {
  const level = context.state.world.waterLevel;
  const causeway = routeStatus('causeway', level, 'foot');
  const proseId = !causeway.submerged ? 'flood_marks_dry' : causeway.open ? 'flood_marks_wading' : 'flood_marks_cut';
  handle(context.state, context.actor, 'touch', null, handAt(context.target, context.actor), { targetId: context.target.id });
  addJournal(context.state, 'event', proseId);
  context.emit({ type: 'toast', proseId });
}

/* ---------------------------- Registration ------------------------- */

/** The map hangs by the door of each town, for whoever sets out first. */
function takeMap(context: InteractionContext): void {
  const { tools } = context.state.characters[context.charId];
  if (tools.includes(MAP_TOOL)) return;
  tools.push(MAP_TOOL);
  markTaken(context.state, context.target.id);
  handle(context.state, context.actor, 'take', MAP_TOOL, context.target, { targetId: context.target.id });
  addJournal(context.state, 'note', 'journal_map_found');
  context.emit({ type: 'tool', targetId: MAP_TOOL, proseId: 'toast_map_found' });
}

export function registerBuiltInInteractions(): void {
  registerInteraction('greet', greet);
  registerInteraction('chat', chat);
  registerInteraction('ask', ask);
  registerInteraction('give', give);
  registerInteraction('leave_clue', leaveClue);
  registerInteraction('read_sign', readSign);
  registerInteraction('rest', rest);
  registerInteraction('sit', sit);
  registerInteraction('eat', eat);
  registerInteraction('forage', forage);
  registerInteraction('climb', ({ actor, target, state, emit }) => {
    if (actor.body.mode === 'canoe') return;
    const rock = target.type === 'rock';
    const trunk = rock ? null : trunkAt(target.x, target.z);
    if (trunk) takeHold(actor.body, trunk);
    else if (!rock || !holdRockAt(actor.body, target)) return;
    actor.task = idleTask(actor.body.x, actor.body.z);
    if (once(state, rock ? 'world.climbed_rock' : 'world.climbed')) emit({ type: 'climb', proseId: rock ? 'hint_rock' : 'hint_climb' });
  });
  registerInteraction('perch', ({ actor, state, emit }) => {
    const room = perchFor(actor.body);
    if (!room) return;
    goToPerch(actor.body, room);
    if (once(state, 'world.perched')) emit({ type: 'climb', proseId: 'hint_perch' });
  });
  registerInteraction('next_perch', ({ actor }) => leavePerch(actor.body, nextPerch(actor.body)));
  registerInteraction('climb_down', ({ actor }) => {
    if (actor.body.climb?.perch) return leavePerch(actor.body, 'down');
    if (actor.body.climb) actor.body.climb.sliding = true;
  });
  registerInteraction('swing', ({ actor, target, state, emit }) => {
    const vine = vineAt(target.id);
    if (!vine || (actor.body.mode !== 'foot' && actor.body.mode !== 'swim')) return;
    if (!jumpForVine(actor.body, vine, createEnv(state))) return;
    actor.task = idleTask(actor.body.x, actor.body.z);
    if (once(state, 'world.swung')) emit({ type: 'climb', proseId: 'hint_swing' });
  });
  registerInteraction('slide_down', ({ actor }) => {
    if (actor.body.swing) Object.assign(actor.body.swing, { sliding: true, goal: null });
  });
  registerInteraction('climb_pad', ({ actor, target, state }) => {
    const pad = padOf(padIndex(target.id), state.world.waterLevel);
    if (!pad || actor.body.mode === 'canoe' || actor.body.mode === 'climb' || actor.body.mode === 'swing' || actor.body.mode === 'ride') return;
    actor.task = idleTask(actor.body.x, actor.body.z);
    // From water shallow enough to step up out of, they have only to walk on.
    if (padTop(state.world.waterLevel) <= actor.body.y + MOTOR.stepUp) followPoints(actor, [pad]);
    else startHaul(actor.body, pad);
  });
  // Where they are on it, not in the middle.
  registerInteraction('sit_pad', (context) => sit({ ...context, target: selfTarget(context.actor) }));
  registerInteraction('enter', enter);
  registerInteraction('board', board);
  registerInteraction('land', land);
  registerInteraction('read_flood', readFlood);
  registerInteraction('take_map', takeMap);
}
