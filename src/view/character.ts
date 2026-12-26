/* ================================================================== */
/*  Character factory. Every person in the world comes from            */
/*  createCharacter(variant, opts): one of two rigged CC0 bases, a     */
/*  skin tone, hair, a scale, and garments built as separate meshes    */
/*  on five layers (head, torso, legs, feet, adornment).               */
/* ================================================================== */

import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ANIMATIONS, DEFAULT_FADE } from '../data/animations';
import type { BodyBand, GarmentDef } from '../data/garments';
import { resolveAppearance } from '../sim/appearance';
import type { AnimKey, AppearanceRecord, LayerId, Variant } from '../sim/types';
import type { Assets } from './assets';

/* ----------------------------- Templates --------------------------- */

interface BodyTemplate {
  geometry: THREE.BufferGeometry;
  /** Bounds of the head, used to place hair and headwear. */
  head: THREE.Box3;
  garmentGeometry: Map<string, THREE.BufferGeometry>;
}

let assets: Assets | null = null;
const templates = new Map<Variant, BodyTemplate>();
const garmentMaterials = new Map<string, THREE.MeshStandardMaterial>();
const hairMaterials = new Map<string, THREE.MeshStandardMaterial>();

export function initCharacterFactory(loaded: Assets): void {
  assets = loaded;
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((node) => {
    if ((node as THREE.SkinnedMesh).isSkinnedMesh) found.push(node as THREE.SkinnedMesh);
  });
  return found;
}

/** Merges the base's two primitives into one smooth-shaded body. */
function buildTemplate(variant: Variant, loaded: Assets): BodyTemplate {
  const parts = skinnedMeshes(loaded.bodies[variant].scene).map((mesh) => mesh.geometry);
  const merged = BufferGeometryUtils.mergeVertices(BufferGeometryUtils.mergeGeometries(parts), 1e-4);
  merged.computeVertexNormals();
  merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
  const position = merged.attributes.position as THREE.BufferAttribute;
  const head = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    if (point.y > 1.63 && Math.abs(point.x) < 0.2) head.expandByPoint(point);
  }
  return { geometry: merged, head, garmentGeometry: new Map() };
}

function templateFor(variant: Variant): BodyTemplate {
  if (!assets) throw new Error('initCharacterFactory must be called before createCharacter');
  let template = templates.get(variant);
  if (!template) {
    template = buildTemplate(variant, assets);
    templates.set(variant, template);
  }
  return template;
}

/* ------------------------------ Garments --------------------------- */

function inBands(bands: BodyBand[], x: number, y: number): boolean {
  const ax = Math.abs(x);
  return bands.some((band) => y >= band.yMin && y <= band.yMax && ax >= band.xMin && ax <= band.xMax);
}

/** A second skin: the body triangles inside the bands, pushed out along their normals. */
function shellGeometry(body: THREE.BufferGeometry, bands: BodyBand[], offset: number): THREE.BufferGeometry {
  const position = body.attributes.position as THREE.BufferAttribute;
  const normal = body.attributes.normal as THREE.BufferAttribute;
  const skinIndex = body.attributes.skinIndex as THREE.BufferAttribute;
  const skinWeight = body.attributes.skinWeight as THREE.BufferAttribute;
  const index = body.index as THREE.BufferAttribute;
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const keep = (i: number) => inBands(bands, position.getX(i), position.getY(i));
  const mapped = (i: number): number => {
    let at = remap.get(i);
    if (at === undefined) {
      at = remap.size;
      remap.set(i, at);
      positions.push(position.getX(i) + normal.getX(i) * offset, position.getY(i) + normal.getY(i) * offset, position.getZ(i) + normal.getZ(i) * offset);
      joints.push(skinIndex.getX(i), skinIndex.getY(i), skinIndex.getZ(i), skinIndex.getW(i));
      weights.push(skinWeight.getX(i), skinWeight.getY(i), skinWeight.getZ(i), skinWeight.getW(i));
    }
    return at;
  };
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    if (keep(a) && keep(b) && keep(c)) indices.push(mapped(a), mapped(b), mapped(c));
  }
  return skinnedGeometry(positions, joints, weights, indices);
}

function skinnedGeometry(positions: number[], joints: number[], weights: number[], indices: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
  return geometry;
}

/** Half-width and front/back extent of the body at a height, for fitting skirts. */
function hipExtent(body: THREE.BufferGeometry, y: number): { halfX: number; minZ: number; maxZ: number } {
  const position = body.attributes.position as THREE.BufferAttribute;
  const extent = { halfX: 0.15, minZ: -0.1, maxZ: 0.1 };
  for (let i = 0; i < position.count; i += 1) {
    if (Math.abs(position.getY(i) - y) > 0.05 || Math.abs(position.getX(i)) > 0.26) continue;
    extent.halfX = Math.max(extent.halfX, Math.abs(position.getX(i)));
    extent.minZ = Math.min(extent.minZ, position.getZ(i));
    extent.maxZ = Math.max(extent.maxZ, position.getZ(i));
  }
  return extent;
}

/** A flared tube from the waist. Top ring follows the pelvis; the hem swings with each thigh. */
function skirtGeometry(body: THREE.BufferGeometry, bones: THREE.Bone[], top: number, length: number, flare: number): THREE.BufferGeometry {
  const hips = hipExtent(body, top - 0.08);
  const boneIndex = (name: string) => Math.max(0, bones.findIndex((bone) => bone.name === name));
  const pelvis = boneIndex('pelvis');
  const thighL = boneIndex('thigh_l');
  const thighR = boneIndex('thigh_r');
  const radial = 18;
  const rings = 5;
  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const centreZ = (hips.minZ + hips.maxZ) / 2;
  const halfZ = (hips.maxZ - hips.minZ) / 2 + 0.014;
  for (let r = 0; r < rings; r += 1) {
    const t = r / (rings - 1);
    const grow = 1 + (flare - 1) * t;
    for (let s = 0; s < radial; s += 1) {
      const angle = (s / radial) * Math.PI * 2;
      const x = Math.cos(angle) * (hips.halfX + 0.014) * grow;
      positions.push(x, top - length * t, centreZ + Math.sin(angle) * halfZ * grow);
      const swing = t * 0.8;
      const left = THREE.MathUtils.clamp(0.5 + x / 0.16, 0, 1);
      joints.push(pelvis, thighL, thighR, 0);
      weights.push(1 - swing, swing * left, swing * (1 - left), 0);
    }
  }
  for (let r = 0; r < rings - 1; r += 1) {
    for (let s = 0; s < radial; s += 1) {
      const a = r * radial + s;
      const b = r * radial + ((s + 1) % radial);
      indices.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  return skinnedGeometry(positions, joints, weights, indices);
}

function garmentMaterial(garment: GarmentDef): THREE.MeshStandardMaterial {
  let material = garmentMaterials.get(garment.id);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: garment.color, roughness: garment.roughness, metalness: 0, side: THREE.DoubleSide });
    garmentMaterials.set(garment.id, material);
  }
  return material;
}

/* --------------------------- Rigid pieces -------------------------- */

/** Parents a mesh to a bone so that it sits at a given bind-pose position and orientation. */
function attachToBone(bone: THREE.Object3D, mesh: THREE.Object3D, worldPosition: THREE.Vector3, worldRotation = new THREE.Quaternion()): void {
  const boneRotation = bone.getWorldQuaternion(new THREE.Quaternion());
  mesh.position.copy(bone.worldToLocal(worldPosition.clone()));
  mesh.quaternion.copy(boneRotation.invert().multiply(worldRotation));
  bone.add(mesh);
}

function boneAxisPoint(bone: THREE.Object3D, lift: number): { position: THREE.Vector3; rotation: THREE.Quaternion } {
  const rotation = bone.getWorldQuaternion(new THREE.Quaternion());
  const position = bone.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, lift, 0).applyQuaternion(rotation));
  return { position, rotation };
}

const FEATHER_COLORS = ['#b3261e', '#1f5fa8', '#e0b22c'];

/** Rings round bones: headbands and armbands. A ring's axis runs along the bone. */
function buildRings(garment: GarmentDef, shape: Extract<GarmentDef['shape'], { kind: 'rings' }>, find: (name: string) => THREE.Object3D | undefined): THREE.Object3D[] {
  const made: THREE.Object3D[] = [];
  for (const name of shape.bones) {
    const bone = find(name);
    if (!bone) continue;
    const group = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(shape.radius, shape.tube, 6, 20).rotateX(Math.PI / 2), garmentMaterial(garment));
    ring.castShadow = true;
    group.add(ring);
    for (let i = 0; i < (shape.feathers ?? 0); i += 1) {
      const angle = Math.PI * (0.2 + (0.6 * i) / Math.max(1, (shape.feathers ?? 1) - 1)) + Math.PI;
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.13, 4).translate(0, 0.075, 0), new THREE.MeshStandardMaterial({ color: FEATHER_COLORS[i % 3], roughness: 0.7 }));
      feather.position.set(Math.cos(angle) * shape.radius, 0, Math.sin(angle) * shape.radius);
      feather.rotation.set(Math.sin(angle) * 0.25, 0, -Math.cos(angle) * 0.25);
      group.add(feather);
    }
    const anchor = boneAxisPoint(bone, shape.lift);
    attachToBone(bone, group, anchor.position, anchor.rotation);
    made.push(group);
  }
  return made;
}

function buildPendant(garment: GarmentDef, stone: string, template: BodyTemplate, find: (name: string) => THREE.Object3D | undefined): THREE.Object3D[] {
  const chest = find('spine_03');
  if (!chest) return [];
  const front = hipExtent(template.geometry, 1.4).maxZ;
  const neckY = template.head.min.y - 0.085;
  const cord = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.0045, 5, 22).rotateX(Math.PI / 2 - 0.55), garmentMaterial(garment));
  const gem = new THREE.Mesh(new THREE.DodecahedronGeometry(0.021, 0).scale(1, 1.25, 0.6), new THREE.MeshStandardMaterial({ color: stone, roughness: 0.35, metalness: 0.05 }));
  const group = new THREE.Group();
  cord.position.set(0, 0.02, -0.035);
  gem.position.set(0, -0.045, front - 0.012);
  group.add(cord, gem);
  attachToBone(chest, group, new THREE.Vector3(0, neckY, 0.03));
  return [group];
}

function buildSoles(garment: GarmentDef, find: (name: string) => THREE.Object3D | undefined): THREE.Object3D[] {
  const made: THREE.Object3D[] = [];
  for (const side of ['l', 'r']) {
    const foot = find(`foot_${side}`);
    if (!foot) continue;
    const at = foot.getWorldPosition(new THREE.Vector3());
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.016, 0.27), garmentMaterial(garment));
    attachToBone(foot, sole, new THREE.Vector3(at.x, 0.008, at.z + 0.085));
    made.push(sole);
  }
  return made;
}

/* -------------------------------- Hair ----------------------------- */

const EYE_MATERIAL = new THREE.MeshStandardMaterial({ color: '#14100c', roughness: 0.25 });

function hairMaterial(color: string): THREE.MeshStandardMaterial {
  let material = hairMaterials.get(color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 });
    hairMaterials.set(color, material);
  }
  return material;
}

function buildHair(style: AppearanceRecord['hairStyle'], color: string, template: BodyTemplate, head: THREE.Object3D): THREE.Object3D {
  const size = template.head.getSize(new THREE.Vector3());
  const centre = template.head.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.z) / 2;
  const group = new THREE.Group();
  const material = hairMaterial(color);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.07, 18, 12, 0, Math.PI * 2, 0, Math.PI * (style === 'cropped' ? 0.45 : 0.52)), material);
  cap.scale.set(1.02, size.y / (radius * 2) + 0.04, 1.1);
  cap.rotation.x = -0.78;
  cap.position.set(0, 0.02, -0.006);
  group.add(cap);
  if (style === 'bun') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.42, 10, 8), material);
    bun.position.set(0, radius * 0.75, -radius * 0.8);
    group.add(bun);
  }
  if (style === 'long') {
    const fall = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.72, 0.2, 4, 10), material);
    fall.scale.set(1.05, 1, 0.5);
    fall.position.set(0, -0.17, -radius * 0.78);
    group.add(fall);
  }
  // Eyes and brows give the base's blank head a face.
  const faceZ = template.head.max.z - 0.012;
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 8, 6).scale(1.25, 0.8, 0.5), EYE_MATERIAL);
    eye.position.set(side * 0.034, 0.012, faceZ - centre.z - 0.006);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.007, 0.008), material);
    brow.position.set(side * 0.035, 0.036, faceZ - centre.z - 0.004);
    brow.rotation.z = -side * 0.12;
    group.add(eye, brow);
  }
  group.traverse((node) => {
    node.castShadow = true;
  });
  attachToBone(head, group, centre);
  return group;
}

/* ----------------------------- Animation --------------------------- */

class Animator {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimKey, THREE.AnimationAction>();
  private current: AnimKey | null = null;

  constructor(root: THREE.Object3D, private readonly clips: Map<string, THREE.AnimationClip>) {
    this.mixer = new THREE.AnimationMixer(root);
  }

  private action(key: AnimKey): THREE.AnimationAction | null {
    let action = this.actions.get(key);
    if (action) return action;
    const def = ANIMATIONS[key];
    const clip = this.clips.get(def.clip);
    if (!clip) return null;
    action = this.mixer.clipAction(clip);
    if (def.once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    this.actions.set(key, action);
    return action;
  }

  /** Crossfades to a state. `speed` is the body's ground speed, for matching stride to pace. */
  set(key: AnimKey, speed = 0): void {
    const next = this.action(key);
    if (!next) return;
    const pace = ANIMATIONS[key].pace;
    next.timeScale = pace ? THREE.MathUtils.clamp(speed / pace, 0.55, 1.45) : 1;
    if (key === this.current) return;
    const fade = ANIMATIONS[key].fade ?? DEFAULT_FADE;
    const previous = this.current ? this.actions.get(this.current) : null;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    previous?.fadeOut(fade);
    this.current = key;
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }
}

/* ------------------------------ Factory ---------------------------- */

export interface CharacterOptions {
  /** Agent id. Body traits (skin, hair, scale) are looked up from it. */
  id: string;
  appearance: AppearanceRecord;
}

export interface Character {
  root: THREE.Group;
  variant: Variant;
  /** The head bone, for speech bubbles and camera framing. */
  head: THREE.Object3D;
  /** Garment meshes currently shown, by layer. */
  garments: Map<LayerId, THREE.Object3D[]>;
  setAnim(key: AnimKey, speed?: number): void;
  update(dt: number): void;
  /** Rebuilds garments to match an appearance record. */
  applyAppearance(appearance: AppearanceRecord): void;
  dispose(): void;
}

/** Builds a character from one of the two bases. Every person in the world comes from here. */
export function createCharacter(variant: Variant, opts: CharacterOptions): Character {
  if (!assets) throw new Error('initCharacterFactory must be called before createCharacter');
  const template = templateFor(variant);
  const root = new THREE.Group();
  const rig = SkeletonUtils.clone(assets.bodies[variant].scene);
  root.add(rig);
  const originals = skinnedMeshes(rig);
  const skeleton = originals[0].skeleton;
  const bindMatrix = originals[0].bindMatrix.clone();
  const skinMaterial = new THREE.MeshStandardMaterial({ color: opts.appearance.skin, roughness: 0.68, metalness: 0 });
  const holder = originals[0].parent ?? rig;
  originals.forEach((mesh) => mesh.removeFromParent());
  rig.updateMatrixWorld(true);

  const addSkinned = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(skeleton, bindMatrix);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    holder.add(mesh);
    return mesh;
  };
  addSkinned(template.geometry, skinMaterial);

  const find = (name: string) => skeleton.bones.find((bone) => bone.name === name);
  const head = find('Head') ?? rig;
  const garments = new Map<LayerId, THREE.Object3D[]>();
  let hair: THREE.Object3D | null = null;

  const buildGarment = (garment: GarmentDef): THREE.Object3D[] => {
    const shape = garment.shape;
    if (shape.kind === 'rings') return buildRings(garment, shape, find);
    if (shape.kind === 'pendant') return buildPendant(garment, shape.stone, template, find);
    if (shape.kind === 'soles') return buildSoles(garment, find);
    let geometry = template.garmentGeometry.get(garment.id);
    if (!geometry) {
      geometry = shape.kind === 'shell' ? shellGeometry(template.geometry, shape.bands, shape.offset) : skirtGeometry(template.geometry, skeleton.bones, shape.top, shape.length, shape.flare);
      template.garmentGeometry.set(garment.id, geometry);
    }
    return [addSkinned(geometry, garmentMaterial(garment))];
  };

  const applyAppearance = (appearance: AppearanceRecord): void => {
    // Rigid pieces are placed against the bind pose, so rebuild with the skeleton at rest.
    skeleton.pose();
    rig.updateMatrixWorld(true);
    garments.forEach((meshes) => meshes.forEach((mesh) => mesh.removeFromParent()));
    garments.clear();
    hair?.removeFromParent();
    const resolved = resolveAppearance(opts.id, { layers: appearance.layers, undressed: appearance.undressed });
    for (const garment of resolved.pieces) garments.set(garment.layer, buildGarment(garment));
    hair = buildHair(appearance.hairStyle, appearance.hair, template, head);
    skinMaterial.color.set(appearance.skin);
    root.scale.setScalar(appearance.scale);
  };
  applyAppearance(opts.appearance);

  const animator = new Animator(rig, assets.clips);
  animator.set('idle');
  return {
    root,
    variant,
    head,
    garments,
    setAnim: (key, speed) => animator.set(key, speed),
    update: (dt) => animator.update(dt),
    applyAppearance,
    dispose: () => {
      root.removeFromParent();
      skinMaterial.dispose();
    },
  };
}
