/* ================================================================== */
/*  Game loop and glue. Each frame: read input into one intent, send   */
/*  it over the transport, step the world at a fixed rate, place the   */
/*  camera, draw. World events come back over the same transport and   */
/*  are turned into toasts, scenes and sounds here.                    */
/* ================================================================== */

import * as THREE from 'three';
import { CLUE_MEANINGS } from '../data/clues';
import { DISHES } from '../data/dishes';
import { findItem, findTool } from '../data/items';
import { ANIMALS } from '../data/species';
import { CARRIED, isWeapon, QUARRY, type Quarry } from '../data/weapons';
import { nearestLandmark } from '../data/places';
import { apart } from '../data/planet';
import { getProse } from '../data/prose';
import { LOVERS } from '../data/residents';
import { CAMERA, CLOCK, MOTOR, RULES } from '../data/rules';
import type { VoiceId } from '../data/sounds';
import { UI } from '../data/ui';
import { JAGUAR } from '../data/wildlife';
import { compass, hunterOf } from '../sim/wildlife';
import { ASK_FILTER } from '../data/uses';
import { stacksOf } from '../sim/pack';
import { writeDeal, type Deal } from '../sim/trading';
import { affordancesFor, describeTarget, getAffordance, SELF, type Target } from '../sim/affordances';
import { isTorchLit } from '../sim/blazes';
import { canHail, stillWith } from '../sim/attention';
import { watched } from '../sim/boating';
import { clearLayer, setLayer, setUndressed } from '../sim/appearance';
import { applyConfig, config, narrate } from '../sim/config';
import '../sim/content';
import { foesOf, markFromPerch, noteAnimals } from '../sim/combat';
import { spawnNpc, setFlying, teleport } from '../sim/debug';
import { nameOf as heldName, preyAt, preyFor } from '../sim/talons';
import { findMount, mountKind, stageOf, tameOnes } from '../sim/bonds';
import { tapirBelow } from '../sim/herd';
import { isPerched, seatUnder } from '../sim/perching';
import { leapAhead } from '../sim/swing';
import { angleDelta, clamp } from '../sim/math';
import { pushFor } from '../sim/riding';
import { healthShare, weaponOf } from '../sim/fighters';
import { unlockScene } from '../sim/gallery';
import { findObject } from '../sim/layout';
import { hasMap, MAP_TOOL, setPin, toPin } from '../sim/mapping';
import { randomSeed } from '../sim/rng';
import { AFTER } from '../data/chapters';
import { isSnake } from '../data/snakes';
import { GOALS, KNOTS } from '../data/goals';
import { askedNow, follow, knotsTied } from '../sim/goals';
import { beginStory } from '../sim/story';
import { isRaining } from '../sim/surprises';
import { browserStorage, loadGame, saveGame, LATEST_KEY } from '../sim/save';
import { advanceScene, availableChoices, beginScene, chooseOption, getScene, isChoiceBeat, skipScene, type SceneRunner } from '../sim/scenes';
import { companionAgent, createInitialState, playerAgent, standingHeight, startGame } from '../sim/state';
import { ingredientsFor, RAISED_STATS } from '../sim/meals';
import { flagKey, partnerOf } from '../sim/stats';
import { peakWaterLevel, routeStatus, waterLevelAt } from '../sim/water';
import { nearestPassable, readyGround } from '../sim/nav';
import { padIndex, padUnder } from '../sim/pads';
import { approachPoint, createWorld, dayNumber, hourOfDay, stepWorld, submitIntent, type World } from '../sim/world';
import type { BodyMetrics } from '../data/bodies';
import type { AgentState, CharId, GameState, Heat, LayerId, Variant, WorldEvent } from '../sim/types';
import { createView, type View } from '../view/engine';
import { ClearView } from '../view/clearView';
import { lookOut } from '../view/leafMaterial';
import { TravelMark } from '../view/travelMark';
import { gpuName } from '../view/gpu';
import { youngStems } from '../view/planting';
import { SlowWatch, type Device, type GraphicsChoice } from '../view/quality';
import { SoundScape } from './audio';
import { Capture, CAPTURE_HOUR, CAPTURE_SEED, CAPTURE_START, type Autopilot, type CaptureResult } from './capture';
import { GpuTimer } from './gpuTimer';
import { LoadTest, type LoadTestResult } from './loadTest';
import { SharpnessControl } from './sharpness';
import { Coop } from './coop';
import { Cinema, MENU_SHOT_SECONDS, MENU_TOUR } from './cinema';
import { keepPackView, readPackView, type PackView } from './packView';
import { keepChoice, markSlow, readChoice, resolveLevel } from './graphics';
import { Input } from './input';
import { WorldOverlay } from './overlay';
import { describeDevice, heapMb, PerfHud, PerfWindow, type PerfSnapshot } from './perf';
import { nearestFocus, pickAt, placeAt } from './picking';
import { onSet, Stage } from './stage';
import { bumpRevision, pushToast, useUi, type HudSnapshot, type Panel, type RideView, type SceneView } from './store';
import { TalkCamera } from './talkCamera';
import { Veil } from './veil';

const STEP = 1 / 60;
const FAST_STEP = 1 / 30;
const MAX_FRAME = 0.1;
const AUTOSAVE_SECONDS = 25;
const GHOST_CLICK_MS = 350;
const HUD_ROUTES = ['causeway', 'ford', 'ridge', 'igapo_channel'];

export interface Game {
  world: World;
  view: View;
  input: Input;
  fps: number;
}

let game: Game | null = null;
let runner: SceneRunner | null = null;
let beatClock = 0;
let focus: Target | null = null;
let menuShot = -1;
const sceneQueue: Array<{ id: string; replay: boolean }> = [];
const storage = browserStorage();
const sound = new SoundScape();
let cinema: Cinema | null = null;
let coop: Coop | null = null;
/** What the player picked in the scene that is on. A host works the scene out again from these. */
let picked: string[] = [];
const talkCamera = new TalkCamera();
const veil = new Veil();
const stage = new Stage();
const perf = new PerfWindow();
const slowWatch = new SlowWatch();
const sharpness = new SharpnessControl();
let perfHud: PerfHud | null = null;
/** A measurement under way: what plays, the world to go back to, and what to do with the figures. */
let capture: { run: Autopilot; before: GameState; finish: (live: Game) => void } | null = null;
let lastCapture: CaptureResult | null = null;

export function getGame(): Game | null {
  return game;
}

function state(): GameState | null {
  return game?.world.state ?? null;
}

/* ------------------------------ Words ------------------------------ */

function storyVars(current: GameState): Record<string, string> {
  if (!current.playerChar) return {};
  return { name: LOVERS[current.playerChar].name, partner: LOVERS[partnerOf(current.playerChar)].name };
}

function tell(current: GameState, proseId: string, vars: Record<string, string> = {}): string {
  return narrate(proseId, { ...storyVars(current), ...vars });
}

/* ------------------------------ Scenes ----------------------------- */

function sceneView(current: GameState, active: SceneRunner): SceneView {
  const proseId = active.current?.proseId ?? null;
  return {
    sceneId: active.sceneId,
    title: active.title,
    text: proseId ? tell(current, proseId) : '',
    mood: (proseId ? getProse(config.content.variantOf(proseId))?.mood : undefined) ?? 'calm',
    choices: availableChoices(active, current).map((choice) => ({ id: choice.id, label: tell(current, choice.labelId) })),
    dark: active.current?.dark ?? false,
    step: active.step,
  };
}

/** Puts up the set a beat asks for: people on their marks, the fire lit, and a straight cut to it. */
function buildStage(current: GameState, live: Game, active: SceneRunner): void {
  const set = active.stage;
  if (!set || set === stage.set) return;
  const lit = stage.set?.fire;
  stage.build(current, set);
  live.view.characters.pose({ yara: set.cast.yara.hold ?? null, kaue: set.cast.kaue.hold ?? null });
  live.view.cut();
  if (set.fire === lit) return;
  const at = set.fire ? onSet(set, set.fire) : null;
  live.view.camp(at && set.fire ? { ...at, power: set.fire.power } : null);
  sound.moveTo(at ? { ...at, y: standingHeight(at.x, at.z) + 0.2 } : null);
}

function clearStage(live: Game): void {
  live.view.characters.pose(null);
  live.view.camp(null);
  live.view.cut();
  sound.moveTo(null);
}

function finishScene(current: GameState, finished: SceneRunner): void {
  if (stage.set && game) {
    stage.strike(current);
    clearStage(game);
  }
  if (coop?.together) {
    coop.guest?.freeze(false);
    if (!finished.replay) coop.guest?.sceneSeen(finished.sceneId, picked);
    if (sceneQueue.length === 0) coop.watching(false);
  }
  if (!finished.replay) unlockScene(current, finished.sceneId);
  if (!finished.replay && finished.sceneId.startsWith('opening_') && current.playerChar && !hasMap(current, current.playerChar)) pushToast(narrate('hint_map'), 10);
  runner = null;
  cinema?.stop();
  useUi.setState({ scene: null });
  if (current.phase === 'ended' && current.ending?.id === finished.sceneId && !finished.replay) {
    useUi.setState({ ending: { id: current.ending.id, title: finished.title, summary: tell(current, `${finished.sceneId}_summary`), knots: knotsTied(current) } });
  }
  // The last scene of the story after the flood has its own card.
  if (finished.sceneId === 'joining' && current.story && !finished.replay) {
    useUi.setState({ ending: { id: 'joining', title: finished.title, summary: tell(current, `joining_summary_${current.story.path.slice(-1)}`), knots: knotsTied(current) } });
  }
  saveNow(false);
  bumpRevision();
}

/** Shows the runner's current beat, or wraps the scene up. */
function syncScene(): void {
  const current = state();
  if (!current || !runner) return;
  if (runner.finished) return finishScene(current, runner);
  if (runner.stage) coop?.guest?.freeze(true);
  if (game) buildStage(current, game, runner);
  if (runner.camera && runner.camera !== cinema?.current) cinema?.cut(runner.camera);
  beatClock = 0;
  useUi.setState({ scene: sceneView(current, runner) });
}

function startNextScene(): void {
  const current = state();
  const next = sceneQueue.shift();
  if (!current || !next || !current.playerChar) return;
  const definition = getScene(next.id);
  if (!definition) return;
  runner = beginScene(definition, current, current.playerChar, { replay: next.replay });
  picked = [];
  if (coop?.together) coop.watching(true);
  useUi.setState({ wheel: null, panel: null });
  sound.cue('chime');
  syncScene();
}

export function playScene(sceneId: string, options: { replay?: boolean } = {}): boolean {
  if (!getScene(sceneId)) return false;
  sceneQueue.push({ id: sceneId, replay: options.replay ?? false });
  return true;
}

/* ------------------------------ Events ----------------------------- */

const EVENT_CUES: Partial<Record<WorldEvent['type'], 'sign' | 'gift' | 'splash' | 'ui' | 'drum' | 'chime'>> = { clue_placed: 'sign', clue_found: 'sign', stat: 'gift', tool: 'gift', surprise: 'chime', story: 'sign', plunge: 'splash', bite: 'splash', catch: 'gift', drum: 'drum', canoe: 'splash', swept: 'splash', forage: 'ui' };

function handleEvents(events: WorldEvent[]): void {
  const current = state();
  if (!current) return;
  for (const event of events) {
    // In a game for two, some things are only for the other one to know.
    if (event.for && event.for !== current.playerChar) continue;
    if ((event.type === 'scene' || event.type === 'ending') && event.sceneId) playScene(event.sceneId);
    // What the story asks next is already on the screen, under the clock. Only its last word needs saying.
    else if (event.type === 'story' && event.targetId !== AFTER) continue;
    else if (event.type !== 'speech' && event.proseId) pushToast(tell(current, event.proseId, { how: useUi.getState().touch ? UI.whistleTouch : UI.whistleKeys, fly: useUi.getState().touch ? UI.flyTouch : UI.flyKeys, swoop: useUi.getState().touch ? UI.swoopTouch : UI.swoopKeys, drop: useUi.getState().touch ? UI.dropTouch : UI.dropKeys, ...event.vars }), event.type === 'surprise' || event.type === 'story' || (event.type === 'goal' && event.value) || event.proseId.startsWith('hint_') ? 11 : 4.5);
    if (event.type === 'tool' && isWeapon(event.targetId)) {
      actions.wield(event.targetId);
      pushToast(tell(current, 'hint_weapon', { how: useUi.getState().touch ? UI.howTouch : UI.howKeys }), 8);
    }
    if (event.sound && game && game.view.fauna.calls.length < 32) game.view.fauna.calls.push(event.sound);
    if (event.type === 'hurt' && event.agentId && event.agentId === current.playerChar) useUi.setState({ hurt: performance.now() });
    if (event.type === 'surprise' && event.targetId) wonder(event.targetId);
    if (event.type === 'tool' && event.targetId === MAP_TOOL) window.setTimeout(() => useUi.setState({ panel: 'map', wheel: null }), 900);
    if (event.type === 'landing') sound.sample('body_fall');
    const cue = event.type === 'goal' ? (event.value ? 'chime' : 'sign') : EVENT_CUES[event.type];
    if (cue) sound.cue(cue);
  }
  // Blows come many a second, and nothing in the panels changes with them.
  if (events.some(({ type }) => type !== 'fight' && type !== 'hurt' && type !== 'react')) bumpRevision();
}

/** What a surprise sounds like, and whether the screen flashes. */
const WONDER_VOICE: Record<string, VoiceId> = { jaguar_eyes: 'jaguar_growl', boto_escort: 'boto_blow', dolphin_tame: 'boto_blow', tapir_tame: 'tapir_whistle', eagle_tame: 'eagle_scream', tapir_seen: 'tapir_whistle', eagle_seen: 'eagle_scream', stranger: 'boto_blow', macaw_feather: 'macaw_chat', giant_fish: 'boto_dive' };

function wonder(id: string): void {
  if (WONDER_VOICE[id]) sound.sample(WONDER_VOICE[id]);
  if (id === 'samauma_knock') window.setTimeout(() => sound.cue('drum'), 1600);
  if (id === 'poraque') useUi.setState({ flash: performance.now() });
}

/** Makes `next` the live world. Events reach the UI over its transport, as a remote client's would. */
function adoptWorld(next: GameState, world: World = createWorld(next)): void {
  if (!game) return;
  game.world.transport.close();
  game.world = world;
  game.world.transport.onMessage((msg) => {
    if (msg.kind === 'events') handleEvents(msg.events);
  });
  game.world.transport.send({ kind: 'hello', sessionId: next.meta.sessionId });
  applyConfig(next.config);
  if (stage.set) {
    stage.drop();
    clearStage(game);
  }
  runner = null;
  sceneQueue.length = 0;
  focus = null;
  cinema?.stop();
  talkCamera.stop();
  menuShot = -1;
  veil.drop();
  // A game saved at its ending is taken up again from there.
  if (next.phase === 'ended' && !coop?.order({ do: 'goOn' })) beginStory(next);
  const player = playerAgent(next);
  clearView.reset();
  if (player) game.input.yaw = player.body.yaw;
  useUi.setState({ phase: next.phase, playerChar: next.playerChar, heat: next.config.content.heat, scene: null, wheel: null, panel: null, focus: null, ending: null });
  bumpRevision();
}

/* ------------------------------- Save ------------------------------ */

function saveNow(announce: boolean): void {
  const current = state();
  // A performance capture plays in a throwaway world. It must never reach the player's save.
  if (!current || current.phase === 'menu' || capture) return;
  // A room has a save of its own, so the one-player journey stays as it was.
  if (current.other) return coop?.save(stage.offstage(current));
  const saved = saveGame(storage, stage.offstage(current));
  useUi.setState({ hasSave: saved || useUi.getState().hasSave });
  if (announce && saved) pushToast(narrate('toast_saved'));
}

/* ---------------------------- Performance -------------------------- */

export interface PerfHandle {
  /** Rolling five-second figures. */
  snapshot(): PerfSnapshot;
  reset(): void;
  /** Plays the scripted route and resolves with its figures. */
  capture(): Promise<CaptureResult>;
  /** Finds how many more dots this device could draw at 60 frames a second. */
  loadTest(): Promise<LoadTestResult>;
  readonly lastCapture: CaptureResult | null;
}

export const perfHandle: PerfHandle = {
  snapshot: () => perf.snapshot(),
  reset: () => perf.reset(),
  capture: startCapture,
  loadTest: startLoadTest,
  get lastCapture() {
    return lastCapture;
  },
};

export function setPerfHud(on: boolean): void {
  perfHud?.dispose();
  perfHud = on ? new PerfHud() : null;
  if (on) Object.assign(window, { __PERF__: perfHandle });
  useUi.setState({ perfOn: on });
}

/** Plays `run` in a throwaway world, then puts the player's own back and shows the figures. */
function measure<R>(run: Autopilot, start: { x: number; z: number }, report: (live: Game) => R): Promise<R> {
  const live = state();
  const before = live && stage.offstage(live);
  if (!game || !before || capture || before.other) return Promise.reject(new Error('A capture is already running, or the game is not ready.'));
  setPerfHud(true);
  const fresh = startGame(createInitialState(CAPTURE_SEED), 'kaue', CAPTURE_SEED);
  adoptWorld(fresh);
  actions.devSetHour(CAPTURE_HOUR);
  teleport(fresh, 'kaue', start);
  perf.reset();
  sharpness.reset();
  return new Promise((resolve) => {
    capture = {
      run,
      before,
      finish(done) {
        const result = report(done);
        const text = JSON.stringify(result, null, 1);
        useUi.setState({ captureText: text, panel: 'dev' });
        console.info(`[perf capture] ${JSON.stringify(result)}`);
        resolve(result);
      },
    };
  });
}

function startCapture(): Promise<CaptureResult> {
  const run = new Capture();
  return measure(run, CAPTURE_START, ({ view }) => (lastCapture = run.result(describeDevice(view.renderer.getContext()), heapMb(), view.quality, view.characters.isFullDetail)));
}

function startLoadTest(): Promise<LoadTestResult> {
  const { width = 0, height = 0 } = game?.view.renderer.domElement ?? {};
  const run = new LoadTest((width * height) / sharpness.share ** 2);
  return measure(run, run.start, ({ view }) => run.result(describeDevice(view.renderer.getContext()), view.quality));
}

/** Puts the player's own world back and reports. */
function finishCapture(live: Game): void {
  if (!capture) return;
  const { before, finish } = capture;
  capture = null;
  sharpness.reset();
  perf.reset();
  adoptWorld(before);
  finish(live);
}

/* ----------------------------- Graphics ---------------------------- */

function thisDevice(gpu: string): Device {
  return { gpu, touch: window.matchMedia('(pointer: coarse)').matches };
}

function applyGraphics(choice: GraphicsChoice): void {
  if (!game) return;
  const { view } = game;
  const level = resolveLevel(storage, choice, thisDevice(gpuName(view.renderer.getContext())));
  if (level !== view.quality) view.setQuality(level);
  slowWatch.reset();
  sharpness.reset();
  perf.reset();
  useUi.setState({ graphics: { choice, level } });
}

/** If Auto picked High and this device cannot keep up, go down to Low and say so. A player's own choice is left alone. */
function watchGraphics(live: Game, dt: number): void {
  const { choice, level } = useUi.getState().graphics;
  if (choice !== 'auto' || level !== 'high' || capture || !slowWatch.tooSlow(dt, () => perf.snapshot().p50)) return;
  markSlow(storage, gpuName(live.view.renderer.getContext()));
  applyGraphics('auto');
  pushToast(narrate('toast_graphics_low'), 9);
}

/* ------------------------------- Wheel ----------------------------- */

function openWheel(target: Target): void {
  const current = state();
  const player = current ? playerAgent(current) : null;
  if (!current || !player || runner) return;
  const all = affordancesFor(current, player, target).map((entry) => ({ id: entry.id, label: entry.label, glyph: entry.glyph }));
  if (all.length === 0) return;
  // Someone close is greeted by the tap itself, so the wheel holds what can come after a greeting.
  const greeted = target.agent !== null && canHail(current, player, target.agent) && all.length > 1;
  const options = greeted ? all.filter((entry) => entry.id !== 'greet') : all;
  sound.cue('ui');
  useUi.setState({ wheel: { targetId: target.id, label: target.label, sublabel: target.sublabel, greeted, options, ask: null, deal: null, openedAt: performance.now() }, panel: null });
}

function askChoices(current: GameState, affordanceId: string, kind: 'item' | 'meaning'): Array<{ id: string; label: string }> {
  if (kind === 'meaning') return CLUE_MEANINGS.map((meaning) => ({ id: meaning.id, label: tell(current, meaning.leaveLabelId) }));
  const pack = current.playerChar ? current.characters[current.playerChar].inventory : [];
  // Everything for a dish is there: it comes before what can be cooked by itself.
  const dishes = affordanceId === 'cook' ? DISHES.filter((dish) => ingredientsFor(pack, dish)).map(({ id }) => ({ id, label: findItem(id)?.name ?? id })) : [];
  const things = stacksOf(pack).flatMap(({ itemId, count }) => {
    const item = findItem(itemId);
    return item && (ASK_FILTER[affordanceId] ?? (() => true))(item) ? [{ id: itemId, label: count > 1 ? `${item.name} × ${count}` : item.name }] : [];
  });
  return [...dishes, ...things];
}

/** The person being greeted, for as long as the wheel is open on them. */
function attended(): string | null {
  const { wheel } = useUi.getState();
  return wheel?.greeted ? wheel.targetId : null;
}

/** Where to stand to be with a person or at a thing: facing them, or on the bank by a canoe. */
function beside(current: GameState, player: AgentState, target: Target): { x: number; z: number } {
  if (target.agent) return approachPoint(player, target);
  if (target.type === 'lily_pad') return { x: target.x, z: target.z };
  const at = { x: target.standX, z: target.standZ };
  return (target.type === 'canoe' && player.body.mode === 'foot' && nearestPassable(at.x, at.z, current.world.waterLevel, 'foot', 10)) || at;
}

/** A double tap: go to that place, or up to the person or thing that is there. */
function travelTo(x: number, y: number): void {
  const current = state();
  const player = current ? playerAgent(current) : null;
  if (!current || !player || !game || runner || current.phase === 'menu') return;
  const { camera } = game.view.rig;
  const picked = pickAt(current, player, camera, x, y);
  // On a lily pad already, the pad is only ground to walk on.
  const target = picked?.type === 'lily_pad' && padUnder(player.body, current.world.waterLevel)?.index === padIndex(picked.id) ? null : picked;
  // Already face to face, or with a hand on it: the first tap has done all there is to do.
  if (target && (attended() === target.id || player.body.canoeId === target.id || (target.type !== 'lily_pad' && Math.hypot(target.standX - player.body.x, target.standZ - player.body.z) < RULES.interactRange))) return;
  actions.closeWheel();
  game.input.travelTo(target ? beside(current, player, target) : placeAt(current, player, camera, x, y));
}

/* ------------------------------ Actions ---------------------------- */

export const actions = {
  start(charId: CharId): void {
    const current = state();
    if (!current) return;
    sound.start();
    adoptWorld(startGame(current, charId, randomSeed()));
    playScene(`opening_${charId}`);
    window.setTimeout(() => pushToast(narrate('hint_move'), 9), 600);
  },
  /** Opens a room and waits there for the other player. */
  openRoom(charId: CharId): void {
    sound.start();
    void coop?.open(charId);
  },
  joinRoom(code: string): void {
    sound.start();
    void coop?.join(code);
  },
  /** Stops waiting for a room, or for someone to come. */
  leaveRoom(): void {
    coop?.leave();
  },
  /** Looks for the lost host once more. */
  findHost(): void {
    coop?.retry();
  },
  /** Stops looking. The world goes on in this game. */
  carryOn(): void {
    void coop?.carryOn(true);
  },
  /** Lets time pass while the other player rests. */
  letTimePass(): void {
    game?.input.agree();
  },
  continueGame(): void {
    const loaded = loadGame(storage);
    if (!loaded) return pushToast(narrate('toast_no_save'));
    sound.start();
    adoptWorld(loaded);
    pushToast(narrate('toast_loaded'));
  },
  save(): void {
    saveNow(true);
  },
  toMenu(): void {
    const current = state();
    if (!current) return;
    saveNow(false);
    coop?.leave();
    const fresh = createInitialState(randomSeed());
    fresh.config = structuredClone(current.config);
    fresh.gallery = [...current.gallery];
    adoptWorld(fresh);
  },
  /** Closes the ending card. After one of the three endings, the story goes on from it. */
  keepWalking(): void {
    const current = state();
    const asked = coop?.order({ do: 'goOn' }) ?? false;
    if (!asked && current && beginStory(current)) saveNow(false);
    useUi.setState({ ending: null, phase: asked ? 'playing' : current?.phase ?? 'playing' });
    bumpRevision();
  },
  setHeat(heat: Heat): void {
    const current = state();
    if (!current) return;
    current.config.content.heat = heat;
    applyConfig(current.config);
    useUi.setState({ heat });
    if (runner) useUi.setState({ scene: sceneView(current, runner) });
    bumpRevision();
  },
  setGraphics(choice: GraphicsChoice): void {
    keepChoice(storage, choice);
    applyGraphics(choice);
  },
  setPackView(packView: PackView): void {
    keepPackView(storage, packView);
    useUi.setState({ packView });
  },
  toggleMute(): void {
    sound.start();
    sound.setMuted(!sound.muted);
    useUi.setState({ muted: sound.muted });
  },
  openPanel(panel: Panel): void {
    sound.cue('ui');
    useUi.setState((ui) => ({ panel: ui.panel === panel ? null : panel, wheel: null }));
  },
  closeWheel(): void {
    useUi.setState({ wheel: null });
  },
  /** A tap on the wheel's backdrop. Ignores the click that trails the tap which opened it. */
  dismissWheel(): void {
    const wheel = useUi.getState().wheel;
    if (wheel && performance.now() - wheel.openedAt > GHOST_CLICK_MS) useUi.setState({ wheel: null });
  },
  /** A tap anywhere on the open wheel. It may be the second of a double tap whose first one opened it. */
  tapWheel(x: number, y: number, at: number): void {
    if (game?.input.isSecondTap(x, y, at)) travelTo(x, y);
  },
  chooseWheel(affordanceId: string): void {
    const current = state();
    const wheel = useUi.getState().wheel;
    const definition = getAffordance(affordanceId);
    if (!current || !wheel || !definition || !game || performance.now() - wheel.openedAt < GHOST_CLICK_MS) return;
    sound.cue('ui');
    if (definition.ask === 'deal') {
      useUi.setState({ wheel: { ...wheel, deal: affordanceId } });
      return;
    }
    if (definition.ask === 'hearth') {
      useUi.setState({ wheel: null, panel: 'hearths', hearth: wheel.targetId });
      return;
    }
    if (definition.ask) {
      const title = definition.ask === 'meaning' ? UI.whatMeaning : UI.whichItem;
      useUi.setState({ wheel: { ...wheel, ask: { affordanceId, title, choices: askChoices(current, affordanceId, definition.ask) } } });
      return;
    }
    game.input.chooseAffordance(wheel.targetId, affordanceId);
    useUi.setState({ wheel: null });
  },
  chooseAsk(choiceId: string): void {
    const wheel = useUi.getState().wheel;
    if (!wheel?.ask || !game) return;
    sound.cue('ui');
    game.input.chooseAffordance(wheel.targetId, wheel.ask.affordanceId, choiceId);
    useUi.setState({ wheel: null });
  },
  /** Sets out from the hearth the panel was opened at for another. */
  journey(to: string): void {
    const { hearth } = useUi.getState();
    if (!hearth || !game || runner) return;
    sound.cue('ui');
    game.input.chooseAffordance(hearth, 'journey', to);
    useUi.setState({ panel: null, hearth: null });
  },
  /** Strikes the bargain put together on the trade sheet. */
  strikeDeal(deal: Deal): void {
    const wheel = useUi.getState().wheel;
    if (!wheel?.deal || !game) return;
    sound.cue('ui');
    game.input.chooseAffordance(wheel.targetId, wheel.deal, writeDeal(deal));
    useUi.setState({ wheel: null });
  },
  /** The Act key or button: do the one obvious thing, or open the wheel. */
  interact(): void {
    const current = state();
    const player = current ? playerAgent(current) : null;
    if (!current || !player || !game || runner) return;
    if (useUi.getState().wheel) return actions.closeWheel();
    if (!focus) return;
    const options = affordancesFor(current, player, focus);
    const urgent = options.find((option) => option.urgent && !option.ask);
    if (urgent && ['stalk', 'hold'].includes(current.combat.animals[focus.id]?.mode ?? '')) game.input.chooseAffordance(focus.id, urgent.id);
    // The stick takes them down as well, so near the crown this button is for the branch.
    else if ((options.length === 1 && !options[0].ask) || options[0]?.id === 'perch') game.input.chooseAffordance(focus.id, options[0].id);
    else openWheel(focus);
  },
  /** One of the answers to an animal that is hunting the player. */
  face(targetId: string, affordanceId: string): void {
    if (game && !runner) game.input.chooseAffordance(targetId, affordanceId);
  },
  jump(): void {
    game?.input.pressJump();
  },
  attack(): void {
    if (!runner) game?.input.pressAttack();
  },
  /** Takes a weapon in hand, or puts it away with null. */
  wield(weaponId: string | null): void {
    game?.input.wield(weaponId);
    sound.cue('ui');
    window.setTimeout(bumpRevision, 120);
  },
  /** The next weapon the player owns, then bare hands, then the first again. */
  nextWeapon(): void {
    const current = state();
    if (!current?.playerChar || runner) return;
    const { tools } = current.characters[current.playerChar];
    const owned: Array<string | null> = [null, ...CARRIED.filter((id) => tools.includes(id))];
    actions.wield(owned[(owned.indexOf(current.combat.wielding[current.playerChar] ?? null) + 1) % owned.length]);
  },
  /** Up or down on the eagle, while the button is held. */
  hold(way: 'up' | 'down', on: boolean): void {
    game?.input.hold(way, on);
  },
  /** Lights the player's torch, or puts it out. */
  torch(): void {
    const current = state();
    if (current?.playerChar) actions.useOnSelf(isTorchLit(current, current.playerChar) ? 'douse_torch' : 'light_torch');
  },
  /** Sets a small fire ahead of the player, with a torch that burns. */
  setFire(): void {
    const current = state();
    if (current?.playerChar && isTorchLit(current, current.playerChar)) actions.useOnSelf('set_blaze');
  },
  /** Calls whatever is tame. */
  whistle(): void {
    if (!runner) game?.input.pressWhistle();
  },
  toggleSprint(): void {
    if (game) useUi.setState({ sprint: game.input.toggleSprint() });
  },
  advanceScene(): void {
    const current = state();
    if (!current || !runner || isChoiceBeat(runner)) return;
    sound.cue('ui');
    runner = advanceScene(runner, current);
    syncScene();
  },
  skipScene(): void {
    const current = state();
    if (!current || !runner) return;
    runner = skipScene(runner, current);
    syncScene();
  },
  chooseScene(choiceId: string): void {
    const current = state();
    if (!current || !runner) return;
    sound.cue('ui');
    picked.push(choiceId);
    runner = chooseOption(runner, current, choiceId);
    syncScene();
  },
  replayScene(sceneId: string): void {
    playScene(sceneId, { replay: true });
  },
  /** Something done from the pack to yourself: eat, drink from the gourd, unroll the mat. */
  useOnSelf(affordanceId: string, arg?: string): void {
    if (!game || runner) return;
    game.input.chooseAffordance(SELF, affordanceId, arg);
    useUi.setState({ panel: null });
  },
  /** Puts one of a kind on the ground, or all of them. The pack stays open, so that more can follow. */
  drop(itemId: string, all: boolean): void {
    if (!game || runner) return;
    game.input.chooseAffordance(SELF, all ? 'drop_all' : 'drop', itemId);
    sound.cue('ui');
  },
  /** Puts the player's mark on the map, or lifts it with null. */
  setPin(at: { x: number; z: number } | null): void {
    const current = state();
    if (!current) return;
    setPin(current.map, at);
    coop?.order({ do: 'pin', at });
    pushToast(narrate(at ? 'toast_pin_set' : 'toast_pin_cleared'), 2);
    bumpRevision();
  },
  /** Follows a road to a goal: its next step goes under the clock, and its places on the map. */
  follow(road: string): void {
    const current = state();
    if (!current?.playerChar) return;
    follow(current, current.playerChar, road);
    coop?.order({ do: 'follow', road });
    sound.cue('ui');
    bumpRevision();
  },
  wear(layer: LayerId, garmentId: string | null): void {
    const current = state();
    if (!current?.playerChar) return;
    if (garmentId) setLayer(current, current.playerChar, layer, garmentId);
    else clearLayer(current, current.playerChar, layer);
    coop?.order({ do: 'wear', layer, garment: garmentId });
    bumpRevision();
  },
  setUndressed(undressed: boolean): void {
    const current = state();
    if (!current?.playerChar) return;
    setUndressed(current, current.playerChar, undressed);
    coop?.order({ do: 'undress', on: undressed });
    bumpRevision();
  },
  /** Tries proportions on everyone with this body. Null restores data/bodies.ts. */
  devSetMetrics(variant: Variant, metrics: BodyMetrics | null): void {
    game?.view.characters.setMetrics(variant, metrics);
  },
  devToggleFullDetail(): void {
    if (!game) return;
    game.view.characters.setFullDetail(!game.view.characters.isFullDetail);
    bumpRevision();
  },
  togglePerf(): void {
    setPerfHud(!useUi.getState().perfOn);
  },
  runCapture(): void {
    useUi.setState({ panel: null, captureText: null });
    void startCapture();
  },
  runLoadTest(): void {
    useUi.setState({ panel: null, captureText: null });
    void startLoadTest();
  },
  devPlaySound(id: VoiceId): void {
    sound.sample(id);
  },
  devTeleport(place: string): void {
    const current = state();
    if (current?.playerChar) teleport(current, current.playerChar, place);
  },
  devSetHour(hours: number): void {
    const current = state();
    if (!current) return;
    current.clock.hours = hours;
    current.world.waterLevel = waterLevelAt(hours);
  },
  devSpawn(): void {
    const current = state();
    const player = current ? playerAgent(current) : null;
    if (current && player) spawnNpc(current, { x: player.body.x + 1.5, z: player.body.z + 1.5, settlement: player.settlement });
  },
};

/* ------------------------------- HUD ------------------------------- */

function objectiveNow(current: GameState, { body }: AgentState): HudSnapshot['objective'] {
  const asked = askedNow(current);
  const place = asked?.marks[0];
  return asked && { title: tell(current, asked.titleId), text: tell(current, asked.textId), progress: asked.progress, routeId: asked.routeId, place: place ? { ...place, distance: apart(place, body) } : null };
}

/** The way to the map, for someone without one: nothing else can show them where their goal is. */
function mapAt(current: GameState, { body, charId }: AgentState): HudSnapshot['mapAt'] {
  const roll = charId && !hasMap(current, charId) && findObject(`map_roll_${charId}`);
  return roll ? { distance: apart(roll, body), way: compass(body, roll) } : null;
}

function weaponName(id: string | undefined): string | null {
  return id ? findTool(id)?.name ?? null : null;
}

/** Everyone the player is fighting, and any animal that has been hurt and is still there. */
function foeBars(current: GameState): HudSnapshot['foes'] {
  const people = foesOf(current).map(({ id, name }) => ({ id, name, health: healthShare(current, id) }));
  const animals = Object.entries(current.combat.animals)
    .filter(([, { mode, hurtAt }]) => mode === 'charge' || ((mode === 'calm' || mode === 'flee') && hurtAt > current.clock.seconds - 6))
    .map(([id, { species, health }]) => ({ id, name: ANIMALS.find((def) => def.species === species)?.name ?? species, health: health / QUARRY[species as Quarry].health }));
  return [...people, ...animals].slice(0, 3);
}

/** What is hunting the player, and what they can do about it. */
function dangerNow(current: GameState, player: AgentState): HudSnapshot['danger'] {
  const hunter = hunterOf(current, player.charId);
  const target = hunter && describeTarget(current, hunter.id, standingHeight);
  if (!hunter || !target) return null;
  const answers = affordancesFor(current, player, target).filter(({ urgent }) => urgent).map(({ id, label }) => ({ id, label }));
  const { species, mode } = hunter.animal;
  if (isSnake(species)) {
    const held = mode === 'hold' && (species === 'boa' || species === 'anaconda');
    const wet = player.body.mode === 'swim' || hunter.animal.y < current.world.waterLevel + 0.1;
    return {
      id: hunter.id,
      title: held ? UI.snakeHeld[species] : UI.snakeTitles[species],
      advice: held ? UI.snakeHolds : { boa: UI.boaAbove, anaconda: wet ? UI.snakeInWater : UI.snakeOnBank, viper: UI.viperWarns, coral: UI.coralHides }[species],
      nerve: held ? clamp(hunter.animal.nerve ?? 1, 0, 1) : null,
      meter: UI.gripOf,
      answers,
    };
  }
  const jaguar = species === 'jaguar';
  return {
    id: hunter.id,
    title: UI.huntsYou.replace('{animal}', target.label.toLowerCase()),
    meter: UI.boldness,
    advice: jaguar ? UI.facingJaguar : player.body.mode === 'swim' || hunter.animal.y < current.world.waterLevel ? UI.caimanInWater : UI.caimanOnBank,
    nerve: jaguar ? clamp((hunter.animal.nerve ?? 0) / JAGUAR.chases, 0, 1) : null,
    answers,
  };
}

/** The animal that leads the player, for the name over it. */
function guideNow(current: GameState): { x: number; y: number; z: number; text: string } | null {
  const guide = Object.values(current.combat.animals).find((animal) => animal.mode === 'lead' && animal.with === current.playerChar);
  return guide ? { x: guide.x, y: guide.y + 0.35, z: guide.z, text: UI.followIt } : null;
}

/** What dishes are doing for the player, for the bars. */
function raisedNow({ characters, clock }: GameState, charId: CharId): HudSnapshot['raised'] {
  const { raised } = characters[charId];
  return Object.fromEntries(RAISED_STATS.flatMap((stat) => {
    const lift = raised[stat];
    return lift ? [[stat, { by: lift.by, left: Math.max(0, Math.ceil(lift.until - clock.seconds)) }]] : [];
  }));
}

function hudSnapshot(current: GameState, live: Game): HudSnapshot | null {
  const player = playerAgent(current);
  const companion = companionAgent(current);
  if (!player || !current.playerChar || !companion) return null;
  const record = current.characters[current.playerChar];
  const level = current.world.waterLevel;
  return {
    day: dayNumber(current),
    hour: hourOfDay(current),
    waterLevel: level,
    waterPeak: peakWaterLevel(),
    endurance: record.stats.endurance,
    health: record.stats.health,
    raised: raisedNow(current, current.playerChar),
    weapon: weaponName(current.combat.wielding[current.playerChar]),
    armed: record.tools.some(isWeapon),
    foes: foeBars(current),
    danger: dangerNow(current, player),
    resonance: current.world.trailResonance,
    trust: current.world.communityTrust,
    longing: record.personal.longing,
    warmth: record.personal.warmth,
    mode: isPerched(player.body) ? UI.onBranch : player.body.mode,
    torch: isTorchLit(current, current.playerChar),
    dark: hourOfDay(current) < 5.6 || hourOfDay(current) > 17.9,
    whistle: tameOnes(current, current.playerChar).length > 0,
    resting: (current.flags[flagKey(current.playerChar, 'resting')] ?? 0) > 0,
    place: nearestLandmark(player.body.x, player.body.z).name,
    companionPlace: nearestLandmark(companion.body.x, companion.body.z).name,
    routes: HUD_ROUTES.map((id) => {
      const status = routeStatus(id, level, id === 'igapo_channel' ? 'canoe' : 'foot');
      return { id, status: !status.open ? 'closed' : status.submerged && id !== 'igapo_channel' ? 'wading' : 'open' };
    }),
    fps: Math.round(live.fps),
    drawCalls: live.view.renderer.info.render.calls,
    people: live.view.characters.visibleCount,
    x: player.body.x,
    z: player.body.z,
    yaw: player.body.mode === 'canoe' || player.body.mode === 'ride' ? player.body.yaw : live.input.facing,
    hasMap: hasMap(current, current.playerChar),
    pin: toPin(current.map, player.body.x, player.body.z),
    knots: { tied: knotsTied(current), needed: KNOTS.needed, total: GOALS.length },
    before: current.story === null,
    objective: objectiveNow(current, player),
    mapAt: mapAt(current, player),
  };
}

/** What a leap from the vine or the tree they are on would end at. Looked for ten times a second. */
let leapTo: ReturnType<typeof leapAhead> = null;

function updateFocus(current: GameState, live: Game): void {
  const player = playerAgent(current);
  const busy = runner !== null || current.phase === 'menu' || !player;
  const hovered = !busy && live.input.hover ? pickAt(current, player, live.view.rig.camera, live.input.hover.x, live.input.hover.y) : null;
  // Trees are everywhere, so one under the pointer gives way to anything else close to hand.
  focus = busy ? null : hovered && hovered.type !== 'tree' ? hovered : nearestFocus(current, player, live.input.facing) ?? hovered;
  const waiting = attended();
  if (waiting && player && !stillWith(current, player, current.agents[waiting])) actions.closeWheel();
  const previous = useUi.getState().focus;
  if (!focus || !player) {
    if (previous) useUi.setState({ focus: null });
    return;
  }
  const action = affordancesFor(current, player, focus)[0]?.label ?? '';
  if (previous?.id !== focus.id || previous.action !== action) useUi.setState({ focus: { id: focus.id, label: focus.label, sublabel: focus.sublabel, action } });
}

/** What the eagle under the player would take, and what it has. */
function feetView(current: GameState, player: AgentState): Pick<RideView, 'prey' | 'stoops' | 'holds'> {
  const talons = current.talons[player.body.ride?.mount ?? ''];
  const mark = aimOf(current, player);
  return { prey: mark?.name ?? null, stoops: Boolean(talons?.aim), holds: talons?.holds ? heldName(current, talons.holds) : null };
}

/** The thing, animal or person that the eagle is going down on, or would if it were asked. */
function aimOf(current: GameState, player: AgentState): { x: number; y: number; z: number; name: string } | null {
  const talons = current.talons[player.body.ride?.mount ?? ''];
  if (talons?.holds || player.body.mode !== 'ride' || player.body.grounded) return null;
  const prey = talons?.aim ? preyAt(current, talons.aim) : preyFor(current, player);
  return prey && { x: prey.x, y: prey.y + 0.35, z: prey.z, name: describeTarget(current, prey.id, standingHeight)?.label ?? '' };
}

function rideView(current: GameState, live: Game): RideView | null {
  const player = playerAgent(current);
  const ride = player?.body.mode === 'ride' ? player.body.ride : null;
  if (!player || !ride) return null;
  const push = pushFor(player.body);
  return { kind: mountKind(ride.mount) ?? 'boto', flying: mountKind(ride.mount) === 'eagle' && !player.body.grounded, name: ride.trust >= 1 ? findMount(ride.mount)?.name ?? null : null, stage: stageOf(ride.trust), trust: ride.trust, grip: ride.grip, push: push === null ? null : live.input.yaw - push, ...feetView(current, player) };
}

/** On an animal the view comes round behind it by itself, unless the player has just turned it. */
function lookAhead(live: Game, player: AgentState, dt: number): void {
  if (player.body.mode !== 'ride' || performance.now() - live.input.lookedAt < 1400) return;
  live.input.yaw += angleDelta(live.input.yaw, player.body.yaw) * (1 - Math.exp(-1.7 * dt));
}

/* ------------------------------- Loop ------------------------------ */

function stepSimulation(live: Game, frameDt: number, carry: { time: number }): void {
  if (coop?.together) return stepTogether(live, frameDt, carry);
  const cinematic = runner !== null;
  if (live.world.state.clock.speed > 1 && !cinematic) {
    const steps = Math.round((CLOCK.restSpeed * frameDt) / FAST_STEP);
    for (let i = 0; i < steps && live.world.state.clock.speed > 1 && sceneQueue.length === 0; i += 1) stepWorld(live.world, FAST_STEP);
    return;
  }
  carry.time += frameDt;
  while (carry.time >= STEP) {
    stepWorld(live.world, STEP, { cinematic, staged: stage.cast });
    carry.time -= STEP;
  }
}

/**
 * The same for two. A guest's world is stepped somewhere else. A host's goes on while one of them watches a scene,
 * unless the scene has borrowed the lovers themselves: then it stands still for both.
 */
function stepTogether(live: Game, frameDt: number, carry: { time: number }): void {
  const { state: current } = live.world;
  if (!coop?.host || stage.set) return;
  const step = (dt: number): void => {
    stepWorld(live.world, dt, { cinematic: current.phase === 'ended' });
    coop?.host?.stepped(dt * 1000);
  };
  if (current.clock.speed > 1) {
    const steps = Math.round((CLOCK.restSpeed * frameDt) / FAST_STEP);
    for (let i = 0; i < steps && current.clock.speed > 1 && sceneQueue.length === 0; i += 1) step(FAST_STEP);
    return;
  }
  for (carry.time += frameDt; carry.time >= STEP; carry.time -= STEP) step(STEP);
}

const clearView = new ClearView();

function placeCamera(live: Game, current: GameState, frameDt: number, seconds: number): void {
  if (!cinema) return;
  if (current.phase === 'menu') {
    const shot = Math.floor(seconds / MENU_SHOT_SECONDS) % MENU_TOUR.length;
    if (shot !== menuShot) {
      cinema.cut(MENU_TOUR[shot], menuShot === -1);
      menuShot = shot;
    }
    cinema.update(current, frameDt);
    return;
  }
  if (runner) {
    talkCamera.stop();
    cinema.update(current, frameDt, stage.set ? { set: stage.set, partAt: (id, part) => live.view.characters.partAt(id, part) } : null);
    return;
  }
  const player = playerAgent(current);
  if (!player) return;
  lookAhead(live, player, frameDt);
  // Someone getting into a canoe is not yet where the canoe is.
  const { x, y, z } = player.body.boat?.step ? watched(player.body, current.world.waterLevel) : player.body;
  // The view does not go under water after someone who dives in.
  const { dive } = player.body;
  const follow = new THREE.Vector3(x, dive ? Math.max(y, current.world.waterLevel - MOTOR.swimSubmerge) : y, z);
  const { rig, characters } = live.view;
  const carries = weaponOf(current, player.id).shot !== undefined;
  lookOut(isPerched(player.body) && carries, frameDt);
  // Nine metres of wings need room in the picture.
  const away = live.input.distance + (mountKind(player.body.ride?.mount ?? '') === 'eagle' && player.body.mode === 'ride' ? CAMERA.wings : player.body.mode === 'swing' ? CAMERA.vine : seatUnder(player.body) ? CAMERA.perch.away : 0);
  if (isPerched(player.body)) follow.y += CAMERA.perch.above;
  const { yaw, pitch, share } = clearView.update(frameDt, player.body, live.input.yaw, live.input.pitch, away);
  live.input.turned = yaw;
  rig.update(frameDt, follow, live.input.facing, live.input.pitch + pitch, away * share, current.world.waterLevel, dive ? (dive.stage === 'under' ? 'under' : 'air') : player.body.mode === 'swing' ? 'swing' : null);
  talkCamera.update(current, rig.camera, (id) => characters.get(id)?.face ?? null, live.input.facing, live.input.pitch, frameDt, attended());
}

function onKey(event: KeyboardEvent): void {
  if (event.target instanceof HTMLInputElement) return;
  sound.start();
  const ui = useUi.getState();
  if (runner && (event.code === 'Enter' || event.code === 'Space')) actions.advanceScene();
  else if (event.code === 'Escape') useUi.setState(ui.wheel || ui.panel ? { wheel: null, panel: null } : { panel: ui.phase === 'menu' ? null : 'pause' });
  else if (ui.phase === 'menu') return;
  else if (event.code === 'KeyJ') actions.openPanel('journal');
  else if (event.code === 'KeyI') actions.openPanel('pack');
  else if (event.code === 'KeyG') actions.openPanel('goals');
  else if (event.code === 'KeyM' && useUi.getState().hud?.hasMap) actions.openPanel('map');
  else if (event.code === 'Backquote' && !coop?.together) actions.openPanel('dev');
}

export async function bootGame(canvas: HTMLCanvasElement): Promise<Game> {
  const view = await createView(canvas, (gpu) => resolveLevel(storage, readChoice(storage), thisDevice(gpu)), (loaded) => useUi.setState({ loaded }));
  const input = new Input(canvas);
  const live: Game = { world: createWorld(createInitialState(randomSeed())), view, input, fps: 60 };
  game = live;
  cinema = new Cinema(view.rig);
  const overlay = new WorldOverlay();
  const mark = new TravelMark(view.scene);
  useUi.setState({ graphics: { choice: readChoice(storage), level: view.quality }, packView: readPackView(storage) });
  coop = new Coop(storage, { adopt: (world) => adoptWorld(world.state, world), current: () => stage.offstage(live.world.state), onEvents: handleEvents, playOpening: (charId) => void playScene(`opening_${charId}`) });
  adoptWorld(live.world.state);

  input.onInteractKey = () => actions.interact();
  input.onWeaponKey = () => actions.nextWeapon();
  input.onTorchKey = () => actions.torch();
  input.onFireKey = () => actions.setFire();
  input.onPick = (x, y) => {
    sound.start();
    const current = live.world.state;
    const player = playerAgent(current);
    if (!player || runner || current.phase === 'menu') return;
    const target = pickAt(current, player, view.rig.camera, x, y);
    if (target) openWheel(target);
    else actions.closeWheel();
  };
  input.onDoublePick = travelTo;
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => {
    view.resize();
  });
  window.addEventListener('pointerdown', (event) => useUi.setState({ touch: event.pointerType === 'touch' }), { passive: true });

  const gpuTimer = new GpuTimer(view.renderer.getContext());
  const carry = { time: 0 };
  const timers = { hud: 0, focus: 0, save: 0 };
  let last = performance.now();
  const frame = (now: number): void => {
    advance(now, true);
    requestAnimationFrame(frame);
  };
  /** One frame. `seen` is false when the page is hidden: then the world goes on, for the other player, and nothing is drawn. */
  const advance = (now: number, seen: boolean): void => {
    const workStart = performance.now();
    const frameMs = now - last;
    const frameDt = Math.min(MAX_FRAME, frameMs / 1000);
    last = now;
    if (capture && !capture.run.segmentAt(now)) finishCapture(live);
    // From the real gap between frames. frameDt is clamped, so it would hide anything slower than 10 fps.
    live.fps += (1000 / Math.max(frameMs, 1) - live.fps) * 0.05;
    const playing = live.world.state.phase !== 'menu';
    input.enabled = playing && runner === null;
    let intent = input.buildIntent(focus?.id ?? null, frameDt);
    if (capture) {
      const jump = capture.run.jump(now);
      if (jump?.flying) setFlying(live.world.state, 'kaue', { ...jump, ...jump.flying });
      else if (jump) teleport(live.world.state, 'kaue', jump);
      intent = capture.run.intent(live.world.state, now, frameDt);
      input.yaw = intent.look.yaw;
      input.pitch = intent.look.pitch;
      sceneQueue.length = 0;
    }
    coop?.before(workStart);
    if (playing && !runner && !coop?.away) {
      const seenNow = view.fauna.sightings(live.world.state);
      if (coop?.host) coop.noteAnimals(seenNow, workStart);
      else noteAnimals(live.world.state, seenNow);
      submitIntent(live.world, { ...intent, attend: attended() });
    }
    // Young trees are only drawn on High. Two players have to agree on what is in the way, so there they are left out.
    live.world.env.young = view.quality === 'high' && !coop?.active ? youngStems : undefined;
    stepSimulation(live, frameDt, carry);
    if (coop?.guest) {
      if (playing && !runner) coop.noteAnimals(view.fauna.sightings(live.world.state), workStart);
      coop.mirror(runner ? null : { ...intent, attend: attended() }, frameDt, workStart);
    }
    if (!runner && sceneQueue.length > 0) startNextScene();
    // A beat with nothing to read moves on by itself once the camera settles.
    if (runner && !runner.current?.proseId && !isChoiceBeat(runner)) {
      beatClock += frameDt;
      if (beatClock >= (runner.camera?.duration ?? 1)) {
        runner = advanceScene(runner, live.world.state);
        syncScene();
      }
    }

    if (coop?.active) coop.host?.after(workStart, workStart - carry.time * 1000, stage.set !== null);

    const current = live.world.state;
    const walker = current.phase === 'playing' ? playerAgent(current) : null;
    if (walker) readyGround(walker.body.x, walker.body.z);
    timers.save += frameDt;
    if (timers.save > AUTOSAVE_SECONDS && current.phase === 'playing' && !runner) {
      timers.save = 0;
      saveNow(false);
    }
    if (!seen) return;
    // Both players see the river and its animals at the same moment.
    const worldTime = (coop?.guest?.hostTime(now) ?? now) / 1000;
    veil.update(playerAgent(current), now, ({ body }) => {
      view.cut();
      input.yaw = body.yaw;
    });
    placeCamera(live, current, frameDt, now / 1000);
    mark.update(runner ? null : live.world.travel, current.world.waterLevel, now / 1000);
    // Set just before drawing: changing the size empties the canvas.
    const share = capture?.run.sharpness ?? sharpness.share;
    view.setSharpness(share);
    gpuTimer.begin();
    view.render(current, frameDt, worldTime);
    gpuTimer.end();
    const speaking = (focus?.agent?.speech?.until ?? 0) > current.clock.seconds;
    const ui = useUi.getState();
    // The pad under someone's own feet needs no name in front of them.
    const onIt = focus?.type === 'lily_pad' && padUnder(playerAgent(current)!.body, current.world.waterLevel) !== null;
    const guide = ui.wheel || ui.panel || ui.ending ? null : guideNow(current);
    const below = ui.leap ? current.combat.animals[tapirBelow(current, playerAgent(current)!) ?? ''] : undefined;
    // The vine or the tree that a leap would take them to.
    const next = ui.panel || ui.ending || runner ? null : leapTo;
    const sitter = ui.wheel || ui.panel || ui.ending || runner ? null : playerAgent(current);
    const shot = sitter ? current.combat.animals[markFromPerch(current, sitter, input.facing) ?? ''] : undefined;
    const quarry = shot && { x: shot.x, y: shot.y + 1.1, z: shot.z, text: `${ui.touch ? '' : `${UI.attackKey} · `}${UI.inRange}` };
    const ahead = next && { x: next.x, y: next.y, z: next.z, text: next.set ? UI.leapSet : `${ui.touch ? '' : `${UI.leapKey} · `}${UI.leapTo[next.to]}` };
    const diver = ui.panel || ui.ending || runner ? null : playerAgent(current);
    const prize = diver && aimOf(current, diver);
    const swoops = prize && { ...prize, text: current.talons[diver.body.ride?.mount ?? '']?.aim ? UI.swooping : `${ui.touch ? '' : `${UI.swoopKey} · `}${UI.swoopOn.replace('{what}', prize.name)}` };
    const marker = (below && !ui.panel && !ui.ending ? { x: below.x, y: below.y + 1.5, z: below.z, text: !ui.touch && playerAgent(current)?.body.mode === 'climb' ? `${UI.leapKey} · ${UI.leapHere}` : UI.leapHere } : null) ?? swoops ?? quarry ?? ahead ?? guide ?? (focus && !onIt && playerAgent(current)?.body.mode !== 'ride' && playerAgent(current)?.body.mode !== 'swing' && !speaking && !ui.wheel && !ui.panel && !ui.ending ? { x: focus.agent?.body.x ?? focus.x, y: (focus.agent ? focus.agent.body.y + 1.15 : focus.y), z: focus.agent?.body.z ?? focus.z, text: focus.label } : null);
    overlay.update(current, view.rig.camera, marker, input.stick, runner === null && current.phase !== 'menu');
    sound.update(current, playerAgent(current), { camera: view.rig.camera, indoors: view.settlements.indoors, time: now / 1000, dt: frameDt, calls: view.fauna.calls, rain: isRaining(current), footfall: view.characters.footfall(current.playerChar ?? '') });

    const sample = { at: now, frameMs, cpuMs: performance.now() - workStart, gpuMs: gpuTimer.take(), sharpness: share, calls: view.renderer.info.render.calls, tris: view.renderer.info.render.triangles, actors: Object.keys(current.agents).length, drawn: view.characters.visibleCount };
    perf.record(sample);
    capture?.run.record(sample);
    if (capture?.run.sharpness === undefined) sharpness.next(sample);
    // In real time, or a computer that draws one frame a second would wait minutes for help. A hidden tab is one long gap.
    watchGraphics(live, Math.min(frameMs / 1000, 1));
    perfHud?.update(perf, now, capture ? `capture: ${capture.run.segmentAt(now)?.name ?? 'finishing'}` : '');

    timers.hud += frameDt;
    timers.focus += frameDt;
    if (timers.focus > 0.1) {
      timers.focus = 0;
      updateFocus(current, live);
      const riding = runner ? null : rideView(current, live);
      if (riding || ui.ride) useUi.setState({ ride: riding });
      const me = playerAgent(current);
      const tapir = !runner && me !== null && tapirBelow(current, me) !== null;
      leapTo = !runner && me && !tapir ? leapAhead(me.body, live.input.facing, live.world.env) : null;
      const [leap, hangs] = [tapir || (leapTo !== null && !leapTo.set), me?.body.mode === 'swing'];
      if (leap !== ui.leap || hangs !== ui.hangs) useUi.setState({ leap, hangs });
    }
    if (timers.hud > 0.25) {
      timers.hud = 0;
      if (ui.phase !== current.phase) useUi.setState({ phase: current.phase });
      useUi.setState({ hud: hudSnapshot(current, live) });
      coop?.report(current);
    }
  };
  coop.onHiddenTick = () => advance(performance.now(), false);
  requestAnimationFrame(frame);
  if (new URLSearchParams(window.location.search).get('perf') === '1') setPerfHud(true);
  coop.resume();
  useUi.setState({ ready: true, hasSave: storage.getItem(LATEST_KEY) !== null });
  return live;
}
