/* ================================================================== */
/*  Hands and the things in them: reaching, taking hold, lifting,      */
/*  using, putting away. Each way of handling (data/handling.ts) is a  */
/*  few places for the hands to be at, at given shares of its time.    */
/*  The body bends as far as the hands need, the feet stay where they  */
/*  are, and the thing goes where the hands really are.                */
/* ================================================================== */

import * as THREE from 'three';
import type { HandlingId } from '../data/handling';
import { handlingOf } from '../sim/handling';
import { clamp } from '../sim/math';
import type { AgentState, GameState, Handling } from '../sim/types';
import type { Holder } from './hold';
import type { Materials } from './materials';
import type { Piece, Pieces } from './pieces';
import { graspOf, thingModel, type Grasp } from './things';

type Side = 'l' | 'r';
type V = readonly [number, number, number];
type Way = 'spot' | 'pack' | 'passed' | 'fly';

const ease = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/* ------------------------------- Places ---------------------------- */

/** What a place is worked out from. */
interface Scene {
  using: Handling;
  /** Left, up and front of the feet, in metres on a body of the usual size. */
  own(left: number, up: number, front: number): THREE.Vector3;
  /** Where one of the things lies in the world: its place in the pile, or else where the sim says. */
  spot(thing: Which): THREE.Vector3;
  lips(): THREE.Vector3;
}

/** `thing` and `other` are what the sim named. Anything else is itself. */
type Which = 'thing' | 'other' | (string & {});
type Place = (scene: Scene) => THREE.Vector3;

const at = (left: number, up: number, front: number): Place => (scene) => scene.own(left, up, front);
const spot = (thing: Which, up = 0): Place => (scene) => scene.spot(thing).add(new THREE.Vector3(0, up, 0));
const target: Place = ({ using }) => new THREE.Vector3(using.x, using.y, using.z);
const beside = (left: number, up = 0): Place => (scene) => target(scene).add(scene.own(left, up, 0)).sub(scene.own(0, 0, 0));
const REST = null;
const SHOW = at(-0.03, 1.16, 0.4);
/** The bag at the waist. */
const WAIST = at(-0.09, 0.94, 0.2);
const LIPS: Place = (scene) => scene.lips();
const STASH: Place = (scene) => (graspOf(scene.using.thing ?? '').long ? scene.own(-0.2, 1.42, 0.12) : WAIST(scene));

/* ------------------------------- Moves ----------------------------- */

interface Carry {
  thing: Which;
  from: number;
  to: number;
  begins: Way;
  /** `leave`: put down where it goes. `pack`: put away. `sink`: into a pot or a fire. `gone`: someone else has it. */
  ends: 'leave' | 'pack' | 'sink' | 'gone';
  /** When a mouthful is taken. */
  bites?: readonly number[];
}

interface Track {
  /** Left out: whichever hands the thing needs. */
  hand?: Side;
  keys: ReadonlyArray<readonly [number, Place | null]>;
  carries: readonly Carry[];
  /** Work: how the hands move about their place, `s` seconds in, and how far the thing tips forward. */
  beat?: { from: number; to: number; move(s: number): V; tip?(s: number): number };
  /** Tips the thing, top away from the body, apart from any work. */
  tip?(t: number): number;
  /** With nothing in it: flat on what is in front, or held out palm up. */
  bare?: 'flat' | 'offer';
}

/** Up slowly and down hard, once every `every` seconds. 1 at the top. */
const swing = (s: number, every: number, offset = 0): number => {
  const p = (((s / every + offset) % 1) + 1) % 1;
  return p < 0.62 ? ease(p / 0.62) : 1 - ((p - 0.62) / 0.38) ** 2;
};
const wave = (s: number, every: number): number => Math.sin((s / every) * Math.PI * 2);
const between = (t: number, from: number, to: number): number => ease((t - from) / (to - from));
/** 0 up to `a`, 1 from `b` to `c`, and 0 again after `d`. */
const hump = (t: number, a: number, b: number, c: number, d: number): number => between(t, a, b) * (1 - between(t, c, d));

const carry = (thing: Which, from: number, to: number, begins: Way, ends: Carry['ends'], bites?: readonly number[]): Carry => ({ thing, from, to, begins, ends, bites });
const SAW = { move: (s: number): V => [0, 0.01 * wave(s, 0.36), 0.055 * wave(s, 0.36)] };

/** Every time here is a share of the whole. Where the sim or a pile waits for a moment, it is the one in data/handling.ts. */
const MOVES: Record<HandlingId, readonly Track[]> = {
  take: [{ keys: [[0, REST], [0.32, spot('thing')], [0.38, spot('thing')], [0.6, SHOW], [0.7, SHOW], [0.9, STASH], [1, REST]], carries: [carry('thing', 0.36, 0.94, 'spot', 'pack')] }],
  put: [{ keys: [[0, REST], [0.16, WAIST], [0.34, SHOW], [0.62, spot('thing')], [0.68, spot('thing')], [1, REST]], carries: [carry('thing', 0.12, 0.66, 'pack', 'leave')] }],
  drop: [{ keys: [[0, REST], [0.16, WAIST], [0.34, SHOW], [0.56, beside(0, 0.16)], [0.64, beside(0, 0.12)], [1, REST]], carries: [carry('thing', 0.12, 0.64, 'pack', 'sink')] }],
  swap: [{
    keys: [[0, REST], [0.1, WAIST], [0.2, SHOW], [0.36, beside(-0.16)], [0.4, beside(-0.16)], [0.48, beside(0, 0.25)], [0.6, beside(0.2)], [0.64, beside(0.2)], [0.78, SHOW], [0.83, SHOW], [0.94, WAIST], [1, REST]],
    carries: [carry('thing', 0.08, 0.38, 'pack', 'leave'), carry('other', 0.62, 0.96, 'spot', 'pack')],
  }],
  give: [{ keys: [[0, REST], [0.15, WAIST], [0.3, SHOW], [0.48, target], [0.58, target], [0.9, REST]], carries: [carry('thing', 0.12, 0.54, 'pack', 'gone')] }],
  receive: [{ keys: [[0.22, REST], [0.48, target], [0.58, target], [0.72, SHOW], [0.8, SHOW], [0.93, WAIST], [1, REST]], carries: [carry('thing', 0.54, 0.96, 'passed', 'pack')] }],
  exchange: [{
    keys: [[0, REST], [0.1, WAIST], [0.2, SHOW], [0.33, target], [0.4, target], [0.5, at(-0.06, 1.05, 0.36)], [0.64, target], [0.7, target], [0.8, SHOW], [0.86, SHOW], [0.95, WAIST], [1, REST]],
    carries: [carry('thing', 0.08, 0.37, 'pack', 'gone'), carry('other', 0.67, 0.97, 'passed', 'pack')],
  }],
  exchange_back: [{
    keys: [[0.16, REST], [0.33, target], [0.4, target], [0.5, WAIST], [0.55, WAIST], [0.64, target], [0.7, target], [0.88, REST]],
    carries: [carry('thing', 0.37, 0.52, 'passed', 'pack'), carry('other', 0.54, 0.67, 'pack', 'gone')],
  }],
  eat: [{ keys: [[0, REST], [0.1, WAIST], [0.27, LIPS], [0.32, LIPS], [0.42, SHOW], [0.53, LIPS], [0.58, LIPS], [0.67, SHOW], [0.77, LIPS], [0.82, LIPS], [1, REST]], carries: [carry('thing', 0.08, 0.82, 'pack', 'gone', [0.31, 0.57])] }],
  drink: [{
    keys: [[0, REST], [0.16, spot('thing', 0.18)], [0.26, spot('thing', 0.06)], [0.34, spot('thing', 0.24)], [0.5, LIPS], [0.76, LIPS], [0.84, SHOW], [0.93, WAIST], [1, REST]],
    carries: [carry('thing', 0.08, 0.96, 'pack', 'pack')],
    tip: (t) => 0.7 * hump(t, 0.18, 0.25, 0.27, 0.34) - 0.95 * hump(t, 0.48, 0.66, 0.74, 0.8),
  }],
  sip: [{ keys: [[0, REST], [0.14, WAIST], [0.36, LIPS], [0.72, LIPS], [0.9, WAIST], [1, REST]], carries: [carry('thing', 0.1, 0.94, 'pack', 'pack')], tip: (t) => -1.35 * hump(t, 0.3, 0.5, 0.66, 0.76) }],
  cook: [{
    keys: [[0, REST], [0.06, WAIST], [0.12, SHOW], [0.2, beside(0, 0.2)], [0.24, beside(0, 0.16)], [0.31, WAIST], [0.38, beside(0, 0.3)], [0.66, beside(0, 0.3)], [0.73, WAIST], [0.8, beside(0, 0.14)], [0.83, beside(0, 0.14)], [0.9, SHOW], [0.93, SHOW], [0.98, WAIST], [1, REST]],
    carries: [carry('thing', 0.04, 0.24, 'pack', 'sink'), carry('stirrer', 0.3, 0.74, 'pack', 'pack'), carry('other', 0.82, 0.99, 'spot', 'pack')],
    beat: { from: 0.38, to: 0.66, move: (s) => [0.055 * wave(s, 0.9), 0, 0.055 * wave(s + 0.225, 0.9)] },
  }],
  pound: [{
    keys: [[0, REST], [0.12, spot('pestle')], [0.7, spot('pestle')], [0.79, beside(0, 0)], [0.82, beside(0, 0)], [0.9, SHOW], [0.97, WAIST], [1, REST]],
    carries: [carry('pestle', 0.13, 0.7, 'spot', 'leave'), carry('other', 0.8, 0.99, 'spot', 'pack')],
    beat: { from: 0.16, to: 0.68, move: (s) => [0, 0.2 * swing(s, 0.62), 0] },
  }],
  weave: [
    { hand: 'r', keys: [[0, REST], [0.08, WAIST], [0.18, beside(0)], [0.72, beside(0)], [0.8, beside(0, -0.2)], [0.9, SHOW], [0.97, WAIST], [1, REST]], carries: [carry('shuttle', 0.06, 0.74, 'pack', 'gone'), carry('other', 0.79, 0.99, 'spot', 'pack')], beat: { from: 0.18, to: 0.72, move: (s) => [0.27 * wave(s, 1.15), 0.03 * wave(s, 0.575), -0.06] } },
    { hand: 'l', bare: 'flat', keys: [[0.06, REST], [0.2, beside(0.26, -0.08)], [0.7, beside(0.26, -0.08)], [0.84, REST]], carries: [], beat: { from: 0.2, to: 0.7, move: (s) => [0, 0.05 * wave(s, 0.575), -0.05] } },
  ],
  shape: [{
    keys: [[0, REST], [0.08, WAIST], [0.18, at(0, 1.02, 0.36)], [0.82, at(0, 1.02, 0.36)], [0.88, SHOW], [0.92, SHOW], [0.98, WAIST], [1, REST]],
    carries: [carry('thing', 0.06, 0.45, 'pack', 'gone'), carry('other', 0.45, 0.99, 'passed', 'pack')],
    beat: { from: 0.2, to: 0.82, move: (s) => [0.03 * wave(s, 0.8), 0.025 * wave(s, 0.55), 0.03 * wave(s + 0.2, 0.8)], tip: (s) => 0.18 * wave(s, 0.8) },
  }],
  chop: [{
    keys: [[0, REST], [0.13, spot('thing')], [0.16, spot('thing')], [0.26, at(0, 0.88, 0.66)], [0.86, at(0, 0.88, 0.66)], [0.93, spot('thing')], [1, REST]],
    carries: [carry('thing', 0.14, 0.93, 'spot', 'leave')],
    beat: { from: 0.24, to: 0.88, move: (s) => [-0.06 * swing(s, 0.72), 0.4 * swing(s, 0.72), -0.16 * swing(s, 0.72)], tip: (s) => 0.5 - 1.5 * swing(s, 0.72) },
  }],
  drum: (['r', 'l'] as const).map((hand) => {
    const over = at(hand === 'r' ? -0.17 : 0.17, 1.0, 0.44);
    return { hand, keys: [[0, REST], [0.14, spot('thing')], [0.17, spot('thing')], [0.26, over], [0.84, over], [0.92, spot('thing')], [1, REST]], carries: [carry('thing', 0.15, 0.92, 'spot', 'leave')], beat: { from: 0.24, to: 0.86, move: (s: number): V => [0, 0.26 * swing(s, 0.56, hand === 'r' ? 0 : 0.5), 0], tip: (s: number) => 0.45 - 1.1 * swing(s, 0.56, hand === 'r' ? 0 : 0.5) } };
  }),
  dig: [{
    keys: [[0, REST], [0.12, spot('thing')], [0.15, spot('thing')], [0.24, at(0, 0.82, 0.5)], [0.56, at(0, 0.82, 0.5)], [0.63, spot('thing')], [0.7, target], [0.74, target], [0.84, SHOW], [0.88, SHOW], [0.96, WAIST], [1, REST]],
    carries: [carry('thing', 0.13, 0.63, 'spot', 'leave'), carry('other', 0.72, 0.98, 'spot', 'pack')],
    beat: { from: 0.22, to: 0.56, move: (s) => [0, 0.24 * swing(s, 0.6) - 0.1, 0] },
  }],
  cut: [
    { hand: 'r', keys: [[0, REST], [0.1, WAIST], [0.22, beside(-0.06)], [0.6, beside(-0.06)], [0.72, WAIST], [0.84, REST]], carries: [carry('thing', 0.08, 0.74, 'pack', 'pack')], beat: { from: 0.22, to: 0.6, ...SAW } },
    { hand: 'l', keys: [[0, REST], [0.22, beside(0.1, 0.06)], [0.62, beside(0.1, 0.06)], [0.76, at(0.05, 1.14, 0.4)], [0.82, at(0.05, 1.14, 0.4)], [0.94, at(0.1, 0.94, 0.2)], [1, REST]], carries: [carry('other', 0.3, 0.97, 'spot', 'pack')] },
  ],
  tap: [
    { hand: 'r', keys: [[0, REST], [0.1, WAIST], [0.2, beside(-0.04, 0.12)], [0.44, beside(-0.04, 0.12)], [0.56, WAIST], [0.68, REST]], carries: [carry('thing', 0.08, 0.58, 'pack', 'pack')], beat: { from: 0.2, to: 0.44, ...SAW } },
    { hand: 'l', keys: [[0, REST], [0.12, at(0.1, 0.94, 0.2)], [0.26, beside(0.05, -0.12)], [0.74, beside(0.05, -0.12)], [0.84, at(0.03, 1.16, 0.4)], [0.95, at(0.1, 0.94, 0.2)], [1, REST]], carries: [carry('other', 0.1, 0.98, 'pack', 'pack')] },
  ],
  dress: [
    { hand: 'r', keys: [[0, REST], [0.1, WAIST], [0.22, beside(-0.05)], [0.58, beside(-0.05)], [0.68, WAIST], [0.8, REST]], carries: [carry('thing', 0.08, 0.7, 'pack', 'pack')], beat: { from: 0.22, to: 0.58, ...SAW } },
    { hand: 'l', keys: [[0, REST], [0.2, beside(0.14)], [0.74, beside(0.1)], [0.85, at(0.05, 1.14, 0.4)], [0.89, at(0.05, 1.14, 0.4)], [0.96, at(0.1, 0.94, 0.2)], [1, REST]], carries: [carry('other', 0.72, 0.98, 'spot', 'pack')] },
  ],
  build: [{
    keys: [[0, REST], [0.12, at(0, 0.95, 0.3)], [0.36, at(0, 1.5, 0.45)], [0.44, at(0, 1.5, 0.45)], [0.52, WAIST], [0.6, at(-0.05, 1.45, 0.45)], [0.88, at(-0.05, 1.45, 0.45)], [1, REST]],
    carries: [carry('thing', 0.08, 0.42, 'pack', 'gone'), carry('other', 0.5, 0.88, 'pack', 'gone')],
    beat: { from: 0.6, to: 0.88, move: (s) => [0.05 * wave(s, 0.5), 0.04 * wave(s + 0.12, 0.5), 0] },
  }],
  lay: [{
    keys: [[0, REST], [0.1, WAIST], [0.2, SHOW], [0.36, beside(-0.12)], [0.4, beside(-0.12)], [0.5, WAIST], [0.58, SHOW], [0.7, beside(0.14)], [0.75, beside(0.14)], [1, REST]],
    carries: [carry('thing', 0.08, 0.38, 'pack', 'leave'), carry('other', 0.48, 0.73, 'pack', 'leave')],
  }],
  tend: [
    { hand: 'r', keys: [[0, REST], [0.16, WAIST], [0.36, at(0.1, 1.17, 0.35)], [0.76, at(0.1, 1.17, 0.35)], [0.9, WAIST], [1, REST]], carries: [carry('thing', 0.12, 0.93, 'pack', 'pack')], beat: { from: 0.36, to: 0.76, move: (s) => [0.07 * wave(s, 0.7), 0.012 * wave(s, 0.35), 0] } },
    { hand: 'l', bare: 'offer', keys: [[0.08, REST], [0.3, at(-0.06, 1.1, 0.36)], [0.78, at(-0.06, 1.1, 0.36)], [0.96, REST]], carries: [] },
  ],
  // The torch itself is drawn by torch.ts, which has it in the left hand before and after.
  kindle: [{ hand: 'l', keys: [[0, null], [0.36, beside(0.02, 0.3)], [0.7, beside(0.02, 0.3)], [1, null]], carries: [] }],
  touch: [{ hand: 'r', bare: 'flat', keys: [[0, REST], [0.28, beside(-0.04, 0.06)], [0.72, beside(-0.04, 0.06)], [1, REST]], carries: [], beat: { from: 0.26, to: 0.74, move: (s) => [0.05 * wave(s, 1.1), -0.09 * between(s, 0.5, 1.3), 0] } }],
  angle: [{ keys: [[0, REST], [0.1, at(-0.08, 1.12, 0.42)], [0.94, at(-0.08, 1.12, 0.42)], [1, REST]], carries: [carry('thing', 0.05, 0.97, 'pack', 'pack')], beat: { from: 0.1, to: 0.94, move: (s) => [0, 0.012 * wave(s, 2.6), 0] } }],
  haul: [{
    keys: [[0, at(-0.08, 1.12, 0.42)], [0.12, at(-0.06, 1.05, 0.5)], [0.46, at(0, 1.0, 0.48)], [0.68, SHOW], [0.78, SHOW], [0.93, WAIST], [1, REST]],
    carries: [carry('thing', 0.1, 0.96, 'fly', 'pack')],
    beat: { from: 0.04, to: 0.42, move: (s) => [0, 0.05 * wave(s, 0.4), -0.12 * swing(s, 0.4)] },
  }],
};

/** The share of `haul` in which the fish is on its way in. */
const LANDED = 0.46;

/* ----------------------------- One person -------------------------- */

/** One of the things of a move, once it has begun. */
interface Held {
  carry: Carry;
  name: string;
  grasp: Grasp;
  model: THREE.Group;
  piece: Piece | null;
  /** Where it was, or is to go. */
  spot: THREE.Vector3;
}

interface Live {
  using: Handling;
  tracks: ReadonlyArray<{ track: Track; held: Held[] }>;
  /** Where it stopped, if it was cut short. */
  t: number;
}

const CORD = new THREE.CylinderGeometry(0.0025, 0.0025, 1, 4).translate(0, 0.5, 0);
const CORD_MATERIAL = new THREE.MeshStandardMaterial({ color: '#d9c9a4', roughness: 0.9 });
const Y = new THREE.Vector3(0, 1, 0);
/** Seconds to let go of everything when it is cut short. */
const LET_GO = 0.2;
/** What is put down stays this long, or until nobody is near to see it go. */
const LIES = 90;
const LIES_WITHIN = 25;
/** How far apart two hands are on a pole. */
const APART = 0.15;
const FIST: ReadonlySet<string> = new Set(['bow', 'spear_thrower', 'stirrer', 'blade', 'drum_club']);
/** The palm to the middle of a stick in the fist. As in hold.ts. */
const GRIP = 0.026;
/** Shoulder to palm, and the hips and shoulders above the ground, in metres on a body of the usual size. */
const [ARM, HIPS, TRUNK] = [0.6, 0.93, 0.5];
/** The hips go back by this much of the lean. */
const BACK = 0.12;
const STEP_SECONDS = 0.3;

export class HandlingPose {
  private live: Live | null = null;
  /** 1 in the middle of it, going to 0 when it is cut short. */
  private share = 0;
  /** How far the body is bent, so that it never jerks. */
  private bent = 0;
  /** A step nearer to what is out of reach: from how far, to how far, and how much of it is done. */
  private readonly step = { from: 0, to: 0, done: 1, foot: 'r' as Side };
  private readonly lying: Array<{ model: THREE.Object3D; until: number }> = [];
  private readonly cord = new THREE.Mesh(CORD, CORD_MATERIAL);
  /** How far the mouth is open for what is coming, 0 to 1. */
  mouth = 0;

  constructor(private readonly scene: THREE.Object3D, private readonly root: THREE.Object3D, private readonly body: Holder, private readonly materials: Materials, private readonly pieces: Pieces | null) {
    this.cord.visible = false;
    scene.add(this.cord);
  }

  /** The hands have something to do. */
  get busy(): boolean {
    return this.live !== null;
  }

  /** What is in the hands now, for tests and for looking at. */
  get things(): THREE.Object3D[] {
    return this.live?.tracks.flatMap(({ held }) => held.map(({ model }) => model)).filter(({ visible }) => visible) ?? [];
  }

  /** Call once the body has been animated and stands where the sim says. */
  update(state: GameState, agent: AgentState, dt: number, eye: THREE.Vector3): void {
    this.tidy(state.clock.seconds, eye);
    const { mode } = agent.body;
    const using = (mode === 'foot' || mode === 'canoe') && !state.combat.moves[agent.id] ? handlingOf(state, agent) : null;
    if (using && (this.live?.using.at !== using.at || this.live.using.move !== using.move || this.live.using.thing !== using.thing)) this.begin(state, agent, using);
    this.mouth = 0;
    if (!this.live) return;
    if (using) {
      this.live.t = (state.clock.seconds - using.at) / using.seconds;
      this.share = 1;
    } else this.share -= dt / LET_GO;
    if (this.share <= 0 || (!using && this.live.t > 0.97)) return this.drop();
    this.pose(this.live, agent.appearance.scale, mode === 'foot', dt);
  }

  /** Everything out of the hands at once. */
  drop(): void {
    if (!this.live) return;
    for (const { held } of this.live.tracks) {
      for (const { model, piece, carry } of held) {
        discard(model, piece);
        // A log or a basket has gone with whoever took it. A tool of the place is back where it was.
        if (piece) piece.claimed = carry.ends === 'leave' ? null : 'gone';
        piece?.show(carry.ends === 'leave');
      }
    }
    this.live = null;
    this.share = 0;
    this.bent = 0;
    Object.assign(this.step, { from: 0, to: 0, done: 1 });
    this.cord.visible = false;
  }

  dispose(): void {
    this.drop();
    this.lying.splice(0).forEach(({ model }) => model.removeFromParent());
    this.cord.removeFromParent();
  }

  private tidy(now: number, eye: THREE.Vector3): void {
    for (let i = this.lying.length - 1; i >= 0; i -= 1) {
      const { model, until } = this.lying[i];
      if (now < until && eye.distanceTo(model.position) < LIES_WITHIN) continue;
      model.removeFromParent();
      this.lying.splice(i, 1);
    }
  }

  private begin(state: GameState, agent: AgentState, using: Handling): void {
    this.drop();
    const owner = agent.task.targetId ?? '';
    const given = new THREE.Vector3(using.x, using.y, using.z);
    const tracks = MOVES[using.move].map((track) => ({
      track,
      held: track.carries.flatMap((carry): Held[] => {
        const name = carry.thing === 'thing' ? using.thing : carry.thing === 'other' ? using.other : carry.thing;
        if (!name) return [];
        const grasp = graspOf(name);
        // Fish that go up to dry have a place on the rack that is kept for them.
        const drying = using.move === 'put' && carry.ends === 'leave' ? this.pieces?.of(owner, 'raw')[0] ?? null : null;
        const taken = carry.begins === 'spot' ? this.pieces?.next(state, owner, name) ?? null : null;
        const piece = drying ? null : taken;
        const model = piece && !grasp.gathered ? piece.copy() : thingModel(name, this.materials);
        if (!model) return [];
        if (piece) {
          piece.claimed = 'waiting';
          piece.show(true);
        }
        if (drying) {
          drying.claimed = 'gone';
          drying.show(false);
        }
        model.visible = false;
        this.scene.add(model);
        return [{ carry, name, grasp, model, piece: piece ?? drying, spot: (piece ?? drying)?.centre ?? given.clone() }];
      }),
    }));
    this.live = { using, tracks, t: 0 };
  }

  /* ------------------------------ Posing --------------------------- */

  private pose(live: Live, size: number, standing: boolean, dt: number): void {
    const { using, t } = live;
    const { body, root } = this;
    root.updateMatrixWorld(true);
    const feet = root.position.clone();
    const things = live.tracks.flatMap(({ held }) => held);
    const own = (left: number, up: number, front: number) => feet.clone().add(body.direction(left * size, up * size, front * size));
    const scene: Scene = {
      using,
      own,
      spot: (which) => (things.find(({ carry }) => carry.thing === which)?.spot ?? new THREE.Vector3(using.x, using.y, using.z)).clone(),
      lips: () => body.partAt('face').add(body.direction(0, -0.118 * size, 0.075 * size)),
    };

    const reaches = live.tracks.map(({ track, held }) => {
      const [from, to, k] = segment(track.keys, t);
      const work = track.beat ? hump(t, track.beat.from - 0.03, track.beat.from + 0.03, track.beat.to - 0.03, track.beat.to + 0.03) : 0;
      const seconds = t * using.seconds - (track.beat?.from ?? 0) * using.seconds;
      const share = ((from ? 1 - k : 0) + (to ? k : 0)) * this.share;
      const a = (from ?? to ?? WAIST)(scene);
      const where = a.lerp((to ?? from ?? WAIST)(scene), k);
      if (track.beat && work > 0) where.add(body.direction(...(track.beat.move(seconds).map((v) => v * work * size) as [number, number, number])));
      const tip = (track.tip?.(t) ?? 0) + (track.beat?.tip?.(seconds) ?? 0) * work;
      const now = held.find(({ carry }) => t < carry.to) ?? null;
      return { track, held, share, where, tip, now, next: to?.(scene) ?? null };
    });

    if (standing) this.bend(reaches, size, feet, dt);
    for (const reach of reaches) {
      this.hands(reach, t, size);
      for (const held of reach.held) this.place(held, reach, t, size, live);
    }
    this.line(live, t);
  }

  /** Steps up to what is far, leans to it, and goes down at the knees for what is low. The eyes follow the hands. */
  private bend(reaches: ReadonlyArray<{ share: number; where: THREE.Vector3; next: THREE.Vector3 | null }>, size: number, feet: THREE.Vector3, dt: number): void {
    const { body, root } = this;
    const front = body.direction(0, 0, 1);
    const place = (where: THREE.Vector3): [ahead: number, up: number] => {
      const off = where.clone().sub(feet).divideScalar(size);
      return [off.dot(front), off.y];
    };
    const { near, lift } = this.stepTo(Math.max(0, ...reaches.map(({ next }) => (this.share === 1 && next ? strideTo(...place(next)) : 0))), dt);
    let need = 0;
    let low = 0;
    const look = new THREE.Vector3();
    let weight = 0;
    for (const { share, where } of reaches) {
      const [ahead, up] = place(where);
      const down = lowness(up);
      let depth = 0;
      while (depth < 1.25) {
        const [lean, drop] = stoop(depth, down);
        const shoulder = [near + Math.sin(lean) * (TRUNK - BACK), HIPS - drop + Math.cos(lean) * TRUNK];
        if (Math.hypot(ahead - shoulder[0], up - shoulder[1]) < ARM * 0.93) break;
        depth += 0.02;
      }
      low = Math.max(low, down * share);
      need = Math.max(need, depth * share);
      look.addScaledVector(where, share);
      weight += share;
    }
    this.bent += clamp(need - this.bent, -0.09, 0.09);
    const [lean, drop] = stoop(this.bent, low);
    const across = body.direction(1, 0, 0);
    if (this.bent > 0.01 || near > 0.005 || lift > 0) {
      const footing = body.footing();
      // The hips come after the foot, not all the way.
      footing[this.step.foot].at.addScaledVector(front, near * 1.35 * size).add(new THREE.Vector3(0, lift * size, 0));
      body.bend('pelvis', across, lean * 0.4);
      for (const name of ['spine_01', 'spine_02', 'spine_03']) body.bend(name, across, lean * 0.2);
      // The hips go back as the shoulders go forward, or the body would fall over.
      root.position.addScaledVector(front, (near - Math.sin(lean) * BACK) * size);
      root.position.y -= drop * size;
      root.updateMatrixWorld(true);
      body.plant(footing);
    }
    if (weight < 0.01) return;
    look.divideScalar(weight);
    const eyes = body.partAt('face');
    const down = Math.atan2(eyes.y - look.y, Math.max(0.12, look.clone().sub(eyes).dot(front)));
    const turn = clamp(down * 0.75 - lean, -0.7, 0.55) * Math.min(1, weight);
    body.bend('neck_01', across, turn * 0.45);
    body.bend('Head', across, turn * 0.55);
  }

  private stepTo(goal: number, dt: number): { near: number; lift: number } {
    const { step } = this;
    const near = () => step.from + (step.to - step.from) * ease(step.done);
    if (Math.abs(goal - step.to) > 0.05 && step.done >= 1) {
      // The foot that is in front already goes on.
      if (step.to === 0) step.foot = this.body.leading();
      Object.assign(step, { from: step.to, to: goal, done: 0 });
    }
    step.done = Math.min(1, step.done + dt / STEP_SECONDS);
    return { near: near(), lift: Math.sin(step.done * Math.PI) * Math.min(0.07, Math.abs(step.to - step.from) * 0.4) };
  }

  /** Which way a held stick points in the world. */
  private stick(held: Held | null, tip: number): THREE.Vector3 {
    const [left, up, front] = held?.name === 'blade' ? [0, 0, 1] : held?.grasp.axis ?? [0, 1, 0];
    return this.body.direction(left, up, front).normalize().applyAxisAngle(this.body.direction(1, 0, 0), tip);
  }

  private hands({ track, held, share, where, tip, now }: { track: Track; held: Held[]; share: number; where: THREE.Vector3; tip: number; now: Held | null }, t: number, size: number): void {
    if (share <= 0.001) return;
    const { body } = this;
    // Low things are taken from above, and things at the chest from the side.
    const high = clamp((where.y - this.root.position.y) / size - 0.45, 0, 0.5) * 2;
    const way = (left: number, up: number, front: number) => body.direction(left, up, front);
    if (track.bare && !now) {
      const side = track.hand ?? 'r';
      const inward = side === 'r' ? 1 : -1;
      if (track.bare === 'offer') body.press(side, where, way(inward * -0.9, 0.12, 0.4), way(0, 0.25, -1), 0.5, share);
      else body.press(side, where, way(inward * 0.15, 0.85, 0.5), way(inward * 0.1, -0.1, 1), 0.12, share);
      return;
    }
    const grasp = now?.grasp ?? graspOf('');
    // The second hand comes in for what needs two, and leaves again after it.
    const second = track.hand ? 0 : Math.max(0, ...held.filter((one) => one.grasp.hold !== 'one').map(({ carry }) => hump(t, carry.from - 0.16, carry.from - 0.02, carry.to, carry.to + 0.1)));
    const main = track.hand ?? 'r';
    const inward = main === 'r' ? 1 : -1;
    if (now && (grasp.hold === 'pole' || FIST.has(now.name))) {
      const stick = this.stick(now, tip);
      const apart = grasp.hold === 'pole' ? APART * size : 0;
      const fingers = way(inward * 0.35, high * 0.3 - 0.3, 1);
      body.grasp(main, where.clone().addScaledVector(stick, apart), stick, fingers, share);
      if (second > 0) body.grasp('l', where.clone().addScaledVector(stick, -apart), stick, way(-0.35, high * 0.3 - 0.3, 1), share * second);
      return;
    }
    if (grasp.hold === 'two' && !track.hand) {
      for (const side of ['r', 'l'] as const) {
        const out = side === 'r' ? -1 : 1;
        const palm = way(-out, 0.28 * high, 0.05);
        body.press(side, where.clone().add(way(out * grasp.half * size, -0.02 * size, -0.01)), way(-out * 0.12, high * 0.8 - 0.75, 1), palm, 0.3, side === 'r' ? share : share * second);
      }
      return;
    }
    const palm = way(inward * (0.55 + 0.25 * high), high * 1.35 - 0.8, 0.15).normalize();
    body.press(main, where.clone().addScaledVector(palm, -grasp.half * size), way(inward * 0.2, high * 0.95 - 0.8, 0.9), palm, 0.42, share);
  }

  /** Where the hands hold it, now that they are where they could get to. */
  private grip({ grasp, name }: Held, track: Track, stick: THREE.Vector3, size: number): THREE.Vector3 {
    const { body } = this;
    const main = track.hand ?? 'r';
    const fist = grasp.hold === 'pole' || FIST.has(name);
    const from = (side: Side, reach: number) => body.partAt(side === 'l' ? 'hand_l' : 'hand_r').addScaledVector(body.palmOf(side), reach * size);
    if (fist) return from(main, GRIP).addScaledVector(stick, grasp.hold === 'pole' ? -APART * size : 0);
    if (grasp.hold === 'two' && !track.hand) return from('r', 0).add(from('l', 0)).multiplyScalar(0.5);
    return from(main, grasp.half);
  }

  private place(held: Held, { track, tip }: { track: Track; tip: number }, t: number, size: number, live: Live): void {
    const { carry, model, piece, grasp, spot } = held;
    const inHand = t >= carry.from && t < carry.to;
    if (piece && carry.begins === 'spot' && t >= carry.from && piece.claimed === 'waiting') {
      piece.claimed = 'gone';
      piece.show(false);
    }
    if (t >= carry.to && model.parent) this.settle(held, live);
    model.visible = inHand && t < carry.to;
    if (!model.visible) return;

    const stick = this.stick(held, tip);
    const inHands = this.grip(held, track, stick, size);
    const { root } = this;
    const across = this.body.direction(1, 0, 0);
    const turn = new THREE.Quaternion();
    if (piece?.axis && grasp.axis && carry.begins === 'spot') {
      const along = piece.axis.clone();
      // A log has no front end: whichever way round is nearer.
      const want = grasp.axis[0] === 1 && along.dot(stick) < 0 ? stick.clone().negate() : stick;
      turn.setFromUnitVectors(along, want);
    } else if (piece && carry.begins === 'spot' && !grasp.gathered) turn.setFromAxisAngle(across, tip);
    else turn.setFromAxisAngle(across, tip).multiply(root.quaternion);

    // It is taken from where it is, and set down where it goes, without a jump.
    // A fish is turned the way it is to hang or lie as it is put there.
    const hung = piece?.axis && carry.begins === 'pack' ? new THREE.Quaternion().setFromUnitVectors(across, piece.axis).multiply(turn) : null;
    const rest = piece && carry.begins === 'spot' && !grasp.gathered ? new THREE.Quaternion() : hung ?? turn;
    const hold = (carry.begins === 'spot' || carry.begins === 'passed' ? between(t, carry.from, carry.from + 0.05) : 1) * (carry.ends === 'leave' ? 1 - between(t, carry.to - (hung ? 0.16 : 0.05), carry.to) : 1);
    const lies = carry.begins === 'passed' ? new THREE.Vector3(live.using.x, live.using.y, live.using.z) : carry.ends === 'leave' && carry.begins !== 'spot' && !hung ? inHands : spot;
    model.quaternion.slerpQuaternions(rest, turn, hold);
    model.position.lerpVectors(lies, inHands, hold);
    if (carry.begins === 'fly' && t < LANDED) model.position.copy(this.flight(live, inHands, t));

    let scale = 1;
    if (carry.begins === 'pack') scale *= between(t, carry.from, carry.from + 0.06);
    if (carry.begins === 'spot' && (!piece || grasp.gathered)) scale *= 0.35 + 0.65 * between(t, carry.from, carry.from + 0.06);
    if (carry.ends === 'pack' || carry.ends === 'sink') scale *= 1 - between(t, carry.to - 0.05, carry.to);
    if (carry.ends === 'sink') model.position.y -= 0.12 * between(t, carry.to - 0.05, carry.to);
    for (const bite of carry.bites ?? []) {
      if (t >= bite) scale *= 0.76;
      this.mouth = Math.max(this.mouth, 0.55 * hump(t, bite - 0.07, bite - 0.02, bite, bite + 0.03));
    }
    if (carry.bites) this.mouth = Math.max(this.mouth, 0.55 * hump(t, carry.to - 0.07, carry.to - 0.02, carry.to, carry.to + 0.03));
    model.scale.setScalar(Math.max(0.001, scale * (this.share < 1 && carry.ends !== 'leave' ? this.share : 1)));
  }

  /** It has left the hands. */
  private settle({ carry, model, piece, name, spot }: Held, live: Live): void {
    if (carry.ends === 'leave' && piece) {
      piece.claimed = null;
      piece.show(true);
    } else if (carry.ends === 'leave' && live.using.move === 'swap') {
      // Laid on the mat for the other side to pick up.
      const left = thingModel(name, this.materials);
      if (left) {
        left.position.set(model.position.x, spot.y - 0.1, model.position.z);
        left.quaternion.copy(model.quaternion);
        this.scene.add(left);
        this.lying.push({ model: left, until: live.using.at + LIES });
      }
    }
    discard(model, piece);
  }

  /** A fish on its way in: out of the water, and up into the hands. */
  private flight(live: Live, hands: THREE.Vector3, t: number): THREE.Vector3 {
    const { x, y, z } = live.using;
    const from = new THREE.Vector3(x, y, z);
    // Out in the river nobody sees it. It breaks the water a few steps off.
    const flat = from.clone().sub(hands).setY(0);
    from.copy(hands).addScaledVector(flat.normalize(), Math.min(4.2, Math.hypot(x - hands.x, z - hands.z))).setY(y);
    const k = clamp((t - 0.1) / (LANDED - 0.1), 0, 1);
    return from.lerp(hands, k ** 1.3).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 0.7, 0));
  }

  /** A line runs from the hand to the water, or to what is on it. */
  private line(live: Live, t: number): void {
    const { using } = live;
    const fishing = using.move === 'angle' ? using.thing : using.move === 'haul' && t < LANDED ? using.other : null;
    this.cord.visible = fishing === 'hand_line' || (fishing === 'cast_net' && using.move === 'haul');
    if (!this.cord.visible) return;
    const hand = this.body.partAt('hand_r');
    const caught = using.move === 'haul' ? live.tracks[0].held[0]?.model : undefined;
    const end = caught?.visible ? caught.position : new THREE.Vector3(using.x, using.y, using.z);
    const along = end.clone().sub(hand);
    this.cord.position.copy(hand);
    this.cord.scale.set(1, Math.max(0.01, along.length()), 1);
    this.cord.quaternion.setFromUnitVectors(Y, along.normalize());
  }
}

/** A copy cut from a pile is thrown away after use. Models are kept, and shared. */
function discard(model: THREE.Group, piece: Piece | null): void {
  model.removeFromParent();
  if (piece) model.traverse((node) => (node as THREE.Mesh).isMesh && node.userData.cut && (node as THREE.Mesh).geometry.dispose());
}

/** The places either side of now, and how far it is from one to the next. */
function segment(keys: Track['keys'], t: number): [Place | null, Place | null, number] {
  const next = keys.findIndex(([when]) => when > t);
  if (next === 0) return [keys[0][1], keys[0][1], 0];
  if (next < 0) return [keys[keys.length - 1][1], keys[keys.length - 1][1], 0];
  const [[from, a], [to, b]] = [keys[next - 1], keys[next]];
  return [a, b, ease((t - from) / (to - from))];
}

/** 1 for what lies on the ground, 0 for what is at the waist or above it. */
const lowness = (up: number): number => 1 - ease((up - 0.45) / 0.55);

/** How far the trunk leans and the hips drop, from upright at 0 to right down at 1. Nobody squats to reach up. */
function stoop(depth: number, low: number): [lean: number, drop: number] {
  return [Math.min(depth * 0.95, 0.6 + 0.6 * low), Math.max(0, depth - 0.25) * 0.62 * low];
}

/** How much nearer the hips have to be for a hand to get there without strain. */
function strideTo(ahead: number, up: number): number {
  const level = 0.2 + Math.sqrt(Math.max(0.04, (ARM * 0.9) ** 2 - (up - 1.35) ** 2));
  const low = lowness(up);
  return clamp(ahead - (level + (0.75 - level) * low), 0, 0.42);
}

