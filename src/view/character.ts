/* ================================================================== */
/*  Character factory. Every person in the world comes from            */
/*  createCharacter(variant, opts): a rigged CC0 base, a face, a skin  */
/*  tone, hair, a scale, and garments built as separate meshes on      */
/*  their own layers.                                                  */
/* ================================================================== */

import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ANIMATIONS, DEFAULT_FADE } from '../data/animations';
import { BODIES, headDiameter, METRIC_KEYS, type BodyMetrics } from '../data/bodies';
import { featuresOf, OLD_SKIN, type Features } from '../data/features';
import type { BodyBand, GarmentDef } from '../data/garments';
import { resolveAppearance } from '../sim/appearance';
import type { AnimKey, AppearanceRecord, LayerId, Variant } from '../sim/types';
import type { Assets, BodyAsset } from './assets';
import { Build, stretchOf } from './build';
import { withLashes } from './lashes';
import { createBodyLook } from './bodyLook';
import { halfWay, type LidLines, rollLids } from './eyelids';
import { hangSkirt, headbandGeometry, type Corner } from './drape';
import { Fabrics } from './fabric';
import { FLOAT_LINE } from './breaststroke';
import type { Expression } from './faceMotion';
import { hash, seedOf } from './faceMotion';
import type { Gaze } from './gaze';
import { capsulesOf, HairFlow, type Capsule, type Guides } from './hairFlow';
import { withStrands, type HeadPlace } from './hairStrands';
import { Holder } from './hold';
import { jointNamed, readJoints, reshapeBody, sliceAt, type Joint } from './bodyShape';
import { merge, tint } from './geo';
import { SKIRT_BONES, SkirtSwing, type Hem } from './skirtSwing';
import { ownShadow } from './thrift';

/* ----------------------------- Templates --------------------------- */

/** One body at one set of proportions. Shared by everyone built to those metrics. */
export interface BodyTemplate {
  geometry: THREE.BufferGeometry;
  metrics: BodyMetrics;
  /** Bind-pose joints after reshaping. */
  joints: Joint[];
  /** How much longer this body is than the base mesh. Scales the hips' travel in every clip. */
  heightRatio: number;
  /** Bounds of the head, used to place hair and headwear. */
  head: THREE.Box3;
  /** Where the face looks out: the point `anchor_face` sits on. */
  face: THREE.Vector3;
  shared: Map<string, THREE.BufferGeometry>;
  /** The lighter body drawn from a distance. */
  crowd: THREE.BufferGeometry;
  /** Each hairstyle with the brows and lashes, up close and from a distance. */
  hair: Map<HairStyle, { near: THREE.BufferGeometry; far: THREE.BufferGeometry }>;
  /** The edges of the open lids, for the shade they throw on the eye. */
  lids: LidLines;
}

export type HairStyle = AppearanceRecord['hairStyle'];
const HAIR_STYLES: readonly HairStyle[] = ['short', 'bun', 'long', 'cropped'];

const MAX_TEMPLATES = 12;
let assets: Assets | null = null;
const templates = new Map<string, BodyTemplate>();
let fabrics: Fabrics | null = null;
/** Rigid pieces carry their colours per vertex, so one material serves them all. */
const TRIM_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });

export function initCharacterFactory(loaded: Assets): void {
  assets = loaded;
  fabrics?.dispose();
  fabrics = new Fabrics(loaded);
  templates.clear();
}

export function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((node) => {
    if ((node as THREE.SkinnedMesh).isSkinnedMesh) found.push(node as THREE.SkinnedMesh);
  });
  return found;
}

/** Bounds of everything above the jaw. */
function headBounds(geometry: THREE.BufferGeometry, metrics: BodyMetrics, eyeY: number): THREE.Box3 {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const from = eyeY - headDiameter(metrics) * 0.55;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    if (point.y > from && Math.abs(point.x) < metrics.height * 0.11) box.expandByPoint(point);
  }
  return box;
}

/** Turns a rigged base mesh into a body template with the given proportions. Mesh names come from scripts/packBodies.mjs. */
export function buildTemplate(root: THREE.Object3D, metrics: BodyMetrics, eyeLine: number): BodyTemplate {
  root.updateMatrixWorld(true);
  const all = skinnedMeshes(root);
  const named = (name: string) => all.find((mesh) => mesh.name === name)?.geometry;
  const [full, crowd] = [named('full_body'), named('crowd_body')];
  if (!full || !crowd) throw new Error('This model has no full_body and crowd_body. Pack it with scripts/packBodies.mjs.');
  const styles = HAIR_STYLES.flatMap((style) => {
    const [near, far] = [named(`full_hair_${style}`), named(`crowd_hair_${style}`)];
    return near && far ? [{ style, near, far }] : [];
  });
  const reshaped = reshapeBody(full, readJoints(all[0].skeleton.bones), metrics, [crowd, ...styles.flatMap(({ near, far }) => [near, far])]);
  const { joints, heightRatio } = reshaped;
  // A body that keeps its own proportions comes back as it went in, and that one belongs to the model.
  const [geometry, ...alongside] = [reshaped.geometry, ...reshaped.alongside].map((part) => (reshaped.geometry === full ? part.clone() : part));
  [geometry, ...alongside].forEach((part) => (part.boundingSphere = bodySphere(metrics)));
  const [crowdBody, ...hairParts] = alongside;
  const hair = new Map(styles.map(({ style }, i) => [style, { near: withLashes(hairParts[i * 2]), far: hairParts[i * 2 + 1] }]));
  const lids = rollLids(geometry, crowdBody, [...hair.values()].map(({ near }) => near));
  const headJoint = jointNamed(joints, 'Head').position;
  const eyeY = THREE.MathUtils.lerp(headJoint.y, metrics.height, eyeLine);
  const face = new THREE.Vector3(0, eyeY, sliceAt(geometry, eyeY)?.maxZ ?? headJoint.z);
  return { geometry, metrics, joints, heightRatio, head: headBounds(geometry, metrics, eyeY), face, shared: new Map(), crowd: crowdBody, hair, lids };
}

/** The hair a body has for a style. A style nobody has modelled for it falls back to the closest cut. */
function hairFor(template: BodyTemplate, style: HairStyle): { near: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const found = template.hair.get(style) ?? template.hair.get('cropped');
  if (!found) throw new Error('This body has no hair');
  return found;
}

/** The same hair with its strands, made the first time someone wears it. */
function strandsFor(template: BodyTemplate, style: HairStyle): { near: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const { near, far } = hairFor(template, style);
  const worn = template.hair.has(style) ? style : 'cropped';
  const head = headPlace(template);
  return {
    near: sharedGeometry(template, `hair|${worn}`, () => thinned(withStrands(near, worn, head, true))),
    far: sharedGeometry(template, `hair|${worn}|far`, () => withStrands(far, worn, head, false)),
  };
}

let fineHair = false;

/** Leaves out the strands that only High draws, or puts them back. */
function thinned(hair: THREE.BufferGeometry): THREE.BufferGeometry {
  if (hair.userData.plain) hair.setDrawRange(0, fineHair ? Infinity : hair.userData.plain);
  return hair;
}

export function setFineHair(fine: boolean): void {
  fineHair = fine;
  for (const { shared } of templates.values()) shared.forEach(thinned);
}

function headPlace(template: BodyTemplate): HeadPlace {
  const size = headDiameter(template.metrics) / 0.195;
  const middle = template.head.getCenter(new THREE.Vector3());
  middle.y = template.metrics.height - 0.105 * size;
  middle.z = (template.head.min.z + template.head.max.z) / 2;
  return { middle, size };
}

const held = new WeakMap<BodyTemplate, Capsule[]>();

/** What long hair rests on. The same for everyone with this body. */
function heldBy(template: BodyTemplate): Capsule[] {
  let capsules = held.get(template);
  if (!capsules) held.set(template, (capsules = capsulesOf(template.geometry, (name) => jointNamed(template.joints, name).position, headPlace(template))));
  return capsules;
}

function bodySphere(metrics: BodyMetrics): THREE.Sphere {
  return new THREE.Sphere(new THREE.Vector3(0, metrics.height * 0.52, 0), metrics.height * 0.74);
}

function templateFor(variant: Variant, metrics: BodyMetrics): BodyTemplate {
  if (!assets) throw new Error('initCharacterFactory must be called before createCharacter');
  const key = `${variant}|${METRIC_KEYS.map((name) => metrics[name].toFixed(4)).join('|')}`;
  let template = templates.get(key);
  if (!template) {
    template = buildTemplate(assets.bodies[variant].scene, metrics, BODIES[variant].eyeLine);
    // Dragging a slider makes many short-lived bodies. Keep the recent ones only.
    if (templates.size >= MAX_TEMPLATES) {
      const [oldest, stale] = templates.entries().next().value as [string, BodyTemplate];
      [stale.geometry, stale.crowd, ...[...stale.hair.values()].flatMap(({ near, far }) => [near, far]), ...stale.shared.values()].forEach((geometry) => geometry.dispose());
      templates.delete(oldest);
    }
  } else {
    templates.delete(key);
  }
  templates.set(key, template);
  return template;
}

/** A geometry built once per body template and shared by everyone who uses it. */
function sharedGeometry(template: BodyTemplate, key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry = template.shared.get(key);
  if (!geometry) {
    geometry = build();
    template.shared.set(key, geometry);
  }
  return geometry;
}

/* ------------------------------ Garments --------------------------- */

const NEXT_JOINT: Record<string, string> = { upperarm: 'lowerarm', lowerarm: 'hand', thigh: 'calf', calf: 'foot' };

/**
 * How far a bind-pose point is inside a garment's band, in metres. Negative is outside.
 * Zero is the band's edge, which is where the cloth is cut.
 */
function bandDepth(band: BodyBand, garment: GarmentDef, template: BodyTemplate): (point: THREE.Vector3) => number {
  const { metrics, joints } = template;
  if (!('bone' in band)) {
    const origin = jointNamed(joints, garment.fitProfile.anchors[0]).position.y;
    const low = origin + band.from * metrics.height;
    const high = origin + band.to * metrics.height;
    const outer = band.outer * metrics.shoulderWidth;
    return (point) => Math.min(point.y - low, high - point.y, outer - Math.abs(point.x));
  }
  const start = jointNamed(joints, band.bone).position;
  const side = band.bone.slice(-2);
  const axis = jointNamed(joints, NEXT_JOINT[band.bone.slice(0, -2)] + side).position.clone().sub(start);
  const length = axis.length();
  axis.normalize();
  const reach = metrics.limbGirth * 0.24;
  const offset = new THREE.Vector3();
  return (point) => {
    if (point.x * start.x <= 0) return -1;
    offset.copy(point).sub(start);
    const along = offset.dot(axis);
    if (offset.addScaledVector(axis, -along).length() > reach) return -1;
    return Math.min(along - band.from * length, band.to * length - along);
  };
}

/**
 * Where a point of the body lies on a sheet of cloth, in metres: round the trunk or limb, and along it. Both ways round
 * from the front count up, so the two halves meet at the back with no seam. A cape of fibre hangs from the neck instead.
 */
function clothLayout(garment: GarmentDef, bands: BodyBand[], template: BodyTemplate): (point: THREE.Vector3) => [number, number] {
  const { metrics, joints } = template;
  const limbs = bands.flatMap((band) => ('bone' in band ? [jointNamed(joints, band.bone).position] : []));
  if (limbs.length === 0) {
    const [round, middle] = [metrics.hipWidth * 0.45, jointNamed(joints, garment.fitProfile.anchors[0]).position];
    if (garment.fabric !== 'fibre') return (point) => [Math.abs(Math.atan2(point.x, point.z - middle.z)) * round, point.y];
    const [neck, fall] = [middle.y + metrics.height * 0.045, metrics.height * 0.2];
    return (point) => [(Math.atan2(point.x, point.z - middle.z) / Math.PI) * 1.5, 0.98 - (0.9 * Math.max(0, neck - point.y + Math.abs(point.x) * 0.45)) / fall];
  }
  const axes = bands.flatMap((band) => {
    if (!('bone' in band)) return [];
    const start = jointNamed(joints, band.bone).position;
    return [{ start, axis: jointNamed(joints, NEXT_JOINT[band.bone.slice(0, -2)] + band.bone.slice(-2)).position.clone().sub(start) }];
  });
  const [offset, side, front] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const round = metrics.limbGirth * 0.13;
  return (point) => {
    // The limb it lies on: the nearest one, measured from its middle.
    const limb = axes.reduce((best, next) => (offset.copy(next.axis).multiplyScalar(0.5).add(next.start).distanceTo(point) < front.copy(best.axis).multiplyScalar(0.5).add(best.start).distanceTo(point) ? next : best));
    const length = limb.axis.length();
    side.set(0, 0, 1).cross(limb.axis).normalize();
    front.copy(limb.axis).cross(side).normalize();
    offset.copy(point).sub(limb.start);
    return [Math.abs(Math.atan2(offset.dot(side), offset.dot(front))) * round, offset.dot(limb.axis) / length];
  };
}

/** A second skin: the body's surface inside the garment's bands, cut cleanly at their edges and pushed out along its normals. */
function shellGeometry(garment: GarmentDef, bands: BodyBand[], template: BodyTemplate): THREE.BufferGeometry {
  const body = template.geometry;
  const position = body.attributes.position as THREE.BufferAttribute;
  const normal = body.attributes.normal as THREE.BufferAttribute;
  const skinIndex = body.attributes.skinIndex as THREE.BufferAttribute;
  const skinWeight = body.attributes.skinWeight as THREE.BufferAttribute;
  const index = body.index as THREE.BufferAttribute;
  const thickness = (garment.fitProfile.scales.height ?? 0) * template.metrics.height;
  const tests = bands.map((band) => bandDepth(band, garment, template));
  const point = new THREE.Vector3();
  const depth = new Float32Array(position.count);
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    depth[i] = Math.max(...tests.map((test) => test(point)));
  }
  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const light: number[] = [];
  const layOut = clothLayout(garment, bands, template);
  const hem = template.metrics.height * 0.006;
  const painted = garment.layer === 'adornment';
  const made = new Map<string, number>();
  const mix = (attribute: THREE.BufferAttribute, i: number, j: number, k: number, t: number) => attribute.getComponent(i, k) * (1 - t) + attribute.getComponent(j, k) * t;
  /** A point `t` of the way from vertex i to vertex j. It follows the bones of i, the one inside. */
  const place = (i: number, j: number, t: number): number => {
    const key = t === 0 ? `${i}` : `${i}>${j}`;
    let at = made.get(key);
    if (at === undefined) {
      at = positions.length / 3;
      made.set(key, at);
      // Cloth is pressed to the skin along its edges, and stands off it further in.
      const off = thickness * (0.35 + 0.65 * THREE.MathUtils.smoothstep(t === 0 ? depth[i] : 0, 0, hem));
      point.set(mix(position, i, j, 0, t), mix(position, i, j, 1, t), mix(position, i, j, 2, t));
      uvs.push(...layOut(point));
      light.push(painted || t === 0 && depth[i] > hem ? 1 : 0.72);
      for (let k = 0; k < 3; k += 1) positions.push(point.getComponent(k) + mix(normal, i, j, k, t) * off);
      for (let k = 0; k < 4; k += 1) {
        joints.push(skinIndex.getComponent(i, k));
        weights.push(skinWeight.getComponent(i, k));
      }
    }
    return at;
  };
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const outline: number[] = [];
    corners.forEach((from, c) => {
      const to = corners[(c + 1) % 3];
      const crosses = depth[from] >= 0 !== depth[to] >= 0;
      // The far side of a limb band is marked -1: a wall, not an edge to cut along.
      const cut = crosses ? THREE.MathUtils.clamp(depth[from] / (depth[from] - depth[to]), 0, 1) : 0;
      if (depth[from] >= 0) outline.push(place(from, from, 0));
      if (crosses) outline.push(depth[from] >= 0 ? place(from, to, cut) : place(to, from, 1 - cut));
    });
    for (let k = 1; k + 1 < outline.length; k += 1) indices.push(outline[0], outline[k], outline[k + 1]);
  }
  return skinnedGeometry({ positions, joints, weights, uvs, light, indices }, template.metrics);
}

interface SkinnedParts {
  positions: number[];
  joints: number[];
  weights: number[];
  uvs: number[];
  /** How much light gets to each point, 0 to 1. */
  light: number[];
  indices: number[];
}

function skinnedGeometry({ positions, joints, weights, uvs, light, indices }: SkinnedParts, metrics: BodyMetrics): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(light.flatMap((share) => [share, share, share]), 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingSphere = bodySphere(metrics);
  return geometry;
}

/**
 * How far each point of a skirt goes with the leg and with the waist, 0 to 1: as far as the skin under it does. So the
 * cloth lies over the thighs of someone who sits down and round a big belly, and neither comes through it.
 */
function skinShares(template: BodyTemplate, corners: readonly Corner[]): Array<{ leg: number; waist: number }> {
  const { geometry, joints } = template;
  const { position, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  const legs = new Set(joints.flatMap(({ name }, i) => (/^(thigh|calf)_/.test(name) ? [i] : [])));
  const waists = new Set(joints.flatMap(({ name }, i) => (/^spine_/.test(name) ? [i] : [])));
  const reach = template.metrics.hipWidth * 0.75;
  const [top, bottom] = [Math.max(...corners.map(({ y }) => y)) + 0.02, Math.min(...corners.map(({ y }) => y)) - 0.02];
  const skin: Array<readonly [x: number, y: number, z: number, vertex: number]> = [];
  for (let i = 0; i < position.count; i += 2) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (y > top || y < bottom || Math.abs(x) > reach) continue;
    skin.push([x, y, z, i]);
  }
  const shareOf = (vertex: number, bones: ReadonlySet<number>) => [0, 1, 2, 3].reduce((sum, k) => sum + (bones.has(skinIndex.getComponent(vertex, k)) ? skinWeight.getComponent(vertex, k) : 0), 0);
  return corners.map(({ x, y, z, t }) => {
    let nearest = Infinity;
    let under = 0;
    for (const [sx, sy, sz, vertex] of skin) {
      // Height counts for more: cloth hangs level with the skin it covers.
      const gap = (sx - x) ** 2 + 4 * (sy - y) ** 2 + (sz - z) ** 2;
      if (gap < nearest) [nearest, under] = [gap, vertex];
    }
    return { leg: t === 0 ? 0 : shareOf(under, legs), waist: shareOf(under, waists) };
  });
}

/** A sheet hung from the waist. The top follows the hips and waist; each panel of the hem goes with a thigh, and swings (skirtSwing.ts). */
function skirtGeometry(garment: GarmentDef, shape: Extract<GarmentDef['shape'], { kind: 'skirt' }>, template: BodyTemplate, close = false): THREE.BufferGeometry {
  const { metrics, joints } = template;
  const [pelvis, thighL] = garment.fitProfile.anchors.map((name) => joints.findIndex((joint) => joint.name === name));
  const top = joints[pelvis].position.y + shape.rise * metrics.height;
  const length = (garment.fitProfile.scales.height ?? 0) * metrics.height;
  const halfX = (metrics.hipWidth * (garment.fitProfile.scales.hipWidth ?? 1)) / 2;
  // Depth is not one of the metrics, so it is read off the body, with the same ease as the width.
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i <= 6; i += 1) {
    const slice = sliceAt(template.geometry, THREE.MathUtils.lerp(joints[thighL].position.y, top, i / 6), (x) => Math.abs(x) < metrics.hipWidth * 0.55);
    if (!slice) continue;
    minZ = Math.min(minZ, slice.minZ);
    maxZ = Math.max(maxZ, slice.maxZ);
  }
  const centreZ = (minZ + maxZ) / 2;
  const halfZ = ((maxZ - minZ) / 2) * (garment.fitProfile.scales.hipWidth ?? 1) + metrics.height * 0.008;
  const blend = metrics.hipWidth * 0.36;
  const { corners, indices } = hangSkirt({ top, length, halfX, halfZ, centreZ, flare: close ? 1 + (shape.flare - 1) * 0.75 : shape.flare, fibre: garment.fabric === 'fibre', close });
  const parts: SkinnedParts = { positions: [], joints: [], weights: [], uvs: [], light: [], indices };
  const under = skinShares(template, corners);
  const at = (name: (typeof SKIRT_BONES)[number]) => SKIRT_BONES.indexOf(name);
  corners.forEach(({ x, y, z, u, v, light }, i) => {
    const swing = under[i].leg;
    const belt = under[i].waist * (1 - swing);
    const left = THREE.MathUtils.clamp(0.5 + x / blend, 0, 1);
    parts.positions.push(x, y, z);
    parts.uvs.push(u, v);
    parts.light.push(light);
    // Left and right meet at the front and the back, and front and back meet at the sides. So no corner needs more than four bones.
    const front = THREE.MathUtils.clamp(0.5 + (z - centreZ) / (halfZ * 0.9), 0, 1);
    const shares = [1 - swing - belt, belt, swing * left * front, swing * left * (1 - front), swing * (1 - left) * front, swing * (1 - left) * (1 - front)];
    const four = [at('pelvis'), at('spine_01'), at('left front'), at('left back'), at('right front'), at('right back')].sort((a, b) => shares[b] - shares[a]).slice(0, 4);
    const all = four.reduce((sum, bone) => sum + shares[bone], 0);
    parts.joints.push(...four);
    parts.weights.push(...four.map((bone) => shares[bone] / all));
  });
  const geometry = skinnedGeometry(parts, metrics);
  const hem = corners.filter(({ t }) => t === 1);
  geometry.userData.hem = { y: Math.min(...hem.map(({ y }) => y)), x: Math.max(...hem.map(({ x }) => x)), z: Math.max(...hem.map(({ z }) => z)) - centreZ, centreZ } satisfies Hem;
  return geometry;
}

function garmentMaterial(garment: GarmentDef): THREE.MeshStandardMaterial {
  if (!fabrics) throw new Error('initCharacterFactory must be called before createCharacter');
  return fabrics.for(garment);
}

/* --------------------------- Rigid pieces -------------------------- */

type BoneLookup = (name: string) => THREE.Object3D | undefined;

/** Parents a mesh to a bone so that it sits at a given bind-pose position and orientation. */
function attachToBone(bone: THREE.Object3D, mesh: THREE.Object3D, worldPosition: THREE.Vector3, worldRotation = new THREE.Quaternion()): void {
  const boneRotation = bone.getWorldQuaternion(new THREE.Quaternion());
  mesh.position.copy(bone.worldToLocal(worldPosition.clone()));
  mesh.quaternion.copy(boneRotation.invert().multiply(worldRotation));
  bone.add(mesh);
}

/** Seeds on a string round a limb, as one coloured geometry. Its axis is +Y. */
function beadGeometry(garment: GarmentDef, tube: number, radius: number): THREE.BufferGeometry {
  const bead = radius * tube * 0.62;
  const count = Math.floor((Math.PI * 2 * radius) / (bead * 1.9));
  const parts: THREE.BufferGeometry[] = [];
  for (const row of [-1, 1]) {
    for (let i = 0; i < count; i += 1) {
      const angle = ((i + row * 0.25) / count) * Math.PI * 2;
      const seed = new THREE.SphereGeometry(bead, 5, 4).scale(0.95, 1.12, 0.95);
      parts.push(tint(seed.translate(Math.cos(angle) * radius, row * bead * 0.95, Math.sin(angle) * radius), new THREE.Color(garment.color).multiplyScalar(0.7 + 0.6 * ((i * 7 + row) % 5) * 0.25)));
    }
  }
  return merge(parts);
}

/** Pieces that go round a bone: headbands and armbands. */
function buildRings(garment: GarmentDef, shape: Extract<GarmentDef['shape'], { kind: 'rings' }>, template: BodyTemplate, find: BoneLookup, style: HairStyle): THREE.Object3D[] {
  const { scales, anchors } = garment.fitProfile;
  const { metrics, joints } = template;
  const radius = (scales.headScale ?? 0) * headDiameter(metrics) + (scales.limbGirth ?? 0) * metrics.limbGirth;
  const made: THREE.Object3D[] = [];
  for (const name of anchors) {
    const bone = find(name);
    if (!bone) continue;
    const next = NEXT_JOINT[name.slice(0, -2)];
    if (!next) {
      // A headband takes the outline of the head, and of any hair, at its own height.
      const y = template.face.y + (metrics.height - template.face.y) * shape.lift;
      const slice = sliceAt(template.geometry, y);
      const centre = new THREE.Vector3(0, y, slice ? (slice.minZ + slice.maxZ) / 2 : 0);
      const geometry = sharedGeometry(template, `${garment.id}|${style}`, () => headbandGeometry({ head: template.geometry, hair: strandsFor(template, style).near, metrics }, { centre, half: radius * shape.tube, radius, color: garment.color, feathers: shape.feathers ?? 0, over: style === 'long' ? 0.024 : 0.007 }));
      const band = new THREE.Mesh(geometry, fabrics?.plaited ?? TRIM_MATERIAL);
      attachToBone(bone, band, centre);
      made.push(band);
      continue;
    }
    const start = jointNamed(joints, name).position;
    const axis = jointNamed(joints, next + name.slice(-2)).position.clone().sub(start);
    const ring = new THREE.Mesh(sharedGeometry(template, garment.id, () => beadGeometry(garment, shape.tube, radius)), TRIM_MATERIAL);
    attachToBone(bone, ring, start.clone().addScaledVector(axis, shape.lift), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize()));
    made.push(ring);
  }
  return made;
}

interface SkinHit {
  distance: number;
  /** The corners of the triangle that was hit, or null if there was no skin within the limit. */
  corners: [number, number, number] | null;
}

/** Where a line first meets the body's surface. With `leaving`, only where it comes out: that passes the walls of the mouth and throat, inside the neck. */
function surfaceHit(body: THREE.BufferGeometry, from: THREE.Vector3, direction: THREE.Vector3, limit: number, leaving = false): SkinHit {
  const position = body.attributes.position as THREE.BufferAttribute;
  const index = body.index as THREE.BufferAttribute;
  const ray = new THREE.Ray(from, direction);
  const [a, b, c, hit] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const nearest: SkinHit = { distance: limit, corners: null };
  for (let t = 0; t < index.count; t += 3) {
    a.fromBufferAttribute(position, index.getX(t));
    if (Math.abs(a.y - from.y) > limit) continue;
    b.fromBufferAttribute(position, index.getX(t + 1));
    c.fromBufferAttribute(position, index.getX(t + 2));
    // With the corners in reverse, the faces that are culled are the ones it goes in by.
    if (!ray.intersectTriangle(c, b, a, leaving, hit)) continue;
    const distance = hit.distanceTo(from);
    if (distance < nearest.distance) Object.assign(nearest, { distance, corners: [index.getX(t), index.getX(t + 1), index.getX(t + 2)] });
  }
  return nearest;
}

/** How far the body's surface is from a point, in one direction. */
function surfaceDistance(body: THREE.BufferGeometry, from: THREE.Vector3, direction: THREE.Vector3, limit: number): number {
  return surfaceHit(body, from, direction, limit).distance;
}

/** How much each bone moves a point, by bone index. */
type BoneShares = Map<number, number>;

function mixShares(parts: ReadonlyArray<readonly [shares: BoneShares, amount: number]>): BoneShares {
  const mixed: BoneShares = new Map();
  for (const [shares, amount] of parts) shares.forEach((share, bone) => mixed.set(bone, (mixed.get(bone) ?? 0) + share * amount));
  return mixed;
}

/** How the bones move the skin at a point on one of the body's triangles. */
function sharesAt(body: THREE.BufferGeometry, corners: [number, number, number], point: THREE.Vector3): BoneShares {
  const { position, skinIndex, skinWeight } = body.attributes as Record<string, THREE.BufferAttribute>;
  const [a, b, c] = corners.map((corner) => new THREE.Vector3().fromBufferAttribute(position, corner));
  const across = THREE.Triangle.getBarycoord(point, a, b, c, new THREE.Vector3()) ?? new THREE.Vector3(1, 0, 0);
  return mixShares(corners.map((corner, i) => [new Map([0, 1, 2, 3].filter((k) => skinWeight.getComponent(corner, k) > 0).map((k) => [skinIndex.getComponent(corner, k), skinWeight.getComponent(corner, k)])), across.getComponent(i)] as const));
}

/** Makes each point of a piece move as the skin beneath it does. */
function followSkin(geometry: THREE.BufferGeometry, sharesOf: (vertex: number) => BoneShares): THREE.BufferGeometry {
  const { count } = geometry.attributes.position;
  const [bones, weights] = [new Uint16Array(count * 4), new Float32Array(count * 4)];
  for (let i = 0; i < count; i += 1) {
    const strongest = [...sharesOf(i)].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = strongest.reduce((sum, [, share]) => sum + share, 0);
    strongest.forEach(([bone, share], k) => {
      bones[i * 4 + k] = bone;
      weights[i * 4 + k] = share / total;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return geometry;
}

interface CordPoint {
  at: THREE.Vector3;
  shares: BoneShares;
}

/** How many times the cord is laid on the skin on its way round the neck. */
const CORD_POINTS = 28;
const CORD_SEGMENTS = 56;
const CORD_SIDES = 5;

/** A cord that lies on the skin all the way round the neck: high at the nape, low at the throat. The first point is at the throat. */
function drapedCord(template: BodyTemplate, base: number, radius: number): CordPoint[] {
  const { geometry, joints } = template;
  const [throat, nape] = [base - radius * 0.5, base + radius * 0.65];
  const from = new THREE.Vector3();
  const direction = new THREE.Vector3();
  // Halfway between the throat and the nape, so that the points are spread evenly round the neck.
  const inside = jointNamed(joints, 'neck_01').position.z;
  const reach = (y: number, way: number) => inside + way * surfaceHit(geometry, from.set(0, y, inside), direction.set(0, 0, way), radius * 1.5, true).distance;
  const centreZ = (reach(throat, 1) + reach(nape, -1)) / 2;
  return Array.from({ length: CORD_POINTS }, (_, i) => {
    const angle = (i / CORD_POINTS) * Math.PI * 2; // 0 is the front
    const rise = ((1 - Math.cos(angle)) / 2) ** 0.55;
    from.set(0, THREE.MathUtils.lerp(throat, nape, rise), centreZ);
    direction.set(Math.sin(angle), 0, Math.cos(angle));
    const { distance, corners } = surfaceHit(geometry, from, direction, radius * 2, true);
    const skin = from.clone().addScaledVector(direction, distance);
    const shares: BoneShares = corners ? sharesAt(geometry, corners, skin) : new Map([[joints.findIndex((joint) => joint.name === 'neck_01'), 1]]);
    return { at: skin.addScaledVector(direction, radius * 0.04), shares };
  });
}

/** A stone on a cord round the neck. Both move with the skin they lie on, so the cord stays outside it when the head turns. */
function pendantGeometry(garment: GarmentDef, stone: string, template: BodyTemplate): THREE.BufferGeometry {
  const { metrics, joints } = template;
  const radius = (garment.fitProfile.scales.height ?? 0) * metrics.height;
  const cord = drapedCord(template, jointNamed(joints, garment.fitProfile.anchors[0]).position.y + radius * 1.27, radius);
  const curve = new THREE.CatmullRomCurve3(cord.map(({ at }) => at), true);
  const rings = Array.from({ length: CORD_SEGMENTS + 1 }, (_, i) => {
    const along = curve.getUtoTmapping(i / CORD_SEGMENTS) * CORD_POINTS;
    const before = Math.floor(along);
    return mixShares([[cord[before % CORD_POINTS].shares, 1 - (along - before)], [cord[(before + 1) % CORD_POINTS].shares, along - before]]);
  });
  const [{ at: throat, shares }] = cord;
  const loop = followSkin(new THREE.TubeGeometry(curve, CORD_SEGMENTS, radius * 0.045, CORD_SIDES, true), (vertex) => rings[Math.floor(vertex / (CORD_SIDES + 1))]);
  const jewel = followSkin(new THREE.DodecahedronGeometry(radius * 0.23, 0).scale(1, 1.25, 0.6).translate(throat.x, throat.y - radius * 0.2, throat.z + radius * 0.1), () => shares);
  const geometry = merge([tint(loop, garment.color), tint(jewel, stone)]);
  geometry.boundingSphere = bodySphere(metrics);
  return geometry;
}

/** Half the width of a sole along its length, heel to toe, as shares of its length. */
const SOLE: ReadonlyArray<readonly [along: number, inner: number, outer: number]> = [[-0.5, 0.05, 0.05], [-0.47, 0.115, 0.115], [-0.36, 0.15, 0.15], [-0.1, 0.13, 0.165], [0.14, 0.175, 0.2], [0.3, 0.19, 0.18], [0.42, 0.165, 0.12], [0.49, 0.1, 0.05]];

/** A sole in the shape of a foot, and a cord from between the toes to both sides of the heel. +Z is the toes, `inner` the side of the big toe. */
function soleGeometry(color: string, length: number, inner: number, overFoot: (across: number, along: number) => number): THREE.BufferGeometry {
  const outline = new THREE.Shape([...SOLE.map(([along, big]) => new THREE.Vector2(inner * big, along)), ...[...SOLE].reverse().map(([along, , small]) => new THREE.Vector2(-inner * small, along))].map((point) => point.multiplyScalar(length)));
  const thick = length * 0.05;
  const sole = new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: false, curveSegments: 1 }).rotateX(Math.PI / 2).translate(0, thick / 2, 0);
  const toes = new THREE.Vector2(inner * 0.06, 0.27);
  const cord = [-1, 1].map((side) => {
    const heel = new THREE.Vector2(side * 0.15, -0.2);
    const points = Array.from({ length: 7 }, (_, i) => {
      const at = toes.clone().lerp(heel, i / 6).add(new THREE.Vector2(side * 0.03 * Math.sin((i / 6) * Math.PI), 0)).multiplyScalar(length);
      const over = overFoot(at.x, at.y);
      return new THREE.Vector3(at.x, i === 6 ? thick / 2 : over + length * 0.006, at.y);
    });
    return tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, length * 0.016, 5), color, 0.8);
  });
  return merge([tint(sole, color), ...cord]);
}

function buildSoles(garment: GarmentDef, template: BodyTemplate, find: BoneLookup): THREE.Object3D[] {
  const length = (garment.fitProfile.scales.height ?? 0) * template.metrics.height;
  const made: THREE.Object3D[] = [];
  for (const name of garment.fitProfile.anchors) {
    const foot = find(name);
    if (!foot) continue;
    const at = jointNamed(template.joints, name).position;
    // Along the foot, which may point outward in the bind pose.
    const along = jointNamed(template.joints, `ball${name.slice(-2)}`).position.clone().sub(at).setY(0).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), along);
    const middle = new THREE.Vector3(at.x, length * 0.025, at.z).addScaledVector(along, length * 0.315);
    const geometry = sharedGeometry(template, `${garment.id}|${name}`, () => {
      const down = new THREE.Vector3(0, -1, 0);
      const high = length * 0.6;
      const overFoot = (x: number, z: number): number => {
        const from = new THREE.Vector3(x, 0, z).applyQuaternion(turn).add(middle).setY(high);
        return Math.max(0, high - surfaceDistance(template.geometry, from, down, high) - middle.y);
      };
      // The big toe is on the side of the other foot.
      return soleGeometry(garment.color, length, -Math.sign(at.x), overFoot);
    });
    const sole = new THREE.Mesh(geometry, fabrics?.plaited ?? TRIM_MATERIAL);
    attachToBone(foot, sole, middle, turn);
    made.push(sole);
  }
  return made;
}

/* ------------------------------ Dressing --------------------------- */

/** Anything with a body template and the shared bone names can wear the wardrobe. */
export interface Wearer {
  template: BodyTemplate;
  find: BoneLookup;
  hairStyle: HairStyle;
  /** Skins a bind-pose geometry to the wearer's skeleton. */
  addSkinned(geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean): THREE.SkinnedMesh;
}

/** Builds one garment on a wearer standing in the bind pose at the origin. */
export function dressIn(garment: GarmentDef, { template, find, hairStyle, addSkinned }: Wearer): THREE.Object3D[] {
  const shape = garment.shape;
  if (shape.kind === 'rings') return buildRings(garment, shape, template, find, hairStyle);
  if (shape.kind === 'pendant') return [addSkinned(sharedGeometry(template, garment.id, () => pendantGeometry(garment, shape.stone, template)), TRIM_MATERIAL, false)];
  if (shape.kind === 'soles') return buildSoles(garment, template, find);
  const geometry = sharedGeometry(template, garment.id, () => (shape.kind === 'shell' ? shellGeometry(garment, shape.bands, template) : skirtGeometry(garment, shape, template)));
  // A shell lies on the skin, so the body's own shadow already covers it. A skirt stands away from it.
  const mesh = addSkinned(geometry, garmentMaterial(garment), shape.kind === 'skirt');
  if (shape.kind === 'skirt') mesh.userData.hangs = (astride: boolean) => (astride ? sharedGeometry(template, `${garment.id}|astride`, () => skirtGeometry(garment, shape, template, true)) : geometry);
  return [mesh];
}

/* ------------------------------ Skeleton --------------------------- */

/** Moves a cloned rig's joints to the template's bind pose and returns the skeleton to skin to. */
function fitSkeleton(bones: THREE.Bone[], template: BodyTemplate): THREE.Skeleton {
  bones.forEach((bone, index) => {
    const joint = template.joints[index];
    const parent = bone.parent;
    if (!parent) return;
    parent.updateWorldMatrix(true, false);
    bone.position.copy(parent.worldToLocal(joint.position.clone()));
    bone.updateMatrix();
    bone.updateMatrixWorld(true);
  });
  return new THREE.Skeleton(bones);
}

/**
 * Adds `anchor_face`, the bone that face pieces will hang from. It sits on the front of the face
 * at eye height. In the bind pose it is square to the world: +Z out of the face, +Y up, +X to
 * the character's left. Nothing is attached to it yet.
 */
function addFaceAnchor(head: THREE.Object3D, template: BodyTemplate): THREE.Bone {
  const anchor = new THREE.Bone();
  anchor.name = 'anchor_face';
  attachToBone(head, anchor, template.face);
  return anchor;
}

/* ----------------------------- Animation --------------------------- */

const resizedClips = new Map<string, THREE.AnimationClip>();

/** Clips only move the hips; every other track is a rotation. So a taller body needs just that one track scaled. */
function clipForHeight(clip: THREE.AnimationClip, ratio: number): THREE.AnimationClip {
  if (Math.abs(ratio - 1) < 1e-4) return clip;
  const key = `${clip.uuid}|${ratio.toFixed(3)}`;
  let resized = resizedClips.get(key);
  if (!resized) {
    resized = clip.clone();
    resized.tracks.filter((track) => track.name.endsWith('.position')).forEach((track) => {
      track.values = track.values.map((value) => value * ratio);
    });
    resizedClips.set(key, resized);
  }
  return resized;
}

/** How far the fists of the standing clip open. */
const HALF_OPEN = 0.7;
const looseClips = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/** The standing clip was made for a fight, with closed fists. This is the same with the fingers half open. */
function looseHands(clip: THREE.AnimationClip, bones: readonly THREE.Bone[]): THREE.AnimationClip {
  let loose = looseClips.get(clip);
  if (loose) return loose;
  loose = clip.clone();
  const q = new THREE.Quaternion();
  for (const track of loose.tracks) {
    const open = /^(thumb|index|middle|ring|pinky)_.*quaternion$/.test(track.name) && bones.find((bone) => `${bone.name}.quaternion` === track.name)?.quaternion;
    if (!open) continue;
    track.values = track.values.slice();
    for (let i = 0; i < track.values.length; i += 4) q.fromArray(track.values, i).slerp(open, HALF_OPEN).toArray(track.values, i);
  }
  looseClips.set(clip, loose);
  return loose;
}

class Animator {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimKey, THREE.AnimationAction>();
  private current: AnimKey | null = null;

  constructor(root: THREE.Object3D, private readonly clips: Map<string, THREE.AnimationClip>, private readonly heightRatio: number, private readonly bones: readonly THREE.Bone[], private readonly phase: number) {
    this.mixer = new THREE.AnimationMixer(root);
  }

  private action(key: AnimKey): THREE.AnimationAction | null {
    let action = this.actions.get(key);
    if (action) return action;
    const def = ANIMATIONS[key];
    const clip = this.clips.get(def.clip);
    if (!clip) return null;
    action = this.mixer.clipAction(clipForHeight(key === 'idle' ? looseHands(clip, this.bones) : clip, this.heightRatio));
    if (def.once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    this.actions.set(key, action);
    return action;
  }

  /** How much longer a step has to be than the clip's, for the speed that was asked for. */
  stride = 1;

  /** Crossfades to a state. `speed` is the body's ground speed, for matching steps to it. `strides`: the caller sees to the length of a step. */
  set(key: AnimKey, speed = 0, strides = false, size = 1): void {
    const next = this.action(key);
    if (!next) return;
    const { pace, quicker } = ANIMATIONS[key];
    // On foot, a smaller body takes shorter steps.
    const ratio = pace ? Math.abs(speed) / (quicker === undefined ? pace : pace * size) : 1;
    const longer = strides && pace && quicker !== undefined ? THREE.MathUtils.clamp(ratio ** (1 - quicker), 0.4, 1.6) : 1;
    this.stride = longer;
    next.timeScale = pace ? THREE.MathUtils.clamp(ratio / longer, 0.55, 1.7) * (speed < 0 ? -1 : 1) : 1;
    if (key === this.current) return;
    const fade = ANIMATIONS[key].fade ?? DEFAULT_FADE;
    const previous = this.current ? this.actions.get(this.current) : null;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    // People who stand about do not all breathe as one.
    if (key === 'idle') next.time = this.phase * next.getClip().duration;
    previous?.fadeOut(fade);
    this.current = key;
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }

  /** How far through its stroke a swimmer is, 0 to 1, or null when they are not swimming. */
  get stroke(): number | null {
    const action = this.current === 'swim' ? this.actions.get('swim') : undefined;
    return action ? action.time / action.getClip().duration : null;
  }
}

/* -------------------------------- Body ----------------------------- */

const GREY_HAIR = new THREE.Color('#a39e94');

/** The person themself, without clothes on top: near and far meshes, face, colours and hair. */
class Person {
  private readonly look;
  private readonly features: Features;
  private readonly body: { near: THREE.SkinnedMesh; far: THREE.SkinnedMesh };
  private hair: { near: THREE.SkinnedMesh; far: THREE.SkinnedMesh } | null = null;
  private style: HairStyle | null = null;
  private flow: HairFlow | null = null;
  private near = true;

  constructor(id: string, asset: BodyAsset, hairMap: THREE.Texture, face: THREE.Texture | null, private readonly template: BodyTemplate, private readonly addSkinned: Wearer['addSkinned']) {
    this.features = featuresOf(id);
    this.look = createBodyLook(this.features.old >= OLD_SKIN ? asset.old : asset.young, hairMap, face);
    this.look.flowing.nature.value.x = this.features.wave;
    this.body = { near: addSkinned(template.geometry, this.look.body, true), far: addSkinned(template.crowd, this.look.body, true) };
    this.shapeFace(this.body.near);
    this.setNear(true);
  }

  private shapeFace(mesh: THREE.SkinnedMesh): void {
    mesh.geometry.morphAttributes.position?.forEach((face, i) => {
      if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = this.features[face.name as keyof Features] ?? 0;
    });
  }

  /** Moves the lids and mouth. Both meshes, because the lashes are with the hair. The crowd version has no moving face. */
  express(expression: Expression): void {
    this.look.setLids(expression.blink);
    for (const mesh of [this.body.near, this.hair?.near]) {
      mesh?.geometry.morphAttributes.position?.forEach((face, i) => {
        const amount = face.name === 'blinkHalf' ? halfWay(expression.blink) : expression[face.name as keyof Expression];
        if (mesh.morphTargetInfluences && amount !== undefined) mesh.morphTargetInfluences[i] = amount;
      });
    }
  }

  gaze(gaze: Gaze, pupil?: number): void {
    this.look.setGaze(gaze, pupil);
  }

  /** `anchor` is the place of the face in the world. */
  setFace(anchor: THREE.Matrix4): void {
    this.look.setFace(anchor, this.template.lids);
  }

  /** Lets long hair swing and settle. */
  flowHair(dt: number, water: number, floor?: number): void {
    this.flow?.update(dt, water, floor);
  }

  dress(appearance: AppearanceRecord, brief: string | null, band: string | null): void {
    if (appearance.hairStyle !== this.style) {
      this.hair?.near.removeFromParent();
      this.hair?.far.removeFromParent();
      const { near, far } = strandsFor(this.template, appearance.hairStyle);
      // Hair is cut-out cards. The head under it already casts the shadow.
      this.hair = { near: this.addSkinned(near, this.look.hair, false), far: this.addSkinned(far, this.look.hair, false) };
      this.shapeFace(this.hair.near);
      const guides = near.userData.guides as Guides | undefined;
      this.flow = guides ? new HairFlow(this.hair.near, guides, heldBy(this.template), this.look.flowing) : null;
      this.style = appearance.hairStyle;
      this.setNear(this.near);
    }
    this.look.setColours({ skin: appearance.skin, hair: new THREE.Color(appearance.hair).lerp(GREY_HAIR, this.features.grey), grey: this.features.grey, brief, band });
  }

  setNear(near: boolean): void {
    if (near !== this.near) this.flow?.drop();
    this.near = near;
    for (const pair of [this.body, this.hair]) {
      if (!pair) continue;
      pair.near.visible = near;
      pair.far.visible = !near;
    }
  }

  dispose(): void {
    this.look.dispose();
  }
}

/* ------------------------------ Factory ---------------------------- */

export interface CharacterOptions {
  /** Agent id. The face (data/features.ts) and body traits (skin, hair, scale) are looked up from it. */
  id: string;
  appearance: AppearanceRecord;
  /** Body proportions. Defaults to the body's set in data/bodies.ts. */
  metrics?: BodyMetrics;
}

export interface Character {
  root: THREE.Group;
  variant: Variant;
  /** The head bone, for speech bubbles and camera framing. */
  head: THREE.Object3D;
  /** `anchor_face`: a bone on the front of the face for face pieces to hang from. */
  faceAnchor: THREE.Bone;
  /** Where the face is in the world right now, at eye height. */
  readonly face: THREE.Vector3;
  metrics: BodyMetrics;
  /** How far up this body the water comes when it swims, in metres above its own feet at scale 1. */
  floatLine: number;
  /** How far through a swimming stroke they are, 0 to 1, or null when they are not swimming. */
  readonly stroke: number | null;
  /** Garment meshes currently shown, by layer. */
  garments: Map<LayerId, THREE.Object3D[]>;
  /** `speed` is over the ground. With `strides`, view/footing.ts makes steps `stride` times as long as the clip's. */
  setAnim(key: AnimKey, speed?: number, strides?: boolean): void;
  readonly stride: number;
  update(dt: number): void;
  /** Rebuilds garments to match an appearance record. */
  applyAppearance(appearance: AppearanceRecord): void;
  /** Full detail up close, the crowd version from afar. */
  setNear(near: boolean): void;
  /** Moves the eyelids and mouth. Shows only in full detail. */
  express(expression: Expression): void;
  /** Turns the eyes. `pupil` is the share of the iris it takes up. */
  gaze(gaze: Gaze, pupil?: number): void;
  /** Moves long hair on by this many seconds, once the body has its pose. `water` is how high the river stands, and `floor` what they stand or lie on. */
  flowHair(dt: number, water: number, floor?: number): void;
  /** Lets a skirt swing and settle. Call once the body has its pose. */
  swingSkirt(dt: number): void;
  /** How far each panel of the skirt is off its place, in metres. For tests. */
  readonly hem: readonly number[];
  /** Draws a skirt in round the thighs of someone who sits astride, or lets it hang again. */
  gather(astride: boolean): void;
  /** Poses for staged scenes, on top of the animation. */
  poser: Holder;
  dispose(): void;
}

/** Builds a character. Every person in the world comes from here. */
export function createCharacter(variant: Variant, opts: CharacterOptions): Character {
  if (!assets) throw new Error('initCharacterFactory must be called before createCharacter');
  const base = assets.bodies[variant];
  const metrics = opts.metrics ?? BODIES[variant].metrics;
  const template = templateFor(variant, metrics);
  const root = new THREE.Group();
  const rig = SkeletonUtils.clone(base.scene);
  root.add(rig);
  const originals = skinnedMeshes(rig);
  const bindMatrix = originals[0].bindMatrix.clone();
  const holder = originals[0].parent ?? rig;
  originals.forEach((mesh) => mesh.removeFromParent());
  const skeleton = fitSkeleton(originals[0].skeleton.bones, template);

  const addSkinned = (geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean): THREE.SkinnedMesh => {
    const mesh = ownShadow(new THREE.SkinnedMesh(geometry, material));
    mesh.bind(skeleton, bindMatrix);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    holder.add(mesh);
    return mesh;
  };
  const person = new Person(opts.id, base, assets.hair, assets.faces[opts.id] ?? null, template, addSkinned);

  const find = (name: string) => skeleton.bones.find((bone) => bone.name === name);
  const head = find('Head') ?? rig;
  const faceAnchor = addFaceAnchor(head, template);
  person.setFace(faceAnchor.matrixWorld);
  const garments = new Map<LayerId, THREE.Object3D[]>();
  let swing: SkirtSwing | null = null;

  const dress = (appearance: AppearanceRecord): void => {
    garments.forEach((meshes) => meshes.forEach((mesh) => mesh.removeFromParent()));
    garments.clear();
    const resolved = resolveAppearance(opts.id, { layers: appearance.layers, nudity: appearance.nudity });
    const trinkets: THREE.Object3D[] = [];
    for (const garment of resolved.pieces) {
      const made = dressIn(garment, { template, find, hairStyle: appearance.hairStyle, addSkinned });
      garments.set(garment.layer, made);
      if (['rings', 'pendant', 'soles'].includes(garment.shape.kind)) trinkets.push(...made);
    }
    // The river leaves these out of its picture of people farther off (mirror.ts).
    root.userData.trinkets = trinkets;
    swing?.dispose();
    swing = null;
    for (const piece of garments.get('legs') ?? []) {
      const mesh = piece as THREE.SkinnedMesh;
      if (!mesh.userData.hangs) continue;
      swing = new SkirtSwing(root, skeleton, mesh.geometry.userData.hem as Hem, resolved.pieces.some((garment) => garment.shape.kind === 'skirt' && garment.fabric === 'fibre'));
      mesh.bind(swing.skeleton, bindMatrix);
    }
    // Under a skirt it is as dark as the inside of the skirt, so it does not catch the eye.
    const skirt = resolved.pieces.find((piece) => piece.shape.kind === 'skirt');
    const shaded = skirt ? `#${new THREE.Color(skirt.color).multiplyScalar(0.3).getHexString()}` : null;
    // A close-fitting garment lends its colour to the underlayer beneath it, so the two read as one piece.
    const fitted = (layer: LayerId) => resolved.pieces.find((piece) => piece.layer === layer && piece.shape.kind === 'shell')?.color ?? null;
    person.dress(appearance, fitted('legs') ?? shaded, fitted('torso'));
  };

  const applyAppearance = (appearance: AppearanceRecord): void => {
    // Pieces are placed against the bind pose at the origin, so stand there while dressing, then go back.
    const { parent } = root;
    build?.takeOff();
    const place = { position: root.position.clone(), rotation: root.rotation.clone() };
    root.removeFromParent();
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.setScalar(1);
    skeleton.pose();
    root.updateMatrixWorld(true);
    dress(appearance);
    build?.putOn([...garments.values()].flat());
    root.position.copy(place.position);
    root.rotation.copy(place.rotation);
    root.scale.setScalar(appearance.scale);
    parent?.add(root);
  };
  // Stands at the origin in the bind pose here, which is what the poser needs to see.
  root.updateMatrixWorld(true);
  const poser = new Holder(root, skeleton.bones, faceAnchor);
  // Proportions asked for by number are given exactly.
  const build = opts.metrics ? null : new Build(skeleton, template.joints, stretchOf(featuresOf(opts.id)));
  applyAppearance(opts.appearance);

  const animator = new Animator(rig, base.clips, template.heightRatio, skeleton.bones, hash(seedOf(opts.id), 4));
  animator.set('idle');
  return {
    root,
    variant,
    head,
    faceAnchor,
    get face() {
      return faceAnchor.getWorldPosition(new THREE.Vector3());
    },
    metrics,
    floatLine: jointNamed(template.joints, 'pelvis').position.y * FLOAT_LINE,
    get stroke() {
      return animator.stroke;
    },
    garments,
    setAnim: (key, speed = 0, strides) => animator.set(key, speed, strides, root.scale.x),
    get stride() {
      return animator.stride;
    },
    update: (dt) => {
      poser.release();
      animator.update(dt);
    },
    applyAppearance,
    setNear: (near) => {
      person.setNear(near);
      if (!near) swing?.drop();
    },
    swingSkirt: (dt) => swing?.update(dt),
    get hem() {
      return swing?.offs ?? [];
    },
    express: (expression) => person.express(expression),
    gaze: (gaze, pupil) => person.gaze(gaze, pupil),
    flowHair: (dt, water, floor) => person.flowHair(dt, water, floor),
    gather(astride) {
      for (const piece of garments.get('legs') ?? []) {
        if (piece.userData.hangs) (piece as THREE.Mesh).geometry = piece.userData.hangs(astride);
      }
    },
    poser,
    dispose: () => {
      root.removeFromParent();
      swing?.dispose();
      person.dispose();
    },
  };
}
