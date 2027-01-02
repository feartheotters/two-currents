/* ================================================================== */
/*  UI store. The 3D world never reads this; the game loop writes a    */
/*  small snapshot into it a few times a second and React draws the    */
/*  overlay from it. Nothing here runs per frame.                      */
/* ================================================================== */

import { create } from 'zustand';
import type { MeterId } from '../data/meters';
import type { ProseMood } from '../data/prose';
import type { GuestStatus } from '../net/host';
import type { Refusal } from '../net/messages';
import type { Trouble } from '../net/peer';
import { DEFAULT_HEAT } from '../sim/config';
import type { MoveMode, CharId, EndingId, Heat, Phase, RaisedStat } from '../sim/types';
import type { PackView } from './packView';
import type { GraphicsChoice, QualityLevel } from '../view/quality';

/** How a ride on an animal is going. Read more often than the rest, because it is over in seconds. */
export interface RideView {
  kind: 'boto' | 'tapir' | 'eagle';
  /** In the air. */
  flying: boolean;
  /** Its name if it is tame. */
  name: string | null;
  stage: string;
  trust: number;
  grip: number;
  /** Which way to push to hold on, turned clockwise from straight up the screen. Null when it swims quietly. */
  push: number | null;
  /** What the eagle would go down on, what it is going down on, and what it has in its feet. */
  prey: string | null;
  stoops: boolean;
  holds: string | null;
}

export interface HudSnapshot {
  day: number;
  hour: number;
  waterLevel: number;
  waterPeak: number;
  endurance: number;
  health: number;
  /** The bars a dish has raised: by how much, and for how many more seconds. */
  raised: Partial<Record<RaisedStat, { by: number; left: number }>>;
  /** The weapon in the player's hand, by its name. Null when nothing is out. */
  weapon: string | null;
  /** They have a weapon to change to. */
  armed: boolean;
  /** Who the player is fighting, and how much health they have left, 0 to 1. */
  foes: Array<{ id: string; name: string; health: number }>;
  /** What is hunting the player: what to do, how bold it is, 0 to 1, and the answers there are to it. */
  danger: { id: string; title: string; advice: string; nerve: number | null; /** What `nerve` is called. */ meter: string; answers: Array<{ id: string; label: string }> } | null;
  resonance: number;
  trust: number;
  longing: number;
  warmth: number;
  /** How they are moving, in words for the screen. */
  mode: MoveMode | 'on a branch';
  /** Their torch is alight. */
  torch: boolean;
  /** It is dark where they are, or nearly, and a torch would help. */
  dark: boolean;
  /** They have a tame animal to whistle for. */
  whistle: boolean;
  resting: boolean;
  place: string;
  companionPlace: string;
  routes: Array<{ id: string; status: 'open' | 'wading' | 'closed' }>;
  fps: number;
  drawCalls: number;
  people: number;
  /** Where the player stands and faces, for the map. */
  x: number;
  z: number;
  yaw: number;
  hasMap: boolean;
  /** Metres and compass bearing to the mark on the map. */
  pin: { distance: number; bearing: number } | null;
  /** How many of the goals are done, and how many finish the story. */
  knots: { tied: number; needed: number; total: number };
  /** The lovers have yet to reach the solstice. */
  before: boolean;
  /** What is asked of the player now: by the story, or by the road to a goal that they follow. */
  objective: { title: string; text: string; progress: string; /** The road to a goal it belongs to. Null while the story asks. */ routeId: string | null; /** The nearest place to do it. Null if it has no one place. */ place: { name: string; x: number; z: number; distance: number } | null } | null;
  /** Where their map hangs, for someone who has yet to take it. */
  mapAt: { distance: number; way: string } | null;
}

export interface WheelOption {
  id: string;
  label: string;
  glyph: string;
}

export interface WheelState {
  targetId: string;
  label: string;
  sublabel: string;
  /** The target is a person who has been greeted and is waiting for the choice. */
  greeted: boolean;
  options: WheelOption[];
  /** When it opened (performance.now). A touch tap is followed by a click at the same spot; the wheel ignores it. */
  openedAt: number;
  /** Second pick, when the chosen affordance asks for an item or a meaning. */
  ask: { affordanceId: string; title: string; choices: Array<{ id: string; label: string }> } | null;
  /** The affordance a trade is being put together for. The trade sheet is open while this is set. */
  deal: string | null;
}

export interface SceneView {
  sceneId: string;
  title: string;
  text: string;
  mood: ProseMood;
  choices: Array<{ id: string; label: string }>;
  /** The screen is black. */
  dark: boolean;
  step: number;
}

/** What is wrong with a room. `code`: that is not a code. */
export type CoopTrouble = Trouble | Refusal | 'code';

export interface CoopView {
  /** `lost`: in a world whose other half cannot be reached. */
  stage: 'off' | 'opening' | 'waiting' | 'joining' | 'playing' | 'lost';
  role: 'host' | 'guest' | null;
  code: string | null;
  /** The code of the room last played in. */
  last: string | null;
  me: CharId | null;
  partner: GuestStatus;
  trouble: CoopTrouble | null;
  searching: boolean;
  /** The host is in a scene that the world stands still for. */
  held: boolean;
  /** Nothing has come over the line for a while. */
  slow: boolean;
  theyRest: boolean;
  iWait: boolean;
}

export type Panel = 'journal' | 'pack' | 'dev' | 'pause' | 'map' | 'hearths' | 'goals' | MeterId | null;

export interface UiState {
  ready: boolean;
  /** Share of the models and pictures loaded so far, 0 to 1. */
  loaded: number;
  /** Why the game could not start, if it could not. */
  bootError: string | null;
  phase: Phase;
  playerChar: CharId | null;
  hasSave: boolean;
  /** Playing together: the room, and how the other player is doing. */
  coop: CoopView;
  heat: Heat;
  /** The graphics setting picked, and the level it comes to on this device. */
  graphics: { choice: GraphicsChoice; level: QualityLevel };
  /** Whether the pack stays on screen as a bar of icons. */
  packView: PackView;
  muted: boolean;
  touch: boolean;
  sprint: boolean;
  hud: HudSnapshot | null;
  /** The animal the player is on. */
  ride: RideView | null;
  /** There is a tapir they could leap onto from where they are. */
  leap: boolean;
  /** They hang on a vine: a jump that leads nowhere lets go of it. */
  hangs: boolean;
  focus: { id: string; label: string; sublabel: string; action: string } | null;
  wheel: WheelState | null;
  scene: SceneView | null;
  toasts: Array<{ id: number; text: string }>;
  panel: Panel;
  /** The hearth they would set out from, while the panel to choose another is open. */
  hearth: string | null;
  /** The screen is black, while they go from one hearth to another. */
  veil: boolean;
  /** The card shown when an ending is reached, and again when the story after it has been told (`id` 'joining'). */
  ending: { id: EndingId | 'joining'; title: string; summary: string; knots: number } | null;
  /** When the screen last flashed white (performance.now), for a shock. */
  flash: number;
  /** When the player was last hurt (performance.now). */
  hurt: number;
  /** The performance read-out is on. */
  perfOn: boolean;
  /** JSON of the last performance capture, for copying out. */
  captureText: string | null;
  /** Bumped when journal, pack or attire data changes, so open panels redraw. */
  revision: number;
}

export const useUi = create<UiState>(() => ({
  ready: false,
  loaded: 0,
  bootError: null,
  phase: 'menu',
  playerChar: null,
  hasSave: false,
  coop: { stage: 'off', role: null, code: null, last: null, me: null, partner: 'never', trouble: null, searching: false, held: false, slow: false, theyRest: false, iWait: false },
  heat: DEFAULT_HEAT,
  graphics: { choice: 'auto', level: 'low' },
  packView: 'icons',
  muted: false,
  touch: false,
  sprint: false,
  hud: null,
  ride: null,
  leap: false,
  hangs: false,
  focus: null,
  wheel: null,
  scene: null,
  toasts: [],
  panel: null,
  hearth: null,
  veil: false,
  ending: null,
  flash: 0,
  hurt: 0,
  perfOn: false,
  captureText: null,
  revision: 0,
}));

let toastSeq = 0;

export function pushToast(text: string, seconds = 4.5): void {
  toastSeq += 1;
  const id = toastSeq;
  useUi.setState((ui) => ({ toasts: [...ui.toasts.filter((toast) => toast.text !== text).slice(-2), { id, text }] }));
  window.setTimeout(() => useUi.setState((ui) => ({ toasts: ui.toasts.filter((toast) => toast.id !== id) })), seconds * 1000);
}

export function bumpRevision(): void {
  useUi.setState((ui) => ({ revision: ui.revision + 1 }));
}
