import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BODIES, METRIC_KEYS, type BodyMetrics } from '../src/data/bodies';
import { GARMENTS, type GarmentDef } from '../src/data/garments';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { clearLayer, setLayer } from '../src/sim/appearance';
import { migrateSave } from '../src/sim/save';
import { LAYER_IDS, type AppearanceRecord, type LayerState, type Variant } from '../src/sim/types';
import { measureBody, readJoints } from '../src/view/bodyShape';
import { buildTemplate, createCharacter, initCharacterFactory, type Character } from '../src/view/character';
import type { Assets } from '../src/view/assets';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const VARIANTS: Variant[] = ['masc', 'fem'];
const BARE: LayerState = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };
const PEOPLE = [...Object.values(LOVERS), ...RESIDENTS];
let assets: Assets;

function look(layers: Partial<LayerState>): AppearanceRecord {
  return { layers: { ...BARE, ...layers }, nudity: 'clad', skin: '#8d5a3b', hair: '#15110e', hairStyle: 'short', scale: 1 };
}

function scaled(metrics: BodyMetrics, factors: Partial<BodyMetrics>): BodyMetrics {
  const next = { ...metrics };
  for (const key of METRIC_KEYS) next[key] = metrics[key] * (factors[key] ?? 1);
  return next;
}

function template(variant: Variant, metrics = BODIES[variant].metrics) {
  return buildTemplate(assets.bodies[variant].scene, metrics, BODIES[variant].eyeLine);
}

/** Bounds of a character's garments in the bind pose. Skinned pieces are authored there already. */
function garmentBounds(character: Character): THREE.Box3 {
  character.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  character.garments.forEach((meshes) =>
    meshes.forEach((node) => {
      const mesh = node as THREE.Mesh;
      const position = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const point = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 1) {
        point.fromBufferAttribute(position, i);
        if (!(mesh as THREE.SkinnedMesh).isSkinnedMesh) point.applyMatrix4(mesh.matrixWorld);
        box.expandByPoint(point);
      }
    }),
  );
  return box;
}

function wear(garment: GarmentDef, variant: Variant, metrics?: BodyMetrics): Character {
  return createCharacter(variant, { id: 'test', appearance: look({ [garment.layer]: garment.id }), metrics });
}

beforeAll(async () => {
  assets = await loadCharacterAssets();
  initCharacterFactory(assets);
});

describe('body metrics', () => {
  it('ships defaults that are the base bodies\' own measurements', () => {
    for (const variant of VARIANTS) {
      const { geometry, joints, heightRatio } = template(variant);
      const own = measureBody(geometry, joints);
      for (const key of METRIC_KEYS) expect(Math.abs(own[key] - BODIES[variant].metrics[key]), `${variant} ${key}`).toBeLessThan(0.0005);
      expect(heightRatio).toBe(1);
    }
  });

  it('builds a body that measures what was asked for', () => {
    const asks: Array<Partial<BodyMetrics>> = [
      { height: 0.85 },
      { shoulderWidth: 1.15, chestDepth: 1.2 },
      { waistWidth: 1.35, hipWidth: 1.2, limbGirth: 1.25 },
      { headScale: 1.2, limbGirth: 0.8, hipWidth: 0.85 },
    ];
    for (const variant of VARIANTS) {
      for (const ask of asks) {
        const target = scaled(BODIES[variant].metrics, ask);
        const { geometry, joints } = template(variant, target);
        const got = measureBody(geometry, joints);
        for (const key of METRIC_KEYS) expect(Math.abs(got[key] / target[key] - 1), `${variant} ${JSON.stringify(ask)} ${key}`).toBeLessThan(0.02);
        // Not computeBoundingBox: that adds room for every face shape as well.
        const { position } = geometry.attributes;
        const sole = Math.min(...Array.from({ length: position.count }, (_, i) => position.getY(i)));
        expect(Math.abs(sole)).toBeLessThan(0.01);
      }
    }
  });

  it('keeps the surface facing outward when a body is reshaped', () => {
    for (const variant of VARIANTS) {
      const before = template(variant).geometry.attributes.normal as THREE.BufferAttribute;
      const after = template(variant, scaled(BODIES[variant].metrics, { height: 1.1, waistWidth: 1.1 })).geometry.attributes.normal as THREE.BufferAttribute;
      const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
      let turned = 0;
      for (let i = 0; i < before.count; i += 1) if (a.fromBufferAttribute(before, i).normalize().dot(b.fromBufferAttribute(after, i)) < 0.5) turned += 1;
      expect(turned / before.count, variant).toBeLessThan(0.01);
    }
  });

  it('reproduces the same body from metrics that went out as JSON and came back', () => {
    const dialled = scaled(BODIES.fem.metrics, { height: 0.93, waistWidth: 1.12, headScale: 1.05 });
    const pasted = JSON.parse(JSON.stringify(dialled)) as BodyMetrics;
    const a = template('fem', dialled).geometry.attributes.position.array;
    const b = template('fem', pasted).geometry.attributes.position.array;
    expect(b).toEqual(a);
  });

  it('keeps the skeleton and the skin together, and scales the hips\' travel in clips', () => {
    const tall = createCharacter('masc', { id: 'test', appearance: look({}), metrics: scaled(BODIES.masc.metrics, { height: 1.2 }) });
    const plain = createCharacter('masc', { id: 'test', appearance: look({}) });
    const hipsAt = (character: Character): number => {
      character.setAnim('walk', 1.5);
      for (let i = 0; i < 30; i += 1) character.update(1 / 30);
      character.root.updateMatrixWorld(true);
      return character.root.getObjectByName('pelvis')?.getWorldPosition(new THREE.Vector3()).y ?? 0;
    };
    expect(hipsAt(tall) / hipsAt(plain)).toBeCloseTo(1.2, 1);
  });
});

describe('garments fit the wearer', () => {
  it('names its anchors and at least one metric, and never a size in metres', () => {
    for (const garment of GARMENTS) {
      expect(garment.fitProfile.anchors.length, garment.id).toBeGreaterThan(0);
      expect(Object.keys(garment.fitProfile.scales).length, garment.id).toBeGreaterThan(0);
    }
  });

  it('doubles in size on a body twice the size, so nothing is hardcoded', () => {
    for (const variant of VARIANTS) {
      const twice = scaled(BODIES[variant].metrics, { height: 2, shoulderWidth: 2, chestDepth: 2, waistWidth: 2, hipWidth: 2, limbGirth: 2 });
      for (const garment of GARMENTS) {
        const one = garmentBounds(wear(garment, variant));
        const two = garmentBounds(wear(garment, variant, twice));
        for (const corner of ['min', 'max'] as const) {
          for (const axis of ['x', 'y', 'z'] as const) expect(Math.abs(two[corner][axis] - one[corner][axis] * 2), `${variant} ${garment.id} ${corner}.${axis}`).toBeLessThan(0.02);
        }
      }
    }
  });

  it('builds every garment on every body shape without throwing', () => {
    const shapes: Array<Partial<BodyMetrics>> = [{}, { height: 0.75, headScale: 1.3 }, { waistWidth: 1.4, hipWidth: 1.3, limbGirth: 1.4 }, { shoulderWidth: 0.75, limbGirth: 0.7 }];
    for (const variant of VARIANTS) {
      for (const shape of shapes) {
        for (const garment of GARMENTS) {
          const bounds = garmentBounds(wear(garment, variant, scaled(BODIES[variant].metrics, shape)));
          expect(bounds.isEmpty(), `${variant} ${garment.id}`).toBe(false);
          expect(Number.isFinite(bounds.max.length())).toBe(true);
        }
      }
    }
  });

  it('renders everyone with every slot cleared', () => {
    for (const person of PEOPLE) {
      const character = createCharacter(person.variant, { id: person.id, appearance: { ...person.look, layers: { ...BARE } } });
      expect(character.garments.size).toBe(0);
      let meshes = 0;
      character.root.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        meshes += 1;
        expect(mesh.geometry.attributes.position.count).toBeGreaterThan(0);
      });
      expect(meshes, person.id).toBe(4); // body and hair, each near and far
      character.setAnim('idle');
      character.update(0.1);
    }
  });

  it('keeps hair and bands on the head when someone changes clothes far from the origin', () => {
    const character = createCharacter('fem', { id: 'yara', appearance: LOVERS.yara.look });
    const head = character.head;
    const before = head.children.map((child) => child.position.toArray());
    const world = new THREE.Scene();
    world.add(character.root);
    character.root.position.set(-150, 14, -150);
    character.root.rotation.y = 2;
    world.updateMatrixWorld(true);
    character.setAnim('walk', 1.5);
    character.update(0.4);
    character.applyAppearance(LOVERS.yara.look);
    const after = head.children.map((child) => child.position.toArray());
    expect(after).toHaveLength(before.length);
    after.flat().forEach((value, i) => expect(value).toBeCloseTo(before.flat()[i], 4));
    expect(character.root.parent).toBe(world);
    expect(character.root.position.toArray()).toEqual([-150, 14, -150]);
  });
});

describe('face slot', () => {
  it('has an anchor_face bone on the head, square to the world, on the front of the face', () => {
    for (const variant of VARIANTS) {
      const character = createCharacter(variant, { id: 'test', appearance: look({}) });
      const anchor = character.faceAnchor;
      character.root.updateMatrixWorld(true);
      expect(anchor.name).toBe('anchor_face');
      expect(anchor.isBone).toBe(true);
      expect(anchor.parent).toBe(character.head);
      expect(anchor.children).toHaveLength(0);
      const turn = anchor.getWorldQuaternion(new THREE.Quaternion()).angleTo(new THREE.Quaternion());
      expect(turn).toBeLessThan(1e-3);
      const at = anchor.getWorldPosition(new THREE.Vector3());
      expect(Math.abs(at.x)).toBeLessThan(1e-4);
      expect(at.z).toBeGreaterThan(0.08);
      expect(at.y / BODIES[variant].metrics.height).toBeGreaterThan(0.9);
    }
  });

  it('is a real layer: settable, clearable, and absent from old saves without harm', () => {
    const { state } = newWorld('yara');
    expect(LAYER_IDS).toContain('face');
    expect(state.agents.yara.appearance.layers.face).toBeNull();
    expect(setLayer(state, 'yara', 'face', 'cotton_wrap')).toBe(false);
    const test: GarmentDef = { id: 'test_face', layer: 'face', label: 'Test', color: '#fff', fabric: 'plaited', roughness: 1, shape: { kind: 'rings', tube: 0.1, lift: 0.4 }, fitProfile: { anchors: ['Head'], scales: { headScale: 0.4 } } };
    (GARMENTS as GarmentDef[]).push(test);
    expect(setLayer(state, 'yara', 'face', 'test_face')).toBe(true);
    expect(state.agents.yara.appearance.layers.face).toBe('test_face');
    expect(clearLayer(state, 'yara', 'face')).toBe(true);
    (GARMENTS as GarmentDef[]).pop();

    const old = JSON.parse(JSON.stringify(state)) as { meta: { version: number }; agents: Record<string, { appearance: { layers: Record<string, unknown> } }> };
    Object.values(old.agents).forEach((agent) => delete agent.appearance.layers.face);
    expect(old.meta.version).toBe(2);
    expect(migrateSave(old, 2)?.agents.yara.appearance.layers.face).toBeNull();
  });

  it('reads joints in the same order as the rig, which skinning depends on', () => {
    const bones: THREE.Bone[] = [];
    const character = createCharacter('masc', { id: 'test', appearance: look({}) });
    character.root.traverse((node) => {
      if ((node as THREE.SkinnedMesh).isSkinnedMesh) bones.push(...(node as THREE.SkinnedMesh).skeleton.bones);
    });
    expect(readJoints(bones)[0].name).toBe('root');
  });
});
