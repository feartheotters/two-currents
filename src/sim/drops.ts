/* ================================================================== */
/*  Things put down out of the pack. They lie where they were left     */
/*  until someone picks them up, and are saved and shared with the     */
/*  rest of the state. When the flood covers them, light things float  */
/*  where they are and heavy ones stay on the bottom.                  */
/* ================================================================== */

import { apart, gap } from '../data/planet';
import { findItem } from '../data/items';
import { pileHeight } from './afloat';
import { PILE_LIFT, registerInteraction, type InteractionContext } from './affordances';
import { handAt, handle } from './handling';
import { getLayout } from './layout';
import { padUnder } from './pads';
import { whatFits, wouldSpill } from './pack';
import { standingHeight } from './state';
import type { AgentState, Dropped, GameState, ObjectType } from './types';

/** How far in front of someone a thing is put down, and the turns and the longer reach that are tried when something is there already. */
const AHEAD = [0.6, 1.05];
const TURNS = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8, -2.8];
/** Piles are kept this far apart. The same kind of thing this near goes on the pile it belongs to. */
const APART = 0.42;
const SAME_PILE = 1.2;
/** The height of a step, and the water that would carry a thing off. */
const LEVEL = 0.35;
const WET = 0.05;
/** Nothing is put down this near the middle of a fire, or of a bench. */
const KEEP_OFF: Partial<Record<ObjectType, number>> = { hearth: 1.15, seat: 0.6 };


/** Height of what a pile lies on: the ground, a floor, or the water over it. */
export function restsAt(state: GameState, { item, x, z }: { item: string; x: number; z: number }): number {
  return pileHeight(item, standingHeight(x, z), state.world.waterLevel);
}

/** Where someone can put a thing down from where they stand. Null in the water, in a boat, up a tree or on a lily pad. */
function placeFor(state: GameState, { body }: AgentState, itemId: string): { x: number; z: number } | null {
  if (body.mode !== 'foot' || body.haul || !body.grounded || padUnder(body, state.world.waterLevel)) return null;
  const good = (at: { x: number; z: number }): boolean => {
    const height = standingHeight(at.x, at.z);
    return Math.abs(height - body.y) < LEVEL && state.world.waterLevel - height < WET;
  };
  const piles = Object.values(state.dropped);
  const same = piles.find((pile) => pile.item === itemId && apart(pile, body) < SAME_PILE && good(pile));
  if (same) return { x: same.x, z: same.z };
  const things = getLayout().objects.filter((thing) => thing.type in KEEP_OFF && apart(thing, body) < 3);
  const spots = AHEAD.flatMap((far) => TURNS.map((turn) => ({ x: body.x + Math.sin(body.yaw + turn) * far, z: body.z + Math.cos(body.yaw + turn) * far })))
    .filter((at) => good(at) && getLayout().colliders.clearance(at.x, at.z) > 0.1 && things.every((thing) => apart(thing, at) > (KEEP_OFF[thing.type] ?? 0)));
  const here = { x: body.x, z: body.z };
  return spots.find((at) => piles.every((pile) => apart(pile, at) > APART)) ?? spots[0] ?? (good(here) ? here : null);
}

/** Leaves something on the ground, or in the air, that came from nobody's pack: fruit out of a tree. */
export function layDown(state: GameState, item: string, count: number, at: Omit<Dropped, 'item' | 'count'>): string {
  const id = nextPile(state);
  state.dropped[id] = { item, count, ...at };
  return id;
}

const nextPile = (state: GameState): string => `drop_${1 + Math.max(0, ...Object.keys(state.dropped).map((key) => Number(key.slice(5))))}`;

/** Puts some of one kind of thing on the ground, with any of the same that lies there. */
function putDown(context: InteractionContext, all: boolean): void {
  const { state, charId, actor, arg } = context;
  const { inventory } = state.characters[charId];
  const item = findItem(arg ?? '');
  if (!item || !inventory.includes(item.id)) return;
  const at = placeFor(state, actor, item.id);
  if (!at) return context.emit({ type: 'toast', proseId: 'toast_drop_where' });
  const count = all ? inventory.filter((id) => id === item.id).length : 1;
  if (wouldSpill(state, charId, new Array<string>(count).fill(item.id))) return context.emit({ type: 'toast', proseId: 'toast_holds_things', vars: { item: item.name } });
  for (let i = 0; i < count; i += 1) inventory.splice(inventory.indexOf(item.id), 1);
  const known = Object.entries(state.dropped).find(([, pile]) => pile.item === item.id && pile.x === at.x && pile.z === at.z);
  const id = known?.[0] ?? nextPile(state);
  state.dropped[id] = { item: item.id, count: (known?.[1].count ?? 0) + count, ...at };
  if (apart(at, actor.body) > 0.05) actor.body.yaw = Math.atan2(gap(at.x - actor.body.x), gap(at.z - actor.body.z));
  handle(state, actor, 'put', item.id, { ...at, y: restsAt(state, { item: item.id, ...at }) + PILE_LIFT }, { targetId: id });
  context.emit({ type: 'forage', proseId: count > 1 ? 'toast_dropped_many' : 'toast_dropped', vars: { item: item.name, count: String(count) } });
}

/** Takes the whole pile back. */
function pickUp(context: InteractionContext): void {
  const { state, charId, actor, target } = context;
  const pile = state.dropped[target.id];
  const item = pile && findItem(pile.item);
  if (!item) return;
  if (whatFits(state, charId, [item.id]).length === 0) return context.emit({ type: 'toast', proseId: 'toast_pack_full' });
  for (let i = 0; i < pile.count; i += 1) state.characters[charId].inventory.push(item.id);
  delete state.dropped[target.id];
  handle(state, actor, 'take', item.id, handAt(target, actor), { targetId: target.id });
  context.emit({ type: 'forage', proseId: pile.count > 1 ? 'toast_took_many' : 'toast_took', vars: { item: item.name, count: String(pile.count) } });
}

export function registerDrops(): void {
  registerInteraction('drop', (context) => putDown(context, false));
  registerInteraction('drop_all', (context) => putDown(context, true));
  registerInteraction('pick_up', pickUp);
}
