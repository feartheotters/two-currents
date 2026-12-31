import { describe, expect, it } from 'vitest';
import { findItem, ITEMS } from '../src/data/items';
import { TEMPERAMENTS } from '../src/data/temperaments';
import { TRADE, TRADE_GOODS, USES } from '../src/data/uses';
import { readIntent } from '../src/net/messages';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { adjust, canAdd, comparable, judge, LONGEST_DEAL, offers, readDeal, wares, writeDeal, worthOf, type Deal, type Side } from '../src/sim/trading';
import type { GameState, WorldEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { act, newWorld } from './helpers';

const MAT = getLayout().objects.find((object) => object.type === 'trade_mat')!;

function worldWith(...items: string[]): World {
  const world = newWorld('yara');
  world.state.characters.yara.inventory = items;
  return world;
}

const pack = (world: World): string[] => [...world.state.characters.yara.inventory].sort();
const lotsOf = (state: GameState, trader: string) => ({ give: offers(state, 'yara', trader), get: wares(state, trader) });
const open = (state: GameState, trader: string, deal: Deal, side: Side): string[] => {
  const lots = lotsOf(state, trader);
  return lots[side].filter((lot) => canAdd(deal, side, lot.itemId, lots)).map((lot) => lot.itemId);
};
const giving = (...ids: string[]): Deal => ({ give: ids.reduce<Deal['give']>((stacks, id) => adjust(stacks, id, 1), []), get: [] });

function atMat(world: World, deal: string): WorldEvent[] {
  teleport(world.state, 'yara', { x: MAT.standX, z: MAT.standZ });
  return act(world, MAT.id, 'trade', deal, 3);
}

function withResident(world: World, npcId: string, deal: string): WorldEvent[] {
  const { state } = world;
  teleport(state, npcId, state.agents[npcId].settlement === 'ita_mirim' ? { x: -150, z: -160 } : { x: -170, z: 146 });
  teleport(state, 'yara', npcId);
  return act(world, npcId, 'barter', deal, 3);
}

describe('what things are worth', () => {
  it('gives every item a value, and never less for the work put into it', () => {
    for (const item of ITEMS) {
      expect(Number.isInteger(item.value) && item.value > 0, item.id).toBe(true);
      for (const next of [item.cooksTo, item.driesTo, item.poundsTo]) if (next) expect(findItem(next)!.value, `${item.id} to ${next}`).toBeGreaterThan(item.value);
    }
  });

  it('calls two sides comparable only when they are close', () => {
    expect([comparable(12, 12), comparable(12, 14), comparable(1, 2), comparable(8, 9)]).toEqual([true, true, true, true]);
    expect([comparable(8, 12), comparable(12, 8), comparable(1, 12), comparable(28, 12)]).toEqual([false, false, false, false]);
  });
});

describe('choosing', () => {
  it('lets anything be picked first, then only what is comparable or part of it', () => {
    const { state } = worldWith('woven_band', 'firewood');
    expect(open(state, MAT.id, { give: [], get: [] }, 'get')).toEqual([...TRADE_GOODS]);
    const forWood = open(state, MAT.id, giving('firewood'), 'get');
    expect(forWood).toContain('palm_fibre');
    for (const dear of ['painted_pot', 'copaiba_oil', 'dried_fish', 'firewood']) expect(forWood).not.toContain(dear);
    const forBand = open(state, MAT.id, giving('woven_band'), 'get');
    for (const fair of ['painted_pot', 'copaiba_oil', 'dried_fish']) expect(forBand).toContain(fair);
    expect(forBand).not.toContain('woven_band');
    const forPot = open(state, MAT.id, { give: [], get: [{ itemId: 'painted_pot', count: 1 }] }, 'give');
    expect(forPot).toContain('woven_band');
    expect(open(worldWith('firewood', 'firewood').state, MAT.id, { give: [], get: [{ itemId: 'painted_pot', count: 1 }] }, 'give')).toEqual([]);
  });

  it('never leads to a dead end: whatever can be picked can be made fair on the same side', () => {
    const { state } = worldWith('woven_band', 'dried_fish', 'tucunare', 'tucunare', 'jaguar_pelt', 'firewood', 'firewood', 'herbs');
    for (const trader of [MAT.id, ...Object.keys(TEMPERAMENTS)]) {
      const lots = lotsOf(state, trader);
      for (const first of lots.give) {
        const deal = giving(first.itemId);
        for (let step = 0; step < 20 && !comparable(first.worth, worthOf(deal.get, lots.get)); step += 1) {
          const next = open(state, trader, deal, 'get')[0];
          if (!next) {
            expect(deal.get, `${trader} ${first.itemId}`).toEqual([]);
            break;
          }
          deal.get = adjust(deal.get, next, 1);
        }
        if (deal.get.length > 0) expect(judge(state, 'yara', trader, deal), `${trader} ${writeDeal(deal)}`).toBe('fair');
      }
    }
  });

  it('puts down no more than the player has, nor more than four of a kind', () => {
    const { state } = worldWith(...new Array<string>(9).fill('firewood'), 'herbs');
    expect(offers(state, 'yara', MAT.id).map(({ count }) => count)).toEqual([TRADE.mostOfAKind, 1]);
    expect(judge(state, 'yara', MAT.id, readDeal('herbs*2>woven_band*1')!)).toBe('gone');
    expect(judge(state, 'yara', MAT.id, readDeal('firewood*8>farinha*1')!)).toBe('gone');
  });

  it('counts what people prize for more', () => {
    const { state } = worldWith('macaw_feather', 'firewood');
    const [feather, wood] = offers(state, 'yara', 'potira');
    expect([feather.prized, wood.prized]).toEqual([true, false]);
    expect(feather.worth).toBeGreaterThan(feather.item.value);
  });
});

describe('at the mat', () => {
  it('hands over exactly what was chosen', () => {
    const world = worldWith('woven_band', 'herbs', 'firewood');
    const events = atMat(world, 'woven_band*1>dried_fish*1,manioc_root*1');
    expect(pack(world)).toEqual(['dried_fish', 'firewood', 'herbs', 'manioc_root']);
    expect(events.find((event) => event.proseId === 'toast_traded')?.vars).toEqual({ gave: 'Woven band', item: 'Dried fish, Manioc root' });
  });

  it('refuses what is not comparable, not there, or not a deal at all', () => {
    for (const deal of ['firewood*1>painted_pot*1', 'woven_band*1>firewood*1', 'woven_band*1>greenstone_bead*1', 'jaguar_pelt*1>painted_pot*2', 'woven_band*1>', 'woven_band', '', 'woven_band*0>painted_pot*1', 'firewood*1,firewood*1>palm_fibre*1']) {
      const world = worldWith('woven_band', 'firewood');
      atMat(world, deal);
      expect(pack(world), deal).toEqual(['firewood', 'woven_band']);
    }
  });

  it('keeps everything when there is no place for what is coming', () => {
    const others = ITEMS.map(({ id }) => id).filter((id) => !TRADE_GOODS.includes(id)).slice(0, USES.packBase - 1);
    const world = worldWith('woven_band', 'woven_band', ...others);
    const before = pack(world);
    expect(atMat(world, 'woven_band*1>copaiba_oil*1').map((event) => event.proseId)).toContain('toast_pack_full');
    expect(pack(world)).toEqual(before);
    atMat(world, 'woven_band*2>copaiba_oil*2');
    expect(pack(world)).toContain('copaiba_oil');
  });
});

describe('with residents', () => {
  it('can win every single thing people carry', () => {
    for (const [id, { trade }] of Object.entries(TEMPERAMENTS)) {
      for (const ware of trade.goods) {
        const buyers = ITEMS.filter((item) => item.id !== ware).filter((item) => {
          const { state } = worldWith(...new Array<string>(TRADE.mostOfAKind).fill(item.id));
          return [1, 2, 3, 4].some((count) => judge(state, 'yara', id, { give: [{ itemId: item.id, count }], get: [{ itemId: ware, count: 1 }] }) === 'fair');
        });
        expect(buyers.length, `${id} ${ware}`).toBeGreaterThan(0);
      }
    }
  });

  it('has each thing once a day, and turns down a poor offer aloud', () => {
    const world = worldWith('woven_band', 'woven_band', 'firewood');
    const { state } = world;
    withResident(world, 'aritana', 'woven_band*1>dried_pirarucu*1');
    expect(pack(world)).toEqual(['dried_pirarucu', 'firewood', 'woven_band']);
    expect(wares(state, 'aritana').map(({ itemId }) => itemId)).toEqual(['dried_fish']);
    const events = withResident(world, 'aritana', 'firewood*1>dried_fish*1');
    expect(events.some((event) => event.agentId === 'aritana' && event.proseId === 'barter_low')).toBe(true);
    expect(pack(world)).toEqual(['dried_pirarucu', 'firewood', 'woven_band']);
    state.clock.hours += 25;
    expect(wares(state, 'aritana')).toHaveLength(2);
  });
});

describe('the deal on the line', () => {
  it('reads back as it was written, even at its longest', () => {
    const side = (items: typeof ITEMS): Deal['give'] => items.map(({ id }) => ({ itemId: id, count: 4 }));
    const deal: Deal = { give: side(ITEMS.slice(0, -TRADE_GOODS.length)), get: side(ITEMS.slice(-TRADE_GOODS.length)) };
    const text = writeDeal(deal);
    expect(text.length).toBeLessThan(LONGEST_DEAL);
    const intent = readIntent({ m: [], act: { affordance: { targetId: MAT.id, affordanceId: 'trade', arg: text } } });
    expect(readDeal(intent.affordance?.arg)).toEqual(deal);
  });
});
