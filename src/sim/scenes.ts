/* ================================================================== */
/*  Scenes: data-driven cinematic sequences. A scene is a list of      */
/*  beats. Each beat may move the camera, show prose, offer choices    */
/*  and change stats. The runner here is pure sequencing; the view     */
/*  moves the camera and the overlay draws the prose.                  */
/* ================================================================== */

import { bumpStat, readStat } from './stats';
import type { ActNumber, AnimKey, CharId, GameState, Nudity } from './types';

/* ------------------------------ Format ----------------------------- */

export type Framing = 'close' | 'medium' | 'wide' | 'orbit' | 'over_shoulder' | 'high';

export interface CameraBeat {
  /** 'player', 'companion', an agent id, a world object id, or a place key from data/places. */
  target: string;
  framing: Framing;
  /** Seconds the camera takes to settle. Beats with no prose or choice also last this long. */
  duration: number;
  /** A close shot on a staged scene. Used instead of target and framing, and always a straight cut. */
  lens?: Lens;
}

/* ------------------------------ Staging ---------------------------- */
/*  A staged scene borrows the world: it puts both lovers on marks at   */
/*  a spot of its own, sets the hour and the water, and gives it all    */
/*  back at the end. Places on a set are measured from its middle:      */
/*  `right` along the shore, and `out` over the water.                  */

export interface SetPoint {
  right: number;
  out: number;
}

export type BodyPart = 'face' | 'chest' | 'hand_l' | 'hand_r';

export interface Lens {
  /** What the picture is centred on: the middle of these, or a place on the set. */
  on: Array<{ who: CharId; part: BodyPart }> | (SetPoint & { up: number });
  /** Where the camera stands around it, in radians. 0 is out on the water looking back at the land. */
  angle: number;
  /** Metres from the subject, and above it. */
  distance: number;
  rise: number;
  /** Metres of the world across the short side of the screen, so it frames the same on a phone and a desktop. */
  size: number;
  /** Radians a second around the subject, and metres a second toward it. */
  drift?: number;
  push?: number;
}

/** Where a hand rests. `held` is hands joined between two people face to face, and `beside` the same for two side by side. The rest are on the partner. */
export type HandRest = 'held' | 'beside' | 'cheek' | 'shoulder' | 'arm' | 'over_hand';

/** How someone holds themselves, on top of their animation. */
export interface Hold {
  /** Radians forward from the hips. */
  lean?: number;
  /** What the face is turned to. */
  gaze?: 'partner' | 'hands' | 'water';
  /** Radians the head is tipped down from that, and to its own left. */
  bow?: number;
  tip?: number;
  hands?: Partial<Record<'l' | 'r', HandRest>>;
  /** Seconds a hand takes to get there. 0 if it is there from the start. */
  reach?: number;
  /** 0 open, 1 shut. */
  eyes?: number;
  smile?: number;
}

export interface Mark extends SetPoint {
  /** Radians from facing out over the water, turning right. */
  turn: number;
  anim: AnimKey;
  nudity: Nudity;
  /** Metres of water the person stands in. Left out, they stand on the ground. */
  depth?: number;
  hold?: Hold;
}

export interface StageSet {
  x: number;
  z: number;
  /** The way out over the water, as a yaw. */
  facing: number;
  /** Hour of the day. */
  hour: number;
  waterLevel: number;
  /** A camp fire, there only for the scene. `power` is 1 for an ordinary fire. */
  fire?: SetPoint & { power: number };
  cast: Record<CharId, Mark>;
}

/** Every field that is present must hold. */
export interface Condition {
  actor?: CharId;
  hasItem?: string;
  /** The actor carries something, whatever it is. */
  anyItem?: boolean;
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
  /** Puts the lovers on their marks. Stays until another set, or the end of the scene. */
  stage?: StageSet;
  /** Brings the screen to black for this beat. */
  dark?: boolean;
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
  /** The set in force: the last one seen. */
  stage: StageSet | null;
  /** Counts beats shown, so the view can tell a new beat from a re-render. */
  step: number;
  finished: boolean;
}

export function conditionPasses(state: GameState, actor: CharId, condition?: Condition): boolean {
  if (!condition) return true;
  if (condition.actor && condition.actor !== actor) return false;
  if (condition.hasItem && !state.characters[actor].inventory.includes(condition.hasItem)) return false;
  if (condition.anyItem && state.characters[actor].inventory.length === 0) return false;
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
    return { ...runner, queue, current: beat, camera: beat.camera ?? runner.camera, imageSlot: beat.imageSlot ?? runner.imageSlot, stage: beat.stage ?? runner.stage, step: runner.step + 1 };
  }
  return { ...runner, queue, current: null, finished: true };
}

export function beginScene(definition: SceneDefinition, state: GameState, actor: CharId, options: { replay?: boolean } = {}): SceneRunner {
  const runner: SceneRunner = { sceneId: definition.id, title: definition.title, actor, replay: options.replay ?? false, queue: [...definition.beats], current: null, camera: null, imageSlot: null, stage: null, step: 0, finished: false };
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
