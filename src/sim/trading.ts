/* ================================================================== */
/*  Trading: what each side puts down, and whether it is fair.         */
/*                                                                     */
/*  Every item has a `value` (data/items.ts). What the player gives    */
/*  counts at what it is worth to the trader, what they get at its     */
/*  plain value, and the two must be comparable: see TRADE in          */
/*  data/uses.ts. The trade sheet asks here what can still be picked,  */
/*  and the rules ask here again when the trade is made.               */
/* ================================================================== */

import { findItem, type ItemDefinition } from '../data/items';
import { TRADE, TRADE_GOODS } from '../data/uses';
import { stacksOf, whatFits, wouldSpill, type Stack } from './pack';
import { prized, tradeWorth, waresOf } from './temperament';
import type { CharId, GameState } from './types';

/** What the player hands over, and what they get for it. */
export interface Deal {
  give: Stack[];
  get: Stack[];
}

export type Side = keyof Deal;

/** `short`: what they give is worth too little. `over`: it is worth too much. `gone`: someone no longer has it. */
export type Verdict = 'fair' | 'short' | 'over' | 'full' | 'gone';

/** One kind of thing that could be put down, how many of it, and what one counts for. */
export interface Lot extends Stack {
  item: ItemDefinition;
  worth: number;
  prized: boolean;
}

/** The longest a written deal can be. Anything longer from the other player's game is not one. */
export const LONGEST_DEAL = 1400;

/* ----------------------------- On the mat -------------------------- */

const isResident = (state: GameState, traderId: string): boolean => state.agents[traderId]?.kind === 'resident';

/** What the player could give this trader. A trader is a resident, or a mat at the port. */
export function offers(state: GameState, charId: CharId, traderId: string): Lot[] {
  const someone = isResident(state, traderId);
  return stacksOf(state.characters[charId].inventory).flatMap(({ itemId, count }) => {
    const item = findItem(itemId);
    if (!item) return [];
    return [{ itemId, count: Math.min(count, TRADE.mostOfAKind), item, worth: someone ? tradeWorth(traderId, item) : item.value, prized: someone && prized(traderId, item) }];
  });
}

/** What this trader has to give. A resident has one of each thing, a mat has plenty. */
export function wares(state: GameState, traderId: string): Lot[] {
  const someone = isResident(state, traderId);
  const goods = someone ? waresOf(state, traderId) : TRADE_GOODS.map(findItem).filter((item) => item !== undefined);
  return goods.map((item) => ({ itemId: item.id, count: someone ? 1 : TRADE.mostOfAKind, item, worth: item.value, prized: false }));
}

/* ------------------------------ Fairness --------------------------- */

export const countOf = (stacks: readonly Stack[], itemId: string): number => stacks.find((stack) => stack.itemId === itemId)?.count ?? 0;

export function worthOf(stacks: readonly Stack[], lots: readonly Lot[]): number {
  return stacks.reduce((sum, { itemId, count }) => sum + count * (lots.find((lot) => lot.itemId === itemId)?.worth ?? 0), 0);
}

export function comparable(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(TRADE.slack, Math.max(a, b) * TRADE.within);
}

/** The same stacks with `by` more of one kind. */
export function adjust(stacks: readonly Stack[], itemId: string, by: number): Stack[] {
  const count = countOf(stacks, itemId) + by;
  if (count <= 0) return stacks.filter((stack) => stack.itemId !== itemId);
  if (count === by) return [...stacks, { itemId, count }];
  return stacks.map((stack) => (stack.itemId === itemId ? { itemId, count } : stack));
}

/** Whether some more of what is left on this side would bring `sum` level with `goal`. */
function canReach(goal: number, sum: number, side: readonly Stack[], lots: readonly Lot[], barred: readonly Stack[]): boolean {
  let sums = new Set([sum]);
  for (const lot of lots) {
    if (countOf(barred, lot.itemId) > 0) continue;
    const next = new Set(sums);
    for (const start of sums) for (let n = 1; n <= lot.count - countOf(side, lot.itemId); n += 1) next.add(start + n * lot.worth);
    sums = next;
  }
  return [...sums].some((total) => comparable(total, goal));
}

/**
 * Whether one more of a thing can be picked. While the other side is empty, anything can. After that only what is
 * comparable to the other side, or part of something that is.
 */
export function canAdd(deal: Deal, side: Side, itemId: string, lots: Record<Side, readonly Lot[]>): boolean {
  const other: Side = side === 'give' ? 'get' : 'give';
  const lot = lots[side].find((entry) => entry.itemId === itemId);
  if (!lot || countOf(deal[side], itemId) >= lot.count || countOf(deal[other], itemId) > 0) return false;
  if (deal[other].length === 0) return true;
  const next = adjust(deal[side], itemId, 1);
  return canReach(worthOf(deal[other], lots[other]), worthOf(next, lots[side]), next, lots[side], deal[other]);
}

const spread = (stacks: readonly Stack[]): string[] => stacks.flatMap(({ itemId, count }) => new Array<string>(count).fill(itemId));

/** What would come of this deal right now. */
export function judge(state: GameState, charId: CharId, traderId: string, deal: Deal): Verdict {
  const lots = { give: offers(state, charId, traderId), get: wares(state, traderId) };
  const has = (side: Side): boolean => deal[side].every(({ itemId, count }) => count <= countOf(lots[side], itemId));
  if (!has('give') || !has('get') || deal.give.some(({ itemId }) => countOf(deal.get, itemId) > 0)) return 'gone';
  const [given, gotten] = [worthOf(deal.give, lots.give), worthOf(deal.get, lots.get)];
  if (deal.give.length === 0 || deal.get.length === 0 || !comparable(given, gotten)) return given < gotten ? 'short' : 'over';
  const [coming, going] = [spread(deal.get), spread(deal.give)];
  return whatFits(state, charId, coming, going).length === coming.length && !wouldSpill(state, charId, going, coming) ? 'fair' : 'full';
}

/** Moves the goods. Only for a deal that `judge` calls fair. */
export function changeHands(state: GameState, charId: CharId, deal: Deal): void {
  const pack = state.characters[charId].inventory;
  for (const itemId of spread(deal.give)) pack.splice(pack.indexOf(itemId), 1);
  pack.push(...spread(deal.get));
}

/* ------------------------------ In words --------------------------- */

/** "2 × Dried fish, Firewood" */
export function listed(stacks: readonly Stack[]): string {
  return stacks.map(({ itemId, count }) => `${count > 1 ? `${count} × ` : ''}${findItem(itemId)?.name ?? itemId}`).join(', ');
}

/** A deal as the one word an intent can carry: "dried_fish*2,firewood*1>painted_pot*1". */
export function writeDeal(deal: Deal): string {
  return [deal.give, deal.get].map((side) => side.map(({ itemId, count }) => `${itemId}*${count}`).join(',')).join('>');
}

/** Reads a deal back. Null unless both sides hold real things, each named once. */
export function readDeal(text: string | null | undefined): Deal | null {
  const sides = (text ?? '').split('>').map((side) =>
    side.split(',').map((entry) => {
      const [, itemId, count] = /^([a-z_]+)\*([1-9])$/.exec(entry) ?? [];
      return { itemId, count: Number(count) };
    }),
  );
  if (sides.length !== 2) return null;
  const sound = sides.every((side) => side.every(({ itemId }) => findItem(itemId)) && new Set(side.map(({ itemId }) => itemId)).size === side.length);
  return sound ? { give: sides[0], get: sides[1] } : null;
}
