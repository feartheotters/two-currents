/* ================================================================== */
/*  Faces. Each body ships one face and three ways to change it. A     */
/*  person is a blend of those, so nobody in the world shares a face.  */
/*  Not in the save: edit this and old saves follow.                   */
/* ================================================================== */

export interface Features {
  /** Wider jaw, nose and mouth. About -0.5 to 1. */
  broad: number;
  /** Longer and finer, with a higher nose. About -0.5 to 1. */
  narrow: number;
  /** Hollower cheeks and heavier eyes. From OLD_SKIN up, the skin is an old person's too. */
  old: number;
  /** How far the hair has gone grey, 0 to 1. */
  grey: number;
}

export const OLD_SKIN = 0.6;

const PLAIN: Features = { broad: 0, narrow: 0, old: 0, grey: 0 };

const PEOPLE: Readonly<Record<string, Partial<Features>>> = {
  yara: {},
  kaue: {},

  taina: { broad: 0.35, old: 1, grey: 0.85 },
  jaci: { broad: 0.9, narrow: 0.1, old: 0.35, grey: 0.1 },
  iracema: { broad: -0.4, narrow: 0.75 },
  potira: { broad: 0.55, narrow: -0.35 },
  jurema: { broad: 0.45, narrow: 0.6, old: 0.45, grey: 0.15 },
  kaya: { broad: -0.45, narrow: 0.3 },
  anahi: { broad: 0.1, narrow: 0.95, old: 0.2 },
  yacy: { broad: 0.7, narrow: 0.35, old: 0.9, grey: 0.65 },

  moacir: { broad: 0.2, narrow: 0.4, old: 1, grey: 0.75 },
  ubirajara: { broad: 0.8, old: 0.5, grey: 0.25 },
  raoni: { broad: 1, narrow: 0.3, old: 0.2 },
  caua: { broad: -0.45, narrow: 0.65 },
  aritana: { broad: 0.6, narrow: -0.4, old: 0.15 },
  piata: { broad: -0.2, narrow: 1, old: 0.3 },
  ubirata: { broad: 0.45, narrow: 0.75 },
};

/** A person's face. Ids that are not in the table (dev-spawned people) get a stable one of their own. */
export function featuresOf(id: string): Features {
  const known = PEOPLE[id];
  if (known) return { ...PLAIN, ...known };
  let hash = 7;
  for (const ch of id) hash = Math.imul(hash, 31) + ch.charCodeAt(0);
  const part = (shift: number) => ((hash >>> shift) & 255) / 255;
  return { broad: part(0) * 1.4 - 0.4, narrow: part(8) * 1.3 - 0.4, old: part(16) * 0.5, grey: 0 };
}
