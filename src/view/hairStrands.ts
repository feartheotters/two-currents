/* ================================================================== */
/*  Hair, beyond its smooth shell. Works out which way the strands lie */
/*  at every point, so light can run along them (view/bodyLook.ts),    */
/*  and grows loose locks over the shell: they break up its outline,   */
/*  its hem and the hairline. All of it is added to the shell's own    */
/*  mesh, so hair is still one thing to draw.                          */
/* ================================================================== */

import * as THREE from 'three';
import type { AppearanceRecord } from '../sim/types';
import { seeded } from './skinDetail';

type HairStyle = AppearanceRecord['hairStyle'];

/** Below this in the hair picture are the brows and lashes, which have no strands here. */
export const BROWS = 0.8;
/** Single locks in the hair picture, root at the top, as shares of it: left, top, right, bottom. scripts/packBodies.mjs puts them there. */
const LOCKS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.727, 0.212, 0.764, 0.385],
  [0.553, 0.232, 0.593, 0.375],
  [0.508, 0.215, 0.551, 0.378],
  [0.932, 0.216, 0.957, 0.375],
];

/** Locks per head, how long and wide they are, how far the tips stand off, and how far they hang past the edge of the shell, in metres on a head of average size. */
const GROWTH: Record<HairStyle, { locks: number; long: number; wide: number; off: number; past: number }> = {
  long: { locks: 64, long: 0.24, wide: 0.02, off: 0.003, past: 0.05 },
  bun: { locks: 90, long: 0.08, wide: 0.01, off: 0.0025, past: 0.004 },
  short: { locks: 170, long: 0.042, wide: 0.013, off: 0.003, past: 0.001 },
  cropped: { locks: 130, long: 0.034, wide: 0.01, off: 0.002, past: 0.001 },
};
const PIECES = 5;
const DOWN = new THREE.Vector3(0, -1, 0);

export interface HeadPlace {
  /** The middle of the skull, and its size against a head of average size. */
  middle: THREE.Vector3;
  size: number;
}

type Flow = (point: THREE.Vector3, normal: THREE.Vector3) => THREE.Vector3;

/** Which way hair lies on the head. Long hair falls from a parting, a bun gathers it in, and short hair grows out from the crown. */
function flowOf(style: HairStyle, position: THREE.BufferAttribute, own: readonly number[], { middle, size }: HeadPlace): Flow {
  const along = (way: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 => {
    way.addScaledVector(normal, -way.dot(normal));
    return way.lengthSq() < 1e-8 ? way.copy(DOWN) : way.normalize();
  };
  if (style === 'long') return (point, normal) => along(new THREE.Vector3(Math.sign(point.x || 1) * 0.5, -1, -0.15), normal);
  if (style === 'bun') {
    const knot = new THREE.Vector3();
    const point = new THREE.Vector3();
    let furthest = 0;
    for (const i of own) {
      const away = point.fromBufferAttribute(position, i).distanceTo(middle);
      if (point.z < middle.z && away > furthest) [furthest] = [away, knot.copy(point)];
    }
    knot.lerp(middle, 0.2);
    const out = knot.clone().sub(middle).normalize();
    return (at, normal) => {
      const toKnot = knot.clone().sub(at);
      // Round and round in the coil itself.
      return along(toKnot.length() < 0.042 * size ? toKnot.cross(out) : toKnot, normal);
    };
  }
  const crown = middle.clone().add(new THREE.Vector3(0.01, 0.1, -0.055).multiplyScalar(size));
  return (point, normal) => along(point.clone().sub(crown).addScaledVector(DOWN, 0.02 * size), normal);
}

function floats(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, extra: number): Float32Array {
  const { count, itemSize } = attribute;
  const values = new Float32Array((count + extra) * itemSize);
  for (let i = 0; i < count; i += 1) for (let k = 0; k < itemSize; k += 1) values[i * itemSize + k] = attribute.getComponent(i, k);
  return values;
}

/**
 * The same hair with strands. Adds the attribute `strand`: which way hair lies at a point, and how freely it swings, 0 to 1.
 * With `locks`, loose locks too. The hair given is left as it is.
 */
export function withStrands(hair: THREE.BufferGeometry, style: HairStyle, head: HeadPlace, locks: boolean): THREE.BufferGeometry {
  const position = hair.attributes.position as THREE.BufferAttribute;
  const normal = hair.attributes.normal as THREE.BufferAttribute;
  const uv = hair.attributes.uv as THREE.BufferAttribute;
  const index = hair.index as THREE.BufferAttribute;
  const own: number[] = [];
  let lowest = Infinity;
  for (let i = 0; i < position.count; i += 1) {
    if (uv.getY(i) >= BROWS) continue;
    own.push(i);
    lowest = Math.min(lowest, position.getY(i));
  }
  const flow = flowOf(style, position, own, head);
  const { locks: wanted, long, wide, off, past } = GROWTH[style];
  const count = locks ? wanted : 0;
  const perLock = (PIECES + 1) * 2;
  const extra = count * perLock;
  const total = position.count + extra;

  const positions = floats(position, extra);
  const normals = floats(normal, extra);
  const uvs = floats(uv, extra);
  const skinIndex = floats(hair.attributes.skinIndex as THREE.BufferAttribute, extra);
  const skinWeight = floats(hair.attributes.skinWeight as THREE.BufferAttribute, extra);
  const strand = new Float32Array(total * 4);
  const indices = Array.from(index.array as ArrayLike<number>);

  const nape = head.middle.y - 0.07 * head.size;
  const swing = (y: number): number => (style === 'long' ? THREE.MathUtils.clamp((nape - y) / (nape - lowest), 0, 1.1) : 0);
  const [point, facing] = [new THREE.Vector3(), new THREE.Vector3()];
  for (const i of own) {
    const way = flow(point.fromBufferAttribute(position, i), facing.fromBufferAttribute(normal, i).normalize());
    strand.set([way.x, way.y, way.z, swing(point.y)], i * 4);
  }

  const random = seeded(style.length * 31 + style.charCodeAt(0));
  const nearest = (at: THREE.Vector3): number => {
    let [best, gap] = [own[0], Infinity];
    for (const i of own) {
      const away = (positions[i * 3] - at.x) ** 2 + (positions[i * 3 + 1] - at.y) ** 2 + (positions[i * 3 + 2] - at.z) ** 2;
      if (away < gap) [best, gap] = [i, away];
    }
    return best;
  };
  // The shell of short hair goes on below the hair in its picture, which is cut away there. Locks on that part would float.
  const shortHair = style === 'short' || style === 'cropped';
  const hem = (at: THREE.Vector3): number =>
    head.middle.y + (-0.015 + 0.075 * THREE.MathUtils.smoothstep((at.z - head.middle.z) / head.size, -0.01, 0.06)) * head.size;
  const side = new THREE.Vector3();
  for (let n = 0; n < count; n += 1) {
    const length = long * head.size * (0.65 + 0.7 * random());
    const half = (wide * head.size * (0.6 + 0.8 * random())) / 2;
    const stands = off * head.size * (0.4 + 1.2 * random());
    const drift = (random() - 0.5) * 0.5;
    const [left, top, right, bottom] = LOCKS[Math.floor(random() * LOCKS.length)];
    const flip = random() < 0.5;
    let root = own[Math.floor(random() * own.length)];
    // Long hair lies smooth on the crown, where a band may go round it, and comes apart below.
    for (let tries = 0; style === 'long' && tries < 12 && positions[root * 3 + 1] > head.middle.y + 0.01 * head.size; tries += 1) root = own[Math.floor(random() * own.length)];
    const at = new THREE.Vector3().fromArray(positions, root * 3);
    for (let tries = 0; shortHair && tries < 20 && at.y < hem(at) + 0.02 * head.size; tries += 1) {
      root = own[Math.floor(random() * own.length)];
      at.fromArray(positions, root * 3);
    }
    const first = position.count + n * perLock;
    let skin = root;
    let free = false;
    let step = length / PIECES;
    for (let p = 0; p <= PIECES; p += 1) {
      const t = p / PIECES;
      facing.fromArray(normals, skin * 3).normalize();
      const way = free ? DOWN.clone() : flow(at, facing);
      side.crossVectors(way, facing).normalize();
      // Lies flat at the root and lets go toward the tip.
      const lift = head.size * 0.0012 + stands * t * t;
      const taper = half * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)));
      for (const edge of [0, 1]) {
        const v = first + p * 2 + edge;
        const across = (edge - 0.5) * 2 * taper;
        positions.set([at.x + facing.x * lift + side.x * across, at.y + facing.y * lift + side.y * across, at.z + facing.z * lift + side.z * across], v * 3);
        // Rounded a little, so that a lock is not a flat card to the light.
        point.copy(facing).addScaledVector(side, (edge - 0.5) * 0.7).normalize();
        normals.set([point.x, point.y, point.z], v * 3);
        uvs.set([edge === (flip ? 1 : 0) ? left : right, top + (bottom - top) * t], v * 2);
        for (let k = 0; k < 4; k += 1) {
          skinIndex[v * 4 + k] = skinIndex[skin * 4 + k];
          skinWeight[v * 4 + k] = skinWeight[skin * 4 + k];
        }
        strand.set([way.x, way.y, way.z, swing(at.y)], v * 4);
      }
      if (p < PIECES) {
        const v = first + p * 2;
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        at.addScaledVector(way, step).addScaledVector(side, drift * step * 0.35);
        if (free) continue;
        if (shortHair && at.y < hem(at)) {
          step = 0;
          free = true;
          continue;
        }
        const under = nearest(at);
        const surface = point.fromArray(positions, under * 3);
        facing.fromArray(normals, under * 3).normalize();
        const beside = side.copy(at).sub(surface);
        const above = facing.dot(beside);
        // Past the edge of the shell a long lock hangs free. A short one ends there: it would look like a loose crumb.
        free = beside.addScaledVector(facing, -above).length() > (style === 'long' ? 0.016 : 0.007) * head.size;
        if (free) {
          // Over the face only a wisp of it, so that nobody looks out through a curtain.
          const face = at.z > head.middle.z + 0.03 * head.size;
          step = Math.min(step, ((face ? Math.min(past, 0.002) : past) * head.size) / (PIECES - p));
          continue;
        }
        at.addScaledVector(facing, -above);
        skin = under;
      }
    }
  }

  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  made.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  made.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  made.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(skinIndex), 4));
  made.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  made.setAttribute('strand', new THREE.BufferAttribute(strand, 4));
  made.setIndex(indices);
  made.morphTargetsRelative = hair.morphTargetsRelative;
  for (const [name, shapes] of Object.entries(hair.morphAttributes) as Array<['position', THREE.BufferAttribute[]]>) {
    made.morphAttributes[name] = shapes.map((shape) => {
      const copy = new THREE.BufferAttribute(floats(shape, extra), shape.itemSize);
      copy.name = shape.name;
      return copy;
    });
  }
  made.boundingSphere = hair.boundingSphere;
  return made;
}
