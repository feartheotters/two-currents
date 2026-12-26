/* ================================================================== */
/*  Appearance contract. Pure data in, pure data out: which garment    */
/*  meshes a character shows. The character factory in the view        */
/*  builds one mesh per piece returned here.                           */
/* ================================================================== */

import { CLOTHING_LAYERS, findGarment, type GarmentDef } from '../data/garments';
import { fallbackLook, findPerson } from '../data/residents';
import { LAYER_IDS, type AppearanceRecord, type GameState, type LayerId, type LayerState, type Variant } from './types';

export interface AppearanceRequest {
  layers: LayerState;
  undressed: boolean;
}

export interface ResolvedAppearance {
  variant: Variant;
  skin: string;
  hair: string;
  hairStyle: AppearanceRecord['hairStyle'];
  scale: number;
  undressed: boolean;
  /** Garments to show, in layer order. An empty layer is simply absent. */
  pieces: GarmentDef[];
  /** Layers that hold a piece but are hidden because the character is undressed. */
  hidden: LayerId[];
}

/**
 * Resolves what a character wears.
 * - Each layer shows its piece if the id is a known garment on that layer.
 * - `undressed` hides torso, legs and feet. Head and adornment stay. The layer ids are kept.
 * - Body traits (variant, skin, hair, scale) come from the character's data entry.
 */
export function resolveAppearance(charId: string, request: AppearanceRequest): ResolvedAppearance {
  const person = findPerson(charId);
  const base = person?.look ?? fallbackLook(charId);
  const pieces: GarmentDef[] = [];
  const hidden: LayerId[] = [];
  for (const layer of LAYER_IDS) {
    const garment = findGarment(request.layers[layer] ?? '');
    if (!garment || garment.layer !== layer) continue;
    if (request.undressed && CLOTHING_LAYERS.includes(layer)) hidden.push(layer);
    else pieces.push(garment);
  }
  return { variant: person?.variant ?? 'fem', skin: base.skin, hair: base.hair, hairStyle: base.hairStyle, scale: base.scale, undressed: request.undressed, pieces, hidden };
}

/* ------------------------- State operations ------------------------ */

/** Puts a garment on a layer. Ignored if the piece is unknown or belongs to another layer. */
export function setLayer(state: GameState, agentId: string, layer: LayerId, garmentId: string): boolean {
  const agent = state.agents[agentId];
  const garment = findGarment(garmentId);
  if (!agent || !garment || garment.layer !== layer) return false;
  agent.appearance.layers[layer] = garmentId;
  return true;
}

export function clearLayer(state: GameState, agentId: string, layer: LayerId): boolean {
  const agent = state.agents[agentId];
  if (!agent) return false;
  agent.appearance.layers[layer] = null;
  return true;
}

export function setUndressed(state: GameState, agentId: string, undressed: boolean): boolean {
  const agent = state.agents[agentId];
  if (!agent) return false;
  agent.appearance.undressed = undressed;
  return true;
}

/** A string that changes whenever the visible appearance changes. The view rebuilds on it. */
export function appearanceKey(appearance: AppearanceRecord): string {
  return `${LAYER_IDS.map((layer) => appearance.layers[layer] ?? '-').join('|')}|${appearance.undressed ? 'u' : 'd'}|${appearance.skin}|${appearance.hairStyle}|${appearance.scale}`;
}
