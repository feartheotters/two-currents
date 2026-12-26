/* ================================================================== */
/*  Shape of every authored line of narrative.                         */
/* ================================================================== */

import type { ActNumber, Heat } from '../../sim/types';

export type ProseMood = 'calm' | 'tense' | 'tender' | 'ominous' | 'hopeful' | 'wistful';

export interface ProseEntry {
  id: string;
  /** 0 = outside the acts (title, journal, small talk, toasts). */
  act: ActNumber;
  /** Story beat this line belongs to, for authors and tools. */
  beat: string;
  text: string;
  mood: ProseMood;
  /** Set both to make this entry an alternate rendering of another id. */
  variantOf?: string;
  heat?: Heat;
}
