/* ================================================================== */
/*  Animation table: which clip plays for each animation state.        */
/*  `pace` is the ground speed at which the clip's feet do not slide,  */
/*  for a body at scale 1, measured from the clips. At other speeds    */
/*  steps get both quicker and longer: `quicker` is the share of the   */
/*  difference made up by quicker steps, for people seen up close.     */
/* ================================================================== */

import type { AnimKey } from '../sim/types';

export interface AnimDef {
  clip: string;
  once?: boolean;
  pace?: number;
  quicker?: number;
  /** Seconds to blend in from the previous state. */
  fade?: number;
}

export const ANIMATIONS: Record<AnimKey, AnimDef> = {
  idle: { clip: 'Idle_Loop' },
  walk: { clip: 'Walk_Loop', pace: 1.13, quicker: 0.5 },
  run: { clip: 'Jog_Fwd_Loop', pace: 6.2, quicker: 0.15 },
  sprint: { clip: 'Sprint_Loop', pace: 9.4, quicker: 0.2, fade: 0.16 },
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
  carry: { clip: 'Walk_Carry_Loop', pace: 0.72, quicker: 0.6 },
  eat: { clip: 'Consume', fade: 0.3 },
  paddle: { clip: 'Sitting_Idle_Loop', fade: 0.3 },
  /* Arms, legs and back are set by src/view/reposePose.ts, for these and for `sit`. */
  sitGround: { clip: 'Idle_Loop', fade: 0.4 },
  lie: { clip: 'Idle_Loop', fade: 0.4 },
};

export const DEFAULT_FADE = 0.22;
