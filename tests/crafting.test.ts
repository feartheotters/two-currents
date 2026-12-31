import { describe, expect, it } from 'vitest';
import { findItem, ITEMS } from '../src/data/items';
import { SKILLS } from '../src/data/skills';
import { USES } from '../src/data/uses';
import { affordancesFor, describeTarget, SELF } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { findPath } from '../src/sim/nav';
import { packFilled, packLimit, packRoom, whatFits, wouldSpill } from '../src/sim/pack';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import type { CharId, WorldEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { act, newWorld } from './helpers';

const { objects } = getLayout();
const one = (type: string) => objects.find((object) => object.type === type)!;
const said = (events: WorldEvent[]): string[] => events.flatMap(({ proseId }) => (proseId?.startsWith('toast_') ? proseId : []));
const plain = (count: number): string[] => ITEMS.filter(({ room }) => !room).map(({ id }) => id).slice(0, count);

function at(objectId: string, charId: CharId, ...inventory: string[]): World {
  const world = newWorld(charId);
  teleport(world.state, charId, objectId);
  world.state.characters[charId].inventory = inventory;
  return world;
}
const pack = (world: World): string[] => world.state.characters[world.state.playerChar!].inventory;
const offered = (world: World, id: string): string[] => {
  const { state } = world;
  return affordancesFor(state, state.agents[state.playerChar!], describeTarget(state, id, standingHeight)!).map((row) => row.id);
};

describe('room in the pack', () => {
  it('grows with each basket and pot, up to three of each', () => {
    const { state } = at('plaza_fire', 'yara', 'clay');
    const me = state.characters.yara;
    const sizes = [0, 1, 2, 3, 4].map((count) => {
      me.inventory = ['clay', ...new Array<string>(count).fill('carry_basket')];
      return [packLimit(state, 'yara'), packFilled(state, 'yara')];
    });
    // The fourth is only goods, and takes a place.
    expect(sizes).toEqual([[8, 1], [11, 1], [14, 1], [17, 1], [17, 2]]);
    me.inventory = [...new Array<string>(3).fill('carry_basket'), ...new Array<string>(3).fill('painted_pot')];
    expect(packLimit(state, 'yara')).toBe(26);
  });

  it('takes a basket into a full pack, and then what the basket holds', () => {
    const { state } = at('plaza_fire', 'yara', ...plain(USES.packBase));
    const [next] = ITEMS.filter(({ id, room }) => !room && !plain(USES.packBase).includes(id));
    expect(whatFits(state, 'yara', [next.id])).toEqual([]);
    expect(whatFits(state, 'yara', [next.id, 'carry_basket'])).toEqual([next.id, 'carry_basket']);
  });

  it('does not let go of a basket with things in it', () => {
    const world = at('plaza_fire', 'yara', 'carry_basket', ...plain(USES.packBase + 1));
    const { state } = world;
    expect(said(act(world, SELF, 'drop', 'carry_basket', 2))).toEqual(['toast_holds_things']);
    expect(pack(world)).toContain('carry_basket');
    // One pot for one basket leaves as much room as before.
    expect(wouldSpill(state, 'yara', ['carry_basket'], ['painted_pot'])).toBe(false);
    act(world, SELF, 'drop', plain(1)[0], 2);
    expect(said(act(world, SELF, 'drop', 'carry_basket', 2))).toEqual(['toast_dropped']);
    expect(packRoom(state, 'yara')).toBe(0);
  });

  it('keeps the basket of an older save, as a thing', () => {
    const { state } = at('plaza_fire', 'yara', 'clay');
    state.characters.yara.tools = ['carry_basket', 'gourd'];
    const back = deserialize(serialize(state))!;
    expect([back.characters.yara.tools, back.characters.yara.inventory]).toEqual([['gourd'], ['clay', 'carry_basket']]);
  });

  it('gets one basket from each town', () => {
    const stacks = objects.filter(({ tag, type }) => type === 'basket' && tag === 'stack');
    const world = at(stacks[0].id, 'yara');
    for (const stack of stacks) {
      teleport(world.state, 'yara', stack.id);
      act(world, stack.id, 'take_from_basket', undefined, 0.3);
    }
    expect(pack(world)).toEqual(['carry_basket', 'carry_basket']);
  });
});

describe('what each lover makes', () => {
  it('Kauê shapes clay and fires it at the kiln', () => {
    const { id } = one('kiln');
    const world = at(id, 'kaue', 'clay', 'clay');
    expect(offered(world, id)).toEqual(['shape_pot', 'fire_pot']);
    expect(said(act(world, id, 'fire_pot', undefined, 1))).toEqual(['toast_need']);
    act(world, id, 'shape_pot', undefined, 5);
    expect(pack(world)).toEqual(['unfired_pot']);
    pack(world).push('firewood');
    expect(said(act(world, id, 'fire_pot', undefined, 5))).toEqual(['toast_made', 'toast_room', 'toast_goal_step']);
    expect(pack(world)).toEqual(['painted_pot']);
    expect(packLimit(world.state, 'kaue')).toBe(USES.packBase + 3);
    expect(world.state.flags['kaue.made_painted_pot']).toBe(1);
  });

  it('Yara cuts cane and weaves it wherever the ground is dry', () => {
    const { id } = one('aruma');
    const world = at(id, 'yara', 'palm_fibre');
    act(world, id, 'cut_cane', undefined, 3);
    expect(said(act(world, id, 'cut_cane', undefined, 2))).toEqual(['toast_picked_clean']);
    expect(said(act(world, SELF, 'weave_basket', undefined, 5))).toEqual(['toast_made', 'toast_room', 'toast_goal_step']);
    expect(pack(world)).toEqual(['carry_basket']);
    expect(world.state.flags['yara.made_carry_basket']).toBe(1);
  });

  it('is nobody else’s to make', () => {
    expect(offered(at(one('kiln').id, 'yara', 'clay', 'clay'), one('kiln').id)).toEqual(['look_kiln']);
    expect(offered(at(one('loom').id, 'kaue'), one('loom').id)).not.toContain('weave_basket');
    expect(offered(at(one('loom').id, 'yara'), one('loom').id)).toContain('weave_basket');
  });

  it('is worth more than what goes into it', () => {
    for (const { steps } of Object.values(SKILLS)) for (const { needs, makes } of steps) expect(findItem(makes)!.value).toBeGreaterThan(needs.reduce((sum, [id, count]) => sum + findItem(id)!.value * count, 0));
  });

  it('has its materials within a walk of home, before the flood', () => {
    const { state } = newWorld('yara');
    for (const [who, type] of [['yara', 'aruma'], ['kaue', 'clay_bank']] as const) {
      const { body } = state.agents[who];
      const near = objects.filter((object) => object.type === type).sort((a, b) => Math.hypot(a.x - body.x, a.z - body.z) - Math.hypot(b.x - body.x, b.z - body.z))[0];
      const far = Math.hypot(near.x - body.x, near.z - body.z);
      expect(far, type).toBeLessThan(200);
      expect(findPath(body, { x: near.standX, z: near.standZ }, { level: state.world.waterLevel }), type).toBeTruthy();
    }
  });
});
