/* ================================================================== */
/*  Lashes one by one. The model has them painted on four cards, which */
/*  close up are a thick black fringe. The cards still say where they   */
/*  grow and how far they reach: each lash here runs over its card from */
/*  root to tip, and the card itself is left out.                       */
/* ================================================================== */

import * as THREE from 'three';
import { seeded } from './skinDetail';

/** Where the cards are in the hair sheet, in dots, and the size of the sheet. scripts/packBodies.mjs puts them there. */
const CARDS = { left: 520, right: 776, top: 1032, width: 1024, height: 1280 };
/** A lash has this for its second texture coordinate. Nothing in the sheet does. */
export const LASH = 2;

const UPPER = { count: 84, long: 0.88, most: 0.0088, wide: 0.00034, fan: 8 };
const LOWER = { count: 42, long: 0.62, most: 0.005, wide: 0.00022, fan: 8 };
/** Lashes leave the lid a little lower than the cards and then curl up, as shares of their length. */
const CURL = { most: 0.42, least: 0.16 };
/** Pieces from root to tip. */
const PIECES = 3;
/** How many points a lash has, root first. They follow each other. */
export const PER_LASH = PIECES * 2 + 1;

type Spot = readonly [corners: readonly number[], shares: readonly number[]];

/** One card, as triangles laid out flat on the sheet. */
class Card {
  readonly left: number;
  readonly right: number;

  constructor(private readonly triangles: ReadonlyArray<readonly number[]>, private readonly flat: (i: number) => readonly [number, number]) {
    const across = triangles.flat().map((i) => flat(i)[0]);
    this.left = Math.min(...across);
    this.right = Math.max(...across);
  }

  /** Where the card starts and ends, going down the sheet at `u`. */
  span(u: number): [number, number] | null {
    let [low, high] = [Infinity, -Infinity];
    for (const corners of this.triangles) {
      corners.forEach((i, k) => {
        const [a, b] = [this.flat(i), this.flat(corners[(k + 1) % 3])];
        if (a[0] === b[0] || Math.min(a[0], b[0]) > u || Math.max(a[0], b[0]) < u) return;
        const v = a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
        [low, high] = [Math.min(low, v), Math.max(high, v)];
      });
    }
    return low < high ? [low, high] : null;
  }

  /** The point of the card at a place on the sheet, as shares of three corners. */
  at(u: number, v: number): Spot {
    let best: Spot = [this.triangles[0], [1, 0, 0]];
    let worst = Infinity;
    for (const corners of this.triangles) {
      const [[ax, ay], [bx, by], [cx, cy]] = corners.map(this.flat);
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-6) continue;
      const b = ((u - ax) * (cy - ay) - (cx - ax) * (v - ay)) / area;
      const c = ((bx - ax) * (v - ay) - (u - ax) * (by - ay)) / area;
      const out = Math.max(0, -b, -c, b + c - 1);
      if (out < worst) {
        [best, worst] = [[corners, [1 - b - c, b, c]], out];
        if (out === 0) break;
      }
    }
    return best;
  }
}

/** The same hair with lashes in place of the lash cards. Without cards it comes back as it is. */
export function withLashes(hair: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = hair.index as THREE.BufferAttribute;
  const uv = hair.attributes.uv;
  const position = hair.attributes.position;
  const blink = hair.morphAttributes.position?.find((shape) => shape.name === 'blink');
  const flat = (i: number): readonly [number, number] => [uv.getX(i) * CARDS.width, uv.getY(i) * CARDS.height];
  const onCard = (i: number): boolean => {
    const [u, v] = flat(i);
    return v > CARDS.top && u >= CARDS.left && u < CARDS.right;
  };
  const kept: number[] = [];
  const cards = new Map<number, number[][]>();
  // Triangles that share a corner are on the same card.
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    let at = i;
    while (parent.has(at) && parent.get(at) !== at) at = parent.get(at) as number;
    return at;
  };
  const triangles: number[][] = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (!corners.every(onCard)) {
      kept.push(...corners);
      continue;
    }
    triangles.push(corners);
    parent.set(find(corners[0]), find(corners[2]));
    parent.set(find(corners[1]), find(corners[2]));
  }
  if (triangles.length === 0 || !blink) return hair;
  for (const corners of triangles) {
    const key = find(corners[0]);
    cards.set(key, [...(cards.get(key) ?? []), corners]);
  }

  const random = seeded(41);
  const spots: Array<{ spot: Spot; move: THREE.Vector3; facing: THREE.Vector3 }> = [];
  const added: number[] = [];
  const point = ([corners, shares]: Spot): THREE.Vector3 => corners.reduce((sum, i, k) => sum.addScaledVector(new THREE.Vector3().fromBufferAttribute(position, i), shares[k]), new THREE.Vector3());
  for (const parts of cards.values()) {
    const card = new Card(parts, flat);
    const upper = parts.flat().reduce((sum, i) => sum - blink.getY(i), 0) / parts.length > 0.003;
    const { count, long, most, wide, fan } = upper ? UPPER : LOWER;
    const [middle, half] = [(card.left + card.right) / 2, (card.right - card.left) / 2];
    for (let n = 0; n < count; n += 1) {
      const u = THREE.MathUtils.lerp(card.left + 3, card.right - (upper ? 20 : 8), (n + 0.2 + random() * 0.6) / count);
      const span = card.span(u);
      if (!span) continue;
      // The edge of the lid is at the lower side of an upper card and the upper side of a lower one.
      const [root, tip] = upper ? [span[1], span[0]] : span;
      const vary = 0.62 + 0.38 * random();
      const whole = point(card.at(u, root)).distanceTo(point(card.at(u, root + (tip - root) * long)));
      // The card runs on past the corner of the eye, where lashes get shorter again.
      const outside = THREE.MathUtils.smoothstep(Math.abs(u - middle) / half, 0.55, 1);
      const reach = (tip - root) * long * vary * Math.min(1, (most * (1 - 0.5 * outside)) / Math.max(whole, 1e-6));
      // They fan out to both sides, and some lean against their neighbours.
      const lean = ((u - middle) / half) * fan + (random() - 0.5) * 7;
      const path = Array.from({ length: PIECES + 1 }, (_, k) => {
        const t = k / PIECES;
        const spot = card.at(u + lean * t * t, root + reach * t);
        return { spot, at: point(spot), t };
      });
      const along = path[PIECES].at.clone().sub(path[0].at);
      const size = along.length();
      along.normalize();
      // Turned any way about its own length, so that there is something to see from every side.
      const across = new THREE.Vector3(1, 0, 0).addScaledVector(along, -along.x).normalize().applyAxisAngle(along, (random() - 0.5) * 2);
      const up = new THREE.Vector3(0, upper ? 1 : -1, 0);
      const first = position.count + spots.length;
      for (const { spot, t } of path) {
        const width = wide * (0.8 + random() * 0.3) * (1 - 0.85 * t * t);
        for (const edge of t < 1 ? [-0.5, 0.5] : [0]) spots.push({ spot, move: across.clone().multiplyScalar(width * edge).addScaledVector(up, size * (CURL.most * t * t - CURL.least * t)), facing: up });
      }
      for (let k = 0; k < PIECES; k += 1) {
        const v = first + k * 2;
        added.push(v, v + 1, v + 2);
        // The last piece runs out to a point.
        if (k < PIECES - 1) added.push(v + 1, v + 3, v + 2);
      }
    }
  }

  const grown = (source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, each: (values: number[], spot: number) => number[]): THREE.BufferAttribute => {
    const size = source.itemSize;
    const values = new Float32Array((source.count + spots.length) * size);
    for (let i = 0; i < source.count; i += 1) for (let k = 0; k < size; k += 1) values[i * size + k] = source.getComponent(i, k);
    spots.forEach(({ spot: [corners, shares] }, n) => {
      const mixed = Array.from({ length: size }, (_, k) => corners.reduce((sum, i, c) => sum + source.getComponent(i, k) * shares[c], 0));
      values.set(each(mixed, n), (source.count + n) * size);
    });
    const made = new THREE.BufferAttribute(values, size);
    made.name = source.name;
    return made;
  };
  const made = new THREE.BufferGeometry();
  const nearest = (n: number): number => spots[n].spot[0][0];
  const copyOf = (name: string) => (_: number[], n: number): number[] => [0, 1, 2, 3].map((k) => hair.attributes[name].getComponent(nearest(n), k));
  for (const [name, attribute] of Object.entries(hair.attributes)) {
    if (name === 'position') made.setAttribute(name, grown(attribute, (v, n) => spots[n].move.clone().add(new THREE.Vector3(...(v as [number, number, number]))).toArray()));
    else if (name === 'normal') made.setAttribute(name, grown(attribute, (_, n) => spots[n].facing.toArray()));
    else if (name === 'uv') made.setAttribute(name, grown(attribute, () => [0, LASH]));
    else if (name === 'skinIndex') {
      const bones = grown(attribute, copyOf(name));
      made.setAttribute(name, new THREE.BufferAttribute(Uint8Array.from(bones.array), 4));
    } else made.setAttribute(name, grown(attribute, name === 'skinWeight' ? copyOf(name) : (v) => v));
  }
  made.setIndex([...kept, ...added]);
  made.morphTargetsRelative = hair.morphTargetsRelative;
  made.morphAttributes.position = (hair.morphAttributes.position ?? []).map((shape) => grown(shape as THREE.BufferAttribute, (v) => v));
  made.boundingSphere = hair.boundingSphere;
  return made;
}
