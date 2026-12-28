/* ================================================================== */
/*  Wardrobe. Every garment is its own mesh on one of the layers,      */
/*  built by the character factory from the shape described here.      */
/*                                                                     */
/*  No garment states a size. A shape is written in ratios, and its    */
/*  fitProfile says which bones it hangs from and which of the         */
/*  wearer's BodyMetrics set its dimensions. Change the body and the   */
/*  garment is cut to fit.                                             */
/* ================================================================== */

import type { LayerId } from '../sim/types';
import type { BodyMetrics, BoneName } from './bodies';

/** A band round the trunk, placed from the garment's first anchor bone. */
export interface TrunkBand {
  /** Lower and upper edge above the anchor joint, as shares of the wearer's height. */
  from: number;
  to: number;
  /** Farthest distance from the centre line, as a multiple of shoulderWidth. */
  outer: number;
}

/** A band round one limb. Follows the limb, so it works whatever pose the body rests in. */
export interface LimbBand {
  bone: BoneName;
  /** Start and end along the bone: 0 at its joint, 1 at the next joint. */
  from: number;
  to: number;
}

export type BodyBand = TrunkBand | LimbBand;

export interface FitProfile {
  /**
   * Bones the garment is placed from. The first is the origin; rings use one ring per bone.
   * Upper-body pieces hang from the shoulder joint, not the spine: rigs place spine joints differently.
   */
  anchors: BoneName[];
  /** The garment's own dimensions, as multiples of the wearer's metrics. Each shape says which it reads. */
  scales: Partial<BodyMetrics>;
}

export type GarmentShape =
  /** A second skin grown from the body inside the bands. Deforms with the body. scales.height = thickness. */
  | { kind: 'shell'; bands: BodyBand[] }
  /** A wrapped sheet hanging in folds from the waist, skinned to the pelvis and thighs. scales.hipWidth = waistband width, scales.height = length. */
  | { kind: 'skirt'; rise: number; flare: number }
  /**
   * Rigid rings round bones: a flat band on the head, a string of seeds on a limb. scales.headScale (of the head's
   * diameter) or scales.limbGirth = radius. `lift` is 0-1 along a limb bone, or from eye line to crown on the head.
   * `tube` is a share of the radius.
   */
  | { kind: 'rings'; tube: number; lift: number; feathers?: number }
  /** A cord round the neck with a carved stone. scales.height = cord radius. */
  | { kind: 'pendant'; stone: string }
  /** Flat soles under both feet. scales.height = length. */
  | { kind: 'soles' };

/** What a garment is made of, or drawn with. See view/fabric.ts. */
export type Fabric = 'cotton' | 'bark' | 'fibre' | 'plaited' | 'urucum' | 'genipap';

export interface GarmentDef {
  id: string;
  layer: LayerId;
  label: string;
  color: string;
  fabric: Fabric;
  roughness: number;
  shape: GarmentShape;
  fitProfile: FitProfile;
}

/** How far from the centre line a band reaches, in shoulder widths. The chest stops short of the arms; the hips are wider. */
const CHEST = { outer: 0.53 };
const HIPS = { outer: 0.63 };

function bothSides(limb: 'upperarm' | 'lowerarm' | 'thigh' | 'calf', from: number, to: number): LimbBand[] {
  return [{ bone: `${limb}_l`, from, to }, { bone: `${limb}_r`, from, to }];
}

/** A thin cloth layer, and a painted line that sits just off the skin. */
const CLOTH: Partial<BodyMetrics> = { height: 0.0066 };
const PAINT: Partial<BodyMetrics> = { height: 0.0016 };

export const GARMENTS: readonly GarmentDef[] = [
  { id: 'palm_fibre_band', layer: 'head', label: 'Palm-fibre headband', color: '#c9a660', fabric: 'plaited', roughness: 0.9, shape: { kind: 'rings', tube: 0.11, lift: 0.36 }, fitProfile: { anchors: ['Head'], scales: { headScale: 0.52 } } },
  { id: 'feather_circlet', layer: 'head', label: 'Macaw-feather circlet', color: '#b3261e', fabric: 'plaited', roughness: 0.8, shape: { kind: 'rings', tube: 0.1, lift: 0.38, feathers: 9 }, fitProfile: { anchors: ['Head'], scales: { headScale: 0.52 } } },
  { id: 'cotton_wrap', layer: 'torso', label: 'Woven cotton wrap', color: '#c0a375', fabric: 'cotton', roughness: 0.95, shape: { kind: 'shell', bands: [{ from: -0.1318, to: -0.0005, ...CHEST }] }, fitProfile: { anchors: ['upperarm_l'], scales: CLOTH } },
  { id: 'bark_cloth_sash', layer: 'torso', label: 'Bark-cloth sash', color: '#a97b4e', fabric: 'bark', roughness: 0.95, shape: { kind: 'shell', bands: [{ from: -0.197, to: -0.077, ...CHEST }] }, fitProfile: { anchors: ['upperarm_l'], scales: CLOTH } },
  { id: 'fibre_cape', layer: 'torso', label: 'Buriti-fibre cape', color: '#b79c63', fabric: 'fibre', roughness: 1, shape: { kind: 'shell', bands: [{ from: -0.077, to: 0.0487, outer: 0.8 }] }, fitProfile: { anchors: ['upperarm_l'], scales: { height: 0.0087 } } },
  { id: 'fibre_skirt', layer: 'legs', label: 'Buriti-fibre skirt', color: '#b99c5f', fabric: 'fibre', roughness: 1, shape: { kind: 'skirt', rise: 0.0727, flare: 1.5 }, fitProfile: { anchors: ['pelvis', 'thigh_l', 'thigh_r'], scales: { hipWidth: 1.06, height: 0.2734 } } },
  { id: 'cotton_kilt', layer: 'legs', label: 'Woven cotton kilt', color: '#b29263', fabric: 'cotton', roughness: 0.95, shape: { kind: 'skirt', rise: 0.0727, flare: 1.28 }, fitProfile: { anchors: ['pelvis', 'thigh_l', 'thigh_r'], scales: { hipWidth: 1.06, height: 0.1968 } } },
  { id: 'tanga', layer: 'legs', label: 'Painted tanga', color: '#a4522a', fabric: 'cotton', roughness: 0.85, shape: { kind: 'shell', bands: [{ from: -0.0312, to: 0.0727, ...HIPS }] }, fitProfile: { anchors: ['pelvis'], scales: { height: 0.006 } } },
  { id: 'fibre_sandals', layer: 'feet', label: 'Plaited fibre sandals', color: '#9c7d48', fabric: 'plaited', roughness: 1, shape: { kind: 'soles' }, fitProfile: { anchors: ['foot_l', 'foot_r'], scales: { height: 0.1476 } } },
  { id: 'muiraquita_half', layer: 'adornment', label: 'Greenstone frog half', color: '#3a2a1c', fabric: 'plaited', roughness: 0.9, shape: { kind: 'pendant', stone: '#10B981' }, fitProfile: { anchors: ['upperarm_l', 'spine_03'], scales: { height: 0.0448 } } },
  { id: 'seed_armbands', layer: 'adornment', label: 'Seed armbands', color: '#6b2f1d', fabric: 'plaited', roughness: 0.7, shape: { kind: 'rings', tube: 0.21, lift: 0.51 }, fitProfile: { anchors: ['upperarm_l', 'upperarm_r'], scales: { limbGirth: 0.106 } } },
  { id: 'urucum_paint', layer: 'adornment', label: 'Urucum body paint', color: '#8e2f1b', fabric: 'urucum', roughness: 0.8, shape: { kind: 'shell', bands: [...bothSides('lowerarm', 0.12, 0.93), ...bothSides('calf', 0.31, 0.73)] }, fitProfile: { anchors: ['lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r'], scales: PAINT } },
  { id: 'genipap_paint', layer: 'adornment', label: 'Genipap line paint', color: '#1e2530', fabric: 'genipap', roughness: 0.8, shape: { kind: 'shell', bands: [...bothSides('upperarm', 0.39, 0.9), ...bothSides('thigh', 0.58, 0.955)] }, fitProfile: { anchors: ['upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'], scales: PAINT } },
];

export function findGarment(id: string): GarmentDef | undefined {
  return GARMENTS.find((garment) => garment.id === id);
}

export function garmentsFor(layer: LayerId): GarmentDef[] {
  return GARMENTS.filter((garment) => garment.layer === layer);
}

/** Clothing: the layers that are hidden when a character is down to the underlayer. Head, face and adornment stay. */
export const CLOTHING_LAYERS: readonly LayerId[] = ['torso', 'legs', 'feet'];
