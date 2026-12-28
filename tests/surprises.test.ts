import { ITEMS } from '../src/data/items';
import { describe, expect, it } from 'vitest';
import { ISLAND, ROUTES } from '../src/data/places';
import { getProse } from '../src/data/prose';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { polylineDistance } from '../src/sim/math';
import { advanceScene, beginScene, chooseOption, getScene, isChoiceBeat, availableChoices, type SceneBeat } from '../src/sim/scenes';
import { AFTERMATH, isRaining, SURPRISES } from '../src/sim/surprises';
import { groundHeight } from '../src/sim/terrain';
import { settlementAt } from '../src/sim/useObjects';
import type { World } from '../src/sim/world';
import type { GameState, WorldEvent } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

/** A place deep in the forest, outside both towns, optionally near the ridge trail. */
function inTheWoods(onRidge: boolean): { x: number; z: number } {
  const trees = getLayout().trees.filter((tree) => tree.species === 'canopy' && settlementAt(tree.x, tree.z) === null && groundHeight(tree.x, tree.z) > 4);
  const spot = trees.find((tree) => (polylineDistance(tree.x, tree.z, ROUTES.ridge) < 20) === onRidge && trees.filter((other) => Math.hypot(other.x - tree.x, other.z - tree.z) < 12).length >= 5);
  if (!spot) throw new Error('no woods');
  return { x: spot.x + 1.5, z: spot.z + 1.5 };
}

const wonders = (events: WorldEvent[]): string[] => events.flatMap((event) => (event.type === 'surprise' && event.targetId ? [event.targetId] : []));
const scenes = (events: WorldEvent[]): string[] => events.flatMap((event) => (event.type === 'scene' && event.sceneId ? [event.sceneId] : []));

function at(world: World, hours: number, where: { x: number; z: number } | string): WorldEvent[] {
  world.state.clock.hours = hours;
  teleport(world.state, 'yara', where);
  return run(world, 2.2);
}

/** Plays a scene through, taking one choice, and applies what follows from it. */
function choose(world: World, sceneId: string, choiceId: string): WorldEvent[] {
  const { state } = world;
  const scene = getScene(sceneId);
  if (!scene) throw new Error(sceneId);
  let runner = beginScene(scene, state, 'yara');
  for (let i = 0; i < 20 && !runner.finished; i += 1) runner = isChoiceBeat(runner) ? chooseOption(runner, state, choiceId) : advanceScene(runner, state);
  expect(runner.finished).toBe(true);
  return run(world, 1.2);
}

describe('surprises', () => {
  it('lights the forest floor on a dark night away from the fires, once', () => {
    const world = newWorld('yara');
    const { state } = world;
    const woods = inTheWoods(false);
    expect(wonders(at(world, 10, woods))).toEqual([]);
    const warmth = state.characters.yara.personal.warmth;
    expect(wonders(at(world, 22, woods))).toEqual(['night_glow']);
    expect(state.flags.glow_until).toBeGreaterThan(state.clock.hours);
    expect(state.characters.yara.personal.warmth).toBe(warmth + 1);
    expect(state.journal.some((entry) => entry.proseId === 'wonder_night_glow')).toBe(true);
    expect(wonders(run(world, 3))).toEqual([]);
  });

  it('brings the jaguar to look, later the same night, and she takes fresh fish', () => {
    const world = newWorld('yara');
    const { state } = world;
    const woods = inTheWoods(false);
    at(world, 22, woods);
    state.characters.yara.inventory = ['acai_berries', 'tucunare'];
    const events = at(world, 24.5, woods);
    expect(wonders(events)).toEqual(['jaguar_eyes']);
    expect(events.find((event) => event.type === 'surprise')?.proseId).toBe('wonder_jaguar_took');
    expect(state.characters.yara.inventory).toEqual(['acai_berries']);
    expect(state.flags.eyes_until).toBeGreaterThan(state.clock.seconds);
    expect(Math.hypot(state.flags.eyes_x - woods.x, state.flags.eyes_z - woods.z)).toBeCloseTo(12, 0);
    // Not again for most of a day, and never by a fed fire.
    expect(wonders(run(world, 4))).toEqual([]);
  });

  it('keeps the night away from anyone resting by a fire they have fed', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.flags.fed_island_fire = 1e9;
    expect(wonders(at(world, 22, 'island_fire'))).toEqual([]);
  });

  it('rains on the second afternoon, wears at anyone out in it, and comforts anyone under a roof', () => {
    const world = newWorld('yara');
    const { state } = world;
    expect(isRaining(state)).toBe(false);
    state.characters.yara.stats.endurance = 5;
    expect(wonders(at(world, 38, 'island_post'))).toEqual(['rain_squall']);
    expect(isRaining(state)).toBe(true);
    const wet = state.characters.yara.stats.endurance;
    run(world, 6);
    expect(state.characters.yara.stats.endurance).toBeLessThan(wet);
    const roof = getLayout().buildings[0];
    teleport(state, 'yara', { x: roof.x, z: roof.z });
    const dry = state.characters.yara.stats.endurance;
    run(world, 6);
    expect(state.characters.yara.stats.endurance).toBeGreaterThan(dry);
    state.clock.hours = 41.5;
    expect(isRaining(state)).toBe(false);
    expect(wonders(run(world, 3))).not.toContain('rain_squall');
  });

  it('drops a feather on the island at sunrise, if there is room for it', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = ITEMS.slice(0, 8).map(({ id }) => id);
    expect(wonders(at(world, 6.5, { x: ISLAND.x - 8, z: ISLAND.z - 8 }))).toEqual([]);
    state.characters.yara.inventory = [];
    expect(wonders(run(world, 1.5))).toEqual(['macaw_feather']);
    expect(state.characters.yara.inventory).toEqual(['macaw_feather']);
  });

  it('answers a root drummed at midnight, and marks the landing of a great fish', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.clock.hours = 23.6;
    teleport(state, 'yara', 'drum_root');
    const events = act(world, 'drum_root', 'drum', undefined, 3);
    expect(wonders(events)).toContain('samauma_knock');
    expect(state.world.trailResonance).toBe(1);
    state.flags['yara.landed_pirarucu'] = 1;
    expect(wonders(run(world, 1.2))).toEqual(['giant_fish']);
    state.flags['yara.landed_pirarucu'] = 1;
    expect(wonders(run(world, 1.2))).toEqual([]);
  });

  it('shows backward tracks on the ridge by day, and the three ways to answer them', () => {
    const ridge = inTheWoods(true);
    const start = (): World => {
      const world = newWorld('yara');
      expect(scenes(at(world, 11, ridge))).toEqual(['curupira']);
      expect(scenes(run(world, 2))).toEqual([]);
      return world;
    };
    const gift = start();
    gift.state.characters.yara.inventory = ['copaiba_oil', 'firewood', 'tucunare'];
    gift.state.characters.yara.stats.endurance = 3;
    expect(wonders(choose(gift, 'curupira', 'gift'))).toEqual(['curupira']);
    expect(gift.state.characters.yara.inventory).toEqual(['copaiba_oil', 'tucunare']);
    expect(gift.state.characters.yara.stats.endurance).toBe(10);

    const lost = start();
    const before = lost.state.clock.hours;
    choose(lost, 'curupira', 'follow');
    expect(lost.state.clock.hours - before).toBeGreaterThan(1);

    const empty = start();
    empty.state.characters.yara.inventory = [];
    const scene = getScene('curupira');
    if (!scene) throw new Error('no scene');
    let runner = beginScene(scene, empty.state, 'yara');
    runner = advanceScene(runner, empty.state);
    expect(availableChoices(runner, empty.state).map(({ id }) => id)).toEqual(['follow', 'leave']);
  });

  it('turns up an urn at the second dig, to cover or to rob', () => {
    const dig = (): World => {
      const world = newWorld('yara');
      const bank = getLayout().objects.find((object) => object.type === 'clay_bank');
      if (!bank) throw new Error('no clay');
      world.state.characters.yara.inventory = [];
      teleport(world.state, 'yara', { x: bank.standX, z: bank.standZ });
      expect(scenes(act(world, bank.id, 'dig_clay', undefined, 3))).toEqual([]);
      expect(scenes(act(world, bank.id, 'dig_clay', undefined, 3))).toEqual(['urn']);
      expect(scenes(act(world, bank.id, 'dig_clay', undefined, 3))).toEqual([]);
      return world;
    };
    const kept = dig();
    choose(kept, 'urn', 'cover');
    expect([kept.state.world.communityTrust, kept.state.characters.yara.inventory.includes('greenstone_bead')]).toEqual([1, false]);
    const robbed = dig();
    const longing = robbed.state.characters.yara.personal.longing;
    choose(robbed, 'urn', 'take');
    expect([robbed.state.world.communityTrust, robbed.state.characters.yara.inventory.includes('greenstone_bead'), robbed.state.characters.yara.personal.longing]).toEqual([0, true, longing + 1]);
  });

  it('sits a stranger down by the port fire at night, who knows where the other one is', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.clock.hours = 21;
    teleport(state, 'yara', 'landing_hearth');
    expect(scenes(act(world, 'landing_hearth', 'rest', undefined, 2.5))).toContain('stranger');
    const kaue = state.agents.kaue.body;
    state.characters.yara.stats.endurance = 8;
    expect(wonders(choose(world, 'stranger', 'follow'))).toEqual(['stranger']);
    expect(state.map.rumour).toMatchObject({ x: kaue.x, z: kaue.z });
    expect(state.characters.yara.stats.endurance).toBeLessThanOrEqual(5.5);
  });

  it('has words for everything, and every scene choice leads somewhere', () => {
    const said = (state: GameState): string[] => state.journal.map((entry) => entry.proseId);
    for (const id of said(newWorld('yara').state)) expect(getProse(id)).toBeDefined();
    expect(SURPRISES.length + Object.keys(AFTERMATH).length).toBeGreaterThanOrEqual(14);
    expect(new Set(SURPRISES.map((surprise) => surprise.id)).size).toBe(SURPRISES.length);
    const walk = (beats: SceneBeat[]): SceneBeat[] => beats.flatMap((beat) => [beat, ...(beat.choices ?? []).flatMap((choice) => walk(choice.then ?? []))]);
    for (const id of ['curupira', 'urn', 'stranger']) {
      const scene = getScene(id);
      if (!scene) throw new Error(id);
      for (const beat of walk(scene.beats)) {
        if (beat.proseId) expect(getProse(beat.proseId)?.text.length, beat.proseId).toBeGreaterThan(20);
        for (const choice of beat.choices ?? []) {
          expect(getProse(choice.labelId), choice.labelId).toBeDefined();
          expect(choice.then?.length, choice.id).toBeGreaterThan(0);
          for (const effect of choice.effects ?? []) if (effect.stat.startsWith('flag.')) expect(AFTERMATH[effect.stat.slice(5)], effect.stat).toBeDefined();
        }
      }
    }
    for (const id of ['night_glow', 'jaguar_eyes', 'jaguar_took', 'poraque', 'boto_escort', 'macaw_feather', 'rain', 'samauma_knock', 'giant_fish', 'curupira_gift', 'curupira_followed', 'stranger_hat', 'stranger_followed']) expect(getProse(`wonder_${id}`)?.text.length, id).toBeGreaterThan(40);
  });
});
