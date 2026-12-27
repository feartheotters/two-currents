/* ================================================================== */
/*  Body proportions as data. Every body is described by the same      */
/*  seven measurements, in metres. The character factory reshapes the  */
/*  base mesh and its skeleton to match, and garments are cut from     */
/*  the result. Edit numbers live in the dev panel's Body tab, then    */
/*  paste the logged JSON over a `metrics` block here.                 */
/* ================================================================== */

import type { Variant } from '../sim/types';

/** Every base mesh. The two mannequins are named after their variant; realistic bodies have names of their own. */
export type BodyId = Variant | 'real_masc';

export interface BodyMetrics {
  /** Sole to crown. A person's own `look.scale` multiplies this. */
  height: number;
  /** Between the two shoulder joints. */
  shoulderWidth: number;
  /** Front to back at the chest, three quarters of the way from hip joint to shoulder joint. */
  chestDepth: number;
  /** The narrowest width between hips and chest. */
  waistWidth: number;
  /** Width at the height of the hip joints. */
  hipWidth: number;
  /** Round the middle of one thigh. Arms and calves thicken with it. */
  limbGirth: number;
  /** Head size against the body. 1 means the head's mean diameter is HEAD_FRACTION of the height. */
  headScale: number;
}

export const METRIC_KEYS = ['height', 'shoulderWidth', 'chestDepth', 'waistWidth', 'hipWidth', 'limbGirth', 'headScale'] as const satisfies ReadonlyArray<keyof BodyMetrics>;

/** The head's mean diameter (halfway between its width and its depth) as a share of height, at headScale 1. */
export const HEAD_FRACTION = 0.11;

/** The head's mean diameter in metres. */
export function headDiameter(metrics: BodyMetrics): number {
  return metrics.height * HEAD_FRACTION * metrics.headScale;
}

/** The rig's stable bone names that garments and code may refer to. Same names on every body. */
export type BoneName =
  | 'pelvis' | 'spine_01' | 'spine_02' | 'spine_03' | 'neck_01' | 'Head'
  | 'clavicle_l' | 'upperarm_l' | 'lowerarm_l' | 'hand_l' | 'clavicle_r' | 'upperarm_r' | 'lowerarm_r' | 'hand_r'
  | 'thigh_l' | 'calf_l' | 'foot_l' | 'ball_l' | 'thigh_r' | 'calf_r' | 'foot_r' | 'ball_r'
  | 'anchor_face';

export interface BodyDef {
  metrics: BodyMetrics;
  /** Where the eyes sit, from the head joint (0) to the crown (1). Places eyes and `anchor_face`. */
  eyeLine: number;
}

export const BODIES: Record<BodyId, BodyDef> = {
  masc: { metrics: { height: 1.8292, shoulderWidth: 0.3838, chestDepth: 0.2646, waistWidth: 0.2356, hipWidth: 0.3274, limbGirth: 0.4898, headScale: 0.9872 }, eyeLine: 0.664 },
  fem: { metrics: { height: 1.8082, shoulderWidth: 0.303, chestDepth: 0.2337, waistWidth: 0.1971, hipWidth: 0.3659, limbGirth: 0.5078, headScale: 0.9516 }, eyeLine: 0.7 },
  real_masc: { metrics: { height: 1.8292, shoulderWidth: 0.4143, chestDepth: 0.2342, waistWidth: 0.2729, hipWidth: 0.3469, limbGirth: 0.5372, headScale: 0.9701 }, eyeLine: 0.36 },
};

/** Who has a realistic body. Everyone else is a mannequin. Not in the save: change this and old saves follow. */
const REALISTIC: Readonly<Record<string, BodyId>> = {
  kaue: 'real_masc',
};

export function bodyFor(personId: string, variant: Variant): BodyId {
  return REALISTIC[personId] ?? variant;
}
