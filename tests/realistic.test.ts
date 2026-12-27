import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ANIMATIONS } from '../src/data/animations';
import { BODIES, bodyFor, METRIC_KEYS } from '../src/data/bodies';
import { GARMENTS } from '../src/data/garments';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { serialize } from '../src/sim/save';
import type { AnimKey, AppearanceRecord, LayerState } from '../src/sim/types';
import type { Assets } from '../src/view/assets';
import { measureBody } from '../src/view/bodyShape';
import { buildTemplate, createCharacter, initCharacterFactory, skinnedMeshes, type Character } from '../src/view/character';
import { countDrawCalls } from '../src/view/drawCount';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const BARE: LayerState = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };
let assets: Assets;

function dressed(layers: Partial<LayerState>, undressed = false): Character {
  const appearance: AppearanceRecord = { ...LOVERS.kaue.look, layers: { ...BARE, ...layers }, undressed };
  return createCharacter('masc', { id: 'kaue', appearance, body: 'real_masc' });
}

function bodyMeshes(character: Character): THREE.SkinnedMesh[] {
  const worn = new Set([...character.garments.values()].flat());
  return skinnedMeshes(character.root).filter((mesh) => !worn.has(mesh));
}

const triangles = (mesh: THREE.Mesh) => (mesh.geometry.index?.count ?? 0) / 3;

beforeAll(async () => {
  assets = await loadCharacterAssets();
  initCharacterFactory(assets);
});

describe('who is realistic', () => {
  it('is Kauê alone, and the save says nothing about it', () => {
    expect(bodyFor('kaue', 'masc')).toBe('real_masc');
    expect(bodyFor('yara', 'fem')).toBe('fem');
    for (const person of RESIDENTS) expect(bodyFor(person.id, person.variant)).toBe(person.variant);
    expect(serialize(newWorld('kaue').state)).not.toContain('real_masc');
  });
});

describe('the packed body', () => {
  it('measures what data/bodies.ts says it does', () => {
    const { geometry, joints } = buildTemplate(assets.bodies.real_masc.scene, BODIES.real_masc.metrics, BODIES.real_masc.eyeLine);
    const own = measureBody(geometry, joints);
    for (const key of METRIC_KEYS) expect(Math.abs(own[key] - BODIES.real_masc.metrics[key]), key).toBeLessThan(0.001);
  });

  it('has every bone the mannequin has, by the same name', () => {
    const names = (body: 'masc' | 'real_masc') => new Set(skinnedMeshes(assets.bodies[body].scene)[0].skeleton.bones.map((bone) => bone.name));
    const real = names('real_masc');
    const animated = new Set([...assets.bodies.masc.clips.values()].flatMap((clip) => clip.tracks.map((track) => track.name.split('.')[0])));
    for (const name of names('masc')) if (animated.has(name) && !/leaf/.test(name)) expect(real.has(name), name).toBe(true);
  });

  it('has every clip the game plays, exactly as long as the mannequin\'s', () => {
    for (const { clip } of Object.values(ANIMATIONS)) {
      const theirs = assets.bodies.masc.clips.get(clip);
      const ours = assets.bodies.real_masc.clips.get(clip);
      expect(ours, clip).toBeDefined();
      expect(Math.abs((ours?.duration ?? 0) - (theirs?.duration ?? 9)), clip).toBeLessThan(0.01);
    }
  });

  it('plants his feet where the mannequin plants his, in every standing state', () => {
    const lowestToe = (body: 'masc' | 'real_masc', key: AnimKey): number => {
      const character = createCharacter('masc', { id: 'kaue', appearance: LOVERS.kaue.look, body });
      character.setAnim(key, ANIMATIONS[key].pace ?? 0);
      for (let i = 0; i < 20; i += 1) character.update(1 / 30);
      let lowest = Infinity;
      for (let i = 0; i < 60; i += 1) {
        character.update(1 / 30);
        character.root.updateMatrixWorld(true);
        for (const bone of ['ball_l', 'ball_r']) lowest = Math.min(lowest, character.root.getObjectByName(bone)?.getWorldPosition(new THREE.Vector3()).y ?? Infinity);
      }
      return lowest;
    };
    for (const key of ['idle', 'walk', 'run', 'talk', 'gesture'] as const) {
      const ours = lowestToe('real_masc', key);
      expect(ours, key).toBeLessThan(0.1);
      expect(Math.abs(ours - lowestToe('masc', key)), key).toBeLessThan(0.05);
    }
  });
});

describe('in the world', () => {
  it('wears the whole wardrobe', () => {
    for (const garment of GARMENTS) {
      const pieces = dressed({ [garment.layer]: garment.id }).garments.get(garment.layer) ?? [];
      expect(pieces.length, garment.id).toBeGreaterThan(0);
      for (const piece of pieces) {
        const { position } = (piece as THREE.Mesh).geometry.attributes;
        expect(position.count, garment.id).toBeGreaterThan(0);
        expect(Array.from(position.array).every(Number.isFinite), garment.id).toBe(true);
      }
    }
  });

  it('always keeps the cotton underlayer, near and far, whatever the save says', () => {
    // The underlayer is part of the body mesh and takes its colour from one patch of the sheet.
    const covered = (mesh: THREE.SkinnedMesh): number => {
      const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
      let count = 0;
      for (let i = 0; i < uv.count; i += 1) if (Math.abs(uv.getX(i) - 0.375) < 0.01 && Math.abs(uv.getY(i) - 0.9) < 0.01) count += 1;
      return count;
    };
    const character = dressed({}, true);
    expect(character.garments.size).toBe(0);
    for (const near of [true, false]) {
      character.setNear(near);
      const [body] = bodyMeshes(character).filter((mesh) => mesh.visible);
      expect(covered(body)).toBeGreaterThan(near ? 400 : 100);
    }
  });

  it('swaps to a lighter version from afar, and costs one more draw than a mannequin at most', () => {
    const real = createCharacter('masc', { id: 'kaue', appearance: LOVERS.kaue.look, body: 'real_masc' });
    const mannequin = createCharacter('masc', { id: 'kaue', appearance: LOVERS.kaue.look });
    const shown = () => bodyMeshes(real).filter((mesh) => mesh.visible).reduce((sum, mesh) => sum + triangles(mesh), 0);
    const close = shown();
    expect(close).toBeLessThan(32000);
    expect(countDrawCalls(real.root).total).toBeLessThanOrEqual(countDrawCalls(mannequin.root).total + 1);
    real.setNear(false);
    expect(shown()).toBeLessThan(close * 0.35);
    expect(countDrawCalls(real.root).total).toBeLessThanOrEqual(countDrawCalls(mannequin.root).total + 1);
  });

  it('keeps the greeting hand open', () => {
    const clip = assets.bodies.real_masc.clips.get(ANIMATIONS.gesture.clip);
    expect(clip?.tracks.some((track) => /^(thumb|index|middle|ring|pinky)_/.test(track.name))).toBe(false);
  });
});
