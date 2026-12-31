import { describe, expect, it } from 'vitest';
import { AFTER, CHAPTERS } from '../src/data/chapters';
import { GOALS } from '../src/data/goals';
import { ISLAND } from '../src/data/places';
import { getProse } from '../src/data/prose';

const hasProse = (id: string): boolean => getProse(id) !== undefined;
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { findObject, getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { getScene } from '../src/sim/scenes';
import { standingHeight } from '../src/sim/state';
import { beginStory, chaptersFor, currentStep, storyObjective } from '../src/sim/story';
import { noteGift } from '../src/sim/deeds';
import { askedNow, goalDone } from '../src/sim/goals';
import { floodPeakHours, peakWaterLevel, waterLevelAt } from '../src/sim/water';
import type { CharId, EndingId, WorldEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { act, newWorld, run } from './helpers';

/** A game that has just reached an ending, with both lovers standing by the island fire. */
function ended(id: EndingId, playerChar: CharId = 'yara'): World {
  const world = newWorld(playerChar);
  const { state } = world;
  const fire = findObject('island_fire')!;
  for (const [who, dx] of [['yara', 0], ['kaue', 1.5]] as const) Object.assign(state.agents[who].body, { x: fire.standX + dx, z: fire.standZ + 1, y: standingHeight(fire.standX + dx, fire.standZ + 1) });
  state.characters[playerChar].inventory.length = 0;
  // The feather the macaws drop at sunrise would only confuse the counting.
  state.flags.wonders_macaw_feather = 1;
  state.clock.hours = floodPeakHours();
  state.ending = { id, converged: id !== 'ending_c', coda: 'tender' };
  state.phase = 'ended';
  return world;
}

const pack = (world: World): string[] => world.state.characters[world.state.playerChar!].inventory;
const scenes = (events: WorldEvent[]): string[] => events.filter((event) => event.type === 'scene').map((event) => event.sceneId ?? '');
const step = (world: World): string => currentStep(world.state)?.id ?? `(${world.state.story?.chapter})`;
/** The step a road to a goal has come to, and what is asked for on it. */
const roadStep = (world: World, roadId: string): string => GOALS.flatMap((goal) => goal.routes).find((route) => route.id === roadId)!.steps[world.state.goals.roads[roadId]?.step ?? 0]?.id ?? '(done)';
/** Puts the player at a step of a road, with it just begun. */
const putOn = (world: World, roadId: string, at: number): void => {
  world.state.goals.roads[roadId] = { step: at, since: world.state.clock.hours };
  world.state.goals.follow.yara = roadId;
};
const asked = (world: World) => askedNow(world.state)!;
const choices = (world: World, targetId: string): string[] => {
  const player = world.state.agents[world.state.playerChar!];
  const target = describeTarget(world.state, targetId, standingHeight)!;
  return affordancesFor(world.state, player, target).map((entry) => entry.id);
};

describe('the story after the flood', () => {
  it('has words, scenes and somewhere to go for every chapter and step', () => {
    const world = newWorld();
    for (const chapter of CHAPTERS) {
      for (const id of [`chapter_${chapter.id}_title`, `chapter_${chapter.id}`, `chapter_${chapter.id}_done`]) expect(hasProse(id), id).toBe(true);
      for (const scene of [chapter.opens, chapter.closes]) if (scene) expect(getScene(scene), scene).toBeDefined();
      for (const entry of chapter.steps) {
        expect(hasProse(`step_${entry.id}`), entry.id).toBe(true);
        for (const mark of entry.marks ?? []) expect(mark === 'island' || findObject(mark) !== undefined || world.state.agents[mark] !== undefined, mark).toBe(true);
      }
    }
    for (const scene of CHAPTERS.flatMap((chapter) => [chapter.opens, chapter.closes])) {
      for (const beat of getScene(scene ?? '')?.beats ?? []) if (beat.proseId) expect(hasProse(beat.proseId), beat.proseId).toBe(true);
    }
  });

  it('goes on differently from each ending: the harder the ending, the longer the road', () => {
    const road = (id: EndingId): string[] => {
      const world = ended(id);
      beginStory(world.state);
      return chaptersFor(world.state).map((chapter) => chapter.id);
    };
    expect(road('ending_a')).toEqual(['cord', 'quiet', 'joining']);
    expect(road('ending_b')).toEqual(['cord', 'quiet', 'joining']);
    expect(road('ending_c')).toEqual(['other_tide', 'cord', 'quiet', 'joining']);
  });

  it('does not begin before an ending, and takes the game up again after one', () => {
    const early = newWorld();
    expect(beginStory(early.state)).toBe(false);
    expect(early.state.story).toBeNull();
    const world = ended('ending_a');
    expect(beginStory(world.state)).toBe(true);
    expect(world.state.phase).toBe('playing');
    expect(beginStory(world.state)).toBe(false);
    const events = run(world, 1.2);
    expect(scenes(events)).toContain('cord_opens');
    expect(events.some((event) => event.type === 'story' && event.proseId === 'step_tie_knots')).toBe(true);
    expect(storyObjective(world.state)?.stepId).toBe('tie_knots');
  });

  it('lets the river fall after the crest, slowly, and not all the way', () => {
    const peak = floodPeakHours();
    expect(waterLevelAt(peak + 6)).toBe(peakWaterLevel());
    expect(waterLevelAt(peak + 30)).toBeLessThan(peakWaterLevel());
    expect(waterLevelAt(peak + 30)).toBeGreaterThan(waterLevelAt(peak + 40));
    expect(waterLevelAt(peak + 400)).toBeCloseTo(1.2, 5);
  });

  it('sends the other one back across the water after the lonely ending, and brings them in with the dawn', () => {
    const world = ended('ending_c');
    const { state } = world;
    beginStory(state);
    const partner = state.agents.kaue;
    expect(Math.hypot(partner.body.x - ISLAND.x, partner.body.z - ISLAND.z)).toBeGreaterThan(200);
    run(world, 1.2);
    // Already on the island, so the first thing asked is the fire.
    run(world, 1.2);
    expect(step(world)).toBe('feed_beacon');
    act(world, 'island_driftwood', 'take_firewood');
    act(world, 'island_fire', 'feed_fire');
    expect(step(world)).toBe('drum_call');
    act(world, 'drum_root', 'drum');
    expect(step(world)).toBe('keep_watch');
    // The partner stays away all night, however long the player waits.
    expect(Math.hypot(partner.body.x - ISLAND.x, partner.body.z - ISLAND.z)).toBeGreaterThan(200);
    state.clock.hours += 14;
    const events = run(world, 1.2);
    expect(scenes(events)).toContain('reunion');
    expect(Math.hypot(partner.body.x - ISLAND.x, partner.body.z - ISLAND.z)).toBeLessThan(ISLAND.arriveRadius);
    expect(state.story?.chapter).toBe('cord');
    // Lighting the fire and drumming was itself a goal reached.
    expect(goalDone(state, 'trail')).toBe(true);
  });

  it('raises a shelter in three stages, each taking wood and fibre', () => {
    const world = ended('ending_b');
    beginStory(world.state);
    run(world, 1.2);
    expect(roadStep(world, 'roof')).toBe('gather_roof');
    pack(world).push('palm_fibre', 'palm_fibre', 'palm_fibre');
    for (let i = 0; i < 3; i += 1) act(world, 'island_driftwood', 'take_firewood', undefined, 6);
    run(world, 1);
    expect(roadStep(world, 'roof')).toBe('raise_roof');
    expect(choices(world, 'island_shelter')).toEqual(['build_shelter', 'look_shelter']);
    for (let stage = 1; stage <= 3; stage += 1) {
      act(world, 'island_shelter', 'build_shelter', undefined, 8);
      expect(world.state.flags['story.roof']).toBe(stage);
    }
    expect(pack(world)).toEqual([]);
    run(world, 1);
    expect(roadStep(world, 'roof')).toBe('seed_pen');
    expect(choices(world, 'island_shelter')).toEqual(['rest_shelter']);
    // Nothing to build with means nothing built.
    world.state.flags['story.roof'] = 0;
    act(world, 'island_shelter', 'build_shelter', undefined, 8);
    expect(world.state.flags['story.roof']).toBe(0);
  });

  it('ties the knot for a home with a seeded pen and a cooked meal', () => {
    const world = ended('ending_b');
    const { state } = world;
    beginStory(state);
    run(world, 1.2);
    putOn(world, 'roof', 2);
    pack(world).push('mussels', 'mussels', 'mussels', 'firewood');
    act(world, 'shell_pen_island', 'seed_pen', undefined, 14);
    expect(roadStep(world, 'roof')).toBe('first_meal');
    const events = act(world, 'island_fire', 'cook', 'mussels', 14);
    expect(pack(world)).toContain('steamed_mussels');
    expect(scenes(events)).toContain('roof_done');
    expect(state.goals.done.home?.route).toBe('roof');
  });

  it('asks for the pen on the island, whatever was seeded elsewhere before', () => {
    const world = ended('ending_b');
    const { state } = world;
    const elsewhere = getLayout().objects.find((object) => object.type === 'shell_pen' && object.id !== 'shell_pen_island')!;
    state.flags[`pen_${elsewhere.id}`] = 1;
    beginStory(state);
    run(world, 1.2);
    putOn(world, 'roof', 2);
    run(world, 1.2);
    expect(roadStep(world, 'roof')).toBe('seed_pen');
    state.flags.pen_shell_pen_island = 1;
    run(world, 1.2);
    expect(roadStep(world, 'roof')).toBe('first_meal');
  });

  it('shares the catch only with fish given after the weir was emptied', () => {
    const world = ended('ending_a');
    const { state } = world;
    beginStory(state);
    noteGift(state, 'piaba', 'taina');
    noteGift(state, 'piaba', 'yacy');
    state.clock.hours += 1;
    putOn(world, 'weir', 4);
    run(world, 1.2);
    expect(roadStep(world, 'weir')).toBe('share_catch');
    expect(asked(world)).toMatchObject({ progress: '0/2' });
    expect(asked(world).marks).toHaveLength(2);
    noteGift(state, 'tucunare', 'taina');
    expect(asked(world)).toMatchObject({ progress: '1/2' });
    expect(asked(world).marks).toHaveLength(1);
    noteGift(state, 'surubim', 'yacy');
    run(world, 1.2);
    expect(state.goals.done.quarrel?.route).toBe('weir');
  });

  it('counts what is given to whom, and is swift or slow about the fever', () => {
    for (const [hours, swift] of [[10, 1], [60, 0]] as const) {
      const world = ended('ending_a');
      const { state } = world;
      beginStory(state);
      state.clock.hours += 7;
      expect(scenes(run(world, 1.2))).toContain('fever_opens');
      state.goals.follow.yara = 'cure';
      pack(world).push('remedy', 'remedy', 'copaiba_oil');
      run(world, 1.2);
      run(world, 1.2);
      expect(roadStep(world, 'cure')).toBe('carry_cure');
      expect(asked(world).marks).toHaveLength(2);
      const trust = state.world.communityTrust;
      const near = (id: string): void => void Object.assign(state.agents.yara.body, { x: state.agents[id].body.x + 1, z: state.agents[id].body.z, y: state.agents[id].body.y });
      near('yacy');
      act(world, 'yacy', 'give', 'remedy', 5);
      expect(asked(world).progress).toBe('1/3');
      expect(asked(world).marks).toHaveLength(1);
      near('ubirajara');
      act(world, 'ubirajara', 'give', 'copaiba_oil', 5);
      expect(roadStep(world, 'cure')).toBe('carry_cure');
      state.clock.hours += hours;
      near('ubirajara');
      const events = act(world, 'ubirajara', 'give', 'remedy', 5);
      expect(scenes(events)).toContain('fever_breaks');
      expect(state.flags['yara.fever_swift']).toBe(swift);
      expect(state.world.communityTrust).toBeGreaterThanOrEqual(trust + 1 + swift);
      expect(state.goals.done.fever?.route).toBe('cure');
    }
  });

  it('builds a weir once the bar is out of the water, and the weir fills by itself', () => {
    const world = ended('ending_a');
    const { state } = world;
    beginStory(state);
    expect(choices(world, 'ford_weir')).toEqual(['look_weir']);
    run(world, 1.2);
    expect(roadStep(world, 'weir')).toBe('water_falls');
    state.clock.hours = floodPeakHours() + 60;
    run(world, 1.2);
    expect(roadStep(world, 'weir')).toBe('gather_weir');
    pack(world).push('palm_fibre', 'palm_fibre', 'palm_fibre', 'firewood', 'firewood', 'firewood');
    run(world, 1.2);
    const bar = findObject('ford_weir')!;
    Object.assign(state.agents.yara.body, { x: bar.standX + 1, z: bar.standZ, y: standingHeight(bar.standX + 1, bar.standZ) });
    expect(choices(world, 'ford_weir')).toEqual(['build_weir']);
    for (let stage = 1; stage <= 3; stage += 1) act(world, 'ford_weir', 'build_weir', undefined, 6);
    expect(state.flags['story.weir']).toBe(3);
    expect(roadStep(world, 'weir')).toBe('empty_weir');
    act(world, 'ford_weir', 'empty_weir', undefined, 6);
    expect(pack(world)).toHaveLength(3);
    expect(roadStep(world, 'weir')).toBe('share_catch');
    // Emptied, it needs time.
    const before = pack(world).length;
    act(world, 'ford_weir', 'empty_weir', undefined, 6);
    expect(pack(world)).toHaveLength(before);
    state.clock.hours += 6;
    pack(world).length = 0;
    act(world, 'ford_weir', 'empty_weir', undefined, 6);
    expect(pack(world)).toHaveLength(3);
  });

  it('ends with a feast of three dishes, and leaves the world open afterwards', () => {
    const world = ended('ending_b');
    const { state } = world;
    beginStory(state);
    state.story = { ...state.story!, chapter: 'joining', step: -1 };
    run(world, 1.2);
    expect(step(world)).toBe('gather_feast');
    pack(world).push('grilled_tucunare', 'steamed_mussels');
    run(world, 1.2);
    expect(step(world)).toBe('gather_feast');
    expect(choices(world, 'island_feast')).toEqual(['look_feast']);
    pack(world).push('farinha');
    run(world, 1.2);
    expect(step(world)).toBe('lay_feast');
    const events = act(world, 'island_feast', 'lay_feast', undefined, 10);
    expect(pack(world)).toEqual([]);
    expect(scenes(events)).toContain('joining');
    expect(state.story?.chapter).toBe(AFTER);
    expect(storyObjective(state)).toBeNull();
    expect(state.phase).toBe('playing');
    expect(run(world, 3).filter((event) => event.type === 'story' || event.type === 'scene' || event.type === 'ending')).toEqual([]);
  });

  it('keeps the other lover close on foot, and in the same canoe on the water', () => {
    const world = ended('ending_a');
    const { state } = world;
    beginStory(state);
    const [player, partner] = [state.agents.yara, state.agents.kaue];
    const post = findObject('island_post')!;
    act(world, 'island_post', 'read_sign', undefined, 1);
    Object.assign(player.body, { x: post.standX, z: post.standZ, y: standingHeight(post.standX, post.standZ) });
    run(world, 14);
    expect(Math.hypot(partner.body.x - player.body.x, partner.body.z - player.body.z)).toBeLessThan(4.5);
    const canoe = Object.keys(state.canoes)[0];
    Object.assign(player.body, { mode: 'canoe', canoeId: canoe, x: ISLAND.x + 60, z: ISLAND.z + 60, y: state.world.waterLevel });
    state.canoes[canoe].riderId = player.id;
    run(world, 0.5);
    expect(partner.body.mode).toBe('canoe');
    expect(Math.hypot(partner.body.x - player.body.x, partner.body.z - player.body.z)).toBeLessThan(1.6);
  });

  it('survives a save in the middle of a chapter, and an old save with no story in it', () => {
    const world = ended('ending_b');
    beginStory(world.state);
    run(world, 1.2);
    world.state.flags['story.roof'] = 2;
    const loaded = deserialize(serialize(world.state))!;
    expect(loaded.story).toEqual(world.state.story);
    expect(loaded.flags['story.roof']).toBe(2);
    const old = JSON.parse(serialize(newWorld().state));
    delete old.story;
    expect(deserialize(JSON.stringify(old))!.story).toBeNull();
  });
});
