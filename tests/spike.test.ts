/* Checks the generated body files, not how they look. Images are skipped: Node cannot decode them. */

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { GARMENTS } from '../src/data/garments';
import { buildTemplate, dressIn, skinnedMeshes } from '../src/view/character';
import { loadCharacterAssets } from './viewHelpers';

interface GltfJson {
  meshes?: Array<{ primitives: Array<{ material?: number }> }>;
  materials?: Array<{ name: string }>;
  [key: string]: unknown;
}

const files = new Map<string, { gltf: GLTF; json: GltfJson }>();

async function load(name: string): Promise<void> {
  const file = readFileSync(new URL(`../public/models/bodies/${name}.glb`, import.meta.url));
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + length).toString()) as GltfJson;
  const bare: GltfJson = { ...json, meshes: json.meshes?.map((mesh) => ({ ...mesh, primitives: mesh.primitives.map((primitive) => ({ ...primitive, material: undefined })) })) };
  for (const key of ['materials', 'textures', 'images', 'samplers', 'extensionsUsed', 'extensionsRequired']) delete bare[key];
  const text = Buffer.from(JSON.stringify(bare));
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = Buffer.from(file.subarray(0, 20));
  const rest = file.subarray(20 + length);
  head.writeUInt32LE(20 + chunk.length + rest.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  const whole = Buffer.concat([head, chunk, rest]);
  const gltf = await new GLTFLoader().parseAsync(whole.buffer.slice(whole.byteOffset, whole.byteOffset + whole.byteLength) as ArrayBuffer, '');
  files.set(name, { gltf, json });
}

function file(name: string): { gltf: GLTF; json: GltfJson } {
  const found = files.get(name);
  if (!found) throw new Error(`not loaded: ${name}`);
  return found;
}

function triangles(root: THREE.Object3D): number {
  return skinnedMeshes(root).reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? 0) / 3, 0);
}

/** The template uses the first two parts: skin and underlayer. */
function template(root: THREE.Object3D) {
  const parts = skinnedMeshes(root);
  return buildTemplate(root, null, 0.36, (mesh) => parts.indexOf(mesh) < 2);
}

beforeAll(async () => {
  await loadCharacterAssets();
  await Promise.all(['spike_male', 'spike_male_lod1', 'spike_male_walk'].map(load));
});

describe('generated body', () => {
  it('uses the game\'s bone names, and nothing it does not know', async () => {
    const { bodies } = await loadCharacterAssets();
    const known = new Set(skinnedMeshes(bodies.masc.scene)[0].skeleton.bones.map((bone) => bone.name));
    for (const name of ['spike_male', 'spike_male_lod1']) {
      const names = skinnedMeshes(file(name).gltf.scene)[0].skeleton.bones.map((bone) => bone.name);
      expect(names).toHaveLength(53);
      expect(names.filter((bone) => !known.has(bone))).toEqual([]);
    }
  });

  it('is 1.75 m tall, stands on the floor, and always has its underlayer', () => {
    const { gltf, json } = file('spike_male');
    const { metrics, geometry } = template(gltf.scene);
    geometry.computeBoundingBox();
    expect(metrics.height).toBeCloseTo(1.75, 2);
    expect(Math.abs(geometry.boundingBox?.min.y ?? 1)).toBeLessThan(0.01);
    for (const name of ['spike_male', 'spike_male_lod1']) expect(file(name).json.materials?.map((material) => material.name)).toContain('underlayer');
    expect(json.meshes?.[0].primitives).toHaveLength(6);
  });

  it('has a crowd version at about 30% of the triangles', () => {
    const ratio = triangles(file('spike_male_lod1').gltf.scene) / triangles(file('spike_male').gltf.scene);
    expect(ratio).toBeGreaterThan(0.25);
    expect(ratio).toBeLessThan(0.35);
  });

  it('walks: feet reach the floor, stay under the body, and the clip loops', () => {
    const { scene } = file('spike_male').gltf;
    const [clip] = file('spike_male_walk').gltf.animations;
    expect(clip.duration).toBeCloseTo(4 / 3, 2);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    const at = (name: string) => scene.getObjectByName(name)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    let lowest = Infinity;
    let reach = 0;
    let first: THREE.Vector3 | null = null;
    for (let i = 0; i <= 40; i += 1) {
      mixer.setTime((i / 40) * clip.duration * 0.9999);
      scene.updateMatrixWorld(true);
      first ??= at('foot_l');
      lowest = Math.min(lowest, at('ball_l').y, at('ball_r').y);
      reach = Math.max(reach, at('foot_l').z - at('foot_r').z);
    }
    expect(lowest).toBeGreaterThan(-0.03);
    expect(lowest).toBeLessThan(0.04);
    expect(reach).toBeGreaterThan(0.35);
    expect(at('foot_l').distanceTo(first ?? new THREE.Vector3())).toBeLessThan(0.05);
  });

  it('wears the whole existing wardrobe without re-fitting', () => {
    const { scene } = file('spike_male').gltf;
    const [mesh] = skinnedMeshes(scene);
    mesh.skeleton.pose();
    scene.updateMatrixWorld(true);
    const body = template(scene);
    const find = (name: string) => mesh.skeleton.bones.find((bone) => bone.name === name);
    for (const garment of GARMENTS) {
      const made = dressIn(garment, { template: body, find, addSkinned: (geometry, material) => new THREE.SkinnedMesh(geometry, material) });
      expect(made.length, garment.id).toBeGreaterThan(0);
      made.forEach((node) => expect((node as THREE.Mesh).geometry.attributes.position.count, garment.id).toBeGreaterThan(8));
      made.forEach((node) => node.removeFromParent());
    }
  });
});
