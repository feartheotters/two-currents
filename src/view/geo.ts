/* ================================================================== */
/*  Small geometry helpers for the procedural buildings, props and     */
/*  plants, and Batch, which gathers parts into one mesh per material. */
/* ================================================================== */

import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { chance } from '../sim/math';
import { forMany, ownShadow } from './thrift';

export type Rgb = readonly [number, number, number];

/** Accumulates a custom surface: positions, UVs, vertex colours and triangles. */
export class Surface3 {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private readonly normals: number[] = [];

  /** `normal` is optional. Give it for every vertex or for none; without it the normals come from the triangles. */
  vertex(x: number, y: number, z: number, u: number, v: number, shade: number | Rgb = 1, normal?: THREE.Vector3): number {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    if (typeof shade === 'number') this.colors.push(shade, shade, shade);
    else this.colors.push(...shade);
    if (normal) this.normals.push(normal.x, normal.y, normal.z);
    return this.positions.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    if (this.normals.length === this.positions.length) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    else geometry.computeVertexNormals();
    return geometry;
  }
}

/** Paints a whole geometry one vertex colour, optionally shaded darker toward its base. */
export function tint(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, baseShade = 1): THREE.BufferGeometry {
  const base = new THREE.Color(color);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  const height = Math.max(1e-4, box.max.y - box.min.y);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const shade = baseShade + (1 - baseShade) * ((position.getY(i) - box.min.y) / height);
    colors[i * 3] = base.r * shade;
    colors[i * 3 + 1] = base.g * shade;
    colors[i * 3 + 2] = base.b * shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Merges geometries after making their attribute sets match. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    if (!geometry.attributes.color) tint(geometry, '#ffffff');
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    return geometry;
  });
  // Parts keep their own normals, so rounded shapes stay smooth-shaded.
  return BufferGeometryUtils.mergeGeometries(prepared, false);
}

/** A cylinder between two points. */
export function pole(from: THREE.Vector3, to: THREE.Vector3, radius: number, sides = 6, taper = 1): THREE.BufferGeometry {
  const length = from.distanceTo(to);
  const geometry = new THREE.CylinderGeometry(radius * taper, radius, length, sides, 1);
  geometry.translate(0, length / 2, 0);
  const direction = to.clone().sub(from).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
  geometry.translate(from.x, from.y, from.z);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * Math.max(1, length / 1.5));
  return geometry;
}

export function v3(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

export function rgb(color: THREE.ColorRepresentation, shade = 1): Rgb {
  const c = new THREE.Color(color);
  return [c.r * shade, c.g * shade, c.b * shade];
}

/* ------------------------------ Round wood ------------------------- */

export interface LogShape {
  sides?: number;
  /** Radius at the far end, as a share of `radius`. */
  taper?: number;
  /** How far the middle wanders off the straight line, in metres. */
  bend?: number;
  seed?: number;
  color?: THREE.ColorRepresentation;
  /** Brightness at the near end, for a foot that stands in shade or damp. */
  foot?: number;
  /** Colour of the cut ends. Leave out for ends nobody sees. */
  ends?: THREE.ColorRepresentation;
  /** Metres of wood one texture tile covers. */
  tile?: number;
}

/** A tube through points: rope, rails, rafters and anything bent. */
export function tube(points: THREE.Vector3[], radius: number, shape: LogShape = {}): THREE.BufferGeometry {
  const { sides = 6, taper = 1, seed = 0, color = '#ffffff', foot = 1, ends, tile = 1.2 } = shape;
  const surface = new Surface3();
  const [r, g, b] = rgb(color);
  const last = points.length - 1;
  const around = Math.max(0.5, Math.round(((Math.PI * 2 * radius) / tile) * 2) / 2);
  const u0 = chance(seed + 0.5);
  let along = chance(seed + 1.5);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const normal = new THREE.Vector3();
  // One fixed reference keeps the tube from twisting between points.
  tangent.copy(points[last]).sub(points[0]).normalize();
  const reference = Math.abs(tangent.y) > 0.8 ? v3(1, 0, 0) : v3(0, 1, 0);
  const rims: number[][] = [];
  for (let i = 0; i <= last; i += 1) {
    tangent.copy(points[Math.min(last, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
    side.crossVectors(reference, tangent).normalize();
    up.crossVectors(tangent, side);
    if (i > 0) along += points[i].distanceTo(points[i - 1]) / tile;
    const t = i / last;
    const swell = 1 + 0.07 * Math.sin(seed * 5.1 + i * 2.3);
    const shade = foot + (1 - foot) * Math.min(1, t * 2.2);
    const rim: number[] = [];
    for (let j = 0; j <= sides; j += 1) {
      const angle = (j / sides) * Math.PI * 2;
      const lump = 1 + 0.06 * Math.sin((j % sides) * 2.4 + seed * 3.3);
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      const reach = radius * (1 + (taper - 1) * t) * swell * lump;
      rim.push(surface.vertex(points[i].x + normal.x * reach, points[i].y + normal.y * reach, points[i].z + normal.z * reach, u0 + (j / sides) * around, along, [r * shade, g * shade, b * shade], normal));
    }
    rims.push(rim);
  }
  for (let i = 0; i < last; i += 1) for (let j = 0; j < sides; j += 1) surface.quad(rims[i][j], rims[i][j + 1], rims[i + 1][j + 1], rims[i + 1][j]);
  if (ends) {
    const cut = rgb(ends);
    for (const end of [0, last]) {
      normal.copy(points[end]).sub(points[end === 0 ? 1 : last - 1]).normalize();
      const centre = surface.vertex(points[end].x, points[end].y, points[end].z, u0, 0.5, cut, normal);
      const at = rims[end].map((index, j) => surface.vertex(surface.positions[index * 3], surface.positions[index * 3 + 1], surface.positions[index * 3 + 2], u0 + Math.cos((j / sides) * 6.28) * 0.06, 0.5 + Math.sin((j / sides) * 6.28) * 0.06, cut, normal));
      for (let j = 0; j < sides; j += 1) {
        if (end === 0) surface.indices.push(centre, at[j + 1], at[j]);
        else surface.indices.push(centre, at[j], at[j + 1]);
      }
    }
  }
  return surface.build();
}

/** A length of round wood between two points, a little crooked if asked. */
export function log(from: THREE.Vector3, to: THREE.Vector3, radius: number, shape: LogShape = {}): THREE.BufferGeometry {
  const { bend = 0, seed = 0 } = shape;
  if (bend === 0) return tube([from, to], radius, shape);
  const turn = seed * 2.4;
  const steps = 4;
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const off = Math.sin(t * Math.PI) * bend + Math.sin(t * Math.PI * 2 + seed) * bend * 0.35 * Math.sin(t * Math.PI);
    const point = from.clone().lerp(to, t);
    const across = Math.abs(to.y - from.y) > Math.hypot(to.x - from.x, to.z - from.z) ? v3(Math.cos(turn), 0, Math.sin(turn)) : v3(0, Math.cos(turn), 0);
    return point.addScaledVector(across, off);
  });
  return tube(points, radius, shape);
}

/** A few turns of cord round a pole at a joint. `axis` is the way the pole runs. */
export function lashing(at: THREE.Vector3, axis: THREE.Vector3, radius: number, length = 0.12): THREE.BufferGeometry {
  const turns = Math.min(6, Math.max(2, Math.round(length / 0.03)));
  const sides = 7;
  const surface = new Surface3();
  const run = axis.clone().normalize();
  const side = new THREE.Vector3().crossVectors(Math.abs(run.y) > 0.8 ? v3(1, 0, 0) : v3(0, 1, 0), run).normalize();
  const up = new THREE.Vector3().crossVectors(run, side);
  const normal = new THREE.Vector3();
  // Each turn is a low ridge with a dark groove beside it.
  for (let i = 0; i <= turns * 2; i += 1) {
    const crest = i % 2 === 1;
    const along = (i / (turns * 2) - 0.5) * length;
    const reach = radius * 1.08 + (crest ? 0.012 : 0);
    for (let j = 0; j <= sides; j += 1) {
      const angle = (j / sides) * Math.PI * 2;
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      const slant = (j / sides - 0.5) * 0.008;
      surface.vertex(at.x + run.x * (along + slant) + normal.x * reach, at.y + run.y * (along + slant) + normal.y * reach, at.z + run.z * (along + slant) + normal.z * reach, (j / sides) * Math.max(1, Math.round(radius * 40)), i * 0.25, crest ? 1 : 0.35, normal);
    }
  }
  for (let i = 0; i < turns * 2; i += 1) for (let j = 0; j < sides; j += 1) surface.quad(i * (sides + 1) + j, i * (sides + 1) + j + 1, (i + 1) * (sides + 1) + j + 1, (i + 1) * (sides + 1) + j);
  return surface.build();
}

/* ------------------------------ Turned shapes ---------------------- */

/** Spins a profile of [radius, height] pairs. `v` runs 0 to 1 along the profile by length. */
export function turned(profile: ReadonlyArray<readonly [number, number]>, sides: number): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), sides);
  const lengths = [0];
  for (let i = 1; i < profile.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setY(i, lengths[i % profile.length] / lengths[profile.length - 1]);
  return geometry;
}

/* --------------------------- Loose pieces -------------------------- */

/** Marks part of a pile as a thing that can be picked up by itself. See pieces.ts. */
export interface PieceTag {
  /** The item or tool it is, or what it is for. */
  thing: string;
  /** Parts with one number are one piece. */
  n: number;
  /** Which way its long side runs, from the end that is held. */
  axis?: THREE.Vector3;
  /** The world object whose pile it is in. Filled in when the pile is put in the world. */
  owner?: string;
  /** How the water has turned it since the world was built, if it floats. */
  turned?: THREE.Quaternion;
}

let pieceCount = 0;

export function pieceTag(thing: string, axis?: THREE.Vector3): PieceTag {
  pieceCount += 1;
  return { thing, n: pieceCount, ...(axis && { axis }) };
}

/** Makes these parts one loose piece. They can be of different materials. */
export function loose<T extends [THREE.BufferGeometry, ...THREE.BufferGeometry[]] | THREE.BufferGeometry[]>(thing: string, parts: T, axis?: THREE.Vector3): T {
  const tag = pieceTag(thing, axis);
  parts.forEach((part) => (part.userData.piece = tag));
  return parts;
}

/* ---------------------------- Things that float -------------------- */

/** Marks parts that rise and drift as one when the flood reaches them. See view/afloat.ts. Metres, in the world. */
export interface FloatTag {
  /** Height of what it stands on, and the depth of water over that at which it comes loose. */
  ground: number;
  start: number;
  /** How much of its height is under water while it floats. */
  draught: number;
  /** Where the water carries it, and how far round it turns on the way. */
  toX: number;
  toZ: number;
  yaw: number;
  /** Too heavy for a swimmer to push aside. */
  heavy?: boolean;
  /** A lid at the water line that keeps the river's surface out of a hollow thing, where the thing was built. */
  lid?: THREE.BufferGeometry;
  /** How it is turned now. */
  turned: THREE.Quaternion;
}

/* -------------------------------- Batch ---------------------------- */

/** Merges parts and keeps them indexed, so shared corners are stored once. */
export function mergeIndexed(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((part) => {
    if (!part.attributes.color) tint(part, '#ffffff');
    if (!part.attributes.uv) part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(part.attributes.position.count * 2), 2));
    if (!part.index) part.setIndex(Array.from({ length: part.attributes.position.count }, (_, i) => i));
    return part;
  });
  return BufferGeometryUtils.mergeGeometries(prepared, false);
}

/** Where the corners of one floating part are in a merged mesh. */
export interface FloatPart {
  tag: FloatTag;
  start: number;
  count: number;
}

/** Where the triangles of one loose piece are in a merged mesh. */
interface LoosePart {
  tag: PieceTag;
  start: number;
  count: number;
}

/** Collects parts by material, then turns them into one mesh each. Fewer meshes means fewer draw calls. */
export class Batch<K extends string> {
  private readonly parts = new Map<K, THREE.BufferGeometry[]>();
  private readonly whole = new Map<K, THREE.BufferGeometry>();
  private readonly shared = new Map<string, Map<K, THREE.BufferGeometry>>();

  add(material: K, ...geometry: THREE.BufferGeometry[]): this {
    const list = this.parts.get(material);
    if (list) list.push(...geometry);
    else this.parts.set(material, geometry);
    return this;
  }

  /** Copies everything from another batch, moved by `matrix`. `owner` is the world object that its loose pieces belong to, `whole` makes all of it one piece, and `floats` says which parts the water can lift. */
  place(other: Batch<K>, matrix: THREE.Matrix4, owner?: string, whole?: PieceTag, floats?: (material: K, index: number) => FloatTag | null): this {
    other.parts.forEach((list, material) => this.add(material, ...list.map((geometry, index) => {
      const copy = geometry.clone().applyMatrix4(matrix);
      const tag = whole ?? (geometry.userData.piece as PieceTag | undefined);
      copy.userData = tag ? { piece: { ...tag, axis: tag.axis?.clone().transformDirection(matrix), owner: owner ?? tag.owner } } : {};
      const float = floats?.(material, index);
      if (float) {
        copy.userData.float = float;
        if (copy.userData.piece) copy.userData.piece.turned = float.turned;
      }
      return copy;
    })));
    return this;
  }

  /** Makes everything of one material out of another, which is one draw less. For things too far off to tell. */
  recast(from: K, to: K): this {
    const list = this.parts.get(from) ?? [];
    this.parts.delete(from);
    return list.length > 0 ? this.add(to, ...list) : this;
  }

  /** The materials used so far. */
  stuff(): K[] {
    return [...this.parts.keys()];
  }

  /** One material's parts as a single geometry. Built once, so copies of a house share it. */
  merged(material: K): THREE.BufferGeometry {
    const known = this.whole.get(material);
    if (known) return known;
    const parts = this.parts.get(material) ?? [];
    const geometry = mergeIndexed(parts);
    // Where each loose piece's triangles ended up.
    let start = 0;
    let first = 0;
    const pieces: LoosePart[] = [];
    const floats: FloatPart[] = [];
    for (const part of parts) {
      const count = part.index?.count ?? part.attributes.position.count;
      if (part.userData.piece) pieces.push({ tag: part.userData.piece as PieceTag, start, count });
      start += count;
      const corners = part.attributes.position.count;
      if (part.userData.float) floats.push({ tag: part.userData.float as FloatTag, start: first, count: corners });
      first += corners;
    }
    if (pieces.length > 0) geometry.userData.pieces = pieces;
    if (floats.length > 0) geometry.userData.floats = floats;
    this.whole.set(material, geometry);
    return geometry;
  }

  /** How many corners of triangles these materials' parts come to. */
  private trianglesOf(stuff: K[]): number {
    return stuff.reduce((sum, material) => sum + (this.merged(material).index?.count ?? 0), 0);
  }

  /** These materials' geometries as stretches of one buffer. Built once for each choice of materials. */
  private joined(stuff: K[]): Map<K, THREE.BufferGeometry> {
    const key = stuff.join();
    const known = this.shared.get(key);
    if (known) return known;
    const all = mergeIndexed(stuff.map((material) => this.merged(material)));
    const made = new Map<K, THREE.BufferGeometry>();
    let start = 0;
    let first = 0;
    for (const material of stuff) {
      const { index, userData, attributes } = this.merged(material);
      const count = index?.count ?? 0;
      const from = start;
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(all.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(all.index);
      geometry.setDrawRange(start, count);
      // Round its own stretch, not the whole buffer, or it would be drawn when only its neighbours are in view.
      const own = this.merged(material);
      if (!own.boundingSphere) own.computeBoundingSphere();
      geometry.boundingSphere = own.boundingSphere?.clone() ?? null;
      if (userData.pieces) geometry.userData.pieces = (userData.pieces as LoosePart[]).map((piece) => ({ ...piece, start: piece.start + from }));
      const corner = first;
      if (userData.floats) geometry.userData.floats = (userData.floats as FloatPart[]).map((part) => ({ ...part, start: part.start + corner }));
      first += attributes.position.count;
      made.set(material, geometry);
      start += count;
    }
    this.shared.set(key, made);
    return made;
  }

  /**
   * One mesh per material, named after it. A shadow has no material, so everything that casts one shares a buffer, and a
   * single mesh draws the shadow of them all. `along` are materials that throw none but go into that buffer too.
   */
  build(materials: Record<K, THREE.Material>, casts: (material: K) => boolean = () => true, along: readonly K[] = []): THREE.Group {
    const group = new THREE.Group();
    // Cut-outs need their own picture in the shadow pass too.
    const plain = this.stuff().filter((material) => casts(material) && !(materials[material] as THREE.MeshStandardMaterial).alphaMap);
    const beside = this.stuff().filter((material) => along.includes(material) && !plain.includes(material));
    const joined = plain.length + beside.length > 1 ? this.joined([...plain, ...beside]) : null;
    // What throws a shadow comes first in the buffer.
    const solid = beside.length > 0 ? this.trianglesOf(plain) : Infinity;
    // Thin things are open at the back, and only a two-sided material draws both sides.
    const caster = plain.find((material) => materials[material].side === THREE.DoubleSide) ?? plain[0];
    this.parts.forEach((_, material) => {
      const own = joined?.get(material);
      const mesh = new THREE.Mesh(own ?? this.merged(material), materials[material]);
      mesh.name = material;
      mesh.castShadow = own ? material === caster : casts(material);
      mesh.receiveShadow = true;
      if (own && material === caster) {
        const { start, count } = own.drawRange;
        mesh.onBeforeShadow = () => own.setDrawRange(0, solid);
        mesh.onAfterShadow = () => own.setDrawRange(start, count);
      }
      group.add(mesh);
    });
    return group;
  }

  /**
   * The same things from so far off that no grain shows: whatever shares a buffer in `build` as one mesh of one material,
   * each part in the colour its own stuff has on average. The shapes are the very same buffer, so what floats off or is
   * taken away is gone from here too.
   */
  distant(materials: Record<K, THREE.Material>, casts: (material: K) => boolean, along: readonly K[], tones: Partial<Record<K, THREE.Color>>, plain: THREE.Material): THREE.Group {
    const group = this.build(materials, casts, along);
    const joined = [...group.children].filter((child) => (child as THREE.Mesh).geometry.drawRange.count !== Infinity) as THREE.Mesh[];
    if (joined.length === 0) return group;
    const from = joined[0].geometry;
    const colors = from.attributes.color.clone();
    for (const { name, geometry } of joined) {
      const tone = tones[name as K];
      const { start, count } = geometry.drawRange;
      if (!tone) continue;
      for (const corner of new Set((from.index as THREE.BufferAttribute).array.subarray(start, start + count))) {
        colors.setXYZ(corner, from.attributes.color.getX(corner) * tone.r, from.attributes.color.getY(corner) * tone.g, from.attributes.color.getZ(corner) * tone.b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) geometry.setAttribute(name, from.attributes[name]);
    geometry.setAttribute('color', colors);
    geometry.setIndex(from.index);
    geometry.computeBoundingSphere();
    // Room for what the flood moves (afloat.ts).
    if (geometry.boundingSphere) geometry.boundingSphere.radius += 4;
    const mesh = new THREE.Mesh(geometry, plain);
    mesh.name = 'distant';
    mesh.castShadow = joined.some(({ castShadow }) => castShadow);
    mesh.receiveShadow = true;
    const solid = this.trianglesOf(joined.map(({ name }) => name as K).filter(casts));
    mesh.onBeforeShadow = () => geometry.setDrawRange(0, solid);
    mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
    group.remove(...joined);
    group.add(mesh);
    return group;
  }
}

/** Instance matrix from position, yaw and scale. */
export function placement(x: number, y: number, z: number, yaw = 0, scale = 1, tiltX = 0, tiltZ = 0): THREE.Matrix4 {
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, yaw, tiltZ, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), rotation, new THREE.Vector3(scale, scale, scale));
}

export function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[], shadows = true, vary = 0): THREE.InstancedMesh {
  const mesh = ownShadow(new THREE.InstancedMesh(geometry, forMany(material), matrices.length));
  const shade = new THREE.Color();
  matrices.forEach((matrix, index) => {
    mesh.setMatrixAt(index, matrix);
    // A little per-instance colour drift keeps a stand of trees from looking stamped.
    if (vary > 0) mesh.setColorAt(index, shade.setHSL(0.27 + Math.sin(index * 12.9898) * 0.03, 0.12, 1 - vary * (0.5 + 0.5 * Math.sin(index * 78.233))));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export { chance };
