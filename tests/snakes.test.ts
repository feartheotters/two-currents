import { describe, expect, it } from 'vitest';
import { apart } from '../src/data/planet';
import { LANDMARKS, ROUTES, TRAILS } from '../src/data/places';
import { ANACONDA, BOA, LISTEN, MOTHER, SNAKES, VIPER } from '../src/data/snakes';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { calmEveryone, noteAnimals, type Sighting } from '../src/sim/combat';
import { getLayout } from '../src/sim/layout';
import { polylineDistance } from '../src/sim/math';
import { findPath } from '../src/sim/nav';
import { deserialize, serialize } from '../src/sim/save';
import { hangsFrom, heldBy, lairOf } from '../src/sim/snakes';
import { standingHeight } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import type { AnimalRecord, InputIntent, WorldEvent } from '../src/sim/types';
import { floodPeakHours, peakWaterLevel } from '../src/sim/water';
import { hunterOf } from '../src/sim/wildlife';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { getProse } from '../src/data/prose';
import { newWorld } from './helpers';

const STEP = 1 / 30;
const boas = SNAKES.filter(({ kind }) => kind === 'boa');
const NEST = boas[0];
const WATER = { x: 60, z: 232 };
const LITTER = SNAKES.find(({ id }) => id === 'viper_1') ?? NEST;

function stand(world: World, x: number, z: number, mode: 'foot' | 'swim' = 'foot'): void {
  const y = mode === 'swim' ? world.state.world.waterLevel - 1.28 : standingHeight(x, z);
  Object.assign(world.state.agents.yara.body, { x, z, y, mode, vx: 0, vz: 0, grounded: mode === 'foot' });
}

function play(world: World, seconds: number, each: () => InputIntent = () => IDLE_INTENT, until: () => boolean = () => false): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && !until(); t += STEP) {
    submitIntent(world, each());
    events.push(...stepWorld(world, STEP));
  }
  return events;
}

function put(world: World, id: string, x: number, z: number, y = standingHeight(x, z)): AnimalRecord {
  noteAnimals(world.state, [{ id, species: id.slice(0, id.lastIndexOf('_')) as Sighting['species'], x, y, z, yaw: 0 }]);
  return world.state.combat.animals[id];
}

/** A boa where the view hangs her. */
function hang(world: World, id = NEST.id): AnimalRecord {
  const lair = lairOf(id);
  if (!lair) throw new Error('no bough');
  const at = hangsFrom(lair);
  return put(world, id, at.x, at.z, at.y - BOA.hangs);
}

const go = (yaw: number, sprint = false): InputIntent => ({ ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 }, sprint });
const ask = (targetId: string, affordanceId: string): InputIntent => ({ ...IDLE_INTENT, affordance: { targetId, affordanceId } });
const offers = (world: World, id: string): string[] => {
  const target = describeTarget(world.state, id, standingHeight);
  return target ? affordancesFor(world.state, world.state.agents.yara, target).map((entry) => entry.id) : [];
};
const said = (events: WorldEvent[]): string[] => events.flatMap(({ proseId }) => (proseId ? [proseId] : []));
const health = (world: World): number => world.state.characters.yara.stats.health;
const mode = (world: World, id: string): string | undefined => world.state.combat.animals[id]?.mode;

describe('where snakes live', () => {
  it('gives every boa a bough, high over ground that people walk on', () => {
    for (const boa of boas) {
      const lair = lairOf(boa.id);
      expect(lair, boa.id).not.toBeNull();
      if (!lair) continue;
      const at = hangsFrom(lair);
      const above = at.y - BOA.lowers - standingHeight(at.x, at.z);
      expect(above, boa.id).toBeGreaterThan(3);
      expect(above, boa.id).toBeLessThan(9);
    }
  });

  it('puts anacondas in water, and the small ones in dry litter off the middle of the path', () => {
    for (const { id, kind, x, z } of SNAKES) {
      if (kind === 'anaconda') expect(groundHeight(x, z), id).toBeLessThan(0.6);
      if (kind !== 'viper' && kind !== 'coral') continue;
      expect(groundHeight(x, z), id).toBeGreaterThan(peakWaterLevel() + 0.3);
      expect(getLayout().colliders.clearance(x, z), id).toBeGreaterThan(0.25);
      const path = Math.min(...TRAILS.map((trail) => polylineDistance(x, z, ROUTES[trail])));
      expect(path, id).toBeGreaterThan(VIPER.strikesRunner);
      expect(path, id).toBeLessThan(16);
    }
    const lake = LANDMARKS.find(({ id }) => id === 'deep_lake');
    expect(apart(SNAKES.find(({ id }) => id === MOTHER.id) ?? { x: 0, z: 0 }, lake ?? { x: 0, z: 0 })).toBeLessThan(120);
  });
});

describe('the boa', () => {
  it('lets herself down over someone, and drops on them if they stay', () => {
    const world = newWorld();
    const boa = hang(world);
    stand(world, boa.x + 1, boa.z);
    const before = health(world);
    const events = play(world, 4, undefined, () => mode(world, NEST.id) === 'hold');
    expect(said(events)).toEqual(expect.arrayContaining(['toast_boa_above', 'toast_boa_drops', 'toast_boa_holds']));
    expect(heldBy(world.state, 'yara')?.id).toBe(NEST.id);
    expect(health(world)).toBe(before);
  });

  it('misses someone who runs', () => {
    const world = newWorld();
    const boa = hang(world);
    stand(world, boa.x + 1, boa.z);
    play(world, 4, undefined, () => mode(world, NEST.id) === 'drop');
    const events = play(world, 3, () => go(Math.PI / 2, true));
    expect(said(events)).toContain('toast_boa_misses');
    expect(['flee', 'gone']).toContain(mode(world, NEST.id));
  });

  it('leaves alone whoever passes at a distance, and whoever is up in the tree', () => {
    const far = newWorld();
    const boa = hang(far);
    stand(far, boa.x + BOA.notices + 1, boa.z);
    play(far, 2);
    expect(mode(far, NEST.id)).toBe('calm');
    const up = newWorld();
    const her = hang(up);
    Object.assign(up.state.agents.yara.body, { x: her.x + 1, y: her.y, z: her.z, mode: 'climb' });
    expect(hunterOf(up.state, 'yara')).toBeNull();
  });

  it('squeezes until she is fought off', () => {
    const hold = (each: () => InputIntent): { world: World; events: WorldEvent[]; lost: number } => {
      const world = newWorld();
      const boa = hang(world);
      stand(world, boa.x + 0.5, boa.z);
      play(world, 5, undefined, () => mode(world, NEST.id) === 'hold');
      const before = health(world);
      const from = { x: world.state.agents.yara.body.x, z: world.state.agents.yara.body.z };
      const events = play(world, 12, each, () => mode(world, NEST.id) !== 'hold');
      expect(apart(from, world.state.agents.yara.body)).toBeLessThan(0.4);
      return { world, events, lost: before - health(world) };
    };
    const limp = hold(() => go(0));
    expect(said(limp.events)).toContain('toast_snake_lets_go');
    expect(limp.lost).toBeGreaterThan(20);
    expect(health(limp.world)).toBeGreaterThan(0);
    let n = 0;
    const jumps = hold(() => ({ ...IDLE_INTENT, jump: (n += 1) % 9 === 0 }));
    expect(said(jumps.events)).toContain('toast_snake_thrown');
    expect(jumps.lost).toBeLessThan(limp.lost / 2);
    n = 0;
    const act = hold(() => ((n += 1) % 9 === 0 ? ask(NEST.id, 'break_free') : IDLE_INTENT));
    expect(said(act.events)).toContain('toast_snake_thrown');
    expect(jumps.world.state.agents.yara.body.mode).toBe('foot');
  });
});

describe('the anaconda', () => {
  const met = (away = 9): World => {
    const world = newWorld();
    stand(world, WATER.x, WATER.z, 'swim');
    put(world, 'anaconda_2', WATER.x + away, WATER.z, world.state.world.waterLevel);
    return world;
  };

  it('comes for someone who swims, and holds them', () => {
    const world = met();
    const events = play(world, 14, undefined, () => mode(world, 'anaconda_2') === 'hold');
    expect(said(events)).toEqual(expect.arrayContaining(['toast_anaconda_water', 'toast_anaconda_holds']));
    expect(offers(world, 'anaconda_2')).toContain('break_free');
    // A scene, or the end of a fight, sets them free.
    calmEveryone(world);
    expect(heldBy(world.state, 'yara')).toBeNull();
  });

  it('gives up on a canoe', () => {
    const world = met();
    play(world, 1);
    expect(mode(world, 'anaconda_2')).toBe('stalk');
    world.state.agents.yara.body.mode = 'canoe';
    expect(said(play(world, 0.2))).toContain('toast_anaconda_leaves');
    world.state.agents.yara.body.mode = 'swim';
    play(world, 7);
    expect(mode(world, 'anaconda_2')).toBe('gone');
  });

  it('is beaten off by drowning nobody: the hold ends by itself', () => {
    const world = met(4);
    play(world, 30, undefined, () => mode(world, 'anaconda_2') === 'gone' || mode(world, 'anaconda_2') === undefined);
    expect(['gone', undefined]).toContain(mode(world, 'anaconda_2'));
    expect(ANACONDA.reach).toBeLessThan(ANACONDA.springs);
  });
});

describe('the small ones', () => {
  const met = (id: string, away: number): World => {
    const world = newWorld();
    stand(world, LITTER.x + away, LITTER.z);
    put(world, id, LITTER.x, LITTER.z);
    return world;
  };

  it('a lancehead warns, and does nothing to feet that stand still', () => {
    const world = met('viper_1', 1.2);
    const before = health(world);
    const events = play(world, 6);
    expect(said(events)).toContain('toast_viper_warns');
    expect(health(world)).toBe(before);
    play(world, 3, () => go(Math.PI / 2));
    expect(health(world)).toBe(before);
    expect(mode(world, 'viper_1')).toBe('calm');
  });

  it('strikes someone who walks on, and the venom goes on working until it is treated', () => {
    const world = met('viper_1', 3);
    const events = play(world, 4, () => go(-Math.PI / 2), () => world.state.combat.playerPoison !== null);
    expect(said(events)).toContain('toast_viper_bites');
    const bitten = health(world);
    play(world, 5);
    expect(health(world)).toBeLessThan(bitten - 1);
    expect(['flee', 'gone']).toContain(mode(world, 'viper_1'));
  });

  it('a coral snake shows its tail and bites only when trodden on', () => {
    const shown = met('coral_1', 1.5);
    const before = health(shown);
    expect(said(play(shown, 3))).toContain('toast_coral_shows');
    expect(health(shown)).toBe(before);
    play(shown, 4);
    expect(mode(shown, 'coral_1')).toBe('flee');
    const trodden = met('coral_1', 1.7);
    expect(said(play(trodden, 2, () => go(-Math.PI / 2)))).toContain('toast_coral_bites');
  });
});

describe('listening', () => {
  const beside = (id: string, away: number, ready?: (world: World) => void): World => {
    const world = newWorld();
    stand(world, LITTER.x + away, LITTER.z);
    put(world, id, LITTER.x, LITTER.z);
    ready?.(world);
    return world;
  };
  const listen = (world: World, id: string, seconds = LISTEN.takes + 1): WorldEvent[] => {
    submitIntent(world, ask(id, 'listen_small_snake'));
    return play(world, seconds);
  };

  it('is offered for a calm snake, takes standing still, and then rests', () => {
    const world = beside('coral_1', 3.4);
    expect(offers(world, 'coral_1')).toContain('listen_small_snake');
    submitIntent(world, ask('coral_1', 'listen_small_snake'));
    play(world, 1.2);
    expect(mode(world, 'coral_1')).toBe('speak');
    expect(said(play(world, 1, () => go(Math.PI / 2)))).toContain('snake_moved');
    const again = beside('coral_1', 3.4);
    const events = listen(again, 'coral_1');
    expect(said(events).some((id) => id.startsWith('snake_') && id !== 'snake_listening')).toBe(true);
    expect(said(listen(again, 'coral_1', 0.3))).toContain('snake_done');
  });

  it('tells each secret once, and every one is written down in real words', () => {
    const world = beside('coral_1', 3.4);
    const { state } = world;
    state.characters.yara.tools.push('bark_map');
    const told: WorldEvent[] = [];
    for (let i = 0; i < 60; i += 1) {
      const id = ['coral_1', 'viper_1'][i % 2];
      state.combat.animals = {};
      put(world, id, LITTER.x, LITTER.z);
      delete state.flags[`snake.quiet_${id}`];
      told.push(...listen(world, id).filter(({ type }) => type === 'surprise'));
    }
    expect(told.length).toBeGreaterThan(20);
    expect(state.flags['snake.secrets']).toBe(told.length);
    for (const { proseId, vars } of told) {
      const text = getProse(proseId ?? '')?.text ?? '';
      expect(text, proseId).not.toBe('');
      for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(vars?.[name], `${proseId} ${name}`).toBeTruthy();
    }
    expect(told.filter(({ proseId }) => proseId === 'snake_fever').length).toBe(1);
    const likes = told.filter(({ proseId }) => proseId === 'snake_likes').map(({ vars }) => vars?.who);
    expect(new Set(likes).size).toBe(likes.length);
    // What they say is hidden is there, and can be walked to.
    const piles = Object.values(state.dropped);
    expect(piles.length).toBe(told.filter(({ proseId }) => proseId?.startsWith('snake_cache')).length);
    expect(piles.length).toBeGreaterThan(0);
    for (const pile of piles) expect(findPath(state.agents.yara.body, pile, { level: state.world.waterLevel })).not.toBeNull();
    expect(deserialize(serialize(state))?.flags['snake.secrets']).toBe(told.length);
  });

  it('hears from anacondas exactly when the river will crest', () => {
    for (let seed = 1; seed < 40; seed += 1) {
      const world = newWorld('yara', seed);
      stand(world, WATER.x, WATER.z, 'swim');
      world.state.flags.wild_rest_anaconda_2 = 1e6;
      put(world, 'anaconda_2', WATER.x + 7, WATER.z, world.state.world.waterLevel);
      submitIntent(world, ask('anaconda_2', 'listen_anaconda'));
      const river = play(world, LISTEN.takes + 1).find(({ proseId }) => proseId === 'snake_river');
      if (!river) continue;
      expect(river.vars?.day).toBe(String(Math.floor(floodPeakHours() / 24) + 1));
      return;
    }
    throw new Error('never told');
  });

  it('gets nothing from any of them once one has been killed', () => {
    const world = beside('coral_1', 3.4, ({ state }) => (state.flags['snake.feud'] = state.clock.hours + 5));
    expect(said(listen(world, 'coral_1', 0.5))).toContain('snake_feud');
  });

  it('the Mother of the River always speaks, and after that they all do, and none hunts', () => {
    const world = newWorld();
    const { state } = world;
    const home = SNAKES.find(({ id }) => id === MOTHER.id) ?? NEST;
    stand(world, home.x, home.z, 'swim');
    put(world, MOTHER.id, home.x + 8, home.z, state.world.waterLevel);
    play(world, 1);
    expect(mode(world, MOTHER.id)).toBe('calm');
    submitIntent(world, ask(MOTHER.id, 'listen_anaconda'));
    expect(said(play(world, LISTEN.takes + 1))).toContain('snake_mother');
    expect(state.flags['snake.mother']).toBe(1);
    const boa = hang(world);
    stand(world, boa.x + 1, boa.z);
    play(world, 3);
    expect(mode(world, NEST.id)).toBe('calm');
  });
});
