/* ================================================================== */
/*  UI store. The 3D world never reads this; the game loop writes a    */
/*  small snapshot into it a few times a second and React draws the    */
/*  overlay from it. Nothing here runs per frame.                      */
/* ================================================================== */

import { create } from 'zustand';
import type { ProseMood } from '../data/prose';
import type { SpikeDetail, SpikeStage, SpikeView } from '../view/spike';
import type { CharId, EndingId, Heat, Phase } from '../sim/types';

export interface HudSnapshot {
  day: number;
  hour: number;
  waterLevel: number;
  waterPeak: number;
  endurance: number;
  resonance: number;
  trust: number;
  longing: number;
  warmth: number;
  mode: 'foot' | 'swim' | 'canoe';
  resting: boolean;
  place: string;
  companionPlace: string;
  routes: Array<{ id: string; status: 'open' | 'wading' | 'closed' }>;
  fps: number;
  drawCalls: number;
  people: number;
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
  options: WheelOption[];
  /** When it opened (performance.now). A touch tap is followed by a click at the same spot; the wheel ignores it. */
  openedAt: number;
  /** Second pick, when the chosen affordance asks for an item or a meaning. */
  ask: { affordanceId: string; title: string; choices: Array<{ id: string; label: string }> } | null;
}

export interface SceneView {
  sceneId: string;
  title: string;
  text: string;
  mood: ProseMood;
  choices: Array<{ id: string; label: string }>;
  imageSlot: string | null;
  step: number;
}

export interface SpikeUi {
  status: 'loading' | 'ready' | 'failed';
  view: SpikeView;
  detail: SpikeDetail;
  walking: boolean;
  facts: SpikeStage['facts'] | null;
}

export type Panel = 'journal' | 'pack' | 'dev' | 'pause' | null;

export interface UiState {
  ready: boolean;
  /** Why the game could not start, if it could not. */
  bootError: string | null;
  phase: Phase;
  playerChar: CharId | null;
  hasSave: boolean;
  heat: Heat;
  muted: boolean;
  touch: boolean;
  sprint: boolean;
  hud: HudSnapshot | null;
  focus: { id: string; label: string; sublabel: string; action: string } | null;
  wheel: WheelState | null;
  scene: SceneView | null;
  toasts: Array<{ id: number; text: string }>;
  panel: Panel;
  ending: { id: EndingId; title: string; summary: string } | null;
  /** The realism test stage, when it is open. */
  spike: SpikeUi | null;
  /** The performance read-out is on. */
  perfOn: boolean;
  /** JSON of the last performance capture, for copying out. */
  captureText: string | null;
  /** Bumped when journal, pack or attire data changes, so open panels redraw. */
  revision: number;
}

export const useUi = create<UiState>(() => ({
  ready: false,
  bootError: null,
  phase: 'menu',
  playerChar: null,
  hasSave: false,
  heat: 'plain',
  muted: false,
  touch: false,
  sprint: false,
  hud: null,
  focus: null,
  wheel: null,
  scene: null,
  toasts: [],
  panel: null,
  ending: null,
  spike: null,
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
