/* ================================================================== */
/*  Animal bodies: one skinned model for each kind, one material for   */
/*  all of them, and the maths that puts a paw on a chosen spot.       */
/*  Bones have no turn of their own at rest. So turning one about x    */
/*  tips it forward, about y turns it left, about z lifts its left.    */
/*  Models and pictures come from tools/gen_animals.py.                */
/* ================================================================== */

import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AnimalPack, Assets } from './assets';
import { swap } from './shaderEdit';
import { ownShadow, restWhileHidden } from './thrift';

export type AnimalModel = 'jaguar' | 'caiman' | 'howler' | 'otter' | 'boto' | 'macaw' | 'macaw_perched' | 'tapir' | 'eagle';
export const ANIMAL_MODELS: readonly AnimalModel[] = ['jaguar', 'caiman', 'howler', 'otter', 'boto', 'macaw', 'macaw_perched'];
/** The two that are ridden on land and in the air. They come from tools/gen_steeds.py, with pictures of their own. */
export const STEED_MODELS: readonly AnimalModel[] = ['tapir', 'eagle'];
export const packOf = (assets: Assets, model: AnimalModel): AnimalPack => (STEED_MODELS.includes(model) ? assets.steeds : assets.animals);

/** Fur, feathers, hide and wet skin. The second picture holds the lean of the skin in R and G, and roughness in B. */
export function animalMaterial({ map, data }: AnimalPack): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map, normalMap: data, roughness: 1, metalness: 0, alphaTest: 0.5 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = texture2D(normalMap, vNormalMapUv).b;'],
      ['#include <normal_fragment_maps>',
        /* glsl */ `vec2 lean = texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0;
        normal = normalize(tbn * vec3(lean, sqrt(max(0.05, 1.0 - dot(lean, lean)))));`],
      ['#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        // A dry coat catches light at its edge, where hairs stand out from the body.
        float rim = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        material.diffuseColor *= 1.0 + rim * rim * 1.1 * smoothstep(0.55, 0.8, roughnessFactor);`],
    );
  };
  return material;
}

/** How an animal moves under whoever is on it, so that they move with it. */
export interface Stride {
  /** Strides, or wing beats, so far. Whole numbers are where one begins. */
  phase: number;
  /** 0 standing, 1 moving. */
  going: number;
  /** 0 at a walk or a trot, 1 at a gallop. */
  gallop: number;
  /** How far the back is over where it would be, in metres. */
  rise: number;
  /** Metres and radians a second. */
  speed: number;
  turned: number;
  /** What the rider's hands have hold of. */
  neck: THREE.Object3D;
}

export class Rig {
  readonly root: THREE.Object3D;
  /** Kept up to date by the animals that people sit on. */
  stride: Stride | null = null;
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly rests = new Map<string, THREE.Vector3>();
  private mesh: THREE.SkinnedMesh | null = null;

  constructor(assets: Assets, model: AnimalModel, material: THREE.Material) {
    const source = packOf(assets, model).models.getObjectByName(model);
    if (!source) throw new Error(`No model for ${model}`);
    this.root = restWhileHidden(clone(source));
    this.root.updateMatrixWorld(true);
    this.root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        mesh.material = material;
        ownShadow(mesh);
        mesh.receiveShadow = true;
        // Roomy enough for any pose, so nothing vanishes at the edge of the screen.
        mesh.geometry.computeBoundingSphere();
        const { center, radius } = mesh.geometry.boundingSphere as THREE.Sphere;
        mesh.boundingSphere = new THREE.Sphere(center.clone(), radius * 1.35);
        this.mesh = mesh;
      } else if ((node as THREE.Bone).isBone) {
        const name = node.name.slice(model.length + 1);
        this.bones.set(name, node);
        this.rests.set(name, this.root.worldToLocal(node.getWorldPosition(new THREE.Vector3())));
      }
    });
    this.root.rotation.order = 'YXZ';
  }

  /** Turns a bone from its resting place. */
  turn(name: string, x = 0, y = 0, z = 0): void {
    this.bones.get(name)?.rotation.set(x, y, z);
  }

  /** The same turn on both sides, mirrored. */
  turnPair(name: string, x = 0, y = 0, z = 0): void {
    this.turn(`${name}_l`, x, y, z);
    this.turn(`${name}_r`, x, -y, -z);
  }

  /** Shrinks what hangs on a bone toward it, down to nothing at 0. For wings, of which the eagle has a set to spare. */
  size(name: string, share: number): void {
    this.bones.get(name)?.scale.setScalar(Math.max(0.002, share));
  }

  /** Says how it is moving, for whoever is on it. */
  tell(stride: Omit<Stride, 'neck'>): void {
    const neck = this.bones.get('neck');
    if (neck) this.stride = { ...stride, neck };
  }

  /** Where a joint is at rest, in the animal's own space. */
  rest(name: string): THREE.Vector3 {
    const at = this.rests.get(name);
    if (!at) throw new Error(`No bone called ${name}`);
    return at;
  }

  set shadow(on: boolean) {
    if (this.mesh) this.mesh.castShadow = on;
  }

  boneNames(): string[] {
    return [...this.bones.keys()];
  }
}

/* ------------------------------- Legs ------------------------------ */

/** A side view of a point: y up, z forward. */
export interface Side {
  y: number;
  z: number;
}

const angleOf = (from: Side, to: Side): number => Math.atan2(to.z - from.z, to.y - from.y);
const near = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Bends a two-part limb so its end reaches `goal`. The joint keeps bending the way it does at rest.
 * Returns the turn of the upper part, and of the lower part on top of it.
 */
export function reach(top: Side, middle: Side, end: Side, goal: Side): { upper: number; lower: number } {
  const a = Math.hypot(middle.y - top.y, middle.z - top.z);
  const b = Math.hypot(end.y - middle.y, end.z - middle.z);
  const far = THREE.MathUtils.clamp(Math.hypot(goal.y - top.y, goal.z - top.z), Math.abs(a - b) + 0.005, (a + b) * 0.995);
  const bend = Math.sign((middle.z - top.z) * (end.y - top.y) - (middle.y - top.y) * (end.z - top.z)) || 1;
  const line = angleOf(top, goal);
  const inner = Math.acos(THREE.MathUtils.clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1));
  const upperAngle = line + bend * inner;
  const knee = { y: top.y + Math.cos(upperAngle) * a, z: top.z + Math.sin(upperAngle) * a };
  const tip = { y: top.y + Math.cos(line) * far, z: top.z + Math.sin(line) * far };
  const upper = near(upperAngle - angleOf(top, middle));
  return { upper, lower: near(angleOf(knee, tip) - angleOf(middle, end) - upper) };
}

/** Turns a side-view offset about x. */
export function tip(offset: Side, angle: number): Side {
  return { y: offset.y * Math.cos(angle) - offset.z * Math.sin(angle), z: offset.y * Math.sin(angle) + offset.z * Math.cos(angle) };
}
