import { describe, expect, it } from 'vitest';
import { apart } from '../src/data/planet';
import { WILD_ANIMALS } from '../src/data/species';
import { CAIMAN, JAGUAR, JAGUAR_GROUNDS, MACAW, OTTER } from '../src/data/wildlife';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { noteAnimals, type Sighting } from '../src/sim/combat';
import { getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import type { InputIntent, WorldEvent } from '../src/sim/types';
import { compass, hunterOf } from '../src/sim/wildlife';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { newWorld } from './helpers';

const STEP = 1 / 30;
const NIGHT = 21;
const NOON = 12;

/** Forest floor, away from people and water. */
const WOODS = { x: JAGUAR_GROUNDS[0].x, z: JAGUAR_GROUNDS[0].z };

function at(hour: number): World {
  const world = newWorld();
  const { clock } = world.state;
  clock.hours = Math.floor(clock.hours / 24) * 24 + 24 + hour;
  return world;
}

function stand(world: World, x: number, z: number, mode: 'foot' | 'swim' = 'foot'): void {
  const { state } = world;
  const y = mode === 'swim' ? state.world.waterLevel - 1.28 : standingHeight(x, z);
  Object.assign(state.agents.yara.body, { x, z, y, mode, vx: 0, vz: 0, grounded: mode === 'foot' });
}

/** Like the view does on every frame: a calm animal stays where it was last seen. */
function play(world: World, seconds: number, each: () => InputIntent = () => IDLE_INTENT, until: () => boolean = () => false): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && !until(); t += STEP) {
    submitIntent(world, each());
    events.push(...stepWorld(world, STEP));
  }
  return events;
}

function put(world: World, id: string, species: Sighting['species'], x: number, z: number, y = standingHeight(x, z)): NonNullable<World['state']['combat']['animals'][string]> {
  const { animals } = world.state.combat;
  const others = Object.entries(animals).filter(([, { mode }]) => mode === 'calm').map(([key, animal]) => ({ id: key, species: animal.species as Sighting['species'], x: animal.x, y: animal.y, z: animal.z, yaw: animal.yaw }));
  noteAnimals(world.state, [...others, { id, species, x, y, z, yaw: 0 }]);
  return animals[id];
}

const go = (yaw: number, sprint = false): InputIntent => ({ ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 }, sprint });
const ask = (targetId: string, affordanceId: string): InputIntent => ({ ...IDLE_INTENT, affordance: { targetId, affordanceId } });
const offers = (world: World, id: string): string[] => {
  const target = describeTarget(world.state, id, standingHeight);
  return target ? affordancesFor(world.state, world.state.agents.yara, target).map((entry) => entry.id) : [];
};
const said = (events: WorldEvent[]): string[] => events.flatMap(({ proseId }) => (proseId ? [proseId] : []));
const carry = (world: World, ...items: string[]): void => void (world.state.characters.yara.inventory = items);
const health = (world: World): number => world.state.characters.yara.stats.health;

describe('the jaguar', () => {
  function met(hour = NIGHT, away = 14): World {
    const world = at(hour);
    stand(world, WOODS.x, WOODS.z);
    put(world, 'jaguar_1', 'jaguar', WOODS.x + away, WOODS.z);
    return world;
  }

  it('hunts at night, sleeps by day, and wakes if walked into', () => {
    const night = met();
    expect(said(play(night, 1))).toContain('toast_jaguar_stalks');
    expect(hunterOf(night.state, 'yara')?.id).toBe('jaguar_1');
    const day = met(NOON);
    play(day, 1);
    expect(day.state.combat.animals.jaguar_1.mode).toBe('calm');
    const woken = met(NOON, 4);
    play(woken, 1);
    expect(woken.state.combat.animals.jaguar_1.mode).toBe('stalk');
  });

  it('gives up on someone who stands still, without a scratch', () => {
    const world = met();
    const before = health(world);
    const events = play(world, 20);
    expect(said(events)).toContain('toast_jaguar_leaves');
    expect(health(world)).toBe(before);
    expect(world.state.combat.animals.jaguar_1?.mode).not.toBe('stalk');
  });

  it('gives up sooner on someone who stands tall', () => {
    const time = (tall: boolean): number => {
      const world = met();
      play(world, 1);
      const from = world.state.clock.seconds;
      play(world, 25, () => (tall ? ask('jaguar_1', 'stand_tall') : IDLE_INTENT), () => world.state.combat.animals.jaguar_1?.mode !== 'stalk');
      return world.state.clock.seconds - from;
    };
    expect(time(true)).toBeLessThan(time(false) - 1);
  });

  it('runs down someone who runs, bites twice at most, and nobody dies', () => {
    const world = met();
    const before = health(world);
    const events = play(world, 30, () => go(-Math.PI / 2, true));
    expect(said(events)).toContain('toast_jaguar_chases');
    expect(health(world)).toBeLessThan(before);
    expect(health(world)).toBeGreaterThan(0);
    expect(['flee', 'gone', undefined]).toContain(world.state.combat.animals.jaguar_1?.mode);
  });

  it('stops at the water, even in full chase', () => {
    const world = met();
    play(world, 12, () => go(-Math.PI / 2, true), () => world.state.combat.animals.jaguar_1.mode === 'charge');
    const { x, z } = deep(world);
    const before = health(world);
    stand(world, x, z, 'swim');
    expect(said(play(world, 1))).toContain('toast_jaguar_lost');
    expect(health(world)).toBe(before);
  });

  it('takes a thrown fish instead', () => {
    const world = met();
    carry(world, 'piaba');
    play(world, 1);
    expect(offers(world, 'jaguar_1').slice(0, 2)).toEqual(['stand_tall', 'throw_food']);
    play(world, 0.2, () => ask('jaguar_1', 'throw_food'), () => world.state.combat.animals.jaguar_1.mode === 'feed');
    expect(world.state.combat.animals.jaguar_1.mode).toBe('feed');
    expect(world.state.characters.yara.inventory).toEqual([]);
    const before = health(world);
    play(world, 20);
    expect(health(world)).toBe(before);
  });

  it('does not come into a village', () => {
    const world = at(NIGHT);
    const home = getLayout().objects.find(({ type }) => type === 'hearth')!;
    stand(world, home.standX, home.standZ);
    put(world, 'jaguar_1', 'jaguar', home.standX + 8, home.standZ);
    play(world, 3);
    expect(world.state.combat.animals.jaguar_1.mode).toBe('calm');
  });

  it('has grounds in the new land, on dry earth', () => {
    expect(JAGUAR_GROUNDS).toHaveLength(3);
    for (const { x, z } of JAGUAR_GROUNDS) expect(standingHeight(x, z)).toBeGreaterThan(newWorld().state.world.waterLevel);
    expect(WILD_ANIMALS.filter(({ species }) => species === 'jaguar').length === 2).toBe(true);
  });
});

/** Open water with a bank near, by a fishing stake. */
const STAKE = getLayout().objects.find(({ type }) => type === 'fishing_spot')!;

describe('the caiman', () => {
  function swimming(items: string[] = []): World {
    const world = at(NOON);
    const { x, z } = deep(world);
    stand(world, x, z, 'swim');
    carry(world, ...items);
    put(world, 'caiman_1', 'caiman', x + 7, z, world.state.world.waterLevel - 0.05);
    return world;
  }

  it('warns a swimmer, then bites once and sinks away', () => {
    const world = swimming();
    const before = health(world);
    const events = play(world, 20);
    expect(said(events)).toContain('toast_caiman_water');
    expect(health(world)).toBeLessThan(before);
    expect(health(world)).toBeGreaterThan(before - 60);
    expect(['flee', 'gone', undefined]).toContain(world.state.combat.animals.caiman_1?.mode);
  });

  it('lets someone go who is out of the water in time', () => {
    const world = swimming();
    play(world, 1);
    const before = health(world);
    stand(world, WOODS.x, WOODS.z);
    play(world, 6);
    expect(health(world)).toBe(before);
    expect(world.state.combat.animals.caiman_1?.mode).not.toBe('charge');
  });

  it('can be bought off with a fish', () => {
    const world = swimming(['piaba']);
    play(world, 1);
    play(world, 0.2, () => ask('caiman_1', 'throw_food'));
    const before = health(world);
    play(world, 15);
    expect(health(world)).toBe(before);
    expect(world.state.characters.yara.inventory).toEqual([]);
  });

  it('keeps clear of otters that have made friends', () => {
    const world = swimming();
    const { body } = world.state.agents.yara;
    const otter = put(world, 'otter_1', 'otter', body.x + 2, body.z, world.state.world.waterLevel);
    Object.assign(otter, { mode: 'stay', with: 'yara', nextBite: world.state.clock.seconds + 60 });
    const before = health(world);
    expect(said(play(world, 8))).toContain('toast_caiman_otters');
    expect(health(world)).toBe(before);
  });

  it('has a reach that leaves time to get out', () => expect(CAIMAN.notices / CAIMAN.warns).toBeLessThan(4));
});

/** Deep water near the first fishing stake. */
function deep(world: World): { x: number; z: number } {
  const level = world.state.world.waterLevel;
  for (let r = 2; r < 60; r += 2) {
    for (let a = 0; a < 6.28; a += 0.3) {
      const [x, z] = [STAKE.x + Math.sin(a) * r, STAKE.z + Math.cos(a) * r];
      if ([[0, 0], [7, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => level - standingHeight(x + dx, z + dz) > 1.5)) return { x, z };
    }
  }
  throw new Error('No deep water');
}

describe('the otters', () => {
  it('lead whoever feeds them to fish, and the fish bite', () => {
    const world = at(NOON);
    const from = deep(world);
    stand(world, from.x, from.z, 'swim');
    carry(world, 'piaba');
    for (const i of [1, 2, 3]) put(world, `otter_${i}`, 'otter', from.x + i, from.z + 1, world.state.world.waterLevel);
    expect(offers(world, 'otter_1')).toEqual(expect.arrayContaining(['share_fish', 'watch_animal']));
    expect(said(play(world, 0.3, () => ask('otter_1', 'share_fish')))).toContain('toast_otters_lead');
    const { animals } = world.state.combat;
    expect(['otter_1', 'otter_2', 'otter_3'].map((id) => animals[id].mode)).toEqual(['lead', 'lead', 'lead']);
    // Whoever follows is taken to keep up.
    const events = play(world, 200, () => {
      const lead = animals.otter_1;
      if (lead?.mode === 'lead') stand(world, lead.x + 3, lead.z, 'swim');
      return IDLE_INTENT;
    }, () => animals.otter_1?.mode !== 'lead');
    expect(said(events).some((id) => id === 'toast_otters_gift')).toBe(true);
    expect(world.state.characters.yara.inventory).toContain('tucunare');
    const shoal = Object.entries(world.state.flags).find(([key]) => key.startsWith('shoal_'));
    expect(shoal?.[1]).toBeGreaterThan(world.state.clock.hours + OTTER.shoal - 1);
    play(world, OTTER.plays + 6);
    expect(animals.otter_1).toBeUndefined();
  }, 30000);

  it('wait for a straggler and leave without one who has gone', () => {
    const world = at(NOON);
    const from = deep(world);
    stand(world, from.x, from.z, 'swim');
    carry(world, 'piaba');
    put(world, 'otter_1', 'otter', from.x + 1, from.z, world.state.world.waterLevel);
    play(world, 0.3, () => ask('otter_1', 'share_fish'));
    const events = play(world, 30, () => { stand(world, from.x, from.z, 'swim'); return IDLE_INTENT; });
    expect(said(events)).toContain('toast_otters_wait');
    expect(world.state.combat.animals.otter_1.mode).toBe('lead');
    stand(world, WOODS.x, WOODS.z);
    expect(said(play(world, 5))).toContain('toast_otters_gone');
  });
});

describe('the macaws', () => {
  function perched(): World {
    const world = at(NOON);
    stand(world, WOODS.x, WOODS.z);
    carry(world, 'acai_berries', 'acai_berries');
    put(world, 'macaw_perched_1', 'macaw', WOODS.x + 8, WOODS.z, standingHeight(WOODS.x, WOODS.z) + 5);
    play(world, 0.2, () => ask('macaw_perched_1', 'offer_fruit'), () => world.state.combat.animals.macaw_perched_1.mode === 'come');
    return world;
  }

  it('come to a shoulder for fruit, with a feather and news', () => {
    const world = perched();
    const events = play(world, 4);
    const bird = world.state.combat.animals.macaw_perched_1;
    expect(bird.mode).toBe('perch');
    expect(apart(bird, world.state.agents.yara.body)).toBeLessThan(0.4);
    expect(world.state.characters.yara.inventory).toEqual(['acai_berries', 'macaw_feather']);
    expect(said(events)).toEqual(expect.arrayContaining(['toast_macaw_landed', 'toast_macaw_feather', 'toast_macaw_says']));
    expect(world.state.map.rumour).not.toBeNull();
  });

  it('scream of a jaguar before it is near, once', () => {
    const world = perched();
    play(world, 4);
    put(world, 'jaguar_1', 'jaguar', WOODS.x, WOODS.z - 26);
    const warned = play(world, 4).filter(({ proseId }) => proseId === 'toast_macaw_screams');
    expect(warned).toHaveLength(1);
    expect(warned[0].vars).toEqual({ animal: 'A jaguar', way: 'north' });
  });

  it('fly home when they have had enough, and are their own birds again', () => {
    const world = perched();
    play(world, 4);
    world.state.combat.animals.macaw_perched_1.nextBite = world.state.clock.seconds;
    play(world, 5);
    expect(world.state.combat.animals.macaw_perched_1).toBeUndefined();
    expect(MACAW.stays).toBeGreaterThan(60);
  });

  it('in the wild show the way to land not yet found', () => {
    const world = at(NOON);
    stand(world, WOODS.x, WOODS.z);
    put(world, 'macaw_1', 'macaw', WOODS.x + 10, WOODS.z, standingHeight(WOODS.x, WOODS.z) + 12);
    expect(offers(world, 'macaw_1')).not.toContain('offer_fruit');
    const events = play(world, 0.3, () => ask('macaw_1', 'watch_macaws'));
    expect(said(events).some((id) => id.startsWith('toast_macaws_'))).toBe(true);
  });
});

describe('the howlers and the morphos', () => {
  it('howlers tell where the nearest jaguar is, and drop things', () => {
    const world = at(NOON);
    stand(world, WOODS.x + 60, WOODS.z);
    const { x, z } = world.state.agents.yara.body;
    put(world, 'howler_1', 'howler', x + 2, z, standingHeight(x, z) + 9);
    const told = play(world, 0.3, () => ask('howler_1', 'listen_howler')).find(({ proseId }) => proseId === 'toast_howlers_jaguar');
    expect(told?.vars?.way).toBe('west');
    expect(world.state.flags.heard_jaguar_1).toBeGreaterThan(0);
    const events = play(world, 3, () => ask('howler_1', 'wait_below'));
    expect(said(events).some((id) => id === 'toast_howlers_fruit' || id === 'toast_howlers_dung')).toBe(true);
    expect(said(events)).toContain('toast_howlers_done');
  });

  it('a morpho leads to fruit that can be picked up', () => {
    const world = at(NOON);
    const tree = getLayout().objects.find(({ type, x, z }) => type === 'cacao' && apart({ x, z }, { x: 0, z: 0 }) > 60) ?? getLayout().objects.find(({ type }) => type === 'cacao')!;
    const from = [0, 1, 2, 3, 4, 5].map((i) => ({ x: tree.x + Math.sin(i) * 24, z: tree.z + Math.cos(i) * 24 })).find(({ x, z }) => standingHeight(x, z) > world.state.world.waterLevel + 0.2)!;
    stand(world, from.x, from.z);
    const { animals } = world.state.combat;
    put(world, 'morpho_1', 'morpho', from.x + 1, from.z, standingHeight(from.x, from.z) + 1.5);
    expect(offers(world, 'morpho_1')).toEqual(['follow_morpho']);
    const events = play(world, 60, () => {
      if (!animals.morpho_1 || animals.morpho_1.mode === 'calm') return ask('morpho_1', 'follow_morpho');
      stand(world, animals.morpho_1.x, animals.morpho_1.z);
      return IDLE_INTENT;
    }, () => animals.morpho_1?.mode === 'leave');
    expect(said(events)).toContain('toast_morpho_fruit');
    const pile = Object.values(world.state.dropped)[0];
    expect(pile.count).toBe(2);
    expect(apart(pile, world.state.agents.yara.body)).toBeLessThan(3);
  });
});

describe('all of them', () => {
  it('tells directions with north up the map', () => {
    const o = { x: 0, z: 0 };
    expect([[0, -9], [9, -9], [9, 0], [0, 9], [-9, 0]].map(([x, z]) => compass(o, { x, z }))).toEqual(['north', 'northeast', 'east', 'south', 'west']);
  });

  it('survive a save in the middle of a hunt', () => {
    const world = at(NIGHT);
    stand(world, WOODS.x, WOODS.z);
    put(world, 'jaguar_1', 'jaguar', WOODS.x + 14, WOODS.z);
    play(world, 1);
    const loaded = deserialize(serialize(world.state));
    expect(loaded).not.toBeNull();
    expect(JAGUAR.nerve).toBeGreaterThan(JAGUAR.warned);
  });
});
