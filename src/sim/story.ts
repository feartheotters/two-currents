/* ================================================================== */
/*  The story after the flood crests. Reads the chapters in            */
/*  data/chapters.ts, watches for each step's goals, and moves on.     */
/*  Also here: the other lover walking with the player once they are   */
/*  together, and the things the chapters have you build.              */
/* ================================================================== */

import { gap } from '../data/planet';
import { AFTER, BUILD_COST, BUILD_STAGES, CHAPTERS, FEVER_SWIFT_HOURS, FISH, GARDEN, GRILLED, WEIR, type Chapter, type Goal, type Step } from '../data/chapters';
import { findItem } from '../data/items';
import { ISLAND, SETTLEMENT_SPAWN } from '../data/places';
import { LOVERS } from '../data/residents';
import { CLOCK, RULES } from '../data/rules';
import { registerInteraction, type InteractionContext } from './affordances';
import { NO_MOVE } from './controller';
import { handAt, handle } from './handling';
import { addJournal } from './interactions';
import { findObject } from './layout';
import { boardings, getIn, getOut } from './boating';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkTo } from './mover';
import { nearestPassable } from './nav';
import { whatFits } from './pack';
import { lieDown } from './repose';
import { pick } from './rng';
import { idleTask, playerAgent, standingHeight } from './state';
import { bumpStat, flagKey, partnerOf } from './stats';
import { canFloat, floodPeakHours } from './water';
import { CHAR_IDS, type AgentState, type CharId, type GameState, type MoveCommand, type WorldEvent } from './types';
import { distance } from './math';

type Emit = (event: WorldEvent) => void;

/* ------------------------------ Reading ---------------------------- */

export function chaptersFor(state: GameState): Chapter[] {
  const path = state.story?.path;
  return path ? CHAPTERS.filter((chapter) => chapter.paths.includes(path)) : [];
}

export function currentChapter(state: GameState): Chapter | null {
  return CHAPTERS.find((chapter) => chapter.id === state.story?.chapter) ?? null;
}

/** The step the story is waiting on, if it is waiting on one. */
export function currentStep(state: GameState): Step | null {
  return currentChapter(state)?.steps[state.story?.step ?? -1] ?? null;
}

export function storyDone(state: GameState): boolean {
  return state.story?.chapter === AFTER;
}

/** Marks something as done just now, for a step that asks for it. */
export function stamp(state: GameState, name: string): void {
  state.flags[`stamp.${name}`] = state.clock.hours;
}

function carried(state: GameState, charId: CharId, items: readonly string[]): number {
  return state.characters[charId].inventory.filter((id) => items.includes(id)).length;
}

function onIsland(agent: AgentState): boolean {
  return agent.body.mode === 'foot' && distanceTo(agent, ISLAND.x, ISLAND.z) < ISLAND.arriveRadius;
}

const sunrises = (hours: number): number => Math.floor((hours - CLOCK.sunrise) / 24);
/** Whether something has been given: ever, or only since the step began if the goal asks for that. */
const given = (state: GameState, goal: Extract<Goal, { gave: readonly string[] }>, what: string): boolean => {
  const at = state.flags[`gave.${what.replace('>', '.')}`] ?? 0;
  return at > 0 && (!goal.fresh || at >= (state.story?.since ?? 0));
};

/** How far along a goal is: what is had, and what is wanted. */
function measure(state: GameState, charId: CharId, goal: Goal): [number, number] {
  const story = state.story;
  const player = state.agents[charId];
  if (!story) return [0, 1];
  if ('carry' in goal) return [Math.min(goal.count, carried(state, charId, goal.carry)), goal.count];
  if ('flag' in goal) return [Math.min(goal.min, state.flags[goal.flag] ?? 0), goal.min];
  if ('gave' in goal) return [goal.gave.filter((what) => given(state, goal, what)).length, goal.gave.length];
  if ('at' in goal) return [onIsland(player) ? 1 : 0, 1];
  if ('fed' in goal) return [(state.flags[`fed_${goal.fed}`] ?? 0) > state.clock.hours ? 1 : 0, 1];
  if ('stamp' in goal) return [(state.flags[`stamp.${goal.stamp}`] ?? -1) >= story.since ? 1 : 0, 1];
  if ('dawn' in goal) return [sunrises(state.clock.hours) > sunrises(story.since) ? 1 : 0, 1];
  if ('resting' in goal) return [player.task.kind === 'rest' && player.task.targetId === goal.resting ? 1 : 0, 1];
  return [state.world.waterLevel < goal.waterBelow ? 1 : 0, 1];
}

/** With two players, whoever of them is further along counts. */
function best(state: GameState, charId: CharId, goal: Goal): [number, number] {
  const mine = measure(state, charId, goal);
  const theirs = state.other ? measure(state, partnerOf(charId), goal) : mine;
  return theirs[0] > mine[0] ? theirs : mine;
}

export function goalMet(state: GameState, charId: CharId, goal: Goal): boolean {
  const [have, want] = best(state, charId, goal);
  return have >= want;
}

/** "Palm fibre 2/3 · Firewood 1/3", for the goals that count something. */
function progressOf(state: GameState, charId: CharId, step: Step): string {
  return step.goals
    .map((goal) => {
      const [have, want] = best(state, charId, goal);
      if ('carry' in goal) return `${goal.label ?? findItem(goal.carry[0])?.name ?? ''} ${have}/${want}`.trim();
      return 'flag' in goal || 'gave' in goal ? `${have}/${want}` : '';
    })
    .filter((part) => part !== '')
    .join(' · ');
}

function placeOf(state: GameState, id: string): { x: number; z: number } | null {
  if (id === 'island') return { x: ISLAND.x, z: ISLAND.z };
  const agent = state.agents[id];
  if (agent) return { x: agent.body.x, z: agent.body.z };
  const object = findObject(id);
  return object ? { x: object.x, z: object.z } : null;
}

export interface Objective {
  chapterId: string;
  stepId: string;
  /** How far along, for steps that count. Empty otherwise. */
  progress: string;
  marks: Array<{ x: number; z: number }>;
}

/** What the story is asking for right now, for the screen and the map. */
export function storyObjective(state: GameState): Objective | null {
  const [chapter, step, charId] = [currentChapter(state), currentStep(state), state.playerChar];
  if (!chapter || !step || !charId) return null;
  // Someone who has had everything they were to be given is no longer somewhere to go.
  const gifts = step.goals.flatMap((goal) => ('gave' in goal ? goal.gave.map((what) => ({ what, done: given(state, goal, what) })) : []));
  const waiting = (id: string): boolean => {
    const theirs = gifts.filter(({ what }) => what.endsWith(`>${id}`));
    return theirs.length === 0 || theirs.some(({ done }) => !done);
  };
  const marks = (step.marks ?? []).filter(waiting);
  return { chapterId: chapter.id, stepId: step.id, progress: progressOf(state, charId, step), marks: marks.map((id) => placeOf(state, id)).filter((at): at is { x: number; z: number } => at !== null) };
}

/* ------------------------------ Moving on -------------------------- */

function place(state: GameState, agent: AgentState, at: { x: number; z: number }): void {
  const canoeId = agent.body.canoeId;
  if (canoeId && state.canoes[canoeId]?.riderId === agent.id) state.canoes[canoeId].riderId = null;
  Object.assign(agent.body, { x: at.x, z: at.z, y: standingHeight(at.x, at.z), vx: 0, vy: 0, vz: 0, mode: 'foot', canoeId: null, grounded: true });
  clearPath(agent);
  agent.task = idleTask(at.x, at.z);
}

/** What finishing a chapter changes, beyond the scene it closes with. */
const FINISH: Record<string, (state: GameState, charId: CharId) => void> = {
  other_tide: (state, charId) => {
    // The other one comes ashore by the fire.
    const fire = findObject('island_fire');
    const spot = fire && nearestPassable(fire.standX + 1.6, fire.standZ + 0.8, state.world.waterLevel, 'foot', 10);
    state.flags['story.apart'] = 0;
    const late = state.other && !onIsland(state.agents[charId]) ? charId : partnerOf(charId);
    if (spot && !(state.other && onIsland(state.agents[late]))) place(state, state.agents[late], spot);
    state.world.trailResonance = Math.max(state.world.trailResonance, RULES.resonanceGoal);
  },
  roof: (state) => {
    for (const id of CHAR_IDS) bumpStat(state, id, 'personal.warmth', 1);
  },
  fever: (state, charId) => {
    const swift = state.clock.hours - (state.story?.began ?? 0) <= FEVER_SWIFT_HOURS;
    for (const id of CHAR_IDS) state.flags[flagKey(id, 'fever_swift')] = swift ? 1 : 0;
    bumpStat(state, charId, 'communityTrust', swift ? 2 : 1);
  },
  weir: (state, charId) => bumpStat(state, charId, 'communityTrust', 1),
  joining: (state, charId) => {
    bumpStat(state, charId, 'communityTrust', 1);
    for (const id of CHAR_IDS) bumpStat(state, id, 'personal.warmth', 1);
  },
};

/** Takes the game up again after an ending. The road on depends on which ending it was. */
export function beginStory(state: GameState): boolean {
  const charId = state.playerChar;
  if (!state.ending || state.story || !charId) return false;
  const path = state.ending.id;
  const first = CHAPTERS.find((chapter) => chapter.paths.includes(path));
  if (!first) return false;
  state.story = { path, chapter: first.id, step: -1, since: state.clock.hours, began: state.clock.hours };
  state.phase = 'playing';
  for (const id of CHAR_IDS) state.flags[flagKey(id, `path_${path.slice(-1)}`)] = 1;
  // Two players are where they are. Only a lover nobody plays has to be called.
  if (path === 'ending_c' && !(state.other && state.agents[state.other.charId].kind === 'player')) {
    // They missed each other. The other one is back across the water, and has to be called.
    state.flags['story.apart'] = 1;
    place(state, state.agents[partnerOf(charId)], SETTLEMENT_SPAWN[partnerOf(charId)]);
  }
  return true;
}

/** A canoe left on the bank goes down with the river, so it is still afloat when it is wanted. */
function floatCanoes(state: GameState): void {
  const level = state.world.waterLevel;
  if (state.clock.hours < floodPeakHours()) return;
  for (const canoe of Object.values(state.canoes)) {
    if (canoe.riderId || canFloat(canoe.x, canoe.z, level)) continue;
    search: for (let r = 1.5; r <= 45; r += 1.5) {
      for (let i = 0; i < 16; i += 1) {
        const [x, z] = [canoe.x + Math.cos((i / 16) * Math.PI * 2) * r, canoe.z + Math.sin((i / 16) * Math.PI * 2) * r];
        if (!canFloat(x, z, level)) continue;
        [canoe.x, canoe.z] = [x, z];
        break search;
      }
    }
  }
}

const names = (charId: CharId): Record<string, string> => ({ name: LOVERS[charId].name, partner: LOVERS[partnerOf(charId)].name });

function announce(state: GameState, emit: Emit, chapter: Chapter, step: Step): void {
  addJournal(state, 'note', `step_${step.id}`);
  emit({ type: 'story', targetId: chapter.id, proseId: `step_${step.id}` });
}

/** Call about twice a second while the game is being played. */
export function stepStory(state: GameState, emit: Emit): void {
  const [story, charId] = [state.story, state.playerChar];
  if (!story || !charId || state.phase !== 'playing') return;
  floatCanoes(state);
  const chapter = currentChapter(state);
  if (!chapter) return;
  if (story.step < 0) {
    story.step = 0;
    story.since = story.began = state.clock.hours;
    addJournal(state, 'event', `chapter_${chapter.id}`, names(charId));
    if (chapter.opens) emit({ type: 'scene', sceneId: chapter.opens });
    return announce(state, emit, chapter, chapter.steps[0]);
  }
  const step = chapter.steps[story.step];
  if (!step.goals.every((goal) => goalMet(state, charId, goal))) return;
  story.step += 1;
  story.since = state.clock.hours;
  if (story.step < chapter.steps.length) return announce(state, emit, chapter, chapter.steps[story.step]);
  FINISH[chapter.id]?.(state, charId);
  addJournal(state, 'event', `chapter_${chapter.id}_done`, names(charId));
  if (chapter.closes) emit({ type: 'scene', sceneId: chapter.closes });
  const road = chaptersFor(state);
  story.chapter = road[road.indexOf(chapter) + 1]?.id ?? AFTER;
  story.step = -1;
  if (story.chapter === AFTER) emit({ type: 'story', targetId: AFTER, proseId: 'toast_story_told' });
}

/* --------------------------- Walking together ---------------------- */

const FOLLOW = { walk: 2.6, near: 2.3, far: 3.6, hurry: 11, lost: 44, reaim: 2.5 };

/** Seconds into the paddler's getting in at which the other one starts. */
const BOARD_AFTER = 2.2;

/** Keeps a passenger in the boat, and has them step out after the player. False once there is no way for them to do so. */
function rideAlong(state: GameState, agent: AgentState, player: AgentState): boolean {
  const { body } = agent;
  const canoe = state.canoes[body.canoeId ?? ''];
  if (!canoe) return false;
  const aboard = player.body.canoeId === body.canoeId;
  const rower = aboard ? player.body : canoe;
  Object.assign(body, { x: rower.x, z: rower.z, yaw: rower.yaw, vx: 0, vy: 0, vz: 0 });
  if (body.boat) body.boat.seat = 'bow';
  if (body.boat?.step) return true;
  const leaving = player.body.boat?.step;
  if (aboard ? leaving?.way === 'out' && leaving.t > 1.4 : player.body.mode !== 'canoe') return getOut(state, body);
  return aboard;
}

/** Once they are together, the other lover goes where the player goes: on foot a few steps behind, and in the same canoe. */
export function followPartner(state: GameState, agent: AgentState, dt: number): MoveCommand {
  const player = playerAgent(state);
  if (!player || (state.flags['story.apart'] ?? 0) > 0) return NO_MOVE;
  const { body } = agent;
  const level = state.world.waterLevel;
  const [s, c] = [Math.sin(player.body.yaw), Math.cos(player.body.yaw)];
  if (body.mode === 'canoe' && rideAlong(state, agent, player)) return NO_MOVE;
  if (player.body.mode === 'canoe') {
    const step = player.body.boat?.step;
    const canoe = state.canoes[player.body.canoeId ?? ''];
    if (step?.way === 'in' && canoe) {
      // One at a time: the paddler first, while the other goes round to the bow. After that nobody waits on the bank.
      const [way] = boardings(state, canoe, body, 'bow');
      const there = distanceTo(agent, way.x, way.z) < 0.5;
      if (step.t < 0.1) clearPath(agent);
      if (!there && !hasPath(agent)) walkTo(agent, way.x, way.z, level);
      if (step.t < BOARD_AFTER || !there) return !there && hasPath(agent) ? steerAlongPath(agent, FOLLOW.walk, dt) : NO_MOVE;
    }
    if (step?.way !== 'out' && player.body.canoeId) {
      clearPath(agent);
      const close = distanceTo(agent, player.body.x, player.body.z) < FOLLOW.hurry;
      getIn(state, body, player.body.canoeId, 'bow');
      // Someone too far off to be seen getting in is simply there.
      if (!close && body.boat) body.boat.step = null;
    }
    return NO_MOVE;
  }
  const away = distanceTo(agent, player.body.x, player.body.z);
  if (body.mode === 'canoe' || away > FOLLOW.lost) {
    // Catches up after being left a long way behind, or out in a canoe with no way to step ashore.
    const spot = nearestPassable(player.body.x - s * 2, player.body.z - c * 2, level, 'foot', 14);
    if (spot && player.body.mode === 'foot') place(state, agent, spot);
    return NO_MOVE;
  }
  if (away < FOLLOW.near) {
    clearPath(agent);
    const resting = player.task.kind === 'rest';
    const pose = resting ? player.task.anim : 'idle';
    if ((agent.task.kind === 'rest') !== resting || (resting && agent.task.anim !== pose)) {
      if (pose === 'lie') lieDown(state, agent, 'rest', 1e12);
      else agent.task = { ...idleTask(body.x, body.z), kind: resting ? 'rest' : 'idle', anim: pose, until: resting ? 1e12 : 0 };
    }
    if (!resting) body.yaw = Math.atan2(gap(player.body.x - body.x), gap(player.body.z - body.z));
    return NO_MOVE;
  }
  const moved = distance(agent.task.x, agent.task.z, player.body.x, player.body.z) > FOLLOW.reaim;
  if (player.body.mode === 'foot' && (away > FOLLOW.far || hasPath(agent)) && (!hasPath(agent) || moved)) {
    agent.task = { ...idleTask(player.body.x, player.body.z), kind: 'goto' };
    walkTo(agent, player.body.x, player.body.z, level);
  }
  return hasPath(agent) ? steerAlongPath(agent, away > FOLLOW.hurry ? 4.4 : FOLLOW.walk, dt) : NO_MOVE;
}

/* --------------------------- Things to build ----------------------- */

const say = (context: InteractionContext, proseId: string, vars: Record<string, string> = {}): void => context.emit({ type: 'toast', proseId, vars });

/** One stage of a shelter or a weir: a length of wood and a length of fibre each time. */
const build = (flag: string, prose: string) => (context: InteractionContext): void => {
  const { state, charId } = context;
  const pack = state.characters[charId].inventory;
  const short = BUILD_COST.find(([item, count]) => pack.filter((id) => id === item).length < count);
  if (short) return say(context, 'toast_need', { what: findItem(short[0])?.name ?? short[0] });
  for (const [item, count] of BUILD_COST) for (let i = 0; i < count; i += 1) pack.splice(pack.indexOf(item), 1);
  const stage = Math.min(BUILD_STAGES, (state.flags[flag] ?? 0) + 1);
  state.flags[flag] = stage;
  if (stage === BUILD_STAGES && flag === 'story.weir') state.flags.ready_weir = 0;
  handle(state, context.actor, 'build', 'pole', context.target, { other: 'palm_fibre', targetId: context.target.id });
  say(context, `${prose}_${stage}`);
};

/** The weir fills by itself while the water falls. What is in it is yours to carry off. */
function emptyWeir(context: InteractionContext): void {
  const { state, charId } = context;
  if ((state.flags.ready_weir ?? 0) > state.clock.hours) return say(context, 'toast_weir_filling');
  const caught = whatFits(state, charId, Array.from({ length: WEIR.fish }, () => pick<string>(state.meta, WEIR.catch)));
  if (caught.length === 0) return say(context, 'toast_pack_full');
  state.characters[charId].inventory.push(...caught);
  state.flags.ready_weir = state.clock.hours + WEIR.hours;
  stamp(state, 'weir_catch');
  handle(state, context.actor, 'take', 'piaba', handAt(context.target, context.actor), { targetId: context.target.id });
  context.emit({ type: 'catch', agentId: context.actor.id, targetId: 'piaba', proseId: 'toast_weir_emptied', vars: { count: String(caught.length) } });
}

/** Three dishes on leaves by the fire: from the river, from the shore, from the gardens. */
function layFeast(context: InteractionContext): void {
  const pack = context.state.characters[context.charId].inventory;
  const dishes = [GRILLED, ['steamed_mussels'], GARDEN].map((group) => pack.find((id) => (group as readonly string[]).includes(id)));
  if (dishes.some((dish) => dish === undefined)) return say(context, 'toast_feast_short');
  for (const dish of dishes) pack.splice(pack.indexOf(dish as string), 1);
  context.state.flags['story.feast'] = 1;
  handle(context.state, context.actor, 'lay', dishes[0] as string, handAt(context.target, context.actor), { other: dishes[1], targetId: context.target.id });
  say(context, 'toast_feast_laid');
}

/** Remembers who was given what, and at what hour, for the steps that ask for it. */
export function noteGift(state: GameState, itemId: string, npcId: string): void {
  if (!state.story) return;
  state.flags[`gave.${itemId}.${npcId}`] = state.clock.hours;
  if ((FISH as readonly string[]).includes(itemId)) state.flags[`gave.fish.${npcId}`] = state.clock.hours;
}

export function registerStory(): void {
  registerInteraction('build_shelter', build('story.roof', 'toast_roof'));
  registerInteraction('build_weir', build('story.weir', 'toast_weir'));
  registerInteraction('empty_weir', emptyWeir);
  registerInteraction('lay_feast', layFeast);
}
