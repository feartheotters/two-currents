import { describe, expect, it } from 'vitest';
import { GOALS } from '../src/data/goals';
import { apart, WORLD_HALF } from '../src/data/planet';
import { LANDMARKS } from '../src/data/places';
import { RESIDENTS } from '../src/data/residents';
import { askedNow, follow, seasonOf } from '../src/sim/goals';
import { getLayout } from '../src/sim/layout';
import { stepMet } from '../src/sim/deeds';
import { flagKey } from '../src/sim/stats';
import { placesFor } from '../src/sim/whereTo';
import { newWorld } from './helpers';
import type { CharId } from '../src/sim/types';

const ROADS = GOALS.flatMap(({ routes }) => routes);
/** Steps that are met by waiting, or by what the forest chooses to show. */
const NO_PLACE = ['sign_answered', 'water_falls', 'nurse_night', 'camp_night', 'camp_dawn', 'wonder_one', 'wonder_three'];

const at = (who: CharId, road: string, step = 0) => {
  const world = newWorld(who);
  const { state } = world;
  follow(state, who, road);
  state.goals.roads[road] = { step, since: state.clock.hours };
  return { world, state, me: state.agents[who].body, places: () => askedNow(state)!.marks };
};

describe('where a goal is', () => {
  it('has a place for every step of every road, for both lovers, but for those that have none', () => {
    for (const who of ['yara', 'kaue'] as const) {
      const { state } = newWorld(who);
      const without = ROADS.flatMap(({ steps }) => steps).filter((step) => !stepMet(state, who, step, state.clock.hours) && placesFor(state, who, step, state.clock.hours).length === 0).map(({ id }) => id);
      expect([...new Set(without)].sort(), who).toEqual([...NO_PLACE].sort());
    }
  });

  it('follows the road that is picked', () => {
    const { state, places } = at('yara', 'port_hull');
    expect(seasonOf(state, ROADS.find(({ id }) => id === 'port_hull')!)).toBe('open');
    expect(places()[0].name).toBe('Canoe on the stocks');
    follow(state, 'yara', 'camp');
    expect(askedNow(state)).toMatchObject({ routeId: 'camp' });
    expect(places().map(({ name }) => name).sort()).toEqual(['Hanging gourds', 'Rolled mats']);
  });

  it('goes with a person who moves', () => {
    const { state, places } = at('yara', 'bluff_friends', 2);
    Object.assign(state.agents.taina.body, { x: 12, z: -34 });
    expect(places()).toEqual([{ x: 12, z: -34, name: 'Tainá' }]);
    state.agents.taina.body.x = 20;
    expect(places()[0].x).toBe(20);
  });

  it('marks those still to be won over, and leaves out friends', () => {
    const { state, places, me } = at('yara', 'bluff_friends');
    const town = RESIDENTS.filter(({ settlement }) => settlement === 'ita_mirim');
    for (const { id } of town) state.agents[id].relationships.yara = 0;
    expect(places()).toHaveLength(town.length);
    const [first, second] = places();
    expect(apart(first, me)).toBeLessThanOrEqual(apart(second, me));
    state.agents[town[0].id].relationships.yara = 40;
    expect(places()).toHaveLength(town.length - 1);
    expect(places().map(({ name }) => name)).not.toContain(state.agents[town[0].id].name);
  });

  it('moves on as things are found, and from what is needed to where it is used', () => {
    const { state, places } = at('yara', 'bluff_healer');
    const pack = state.characters.yara.inventory;
    expect(places().map(({ name }) => name).sort()).toEqual(['Copaíba oil', 'Healing herbs']);
    pack.push('herbs');
    expect(places().map(({ name }) => name)).toEqual(['Copaíba oil']);
    state.goals.roads.bluff_healer.step = 2;
    expect(places()[0].name).toBe('Mortar and pestle');
    pack.splice(0);
    expect(places()[0].name).toBe('Healing herbs');
  });

  it('passes over what has been picked clean, and posts that have been read', () => {
    const herbs = at('yara', 'ready');
    const [first] = herbs.places();
    const bunch = getLayout().objects.find(({ type, x, z }) => type === 'herbs' && x === first.x && z === first.z)!;
    herbs.state.flags[`ready_${bunch.id}`] = herbs.state.clock.hours + 5;
    expect(herbs.places()[0]).not.toEqual(first);

    const posts = at('yara', 'carvings', 1);
    const read = posts.places()[0];
    const carved = getLayout().objects.find(({ type, x, z }) => type === 'carved_post' && x === read.x && z === read.z)!;
    expect(carved).toBeDefined();
    for (const id of ['carving_frog', 'carving_flood', 'carving_boto']) posts.state.flags[flagKey('yara', `read_${id}`)] = 1;
    expect(posts.places()).toHaveLength(1);

    const signs = at('yara', 'read', 1);
    expect(signs.places()).toHaveLength(2);
    const ford = LANDMARKS.find(({ id }) => id === 'ford')!;
    const post = getLayout().objects.filter(({ type }) => type === 'post').sort((a, b) => apart(a, ford) - apart(b, ford))[0];
    signs.state.clues.push({ id: 'test', anchorId: post.id, author: 'kaue', type: 'buriti_knot', meaning: 'by_water', placedAt: 0, discovered: true });
    expect(signs.places()).toHaveLength(1);
    expect(apart(signs.places()[0], ford)).toBeGreaterThan(1);
  });

  it('measures the shortest way round the world', () => {
    const { state, places, me } = at('yara', 'trade');
    const [near, far] = RESIDENTS.filter(({ settlement }) => settlement === 'igapo_acu').map(({ id }) => state.agents[id]);
    for (const { id } of RESIDENTS) Object.assign(state.agents[id].body, { x: 0, z: 0 });
    Object.assign(me, { x: WORLD_HALF - 10, z: 0 });
    Object.assign(near.body, { x: -WORLD_HALF + 10, z: 0 });
    Object.assign(far.body, { x: WORLD_HALF - 200, z: 0 });
    for (const { id } of RESIDENTS) state.agents[id].relationships.yara = 90;
    expect(places()[0].name).toBe(near.name);
  });
});
