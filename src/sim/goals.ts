/* ================================================================== */
/*  The seven goals and the roads to them (data/goals.ts). Every open  */
/*  road moves on by itself as its steps are met, whichever one the    */
/*  player is following. The first road walked to its end ties the     */
/*  goal's knot, and enough knots bring the last chapters of the story. */
/* ================================================================== */

import { AFTER, FEVER_SWIFT_HOURS } from '../data/chapters';
import { FEVER_AFTER_HOURS, GOALS, KNOTS, type GoalDef, type Route } from '../data/goals';
import { RULES } from '../data/rules';
import { narrate } from './config';
import { progressOf, stepMet, type Place } from './deeds';
import { addJournal } from './interactions';
import { bumpStat, flagKey } from './stats';
import { storyObjective } from './story';
import { floodPeakHours } from './water';
import { placesFor } from './whereTo';
import { CHAR_IDS, type CharId, type GameState, type WorldEvent } from './types';

type Emit = (event: WorldEvent) => void;

/* ------------------------------ Reading ---------------------------- */

const routeOf = (id: string | undefined): { goal: GoalDef; route: Route } | null => {
  for (const goal of GOALS) for (const route of goal.routes) if (route.id === id) return { goal, route };
  return null;
};

export function knotsTied(state: GameState): number {
  return GOALS.filter(({ id }) => state.goals.done[id]).length;
}

export function goalDone(state: GameState, goalId: string): boolean {
  return state.goals.done[goalId] !== undefined;
}

/** Whether a road can be walked now, or why it cannot. */
export function seasonOf(state: GameState, route: Route): 'open' | 'later' | 'past' {
  const crested = state.clock.hours >= floodPeakHours();
  if (route.until === 'crest' && crested) return 'past';
  if (route.from === 'crested' && !(crested && state.story)) return 'later';
  if (route.from === 'fever' && !((state.flags['story.fever'] ?? 0) > 0)) return 'later';
  return 'open';
}

const stepIndex = (state: GameState, route: Route): number => state.goals.roads[route.id]?.step ?? 0;
const sinceOf = (state: GameState, route: Route): number => state.goals.roads[route.id]?.since ?? 0;

/** The road the player is following: the one they picked, or else the one furthest along of the first goal still open. */
export function followed(state: GameState, charId: CharId): { goal: GoalDef; route: Route } | null {
  const picked = routeOf(state.goals.follow[charId]);
  const open = (goal: GoalDef): Route[] => (goalDone(state, goal.id) ? [] : goal.routes.filter((route) => seasonOf(state, route) === 'open'));
  if (picked && open(picked.goal).includes(picked.route)) return picked;
  const goal = [...(picked ? [picked.goal] : []), ...GOALS].find((entry) => open(entry).length > 0);
  if (!goal) return null;
  const share = (route: Route): number => stepIndex(state, route) / route.steps.length;
  return { goal, route: open(goal).reduce((a, b) => (share(b) > share(a) ? b : a)) };
}

/** Follows this road from now on. Its goal is shown under the clock, and its places on the map. */
export function follow(state: GameState, charId: CharId, routeId: string): void {
  if (routeOf(routeId)) state.goals.follow[charId] = routeId;
}

export interface Asked {
  /** Prose ids for the heading and the line under it. */
  titleId: string;
  textId: string;
  /** How far along, for steps that count. Empty otherwise. */
  progress: string;
  /** Where it can be got on with, the nearest first. Empty for what has no one place, such as waiting for dawn. */
  marks: Place[];
  /** The road it belongs to, if it is not the story that asks. */
  routeId: string | null;
}

/** What is asked of the player right now, for the screen and the map: the story if it has something to ask, or else the road they follow. */
export function askedNow(state: GameState): Asked | null {
  const { playerChar: charId, story } = state;
  if (!charId) return null;
  const chapter = storyObjective(state);
  const free = !story || story.chapter === 'cord' || story.chapter === AFTER;
  if (chapter && !free) return { titleId: `chapter_${chapter.chapterId}_title`, textId: `step_${chapter.stepId}`, progress: chapter.progress, marks: chapter.marks, routeId: null };
  const on = followed(state, charId);
  const step = on?.route.steps[stepIndex(state, on.route)];
  if (!on || !step) return null;
  const since = sinceOf(state, on.route);
  return { titleId: `goal_${on.goal.id}_title`, textId: `step_${step.id}`, progress: progressOf(state, charId, step, since), marks: placesFor(state, charId, step, since), routeId: on.route.id };
}

export interface RouteView {
  id: string;
  season: 'open' | 'later' | 'past';
  /** Shown as the one being followed. */
  followed: boolean;
  /** Which road tied the knot. */
  tied: boolean;
  steps: Array<{ id: string; state: 'done' | 'now' | 'ahead'; progress: string }>;
}

export interface GoalView {
  id: string;
  done: boolean;
  routes: RouteView[];
}

/** Every goal and every road to it, for the goals panel. */
export function goalsView(state: GameState): GoalView[] {
  const charId = state.playerChar;
  if (!charId) return [];
  const on = followed(state, charId);
  return GOALS.map((goal) => {
    const done = state.goals.done[goal.id];
    return {
      id: goal.id,
      done: done !== undefined,
      routes: goal.routes.map((route) => {
        const at = stepIndex(state, route);
        const season = seasonOf(state, route);
        const steps = route.steps.map((step, index) => {
          const now = index === at && !done && season === 'open';
          return { id: step.id, state: index < at ? 'done' as const : now ? 'now' as const : 'ahead' as const, progress: now ? progressOf(state, charId, step, sinceOf(state, route)) : '' };
        });
        return { id: route.id, season, followed: on?.route === route, tied: done?.route === route.id, steps };
      }),
    };
  });
}

/* ------------------------------ Moving on -------------------------- */

/** What tying a knot changes, beyond the strength and warmth every one of them gives. */
const TIED: Record<string, (state: GameState, charId: CharId, route: Route) => void> = {
  // Whoever knows the other is coming goes the right way.
  trail: (state) => {
    state.world.trailResonance = Math.max(state.world.trailResonance, RULES.resonanceGoal);
  },
  bluff: (state, charId) => bumpStat(state, charId, 'communityTrust', 1),
  port: (state, charId) => bumpStat(state, charId, 'communityTrust', 1),
  quarrel: (state, charId) => bumpStat(state, charId, 'communityTrust', 1),
  fever: (state, charId) => {
    const came = state.flags['story.fever'] ?? 0;
    const swift = came === 0 || state.clock.hours - came <= FEVER_SWIFT_HOURS;
    for (const id of CHAR_IDS) state.flags[flagKey(id, 'fever_swift')] = swift ? 1 : 0;
    bumpStat(state, charId, 'communityTrust', swift ? 2 : 1);
  },
  forest: (state, charId) => bumpStat(state, charId, 'trailResonance', 1),
};

/** Marks a goal as done and lets the scenes know of it. */
function mark(state: GameState, goalId: string, routeId: string): void {
  state.goals.done[goalId] = { route: routeId, hours: state.clock.hours };
  for (const id of CHAR_IDS) state.flags[flagKey(id, `knot_${goalId}`)] = 1;
}

function tie(state: GameState, charId: CharId, goal: GoalDef, route: Route, emit: Emit): void {
  mark(state, goal.id, route.id);
  for (const id of CHAR_IDS) {
    bumpStat(state, id, 'endurance', KNOTS.endurance);
    bumpStat(state, id, 'personal.warmth', 1);
  }
  TIED[goal.id]?.(state, charId, route);
  addJournal(state, 'event', `knot_${route.id}`);
  const count = knotsTied(state);
  const vars = { goal: narrate(`goal_${goal.id}_title`), count: String(count), needed: String(KNOTS.needed) };
  emit({ type: 'goal', targetId: goal.id, value: count, proseId: count < KNOTS.needed ? 'toast_knot' : count === KNOTS.needed ? 'toast_knot_enough' : 'toast_knot_more', vars });
  if (route.closes && state.story) emit({ type: 'scene', sceneId: route.closes });
}

/** Takes one road as far as it goes. True once it has reached its end. */
function walk(state: GameState, charId: CharId, goal: GoalDef, route: Route, emit: Emit): boolean {
  // What was so before the road was first looked at is not news.
  const fresh = state.goals.roads[route.id] === undefined;
  const road = (state.goals.roads[route.id] ??= { step: 0, since: state.clock.hours });
  const from = road.step;
  while (road.step < route.steps.length) {
    const here = road.step;
    let settled = route.steps.length - 1;
    while (settled > here && !(route.steps[settled].settles && stepMet(state, charId, route.steps[settled], road.since))) settled -= 1;
    if (settled > here) road.step = settled + 1;
    else if (stepMet(state, charId, route.steps[here], road.since)) road.step += 1;
    else break;
    road.since = state.clock.hours;
  }
  if (road.step >= route.steps.length) return true;
  if (road.step > from && !fresh) emit({ type: 'goal', targetId: goal.id, proseId: 'toast_goal_step', vars: { goal: narrate(`goal_${goal.id}_title`) } });
  return false;
}

/** The fever, some hours after the crest. If both towns were ready for it, it never takes hold. */
function stepFever(state: GameState, emit: Emit): void {
  const chapter = state.story?.chapter;
  if ((chapter !== 'cord' && chapter !== AFTER) || goalDone(state, 'fever') || (state.flags['story.fever'] ?? 0) > 0) return;
  if (state.clock.hours < floodPeakHours() + FEVER_AFTER_HOURS) return;
  state.flags['story.fever'] = state.clock.hours;
  addJournal(state, 'event', 'fever_comes');
  emit({ type: 'scene', sceneId: 'fever_opens' });
}

/** Call about twice a second while the game is being played. */
export function stepGoals(state: GameState, emit: Emit): void {
  const charId = state.playerChar;
  if (!charId || state.phase !== 'playing') return;
  stepFever(state, emit);
  // Once the gravel bar is out of the water the weir can be built, whether or not a knot still hangs on it.
  const weir = routeOf('weir')!.route;
  if (seasonOf(state, weir) === 'open' && stepMet(state, charId, weir.steps[0], 0)) state.flags['story.weir_open'] = 1;
  for (const goal of GOALS) {
    if (goalDone(state, goal.id)) continue;
    const route = goal.routes.find((entry) => seasonOf(state, entry) === 'open' && walk(state, charId, goal, entry, emit));
    if (route) tie(state, charId, goal, route, emit);
  }
}

/* ------------------------------ Old saves -------------------------- */

/** The chapters as they were before there were goals, in order, and the goal and road each of them has become. */
const OLD_CHAPTERS: ReadonlyArray<readonly [chapter: string, goal: string | null, road: string]> = [
  ['other_tide', 'trail', 'call'], ['roof', 'home', 'roof'], ['fever', 'fever', 'cure'], ['quiet', null, ''], ['weir', 'quarrel', 'weir'], ['joining', null, ''], [AFTER, null, ''],
];

/** Ties the knots of someone who had already walked those chapters, and puts them back on the road where they were. */
export function adoptOldStory(state: GameState): void {
  const { story } = state;
  if (!story) return;
  const at = OLD_CHAPTERS.findIndex(([chapter]) => chapter === story.chapter);
  OLD_CHAPTERS.forEach(([chapter, goal, road], index) => {
    if (goal === null || index >= at) return;
    if (chapter === 'other_tide' && story.path !== 'ending_c') return;
    if (chapter === 'roof' && story.path === 'ending_a') return;
    mark(state, goal, road);
  });
  if (story.chapter === 'fever') state.flags['story.fever'] = story.began;
  if (['roof', 'fever', 'quiet', 'weir'].includes(story.chapter)) Object.assign(story, { chapter: 'cord', step: 0, since: state.clock.hours, began: state.clock.hours });
}
