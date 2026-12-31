/* ================================================================== */
/*  Shapes of garments that hang or are tied on: skirts with folds,    */
/*  and headbands that follow the head. Texture places are in metres,  */
/*  except on fibre, where one picture runs from waist to hem.         */
/* ================================================================== */

import * as THREE from 'three';
import type { BodyMetrics } from '../data/bodies';

/** The outline where a level plane cuts one or more meshes: how far out it is in each of `count` directions. 0 is the front, +Z. */
export function outlineAt(geometry: THREE.BufferGeometry, y: number, centreZ: number, count: number): Array<number | null> {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const index = geometry.index as THREE.BufferAttribute;
  const found: Array<number | null> = new Array<number | null>(count).fill(null);
  const ends: Array<readonly [number, number]> = [];
  for (let t = 0; t < index.count; t += 3) {
    ends.length = 0;
    for (let e = 0; e < 3; e += 1) {
      const [a, b] = [index.getX(t + e), index.getX(t + ((e + 1) % 3))];
      const [ya, yb] = [position.getY(a) - y, position.getY(b) - y];
      if (ya < 0 === yb < 0) continue;
      const u = ya / (ya - yb);
      ends.push([position.getX(a) + (position.getX(b) - position.getX(a)) * u, position.getZ(a) + (position.getZ(b) - position.getZ(a)) * u - centreZ]);
    }
    if (ends.length !== 2) continue;
    // Short steps along the cut, so that no direction it passes is missed.
    for (let i = 0; i <= 4; i += 1) {
      const x = ends[0][0] + (ends[1][0] - ends[0][0]) * (i / 4);
      const z = ends[0][1] + (ends[1][1] - ends[0][1]) * (i / 4);
      const at = Math.round((Math.atan2(x, z) / (Math.PI * 2)) * count + count) % count;
      found[at] = Math.max(found[at] ?? 0, Math.hypot(x, z));
    }
  }
  return found;
}

/** Fills the gaps in an outline from its neighbours, and evens it out as a tight band would. */
function drawnTight(outline: ReadonlyArray<number | null>, fallback: number): number[] {
  const count = outline.length;
  const filled = outline.map((own, i) => {
    for (let step = 0; own === null && step < count / 2; step += 1) {
      const [left, right] = [outline[(i - step + count) % count], outline[(i + step) % count]];
      if (left !== null || right !== null) return Math.max(left ?? 0, right ?? 0);
    }
    return own ?? fallback;
  });
  const smooth = (values: number[]) => values.map((_, i) => (values[(i + count - 1) % count] + values[i] * 2 + values[(i + 1) % count]) / 4);
  return smooth(filled);
}

const BAND = { around: 40, colours: ['#b3261e', '#1f5fa8', '#e0b22c'], tip: '#20242c' };

/** A strip of plaited palm round the head and over the hair, with any feathers standing behind it. `centre` is the middle of the band. */
export function headbandGeometry(parts: { head: THREE.BufferGeometry; hair: THREE.BufferGeometry; metrics: BodyMetrics }, band: { centre: THREE.Vector3; half: number; radius: number; color: string; feathers: number; /** How far hair may stand off the head and still go under the band, as a share of height. */ over: number }): THREE.BufferGeometry {
  const { centre, half, radius } = band;
  const { around } = BAND;
  const most = parts.metrics.height * band.over;
  const thick = parts.metrics.height * 0.0009;
  // Long hair is made of strips, and one that crosses between two places measured here must not cut through the band.
  const clear = band.over > 0.01 ? 2.6 : 1;
  const levels = [-1, 0, 1].map((side) => {
    const y = centre.y + side * half;
    const head = drawnTight(outlineAt(parts.head, y, centre.z, around), radius);
    const hair = outlineAt(parts.hair, y, centre.z, around);
    // Hair counts only where it lies close. A band pulls the rest in, and a bun is not part of it.
    return drawnTight(head.map((out, i) => out + THREE.MathUtils.clamp((hair[i] ?? 0) - out, 0, most)), radius).map((out, i) => out + thick * (out - head[i] > most * 0.1 ? clear : 1));
  });
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const colour = new THREE.Color(band.color);
  const add = (x: number, y: number, z: number, u: number, v: number, { r, g, b }: THREE.Color, shade = 1): number => {
    positions.push(x, y, z);
    colors.push(r * shade, g * shade, b * shade);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };
  // Across the strip: tucked in under the lower edge, out over the middle, and in again over the upper edge.
  const across = [[0, -1, -2.2], [0, -0.92, 1], [1, 0, 2], [2, 0.92, 1], [2, 1, -2.2]] as const;
  for (let i = 0; i <= around; i += 1) {
    const angle = (i / around) * Math.PI * 2;
    for (const [level, side, out] of across) {
      const r = levels[level][i % around] + out * thick;
      add(Math.sin(angle) * r, side * half, Math.cos(angle) * r, (i / around) * 3, (side + 1) * 0.34 + 0.02, colour);
    }
  }
  for (let i = 0; i < around; i += 1) {
    for (let k = 0; k + 1 < across.length; k += 1) {
      const a = i * across.length + k;
      const b = a + across.length;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const { feathers } = band;
  const tip = new THREE.Color(BAND.tip);
  const [out, along, wide] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let f = 0; f < feathers; f += 1) {
    const share = feathers > 1 ? f / (feathers - 1) : 0.5;
    const angle = Math.PI * (0.45 + 1.1 * share);
    const r = levels[2][Math.round((angle / (Math.PI * 2)) * around) % around];
    out.set(Math.sin(angle), 0, Math.cos(angle));
    // The middle ones are the tail feathers: longest, and most upright.
    const tall = Math.sin(Math.PI * share);
    const length = radius * (0.85 + 0.75 * tall + 0.12 * Math.sin(f * 5.1));
    const width = radius * (0.12 + 0.02 * Math.sin(f * 3.3));
    wide.set(out.z, 0, -out.x);
    const vane = new THREE.Color(BAND.colours[f % 3]);
    const steps = 6;
    let last: number[] = [];
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const half2 = width * Math.min(1, t * 5 + 0.15) * Math.sqrt(Math.max(0, 1 - t ** 5));
      along.copy(out).multiplyScalar(r + thick + length * (0.1 * t + 0.3 * t * t)).setY(-half * 0.4 + length * (t - 0.1 * t * t));
      const shade = vane.clone().lerp(tip, THREE.MathUtils.smoothstep(t, 0.72, 0.95));
      // A feather is a shallow roof with the shaft as its ridge.
      const row = [-1, 0, 1].map((side) => add(along.x + wide.x * half2 * side + out.x * (side === 0 ? width * 0.25 : 0), along.y, along.z + wide.z * half2 * side + out.z * (side === 0 ? width * 0.25 : 0), 0.3 + side * 0.02, 0.2 + t * 0.6, shade, side === 0 ? 1.25 : 1));
      if (last.length) for (const k of [0, 1]) indices.push(last[k], last[k + 1], row[k], last[k + 1], row[k + 1], row[k]);
      last = row;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface Hang {
  top: number;
  length: number;
  halfX: number;
  halfZ: number;
  centreZ: number;
  flare: number;
  /** Fibre hangs in many fine ridges. Cloth falls in a few deep folds, with one edge wrapped over. */
  fibre: boolean;
  /** Drawn in round someone who sits astride, with shallow folds. */
  close?: boolean;
}

/** One corner of a skirt. `t` runs from the waist, 0, to the hem, 1. */
export interface Corner {
  x: number;
  y: number;
  z: number;
  t: number;
  u: number;
  v: number;
  /** How much light gets to it, 0 to 1. Folds are darker where they go in. */
  light: number;
}

const SKIRT = { around: 60, down: 9 };
/** How far past a full turn the wrapped edge goes, and where it ends, as an angle from the front. */
const WRAP = { over: 0.11, ends: 0.75 };

/** How far out a fold stands, -1 to 1. Uneven, so no two folds are alike. */
function fold(angle: number, fibre: boolean): number {
  if (fibre) return 0.5 * Math.sin(angle * 13 + 1.3 * Math.sin(angle * 2)) + 0.35 * Math.sin(angle * 5 + 0.8);
  const wave = 0.55 * Math.sin(angle * 8 + 1.1 * Math.sin(angle * 2 + 0.7)) + 0.35 * Math.sin(angle * 5 + 2.1) + 0.2 * Math.sin(angle * 13 + 0.4);
  // Cloth bends sharply where it folds in, and rounds out where it stands.
  return wave > 0 ? wave : wave * 1.35;
}

/** The corners of a skirt, ring by ring from the waist, and its triangles. The sheet is open and overlaps itself, as a wrapped cloth does. */
export function hangSkirt({ top, length, halfX, halfZ, centreZ, flare, fibre, close = false }: Hang): { corners: Corner[]; indices: number[] } {
  const { around, down } = SKIRT;
  const corners: Corner[] = [];
  const indices: number[] = [];
  const size = (halfX + halfZ) / 2;
  const girth = Math.PI * 2 * size;
  for (let r = 0; r < down; r += 1) {
    const t = r / (down - 1);
    // Gathered at the waist, hanging nearly straight below the hips.
    const grow = 1 + (flare - 1) * (0.35 * t + 0.65 * Math.sin((t * Math.PI) / 2));
    const deep = size * (fibre ? 0.05 : 0.15) * (close ? 0.3 : 1) * (0.1 + 0.9 * t ** 0.8);
    for (let s = 0; s <= around; s += 1) {
      const share = s / around;
      const turn = share * (1 + WRAP.over);
      const angle = WRAP.ends - turn * Math.PI * 2;
      const lap = THREE.MathUtils.smoothstep(turn, 0.86, 1) * size * 0.045;
      const stands = fold(angle, fibre);
      const out = stands * deep + lap;
      // A rolled waistband.
      const roll = r === 0 ? -0.05 : r === 1 ? 0.03 : 0;
      const x = Math.sin(angle) * (halfX * (grow + roll) + out);
      const z = Math.cos(angle) * (halfZ * (grow + roll) + out);
      const hem = fibre ? 0 : 0.022 * Math.sin(angle * 3 + 1) + 0.012 * fold(angle, false) - (turn > 1 ? 0.05 * (turn - 1) * 9 : 0);
      corners.push({ x, y: top - length * (t + hem * t * t), z: centreZ + z, t, u: fibre ? turn * 3 : turn * girth, v: fibre ? 0.98 - t * 0.9 : -t * length, light: 1 - THREE.MathUtils.smoothstep(-stands, -0.5, 0.9) * (fibre ? 0.3 : 0.5) * (0.35 + 0.65 * t) });
    }
  }
  const row = around + 1;
  for (let r = 0; r < down - 1; r += 1) {
    for (let s = 0; s < around; s += 1) {
      const a = r * row + s;
      indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  return { corners, indices };
}
