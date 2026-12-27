import { describe, expect, it } from 'vitest';
import { getProse, renderProse } from '../src/data/prose';
import { findItem, findTool, ITEMS } from '../src/data/items';
import { LANDMARKS } from '../src/data/places';
import { RESIDENTS } from '../src/data/residents';
import { TEMPERAMENTS } from '../src/data/temperaments';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { crossingNow, falsePlace } from '../src/sim/dealings';
import { teleport } from '../src/sim/debug';
import { findPath } from '../src/sim/nav';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { answerOf, introduce, offerFor } from '../src/sim/temperament';
import { routeStatus, waterLevelAt } from '../src/sim/water';
import type { World } from '../src/sim/world';
import type { WorldEvent } from '../src/sim/types';
import { act, newWorld } from './helpers';

const said = (events: WorldEvent[], who: string): string[] => events.filter((event) => event.type === 'speech' && event.agentId === who).map((event) => event.proseId ?? '');

function item(id: string) {
  const found = findItem(id);
  if (!found) throw new Error(id);
  return found;
}

/** Puts the player beside someone, awake and free to answer, and does one thing. */
function meet(world: World, npcId: string, affordanceId: string, arg?: string, seconds = 3): WorldEvent[] {
  const { state } = world;
  const npc = state.agents[npcId];
  teleport(state, npcId, npc.settlement === 'ita_mirim' ? { x: -150, z: -160 } : { x: -170, z: 146 });
  teleport(state, state.playerChar ?? 'yara', npcId);
  return act(world, npcId, affordanceId, arg, seconds);
}

const feel = (world: World, npcId: string, feeling: number): void => {
  world.state.agents[npcId].relationships[world.state.playerChar ?? 'yara'] = feeling;
};

describe('who people are', () => {
  it('gives every resident a nature, a voice and goods of their own', () => {
    expect(Object.keys(TEMPERAMENTS).sort()).toEqual(RESIDENTS.map(({ id }) => id).sort());
    expect(new Set(Object.values(TEMPERAMENTS).map(({ nature }) => nature)).size).toBe(RESIDENTS.length);
    for (const [id, { honesty, trade, likes, favour, close }] of Object.entries(TEMPERAMENTS)) {
      const lines = [`greet_${id}_warm`, `greet_${id}_cool`, `chat_${id}_3`, `no_${id}`, `tell_${id}`, `deal_${id}`, `favour_${id}`, `mutter_${id}`];
      if (honesty === 'misleads') lines.push(`caught_${id}`);
      for (const line of lines) expect(getProse(line), line).toBeDefined();
      for (const thing of [...trade.goods, ...likes]) expect(findItem(thing), `${id} ${thing}`).toBeDefined();
      if ('tool' in favour) expect([findTool(favour.tool), findItem(favour.otherwise)]).not.toContain(undefined);
      if ('item' in favour) expect(findItem(favour.item), id).toBeDefined();
      for (const friend of close ?? []) expect(RESIDENTS.some((person) => person.id === friend && person.settlement === RESIDENTS.find((one) => one.id === id)?.settlement), `${id} ${friend}`).toBe(true);
    }
  });

  it('fills in every word of every line they say', () => {
    const vars = { name: 'n', partner: 'p', where: 'w', when: 'h', item: 'i', teller: 't', giver: 'g', gave: 'v', ago: '3' };
    for (const { id } of RESIDENTS) for (const line of [`greet_${id}_warm`, `chat_${id}_3`, `tell_${id}`, `favour_${id}`, `deal_${id}`]) expect(renderProse(line, vars), line).not.toMatch(/[{}]|missing/);
  });

  it('starts them off feeling differently, and shows a nature only once it is learned', () => {
    const world = newWorld('yara');
    const { agents } = world.state;
    expect(agents.kaya.relationships.yara).toBeGreaterThan(agents.aritana.relationships.yara);
    expect(introduce(world.state, agents.kaya)).toBe('Fisher · friendly');
    meet(world, 'kaya', 'chat');
    expect(describeTarget(world.state, 'kaya', standingHeight)?.sublabel).toBe('Fisher · bold and cheerful · friendly');
  });
});

describe('talking', () => {
  it('lets some people turn a stranger away, until the stranger is no longer one', () => {
    const world = newWorld('yara');
    expect(said(meet(world, 'iracema', 'chat'), 'iracema')).toContain('no_iracema');
    expect(said(meet(world, 'ubirajara', 'chat'), 'ubirajara')).toContain('chat_ubirajara_1');
    feel(world, 'iracema', 20);
    expect(said(meet(world, 'iracema', 'chat'), 'iracema')).toContain('chat_iracema_1');
  });

  it('keeps the third thing they have to say for people they trust', () => {
    const world = newWorld('yara');
    world.state.flags['yara.chats_kaya'] = 2;
    expect(said(meet(world, 'kaya', 'chat'), 'kaya')).toContain('chat_kaya_1');
    feel(world, 'kaya', 80);
    world.state.flags['yara.chats_kaya'] = 2;
    expect(said(meet(world, 'kaya', 'chat'), 'kaya')).toContain('chat_kaya_3');
  });

  it('counts a prized gift for more, and any gift for more with the warm-hearted', () => {
    const gain = (npcId: string, gift: string): number => {
      const world = newWorld('yara');
      feel(world, npcId, 0);
      world.state.characters.yara.inventory = [gift];
      meet(world, npcId, 'give', gift);
      return world.state.agents[npcId].relationships.yara;
    };
    // To the elder a feather, which she prizes, is worth more than oil, which is dearer.
    expect(item('macaw_feather').gift).toBeLessThan(item('copaiba_oil').gift);
    expect(gain('taina', 'macaw_feather')).toBeGreaterThan(gain('taina', 'copaiba_oil'));
    expect(gain('potira', 'farinha')).toBeGreaterThan(gain('moacir', 'farinha') * 2);
  });
});

describe('asking after the other lover', () => {
  const SEEN = { hours: 5, x: 126, z: 55 };

  it('gets the truth from plain people, a refusal from guarded ones, and roughly the truth from muddled ones', () => {
    const world = newWorld('yara');
    const { state } = world;
    for (const id of ['kaya', 'iracema', 'raoni']) state.agents[id].sighting = { ...SEEN };
    expect(said(meet(world, 'iracema', 'ask'), 'iracema')).toContain('no_iracema');
    expect(state.map.rumour).toBeNull();
    meet(world, 'raoni', 'ask');
    expect(Math.hypot((state.map.rumour?.x ?? 999) - SEEN.x, (state.map.rumour?.z ?? 999) - SEEN.z)).toBeLessThan(45);
    expect(said(meet(world, 'kaya', 'ask'), 'kaya')).toContain('tell_kaya');
    expect(state.map.rumour).toEqual(SEEN);
  });

  it('gets the truth from anyone who trusts the asker, and from everyone once the flood is over', () => {
    const { state } = newWorld('yara');
    for (const { id } of RESIDENTS) {
      state.agents[id].relationships.yara = 90;
      expect(answerOf(state, state.agents[id], 'yara'), id).toBe('plain');
      state.agents[id].relationships.yara = -20;
    }
    expect(answerOf(state, state.agents.anahi, 'yara')).toBe('misleads');
    state.story = { path: 'ending_a', chapter: 'fever', step: 0, since: 80, began: 80 };
    for (const { id } of RESIDENTS) expect(answerOf(state, state.agents[id], 'yara'), id).not.toBe('misleads');
  });

  it('can be sent wrong, sees through it on arrival, and is not misled by that person again', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.agents.anahi.sighting = { ...SEEN };
    expect(said(meet(world, 'anahi', 'ask'), 'anahi')).toContain('tell_anahi');
    const told = state.map.rumour;
    if (!told) throw new Error('no answer');
    expect(Math.hypot(told.x - SEEN.x, told.z - SEEN.z)).toBeGreaterThan(60);
    // Asked again, the story does not change, and nothing has come out yet.
    meet(world, 'anahi', 'ask');
    expect(state.map.rumour).toEqual(told);
    expect(state.flags['yara.caught_anahi']).toBeUndefined();

    teleport(state, 'yara', told);
    const events = act(world, 'self', 'none', undefined, 2);
    expect(events.some((event) => event.proseId === 'toast_misled')).toBe(true);
    expect(state.map.rumour).toBeNull();
    expect(state.journal.at(-1)?.proseId).toBe('journal_misled');

    expect(said(meet(world, 'anahi', 'greet'), 'anahi')).toContain('caught_anahi');
    state.agents.anahi.sighting = { ...SEEN };
    meet(world, 'anahi', 'ask');
    expect(state.map.rumour).toEqual(SEEN);
  });

  it('finds out a false word when someone honest says otherwise', () => {
    const world = newWorld('yara');
    const { state } = world;
    meet(world, 'ubirata', 'ask');
    expect(state.map.rumour).not.toBeNull();
    state.agents.kaya.sighting = { ...SEEN };
    const events = meet(world, 'kaya', 'ask');
    expect(events.some((event) => event.proseId === 'toast_misled' && event.vars?.teller === 'Ubiratã')).toBe(true);
    expect(state.map.rumour).toEqual(SEEN);
  });

  it('is only ever sent to dry places with a way there and back, at every height of the flood', () => {
    for (const charId of ['yara', 'kaue'] as const) {
      const { state } = newWorld(charId);
      for (const hours of [7, 20, 31, 45, 55, 66, 71]) {
        const level = (state.world.waterLevel = waterLevelAt(hours));
        for (const id of ['moacir', 'anahi', 'ubirata']) {
          const npc = state.agents[id];
          teleport(state, id, npc.settlement === 'ita_mirim' ? 'bluff' : 'pier');
          teleport(state, charId, id);
          const place = falsePlace(state, npc, charId);
          if (!place) continue;
          expect(LANDMARKS.some((mark) => mark.name === place.name && !['island', 'river'].includes(mark.id))).toBe(true);
          expect(standingHeight(place.x, place.z)).toBeGreaterThan(level);
          expect(findPath(npc.body, place, { level }), `${id} ${hours}`).not.toBeNull();
          expect(findPath(place, npc.body, { level }), `${id} ${hours}`).not.toBeNull();
        }
      }
    }
  });
});

describe('trading', () => {
  it('has something in the world that will buy every single thing people carry', () => {
    const { state } = newWorld('yara');
    for (const [id, { trade }] of Object.entries(TEMPERAMENTS)) {
      for (const ware of trade.goods) {
        // Only this one left, so nothing better hides it.
        for (const other of trade.goods) state.flags[`sold_${id}_${other}`] = other === ware ? 0 : 1e9;
        expect(ITEMS.some((offer) => offerFor(state, id, offer)?.id === ware), `${id} ${ware}`).toBe(true);
      }
    }
  });

  it('swaps for the best thing a person would part with, once a day each', () => {
    const world = newWorld('yara');
    const { state } = world;
    const pack = state.characters.yara.inventory;
    pack.splice(0, pack.length, 'macaw_feather', 'macaw_feather', 'firewood');
    expect(offerFor(state, 'aritana', item('macaw_feather'))?.id).toBe('dried_pirarucu');
    meet(world, 'aritana', 'barter', 'macaw_feather');
    expect(pack).toEqual(['dried_pirarucu', 'macaw_feather', 'firewood']);
    expect(offerFor(state, 'aritana', item('macaw_feather'))?.id).toBe('dried_fish');
    expect(said(meet(world, 'aritana', 'barter', 'firewood'), 'aritana')).toContain('barter_low');
    expect(pack).toContain('firewood');
    state.clock.hours += 25;
    expect(offerFor(state, 'aritana', item('macaw_feather'))?.id).toBe('dried_pirarucu');
  });

  it('drives a harder bargain with the shrewd, and is refused by those who do not know you', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = ['farinha'];
    expect(offerFor(state, 'raoni', item('dried_fish'))?.gift ?? 0).toBeGreaterThanOrEqual(8);
    expect(offerFor(state, 'anahi', item('farinha'))).toBeNull();
    const offered = (id: string): string[] => {
      const target = describeTarget(state, id, standingHeight);
      return target ? affordancesFor(state, state.agents.yara, target).map((entry) => entry.id) : [];
    };
    expect(offered('anahi')).toContain('barter');
    expect(offered('taina')).toContain('barter_refused');
    expect(offered('kaue')).not.toContain('barter');
    expect(offered('kaue')).not.toContain('favour');
    expect(said(meet(world, 'taina', 'barter_refused'), 'taina')).toContain('no_taina');
    expect(state.characters.yara.inventory).toEqual(['farinha']);
  });
});

describe('favours', () => {
  it('come from friends, each in their own way, and not twice running', () => {
    const world = newWorld('yara');
    const { state } = world;
    const record = state.characters.yara;
    expect(said(meet(world, 'jurema', 'favour'), 'jurema')).toContain('no_jurema');
    for (const id of ['jurema', 'ubirajara', 'jaci', 'iracema', 'yacy']) feel(world, id, 80);
    meet(world, 'jurema', 'favour');
    expect(record.tools).toContain('paddle');
    expect(said(meet(world, 'jurema', 'favour'), 'jurema')).toContain('favour_wait');
    record.stats.endurance = 2;
    meet(world, 'ubirajara', 'favour');
    expect(record.stats.endurance).toBeGreaterThan(7);
    meet(world, 'jaci', 'favour');
    expect(record.inventory).toContain('painted_pot');
    teleport(state, 'kaue', 'ford');
    meet(world, 'iracema', 'favour');
    expect(Math.hypot((state.map.rumour?.x ?? 0) - state.agents.kaue.body.x, (state.map.rumour?.z ?? 0) - state.agents.kaue.body.z)).toBeLessThan(15);
    expect(meet(world, 'yacy', 'favour').some((event) => event.proseId === crossingNow(state))).toBe(true);
  });

  it('tell the truth about the crossings at every height of the water', () => {
    const { state } = newWorld('yara');
    for (let hours = 6; hours < 140; hours += 2) {
      const level = (state.world.waterLevel = waterLevelAt(hours));
      const open = (id: string): boolean => routeStatus(id, level, 'foot').open;
      const word = crossingNow(state);
      const says = { crossing_all: [true, true], crossing_causeway: [true, false], crossing_ford: [false, true], crossing_none: [false, false] }[word];
      expect([open('causeway'), open('ford')], `${hours}`).toEqual(says);
      expect(open('ridge'), `${hours}`).toBe(true);
    }
  });
});

describe('the story and the save', () => {
  it('lets every gift the story asks for be given, however little someone likes the giver', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.story = { path: 'ending_a', chapter: 'fever', step: 2, since: state.clock.hours, began: state.clock.hours };
    for (const [gift, id] of [['remedy', 'ubirajara'], ['copaiba_oil', 'ubirajara'], ['remedy', 'yacy'], ['tucunare', 'taina'], ['tucunare', 'yacy']]) {
      feel(world, id, -100);
      state.characters.yara.inventory = [gift];
      if (id !== 'taina') expect(said(meet(world, id, 'favour'), id)).not.toContain(`favour_${id}`);
      feel(world, id, -100);
      meet(world, id, 'give', gift);
      expect(state.flags[`gave.${gift}.${id}`], `${gift} ${id}`).toBeGreaterThan(0);
    }
  });

  it('needs nothing new in a save, and remembers who was found out', () => {
    const { state } = newWorld('yara');
    state.flags['yara.caught_anahi'] = 1;
    const loaded = deserialize(serialize(state));
    if (!loaded) throw new Error('not loaded');
    expect(loaded.meta.version).toBe(2);
    expect(answerOf(loaded, loaded.agents.anahi, 'yara')).toBe('plain');
  });
});
