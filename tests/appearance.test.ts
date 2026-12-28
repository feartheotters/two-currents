import { describe, expect, it } from 'vitest';
import { CLOTHING_LAYERS, GARMENTS } from '../src/data/garments';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { appearanceKey, clearLayer, isUndressed, nudityOf, resolveAppearance, setLayer, setUndressed } from '../src/sim/appearance';
import { deserialize, serialize } from '../src/sim/save';
import { LAYER_IDS, NUDITY_STATES, type LayerState } from '../src/sim/types';
import { newWorld } from './helpers';

const BARE: LayerState = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };
const FACE_PIECE = GARMENTS.find((garment) => garment.layer === 'face')?.id ?? null;

describe('resolveAppearance', () => {
  it('returns one piece per filled layer, in layer order', () => {
    const look = LOVERS.yara.look;
    const resolved = resolveAppearance('yara', { layers: look.layers, nudity: 'clad' });
    expect(resolved.variant).toBe('fem');
    expect(resolved.pieces.map((piece) => piece.layer)).toEqual(LAYER_IDS.filter((layer) => look.layers[layer] !== null));
    expect(resolved.hidden).toEqual([]);
    expect(resolved.skin).toBe(look.skin);
  });

  it('hides clothing at `under` but keeps head, face and adornment', () => {
    const layers: LayerState = { head: 'palm_fibre_band', face: FACE_PIECE, torso: 'cotton_wrap', legs: 'fibre_skirt', feet: 'fibre_sandals', adornment: 'muiraquita_half' };
    const resolved = resolveAppearance('yara', { layers, nudity: 'under' });
    expect([resolved.nudity, resolved.undressed]).toEqual(['under', true]);
    expect(resolved.pieces.map((piece) => piece.layer)).toEqual(FACE_PIECE ? ['head', 'face', 'adornment'] : ['head', 'adornment']);
    expect(resolved.hidden).toEqual([...CLOTHING_LAYERS]);
  });

  it('clears each layer independently', () => {
    const layers: LayerState = { head: 'palm_fibre_band', face: null, torso: 'cotton_wrap', legs: 'fibre_skirt', feet: 'fibre_sandals', adornment: 'muiraquita_half' };
    for (const layer of LAYER_IDS) {
      const resolved = resolveAppearance('yara', { layers: { ...layers, [layer]: null }, nudity: 'clad' });
      expect(resolved.pieces.map((piece) => piece.layer)).toEqual(LAYER_IDS.filter((id) => id !== layer && layers[id] !== null));
    }
    expect(resolveAppearance('yara', { layers: BARE, nudity: 'clad' }).pieces).toEqual([]);
  });

  it('ignores unknown garments and garments on the wrong layer', () => {
    const resolved = resolveAppearance('kaue', { layers: { ...BARE, torso: 'no_such_garment', legs: 'palm_fibre_band' }, nudity: 'clad' });
    expect(resolved.pieces).toEqual([]);
    expect(resolved.variant).toBe('masc');
  });

  it('works for residents and for ids it has never seen', () => {
    const resident = RESIDENTS[0];
    expect(resolveAppearance(resident.id, { layers: resident.look.layers, nudity: 'clad' }).variant).toBe(resident.variant);
    expect(resolveAppearance('stranger_1', { layers: BARE, nudity: 'clad' }).scale).toBeGreaterThan(0.8);
  });

  it('has two states, worked out from the clothes unless someone has undressed', () => {
    expect(NUDITY_STATES).toEqual(['clad', 'under']);
    for (const layer of CLOTHING_LAYERS) expect(nudityOf({ ...BARE, [layer]: { torso: 'cotton_wrap', legs: 'fibre_skirt', feet: 'fibre_sandals' }[layer as 'torso' | 'legs' | 'feet'] }), layer).toBe('clad');
    expect(nudityOf(BARE)).toBe('under');
    expect(nudityOf({ ...BARE, head: 'palm_fibre_band', adornment: 'muiraquita_half' })).toBe('under');
    expect(nudityOf({ ...BARE, torso: 'no_such_garment' })).toBe('under');
    expect(resolveAppearance('yara', { layers: BARE, nudity: 'clad' }).nudity).toBe('under');
  });

  it('moves between the states as people dress and undress, and keeps the clothes', () => {
    const { state } = newWorld('yara');
    const record = state.agents.yara.appearance;
    const clothes = { ...record.layers };
    setUndressed(state, 'yara', true);
    expect([record.nudity, isUndressed(record)]).toEqual(['under', true]);
    expect(record.layers).toEqual(clothes);
    // Taking off a necklace, or putting one on, is not getting dressed.
    clearLayer(state, 'yara', 'adornment');
    setLayer(state, 'yara', 'adornment', 'muiraquita_half');
    expect(record.nudity).toBe('under');
    setUndressed(state, 'yara', false);
    expect(record.nudity).toBe('clad');
    for (const layer of CLOTHING_LAYERS) clearLayer(state, 'yara', layer);
    expect(record.nudity).toBe('under');
    // There is nothing to put back on.
    setUndressed(state, 'yara', false);
    expect(record.nudity).toBe('under');
    setLayer(state, 'yara', 'legs', 'fibre_skirt');
    expect(record.nudity).toBe('clad');
  });

  it('survives a save, and reads older saves that had a yes-or-no flag', () => {
    const { state } = newWorld('yara');
    setUndressed(state, 'yara', true);
    expect(state.meta.version).toBe(2);
    expect(deserialize(serialize(state))?.agents.yara.appearance).toEqual(state.agents.yara.appearance);
    const reload = (patch: Record<string, unknown>) => {
      const saved = JSON.parse(serialize(state)) as { agents: Record<string, { appearance: Record<string, unknown> }> };
      delete saved.agents.yara.appearance.nudity;
      Object.assign(saved.agents.yara.appearance, patch);
      const loaded = deserialize(JSON.stringify(saved));
      expect(loaded?.meta.version).toBe(2);
      expect(loaded?.agents.yara.appearance).not.toHaveProperty('undressed');
      return loaded?.agents.yara.appearance.nudity;
    };
    expect(reload({ undressed: true })).toBe('under');
    expect(reload({ undressed: false })).toBe('clad');
    expect(reload({ undressed: false, layers: BARE })).toBe('under');
    // A value the game does not know is worked out from the clothes.
    expect(reload({ nudity: 'no_such_state' })).toBe('clad');
    expect(reload({})).toBe('clad');
  });

  it('edits layers and the clothing state on the character record', () => {
    const { state } = newWorld('yara');
    const record = state.agents.yara.appearance;
    const before = appearanceKey(record, 'fem');
    expect(setLayer(state, 'yara', 'feet', 'fibre_sandals')).toBe(true);
    expect(setLayer(state, 'yara', 'feet', 'cotton_wrap')).toBe(false);
    expect(record.layers.feet).toBe('fibre_sandals');
    expect(appearanceKey(record, 'fem')).not.toBe(before);
    expect(clearLayer(state, 'yara', 'torso')).toBe(true);
    expect(record.layers.torso).toBeNull();
    expect(setUndressed(state, 'yara', true)).toBe(true);
    expect(record.nudity).toBe('under');
    expect(record.layers.legs).not.toBeNull();
    expect(setUndressed(state, 'nobody', true)).toBe(false);
  });

  it('gives every garment a valid layer', () => {
    GARMENTS.forEach((garment) => expect(LAYER_IDS).toContain(garment.layer));
  });
});

describe('the body model', () => {
  it('is named after the variant, the wearer\'s own where it is known', () => {
    expect(resolveAppearance('yara', { layers: BARE, nudity: 'clad' }).modelKey).toBe('fem');
    expect(resolveAppearance('stranger_1', { layers: BARE, nudity: 'clad', variant: 'masc' }).modelKey).toBe('masc');
  });

  it('is part of the appearance key', () => {
    const record = LOVERS.yara.look;
    expect(appearanceKey(record, 'fem')).not.toBe(appearanceKey(record, 'fem_other'));
  });
});
