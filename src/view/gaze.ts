/* ================================================================== */
/*  Where a person's eyes point. They look at whoever they are with,   */
/*  or whoever is near, glance away now and then, and never hold quite */
/*  still. Worked out from the state and the time. Nothing is saved.   */
/* ================================================================== */

import * as THREE from 'three';
import type { AgentState, GameState } from '../sim/types';
import { hash, seedOf } from './faceMotion';

/** How far eyes turn in the head, in radians: to a side, and up or down. Past this a person would turn their head. */
export const TURNS = { side: 0.52, tall: 0.3 };
/** Someone further round than this is not looked at. */
const NOTICES = 1.1;
const NEAR = { met: 7, stranger: 4.5 };
/** Seconds between one place and the next, for eyes with nothing to look at and for eyes on a face. */
const HOLDS = { idle: 1.7, face: 0.9 };
/** The share of the time that eyes on a face glance away. */
const AWAY = 0.14;
/** Half the way between the eyes, in metres, and the closest thing they turn in for. */
const APART = { half: 0.032, least: 0.25 };
/** A jump as wide as this, in radians, is one that people mostly blink on. */
const WIDE_JUMP = 0.34;
/** Seconds an eye needs for a jump: this much, and this much more for each radian. */
const JUMP = { least: 0.021, more: 0.126 };

/** Which way to turn the eyes, in radians: `side` toward the person's own left, `up` upward. */
export interface Gaze {
  side: number;
  up: number;
  /** How far each eye turns in toward the nose, for something close. */
  inward?: number;
}

/** The turn from straight ahead to a point. `face` is the anchor on the front of the face: +Z out, +Y up, +X to the left. */
export function turnTo(face: THREE.Matrix4, target: THREE.Vector3, inverse = new THREE.Matrix4()): Gaze {
  const local = target.clone().applyMatrix4(inverse.copy(face).invert());
  return { side: Math.atan2(local.x, local.z), up: Math.atan2(local.y, Math.hypot(local.x, local.z)), inward: Math.atan(APART.half / Math.max(local.length(), APART.least)) };
}

/** Who this person would look at: whoever they are talking or walking with, or else the nearest one who is close. */
export function watched(agent: AgentState, state: GameState): string | null {
  const gap = (other: AgentState) => Math.hypot(other.body.x - agent.body.x, other.body.y - agent.body.y, other.body.z - agent.body.z);
  const met = agent.task.targetId ? state.agents[agent.task.targetId] : undefined;
  if (met && met.id !== agent.id && gap(met) < NEAR.met) return met.id;
  let nearest: { id: string; distance: number } | null = null;
  for (const other of Object.values(state.agents)) {
    if (other.id === agent.id) continue;
    // Someone who is speaking draws the eye from further off.
    const distance = gap(other) * (other.speech && other.speech.until > state.clock.seconds ? 0.6 : 1);
    if (distance < NEAR.stranger && distance < (nearest?.distance ?? Infinity)) nearest = { id: other.id, distance };
  }
  return nearest?.id ?? null;
}

/** One person's eyes. Ask once a frame. */
export class GazeMotion {
  readonly now: Required<Gaze> = { side: 0, up: 0, inward: 0 };
  /** The eyes set off on a wide jump in the last frame. */
  jumped = false;
  private readonly seed: number;
  private seconds = 0;
  private aim = { side: 0, up: 0 };
  private rate = 38;

  constructor(id: string) {
    this.seed = seedOf(id) ^ 0x5bd1e995;
  }

  /** `turn` is where the person they watch is, or null if there is nobody. */
  update(turn: Gaze | null, dt: number): Required<Gaze> {
    this.seconds += dt;
    const seen = turn !== null && Math.abs(turn.side) < NOTICES;
    const hold = seen ? HOLDS.face : HOLDS.idle;
    const slot = Math.floor(this.seconds / hold);
    const [a, b, c] = [hash(this.seed, slot * 3), hash(this.seed, slot * 3 + 1), hash(this.seed, slot * 3 + 2)];
    const held = seen && c > AWAY;
    // On a face, eyes move between the other's eyes and mouth. With nobody there, they wander.
    const wide = held ? 0.035 : 0.3;
    const side = THREE.MathUtils.clamp((held ? turn.side : 0) + (a - 0.5) * 2 * wide, -TURNS.side, TURNS.side);
    const up = THREE.MathUtils.clamp((held ? turn.up : -0.03) + (b - 0.6) * wide, -TURNS.tall, TURNS.tall);
    // Eyes jump; they do not glide. A wide jump takes longer.
    const jump = Math.hypot(side - this.aim.side, up - this.aim.up);
    this.jumped = jump > WIDE_JUMP;
    if (jump > 0.02) this.rate = 3 / (JUMP.least + JUMP.more * Math.hypot(side - this.now.side, up - this.now.up));
    this.aim = { side, up };
    const quick = 1 - Math.exp(-this.rate * dt);
    this.now.side += (side - this.now.side) * quick;
    this.now.up += (up - this.now.up) * quick;
    // Turning in is slower than a jump.
    this.now.inward += ((held ? (turn.inward ?? 0) : 0) - this.now.inward) * (1 - Math.exp(-9 * dt));
    return this.now;
  }
}
