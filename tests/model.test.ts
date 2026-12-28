import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { featuresOf, OLD_SKIN } from '../src/data/features';
import { RESIDENTS } from '../src/data/residents';
import { createCharacter, initCharacterFactory, skinnedMeshes, type Character } from '../src/view/character';
import { loadCharacterAssets } from './viewHelpers';

/** One young and one old person with the same body, so both skins are asked for. */
const fem = RESIDENTS.filter((person) => person.variant === 'fem');
const young = fem.find((person) => featuresOf(person.id).old < OLD_SKIN)!;
const old = fem.find((person) => featuresOf(person.id).old >= OLD_SKIN)!;
const maps = { young: new THREE.Texture(), old: new THREE.Texture() };

beforeAll(async () => {
  const assets = await loadCharacterAssets();
  const body = assets.bodies.fem;
  assets.bodies.fem = { ...body, young: { ...body.young, map: maps.young }, old: { ...body.old, map: maps.old } };
  initCharacterFactory(assets);
});

function bodyOf(character: Character) {
  const [mesh] = skinnedMeshes(character.root);
  return { geometry: mesh.geometry, map: (mesh.material as THREE.MeshStandardMaterial).map };
}

describe('a body model that is not there', () => {
  it('is drawn as the variant\'s body, young and old skin alike, and is reported once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error');
    for (const [person, map] of [[young, maps.young], [old, maps.old]] as const) {
      const options = { id: person.id, appearance: person.look };
      const usual = createCharacter('fem', options);
      const missing = createCharacter('fem', { ...options, modelKey: 'fem_absent' });
      expect(missing.modelKey).toBe('fem_absent');
      expect(bodyOf(missing).geometry).toBe(bodyOf(usual).geometry);
      expect([bodyOf(usual).map, bodyOf(missing).map]).toEqual([map, map]);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});
