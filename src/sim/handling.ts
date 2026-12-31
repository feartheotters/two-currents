/* ================================================================== */
/*  Who is handling what. An interaction says so with `handle`, which  */
/*  writes it into the actor's task. It is plain data that does not    */
/*  change from tick to tick, so both players in co-op see it, and     */
/*  walking off ends it like any other task.                           */
/* ================================================================== */

import { gap } from '../data/planet';
import { HAND_AHEAD, HAND_AT, HAND_NEAR, HANDLING, type HandlingDef, type HandlingId } from '../data/handling';
import type { Target } from './affordances';
import { findObject } from './layout';
import { idleTask } from './state';
import type { AgentState, AnimKey, GameState, Handling } from './types';

export interface HandlingOptions {
  /** A second thing: what they get for it, or what it turns into. */
  other?: string | null;
  seconds?: number;
  targetId?: string | null;
  /** What the rest of the body does meanwhile. */
  anim?: AnimKey;
  /** How long they stand there, if longer than the handling. */
  hold?: number;
}

/** Someone begins to handle something at a place in the world. */
export function handle(state: GameState, agent: AgentState, move: HandlingId, thing: string | null, at: { x: number; y: number; z: number }, options: HandlingOptions = {}): void {
  const seconds = options.seconds ?? HANDLING[move].seconds;
  const now = state.clock.seconds;
  const using: Handling = { move, thing, other: options.other ?? null, at: now, seconds, x: at.x, y: at.y, z: at.z };
  agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'wait', anim: options.anim ?? 'idle', until: now + Math.max(seconds, options.hold ?? 0), targetId: options.targetId ?? null, using };
}

/** The place on a thing that a hand goes to. */
export function handAt({ id, type, x, y, z }: Target, { body }: AgentState): { x: number; y: number; z: number } {
  // A hanging basket is tapped on its cord.
  const hung = type === 'basket' && findObject(id)?.tag === 'hanging' ? -0.32 : 0;
  const [dx, dz] = [gap(x - body.x), gap(z - body.z)];
  const away = Math.hypot(dx, dz);
  const reach = Math.max(away - (HAND_NEAR[type] ?? 0), HAND_AHEAD);
  const [sin, cos] = away > 0.05 ? [dx / away, dz / away] : [Math.sin(body.yaw), Math.cos(body.yaw)];
  return { x: body.x + sin * reach, y: y + (HAND_AT[type] ?? 0) + hung, z: body.z + cos * reach };
}

/** What someone is handling right now, if anything. */
export function handlingOf(state: GameState, agent: AgentState): Handling | null {
  const using = agent.task.using;
  return using && state.clock.seconds < using.at + using.seconds ? using : null;
}

/** Where one person's hand meets another's: between them, at the height of the ribs. */
export function between(a: AgentState, b: AgentState): { x: number; y: number; z: number } {
  return { x: (a.body.x + b.body.x) / 2, y: (a.body.y + b.body.y) / 2 + 1.08, z: (a.body.z + b.body.z) / 2 };
}

/**
 * True while someone has begun on an object but their hand has not yet got to the moment asked about.
 * The state changes at once; what is drawn waits for the hand.
 */
export function notYet(state: GameState, targetId: string, moment: 'taken' | 'placed'): boolean {
  for (const id of ['yara', 'kaue']) {
    const agent = state.agents[id];
    const using = agent && agent.task.targetId === targetId ? handlingOf(state, agent) : null;
    const share = using && (HANDLING[using.move] as HandlingDef)[moment];
    if (using && share && state.clock.seconds < using.at + using.seconds * share) return true;
  }
  return false;
}
