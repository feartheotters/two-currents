/* ================================================================== */
/*  Wardrobe. Every garment is its own mesh on one of five layers,     */
/*  built by the character factory from the shape described here.      */
/*  Heights are in metres on the unscaled base body (1.83 m tall,      */
/*  arms out to the sides).                                            */
/* ================================================================== */

import type { LayerId } from '../sim/types';

/** A band of the body surface. Garment shells are grown from the body mesh inside these. */
export interface BodyBand {
  yMin: number;
  yMax: number;
  /** Distance from the body's centre line, to pick torso vs arms. */
  xMin: number;
  xMax: number;
}

export type GarmentShape =
  /** A second skin grown from the body inside the bands. Deforms with the body. */
  | { kind: 'shell'; bands: BodyBand[]; offset: number }
  /** A flared tube from the waist, skinned to the pelvis and thighs. */
  | { kind: 'skirt'; top: number; length: number; flare: number }
  /** Rigid rings on bones: headbands, armbands. */
  | { kind: 'rings'; bones: string[]; radius: number; tube: number; lift: number; feathers?: number }
  /** A cord round the neck with a carved stone. */
  | { kind: 'pendant'; stone: string }
  /** Flat soles under both feet. */
  | { kind: 'soles' };

export interface GarmentDef {
  id: string;
  layer: LayerId;
  label: string;
  color: string;
  roughness: number;
  shape: GarmentShape;
}

const TORSO = { xMin: 0, xMax: 0.215 };

export const GARMENTS: readonly GarmentDef[] = [
  { id: 'palm_fibre_band', layer: 'head', label: 'Palm-fibre headband', color: '#c9a660', roughness: 0.9, shape: { kind: 'rings', bones: ['Head'], radius: 0.098, tube: 0.012, lift: 0.105 } },
  { id: 'feather_circlet', layer: 'head', label: 'Macaw-feather circlet', color: '#b3261e', roughness: 0.8, shape: { kind: 'rings', bones: ['Head'], radius: 0.1, tube: 0.011, lift: 0.11, feathers: 9 } },
  { id: 'cotton_wrap', layer: 'torso', label: 'Woven cotton wrap', color: '#d9cba6', roughness: 0.95, shape: { kind: 'shell', bands: [{ yMin: 1.2, yMax: 1.44, ...TORSO }], offset: 0.012 } },
  { id: 'bark_cloth_sash', layer: 'torso', label: 'Bark-cloth sash', color: '#8a5b3c', roughness: 0.95, shape: { kind: 'shell', bands: [{ yMin: 1.08, yMax: 1.3, ...TORSO }], offset: 0.012 } },
  { id: 'fibre_cape', layer: 'torso', label: 'Buriti-fibre cape', color: '#b79c63', roughness: 1, shape: { kind: 'shell', bands: [{ yMin: 1.3, yMax: 1.53, xMin: 0, xMax: 0.3 }], offset: 0.016 } },
  { id: 'fibre_skirt', layer: 'legs', label: 'Buriti-fibre skirt', color: '#b99c5f', roughness: 1, shape: { kind: 'skirt', top: 1.05, length: 0.5, flare: 1.5 } },
  { id: 'cotton_kilt', layer: 'legs', label: 'Woven cotton kilt', color: '#cfbe97', roughness: 0.95, shape: { kind: 'skirt', top: 1.05, length: 0.36, flare: 1.28 } },
  { id: 'tanga', layer: 'legs', label: 'Painted tanga', color: '#a4522a', roughness: 0.85, shape: { kind: 'shell', bands: [{ yMin: 0.86, yMax: 1.05, ...TORSO }], offset: 0.011 } },
  { id: 'fibre_sandals', layer: 'feet', label: 'Plaited fibre sandals', color: '#9c7d48', roughness: 1, shape: { kind: 'soles' } },
  { id: 'muiraquita_half', layer: 'adornment', label: 'Greenstone frog half', color: '#3a2a1c', roughness: 0.9, shape: { kind: 'pendant', stone: '#10B981' } },
  { id: 'seed_armbands', layer: 'adornment', label: 'Seed armbands', color: '#6b2f1d', roughness: 0.7, shape: { kind: 'rings', bones: ['upperarm_l', 'upperarm_r'], radius: 0.052, tube: 0.011, lift: 0.14 } },
  { id: 'urucum_paint', layer: 'adornment', label: 'Urucum body paint', color: '#b23a1f', roughness: 0.8, shape: { kind: 'shell', bands: [{ yMin: 1.3, yMax: 1.6, xMin: 0.5, xMax: 0.72 }, { yMin: 0.22, yMax: 0.4, xMin: 0, xMax: 0.3 }], offset: 0.003 } },
  { id: 'genipap_paint', layer: 'adornment', label: 'Genipap line paint', color: '#1e2530', roughness: 0.8, shape: { kind: 'shell', bands: [{ yMin: 1.3, yMax: 1.6, xMin: 0.3, xMax: 0.44 }, { yMin: 0.55, yMax: 0.7, xMin: 0, xMax: 0.3 }], offset: 0.003 } },
];

export function findGarment(id: string): GarmentDef | undefined {
  return GARMENTS.find((garment) => garment.id === id);
}

export function garmentsFor(layer: LayerId): GarmentDef[] {
  return GARMENTS.filter((garment) => garment.layer === layer);
}

/** Layers that are hidden while a character's `undressed` flag is set. */
export const CLOTHING_LAYERS: readonly LayerId[] = ['torso', 'legs', 'feet'];
