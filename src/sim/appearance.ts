/* ================================================================== */
/*  Appearance contract. Pure data in, pure data out: which garment    */
/*  meshes a character shows. The character factory in the view        */
/*  builds one mesh per piece returned here.                           */
/* ================================================================== */

import { CLOTHING_LAYERS, findGarment, type GarmentDef } from '../data/garments';
import { fallbackLook, findPerson } from '../data/residents';
import { LAYER_IDS, type AppearanceRecord, type GameState, type LayerId, type LayerState, type Nudity, type Variant } from './types';

export interface AppearanceRequest {
  layers: LayerState;
  /** `under` hides the clothing. Asking for `clad` with nothing to put on still gives `under`. */
  nudity: Nudity;
  /** The wearer's body, where the caller knows it. Otherwise it comes from their data entry. */
  variant?: Variant;
}

export interface ResolvedAppearance {
  variant: Variant;
  /** Which body model to draw. The view falls back to `variant`'s if it has none by this name. */
  modelKey: string;
  skin: string;
  hair: string;
  hairStyle: AppearanceRecord['hairStyle'];
  scale: number;
  nudity: Nudity;
  /** The same thing as a yes or no. */
  undressed: boolean;
  /** Garments to show, in layer order. An empty layer is simply absent. */
  pieces: GarmentDef[];
  /** Layers that hold a piece but are hidden because the character is undressed. */
  hidden: LayerId[];
}

const isClothing = (layer: LayerId): boolean => CLOTHING_LAYERS.includes(layer);

/** What a set of layers amounts to when nobody has undressed: `clad` if any clothing layer holds a real piece. */
export function nudityOf(layers: LayerState): Nudity {
  return CLOTHING_LAYERS.some((layer) => findGarment(layers[layer] ?? '')?.layer === layer) ? 'clad' : 'under';
}

/** The name of the body model someone is drawn with. For now it is always their variant. */
export function modelKeyOf(variant: Variant): string {
  return variant;
}

export function isUndressed(appearance: Pick<AppearanceRecord, 'nudity'>): boolean {
  return appearance.nudity !== 'clad';
}

/**
 * Resolves what a character wears.
 * - Each layer shows its piece if the id is a known garment on that layer.
 * - `under` hides torso, legs and feet. Head, face and adornment stay. The layer ids are kept.
 * - The body underneath is always the same one, with its cotton underlayer.
 * - Body traits (variant, skin, hair, scale) come from the character's data entry.
 */
export function resolveAppearance(charId: string, request: AppearanceRequest): ResolvedAppearance {
  const person = findPerson(charId);
  const base = person?.look ?? fallbackLook(charId);
  const pieces: GarmentDef[] = [];
  const hidden: LayerId[] = [];
  const nudity = isUndressed(request) ? 'under' : nudityOf(request.layers);
  for (const layer of LAYER_IDS) {
    const garment = findGarment(request.layers[layer] ?? '');
    if (!garment || garment.layer !== layer) continue;
    if (nudity === 'under' && isClothing(layer)) hidden.push(layer);
    else pieces.push(garment);
  }
  const variant = request.variant ?? person?.variant ?? 'fem';
  return { variant, modelKey: modelKeyOf(variant), skin: base.skin, hair: base.hair, hairStyle: base.hairStyle, scale: base.scale, nudity, undressed: nudity !== 'clad', pieces, hidden };
}

/* ------------------------- State operations ------------------------ */

/** Puts a garment on a layer. Ignored if the piece is unknown or belongs to another layer. Putting on clothes means getting dressed. */
export function setLayer(state: GameState, agentId: string, layer: LayerId, garmentId: string): boolean {
  const agent = state.agents[agentId];
  const garment = findGarment(garmentId);
  if (!agent || !garment || garment.layer !== layer) return false;
  agent.appearance.layers[layer] = garmentId;
  if (isClothing(layer)) agent.appearance.nudity = 'clad';
  return true;
}

export function clearLayer(state: GameState, agentId: string, layer: LayerId): boolean {
  const agent = state.agents[agentId];
  if (!agent) return false;
  agent.appearance.layers[layer] = null;
  if (!isUndressed(agent.appearance)) agent.appearance.nudity = nudityOf(agent.appearance.layers);
  return true;
}

/** Undresses to the underlayer, or puts the kept clothes back on. */
export function setUndressed(state: GameState, agentId: string, undressed: boolean): boolean {
  const agent = state.agents[agentId];
  if (!agent) return false;
  agent.appearance.nudity = undressed ? 'under' : nudityOf(agent.appearance.layers);
  return true;
}

/** A string that changes whenever the visible appearance changes. The view rebuilds on it. */
export function appearanceKey(appearance: AppearanceRecord, modelKey: string): string {
  return `${modelKey}|${LAYER_IDS.map((layer) => appearance.layers[layer] ?? '-').join('|')}|${appearance.nudity}|${appearance.skin}|${appearance.hairStyle}|${appearance.scale}`;
}
