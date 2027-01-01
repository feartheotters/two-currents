/* ================================================================== */
/*  Who lives here. The two lovers and fifteen residents across both   */
/*  towns. Roles are not tied to gender: both councils, both crafts    */
/*  and both watches are shared.                                       */
/* ================================================================== */

import type { AppearanceRecord, CharId, ClueMeaning, LayerState, Settlement, Variant } from '../sim/types';

export interface PersonDef {
  id: string;
  name: string;
  variant: Variant;
  settlement: Settlement;
  /** Short role shown under the name. */
  role: string;
  /** Hammock object id. */
  homeId: string;
  /** Workspot object id. */
  workId: string;
  /** Other workspots, taken in turn with the first through the day. */
  chores?: readonly string[];
  /** Hours added to the shared schedule, so the town does not move as one. */
  shift: number;
  look: AppearanceRecord;
}

const SKIN = ['#8d5a3b', '#7b4a2e', '#9a6644', '#6f4126', '#a06c48'];
const HAIR = ['#15110e', '#1e1611', '#241a12'];

function look(skin: number, hairStyle: AppearanceRecord['hairStyle'], scale: number, layers: Partial<LayerState>): AppearanceRecord {
  return {
    layers: { head: null, face: null, torso: null, legs: null, feet: null, adornment: null, ...layers },
    nudity: 'clad',
    skin: SKIN[skin % SKIN.length],
    hair: HAIR[skin % HAIR.length],
    hairStyle,
    scale,
  };
}

/* ------------------------------ Lovers ----------------------------- */

export interface LoverDef extends PersonDef {
  id: CharId;
  age: number;
  strengths: string[];
  /** The sign meaning this lover usually leaves when simulated. */
  routeMeaning: ClueMeaning;
}

export const LOVERS: Record<CharId, LoverDef> = {
  yara: {
    id: 'yara', name: 'Yara', age: 19, variant: 'fem', settlement: 'igapo_acu', role: 'River-scout and star-navigator', homeId: 'stilt_0_hammock', workId: 'work_hull', shift: 0,
    strengths: ['Basket weaving', 'Canoe navigation', 'Stealth', 'Water-reading', 'Trade'], routeMeaning: 'by_water',
    look: look(0, 'long', 0.905, { head: 'palm_fibre_band', torso: 'cotton_wrap', legs: 'fibre_skirt', adornment: 'muiraquita_half' }),
  },
  kaue: {
    id: 'kaue', name: 'Kauê', age: 20, variant: 'masc', settlement: 'ita_mirim', role: 'Ceramicist, healer-apprentice and archer', homeId: 'maloca_2_hammock_b', workId: 'work_kiln', shift: 0,
    strengths: ['Pottery', 'Tracking', 'Archery', 'Herbalism', 'Diplomacy'], routeMeaning: 'by_ridge',
    look: look(1, 'short', 0.935, { torso: 'bark_cloth_sash', legs: 'cotton_kilt', adornment: 'muiraquita_half' }),
  },
};

/* ----------------------------- Residents --------------------------- */

export const RESIDENTS: readonly PersonDef[] = [
  { id: 'taina', name: 'Tainá', variant: 'fem', settlement: 'ita_mirim', role: 'Council elder', homeId: 'maloca_0_hammock_a', workId: 'work_council', shift: 0, look: look(2, 'bun', 0.89, { head: 'feather_circlet', torso: 'fibre_cape', legs: 'fibre_skirt', adornment: 'seed_armbands' }) },
  { id: 'moacir', name: 'Moacir', variant: 'masc', settlement: 'ita_mirim', role: 'Council elder', homeId: 'maloca_1_hammock_a', workId: 'work_council_b', shift: 0.3, look: look(3, 'cropped', 0.92, { head: 'feather_circlet', legs: 'cotton_kilt', adornment: 'genipap_paint' }) },
  { id: 'jaci', name: 'Jaci', variant: 'fem', settlement: 'ita_mirim', role: 'Master potter', homeId: 'maloca_2_hammock_a', workId: 'work_kiln', shift: -0.4, look: look(4, 'bun', 0.9, { torso: 'cotton_wrap', legs: 'cotton_kilt', adornment: 'urucum_paint' }) },
  { id: 'ubirajara', name: 'Ubirajara', variant: 'masc', settlement: 'ita_mirim', role: 'Healer', homeId: 'maloca_3_hammock_a', workId: 'work_herbs', shift: 0.5, look: look(0, 'long', 0.94, { head: 'palm_fibre_band', torso: 'fibre_cape', legs: 'cotton_kilt', adornment: 'seed_armbands' }) },
  { id: 'iracema', name: 'Iracema', variant: 'fem', settlement: 'ita_mirim', role: 'Archer of the gate watch', homeId: 'maloca_4_hammock_a', workId: 'work_gate', chores: ['work_carving'], shift: -0.6, look: look(1, 'cropped', 0.925, { torso: 'bark_cloth_sash', legs: 'tanga', adornment: 'genipap_paint' }) },
  { id: 'raoni', name: 'Raoni', variant: 'masc', settlement: 'ita_mirim', role: 'Manioc gardener', homeId: 'maloca_5_hammock_a', workId: 'work_garden', chores: ['work_roots'], shift: 0.2, look: look(2, 'short', 0.93, { legs: 'cotton_kilt', feet: 'fibre_sandals' }) },
  { id: 'potira', name: 'Potira', variant: 'fem', settlement: 'ita_mirim', role: 'Orchard keeper', homeId: 'maloca_6_hammock_a', workId: 'work_orchard', chores: ['work_fruit'], shift: -0.2, look: look(3, 'long', 0.895, { head: 'palm_fibre_band', torso: 'cotton_wrap', legs: 'fibre_skirt' }) },
  { id: 'caua', name: 'Cauã', variant: 'masc', settlement: 'ita_mirim', role: 'Weaver', homeId: 'maloca_7_hammock_a', workId: 'work_weave', shift: 0.6, look: look(4, 'bun', 0.915, { torso: 'bark_cloth_sash', legs: 'cotton_kilt', adornment: 'urucum_paint' }) },

  { id: 'jurema', name: 'Jurema', variant: 'fem', settlement: 'igapo_acu', role: 'Canoe-master', homeId: 'stilt_1_hammock', workId: 'work_hull', shift: -0.5, look: look(1, 'bun', 0.92, { torso: 'bark_cloth_sash', legs: 'cotton_kilt', adornment: 'seed_armbands' }) },
  { id: 'aritana', name: 'Aritana', variant: 'masc', settlement: 'igapo_acu', role: 'Fish dryer', homeId: 'stilt_2_hammock', workId: 'work_racks_0', shift: 0.1, look: look(2, 'cropped', 0.945, { legs: 'tanga', adornment: 'urucum_paint' }) },
  { id: 'kaya', name: 'Kaya', variant: 'fem', settlement: 'igapo_acu', role: 'Fisher', homeId: 'stilt_3_hammock', workId: 'work_fish', shift: -0.3, look: look(3, 'long', 0.9, { torso: 'cotton_wrap', legs: 'tanga' }) },
  { id: 'piata', name: 'Piatã', variant: 'masc', settlement: 'igapo_acu', role: 'Net-mender', homeId: 'stilt_4_hammock', workId: 'work_nets', shift: 0.4, look: look(4, 'short', 0.91, { head: 'palm_fibre_band', legs: 'cotton_kilt' }) },
  { id: 'anahi', name: 'Anahí', variant: 'fem', settlement: 'igapo_acu', role: 'Trader and steerswoman', homeId: 'stilt_5_hammock', workId: 'work_trade', shift: 0.7, look: look(0, 'bun', 0.9, { head: 'feather_circlet', torso: 'fibre_cape', legs: 'fibre_skirt', adornment: 'seed_armbands' }) },
  { id: 'ubirata', name: 'Ubiratã', variant: 'masc', settlement: 'igapo_acu', role: 'Fish dryer', homeId: 'stilt_2_hammock', workId: 'work_racks_1', shift: -0.7, look: look(1, 'long', 0.93, { torso: 'bark_cloth_sash', legs: 'tanga', feet: 'fibre_sandals' }) },
  { id: 'yacy', name: 'Yacy', variant: 'fem', settlement: 'igapo_acu', role: 'Port elder', homeId: 'stilt_1_hammock', workId: 'work_racks_2', shift: 0.2, look: look(2, 'bun', 0.885, { head: 'palm_fibre_band', torso: 'fibre_cape', legs: 'fibre_skirt', adornment: 'genipap_paint' }) },
];

export function findPerson(id: string): PersonDef | undefined {
  return id === 'yara' || id === 'kaue' ? LOVERS[id] : RESIDENTS.find((person) => person.id === id);
}

/** A stable look for ids that are not in the data (dev-spawned NPCs). */
export function fallbackLook(id: string): AppearanceRecord {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const n = Math.abs(hash);
  return look(n % 5, (['short', 'bun', 'long', 'cropped'] as const)[n % 4], 0.89 + (n % 6) * 0.01, { torso: n % 2 ? 'cotton_wrap' : 'bark_cloth_sash', legs: n % 3 ? 'cotton_kilt' : 'fibre_skirt' });
}

/* ------------------------------ Schedule --------------------------- */

export type Activity = 'sleep' | 'eat' | 'work' | 'gather';

/** The shared day. Each resident shifts it by their own `shift`. */
export const SCHEDULE: ReadonlyArray<{ from: number; to: number; activity: Activity }> = [
  { from: 0, to: 5.5, activity: 'sleep' },
  { from: 5.5, to: 6.5, activity: 'eat' },
  { from: 6.5, to: 11.5, activity: 'work' },
  { from: 11.5, to: 13, activity: 'eat' },
  { from: 13, to: 16.5, activity: 'work' },
  { from: 16.5, to: 20.5, activity: 'gather' },
  { from: 20.5, to: 24, activity: 'sleep' },
];

export function activityAt(hourOfDay: number, shift: number): Activity {
  const hour = (((hourOfDay - shift) % 24) + 24) % 24;
  return SCHEDULE.find((block) => hour >= block.from && hour < block.to)?.activity ?? 'sleep';
}
