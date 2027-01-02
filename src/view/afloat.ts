/* ================================================================== */
/*  Moves what the flood has lifted. Floating things stay part of the  */
/*  merged meshes they were built into, so they cost no draw calls:    */
/*  their corners are moved instead, and only while water carries them */
/*  and they are near enough to be drawn. How far each has come        */
/*  follows from the water level alone (sim/afloat.ts). The bobbing,   */
/*  and giving way to someone who walks into them, are only looks.     */
/* ================================================================== */

import * as THREE from 'three';
import { getFloating, loosened } from '../sim/afloat';
import type { DecorDef } from '../sim/decor';
import { clamp } from '../sim/math';
import type { GameState } from '../sim/types';
import { chance, type FloatPart, type FloatTag } from './geo';
import { lidGeometry } from './canoe';
import type { Stuff } from './materials';

/* ------------------------------- Kinds ----------------------------- */

const tagOf = (tag: Omit<FloatTag, 'turned'>): FloatTag => ({ ...tag, turned: new THREE.Quaternion() });

/** A log or stick that comes away by itself: where it stands, where it goes, and what carries it. */
export function floatTag(ground: number, start: number, draught: number, toX: number, toZ: number, yaw: number): FloatTag {
  return tagOf({ ground, start, draught, toX, toZ, yaw });
}

/** Says which parts of a household thing float, and how. Null for a thing that the flood never reaches, or that is too heavy. */
export function floatsOf({ kind, x, z, yaw, seed }: DecorDef, id: string): ((material: Stuff, index: number) => FloatTag | null) | undefined {
  const one = getFloating().get(id);
  if (!one) return undefined;
  const { ground, start, draught, toX, toZ } = one;
  /** Out from the middle of the thing: along it and across it. */
  const apart = (along: number, across: number): [number, number] => [toX + Math.cos(yaw) * along + Math.sin(yaw) * across, toZ - Math.sin(yaw) * along + Math.cos(yaw) * across];
  if (kind === 'firewood') {
    // Each log for itself, from the top of the stack down, into a loose raft. The stakes stay in the ground.
    return (material, i) => {
      if (material !== 'bark') return null;
      const [dx, dz] = apart((chance(seed + i * 3) - 0.5) * 1.1, (((i * 7) % 15) - 7) * 0.2);
      return floatTag(ground, start + i * 0.008, draught, dx, dz, (chance(seed + i * 5) - 0.5) * 0.3);
    };
  }
  if (kind === 'stock_canoe') {
    const lid = lidGeometry().rotateY(Math.PI / 2).translate(0, 0.2, 0).rotateY(yaw).translate(x, ground, z);
    const hull = tagOf({ ground, start, draught, toX, toZ, yaw: 0, heavy: true, lid });
    // The rollers come out from under it, and the chips spread over the water.
    return (material, i) => {
      if (material === 'bark') return floatTag(ground, start + 0.1, 0.13, ...apart((i - 1) * 0.5, (i % 2 ? 1 : -1) * (1.1 + i * 0.15)), 0.5 - i * 0.4);
      if (i === 0) return hull;
      return floatTag(ground, 0.02 + chance(seed + i) * 0.03, 0.004, ...apart((chance(seed + i * 3) - 0.5) * 1.6, (chance(seed + i * 5) - 0.5) * 1.6), chance(i) * 3);
    };
  }
  const whole = tagOf({ ground, start, draught, toX, toZ, yaw: (chance(seed + 3) - 0.5) * 1.6 });
  if (kind === 'fish_basket') whole.lid = new THREE.CircleGeometry(0.26, 14).rotateX(-Math.PI / 2).translate(x, ground + 0.2, z);
  // The mat goes, with the light things on it. The bowls stay where they stood.
  return (material) => (kind === 'trade_mat' && material === 'pottery' ? null : whole);
}

/* ------------------------------- Moving ---------------------------- */

interface Part {
  mesh: THREE.Mesh;
  start: number;
  /** Places and directions as they were built. */
  position: Float32Array;
  normal: Float32Array;
}

interface Body {
  tag: FloatTag;
  parts: Part[];
  /** Its middle, and the height of its underside, as it was built. In the world. */
  middle: THREE.Vector3;
  under: number;
  /** Half its width along x and z. */
  half: number;
  lid: THREE.Mesh | null;
  /** How far people have pushed it aside. */
  pushX: number;
  pushZ: number;
  moved: boolean;
}

/** Someone this near the middle of a floating thing pushes it, and it goes no further than this. */
const TOUCH = 0.42;
const PUSHED = 0.9;
/** The share of a push that is still there a second later. */
const LASTS = 0.93;
/** Beyond this from the eye, every third frame is enough. */
const CLOSE = 22;
/** Most that anything is ever moved, for the check on what is in view. */
const REACH = 4;

const rest = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const lift = new THREE.Vector3();
const turnBack = new THREE.Matrix4();

export class Floats {
  private readonly bodies = new Map<FloatTag, Body>();
  /** For each buffer, the stretch of it that ever moves. */
  private readonly stretches = new Map<THREE.BufferAttribute, [number, number]>();
  private readonly hidden = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private last = 0;
  private frame = 0;

  constructor(private readonly scene: THREE.Object3D) {}

  /** Finds what floats in a group of merged meshes. Call once it is where it will stay. It may be moved, but not turned. */
  register(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const fresh = new Set<Body>();
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      const floats = mesh.isMesh ? (mesh.geometry.userData.floats as FloatPart[] | undefined) : undefined;
      if (!floats) return;
      const { position, normal } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
      for (const { tag, start, count } of floats) {
        let body = this.bodies.get(tag);
        if (!body) this.bodies.set(tag, (body = { tag, parts: [], middle: new THREE.Vector3(), under: 0, half: 0, lid: null, pushX: 0, pushZ: 0, moved: false }));
        fresh.add(body);
        body.parts.push({ mesh, start, position: (position.array as Float32Array).slice(start * 3, (start + count) * 3), normal: (normal.array as Float32Array).slice(start * 3, (start + count) * 3) });
        for (const buffer of [position, normal]) {
          const [low, high] = this.stretches.get(buffer) ?? [Infinity, 0];
          this.stretches.set(buffer, [Math.min(low, start), Math.max(high, start + count)]);
          buffer.setUsage(THREE.DynamicDrawUsage);
        }
      }
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      if (mesh.geometry.boundingSphere) mesh.geometry.boundingSphere.radius += REACH;
    });
    for (const body of fresh) {
      const box = new THREE.Box3();
      for (const { mesh, position } of body.parts) for (let i = 0; i < position.length; i += 3) box.expandByPoint(rest.fromArray(position, i).applyMatrix4(mesh.matrixWorld));
      box.getCenter(body.middle);
      body.under = box.min.y;
      body.half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      if (!body.tag.lid) continue;
      // Drawn after everything solid and before the water, whose renderOrder is 2.
      const lid = new THREE.Mesh(body.tag.lid, this.hidden);
      lid.renderOrder = 1;
      lid.matrixAutoUpdate = lid.visible = false;
      this.scene.add(lid);
      body.lid = lid;
    }
  }

  update(state: GameState, eye: THREE.Vector3, time: number): void {
    const dt = clamp(time - this.last, 0, 0.1);
    this.last = time;
    this.frame += 1;
    const level = state.world.waterLevel;
    const people = Object.values(state.agents).filter(({ body }) => body.mode === 'foot' || body.mode === 'swim');
    const touched = new Set<THREE.BufferAttribute>();
    for (const body of this.bodies.values()) {
      const share = loosened(body.tag, level);
      if (share === 0 && !body.moved) continue;
      // The site is not drawn at all from far off.
      if (!body.parts[0].mesh.parent?.visible) continue;
      const settling = share === 0;
      if (!settling && body.moved && this.frame % 3 && eye.distanceToSquared(body.middle) > CLOSE * CLOSE) continue;
      if (!body.tag.heavy && share > 0.5) for (const { body: person } of people) this.giveWay(body, person, share);
      const last = Math.pow(LASTS, dt) * (settling ? 0 : 1);
      body.pushX *= last;
      body.pushZ *= last;
      this.pose(body, share, level, time);
      body.moved = !settling;
      for (const { mesh } of body.parts) touched.add(mesh.geometry.attributes.position as THREE.BufferAttribute).add(mesh.geometry.attributes.normal as THREE.BufferAttribute);
    }
    for (const buffer of touched) {
      const [low, high] = this.stretches.get(buffer) ?? [0, 0];
      // Ranges pile up while a mesh is out of view, so there is only ever the one.
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(low * 3, (high - low) * 3);
      buffer.needsUpdate = true;
    }
  }

  private giveWay(body: Body, person: { x: number; y: number; z: number }, share: number): void {
    const dx = body.middle.x + body.tag.toX * share + body.pushX - person.x;
    const dz = body.middle.z + body.tag.toZ * share + body.pushZ - person.z;
    const gap = Math.hypot(dx, dz);
    const room = TOUCH + Math.min(body.half, 0.3);
    if (gap >= room || gap < 1e-4 || person.y > body.middle.y + 2) return;
    body.pushX += (dx / gap) * (room - gap);
    body.pushZ += (dz / gap) * (room - gap);
    const far = Math.hypot(body.pushX, body.pushZ);
    if (far <= PUSHED) return;
    body.pushX *= PUSHED / far;
    body.pushZ *= PUSHED / far;
  }

  private pose(body: Body, share: number, level: number, time: number): void {
    const { tag, middle, parts, under, half, lid } = body;
    const own = middle.x * 3.1 + middle.z * 5.3 + tag.toX * 7;
    // Big things ride more quietly than small ones.
    const lively = share / (1 + half * 1.5);
    lift.set(
      tag.toX * share + body.pushX + Math.sin(time * 0.21 + own) * 0.07 * lively,
      (level - tag.draught - under + Math.sin(time * 1.25 + own) * 0.014) * share,
      tag.toZ * share + body.pushZ + Math.cos(time * 0.17 + own) * 0.07 * lively,
    );
    euler.set(Math.sin(time * 1.05 + own * 1.3) * 0.045 * lively, tag.yaw * share + Math.sin(time * 0.11 + own) * 0.16 * lively, Math.cos(time * 0.9 + own * 0.7) * 0.045 * lively);
    tag.turned.setFromEuler(euler);
    for (const { mesh, start, position, normal } of parts) {
      const to = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
      // The mesh is only moved, never turned, so its own space and the world differ by a step.
      const home = mesh.matrixWorld.elements;
      const [mx, my, mz] = [middle.x - home[12], middle.y - home[13], middle.z - home[14]];
      const places = to.position.array as Float32Array;
      const directions = to.normal.array as Float32Array;
      for (let i = 0, k = start * 3; i < position.length; i += 3, k += 3) {
        rest.set(position[i] - mx, position[i + 1] - my, position[i + 2] - mz).applyQuaternion(tag.turned);
        places[k] = rest.x + mx + lift.x;
        places[k + 1] = rest.y + my + lift.y;
        places[k + 2] = rest.z + mz + lift.z;
        rest.fromArray(normal, i).applyQuaternion(tag.turned).toArray(directions, k);
      }
    }
    if (!lid) return;
    lid.visible = share > 0.5;
    lid.matrix.makeRotationFromQuaternion(tag.turned).setPosition(lift.x + middle.x, lift.y + middle.y, lift.z + middle.z).multiply(turnBack.makeTranslation(-middle.x, -middle.y, -middle.z));
    lid.matrixWorldNeedsUpdate = true;
  }
}
