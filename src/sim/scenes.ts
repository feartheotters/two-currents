/* ================================================================== */
/*  Scenes: data-driven cinematic sequences. A scene is a list of      */
/*  beats. Each beat may move the camera, show prose, offer choices    */
/*  and change stats. The runner here is pure sequencing; the view     */
/*  moves the camera and the overlay draws the prose.                  */
/* ================================================================== */

import { bumpStat, readStat } from './stats';
import type { ActNumber, CharId, GameState } from './types';

/* ------------------------------ Format ----------------------------- */

export type Framing = 'close' | 'medium' | 'wide' | 'orbit' | 'over_shoulder' | 'high';

export interface CameraBeat {
  /** 'player', 'companion', an agent id, a world object id, or a place key from data/places. */
  target: string;
  framing: Framing;
  /** Seconds the camera takes to settle. Beats with no prose or choice also last this long. */
  duration: number;
}

/** Every field that is present must hold. */
export interface Condition {
  actor?: CharId;
  hasItem?: string;
  stat?: string;
  min?: number;
  max?: number;
}

export interface SceneEffect {
  stat: string;
  delta: number;
}

export interface SceneChoice {
  id: string;
  labelId: string;
  requires?: Condition;
  effects?: SceneEffect[];
  /** Beats played when chosen, before the rest of the scene. */
  then?: SceneBeat[];
}

export interface SceneBeat {
  camera?: CameraBeat;
  proseId?: string;
  imageSlot?: string;
  choices?: SceneChoice[];
  effects?: SceneEffect[];
  when?: Condition;
}

export interface SceneDefinition {
  id: string;
  act: ActNumber;
  title: string;
  beats: SceneBeat[];
  /** Set false to keep a scene out of the replay gallery. */
  gallery?: boolean;
}

/* ----------------------------- Registry ---------------------------- */

export const SCENES = new Map<string, SceneDefinition>();

/** Adds or replaces a scene by id. */
export function registerScene(definition: SceneDefinition): void {
  SCENES.set(definition.id, definition);
}

export function getScene(id: string): SceneDefinition | undefined {
  return SCENES.get(id);
}

export function listScenes(): SceneDefinition[] {
  return [...SCENES.values()].sort((a, b) => a.act - b.act || a.id.localeCompare(b.id));
}

/* ------------------------------ Runner ----------------------------- */

export interface SceneRunner {
  sceneId: string;
  title: string;
  actor: CharId;
  /** Replays show the scene without changing any stat. */
  replay: boolean;
  queue: SceneBeat[];
  current: SceneBeat | null;
  /** The camera beat in force: the last one seen. */
  camera: CameraBeat | null;
  imageSlot: string | null;
  /** Counts beats shown, so the view can tell a new beat from a re-render. */
  step: number;
  finished: boolean;
}

export function conditionPasses(state: GameState, actor: CharId, condition?: Condition): boolean {
  if (!condition) return true;
  if (condition.actor && condition.actor !== actor) return false;
  if (condition.hasItem && !state.characters[actor].inventory.includes(condition.hasItem)) return false;
  if (!condition.stat) return true;
  const value = readStat(state, actor, condition.stat);
  if (condition.min !== undefined && value < condition.min) return false;
  return condition.max === undefined || value <= condition.max;
}

function applyEffects(runner: SceneRunner, state: GameState, effects?: SceneEffect[]): void {
  if (runner.replay || !effects) return;
  effects.forEach((effect) => bumpStat(state, runner.actor, effect.stat, effect.delta));
}

/** Moves to the next beat whose condition holds, applying its effects. */
function next(runner: SceneRunner, state: GameState): SceneRunner {
  const queue = [...runner.queue];
  while (queue.length > 0) {
    const beat = queue.shift();
    if (!beat || !conditionPasses(state, runner.actor, beat.when)) continue;
    applyEffects(runner, state, beat.effects);
    return { ...runner, queue, current: beat, camera: beat.camera ?? runner.camera, imageSlot: beat.imageSlot ?? runner.imageSlot, step: runner.step + 1 };
  }
  return { ...runner, queue, current: null, finished: true };
}

export function beginScene(definition: SceneDefinition, state: GameState, actor: CharId, options: { replay?: boolean } = {}): SceneRunner {
  const runner: SceneRunner = { sceneId: definition.id, title: definition.title, actor, replay: options.replay ?? false, queue: [...definition.beats], current: null, camera: null, imageSlot: null, step: 0, finished: false };
  return next(runner, state);
}

export function isChoiceBeat(runner: SceneRunner): boolean {
  return (runner.current?.choices?.length ?? 0) > 0;
}

/** Moves on from a beat. Does nothing while a choice is open. */
export function advanceScene(runner: SceneRunner, state: GameState): SceneRunner {
  if (runner.finished || isChoiceBeat(runner)) return runner;
  return next(runner, state);
}

export function availableChoices(runner: SceneRunner, state: GameState): SceneChoice[] {
  return (runner.current?.choices ?? []).filter((choice) => conditionPasses(state, runner.actor, choice.requires));
}

/** Picks a choice: applies its effects and queues its beats ahead of the rest. */
export function chooseOption(runner: SceneRunner, state: GameState, choiceId: string): SceneRunner {
  const choice = availableChoices(runner, state).find((entry) => entry.id === choiceId);
  if (!choice) return runner;
  applyEffects(runner, state, choice.effects);
  return next({ ...runner, queue: [...(choice.then ?? []), ...runner.queue] }, state);
}

/** Fast-forwards to the next choice or the end. Effects still apply. */
export function skipScene(runner: SceneRunner, state: GameState): SceneRunner {
  let current = runner;
  while (!current.finished && !isChoiceBeat(current)) current = next(current, state);
  return current;
}
