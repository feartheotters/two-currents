/* ================================================================== */
/*  Hair, beyond its smooth shell. Works out which way the strands lie */
/*  at every point, so light can run along them (view/bodyLook.ts),    */
/*  and grows loose locks over the shell: they break up its outline,   */
/*  its hem and the hairline. Long hair is covered in strips instead   */
/*  (view/hairStrips.ts). All of it is added to the shell's own mesh,  */
/*  so hair is still one thing to draw.                                */
/* ================================================================== */

import * as THREE from 'three';
import type { AppearanceRecord } from '../sim/types';
import { GUIDES, guidesIn } from './hairFlow';
import { LONG, layStrips, SHORT, type Ribbon } from './hairStrips';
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

/** Of a bun and of cropped hair: locks per head, how long and wide they are, how far the tips stand off, and how far they hang past the edge of the shell, in metres on a head of average size. */
const GROWTH = {
  bun: { locks: 90, long: 0.08, wide: 0.01, off: 0.0025, past: 0.004 },
  cropped: { locks: 130, long: 0.034, wide: 0.01, off: 0.002, past: 0.001 },
};
/** Where the picture of short hair ends: how far in front of the middle of the skull, and how high over it. From the nape past the ear to the brow. */
const HEM: ReadonlyArray<readonly [number, number]> = [[-0.09, -0.088], [-0.06, -0.083], [-0.04, -0.068], [-0.02, -0.03], [0.005, -0.01], [0.03, -0.02], [0.055, 0], [0.078, 0.023], [0.1, 0.03]];
function hemAt(front: number): number {
  const next = HEM.findIndex(([at]) => at >= front);
  if (next <= 0) return HEM[next < 0 ? HEM.length - 1 : 0][1];
  const [[from, low], [to, high]] = [HEM[next - 1], HEM[next]];
  return low + ((high - low) * (front - from)) / (to - from);
}
/** How far under the middle of the skull the shell of long hair ends, under strips: at the back, and in front of the ears. In metres on a head of average size. */
const SHELL_ENDS = { back: 0.2, front: 0.1 };
const PIECES = 5;
const DOWN = new THREE.Vector3(0, -1, 0);

export interface HeadPlace {
  /** The middle of the skull, and its size against a head of average size. */
  middle: THREE.Vector3;
  size: number;
}

export type Flow = (point: THREE.Vector3, normal: THREE.Vector3) => THREE.Vector3;

const crownOf = ({ middle, size }: HeadPlace): THREE.Vector3 => middle.clone().add(new THREE.Vector3(0.01, 0.1, -0.055).multiplyScalar(size));

/** Which way hair lies on the head. Long hair falls from a parting, a bun gathers it in, and short hair grows out from the crown. */
function flowOf(style: HairStyle, position: THREE.BufferAttribute, own: readonly number[], { middle, size }: HeadPlace): Flow {
  const along = (way: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 => {
    way.addScaledVector(normal, -way.dot(normal));
    return way.lengthSq() < 1e-8 ? way.copy(DOWN) : way.normalize();
  };
  if (style === 'long') {
    const { smoothstep } = THREE.MathUtils;
    return (point, normal) => {
      const high = (point.y - middle.y) / size;
      // Off the brow it is combed to the side and back. Below the ears it falls straight.
      const brow = smoothstep((point.z - middle.z) / size, 0.03, 0.075) * smoothstep(high, -0.01, 0.045);
      // The parting ends at the crown. Behind it hair falls together again, or the back would stand open down the middle.
      const apart = (0.06 + 0.44 * smoothstep(high, -0.03, 0.06)) * (1 - 0.8 * smoothstep((middle.z - point.z) / size, 0.02, 0.07) * (1 - smoothstep(high, 0.05, 0.09)));
      return along(new THREE.Vector3(Math.sign(point.x || 1) * (apart + brow), -1 + 0.8 * brow, -0.15 - 0.55 * brow), normal);
    };
  }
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
  const crown = crownOf({ middle, size });
  return (point, normal) => {
    const out = point.clone().sub(crown);
    // Close to the crown it turns, as hair does.
    const whorl = 0.9 * (1 - THREE.MathUtils.smoothstep(out.length() / size, 0.015, 0.07));
    return along(out.clone().addScaledVector(new THREE.Vector3().crossVectors(normal, out), whorl).addScaledVector(DOWN, 0.02 * size), normal);
  };
}

function floats(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, extra: number): Float32Array {
  const { count, itemSize } = attribute;
  const values = new Float32Array((count + extra) * itemSize);
  for (let i = 0; i < count; i += 1) for (let k = 0; k < itemSize; k += 1) values[i * itemSize + k] = attribute.getComponent(i, k);
  return values;
}

/**
 * The same hair with strands. Adds the attribute `strand`: which way hair lies at a point, and a number of its own from 0 to 1.
 * And `hang`: where it hangs among the guides (view/hairFlow.ts), for long hair up close. Those are left in `userData.guides`, and `userData.plain` is how much of the index Low draws.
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
  const strips = style === 'long' || style === 'short';
  const { locks: wanted, long, wide, off, past } = GROWTH[style === 'cropped' ? 'cropped' : 'bun'];
  const count = locks && !strips ? wanted : 0;
  // The shell of short and cropped hair goes on below the hair in its picture, which is cut away there. Strands on that part would float.
  const hem = (at: THREE.Vector3): number => {
    const front = (at.z - head.middle.z) / head.size;
    return head.middle.y + (style === 'short' ? hemAt(front) : -0.015 + 0.075 * THREE.MathUtils.smoothstep(front, -0.01, 0.06)) * head.size;
  };
  const short = style === 'short' ? { look: SHORT, hem, crown: crownOf(head) } : undefined;
  const perLock = (PIECES + 1) * 2;
  const guides = style === 'long' && locks ? guidesIn(position, own, head, lowest) : undefined;
  const ribbons: Ribbon[] = locks && strips ? layStrips({ position, normal, own, flow, head, lowest, guides, short }) : [];
  const extra = count * perLock + ribbons.reduce((sum, { rows }) => sum + rows.length * 2, 0);
  const total = position.count + extra;

  const positions = floats(position, extra);
  const normals = floats(normal, extra);
  const uvs = floats(uv, extra);
  const skinIndex = floats(hair.attributes.skinIndex as THREE.BufferAttribute, extra);
  const skinWeight = floats(hair.attributes.skinWeight as THREE.BufferAttribute, extra);
  const strand = new Float32Array(total * 4);
  const hang = new Float32Array(total * 3);
  const [point, facing] = [new THREE.Vector3(), new THREE.Vector3()];
  let indices = Array.from(index.array as ArrayLike<number>);
  if (guides) {
    // The shell has a straight hem. Strips go on without it well before that.
    const ends = (i: number) => {
      if (uv.getY(i) >= BROWS) return false;
      const front = Math.abs(guides.place(point.fromBufferAttribute(position, i)).guide / (GUIDES - 1) - 0.5) > 0.13;
      return point.y < head.middle.y - SHELL_ENDS[front ? 'front' : 'back'] * head.size;
    };
    indices = indices.filter((_, n) => ![0, 1, 2].some((k) => ends(indices[n - (n % 3) + k])));
  }

  for (const i of own) {
    const way = flow(point.fromBufferAttribute(position, i), facing.fromBufferAttribute(normal, i).normalize());
    // How long the direction is says how deep the hair lies: shorter is darker. Under strips the shell is in their shade.
    way.multiplyScalar(ribbons.length ? LONG.under : 1);
    strand.set([way.x, way.y, way.z, 0], i * 4);
    if (guides) {
      const { guide, down, link } = guides.place(point);
      hang.set([guide, down, link], i * 3);
    }
    // And drawn in a little, so that it does not come through between them.
    if (ribbons.length) point.addScaledVector(facing, -(short ? SHORT.inside : LONG.inside * (1 + 3.5 * THREE.MathUtils.smoothstep(head.middle.y - point.y, 0.05, 0.2))) * head.size).toArray(positions, i * 3);
    if (style === 'long') uvs[i * 2] = LONG.shell[0] + (LONG.shell[1] - LONG.shell[0]) * Math.min(1, uv.getX(i) * 2);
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
  const side = new THREE.Vector3();
  for (let n = 0; n < count; n += 1) {
    const length = long * head.size * (0.65 + 0.7 * random());
    const half = (wide * head.size * (0.6 + 0.8 * random())) / 2;
    const stands = off * head.size * (0.4 + 1.2 * random());
    const drift = (random() - 0.5) * 0.5;
    const [left, top, right, bottom] = LOCKS[Math.floor(random() * LOCKS.length)];
    const flip = random() < 0.5;
    let root = own[Math.floor(random() * own.length)];
    const at = new THREE.Vector3().fromArray(positions, root * 3);
    for (let tries = 0; style === 'cropped' && tries < 20 && at.y < hem(at) + 0.02 * head.size; tries += 1) {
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
        strand.set([way.x, way.y, way.z, 0.5], v * 4);
      }
      if (p < PIECES) {
        const v = first + p * 2;
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        at.addScaledVector(way, step).addScaledVector(side, drift * step * 0.35);
        if (free) continue;
        if (style === 'cropped' && at.y < hem(at)) {
          step = 0;
          free = true;
          continue;
        }
        const under = nearest(at);
        const surface = point.fromArray(positions, under * 3);
        facing.fromArray(normals, under * 3).normalize();
        const beside = side.copy(at).sub(surface);
        const above = facing.dot(beside);
        // A lock ends at the edge of the shell. Past it, it would look like a loose crumb.
        free = beside.addScaledVector(facing, -above).length() > 0.007 * head.size;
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

  let next = position.count + count * perLock;
  let plain = 0;
  for (const { rows, left, right, fine, lock } of ribbons) {
    if (!fine) plain = indices.length + (rows.length - 1) * 6;
    // Strips of a lock wave together, or nearly.
    const own = lock === undefined ? random() : lock * 0.9 + 0.1 * random();
    const on = (row: number) => guides?.place(point.copy(rows[row].edges[0]).add(rows[row].edges[1]).multiplyScalar(0.5));
    // All of a strip goes with the guides at its tip, so that it stays whole where hair parts round a shoulder.
    const tip = on(rows.length - 1);
    // And well nearer one than the other: two that have parted may have a shoulder between them.
    if (tip && Math.abs(tip.guide / (GUIDES - 1) - 0.5) > 0.16) tip.guide = Math.round(tip.guide) + (tip.guide - Math.round(tip.guide)) * 0.35;
    rows.forEach(({ edges, normals: facings, way, skin, down }, i) => {
      const row = on(i);
      for (const edge of [0, 1]) {
        const v = next + i * 2 + edge;
        edges[edge].toArray(positions, v * 3);
        facings[edge].toArray(normals, v * 3);
        uvs.set([edge ? right : left, down], v * 2);
        for (let k = 0; k < 4; k += 1) {
          skinIndex[v * 4 + k] = skinIndex[skin * 4 + k];
          skinWeight[v * 4 + k] = skinWeight[skin * 4 + k];
        }
        strand.set([way.x, way.y, way.z, own], v * 4);
        if (row && tip) hang.set([tip.guide, row.down, tip.link], v * 3);
      }
      const v = next + i * 2;
      if (i + 1 < rows.length) indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    });
    next += rows.length * 2;
  }

  if (guides) {
    // The head carries all of it. What the rest of the body does to it is up to the guides.
    const highest = own.reduce((best, i) => (position.getY(i) > position.getY(best) ? i : best), own[0]);
    const heaviest = [0, 1, 2, 3].reduce((best, k) => (skinWeight[highest * 4 + k] > skinWeight[highest * 4 + best] ? k : best), 0);
    const bone = skinIndex[highest * 4 + heaviest];
    for (let i = 0; i < total; i += 1) {
      skinIndex.set([bone, 0, 0, 0], i * 4);
      skinWeight.set([1, 0, 0, 0], i * 4);
    }
  }

  const made = new THREE.BufferGeometry();
  if (guides) Object.assign(made.userData, { guides, plain });
  made.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  made.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  made.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  made.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(skinIndex), 4));
  made.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  made.setAttribute('strand', new THREE.BufferAttribute(strand, 4));
  made.setAttribute('hang', new THREE.BufferAttribute(hang, 3));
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
