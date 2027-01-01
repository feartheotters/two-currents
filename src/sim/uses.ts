/* ================================================================== */
/*  What household things, and the things of the river and forest,     */
/*  do when used. One small handler each, registered by id. Which      */
/*  thing offers which is data: data/uses.ts and data/affordances.ts.  */
/* ================================================================== */

import { CARRIED } from '../data/weapons';
import { findDish, type Dish } from '../data/dishes';
import { findItem, findTool, ITEMS } from '../data/items';
import { ingredientsFor, nourish, wouldHelp } from './meals';
import { LOVERS } from '../data/residents';
import type { HandlingId } from '../data/handling';
import { SKILLS, type CraftStep } from '../data/skills';
import { BASKET_YIELD, CARVINGS, USES } from '../data/uses';
import { getInteraction, registerInteraction, type InteractionContext, type InteractionHandler } from './affordances';
import { cast, strike } from './fishing';
import { isLit } from './fires';
import { handAt, handle } from './handling';
import { addJournal, homeOf, once, welcomeIn } from './interactions';
import { findObject } from './layout';
import { packLimit, whatFits } from './pack';
import { pick } from './rng';
import { bumpStat, flagKey, partnerOf } from './stats';
import { stamp } from './story';
import { groundHeight } from './terrain';
import { changeHands, judge, listed, readDeal } from './trading';
import type { GameState } from './types';
import { distance } from './math';

/* ----------------------------- Helpers ----------------------------- */

const nameOf = (itemId: string): string => findItem(itemId)?.name ?? itemId;
const say = (context: InteractionContext, proseId: string, vars: Record<string, string> = {}): void => context.emit({ type: 'toast', proseId, vars });
const need = (context: InteractionContext, what: string): void => say(context, 'toast_need', { what });

/** The actor's hands on the thing they are using. */
function doing(context: InteractionContext, move: HandlingId, thing: string | null, other: string | null = null): void {
  handle(context.state, context.actor, move, thing, handAt(context.target, context.actor), { other, targetId: context.target.id });
}

/** True if the thing has had time to fill again since it was last used. */
export function isReady(state: GameState, key: string): boolean {
  return (state.flags[`ready_${key}`] ?? 0) <= state.clock.hours;
}

export function restock(state: GameState, key: string, hours: number): void {
  state.flags[`ready_${key}`] = state.clock.hours + hours;
}

function carries(context: InteractionContext, itemId: string, count = 1): boolean {
  return context.state.characters[context.charId].inventory.filter((id) => id === itemId).length >= count;
}

function spend(context: InteractionContext, itemId: string, count = 1): void {
  const pack = context.state.characters[context.charId].inventory;
  for (let i = 0; i < count; i += 1) pack.splice(pack.indexOf(itemId), 1);
}

/** Puts things in the pack, as many as fit. Says so if none did. */
function gain(context: InteractionContext, itemId: string, count = 1, proseId = 'toast_took', move: HandlingId = 'take', tool: string | null = null): number {
  const fits = whatFits(context.state, context.charId, new Array<string>(count).fill(itemId)).length;
  if (fits <= 0) {
    say(context, 'toast_pack_full');
    return 0;
  }
  for (let i = 0; i < fits; i += 1) context.state.characters[context.charId].inventory.push(itemId);
  doing(context, move, tool ?? itemId, tool ? itemId : null);
  context.emit({ type: 'forage', proseId, vars: { item: nameOf(itemId), count: String(fits) } });
  return fits;
}

/** How many of these have gone from here, so that the pile shows it. */
function leaveGap(context: InteractionContext, thing: string): void {
  const gone = `took_${thing}_${context.target.id}`;
  context.state.flags[gone] = (context.state.flags[gone] ?? 0) + 1;
}

/** After a basket or a pot has come into the pack: how much fits in it now. */
function tellRoom(context: InteractionContext, itemId: string): void {
  if (findItem(itemId)?.room) say(context, 'toast_room', { count: String(packLimit(context.state, context.charId)) });
}

function gainTool(context: InteractionContext, toolId: string): void {
  const { tools } = context.state.characters[context.charId];
  if (tools.includes(toolId)) return;
  tools.push(toolId);
  const tool = findTool(toolId);
  leaveGap(context, toolId);
  doing(context, 'take', toolId);
  context.emit({ type: 'tool', targetId: toolId, proseId: 'toast_tool', vars: { tool: tool?.name ?? toolId, use: tool?.use ?? '' } });
}

/** Taking from the other town's houses without a friend there is remembered, once for each town. */
function owe(context: InteractionContext): void {
  const town = findObject(context.target.id)?.settlement;
  // Once the flood has crested the ban is over, one way or another. Nobody is counting baskets.
  if (context.state.story) return;
  if (!town || town === homeOf(context) || welcomeIn(context, town)) return;
  if (!once(context.state, flagKey(context.charId, `trespass_${town}`))) return;
  bumpStat(context.state, context.charId, 'communityTrust', -1);
  context.emit({ type: 'stat', proseId: 'toast_trespass' });
}

/** Whether what is about to be made has a place, once what goes into it is out of the pack. Says so if it has none. */
function hasPlace(context: InteractionContext, itemId: string, going: readonly string[]): boolean {
  if (whatFits(context.state, context.charId, [itemId], going).length > 0) return true;
  say(context, 'toast_pack_full');
  return false;
}

/** Swaps one thing in the pack for what it turns into. */
function turnInto(context: InteractionContext, from: string | null, to: string | undefined, move: HandlingId, proseId: string): boolean {
  if (!from || !to || !carries(context, from)) return false;
  spend(context, from);
  context.state.characters[context.charId].inventory.push(to);
  doing(context, move, from, to);
  context.emit({ type: 'forage', proseId, vars: { item: nameOf(to) } });
  return true;
}

/* --------------------------- House and yard ------------------------ */

function drink(context: InteractionContext): void {
  const { state, charId, target } = context;
  if (!isReady(state, target.id)) return say(context, 'toast_jar_low');
  restock(state, target.id, USES.jarRefillHours);
  bumpStat(state, charId, 'endurance', USES.drinkGain);
  const filled = state.characters[charId].tools.includes('gourd');
  if (filled) state.flags[flagKey(charId, 'gourd')] = USES.gourdDrinks;
  doing(context, 'drink', 'cup');
  say(context, filled ? 'toast_drank_filled' : 'toast_drank');
}

/** Several things into one dish. Says so if any of them is missing. */
function cookDish(context: InteractionContext, dish: Dish): void {
  const pack = context.state.characters[context.charId].inventory;
  const parts = ingredientsFor(pack, dish);
  if (!parts) return say(context, 'toast_dish_lacks', { item: nameOf(dish.id) });
  if (!carries(context, 'firewood')) return need(context, nameOf('firewood'));
  if (!hasPlace(context, dish.id, [...parts, 'firewood'])) return;
  for (const part of [...parts, 'firewood']) spend(context, part);
  pack.push(dish.id);
  doing(context, 'cook', parts[0], dish.id);
  context.emit({ type: 'forage', proseId: 'toast_cooked', vars: { item: nameOf(dish.id) } });
  stamp(context.state, 'cook');
}

function cook(context: InteractionContext): void {
  const dish = findDish(context.arg ?? '');
  if (dish) return cookDish(context, dish);
  const item = findItem(context.arg ?? '');
  if (!item?.cooksTo) return say(context, 'toast_nothing_to_cook');
  if (!carries(context, 'firewood')) return need(context, nameOf('firewood'));
  if (!carries(context, item.id) || !hasPlace(context, item.cooksTo, [item.id, 'firewood'])) return;
  turnInto(context, item.id, item.cooksTo, 'cook', 'toast_cooked');
  spend(context, 'firewood');
  stamp(context.state, 'cook');
}

function takeFirewood(context: InteractionContext): void {
  if (gain(context, 'firewood') > 0) owe(context);
}

function feedFire(context: InteractionContext): void {
  if (!carries(context, 'firewood')) return need(context, nameOf('firewood'));
  const burning = isLit(context.state, context.target);
  spend(context, 'firewood');
  const blaze = context.state.blazes[context.target.id];
  if (blaze) blaze.until = Math.max(blaze.until, context.state.clock.hours) + USES.fedFireHours;
  else context.state.flags[`fed_${context.target.id}`] = context.state.clock.hours + USES.fedFireHours;
  doing(context, 'drop', 'firewood');
  say(context, burning ? 'toast_fire_fed' : 'toast_fire_lit');
}

function pound(context: InteractionContext): void {
  const item = findItem(context.arg ?? '');
  if (item?.poundsTo && carries(context, item.id) && !hasPlace(context, item.poundsTo, [item.id])) return;
  if (!turnInto(context, item?.id ?? null, item?.poundsTo, 'pound', 'toast_made')) say(context, 'toast_nothing_to_pound');
}

function takeFromBasket(context: InteractionContext): void {
  const { state, target } = context;
  const tag = findObject(target.id)?.tag ?? '';
  if (tag === 'stack') {
    // Each town spares one. After that a basket is made, or traded for.
    const had = flagKey(context.charId, `basket_from_${findObject(target.id)?.settlement ?? 'wild'}`);
    if ((state.flags[had] ?? 0) > 0) return say(context, 'toast_have_basket');
    state.flags[had] = 1;
    leaveGap(context, 'carry_basket');
    gain(context, 'carry_basket');
    tellRoom(context, 'carry_basket');
    return owe(context);
  }
  if (!isReady(state, target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, pick(state.meta, BASKET_YIELD[tag] ?? BASKET_YIELD.fruit)) === 0) return;
  restock(state, target.id, USES.basketRefillHours);
  owe(context);
}

function takeBait(context: InteractionContext): void {
  if (!isReady(context.state, context.target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, 'bait') > 0) restock(context.state, context.target.id, USES.baitRefillHours);
}

function takeHerbs(context: InteractionContext): void {
  if (!isReady(context.state, context.target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, 'herbs') === 0) return;
  restock(context.state, context.target.id, USES.herbRefillHours);
  owe(context);
}

function takePot(context: InteractionContext): void {
  if (!isReady(context.state, context.target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, 'unfired_pot') === 0) return;
  restock(context.state, context.target.id, USES.basketRefillHours);
  owe(context);
}

/** A rack or mat with nothing on it takes one fish. It is dried fish some hours later. */
function hangFish(context: InteractionContext): void {
  const item = findItem(context.arg ?? '');
  if (!item?.driesTo || !carries(context, item.id)) return say(context, 'toast_nothing_to_dry');
  spend(context, item.id);
  context.state.flags[`drying_${context.target.id}`] = ITEMS.findIndex((entry) => entry.id === item.driesTo) + 1;
  restock(context.state, `dry_${context.target.id}`, USES.dryingHours);
  doing(context, 'put', item.id);
  say(context, 'toast_hung', { item: item.name });
}

function takeDried(context: InteractionContext): void {
  const { state, target } = context;
  const item = ITEMS[(state.flags[`drying_${target.id}`] ?? 0) - 1];
  if (!item) return;
  if (!isReady(state, `dry_${target.id}`)) return say(context, 'toast_still_drying');
  if (gain(context, item.id) > 0) state.flags[`drying_${target.id}`] = 0;
}

const takeTool = (toolId: string): InteractionHandler => (context) => {
  gainTool(context, toolId);
  if (toolId === 'gourd') context.state.flags[flagKey(context.charId, 'gourd')] = USES.gourdDrinks;
  owe(context);
};

/** Barter at the port: things from the pack for things on the mat, as the player chose them. */
function trade(context: InteractionContext): void {
  const { state, charId, target } = context;
  const deal = readDeal(context.arg);
  const verdict = deal ? judge(state, charId, target.id, deal) : 'short';
  if (verdict === 'full') return say(context, 'toast_pack_full');
  if (!deal || verdict !== 'fair') return say(context, 'toast_nothing_to_trade');
  changeHands(state, charId, deal);
  doing(context, 'swap', deal.give[0].itemId, deal.get[0].itemId);
  context.emit({ type: 'forage', proseId: 'toast_traded', vars: { gave: listed(deal.give), item: listed(deal.get) } });
}

function weave(context: InteractionContext): void {
  if (!carries(context, 'palm_fibre', 2)) return need(context, `2 × ${nameOf('palm_fibre')}`);
  const first = !context.state.characters[context.charId].tools.includes('hand_line');
  if (!first && !hasPlace(context, 'woven_band', ['palm_fibre', 'palm_fibre'])) return;
  spend(context, 'palm_fibre', 2);
  if (first) gainTool(context, 'hand_line');
  else gain(context, 'woven_band', 1, 'toast_made');
  doing(context, 'weave', 'shuttle', first ? 'hand_line' : 'woven_band');
}

/** One step of a lover's own craft: spends what it needs and puts what is made in the pack. */
const craft = (step: CraftStep): InteractionHandler => (context) => {
  const { state, charId, actor, target } = context;
  if (SKILLS[charId].steps.every(({ id }) => id !== step.id)) return say(context, `look_${target.type}`);
  if (target.type === 'self' && (actor.body.mode !== 'foot' || state.world.waterLevel - actor.body.y > 0.05)) return say(context, 'toast_make_where');
  const missing = step.needs.filter(([itemId, count]) => !carries(context, itemId, count));
  if (missing.length > 0) return need(context, missing.map(([itemId, count]) => `${count} × ${nameOf(itemId)}`).join(', '));
  if (!hasPlace(context, step.makes, step.needs.flatMap(([itemId, count]) => new Array<string>(count).fill(itemId)))) return;
  for (const [itemId, count] of step.needs) spend(context, itemId, count);
  state.characters[charId].inventory.push(step.makes);
  const made = flagKey(charId, `made_${step.makes}`);
  state.flags[made] = (state.flags[made] ?? 0) + 1;
  doing(context, step.move, step.needs[0][0], step.makes);
  context.emit({ type: 'forage', proseId: 'toast_made', vars: { item: nameOf(step.makes) } });
  tellRoom(context, step.makes);
};

/** A day's help on the canoe the port is building. The first time, the port remembers it. */
function helpHull(context: InteractionContext): void {
  const { state, charId } = context;
  const day = Math.floor(state.clock.hours / 24);
  if (!once(state, flagKey(charId, `hull_day_${day}`))) return say(context, 'toast_hull_enough');
  doing(context, 'chop', 'adze');
  if (once(state, flagKey(charId, 'hull_helped'))) {
    bumpStat(state, charId, 'communityTrust', 1);
    context.emit({ type: 'stat', proseId: 'toast_hull_first' });
  } else say(context, 'toast_hull_more');
}

/** Each house post tells one of the old stories. Reading them all steadies the heart. */
function readCarving(context: InteractionContext): void {
  const { state, charId, target } = context;
  let sum = 0;
  for (const ch of target.id) sum += ch.charCodeAt(0);
  const proseId = CARVINGS[sum % CARVINGS.length];
  doing(context, 'touch', null);
  say(context, proseId);
  if (!once(state, flagKey(charId, `read_${proseId}`))) return;
  addJournal(state, 'note', proseId);
  if (CARVINGS.every((id) => (state.flags[flagKey(charId, `read_${id}`)] ?? 0) > 0)) {
    bumpStat(state, charId, 'personal.warmth', 1);
    context.emit({ type: 'stat', proseId: 'toast_carvings_all' });
  }
}

/* ------------------------- River and forest ------------------------ */

/** Mussels lie where the water is shallow. Once the flood is over them they are out of reach. */
function gatherShellfish(context: InteractionContext): void {
  const { state, target } = context;
  if (state.world.waterLevel - groundHeight(target.x, target.z) > 0.95) return say(context, 'toast_bed_too_deep');
  if (!isReady(state, target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, 'mussels', USES.bedYield, 'toast_took_many') > 0) restock(state, target.id, USES.bedRefillHours);
}

function seedPen(context: InteractionContext): void {
  if (!carries(context, 'mussels', USES.penSeed)) return need(context, `${USES.penSeed} × ${nameOf('mussels')}`);
  spend(context, 'mussels', USES.penSeed);
  context.state.flags[`pen_${context.target.id}`] = 1;
  restock(context.state, `pen_${context.target.id}`, USES.penHours);
  doing(context, 'drop', 'mussels');
  say(context, 'toast_pen_seeded');
}

function gatherPen(context: InteractionContext): void {
  const { state, target } = context;
  if (!isReady(state, `pen_${target.id}`)) return say(context, 'toast_pen_growing');
  if (gain(context, 'mussels', USES.penYield, 'toast_took_many') > 0) state.flags[`pen_${target.id}`] = 0;
}

function digClay(context: InteractionContext): void {
  if (gain(context, 'clay', 1, 'toast_took', 'dig', 'dig_stick') === 0) return;
  // The second time at one bank, the stick finds something that is not clay.
  const key = `digs_${context.target.id}`;
  context.state.flags[key] = (context.state.flags[key] ?? 0) + 1;
  if (context.state.flags[key] === 2) context.state.flags[flagKey(context.charId, 'struck_urn')] = 1;
}

function tapCopaiba(context: InteractionContext): void {
  if (!isReady(context.state, context.target.id)) return say(context, 'toast_tree_resting');
  if (gain(context, 'copaiba_oil', 1, 'toast_took', 'tap', 'blade') > 0) restock(context.state, context.target.id, USES.oilRefillHours);
}

function cutFibre(context: InteractionContext): void {
  if (!isReady(context.state, `fibre_${context.target.id}`)) return say(context, 'toast_picked_clean');
  if (gain(context, 'palm_fibre', 1, 'toast_took', 'cut', 'blade') > 0) restock(context.state, `fibre_${context.target.id}`, USES.fibreRefillHours);
}

function cutCane(context: InteractionContext): void {
  if (!isReady(context.state, context.target.id)) return say(context, 'toast_picked_clean');
  if (gain(context, 'aruma_cane', USES.caneYield, 'toast_took_many', 'cut', 'blade') > 0) restock(context.state, context.target.id, USES.caneRefillHours);
}

/** The great tree's roots carry a long way over water. If the other lover is near enough to hear, they know where you are. */
function drum(context: InteractionContext): void {
  const { state, charId, actor } = context;
  doing(context, 'drum', 'drum_club');
  state.flags[flagKey(charId, 'drummed')] = 1;
  stamp(state, 'drum');
  context.emit({ type: 'drum', agentId: actor.id, targetId: context.target.id });
  const other = state.agents[partnerOf(charId)];
  const heard = other !== undefined && distance(other.body.x, other.body.z, actor.body.x, actor.body.z) < USES.drumRange;
  if (!heard) return say(context, 'toast_drum_unheard');
  if (!isReady(state, flagKey(charId, 'drum'))) return say(context, 'toast_drum_again');
  restock(state, flagKey(charId, 'drum'), USES.drumHours);
  bumpStat(state, charId, 'trailResonance', 1);
  addJournal(state, 'event', 'journal_drum', { partner: LOVERS[partnerOf(charId)].name });
  context.emit({ type: 'stat', proseId: 'toast_drum_heard', vars: { partner: LOVERS[partnerOf(charId)].name } });
}

/* ---------------------------- From the pack ------------------------ */

function eatHere(context: InteractionContext): void {
  const { state, charId } = context;
  const item = findItem(context.arg ?? '');
  if (!item || item.food <= 0 || !carries(context, item.id)) return say(context, 'toast_nothing_to_eat');
  if (!wouldHelp(state, charId, item)) return say(context, 'toast_not_hungry');
  spend(context, item.id);
  const told = nourish(state, charId, item);
  doing(context, 'eat', item.id);
  context.emit({ type: 'forage', ...told });
}

function drinkGourd(context: InteractionContext): void {
  const { state, charId } = context;
  const key = flagKey(charId, 'gourd');
  if ((state.flags[key] ?? 0) <= 0) return say(context, 'toast_gourd_empty');
  state.flags[key] -= 1;
  bumpStat(state, charId, 'endurance', USES.gourdGain);
  doing(context, 'sip', 'gourd');
  say(context, 'toast_drank');
}

/** Unrolls the mat and rests where you stand, if the ground is dry. */
function makeCamp(context: InteractionContext): void {
  const { state, actor } = context;
  const wet = state.world.waterLevel - actor.body.y > 0.05 || actor.body.mode !== 'foot';
  if (wet) return say(context, 'toast_camp_wet');
  getInteraction('rest')?.(context);
}

/** Once you have what a rack was for, it still tells you how the thing is used. */
function look(context: InteractionContext): void {
  doing(context, 'touch', null);
  say(context, findObject(context.target.id)?.tag === 'cold' ? 'look_cold_fire' : `look_${context.target.type}`);
}

export function registerUses(): void {
  const handlers: Record<string, InteractionHandler> = {
    drink, cook, take_firewood: takeFirewood, feed_fire: feedFire, light_fire: feedFire, pound, take_from_basket: takeFromBasket, take_bait: takeBait, take_herbs: takeHerbs,
    take_pot: takePot, hang_fish: hangFish, take_dried: takeDried, take_mat: takeTool('sleeping_mat'), take_paddle: takeTool('paddle'), take_bow: takeTool('bow'),
    ...Object.fromEntries(CARRIED.filter((id) => id !== 'bow').map((id) => [`take_${id}`, takeTool(id)])),
    take_gourd: takeTool('gourd'), take_net: takeTool('cast_net'), trade, weave, help_hull: helpHull, read_carving: readCarving,
    gather_shellfish: gatherShellfish, seed_pen: seedPen, gather_pen: gatherPen, dig_clay: digClay, tap_copaiba: tapCopaiba, cut_fibre: cutFibre, cut_cane: cutCane, drum,
    ...Object.fromEntries(Object.values(SKILLS).flatMap(({ steps }) => steps.map((step) => [step.id, craft(step)]))),
    look, eat_here: eatHere, drink_gourd: drinkGourd, make_camp: makeCamp, cast, strike,
  };
  for (const [id, handler] of Object.entries(handlers)) registerInteraction(id, handler);
}
