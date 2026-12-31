import { describe, expect, it } from 'vitest';
import { AFTER, GIFT_GROUPS, KNOTS_NEEDED, type Goal } from '../src/data/chapters';
import { FEVER_AFTER_HOURS, GOALS, KNOTS, WONDERS, type Route } from '../src/data/goals';
import { AFFORDANCE_TABLE } from '../src/data/affordances';
import { findItem, findTool } from '../src/data/items';
import { LANDMARKS, ISLAND } from '../src/data/places';
import { getProse } from '../src/data/prose';
import { RESIDENTS } from '../src/data/residents';
import { CARVINGS } from '../src/data/uses';
import { welcomeIn } from '../src/sim/interactions';
import { noteGift, stamp } from '../src/sim/deeds';
import { askedNow, follow, followed, goalsView, knotsTied, seasonOf, stepGoals } from '../src/sim/goals';
import { findObject, getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { getScene } from '../src/sim/scenes';
import { standingHeight } from '../src/sim/state';
import { flagKey, partnerOf } from '../src/sim/stats';
import { beginStory } from '../src/sim/story';
import { SURPRISES } from '../src/sim/surprises';
import { floodPeakHours, waterLevelAt } from '../src/sim/water';
import type { CharId, GameState, WorldEvent } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

const ROADS = GOALS.flatMap((goal) => goal.routes.map((route) => ({ goal, route })));
const LOVER_IDS: CharId[] = ['yara', 'kaue'];

/** Puts the state as it would be once this goal had been done, by the things the game itself records. */
function fulfil(state: GameState, me: CharId, goal: Goal): void {
  const mine = state.characters[me];
  const put = (x: number, z: number): void => void Object.assign(state.agents[me].body, { mode: 'foot', x, z, y: standingHeight(x, z) });
  if ('carry' in goal) mine.inventory = [...mine.inventory, ...Array<string>(goal.count).fill(goal.carry[0])];
  else if ('flag' in goal) state.flags[goal.flag] = goal.min;
  else if ('gave' in goal) for (const what of goal.gave) {
    const [item, who] = what.split('>');
    noteGift(state, GIFT_GROUPS[item]?.[0] ?? item, who === 'anyone' ? 'taina' : who);
  }
  else if ('at' in goal) put(ISLAND.x, ISLAND.z);
  else if ('fed' in goal) state.flags[`fed_${goal.fed}`] = state.clock.hours + 5;
  else if ('stamp' in goal) stamp(state, goal.stamp);
  else if ('dawn' in goal) state.clock.hours += 24;
  else if ('waterBelow' in goal) state.world.waterLevel = goal.waterBelow - 0.1;
  else if ('signs' in goal) for (let i = 0; i < goal.count; i += 1) {
    state.clues.push({ ...state.clues[0], id: `test_${goal.signs}_${i}`, author: goal.signs === 'read' ? partnerOf(me) : me, discovered: goal.signs !== 'left' });
  }
  else if ('friends' in goal) for (const { id } of RESIDENTS.filter(({ settlement }) => goal.friends === 'any' || settlement === goal.friends).slice(0, goal.count)) state.agents[id].relationships[me] = goal.feeling;
  else if ('feels' in goal) state.agents[goal.feels].relationships[me] = goal.min;
  else if ('did' in goal) {
    state.flags[flagKey(me, `did_${goal.did[0]}`)] = goal.count;
    state.flags[flagKey(me, `at_${goal.did[0]}`)] = state.clock.hours;
  }
  else if ('talked' in goal) for (const id of goal.talked) state.flags[flagKey(me, `talked_${id}`)] = state.clock.hours;
  else if ('traded' in goal) for (const { id } of RESIDENTS.filter(({ settlement }) => settlement === goal.traded).slice(0, goal.count)) state.flags[flagKey(me, `traded_${id}`)] = 1;
  else if ('caught' in goal) state.flags[`caught_${me}`] = goal.caught;
  else if ('tools' in goal) mine.tools.push(...goal.tools);
  else if ('anyTool' in goal) mine.tools.push(goal.anyTool[0]);
  else if ('carvings' in goal) for (const id of CARVINGS.slice(0, goal.carvings)) state.flags[flagKey(me, `read_${id}`)] = 1;
  else if ('wonders' in goal) for (const id of WONDERS.slice(0, goal.wonders)) state.flags[`wonder_${id}`] = 1;
  else throw new Error(`no way to do ${JSON.stringify(goal)}`);
}

/** A game in the season a road asks for. */
function inSeason(me: CharId, route: Route): GameState {
  const { state } = newWorld(me);
  if (route.from) {
    state.clock.hours = floodPeakHours() + FEVER_AFTER_HOURS + 1;
    state.story = { path: 'ending_a', chapter: 'cord', step: 0, since: state.clock.hours, began: state.clock.hours };
    state.flags['story.fever'] = route.from === 'fever' ? state.clock.hours : 0;
  }
  return state;
}

function walk(state: GameState, me: CharId, route: Route): WorldEvent[] {
  const events: WorldEvent[] = [];
  const emit = (event: WorldEvent): void => void events.push(event);
  stepGoals(state, emit);
  for (let at = state.goals.roads[route.id].step; at < route.steps.length; at = state.goals.roads[route.id].step) {
    state.clock.hours += 0.1;
    for (const goal of route.steps[at].goals) fulfil(state, me, goal);
    stepGoals(state, emit);
    expect(state.goals.roads[route.id].step, `${route.id} is stuck at ${route.steps[at].id}`).toBeGreaterThan(at);
  }
  return events;
}

describe('the goals of the journey', () => {
  it('asks for most of them, not all, and gives each at least two roads', () => {
    expect(KNOTS.needed).toBeGreaterThan(GOALS.length / 2);
    expect(KNOTS.needed).toBeLessThan(GOALS.length);
    for (const goal of GOALS) expect(goal.routes.length, goal.id).toBeGreaterThanOrEqual(2);
    // Enough of them can be reached before the solstice, and enough after it, for nobody to be locked out.
    expect(GOALS.filter((goal) => goal.routes.some((route) => !route.from)).length).toBe(GOALS.length);
    expect(GOALS.filter((goal) => goal.routes.some((route) => !route.until)).length).toBe(GOALS.length);
    expect(new Set(ROADS.map(({ route }) => route.id)).size).toBe(ROADS.length);
  });

  it('has words for every goal, road and step, and real things, people and places in them', () => {
    const { state } = newWorld();
    const ids = [
      ...GOALS.flatMap(({ id }) => [`goal_${id}`, `goal_${id}_title`, `joining_knot_${id}`]),
      ...ROADS.flatMap(({ route }) => [`route_${route.id}`, `knot_${route.id}`, ...route.steps.map((step) => `step_${step.id}`)]),
      'toast_knot', 'toast_knot_enough', 'toast_knot_more', 'toast_goal_step', 'fever_comes', 'goals_intro', 'goals_meet', 'goals_cord', 'goals_enough', 'goals_finish', 'goals_won', 'season_crested', 'season_fever', 'season_past',
    ];
    for (const id of ids) expect(getProse(id), id).toBeDefined();
    for (const { route } of ROADS) {
      if (route.closes) expect(getScene(route.closes), route.closes).toBeDefined();
      for (const step of route.steps) {
        for (const mark of [...(step.marks ?? []), ...Object.values(step.marksFor ?? {}).flat()]) {
          expect(mark === 'island' || findObject(mark) || state.agents[mark] || LANDMARKS.some(({ id }) => id === mark), `${step.id}: ${mark}`).toBeTruthy();
        }
        for (const goal of step.goals) {
          if ('did' in goal) for (const id of goal.did) expect(AFFORDANCE_TABLE.some((row) => row.id === id), id).toBe(true);
          if ('carry' in goal) for (const id of goal.carry) expect(findItem(id), id).toBeDefined();
          if ('tools' in goal) for (const id of goal.tools) expect(findTool(id), id).toBeDefined();
          if ('anyTool' in goal) for (const id of goal.anyTool) expect(findTool(id), id).toBeDefined();
          if ('gave' in goal) for (const what of goal.gave) {
            const [item, who] = what.split('>');
            expect(GIFT_GROUPS[item] ?? findItem(item), what).toBeDefined();
            expect(who === 'anyone' || state.agents[who], what).toBeTruthy();
          }
        }
      }
    }
  });

  it('counts wonders the game really has, and has a post for each of the four carvings', () => {
    for (const id of WONDERS) expect(id === 'giant_fish' || id === 'samauma_knock' || SURPRISES.some((surprise) => surprise.id === id), id).toBe(true);
    const told = getLayout().objects.filter((object) => object.type === 'carved_post').map(({ id }) => CARVINGS[[...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % CARVINGS.length]);
    expect(new Set(told).size).toBe(CARVINGS.length);
  });

  it('lets either lover walk every road to its end, and ties one knot for it', () => {
    for (const me of LOVER_IDS) for (const { goal, route } of ROADS) {
      const state = inSeason(me, route);
      const events = walk(state, me, route);
      expect(state.goals.done[goal.id], `${me} ${route.id}`).toBeDefined();
      expect(events.some((event) => event.type === 'goal' && event.targetId === goal.id && event.value), route.id).toBe(true);
      const knots = events.filter((event) => event.type === 'goal' && event.targetId === goal.id && event.value).length;
      expect(knots, route.id).toBe(1);
    }
  });

  it('moves every road on by itself, whichever one is followed', () => {
    const world = newWorld('yara');
    const { state } = world;
    follow(state, 'yara', 'port_hull');
    run(world, 2.5);
    expect(followed(state, 'yara')?.route.id).toBe('port_hull');
    expect(askedNow(state)).toMatchObject({ titleId: 'goal_port_title', textId: 'step_hull_work' });
    for (const id of ['ubirajara', 'moacir', 'taina']) state.agents[id].relationships.yara = 40;
    const events = run(world, 1.2);
    expect(state.goals.roads.bluff_friends.step).toBe(1);
    expect(events.some((event) => event.type === 'goal' && event.targetId === 'bluff')).toBe(true);
    expect(followed(state, 'yara')?.route.id).toBe('port_hull');
    follow(state, 'yara', 'no_such_road');
    expect(followed(state, 'yara')?.route.id).toBe('port_hull');
  });

  it('goes on to another goal once the one being followed is done', () => {
    const { state } = newWorld('yara');
    follow(state, 'yara', 'read');
    walk(state, 'yara', GOALS[0].routes[0]);
    expect(followed(state, 'yara')?.goal.id).not.toBe('trail');
    expect(goalsView(state)[0]).toMatchObject({ id: 'trail', done: true });
  });

  it('counts things done with the hands in the game, not only on paper', () => {
    const world = newWorld('yara');
    const { state } = world;
    const at = (id: string): void => {
      const spot = findObject(id)!;
      Object.assign(state.agents.yara.body, { x: spot.standX, z: spot.standZ, y: standingHeight(spot.standX, spot.standZ) });
    };
    const loom = getLayout().objects.find((object) => object.type === 'loom')!;
    state.characters.yara.inventory = ['palm_fibre', 'palm_fibre'];
    at(loom.id);
    act(world, loom.id, 'weave', undefined, 8);
    expect(state.goals.roads.bluff_hands.step).toBe(1);
    // With nothing to weave, nothing is counted.
    act(world, loom.id, 'weave', undefined, 4);
    expect(state.flags['yara.did_weave']).toBe(1);
    const mortar = getLayout().objects.find((object) => object.type === 'mortar')!;
    state.characters.yara.inventory = ['herbs'];
    at(mortar.id);
    act(world, mortar.id, 'pound', 'herbs', 8);
    expect(state.flags['yara.did_pound']).toBe(1);
    const hull = getLayout().objects.find((object) => object.type === 'hull')!;
    at(hull.id);
    act(world, hull.id, 'help_hull', undefined, 8);
    expect(state.goals.roads.port_hull.step).toBe(1);
  });

  it('counts the craft of each lover: a basket for one, a pot for the other', () => {
    for (const [me, type, craft, needs] of [['yara', 'loom', 'weave_basket', ['aruma_cane', 'aruma_cane', 'aruma_cane', 'palm_fibre']], ['kaue', 'kiln', 'fire_pot', ['unfired_pot', 'firewood']]] as const) {
      const world = newWorld(me);
      const spot = getLayout().objects.find((object) => object.type === type)!;
      Object.assign(world.state.agents[me].body, { x: spot.standX, z: spot.standZ, y: standingHeight(spot.standX, spot.standZ) });
      world.state.characters[me].inventory = [...needs];
      act(world, spot.id, craft, undefined, 8);
      expect(world.state.goals.roads.bluff_hands.step, craft).toBe(1);
    }
  });

  it('opens a town that has been won over', () => {
    const { state } = newWorld('yara');
    const context = { state, actor: state.agents.yara };
    for (const { id } of RESIDENTS) state.agents[id].relationships.yara = 0;
    expect(welcomeIn(context, 'igapo_acu')).toBe(false);
    state.goals.done.port = { route: 'port_hull', hours: 20 };
    expect(welcomeIn(context, 'igapo_acu')).toBe(true);
    expect(welcomeIn(context, 'ita_mirim')).toBe(false);
  });

  it('closes being ready with the crest, and opens the weir and the sickbeds only after it', () => {
    const road = (id: string): Route => ROADS.find(({ route }) => route.id === id)!.route;
    const { state } = newWorld();
    expect([seasonOf(state, road('ready')), seasonOf(state, road('weir')), seasonOf(state, road('nurse'))]).toEqual(['open', 'later', 'later']);
    const after = inSeason('yara', road('nurse'));
    expect([seasonOf(after, road('ready')), seasonOf(after, road('weir')), seasonOf(after, road('nurse'))]).toEqual(['past', 'open', 'open']);
  });
});

describe('the fever', () => {
  function afterSolstice(): ReturnType<typeof newWorld> {
    const world = newWorld('yara');
    world.state.clock.hours = floodPeakHours();
    world.state.world.waterLevel = waterLevelAt(floodPeakHours());
    world.state.ending = { id: 'ending_a', converged: true, coda: 'tender' };
    world.state.phase = 'ended';
    beginStory(world.state);
    return world;
  }

  it('comes some hours after the crest, once', () => {
    const world = afterSolstice();
    expect(run(world, 1.2).some((event) => event.sceneId === 'fever_opens')).toBe(false);
    world.state.clock.hours += FEVER_AFTER_HOURS;
    expect(run(world, 1.2).filter((event) => event.sceneId === 'fever_opens')).toHaveLength(1);
    expect(run(world, 2).filter((event) => event.sceneId === 'fever_opens')).toHaveLength(0);
  });

  it('never comes to towns that were ready for it', () => {
    const world = afterSolstice();
    world.state.goals.done.fever = { route: 'ready', hours: 30 };
    world.state.clock.hours += FEVER_AFTER_HOURS + 5;
    expect(run(world, 2).some((event) => event.sceneId === 'fever_opens')).toBe(false);
    expect(world.state.flags['story.fever'] ?? 0).toBe(0);
  });
});

describe('finishing the game', () => {
  it('waits for the last knot needed, then moves on to the night and the feast', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.clock.hours = floodPeakHours();
    state.ending = { id: 'ending_b', converged: true, coda: 'tender' };
    state.phase = 'ended';
    for (const { id } of GOALS.slice(0, KNOTS_NEEDED - 1)) state.goals.done[id] = { route: '', hours: 20 };
    beginStory(state);
    run(world, 3);
    expect(state.story?.chapter).toBe('cord');
    state.goals.done[GOALS[KNOTS_NEEDED - 1].id] = { route: '', hours: 70 };
    expect(run(world, 1.2).some((event) => event.sceneId === 'cord_full')).toBe(true);
    expect(state.story?.chapter).toBe('quiet');
    expect(askedNow(state)?.textId).toBe('step_come_home');
  });

  it('tells each council only what was really done', () => {
    const beats = getScene('joining')!.beats;
    for (const { id } of GOALS) expect(beats.find((beat) => beat.proseId === `joining_knot_${id}`)?.when).toMatchObject({ stat: `flag.knot_${id}`, min: 1 });
  });
});

describe('goals and saves', () => {
  it('keeps the roads, the knots and the road followed', () => {
    const { state } = newWorld('kaue');
    follow(state, 'kaue', 'carvings');
    walk(state, 'kaue', GOALS[0].routes[1]);
    expect(deserialize(serialize(state))!.goals).toEqual(state.goals);
  });

  it('gives a story begun before there were goals the knots it had earned', () => {
    const old = (chapter: string, path: 'ending_a' | 'ending_b' | 'ending_c'): GameState => {
      const raw = JSON.parse(serialize(newWorld().state));
      delete raw.goals;
      raw.story = { path, chapter, step: 1, since: 90, began: 88 };
      return deserialize(JSON.stringify(raw))!;
    };
    const weir = old('weir', 'ending_c');
    expect(weir.story?.chapter).toBe('cord');
    expect(Object.keys(weir.goals.done).sort()).toEqual(['fever', 'home', 'trail']);
    expect(knotsTied(old('fever', 'ending_a'))).toBe(0);
    expect(old('fever', 'ending_a').flags['story.fever']).toBe(88);
    expect(old('joining', 'ending_b').story).toMatchObject({ chapter: 'joining', step: 1 });
    expect(old(AFTER, 'ending_a').story?.chapter).toBe(AFTER);
    const early = JSON.parse(serialize(newWorld().state));
    delete early.goals;
    expect(deserialize(JSON.stringify(early))!.goals).toEqual({ roads: {}, done: {}, follow: {} });
  });
});
