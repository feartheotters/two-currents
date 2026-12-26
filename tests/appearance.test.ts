import { describe, expect, it } from 'vitest';
import { CLOTHING_LAYERS, GARMENTS } from '../src/data/garments';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { appearanceKey, clearLayer, resolveAppearance, setLayer, setUndressed } from '../src/sim/appearance';
import { LAYER_IDS, type LayerState } from '../src/sim/types';
import { newWorld } from './helpers';

const BARE: LayerState = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };

describe('resolveAppearance', () => {
  it('returns one piece per filled layer, in layer order', () => {
    const look = LOVERS.yara.look;
    const resolved = resolveAppearance('yara', { layers: look.layers, undressed: false });
    expect(resolved.variant).toBe('fem');
    expect(resolved.pieces.map((piece) => piece.layer)).toEqual(LAYER_IDS.filter((layer) => look.layers[layer] !== null));
    expect(resolved.hidden).toEqual([]);
    expect(resolved.skin).toBe(look.skin);
  });

  it('hides clothing layers when undressed but keeps head and adornment', () => {
    const layers: LayerState = { head: 'palm_fibre_band', face: null, torso: 'cotton_wrap', legs: 'fibre_skirt', feet: 'fibre_sandals', adornment: 'muiraquita_half' };
    const resolved = resolveAppearance('yara', { layers, undressed: true });
    expect(resolved.undressed).toBe(true);
    expect(resolved.pieces.map((piece) => piece.layer)).toEqual(['head', 'adornment']);
    expect(resolved.hidden).toEqual([...CLOTHING_LAYERS]);
  });

  it('clears each layer independently', () => {
    const layers: LayerState = { head: 'palm_fibre_band', face: null, torso: 'cotton_wrap', legs: 'fibre_skirt', feet: 'fibre_sandals', adornment: 'muiraquita_half' };
    for (const layer of LAYER_IDS) {
      const resolved = resolveAppearance('yara', { layers: { ...layers, [layer]: null }, undressed: false });
      expect(resolved.pieces.map((piece) => piece.layer)).toEqual(LAYER_IDS.filter((id) => id !== layer && layers[id] !== null));
    }
    expect(resolveAppearance('yara', { layers: BARE, undressed: false }).pieces).toEqual([]);
  });

  it('ignores unknown garments and garments on the wrong layer', () => {
    const resolved = resolveAppearance('kaue', { layers: { ...BARE, torso: 'no_such_garment', legs: 'palm_fibre_band' }, undressed: false });
    expect(resolved.pieces).toEqual([]);
    expect(resolved.variant).toBe('masc');
  });

  it('works for residents and for ids it has never seen', () => {
    const resident = RESIDENTS[0];
    expect(resolveAppearance(resident.id, { layers: resident.look.layers, undressed: false }).variant).toBe(resident.variant);
    expect(resolveAppearance('stranger_1', { layers: BARE, undressed: false }).scale).toBeGreaterThan(0.8);
  });

  it('edits layers and the undressed flag on the character record', () => {
    const { state } = newWorld('yara');
    const record = state.agents.yara.appearance;
    const before = appearanceKey(record);
    expect(setLayer(state, 'yara', 'feet', 'fibre_sandals')).toBe(true);
    expect(setLayer(state, 'yara', 'feet', 'cotton_wrap')).toBe(false);
    expect(record.layers.feet).toBe('fibre_sandals');
    expect(appearanceKey(record)).not.toBe(before);
    expect(clearLayer(state, 'yara', 'torso')).toBe(true);
    expect(record.layers.torso).toBeNull();
    expect(setUndressed(state, 'yara', true)).toBe(true);
    expect(record.undressed).toBe(true);
    expect(record.layers.legs).not.toBeNull();
    expect(setUndressed(state, 'nobody', true)).toBe(false);
  });

  it('gives every garment a valid layer', () => {
    GARMENTS.forEach((garment) => expect(LAYER_IDS).toContain(garment.layer));
  });
});
