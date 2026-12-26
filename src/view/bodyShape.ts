/* ================================================================== */
/*  Measures a body mesh and reshapes it to a set of BodyMetrics.      */
/*                                                                     */
/*  Each bone gets a simple stretch (along and across the bone), and   */
/*  every vertex follows its bones by skin weight, so the result is    */
/*  smooth. Joints move the same way, so animations still fit. A body  */
/*  asked for its own measurements is returned untouched.              */
/* ================================================================== */

import * as THREE from 'three';
import { HEAD_FRACTION, METRIC_KEYS, type BodyMetrics } from '../data/bodies';

/** A joint in the bind pose. Rotation never changes when a body is reshaped; position does. */
export interface Joint {
  name: string;
  parent: number;
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
}

export interface Slice {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Tolerance for "these are the body's own measurements": half a millimetre. */
const SAME = 0.0005;

export function jointNamed(joints: readonly Joint[], name: string): Joint {
  const joint = joints.find((entry) => entry.name === name);
  if (!joint) throw new Error(`The rig has no bone called ${name}`);
  return joint;
}

/** Reads the bind pose from a skeleton whose world matrices are up to date. */
export function readJoints(bones: readonly THREE.Bone[]): Joint[] {
  return bones.map((bone) => ({
    name: bone.name,
    parent: bones.indexOf(bone.parent as THREE.Bone),
    position: bone.getWorldPosition(new THREE.Vector3()),
    rotation: bone.getWorldQuaternion(new THREE.Quaternion()),
  }));
}

/* ----------------------------- Measuring --------------------------- */

/** Extents of the outline where a level plane cuts the mesh. `keep` picks which part of the outline. */
export function sliceAt(geometry: THREE.BufferGeometry, y: number, keep: (x: number) => boolean = () => true): Slice | null {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const index = geometry.index as THREE.BufferAttribute;
  const slice: Slice = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let t = 0; t < index.count; t += 3) {
    for (let e = 0; e < 3; e += 1) {
      const a = index.getX(t + e);
      const b = index.getX(t + ((e + 1) % 3));
      const ya = position.getY(a) - y;
      const yb = position.getY(b) - y;
      if (ya * yb > 0 || ya === yb) continue;
      const u = ya / (ya - yb);
      const x = position.getX(a) + (position.getX(b) - position.getX(a)) * u;
      if (!keep(x)) continue;
      const z = position.getZ(a) + (position.getZ(b) - position.getZ(a)) * u;
      slice.minX = Math.min(slice.minX, x);
      slice.maxX = Math.max(slice.maxX, x);
      slice.minZ = Math.min(slice.minZ, z);
      slice.maxZ = Math.max(slice.maxZ, z);
    }
  }
  return slice.maxX >= slice.minX ? slice : null;
}

function ellipsePerimeter(a: number, b: number): number {
  const h = ((a - b) / (a + b)) ** 2;
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

/** Takes the seven measurements from a mesh and its joints. */
export function measureBody(geometry: THREE.BufferGeometry, joints: readonly Joint[]): BodyMetrics {
  const at = (name: string) => jointNamed(joints, name).position;
  const position = geometry.attributes.position as THREE.BufferAttribute;
  let height = 0;
  for (let i = 0; i < position.count; i += 1) height = Math.max(height, position.getY(i));
  const shoulderWidth = at('upperarm_l').distanceTo(at('upperarm_r'));
  // Arms may hang beside the torso in the bind pose, so outlines are only read near the centre line.
  const torso = (x: number) => Math.abs(x) < height * 0.17;
  const chest = sliceAt(geometry, at('spine_03').y, (x) => Math.abs(x) < shoulderWidth * 0.3);
  const hips = sliceAt(geometry, at('thigh_l').y, torso);
  let waistWidth = Infinity;
  for (let i = 0; i <= 16; i += 1) {
    const slice = sliceAt(geometry, THREE.MathUtils.lerp(at('spine_01').y, at('spine_03').y, i / 16), torso);
    if (slice) waistWidth = Math.min(waistWidth, slice.maxX - slice.minX);
  }
  const thigh = sliceAt(geometry, (at('thigh_l').y + at('calf_l').y) / 2, (x) => x > 0);
  if (!chest || !hips || !thigh) throw new Error('The body mesh could not be measured');
  return {
    height,
    shoulderWidth,
    chestDepth: chest.maxZ - chest.minZ,
    waistWidth,
    hipWidth: hips.maxX - hips.minX,
    limbGirth: ellipsePerimeter((thigh.maxX - thigh.minX) / 2, (thigh.maxZ - thigh.minZ) / 2),
    headScale: (height - at('Head').y) / height / HEAD_FRACTION,
  };
}

export function sameMetrics(a: BodyMetrics, b: BodyMetrics): boolean {
  return METRIC_KEYS.every((key) => Math.abs(a[key] - b[key]) <= SAME);
}

/* ----------------------------- Reshaping --------------------------- */

interface Stretch {
  /** Along the body's length: height. */
  long: number;
  shoulder: number;
  chest: number;
  waist: number;
  hip: number;
  limb: number;
  head: number;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A stretch by `along` in one direction and `across` in the other two. */
function limbMatrix(axis: THREE.Vector3, along: number, across: number): THREE.Matrix3 {
  const k = along - across;
  const { x, y, z } = axis;
  return new THREE.Matrix3().set(across + k * x * x, k * x * y, k * x * z, k * x * y, across + k * y * y, k * y * z, k * x * z, k * y * z, across + k * z * z);
}

function boxMatrix(x: number, y: number, z: number): THREE.Matrix3 {
  return new THREE.Matrix3().set(x, 0, 0, 0, y, 0, 0, 0, z);
}

/** The stretch each bone applies. Bones the table does not know (fingers, helpers) follow their parent. */
function boneMatrices(joints: readonly Joint[], s: Stretch): THREE.Matrix3[] {
  const matrices: THREE.Matrix3[] = [];
  const toward = (index: number, childName: string): THREE.Vector3 => {
    const child = joints.find((joint) => joint.name === childName);
    return child ? child.position.clone().sub(joints[index].position).normalize() : UP;
  };
  joints.forEach((joint, index) => {
    const side = joint.name.slice(-2);
    const known: Record<string, () => THREE.Matrix3> = {
      pelvis: () => boxMatrix(s.hip, s.long, s.hip),
      spine_01: () => boxMatrix(s.waist, s.long, s.waist),
      spine_02: () => boxMatrix(s.waist, s.long, s.waist),
      spine_03: () => boxMatrix(s.shoulder, s.long, s.chest),
      [`clavicle${side}`]: () => boxMatrix(s.shoulder, s.long, s.chest),
      neck_01: () => boxMatrix(s.long, s.long, s.long),
      Head: () => boxMatrix(s.head, s.head, s.head),
      [`upperarm${side}`]: () => limbMatrix(toward(index, `lowerarm${side}`), s.long, s.limb),
      [`lowerarm${side}`]: () => limbMatrix(toward(index, `hand${side}`), s.long, s.limb),
      [`hand${side}`]: () => boxMatrix(s.long, s.long, s.long),
      [`thigh${side}`]: () => limbMatrix(toward(index, `calf${side}`), s.long, s.limb),
      [`calf${side}`]: () => limbMatrix(toward(index, `foot${side}`), s.long, s.limb),
      [`foot${side}`]: () => boxMatrix(s.long, s.long, s.long),
    };
    matrices.push(known[joint.name]?.() ?? (joint.parent >= 0 ? matrices[joint.parent] : boxMatrix(s.long, s.long, s.long)));
  });
  return matrices;
}

function applyStretch(source: THREE.BufferGeometry, joints: readonly Joint[], stretch: Stretch): { geometry: THREE.BufferGeometry; joints: Joint[] } {
  const matrices = boneMatrices(joints, stretch);
  const moved: Joint[] = [];
  joints.forEach((joint, index) => {
    const parent = joint.parent >= 0 ? joint.parent : null;
    const position = parent === null ? joint.position.clone().multiplyScalar(stretch.long) : joint.position.clone().sub(joints[parent].position).applyMatrix3(matrices[parent]).add(moved[parent].position);
    moved[index] = { ...joint, position };
  });
  const geometry = source.clone();
  const from = source.attributes.position as THREE.BufferAttribute;
  const to = geometry.attributes.position as THREE.BufferAttribute;
  const skinIndex = source.attributes.skinIndex as THREE.BufferAttribute;
  const skinWeight = source.attributes.skinWeight as THREE.BufferAttribute;
  const point = new THREE.Vector3();
  const sum = new THREE.Vector3();
  for (let i = 0; i < from.count; i += 1) {
    sum.set(0, 0, 0);
    let total = 0;
    for (let k = 0; k < 4; k += 1) {
      const weight = skinWeight.getComponent(i, k);
      if (weight === 0) continue;
      const bone = skinIndex.getComponent(i, k);
      point.fromBufferAttribute(from, i).sub(joints[bone].position).applyMatrix3(matrices[bone]).add(moved[bone].position);
      sum.addScaledVector(point, weight);
      total += weight;
    }
    if (total > 0) to.setXYZ(i, sum.x / total, sum.y / total, sum.z / total);
  }
  return { geometry, joints: moved };
}

/** Reshapes a body so that measuring it again gives `target`. */
export function reshapeBody(source: THREE.BufferGeometry, joints: readonly Joint[], target: BodyMetrics): { geometry: THREE.BufferGeometry; joints: Joint[]; heightRatio: number } {
  const own = measureBody(source, joints);
  if (sameMetrics(own, target)) return { geometry: source, joints: [...joints], heightRatio: 1 };
  const crown = headShare(own);
  const wantedCrown = headShare(target);
  const stretch: Stretch = {
    long: (target.height * (1 - wantedCrown)) / (own.height * (1 - crown)),
    shoulder: target.shoulderWidth / own.shoulderWidth,
    chest: target.chestDepth / own.chestDepth,
    waist: target.waistWidth / own.waistWidth,
    hip: target.hipWidth / own.hipWidth,
    limb: target.limbGirth / own.limbGirth,
    head: (target.height * wantedCrown) / (own.height * crown),
  };
  let result = applyStretch(source, joints, stretch);
  // Blended skin weights soften each stretch a little, so measure and correct a few times.
  for (let pass = 0; pass < 12; pass += 1) {
    const got = measureBody(result.geometry, result.joints);
    if (sameMetrics(got, target)) break;
    stretch.chest *= target.chestDepth / got.chestDepth;
    stretch.waist *= target.waistWidth / got.waistWidth;
    stretch.hip *= target.hipWidth / got.hipWidth;
    stretch.limb *= target.limbGirth / got.limbGirth;
    stretch.head *= (target.height * wantedCrown) / (got.height * headShare(got));
    result.geometry.dispose();
    result = applyStretch(source, joints, stretch);
  }
  result.geometry.computeVertexNormals();
  return { ...result, heightRatio: stretch.long };
}

/** Share of the height that lies above the head joint. */
function headShare(metrics: BodyMetrics): number {
  return HEAD_FRACTION * metrics.headScale;
}
