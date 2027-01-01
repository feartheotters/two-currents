/* ================================================================== */
/*  Long hair that moves. A ring of guides hangs from the head, each   */
/*  a chain of weights that gravity, air, water and the head pull at,  */
/*  and that the body holds up. The hair's own shader carries every    */
/*  strip along with the guides on either side of it, and keeps it out */
/*  of the body (view/bodyLook.ts).                                    */
/* ================================================================== */

import * as THREE from 'three';
import { clamp } from '../sim/math';
import type { HeadPlace } from './hairStrands';

/** Guides from one temple round the back of the head to the other, and links in each. */
export const GUIDES = 17;
export const LINKS = 8;
const NODES = LINKS + 1;
/** How far round the first and the last guide are from the back of the head, in radians. */
const ROUND = 2.45;

/** In metres on a head of average size: how far under the middle of the skull hair comes free of the head, and how far down hair in front of the ears reaches. */
const FREE = 0.045;
const FRONT = 0.37;

/** Head, neck, six across the trunk, and for each side the slope of the shoulder, the upper arm and the forearm. */
export const CAPSULES = 14;

/* ------------------------------ Guides ----------------------------- */

export interface Guides {
  /** Every weight of every guide as the hair was modelled, from the head down. */
  rest: Float32Array;
  /** How long a link is, guide by guide. */
  link: Float32Array;
  /** Where a point of the hair hangs: between which guides, and how many links down. Above the first link it is fast to the head. */
  place(at: THREE.Vector3): { guide: number; down: number; link: number };
  /** How far down hair reaches that hangs here. */
  hem(at: THREE.Vector3): number;
}

const mix = THREE.MathUtils.lerp;
const ease = THREE.MathUtils.smoothstep;

/** Finds the guides in the smooth shell of long hair. `own` are its points, without brows and lashes. */
export function guidesIn(position: THREE.BufferAttribute, own: readonly number[], { middle, size }: HeadPlace, lowest: number): Guides {
  const top = middle.y - FREE * size;
  const axis = middle.z - 0.015 * size;
  const roundOf = (x: number, z: number) => Math.atan2(x, axis - z);
  const hemAt = (round: number) => mix(lowest, middle.y - FRONT * size, ease(Math.abs(round), 0.75, 1.5));
  const rest = new Float32Array(GUIDES * NODES * 3);
  const link = new Float32Array(GUIDES);
  const points = own.map((i) => ({ x: position.getX(i), y: position.getY(i), z: position.getZ(i) })).filter(({ y }) => y < top + 0.05 * size).map((point) => ({ ...point, round: roundOf(point.x, point.z) }));
  for (let g = 0; g < GUIDES; g += 1) {
    const round = mix(-ROUND, ROUND, g / (GUIDES - 1));
    link[g] = (top - hemAt(round)) / LINKS;
    let [x, z] = [0, 0];
    for (let n = 0; n < NODES; n += 1) {
      const y = top - n * link[g];
      let [all, sumX, sumZ] = [0, 0, 0];
      for (const point of points) {
        const weight = Math.exp(-(((point.round - round) / 0.16) ** 2) - ((point.y - y) / (0.022 * size)) ** 2);
        all += weight;
        sumX += weight * point.x;
        sumZ += weight * point.z;
      }
      // Where the shell has ended it goes on straight down.
      if (all > 0.05 || n === 0) [x, z] = [sumX / (all || 1), sumZ / (all || 1)];
      rest.set([x, y, z], (g * NODES + n) * 3);
    }
  }
  return {
    rest,
    link,
    place({ x, y, z }) {
      const guide = clamp(((roundOf(x, z) + ROUND) / (2 * ROUND)) * (GUIDES - 1), 0, GUIDES - 1.001);
      const long = mix(link[Math.floor(guide)], link[Math.floor(guide) + 1], guide % 1);
      return { guide, down: clamp((top - y) / long, 0, LINKS + 0.5), link: long };
    },
    hem: ({ x, z }) => hemAt(roundOf(x, z)),
  };
}

/* ------------------------------- Body ------------------------------ */

/** A part of the body that hair rests on: a rounded bar between two points, each of which goes with a bone. */
export interface Capsule {
  ends: [THREE.Vector3, THREE.Vector3];
  bones: [string, string];
  radius: number;
}

/** Measures the neck, shoulders, arms and trunk of a body as it was modelled. */
export function capsulesOf(body: THREE.BufferGeometry, jointAt: (name: string) => THREE.Vector3, { middle, size }: HeadPlace): Capsule[] {
  const position = body.attributes.position as THREE.BufferAttribute;
  const points = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
  const [neck, head, chest, arm, elbow, wrist] = ['neck_01', 'Head', 'spine_03', 'upperarm_l', 'lowerarm_l', 'hand_l'].map(jointAt);
  const near = new THREE.Vector3();
  /** As thick as the body is round that line. */
  const measured = (a: THREE.Vector3, b: THREE.Vector3, most: number, share = 0.65): number => {
    const line = new THREE.Line3(a, b);
    const gaps = points.flatMap((point) => {
      const t = line.closestPointToPointParameter(point, false);
      const gap = t > 0.1 && t < 0.9 ? line.at(t, near).distanceTo(point) : Infinity;
      return gap < most ? [gap] : [];
    }).sort((one, other) => one - other);
    return gaps[Math.floor(gaps.length * share)] ?? most * 0.7;
  };
  const made: Capsule[] = [];
  const add = (a: THREE.Vector3, b: THREE.Vector3, bones: [string, string], radius: number) => made.push({ ends: [a, b], bones, radius });
  add(middle.clone(), middle.clone(), ['Head', 'Head'], 0.082 * size);
  const throat = [new THREE.Vector3(0, neck.y - 0.01, neck.z + 0.012), new THREE.Vector3(0, head.y, head.z - 0.008)] as const;
  add(...throat, ['neck_01', 'Head'], measured(...throat, 0.085 * size));
  for (const side of [1, -1]) {
    const mirrored = (x: number, y: number, z: number) => new THREE.Vector3(x * side, y, z);
    const name = side > 0 ? 'l' : 'r';
    const slope = [mirrored(0.035, neck.y - 0.045, neck.z + 0.004), mirrored(arm.x * 0.9, arm.y - 0.006, arm.z)] as const;
    add(...slope, ['spine_03', `clavicle_${name}`], measured(mirrored(0.05, neck.y - 0.045, neck.z + 0.004), slope[1], 0.085 * size));
    const upper = [mirrored(arm.x, arm.y, arm.z), mirrored(elbow.x, elbow.y, elbow.z)] as const;
    add(...upper, [`upperarm_${name}`, `upperarm_${name}`], measured(...upper, 0.085 * size, 0.85) + 0.006);
    const fore = [mirrored(elbow.x, elbow.y, elbow.z), mirrored(wrist.x, wrist.y, wrist.z)] as const;
    add(...fore, [`lowerarm_${name}`, `lowerarm_${name}`], measured(...fore, 0.07 * size) + 0.006);
  }
  const tall = neck.y - chest.y;
  for (const [down, wide, bone] of [[0.3, 0.55, 'spine_03'], [0.55, 0.45, 'spine_03'], [0.8, 0.4, 'spine_03'], [1.05, 0.35, 'spine_02'], [1.3, 0.4, 'spine_01'], [1.55, 0.5, 'pelvis']] as const) {
    const y = neck.y - tall * down;
    const slice = points.filter((point) => Math.abs(point.y - y) < 0.014 && Math.abs(point.x) < 0.07).map(({ z }) => z);
    const [back, front] = [Math.min(...slice), Math.max(...slice)];
    const z = (back + front) / 2;
    add(new THREE.Vector3(arm.x * wide, y, z), new THREE.Vector3(-arm.x * wide, y, z), [bone, bone], (front - back) / 2 + CLOTH);
  }
  return made;
}

/* ------------------------------ Motion ----------------------------- */

/** What the shader needs. Everything is measured in the hair mesh's own space. */
export interface Flowing {
  /** How far every weight is from where the head alone would have carried it. */
  lag: { value: Float32Array };
  /** Where every weight is. */
  spot: { value: Float32Array };
  /** Both ends of each capsule. The radius stands with the first. */
  held: { value: THREE.Vector4[] };
  /** How far this person's hair waves (data/features.ts), and how wet it is, both from 0 to 1. */
  nature: { value: THREE.Vector2 };
}

export const flowing = (): Flowing => ({
  lag: { value: new Float32Array(GUIDES * NODES * 3) },
  spot: { value: new Float32Array(GUIDES * NODES * 3) },
  held: { value: Array.from({ length: CAPSULES * 2 }, () => new THREE.Vector4(0, -1e3, 0, 0)) },
  nature: { value: new THREE.Vector2(0.5, 0) },
});

const GRAVITY = 9.8;
/** How fast hair takes on the speed of the air, and of water, each second. */
const DRAG = { air: 2.3, water: 7 };
/** How firmly each link keeps the way it was combed, link by link from the head. */
const STIFF = [0, 420, 120, 36, 14, 8, 5, 4, 4];
/** Hair on the body lies this far off it, and how much of its speed the body takes, each second. */
const OFF = 0.012;
const GRIP = 9;
/** Cloth over the trunk, in metres. */
const CLOTH = 0.021;
/** The arms among the capsules, where the trunk starts, and how much those push hair to the side. The rest is to the front or back, or it would be caught between arm and trunk. */
const ARMS: readonly number[] = [3, 4, 6, 7];
const ASIDE = 0.3;
const TRUNK = 8;
/** How much of every move of the head the hair makes along with it, from the root to the tip. The rest it has to be pulled into. */
const ALONG = [1, 0.5];
/** How much guides side by side move as one, each second. */
const TOGETHER = 7;
/** How firmly the guides down the back keep beside each other. The ones at the sides part round the shoulders as they like. */
const SHEET = { guides: 4, firm: 130 };
/** How far back a link gives way to the one under it. With none of this, tips whip about. */
const GIVE = 0.85;
/** Metres a second it may move past what the head does. */
const FASTEST = 2.6;
/** Hair this far apart from one frame to the next has been moved, and did not swing there. */
const MOVED = 1.2;
/** Seconds until wet hair is about a third as wet, and how much less the air then moves it. */
const DRIES = 40;
const HEAVY = 0.6;
const LONGEST_STEP = 1 / 55;

const fast = { link: new THREE.Vector3(), line: new THREE.Vector3(), beside: new THREE.Vector3(), away: new THREE.Vector3(), wide: new THREE.Vector3() };

export class HairFlow {
  private readonly at = new Float32Array(GUIDES * NODES * 3);
  private readonly speed = new Float32Array(GUIDES * NODES * 3);
  private readonly rest = new Float32Array(GUIDES * NODES * 3);
  private readonly before = new Float32Array(GUIDES * NODES * 3);
  private readonly ends: THREE.Vector3[];
  private readonly radii: Float32Array;
  private readonly bones: Array<{ bone: THREE.Bone; inverse: THREE.Matrix4 }>;
  private readonly head: { bone: THREE.Bone; inverse: THREE.Matrix4 };
  private readonly matrix = new THREE.Matrix4();
  private readonly toMesh = new THREE.Matrix4();
  private readonly body = new THREE.Vector3();
  private started = false;
  private seconds = 0;
  private floor = -Infinity;
  private wet = 0;

  constructor(private readonly mesh: THREE.SkinnedMesh, private readonly guides: Guides, private readonly capsules: readonly Capsule[], private readonly out: Flowing) {
    const { bones, boneInverses } = mesh.skeleton;
    const found = (name: string) => {
      const i = bones.findIndex((bone) => bone.name === name);
      if (i < 0) throw new Error(`No bone ${name} for hair to rest on`);
      return { bone: bones[i], inverse: boneInverses[i] };
    };
    this.head = found('Head');
    this.bones = capsules.flatMap(({ bones: names }) => names.map(found));
    this.ends = this.bones.map(() => new THREE.Vector3());
    this.radii = new Float32Array(capsules.length);
  }

  /** Call when it has not been watched for a while: it will hang still, and not swing from where it was. */
  drop(): void {
    this.started = false;
  }

  /** `water` is the height of the river here, and `floor` of whatever they stand or lie on. Call once the body has taken its pose for this frame. */
  update(dt: number, water: number, floor = -Infinity): void {
    this.floor = floor + OFF;
    const { at, speed, rest, before, mesh } = this;
    this.carry();
    const jumped = !this.started || Math.hypot(rest[0] - before[0], rest[1] - before[1], rest[2] - before[2]) > MOVED;
    if (jumped) {
      at.set(rest);
      speed.fill(0);
      before.set(rest);
      this.started = true;
      for (let i = 0; i < 40; i += 1) this.step(1 / 40, 1, 0, water, 6);
    } else if (dt > 0) {
      const long = Math.min(dt, 0.06);
      const steps = Math.ceil(long / LONGEST_STEP);
      this.seconds += long;
      for (let i = 1; i <= steps; i += 1) this.step(long / steps, i / steps, 1 / steps, water, 0);
    }
    before.set(rest);
    // Water runs up through all of it as soon as some hangs in it. It dries slowly.
    let under = 0;
    for (let i = 1; i < at.length; i += 3) if (at[i] < water) under += 3 / at.length;
    this.wet = Math.max(this.wet * Math.exp(-dt / DRIES), Math.min(1, under * 2));
    this.out.nature.value.y = this.wet;

    // Into the mesh's own space.
    const m = this.toMesh.copy(mesh.matrixWorld).invert().elements;
    const lag = this.out.lag.value;
    const spot = this.out.spot.value;
    for (let i = 0; i < lag.length; i += 3) {
      const [x, y, z] = [at[i] - rest[i], at[i + 1] - rest[i + 1], at[i + 2] - rest[i + 2]];
      lag[i] = m[0] * x + m[4] * y + m[8] * z;
      lag[i + 1] = m[1] * x + m[5] * y + m[9] * z;
      lag[i + 2] = m[2] * x + m[6] * y + m[10] * z;
      for (let k = 0; k < 3; k += 1) spot[i + k] = m[k] * at[i] + m[4 + k] * at[i + 1] + m[8 + k] * at[i + 2] + m[12 + k];
    }
    const scale = this.toMesh.getMaxScaleOnAxis();
    this.ends.forEach((end, i) => {
      const { x, y, z } = this.body.copy(end).applyMatrix4(this.toMesh);
      this.out.held.value[i].set(x, y, z, this.radii[i >> 1] * scale);
    });
  }

  /** Where the head and the body have taken everything. */
  private carry(): void {
    const { mesh, rest, guides, matrix } = this;
    mesh.updateWorldMatrix(true, false);
    const moved = ({ bone, inverse }: { bone: THREE.Bone; inverse: THREE.Matrix4 }) => matrix.multiplyMatrices(bone.matrixWorld, inverse).multiply(mesh.bindMatrix);
    this.head.bone.updateWorldMatrix(true, false);
    const m = moved(this.head).elements;
    for (let i = 0; i < rest.length; i += 3) {
      const [x, y, z] = [guides.rest[i], guides.rest[i + 1], guides.rest[i + 2]];
      rest[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
      rest[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      rest[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    this.bones.forEach((one, i) => {
      if (i === 0 || one.bone !== this.bones[i - 1].bone) one.bone.updateWorldMatrix(true, false);
      moved(one);
      this.ends[i].copy(this.capsules[i >> 1].ends[i % 2]).applyMatrix4(matrix);
      // A heavier build is thicker across its bones.
      if (i % 2 === 0) this.radii[i >> 1] = this.capsules[i >> 1].radius * Math.cbrt(Math.abs(matrix.determinant()));
    });
  }

  /** `share` is how much of the way from last frame to this one the head has gone by now, and `part` how much of it in this step. */
  private step(dt: number, share: number, part: number, water: number, still: number): void {
    const { at, speed, rest, before, guides, seconds } = this;
    const scale = this.radii[0] / this.capsules[0].radius;
    const mates = 1 - Math.exp(-TOGETHER * dt);
    for (let g = 0; g < GUIDES; g += 1) {
      const first = g * NODES * 3;
      const long = guides.link[g] * scale;
      for (let axis = 0; axis < 3; axis += 1) at[first + axis] = mix(before[first + axis], rest[first + axis], share);
      // A little air is always moving, and not the same everywhere.
      const gust = 0.35 + 0.3 * Math.sin(seconds * 0.7 + g * 0.35) + 0.2 * Math.sin(seconds * 1.9 + g * 0.9);
      let [px, py, pz] = [at[first], at[first + 1], at[first + 2]];
      for (let n = 1; n < NODES; n += 1) {
        const i = first + n * 3;
        const along = mix(ALONG[0], ALONG[1], n / LINKS) * part;
        const [x, y, z] = [at[i] + (rest[i] - before[i]) * along, at[i + 1] + (rest[i + 1] - before[i + 1]) * along, at[i + 2] + (rest[i + 2] - before[i + 2]) * along];
        // In step with the guide beside it, which has just moved.
        if (g > 0) for (let axis = 0; axis < 3; axis += 1) speed[i + axis] += (speed[i + axis - NODES * 3] - speed[i + axis]) * mates;
        const wet = y < water;
        const drag = Math.exp(-((wet ? DRAG.water : DRAG.air * (1 - 0.4 * this.wet)) + still) * dt);
        const wind = wet || still ? 0 : gust * (1 - drag) * (1 - HEAVY * this.wet);
        const stiff = STIFF[n] * dt;
        let vx = speed[i] * drag + wind * 0.8;
        let vy = speed[i + 1] * drag + (wet ? 1.2 : -GRAVITY) * dt;
        let vz = speed[i + 2] * drag + wind * 0.6;
        if (g > 0 && Math.abs(g - 0.5 - (GUIDES - 1) / 2) < SHEET.guides) {
          // The one before it has moved in this step, and the one after has not yet.
          const [j, k] = [i - NODES * 3, i + NODES * 3];
          const firm = (SHEET.firm * dt) / 2;
          const beside = (axis: number) => at[j + axis] - rest[j + axis] + at[k + axis] + (rest[k + axis] - before[k + axis]) * along - rest[k + axis] + 2 * rest[i + axis];
          vx += (beside(0) - 2 * x) * firm;
          vy += (beside(1) - 2 * y) * firm;
          vz += (beside(2) - 2 * z) * firm;
        }
        // Back toward the way it was combed, seen from the link above.
        vx += (px + rest[i] - rest[i - 3] - x) * stiff;
        vy += (py + rest[i + 1] - rest[i - 2] - y) * stiff;
        vz += (pz + rest[i + 2] - rest[i - 1] - z) * stiff;
        let [nx, ny, nz] = [x + vx * dt, y + vy * dt, z + vz * dt];
        // It cannot stretch.
        const [dx, dy, dz] = [nx - px, ny - py, nz - pz];
        const pull = long / (Math.hypot(dx, dy, dz) || 1);
        [nx, ny, nz] = [px + dx * pull, py + dy * pull, pz + dz * pull];
        const pulled = pull - 1;
        fast.link.set(nx, ny, nz);
        const touched = this.pushOut(fast.link);
        if (touched) {
          // Over a shoulder it goes round, and is no longer for that.
          const [ox, oy, oz] = [fast.link.x - px, fast.link.y - py, fast.link.z - pz];
          const back = long / (Math.hypot(ox, oy, oz) || 1);
          fast.link.set(px + ox * back, py + oy * back, pz + oz * back);
          this.pushOut(fast.link);
        }
        ({ x: nx, y: ny, z: nz } = fast.link);
        // What the body has just pushed aside is not thrown.
        const went = Math.hypot(nx - x, ny - y, nz - z) / dt;
        const most = touched ? Math.min(FASTEST, Math.hypot(vx, vy, vz)) : FASTEST;
        const keep = ((touched ? Math.exp(-GRIP * dt) : 1) * Math.min(1, most / (went || 1))) / dt;
        speed[i] = (nx - x) * keep;
        speed[i + 1] = (ny - y) * keep;
        speed[i + 2] = (nz - z) * keep;
        if (n > 1) {
          // The link above gives way to this one's pull.
          speed[i - 3] -= (pulled * dx * GIVE) / dt;
          speed[i - 2] -= (pulled * dy * GIVE) / dt;
          speed[i - 1] -= (pulled * dz * GIVE) / dt;
        }
        at[i] = nx;
        at[i + 1] = ny;
        at[i + 2] = nz;
        [px, py, pz] = [nx, ny, nz];
      }
    }
  }

  /** Moves a point out of the body. True if it was in it. */
  private pushOut(point: THREE.Vector3): boolean {
    const { line, beside, away, wide } = fast;
    let touched = point.y < this.floor;
    if (touched) point.y = this.floor;
    for (let c = 0; c < this.radii.length; c += 1) {
      const [a, b] = [this.ends[c * 2], this.ends[c * 2 + 1]];
      const clear = this.radii[c] + OFF;
      line.subVectors(b, a);
      beside.subVectors(point, a);
      beside.addScaledVector(line, -clamp(beside.dot(line) / (line.lengthSq() || 1), 0, 1));
      const gap = beside.lengthSq();
      if (gap >= clear * clear || gap === 0) continue;
      away.copy(beside);
      if (c >= TRUNK || ARMS.includes(c)) {
        wide.subVectors(this.ends[TRUNK * 2], this.ends[TRUNK * 2 + 1]).normalize();
        away.addScaledVector(wide, -(1 - ASIDE) * away.dot(wide));
      }
      away.normalize();
      const toward = beside.dot(away);
      point.addScaledVector(away, Math.sqrt(toward * toward + clear * clear - gap) - toward);
      touched = true;
    }
    return touched;
  }
}
