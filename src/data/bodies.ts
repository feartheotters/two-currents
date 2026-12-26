/* ================================================================== */
/*  Body proportions as data. Every body is described by the same      */
/*  seven measurements, in metres. The character factory reshapes the  */
/*  base mesh and its skeleton to match, and garments are cut from     */
/*  the result. Edit numbers live in the dev panel's Body tab, then    */
/*  paste the logged JSON over a `metrics` block here.                 */
/* ================================================================== */

import type { Variant } from '../sim/types';

export interface BodyMetrics {
  /** Sole to crown. A person's own `look.scale` multiplies this. */
  height: number;
  /** Between the two shoulder joints. */
  shoulderWidth: number;
  /** Front to back at the chest, at the height of the spine_03 joint. */
  chestDepth: number;
  /** The narrowest width between hips and chest. */
  waistWidth: number;
  /** Width at the height of the hip joints. */
  hipWidth: number;
  /** Round the middle of one thigh. Arms and calves thicken with it. */
  limbGirth: number;
  /** Head size against the body. 1 puts the crown HEAD_FRACTION of the height above the head joint. */
  headScale: number;
}

export const METRIC_KEYS = ['height', 'shoulderWidth', 'chestDepth', 'waistWidth', 'hipWidth', 'limbGirth', 'headScale'] as const satisfies ReadonlyArray<keyof BodyMetrics>;

/** Share of the body's height between the head joint and the crown when headScale is 1. */
export const HEAD_FRACTION = 0.14;

/** Head joint to crown, in metres. */
export function headHeight(metrics: BodyMetrics): number {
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

export const BODIES: Record<Variant, BodyDef> = {
  masc: { metrics: { height: 1.8292, shoulderWidth: 0.3838, chestDepth: 0.2648, waistWidth: 0.2348, hipWidth: 0.3274, limbGirth: 0.4898, headScale: 1.0172 }, eyeLine: 0.664 },
  fem: { metrics: { height: 1.8082, shoulderWidth: 0.303, chestDepth: 0.2337, waistWidth: 0.1973, hipWidth: 0.3659, limbGirth: 0.5078, headScale: 0.9461 }, eyeLine: 0.7 },
};
