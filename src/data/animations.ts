/* ================================================================== */
/*  Animation table: which clip plays for each animation state.        */
/*  `pace` is the ground speed the clip was authored for; the view     */
/*  scales playback so feet match the body's real speed.               */
/* ================================================================== */

import type { AnimKey } from '../sim/types';

export interface AnimDef {
  clip: string;
  once?: boolean;
  pace?: number;
  /** Seconds to blend in from the previous state. */
  fade?: number;
}

export const ANIMATIONS: Record<AnimKey, AnimDef> = {
  idle: { clip: 'Idle_Loop' },
  walk: { clip: 'Walk_Loop', pace: 1.45 },
  run: { clip: 'Jog_Fwd_Loop', pace: 3.6 },
  sprint: { clip: 'Sprint_Loop', pace: 6.1, fade: 0.16 },
  jump: { clip: 'Jump_Start', once: true, fade: 0.08 },
  fall: { clip: 'Jump_Loop', fade: 0.18 },
  land: { clip: 'Jump_Land', once: true, fade: 0.06 },
  /* Arms and legs are put on the bark by src/view/climbPose.ts. */
  climb: { clip: 'Idle_Loop', fade: 0.2 },
  swim: { clip: 'Swim_Breaststroke', pace: 1.7, fade: 0.55 },
  swimIdle: { clip: 'Swim_Idle_Loop', fade: 0.6 },
  sit: { clip: 'Sitting_Idle_Loop', fade: 0.35 },
  sitTalk: { clip: 'Sitting_Talking_Loop', fade: 0.3 },
  talk: { clip: 'Idle_Talking_Loop', fade: 0.3 },
  gesture: { clip: 'Yes', fade: 0.25 },
  interact: { clip: 'Interact', fade: 0.2 },
  pickup: { clip: 'PickUp_Table', fade: 0.2 },
  work: { clip: 'Fixing_Kneeling', fade: 0.35 },
  harvest: { clip: 'Farm_Harvest', fade: 0.3 },
  foldArms: { clip: 'Idle_FoldArms_Loop', fade: 0.35 },
  carry: { clip: 'Walk_Carry_Loop', pace: 1.45 },
  eat: { clip: 'Consume', fade: 0.3 },
  paddle: { clip: 'Sitting_Idle_Loop', fade: 0.3 },
  /* Arms, legs and back are set by src/view/reposePose.ts, for these and for `sit`. */
  sitGround: { clip: 'Idle_Loop', fade: 0.4 },
  lie: { clip: 'Idle_Loop', fade: 0.4 },
};

export const DEFAULT_FADE = 0.22;
