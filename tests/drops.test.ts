import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/data/items';
import { getProse } from '../src/data/prose';
import { USES } from '../src/data/uses';
import { fromOtherSide } from '../src/sim/players';
import { Sharer, applyOps } from '../src/net/patch';
import { describeTarget, SELF } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { packRoom, stacksOf, whatFits } from '../src/sim/pack';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import type { WorldEvent } from '../src/sim/types';
import { IDLE_INTENT, submitIntent, type World } from '../src/sim/world';
import { Drops } from '../src/view/drops';
import type { Materials } from '../src/view/materials';
import { act, newWorld, run } from './helpers';

/** What the player is told. Greetings from people passing by are left out. */
const said = (events: WorldEvent[]): string[] => events.flatMap(({ proseId }) => (proseId?.startsWith('toast_') ? proseId : []));
const kinds = (count: number, ...without: string[]): string[] => ITEMS.map(({ id }) => id).filter((id) => !without.includes(id)).slice(0, count);

/** Someone standing on dry open ground by a town fire, with these things in their pack. */
function holding(...inventory: string[]): World {
  const world = newWorld('yara');
  const fire = getLayout().objects.find(({ type }) => type === 'hearth');
  teleport(world.state, 'yara', fire?.id ?? '');
  world.state.characters.yara.inventory = inventory;
  run(world, 0.5);
  return world;
}

describe('the pack', () => {
  it('gives things of one kind one place between them', () => {
    const { state } = holding('firewood', 'bait', 'firewood', 'firewood', 'bait');
    expect(stacksOf(state.characters.yara.inventory)).toEqual([{ itemId: 'firewood', count: 3 }, { itemId: 'bait', count: 2 }]);
    expect(packRoom(state, 'yara')).toBe(USES.packBase - 2);
  });

  it('takes more of what it has when every place is filled, and nothing new', () => {
    const { state } = holding('firewood', ...kinds(USES.packBase - 1, 'firewood', 'clay'));
    expect(packRoom(state, 'yara')).toBe(0);
    expect(whatFits(state, 'yara', ['firewood', 'clay', 'firewood'])).toEqual(['firewood', 'firewood']);
    expect(whatFits(state, 'yara', ['clay'], ['firewood'])).toEqual(['clay']);
  });

  it('keeps the fish rather than lose it when what it is cooked into has no place', () => {
    const { state } = holding();
    const rest = kinds(USES.packBase - 2, 'piaba', 'grilled_piaba', 'firewood');
    const fire = getLayout().objects.find(({ type }) => type === 'cook_set')?.id ?? '';
    const world = newWorld('yara');
    teleport(world.state, 'yara', fire);
    world.state.characters.yara.inventory = ['piaba', 'piaba', 'firewood', 'firewood', ...rest];
    expect(said(act(world, fire, 'cook', 'piaba', 3))).toContain('toast_pack_full');
    expect(world.state.characters.yara.inventory).toHaveLength(4 + rest.length);
    // The last of the wood leaves its place to the meal.
    world.state.characters.yara.inventory = ['piaba', 'piaba', 'firewood', ...rest];
    act(world, fire, 'cook', 'piaba', 3);
    expect(world.state.characters.yara.inventory).toContain('grilled_piaba');
    expect(state.dropped).toEqual({});
  });
});

describe('putting things down', () => {
  it('puts down one, then the rest on the same pile, and takes them all back', () => {
    const world = holding('firewood', 'firewood', 'firewood', 'bait');
    const { state } = world;
    expect(said(act(world, SELF, 'drop', 'firewood', 2.5))).toEqual(['toast_dropped']);
    expect(said(act(world, SELF, 'drop_all', 'firewood', 2.5))).toEqual(['toast_dropped_many']);
    expect(state.characters.yara.inventory).toEqual(['bait']);
    expect(Object.values(state.dropped)).toMatchObject([{ item: 'firewood', count: 3 }]);
    const [id] = Object.keys(state.dropped);
    expect(describeTarget(state, id, standingHeight)).toMatchObject({ label: 'Firewood', sublabel: '× 3', type: 'dropped' });
    expect(said(act(world, id, 'pick_up', undefined, 4))).toEqual(['toast_took_many']);
    expect(state.characters.yara.inventory).toEqual(['bait', 'firewood', 'firewood', 'firewood']);
    expect(state.dropped).toEqual({});
  });

  it('keeps piles of different things apart, on ground one can walk back to', () => {
    const world = holding('firewood', 'bait', 'clay');
    const { state } = world;
    for (const item of ['firewood', 'bait', 'clay']) act(world, SELF, 'drop', item, 2.2);
    const piles = Object.entries(state.dropped);
    expect(piles).toHaveLength(3);
    for (const [id, a] of piles) for (const [other, b] of piles) if (id !== other) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.4);
    // From some way off they walk up to it.
    state.agents.yara.body.x += 5;
    for (const [id] of piles) act(world, id, 'pick_up', undefined, 9);
    expect(state.characters.yara.inventory.sort()).toEqual(['bait', 'clay', 'firewood']);
  });

  it('leaves a pile where it is when there is no place for it', () => {
    const world = holding('clay');
    const { state } = world;
    act(world, SELF, 'drop', 'clay', 2.2);
    state.characters.yara.inventory = kinds(USES.packBase, 'clay');
    const [id] = Object.keys(state.dropped);
    // What fills the pack also moves a goal on, which is said too.
    expect(said(act(world, id, 'pick_up', undefined, 3)).filter((line) => line !== 'toast_goal_step')).toEqual(['toast_pack_full']);
    expect(state.dropped[id].count).toBe(1);
  });

  it('puts nothing down in the water, and drops nothing that is not carried', () => {
    const world = holding('clay');
    const { state } = world;
    expect(said(act(world, SELF, 'drop', 'firewood', 1))).toEqual([]);
    state.clock.hours = 60;
    run(world, 0.1);
    const spot = getLayout().objects.filter(({ type }) => type === 'shell_bed').sort((a, b) => standingHeight(a.x, a.z) - standingHeight(b.x, b.z))[0];
    teleport(state, 'yara', { x: spot.x, z: spot.z });
    run(world, 0.3);
    expect(state.agents.yara.body.mode).toBe('swim');
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: SELF, affordanceId: 'drop', arg: 'clay' } });
    expect(said(run(world, 0.05))).toContain('toast_drop_where');
    expect(state.characters.yara.inventory).toEqual(['clay']);
    for (const id of ['toast_drop_where', 'toast_dropped', 'toast_dropped_many', 'toast_fish_no_room']) expect(getProse(id)).toBeDefined();
  });

  it('is saved, and an older save opens with nothing on the ground', () => {
    const world = holding('clay', 'clay');
    act(world, SELF, 'drop_all', 'clay', 2.2);
    const text = serialize(world.state);
    expect(deserialize(text)?.dropped).toEqual(world.state.dropped);
    const old = JSON.parse(text) as Record<string, unknown>;
    delete old.dropped;
    expect(deserialize(JSON.stringify(old))?.dropped).toEqual({});
  });

  it('reaches the other player, both when it is put down and when it is gone', () => {
    const world = holding('clay', 'clay');
    const guest = structuredClone(fromOtherSide(world.state));
    const sharer = new Sharer(world.state);
    act(world, SELF, 'drop_all', 'clay', 2.2);
    applyOps(guest, sharer.changes(world.state));
    expect(Object.values(guest.dropped)).toMatchObject([{ item: 'clay', count: 2 }]);
    act(world, Object.keys(world.state.dropped)[0], 'pick_up', undefined, 3);
    applyOps(guest, sharer.changes(world.state));
    expect(guest.dropped).toEqual({});
  });
});

describe('what is seen on the ground', () => {
  const plain = new THREE.MeshBasicMaterial();
  const materials = new Proxy({}, { get: () => plain }) as Materials;

  it('waits for the hand, lies on the ground, and goes with whoever takes it', () => {
    const world = holding('firewood', 'firewood', 'firewood');
    const { state } = world;
    const drops = new Drops(new THREE.Scene(), materials);
    const look = (): number => (drops.update(state, new THREE.Vector3(state.agents.yara.body.x, 2, state.agents.yara.body.z)), drops.piles.size);
    act(world, SELF, 'drop_all', 'firewood', 0.4);
    expect(look()).toBe(0);
    run(world, 1.5);
    expect(look()).toBe(1);
    const [[id, { model }]] = [...drops.piles];
    const box = new THREE.Box3().setFromObject(model);
    expect(box.min.y).toBeCloseTo(standingHeight(state.dropped[id].x, state.dropped[id].z), 2);
    act(world, id, 'pick_up', undefined, 0.2);
    expect(look()).toBe(1);
    run(world, 1.5);
    expect(look()).toBe(0);
  });

  it('lays every kind of thing down low', () => {
    const drops = new Drops(new THREE.Scene(), materials);
    const { state } = holding();
    ITEMS.forEach(({ id }, index) => (state.dropped[`drop_${index}`] = { item: id, count: 1, x: state.agents.yara.body.x, z: state.agents.yara.body.z }));
    drops.update(state, new THREE.Vector3());
    expect(drops.piles.size).toBe(ITEMS.length);
    for (const [id, { model }] of drops.piles) {
      const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
      expect(size.y, state.dropped[id].item).toBeLessThan(0.3);
    }
  });
});
