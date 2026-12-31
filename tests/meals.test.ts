import { describe, expect, it } from 'vitest';
import { DISHES } from '../src/data/dishes';
import { findItem } from '../src/data/items';
import { RULES } from '../src/data/rules';
import { affordancesFor, describeTarget, SELF } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { ingredientsFor } from '../src/sim/meals';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { bumpStat, maxOf } from '../src/sim/stats';
import type { WorldEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { act, newWorld, run } from './helpers';

const said = (events: WorldEvent[]): string[] => events.flatMap(({ proseId }) => (proseId?.startsWith('toast_') ? proseId : []));

function at(objectId: string, ...inventory: string[]): World {
  const world = newWorld('kaue');
  teleport(world.state, 'kaue', objectId);
  world.state.characters.kaue.inventory = inventory;
  return world;
}

/** Kauê somewhere dry with this in the pack, tired and hurt. */
function hungry(...inventory: string[]) {
  const world = at('plaza_fire', ...inventory);
  const me = world.state.characters.kaue;
  Object.assign(me.stats, { health: 40, endurance: 3 });
  return { world, me };
}

describe('health and endurance left alone', () => {
  it('health does not come back with time or with rest', () => {
    const { world, me } = hungry();
    run(world, 60, 1 / 10);
    expect(me.stats.health).toBe(40);
    act(world, 'plaza_fire', 'rest', undefined, 30);
    expect(me.stats.health).toBe(40);
  });

  it('endurance comes back slowly, and faster with rest', () => {
    const { world, me } = hungry();
    run(world, 32, 1 / 10);
    const byItself = me.stats.endurance - 3;
    expect(byItself).toBeCloseTo(32 / RULES.recoverEnduranceSec, 1);
    me.stats.endurance = 3;
    act(world, 'plaza_fire', 'rest', undefined, 32);
    expect(me.stats.endurance - 3).toBeGreaterThan(byItself * 1.7);
  });
});

describe('strengthening dishes', () => {
  it('has two for each bar, from things there are', () => {
    const bars = DISHES.map(({ id }) => findItem(id)?.lifts?.stat);
    expect([...bars].sort()).toEqual(['endurance', 'endurance', 'health', 'health']);
    for (const { needs } of DISHES) for (const { anyOf } of needs) for (const id of anyOf) expect(findItem(id), id).toBeDefined();
  });

  it('are cooked over a fire from what goes in and one firewood', () => {
    for (const dish of DISHES) {
      const parts = dish.needs.flatMap(({ anyOf, count }) => new Array<string>(count).fill(anyOf[0]));
      const world = at('plaza_fire', ...parts, 'firewood', 'clay');
      act(world, 'plaza_fire', 'cook', dish.id, 5);
      expect(world.state.characters.kaue.inventory, dish.id).toEqual(['clay', dish.id]);
    }
  });

  it('say what is wrong when something is missing, and use nothing up', () => {
    const world = at('plaza_fire', 'piaba', 'firewood');
    expect(said(act(world, 'plaza_fire', 'cook', 'fish_broth', 3))).toContain('toast_dish_lacks');
    world.state.characters.kaue.inventory = ['piaba', 'herbs'];
    expect(said(act(world, 'plaza_fire', 'cook', 'fish_broth', 3))).toContain('toast_need');
    expect(world.state.characters.kaue.inventory).toEqual(['piaba', 'herbs']);
  });

  it('use the fish that is least missed', () => {
    expect(ingredientsFor(['pirarucu', 'herbs', 'piaba'], DISHES[0])).toEqual(['piaba', 'herbs']);
    expect(ingredientsFor(['peach_palm_fruit'], DISHES[2])).toBeNull();
  });

  it('fill their own bar past its usual limit, and leave the other limit alone', () => {
    const { world, me } = hungry('fish_broth', 'cacao_porridge');
    expect(said(act(world, SELF, 'eat_here', 'fish_broth', 4))).toContain('toast_raised_health');
    expect(me.stats.health).toBe(125);
    expect(me.stats.endurance).toBeLessThan(7);
    act(world, SELF, 'eat_here', 'cacao_porridge', 4);
    expect(me.stats.endurance).toBeCloseTo(15, 1);
    expect([maxOf(world.state, 'kaue', 'health'), maxOf(world.state, 'kaue', 'endurance'), maxOf(world.state, 'yara', 'health')]).toEqual([125, 15, 100]);
  });

  it('wear off, and take the extra with them', () => {
    const { world, me } = hungry('fish_broth');
    act(world, SELF, 'eat_here', 'fish_broth', 4);
    run(world, 290, 1 / 10);
    expect(me.stats.health).toBe(125);
    expect(said(run(world, 10, 1 / 10))).toContain('toast_wore_off_health');
    expect(me.stats.health).toBe(100);
    bumpStat(world.state, 'kaue', 'health', 50);
    expect(me.stats.health).toBe(100);
  });

  it('can be eaten by someone who is full, at the fire too, and other food cannot', () => {
    const { world, me } = hungry('roast_meat');
    Object.assign(me.stats, { health: 100, endurance: 10 });
    const offered = (): string[] => affordancesFor(world.state, world.state.agents.kaue, describeTarget(world.state, 'plaza_fire', standingHeight)!).map(({ id }) => id);
    expect(said(act(world, SELF, 'eat_here', 'roast_meat', 2))).toEqual(['toast_not_hungry']);
    expect(offered()).not.toContain('eat');
    me.inventory.push('hunters_stew');
    expect(offered()).toContain('eat');
    act(world, 'plaza_fire', 'eat', 'hunters_stew', 5);
    expect(me.stats.health).toBe(150);
  });

  it('do not let a weaker one take the place of a stronger one', () => {
    const { world, me } = hungry('hunters_stew', 'fish_broth');
    act(world, SELF, 'eat_here', 'hunters_stew', 4);
    me.stats.health = 60;
    act(world, SELF, 'eat_here', 'fish_broth', 4);
    expect([me.stats.health, me.raised.health?.by]).toEqual([150, 50]);
  });

  it('are kept in a save, and an older save has none', () => {
    const { world } = hungry('hunters_stew');
    act(world, SELF, 'eat_here', 'hunters_stew', 4);
    expect(deserialize(serialize(world.state))?.characters.kaue).toMatchObject({ stats: { health: 150 }, raised: { health: { by: 50 } } });
    const old = JSON.parse(serialize(world.state)) as { characters: { kaue: { raised?: unknown } } };
    delete old.characters.kaue.raised;
    expect(deserialize(JSON.stringify(old))?.characters.kaue.raised).toEqual({});
  });

  it('can be made with what grows and swims in the valley', () => {
    const types = new Set(getLayout().objects.map(({ type }) => type));
    for (const type of ['peach_palm', 'cacao', 'manioc', 'mortar', 'herbs', 'fishing_spot'] as const) expect(types.has(type), type).toBe(true);
  });
});
