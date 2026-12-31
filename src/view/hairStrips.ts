/* ================================================================== */
/*  Long hair as strips laid over the head in layers, the way games    */
/*  make hair up close. Each strip carries a picture of some hundred   */
/*  strands with gaps between them (tools/draw_hair.py), follows the   */
/*  smooth shell down from its root, and hangs free past the hem.      */
/* ================================================================== */

import * as THREE from 'three';
import type { Flow, HeadPlace } from './hairStrands';
import { seeded } from './skinDetail';

const SHEET = 1024;
const across = (left: number, width: number): readonly [number, number] => [(left + 2) / SHEET, (left + width - 2) / SHEET];
/** How far down the sheet the strips reach. */
const TALL = 512 / 1280;

export const LONG = {
  /** Where the shell's own picture is, from side to side. */
  shell: across(16, 120),
  /** How much light reaches the shell under the strips, 0 to 1. */
  under: 0.35,
  /** How far the shell draws back under them, in metres on a head of average size. */
  inside: 0.0035,
};

/** The same places as in tools/draw_hair.py. */
const FULL = [across(156, 80), across(240, 80), across(324, 80)];
const WISPY = [across(408, 50), across(460, 50)];

interface Layer {
  strips: number;
  /** Roots lie between these heights over the middle of the skull, and this close to the parting. In metres on a head of average size, like everything here. */
  from: number;
  to: number;
  parting: number;
  wide: number;
  /** How far strips stand off the shell near the root, and by how much more at the tip. */
  lift: number;
  loose: number;
  /** How much light gets down to this layer. */
  open: number;
  pictures: ReadonlyArray<readonly [number, number]>;
}

const LAYERS: readonly Layer[] = [
  { strips: 46, from: -0.05, to: 0.05, parting: 1, wide: 0.034, lift: 0.002, loose: 0.003, open: 0.62, pictures: FULL },
  { strips: 56, from: 0.02, to: 0.09, parting: 1, wide: 0.032, lift: 0.0032, loose: 0.006, open: 0.82, pictures: FULL },
  { strips: 78, from: 0.0, to: 1, parting: 0.012, wide: 0.029, lift: 0.0044, loose: 0.009, open: 1, pictures: FULL },
  { strips: 22, from: 0.0, to: 1, parting: 0.05, wide: 0.022, lift: 0.0054, loose: 0.02, open: 1, pictures: WISPY },
];
/** Fine short hairs along the hairline, so that it does not start like the edge of a cap. */
const HAIRLINE = { strips: 34, long: 0.075, wide: 0.014, out: 0.005, lift: 0.0012 };

const STEP = 0.034;
const MOST_ROWS = 24;
const DOWN = new THREE.Vector3(0, -1, 0);

export interface Ribbon {
  left: number;
  right: number;
  rows: Array<{
    edges: [THREE.Vector3, THREE.Vector3];
    normals: [THREE.Vector3, THREE.Vector3];
    /** Which way the strands run. Its length says how much light gets there. */
    way: THREE.Vector3;
    /** The point of the shell it moves with. */
    skin: number;
    /** Place in the picture, from the top. */
    down: number;
  }>;
}

interface Shell {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  /** The points of the shell that are hair of the head, not brows or lashes. */
  own: readonly number[];
  flow: Flow;
  head: HeadPlace;
  lowest: number;
}

interface Laying {
  root: number;
  /** Stops after this many metres. Without it, it goes on to the hem. */
  long?: number;
  /** How far past the hem it hangs. */
  past: number;
  wide: number;
  lift: number;
  loose: number;
  open: number;
  picture: readonly [number, number];
  /** Moves the root out over the skin. */
  start?: THREE.Vector3;
}

export function layStrips({ position, normal, own, flow, head, lowest }: Shell): Ribbon[] {
  const { middle, size } = head;
  const random = seeded(4127);
  const at = (i: number, into = new THREE.Vector3()) => into.fromBufferAttribute(position, i);
  const facingOf = (i: number, into = new THREE.Vector3()) => into.fromBufferAttribute(normal, i).normalize();
  const nearest = ({ x, y, z }: THREE.Vector3): number => {
    let [best, gap] = [own[0], Infinity];
    for (const i of own) {
      const away = (position.getX(i) - x) ** 2 + (position.getY(i) - y) ** 2 + (position.getZ(i) - z) ** 2;
      if (away < gap) [best, gap] = [i, away];
    }
    return best;
  };

  function lay({ root, long, past, wide, lift, loose, open, picture, start }: Laying): Ribbon {
    const step = (long ? long / 6 : STEP) * size;
    const path: Array<{ at: THREE.Vector3; facing: THREE.Vector3; way: THREE.Vector3; skin: number }> = [];
    const here = start?.clone() ?? at(root);
    const facing = facingOf(root);
    let skin = root;
    let hanging = 0;
    let gone = 0;
    const drift = (random() - 0.5) * 0.22;
    while (path.length < MOST_ROWS) {
      const way = hanging > 0 ? DOWN.clone() : flow(here, facing);
      way.addScaledVector(new THREE.Vector3().crossVectors(way, facing), drift * Math.sin(path.length * 0.7)).normalize();
      path.push({ at: here.clone(), facing: facing.clone(), way, skin });
      if (long && gone >= long * size - 1e-6) break;
      if (hanging > 0 && hanging >= past) break;
      // Below the head hair runs straight, and needs fewer corners.
      const stride = (!long && !hanging && here.y < middle.y - 0.09 * size ? 2.2 : 1) * (hanging > 0 ? Math.min(step, Math.max(0.004, past - hanging)) : step);
      here.addScaledVector(way, stride);
      gone += stride;
      if (hanging > 0) {
        hanging += stride;
        continue;
      }
      const under = nearest(here);
      const beside = here.clone().sub(at(under));
      const above = facingOf(under).dot(beside);
      if (here.y < lowest + 0.012 * size || (!long && beside.addScaledVector(facingOf(under), -above).length() > 0.02 * size)) {
        hanging = 1e-4;
        // Nobody looks out through a curtain.
        const face = here.z > middle.z + 0.035 * size && here.y > middle.y - 0.12 * size;
        if (past <= 0 || face) break;
        if (here.z > middle.z - 0.02 * size) past *= 0.3;
        continue;
      }
      here.addScaledVector(facingOf(under), -above);
      facing.lerp(facingOf(under), 0.7).normalize();
      skin = under;
    }
    // The shell has corners. A strand does not.
    for (let turn = 0; turn < 2; turn += 1) for (let i = 1; i + 1 < path.length; i += 1) path[i].at.multiplyScalar(2).add(path[i - 1].at).add(path[i + 1].at).multiplyScalar(0.25);
    const half = (wide * size * (0.8 + 0.4 * random())) / 2;
    const flip = random() < 0.5;
    const side = new THREE.Vector3();
    const rows = path.map(({ at: spot, facing: out, way, skin: moves }, i) => {
      const t = path.length > 1 ? i / (path.length - 1) : 0;
      side.crossVectors(way, out).normalize();
      const height = (lift * Math.min(1, 0.35 + i * 0.5) + loose * t * t) * size;
      const narrow = half * (1 - 0.3 * t * t);
      const edge = (k: number) => spot.clone().addScaledVector(out, height).addScaledVector(side, k * narrow);
      // Rounded a little, so that a strip is not a flat card to the light.
      const round = (k: number) => out.clone().addScaledVector(side, k * 0.4).normalize();
      return { edges: [edge(-1), edge(1)] as [THREE.Vector3, THREE.Vector3], normals: [round(-1), round(1)] as [THREE.Vector3, THREE.Vector3], way: way.clone().multiplyScalar(open), skin: moves, down: (0.002 + 0.996 * t) * TALL };
    });
    const [left, right] = flip ? [picture[1], picture[0]] : picture;
    return { left, right, rows };
  }

  const ribbons: Ribbon[] = [];
  const spot = new THREE.Vector3();
  for (const { strips, from, to, parting, pictures, wide, lift, loose, open } of LAYERS) {
    const roots = own.filter((i) => {
      at(i, spot);
      const high = (spot.y - middle.y) / size;
      return high > from && high < to && Math.abs(spot.x) < parting * size;
    });
    const taken: THREE.Vector3[] = [];
    for (let n = 0; n < strips && roots.length; n += 1) {
      // Of a few places, the one furthest from the roots there are already, so that no spot is left bare.
      let [root, best] = [roots[0], -1];
      for (let tries = 0; tries < 14; tries += 1) {
        const one = roots[Math.floor(random() * roots.length)];
        const gap = taken.reduce((least, other) => Math.min(least, other.distanceToSquared(at(one, spot))), Infinity);
        if (gap > best) [root, best] = [one, gap];
      }
      taken.push(at(root));
      ribbons.push(lay({ root, past: (0.005 + 0.06 * random() ** 2) * size, wide, lift: lift * (0.7 + 0.6 * random()), loose: loose * random(), open, picture: pictures[n % pictures.length] }));
    }
  }
  // The hairline is the foremost of the shell, from one temple to the other.
  const reach = 0.062 * size;
  for (let n = 0; n < HAIRLINE.strips; n += 1) {
    const x = (((n + 0.5) / HAIRLINE.strips) * 2 - 1) * reach;
    let [root, front] = [-1, -Infinity];
    for (const i of own) {
      at(i, spot);
      if (Math.abs(spot.x - x) > 0.005 * size || spot.y < middle.y + 0.01 * size) continue;
      const forward = spot.z - spot.y * 0.5;
      if (forward > front) [root, front] = [i, forward];
    }
    if (root < 0) continue;
    const start = at(root).addScaledVector(new THREE.Vector3(0, -0.7, 0.5), HAIRLINE.out * size * random());
    ribbons.push(lay({ root, start, long: HAIRLINE.long * (0.7 + 0.6 * random()), past: 0, wide: HAIRLINE.wide, lift: HAIRLINE.lift, loose: 0.002, open: 1, picture: WISPY[n % 2] }));
  }
  return ribbons;
}
