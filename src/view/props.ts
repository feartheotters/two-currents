/* ================================================================== */
/*  Household things, each built once at the origin with its base at   */
/*  y = 0 and its length along x. furnish.ts puts copies in the world. */
/*  Pots, baskets, food, tools, looms, racks, the kiln.                */
/* ================================================================== */

import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DecorKind } from '../sim/decor';
import { hullGeometry, paddle } from './canoe';
import { Batch, Surface3, chance, loose, lashing, log, rgb, tint, tube, turned, v3, type Rgb } from './geo';
import { WOOD } from './houses';
import type { Stuff } from './materials';
import { weaponRack } from './weaponModels';

type Kit = Batch<Stuff>;
type Profile = ReadonlyArray<readonly [number, number, number]>;

/* ------------------------------ Pottery ---------------------------- */

/** Rows of the painted atlas, from tools/draw_textures.py. */
export const PAINT = { spirals: 0, frets: 1, lattice: 2, plain: 3, sooty: 4, gourd: 5 } as const;
const ROW = 170 / 1024;

/**
 * A pot from its outline, base to rim: [radius, height, how far down its row of paint].
 * The inside is the same outline a little smaller, and dark.
 */
export function pot(outline: Profile, row: number, scale = 1, sides = 18): THREE.BufferGeometry {
  const outer = turned(outline.map(([r, y]) => [r * scale, y * scale]), sides);
  const uv = outer.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - ROW * (row + 0.015 + outline[i % outline.length][2] * 0.97));
  tint(outer, '#ffffff', 0.72);
  const wall = 0.014;
  const rim = outline[outline.length - 1];
  const inner = turned([[rim[0] * scale, rim[1] * scale], ...outline.slice(2).reverse().map(([r, y]): [number, number] => [Math.max(0.001, r * scale - wall), y * scale - 0.006]), [0.001, outline[1][1] * scale + 0.02]], sides);
  const inside = inner.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < inside.count; i += 1) inside.setY(i, 1 - ROW * (PAINT.plain + 0.5));
  tint(inner, '#4a3a30', 0.4);
  return merged([outer, inner]);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return BufferGeometryUtils.mergeGeometries(parts, false);
}

/** A storage jar: narrow foot, wide shoulder, short neck and a rolled lip. */
const JAR: Profile = [[0.001, 0, 0.8], [0.12, 0, 0.8], [0.19, 0.04, 0.95], [0.305, 0.2, 0.8], [0.385, 0.4, 0.97], [0.4, 0.52, 0.7], [0.37, 0.66, 0.4], [0.285, 0.79, 0.14], [0.225, 0.85, 0.1], [0.215, 0.9, 0.07], [0.25, 0.965, 0.03], [0.275, 0.985, 0.0]];
export const COOKPOT: Profile = [[0.001, 0, 1], [0.09, 0.0, 0.98], [0.17, 0.05, 0.8], [0.205, 0.13, 0.55], [0.19, 0.2, 0.3], [0.165, 0.235, 0.12], [0.185, 0.27, 0.0]];
export const BOWL: Profile = [[0.001, 0.0, 0.95], [0.07, 0.0, 0.9], [0.14, 0.03, 0.75], [0.19, 0.08, 0.4], [0.205, 0.12, 0.04], [0.2, 0.128, 0.0]];
export const BOTTLE: Profile = [[0.001, 0, 0.95], [0.06, 0.0, 0.92], [0.115, 0.06, 0.75], [0.12, 0.12, 0.55], [0.085, 0.185, 0.3], [0.045, 0.23, 0.12], [0.04, 0.28, 0.06], [0.055, 0.31, 0.0]];

const PAINTED = [PAINT.spirals, PAINT.frets, PAINT.lattice] as const;
const painted = (seed: number): number => PAINTED[Math.floor(chance(seed) * 3)];

function jarBig(kit: Kit, seed: number): void {
  kit.add('pottery', pot(JAR, painted(seed), 0.82, 22));
  // A gourd bowl upside down for a lid, now and then.
  if (chance(seed + 1) > 0.45) kit.add('pottery', pot(BOWL, PAINT.gourd, 1.12).rotateX(Math.PI).translate(0, 0.93, 0));
}

function jarTrio(kit: Kit, seed: number): void {
  kit.add('pottery', pot(JAR, painted(seed), 0.74, 20).rotateY(seed).translate(-0.16, 0, -0.1));
  kit.add('pottery', pot(JAR, chance(seed + 2) > 0.5 ? PAINT.plain : painted(seed + 5), 0.5, 18).translate(0.33, 0, -0.06));
  kit.add('pottery', pot(BOTTLE, painted(seed + 7), 1.05, 14).translate(0.1, 0, 0.3));
  kit.add('pottery', pot(BOWL, painted(seed + 3), 0.9, 16).translate(-0.34, 0, 0.3));
}

/** Three stones, a sooty pot over the fire, a griddle and a bowl beside it. */
function cookSet(kit: Kit, seed: number): void {
  kit.add('pottery', pot(COOKPOT, PAINT.sooty, 1.2, 18).translate(0, 0.27, 0));
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    kit.add('rock', stone(seed + i, 0.12).scale(1, 1.25, 1).translate(Math.cos(a) * 0.21, 0.12, Math.sin(a) * 0.21));
  }
  kit.add('pottery', pot(BOWL, painted(seed), 0.95, 16).translate(0.3, 0, 0.82));
  kit.add('pottery', pot(BOWL, PAINT.gourd, 0.62, 12).translate(-0.08, 0, 0.93));
  // A clay griddle for manioc bread, leaning by the wall side.
  kit.add('pottery', pot([[0.001, 0, 0.6], [0.24, 0, 0.7], [0.29, 0.015, 0.8], [0.3, 0.035, 0.9]], PAINT.sooty, 1, 20).translate(0.66, 0.045, -0.5));
}

function potsDrying(kit: Kit, seed: number): void {
  kit.add('weave', groundMat(1.9, 0.95, seed, '#b89a6a'));
  const kinds: Array<[Profile, number]> = [[JAR, 0.42], [COOKPOT, 0.95], [BOWL, 0.95], [BOTTLE, 1], [BOWL, 0.75], [COOKPOT, 0.8]];
  kinds.forEach(([outline, scale], i) => {
    // Some are painted and waiting for the fire, some are still bare clay.
    const row = chance(seed + i) > 0.55 ? painted(seed + i) : PAINT.plain;
    const made = pot(outline, row, scale, 16).rotateY(i).translate(-0.7 + (i % 3) * 0.68 + (chance(seed + i * 2) - 0.5) * 0.1, 0.036, (i < 3 ? -0.22 : 0.24) + (chance(seed + i * 3) - 0.5) * 0.08);
    if (row === PAINT.plain) loose('unfired_pot', [made]);
    kit.add('pottery', made);
  });
}

/* ------------------------------ Stones ----------------------------- */

/** A river stone: a ball pushed in and out, smooth enough to have been handled. */
export function stone(seed: number, radius: number): THREE.BufferGeometry {
  const [around, up] = [11, 7];
  const geometry = new THREE.SphereGeometry(1, around, up);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    const lumps = 0.16 * Math.sin(p.x * 2.6 + seed) * Math.cos(p.y * 2.9 - seed * 1.3) + 0.09 * Math.sin(p.z * 5.1 + seed * 2.1 + p.x * 3);
    p.multiplyScalar(radius * (1 + lumps));
    position.setXYZ(i, p.x * (0.9 + chance(seed + 1) * 0.35), p.y * 0.72, p.z);
    uv.setXY(i, uv.getX(i) + chance(seed), uv.getY(i) * 0.5 + chance(seed + 3));
  }
  geometry.computeVertexNormals();
  // The first and last columns meet, so they share their normals.
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  for (let j = 0; j <= up; j += 1) {
    const [first, last] = [j * (around + 1), j * (around + 1) + around];
    p.set(normal.getX(first) + normal.getX(last), normal.getY(first) + normal.getY(last), normal.getZ(first) + normal.getZ(last)).normalize();
    normal.setXYZ(first, p.x, p.y, p.z);
    normal.setXYZ(last, p.x, p.y, p.z);
  }
  return tint(geometry, new THREE.Color().setHSL(0.08, 0.1, 0.5 + chance(seed + 2) * 0.2), 0.55);
}

/* ------------------------------ Weaving ---------------------------- */

/** A basket: flared wall, coiled rim, and a dark weave inside. */
export function basket(kit: Kit, radius: number, height: number, seed: number, color = '#ffffff', y = 0, x = 0, z = 0, thing?: string): void {
  const wall = turned([[0.001, 0.004], [radius * 0.74, 0], [radius * 0.86, height * 0.25], [radius * 0.96, height * 0.6], [radius, height]], 20);
  const uv = wall.attributes.uv as THREE.BufferAttribute;
  const position = wall.attributes.position as THREE.BufferAttribute;
  const around = Math.max(2, Math.round((radius * 6.28) / 0.55));
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * around, position.getY(i) / 0.155 + (position.getY(i) < 0.01 ? Math.hypot(position.getX(i), position.getZ(i)) * 3 : 0));
  tint(wall, color, 0.6).translate(x, y, z);
  const ring = (r: number, h: number, thick: number) => tube(Array.from({ length: 19 }, (_, i) => v3(x + Math.cos((i / 18) * Math.PI * 2) * r, y + h, z + Math.sin((i / 18) * Math.PI * 2) * r)), thick, { sides: 5, tile: 0.22, seed, color: '#c9a878' });
  const rings = [ring(radius, height, 0.013), ring(radius * 0.78, 0.012, 0.012)];
  if (thing) loose(thing, [wall, ...rings]);
  kit.add('weave', wall);
  kit.add('rope', ...rings);
}

/** A heap of round things. `sizes` are radii; the heap is about `spread` wide. */
export function heap(count: number, spread: number, size: number, colors: readonly string[], seed: number, stretch = 1): THREE.BufferGeometry[] {
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2.4;
    const r = spread * Math.sqrt((i + 0.4) / count);
    const y = (1 - (r / spread) ** 2) * spread * 0.55;
    const fruit = new THREE.SphereGeometry(size * (0.85 + chance(seed + i) * 0.3), 6, 4).scale(1, stretch, 1);
    return tint(fruit, colors[Math.floor(chance(seed + i * 3) * colors.length)], 0.62)
      .rotateX(chance(seed + i) * 3)
      .rotateY(i)
      .translate(Math.cos(a) * r, y, Math.sin(a) * r);
  });
}

const FRUIT: ReadonlyArray<{ colors: string[]; size: number; stretch: number; count: number }> = [
  { colors: ['#d4662a', '#c24a22', '#dd8a34'], size: 0.042, stretch: 1.25, count: 30 }, // peach palm
  { colors: ['#c98a28', '#a8542a', '#d6a838', '#8a4a28'], size: 0.062, stretch: 1.8, count: 14 }, // cacao pods
  { colors: ['#2c1a33', '#3a2240', '#241628'], size: 0.024, stretch: 1, count: 40 }, // açaí
  { colors: ['#7a8f3a', '#94a045', '#6a7c30'], size: 0.055, stretch: 1.2, count: 18 }, // guava
];

function basketFruit(kit: Kit, seed: number): void {
  basket(kit, 0.25, 0.24, seed);
  const kind = FRUIT[Math.floor(chance(seed) * FRUIT.length)];
  kit.add('leaf', ...heap(kind.count, 0.215, kind.size, kind.colors, seed, kind.stretch).map((g) => g.translate(0, 0.19, 0)));
}

/** Manioc roots: long, brown and tapered. */
function basketRoots(kit: Kit, seed: number): void {
  basket(kit, 0.29, 0.2, seed, '#d8c4a4');
  for (let i = 0; i < 11; i += 1) {
    const a = i * 1.1 + seed;
    const y = 0.16 + (i % 4) * 0.045;
    const r = 0.13 * chance(seed + i);
    const dir = v3(Math.cos(a), 0.06, Math.sin(a)).multiplyScalar(0.17 + chance(i + seed) * 0.05);
    const c = v3(Math.cos(a + 1.6) * r, y, Math.sin(a + 1.6) * r);
    const root = log(c.clone().sub(dir), c.clone().add(dir), 0.034, { sides: 6, taper: 0.45, bend: 0.02, seed: seed + i, color: '#8a6a52', ends: '#d8cbb4', tile: 0.5 });
    // The ones on top.
    if (i % 4 === 3) loose('manioc_root', [root], dir);
    kit.add('bark', root);
  }
}

function basketStack(kit: Kit, seed: number): void {
  basket(kit, 0.29, 0.3, seed, '#e8d4b0');
  basket(kit, 0.235, 0.22, seed + 1, '#c9a070', 0.17, 0, 0, 'carry_basket');
  basket(kit, 0.17, 0.2, seed + 2, '#f0e0c0', 0, 0.42, 0.12);
}

function hangingBasket(kit: Kit, seed: number): void {
  basket(kit, 0.21, 0.19, seed, '#d9bd8e', -0.95);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    kit.add('rope', tube([v3(Math.cos(a) * 0.21, -0.76, Math.sin(a) * 0.21), v3(0, -0.3, 0)], 0.007, { sides: 4, tile: 0.2 }));
  }
  kit.add('rope', tube([v3(0, -0.3, 0), v3(0, 0.08, 0)], 0.009, { sides: 4, tile: 0.2 }));
  kit.add('leaf', ...heap(12, 0.16, 0.04, ['#b5402a', '#c95a2a', '#d98a2e'], seed, 1.5).map((g) => g.translate(0, -0.8, 0)));
}

function hangingGourds(kit: Kit, seed: number): void {
  for (let i = 0; i < 4; i += 1) {
    const drop = 0.35 + chance(seed + i) * 0.45;
    const x = -0.2 + i * 0.14;
    const z = (chance(seed + i * 2) - 0.5) * 0.16;
    kit.add('rope', tube([v3(x, 0.06, 0), v3(x, -drop, z)], 0.006, { sides: 4, tile: 0.2 }));
    kit.add('pottery', ...loose('gourd', [pot(BOTTLE, PAINT.gourd, 0.72 + chance(seed + i * 5) * 0.3, 12).translate(x, -drop - 0.24, z)]));
  }
}

/** Leaves tied by their stems and hung head down to dry. */
export function herbs(seed: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry {
  const surface = new Surface3();
  const [r, g, b] = rgb(color);
  for (let i = 0; i < 26; i += 1) {
    const a = i * 2.4;
    const spread = 0.05 + chance(seed + i) * 0.12;
    const length = 0.22 + chance(seed + i * 2) * 0.22;
    const start = 0.02 + chance(seed + i * 3) * 0.12;
    const light = 0.65 + chance(seed + i * 5) * 0.5;
    const tone: Rgb = [r * light, g * light, b * light];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const half = 0.018 + chance(i + seed) * 0.014;
    const mid = y - start - length * 0.55;
    const stem = surface.vertex(x + c * 0.01, y - start * 0.5, z + s * 0.01, 0, 0, tone);
    const left = surface.vertex(x + c * spread - s * half, mid, z + s * spread + c * half, 0, 0, tone);
    const right = surface.vertex(x + c * spread + s * half, mid, z + s * spread - c * half, 0, 0, tone);
    const tip = surface.vertex(x + c * spread * 1.15, y - start - length, z + s * spread * 1.15, 0, 0, tone);
    surface.indices.push(stem, left, right, left, tip, right);
  }
  return surface.build();
}

export const HERB_COLORS = ['#7a7a4e', '#948a58', '#646a48', '#9c8454'] as const;

function hangingHerbs(kit: Kit, seed: number): void {
  for (let i = 0; i < 3; i += 1) {
    const x = -0.22 + i * 0.22;
    kit.add('leaf', ...loose('herbs', [herbs(seed + i * 9, x, -0.12, 0, HERB_COLORS[(seed + i) % 4])]));
    kit.add('rope', tube([v3(x, 0.06, 0), v3(x, -0.18, 0)], 0.01, { sides: 5, tile: 0.2 }));
  }
}

/** A flat woven mat, a little wavy, with a darker border. */
function groundMat(width: number, depth: number, seed: number, color = '#d9c08e'): THREE.BufferGeometry {
  const surface = new Surface3();
  const nx = 8;
  const nz = 4;
  const [r, g, b] = rgb(color);
  for (let i = 0; i <= nx; i += 1) {
    for (let j = 0; j <= nz; j += 1) {
      const x = (i / nx - 0.5) * width;
      const z = (j / nz - 0.5) * depth;
      const edge = i === 0 || i === nx || j === 0 || j === nz;
      const y = 0.034 + (edge ? 0.004 + chance(seed + i * 3 + j) * 0.012 : 0.003);
      const light = edge ? 0.72 : 0.95 + chance(seed + i + j * 7) * 0.12;
      surface.vertex(x, y, z, (x / 0.85), z / 0.24, [r * light, g * light, b * light]);
    }
  }
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < nz; j += 1) surface.quad(i * (nz + 1) + j, i * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j);
  return surface.build();
}

function rolledMats(kit: Kit, seed: number): void {
  for (let i = 0; i < 3; i += 1) {
    const height = 1.15 + chance(seed + i) * 0.35;
    const x = -0.24 + i * 0.22;
    const roll = new THREE.CylinderGeometry(0.075, 0.08, height, 10, 1, false);
    const uv = roll.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k += 1) uv.setXY(k, uv.getX(k) * 1.2, uv.getY(k) * 6);
    const tie = lashing(v3(x, height * 0.62, -height * 0.62 * 0.13), v3(0, 1, -0.13), 0.072, 0.05);
    loose('sleeping_mat', [roll, tie]);
    kit.add('weave', tint(roll, ['#d6bb86', '#c2a06a', '#e2cfa2'][i], 0.7).translate(0, height / 2, 0).rotateX(-0.13).rotateZ((chance(seed + i * 4) - 0.5) * 0.16).translate(x, 0, 0));
    kit.add('rope', tie);
  }
}

/* ------------------------------ Wood ------------------------------- */

function firewood(kit: Kit, seed: number): void {
  let n = 0;
  const logs: THREE.BufferGeometry[] = [];
  for (const [row, count] of [[0, 6], [1, 5], [2, 4]] as const) {
    for (let i = 0; i < count; i += 1) {
      n += 1;
      const radius = 0.05 + chance(seed + n) * 0.022;
      const z = (i - (count - 1) / 2) * 0.125 + (chance(seed + n * 2) - 0.5) * 0.02;
      const y = 0.06 + row * 0.108;
      const slide = (chance(seed + n * 3) - 0.5) * 0.16;
      const skew = (chance(seed + n * 4) - 0.5) * 0.08;
      const wood = log(v3(-0.6 + slide, y, z - skew), v3(0.6 + slide, y + (chance(n + seed) - 0.5) * 0.02, z + skew), radius, { sides: 7, bend: 0.018, seed: seed + n, color: '#a8927c', ends: '#c2a27a', tile: 0.8 });
      if (row > 0) loose('firewood', [wood], v3(1, 0, 0));
      logs.push(wood);
    }
  }
  // The top of the stack goes first.
  kit.add('bark', ...logs.reverse());
  for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) kit.add('timber', log(v3(x, -0.1, z), v3(x, 0.44, z * 0.96), 0.022, { sides: 5, color: WOOD.weathered, seed: x + z }));
}

/** A hollowed log for pounding, with its pestle left standing in it. */
function mortar(kit: Kit, seed: number): void {
  const body = turned([[0.001, 0], [0.19, 0], [0.2, 0.05], [0.145, 0.2], [0.135, 0.28], [0.19, 0.46], [0.215, 0.62], [0.195, 0.635], [0.16, 0.6], [0.11, 0.42], [0.001, 0.36]], 14);
  const uv = body.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * 0.9);
  kit.add('timber', tint(body, '#a27c56', 0.55));
  const foot = v3(0.03, 0.4, 0.02);
  const top = v3(0.2, 1.38, 0.12);
  const pestle = [log(foot, top, 0.036, { sides: 7, color: WOOD.fresh, seed, ends: WOOD.cut }), log(foot.clone().lerp(top, 0.72), top, 0.052, { sides: 7, color: WOOD.fresh, seed: seed + 1, ends: WOOD.cut })];
  kit.add('timber', ...loose('pestle', pestle, top.clone().sub(foot).normalize()));
}

function box(w: number, h: number, d: number, color: string, seed: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const slide = chance(seed);
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, slide + uv.getY(i) * Math.max(0.08, d) * 0.8, slide + uv.getX(i) * w * 0.8);
  return tint(geometry, color, 0.75);
}

/** A low carved seat with a dished top. */
function stool(kit: Kit, seed: number): void {
  const surface = new Surface3();
  const n = 8;
  for (const top of [1, 0]) {
    for (let i = 0; i <= n; i += 1) {
      const x = (i / n - 0.5) * 0.56;
      const lift = 0.2 + (x / 0.28) ** 2 * 0.07;
      for (const z of [-0.13, 0.13]) surface.vertex(x, lift + top * 0.045, z, chance(seed) + z, x * 0.8, top ? rgb('#a9805a') : rgb('#5d432e'));
    }
  }
  const ring = (n + 1) * 2;
  for (let i = 0; i < n; i += 1) {
    const a = i * 2;
    surface.quad(a, a + 1, a + 3, a + 2);
    surface.quad(ring + a + 2, ring + a + 3, ring + a + 1, ring + a);
    surface.quad(a + 1, ring + a + 1, ring + a + 3, a + 3);
    surface.quad(a + 2, ring + a + 2, ring + a, a);
  }
  surface.quad(0, ring, ring + 1, 1);
  surface.quad(n * 2 + 1, ring + n * 2 + 1, ring + n * 2, n * 2);
  kit.add('timber', surface.build(), box(0.05, 0.22, 0.24, '#8a6848', seed).translate(-0.17, 0.11, 0), box(0.05, 0.22, 0.24, '#8a6848', seed + 1).translate(0.17, 0.11, 0));
}

/** A raised shelf of split canes, with the household's stores on it. */
function platform(kit: Kit, seed: number): void {
  const [l, d, h] = [0.9, 0.36, 0.7];
  for (const x of [-l + 0.06, l - 0.06]) {
    for (const z of [-d, d]) {
      kit.add('timber', log(v3(x, -0.1, z), v3(x, h + 0.1, z), 0.042, { sides: 6, bend: 0.015, color: WOOD.weathered, seed: x + z, foot: 0.6, ends: WOOD.cut }));
      kit.add('rope', lashing(v3(x, h - 0.02, z), v3(0, 1, 0), 0.05, 0.1));
    }
  }
  for (const z of [-d, d]) kit.add('timber', log(v3(-l, h - 0.03, z), v3(l, h - 0.03, z), 0.032, { sides: 6, color: WOOD.weathered, seed: z, ends: WOOD.cut }));
  for (let i = 0; i < 17; i += 1) {
    const x = -l + 0.04 + (i / 16) * (l * 2 - 0.08);
    kit.add('timber', log(v3(x, h + 0.02, -d - 0.06), v3(x, h + 0.02, d + 0.06), 0.022, { sides: 5, bend: 0.006, color: i % 3 ? '#b99a6a' : '#a3865c', seed: i + seed, ends: WOOD.cut }));
  }
  const top = h + 0.04;
  kit.add('pottery', pot(JAR, painted(seed), 0.46, 16).translate(-0.58, top, -0.02));
  kit.add('pottery', pot(BOTTLE, PAINT.gourd, 1.05, 12).translate(-0.24, top, 0.14), pot(BOWL, painted(seed + 4), 0.85, 14).translate(-0.18, top, -0.16));
  basket(kit, 0.2, 0.2, seed + 3, '#e2caa0', top, 0.26, 0);
  kit.add('pottery', pot(COOKPOT, PAINT.sooty, 0.8, 14).translate(0.68, top, 0.05));
  basket(kit, 0.27, 0.24, seed + 5, '#caa878', 0, 0.35, 0.02);
  kit.add('pottery', pot(JAR, PAINT.plain, 0.5, 16).translate(-0.4, 0, 0.02));
}

function paddles(kit: Kit, seed: number): void {
  for (let i = 0; i < 3; i += 1) for (const part of loose('paddle', paddle(seed + i))) kit.add('timber', part.rotateY((chance(seed + i) - 0.5) * 0.7).rotateX(0.14).rotateZ((i - 1) * 0.07).translate(-0.34 + i * 0.32, 0, -0.18));
}

function bow(kit: Kit, seed: number): void {
  const stave = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return v3(Math.sin(t * Math.PI) * 0.17, t * 1.85, 0);
  });
  const lean = (g: THREE.BufferGeometry, x: number, roll: number) => g.rotateX(0.12).rotateZ(roll).translate(x, 0, -0.2);
  const [wood, string] = loose('bow', [tube(stave, 0.015, { sides: 6, color: '#5a3a26', seed }), tube([v3(0, 0.02, 0), v3(0, 1.83, 0)], 0.004, { sides: 3 })]);
  kit.add('timber', lean(wood, 0, 0.05));
  kit.add('rope', lean(string, 0, 0.05));
  for (let i = 0; i < 4; i += 1) {
    const x = 0.3 + i * 0.05;
    kit.add('timber', lean(log(v3(0, 0, 0), v3(0, 1.6, 0), 0.0065, { sides: 4, color: '#c7a874', seed: i }), x, -0.06 + i * 0.03));
    const feather = tint(new THREE.PlaneGeometry(0.045, 0.16), i % 2 ? '#a32c1c' : '#e8dfcc').translate(0, 0.12, 0);
    kit.add('leaf', lean(feather, x, -0.06 + i * 0.03));
  }
}

/* ------------------------------- Fish ------------------------------ */

/** A river fish, nose along +x, about half a metre long. */
export function fish(seed: number, dried = false): THREE.BufferGeometry {
  const surface = new Surface3();
  const length = 0.44 + chance(seed) * 0.14;
  const deep = 0.075 + chance(seed + 1) * 0.03;
  const stations = [[-0.5, 0.16, 0.2], [-0.4, 0.3, 0.3], [-0.2, 0.75, 0.7], [0.05, 1, 1], [0.27, 0.86, 0.95], [0.42, 0.5, 0.6], [0.5, 0.12, 0.2]] as const;
  const sides = 8;
  const [back, belly] = dried ? [rgb('#6a4229'), rgb('#b47a4a')] : [rgb('#4a5148'), rgb('#cfc6b2')];
  stations.forEach(([s, h, w]) => {
    for (let j = 0; j <= sides; j += 1) {
      const a = (j / sides) * Math.PI * 2;
      const up = Math.cos(a);
      const k = 0.5 - 0.5 * up;
      const light = 0.85 + 0.25 * chance(seed + j + s * 9);
      surface.vertex(s * length, up * h * deep, Math.sin(a) * w * deep * (dried ? 0.24 : 0.42), 0, 0, [(back[0] + (belly[0] - back[0]) * k) * light, (back[1] + (belly[1] - back[1]) * k) * light, (back[2] + (belly[2] - back[2]) * k) * light]);
    }
  });
  for (let i = 0; i < stations.length - 1; i += 1) for (let j = 0; j < sides; j += 1) surface.quad(i * (sides + 1) + j, i * (sides + 1) + j + 1, (i + 1) * (sides + 1) + j + 1, (i + 1) * (sides + 1) + j);
  const fin = (points: Array<[number, number]>) => {
    const base = points.map(([x, y]) => surface.vertex(x * length, y * deep, 0, 0, 0, [back[0] * 0.8, back[1] * 0.75, back[2] * 0.7]));
    for (let i = 1; i < base.length - 1; i += 1) surface.indices.push(base[0], base[i], base[i + 1]);
  };
  fin([[-0.47, 0], [-0.68, 1.05], [-0.6, 0], [-0.68, -1.05]]);
  fin([[0.12, 0.95], [-0.12, 1.5], [-0.24, 0.7]]);
  fin([[-0.05, -0.95], [-0.18, -1.35], [-0.26, -0.6]]);
  return surface.build();
}

function fishBasket(kit: Kit, seed: number): void {
  basket(kit, 0.27, 0.22, seed, '#cdb084');
  for (let i = 0; i < 7; i += 1) {
    const a = i * 0.9 + seed;
    const caught = fish(seed + i).rotateX(1.35).rotateZ(0.05 * (i % 3)).rotateY(a).translate(Math.cos(i * 2) * 0.05, 0.17 + i * 0.022, Math.sin(i * 2) * 0.05);
    if (i === 6) loose('bait', [caught]);
    kit.add('leaf', caught);
  }
}

/** Poles on trestles with split fish hung over them to dry in the smoke and sun. */
export function fishRack(kit: Kit, seed: number): void {
  // On the lower pole, on the side people come to it from.
  drying(kit, seed + 40, v3(0, -1, 0), (g) => g.rotateZ(-Math.PI / 2).rotateY(0.3).translate(0.1, 1.2, -0.14));
  const wood = { sides: 7, color: WOOD.weathered, ends: WOOD.cut } as const;
  for (const end of [-1.6, 1.6]) {
    for (const z of [-0.5, 0.5]) kit.add('timber', log(v3(end, -0.05, z), v3(end, 2.22, -z * 0.12), 0.05, { ...wood, bend: 0.03, seed: end + z, foot: 0.6 }));
    kit.add('timber', log(v3(end, 0.8, -0.42), v3(end, 0.8, 0.42), 0.032, { ...wood, seed: end }));
    kit.add('rope', lashing(v3(end, 2.06, 0), v3(1, 0, 0), 0.085, 0.16), lashing(v3(end, 1.52, 0), v3(1, 0, 0), 0.07, 0.14));
  }
  kit.add('timber', log(v3(-1.85, 2.08, 0), v3(1.85, 2.08, 0), 0.042, { ...wood, bend: -0.03, seed: 3 }), log(v3(-1.8, 1.53, 0.06), v3(1.8, 1.53, 0.06), 0.036, { ...wood, bend: -0.03, seed: 4 }));
  for (let i = 0; i < 15; i += 1) {
    const upper = i % 2 === 0;
    const x = -1.42 + i * 0.203 + (chance(seed + i) - 0.5) * 0.05;
    const y = upper ? 2.05 : 1.5;
    kit.add('leaf', fish(seed + i, true).rotateZ(-Math.PI / 2 + (chance(seed + i * 3) - 0.5) * 0.12).rotateY(Math.PI / 2 + (chance(seed + i * 2) - 0.5) * 0.7).translate(x, y - 0.3, upper ? 0 : 0.06));
    kit.add('rope', tube([v3(x, y - 0.06, upper ? 0 : 0.06), v3(x, y + 0.045, upper ? 0 : 0.06)], 0.012, { sides: 4, tile: 0.2 }));
  }
}

/* ------------------------------ Workplaces ------------------------- */

/** Two posts and a pole with a fishing net thrown over it to dry. */
function netFrame(kit: Kit, seed: number): void {
  for (const x of [-1.1, 1.1]) {
    kit.add('timber', log(v3(x, -0.1, 0), v3(x, 1.62, 0), 0.045, { sides: 6, bend: 0.02, color: WOOD.weathered, seed: x, ends: WOOD.cut }));
    kit.add('rope', lashing(v3(x, 1.5, 0), v3(1, 0, 0), 0.06, 0.12));
  }
  kit.add('timber', log(v3(-1.35, 1.5, 0), v3(1.35, 1.5, 0), 0.034, { sides: 6, bend: -0.025, color: WOOD.weathered, seed, ends: WOOD.cut }));
  const surface = new Surface3();
  const nx = 16;
  const ny = 10;
  for (let i = 0; i <= nx; i += 1) {
    for (let j = 0; j <= ny; j += 1) {
      const u = i / nx;
      const t = j / ny;
      const fold = Math.sin(u * 15 + seed) * 0.05 + Math.sin(u * 31) * 0.02;
      const over = (t - 0.32) * 1.75;
      const drop = Math.abs(over);
      const x = (u - 0.5) * 1.9 * (1 - 0.12 * Math.max(0, over));
      surface.vertex(x + Math.sin(t * 7 + u * 4) * 0.02, Math.max(0.03, 1.55 - drop), Math.sign(over) * (0.035 + drop * 0.12) + fold * Math.min(1, drop * 2), u * 2.6, t * 2.4, rgb('#c9b48a'));
    }
  }
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < ny; j += 1) surface.quad(i * (ny + 1) + j, i * (ny + 1) + j + 1, (i + 1) * (ny + 1) + j + 1, (i + 1) * (ny + 1) + j);
  // Clay sinkers along its lower edge.
  const sinkers = Array.from({ length: 9 }, (_, i) => tint(new THREE.SphereGeometry(0.02, 6, 5), '#8d6248').translate((i / 8 - 0.5) * 1.68, 0.36, 0.17));
  const [mesh, ...weights] = loose('cast_net', [surface.build(), ...sinkers]);
  kit.add('net', mesh);
  kit.add('clay', ...weights);
}

const STRIPES = ['#e6d8b8', '#8c2f1d', '#e6d8b8', '#3b2a20', '#d8b06a', '#e6d8b8'] as const;

/** An upright loom: finished cloth below, bare threads above. */
function loom(kit: Kit, seed: number): void {
  const wood = { sides: 7, color: WOOD.weathered, ends: WOOD.cut } as const;
  for (const x of [-0.75, 0.75]) kit.add('timber', log(v3(x, -0.15, 0), v3(x, 1.75, 0), 0.05, { ...wood, bend: 0.02, seed: x, foot: 0.6 }));
  for (const [y, r] of [[1.6, 0.042], [0.3, 0.042]] as const) {
    kit.add('timber', log(v3(-0.95, y, 0.03), v3(0.95, y, 0.03), r, { ...wood, seed: y }));
    for (const x of [-0.75, 0.75]) kit.add('rope', lashing(v3(x, y, 0.01), v3(1, 0, 0), 0.066, 0.12));
  }
  kit.add('timber', log(v3(-0.72, 0.98, 0.075), v3(0.72, 0.98, 0.075), 0.016, { ...wood, color: WOOD.fresh, seed: seed + 2 }), box(1.3, 0.05, 0.012, '#7a5636', seed).translate(0.05, 0.89, 0.085));
  const surface = new Surface3();
  const rows = 12;
  const half = 0.6;
  for (let j = 0; j <= rows; j += 1) {
    const y = 0.3 + (j / rows) * 0.54;
    for (const x of [-half, half]) surface.vertex(x + (chance(seed + j) - 0.5) * 0.012, y, 0.076 - Math.sin((j / rows) * 3) * 0.01, x * 1.6, y * 1.6, rgb(STRIPES[j % STRIPES.length]));
  }
  for (let j = 0; j < rows; j += 1) surface.quad(j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
  const thread = rgb('#e9dcc0');
  for (let i = 0; i < 46; i += 1) {
    const x = -half + (i / 45) * half * 2;
    const z = 0.076 + (i % 2) * 0.008;
    const q = [surface.vertex(x - 0.0032, 0.84, z, 0, 0, thread), surface.vertex(x + 0.0032, 0.84, z, 0.02, 0, thread), surface.vertex(x + 0.0032, 1.6, z, 0.02, 1, thread), surface.vertex(x - 0.0032, 1.6, z, 0, 1, thread)];
    surface.quad(q[0], q[1], q[2], q[3]);
  }
  kit.add('cloth', surface.build());
}

function herbRack(kit: Kit, seed: number): void {
  const wood = { sides: 7, color: WOOD.weathered, ends: WOOD.cut } as const;
  for (const x of [-0.85, 0.85]) kit.add('timber', log(v3(x, -0.15, 0), v3(x, 1.72, 0), 0.05, { ...wood, bend: 0.02, seed: x, foot: 0.6 }));
  for (const y of [1.6, 1.02]) {
    kit.add('timber', log(v3(-1.05, y, 0), v3(1.05, y, 0), 0.034, { ...wood, bend: -0.015, seed: y }));
    for (const x of [-0.85, 0.85]) kit.add('rope', lashing(v3(x, y, 0), v3(1, 0, 0), 0.06, 0.12));
    for (let i = 0; i < 7; i += 1) {
      const x = -0.68 + i * 0.226;
      const bunch = herbs(seed + i * 7 + y * 10, x, y - 0.02, 0, HERB_COLORS[(i + seed) % 4]);
      // From the lower rail, starting in the middle.
      if (y < 1.5 && i > 1 && i < 6) loose('herbs', [bunch]);
      kit.add('leaf', bunch);
      kit.add('rope', tube([v3(x, y - 0.1, 0), v3(x, y + 0.04, 0)], 0.012, { sides: 5, tile: 0.2 }));
    }
  }
}

function floorMat(kit: Kit, seed: number): void {
  kit.add('weave', groundMat(1.7, 0.95, seed));
}

/** The fish the player lays or hangs here: as it was caught, and as it is some hours later. Shown when there is one. */
function drying(kit: Kit, seed: number, nose: THREE.Vector3, lay: (fish: THREE.BufferGeometry) => THREE.BufferGeometry): void {
  kit.add('leaf', ...loose('raw', [lay(fish(seed).scale(0.7, 0.7, 0.7))], nose), ...loose('dried', [lay(fish(seed, true).scale(0.7, 0.7, 0.7))]));
}

/** Slices and peppers spread in the sun. */
function dryingMat(kit: Kit, seed: number): void {
  drying(kit, seed + 40, v3(1, 0, 0), (g) => g.rotateX(1.5).translate(0.05, 0.085, 0.12));
  kit.add('weave', groundMat(1.7, 1.05, seed, '#c9ab74'));
  const pale = chance(seed) > 0.5;
  for (let i = 0; i < 70; i += 1) {
    const x = (chance(seed + i) - 0.5) * 1.4;
    const z = (chance(seed + i * 2.3) - 0.5) * 0.8;
    const bit = pale ? new THREE.CylinderGeometry(0.034, 0.034, 0.009, 7) : new THREE.SphereGeometry(0.02, 6, 4).scale(1, 0.8, 2.1);
    kit.add('leaf', tint(bit, pale ? ['#e6dcc4', '#d9cba8', '#efe7d4'][i % 3] : ['#b3261a', '#c9441f', '#8f1c14'][i % 3], 0.8).rotateY(i).translate(x, 0.05, z));
  }
}

function tradeMat(kit: Kit, seed: number): void {
  kit.add('weave', groundMat(1.8, 1.1, seed, '#cfb27c'));
  kit.add('pottery', pot(BOWL, PAINT.spirals, 1, 16).translate(-0.6, 0.036, -0.25), pot(BOWL, PAINT.lattice, 0.82, 16).translate(-0.22, 0.036, -0.3), pot(BOTTLE, PAINT.frets, 1, 14).translate(0.12, 0.036, -0.32), pot(JAR, PAINT.frets, 0.36, 16).translate(0.6, 0.036, -0.25));
  basket(kit, 0.17, 0.13, seed, '#e8d6b2', 0.036, -0.55, 0.26);
  kit.add('leaf', ...heap(26, 0.14, 0.03, ['#d4662a', '#c24a22', '#dd8a34'], seed, 1.2).map((g) => g.translate(-0.55, 0.12, 0.26)));
  // Strings of seeds, and a fold of dyed cloth.
  for (let s = 0; s < 3; s += 1) for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    kit.add('leaf', tint(new THREE.SphereGeometry(0.012, 5, 4), ['#a8231a', '#1f1a18', '#e9dfc8'][s], 0.8).translate(-0.08 + s * 0.18 + Math.cos(a) * 0.07, 0.05, 0.27 + Math.sin(a) * 0.1));
  }
  for (let i = 0; i < 3; i += 1) kit.add('cloth', box(0.36, 0.035, 0.26, ['#8c2f1d', '#e0cfa6', '#6b4a2c'][i], seed + i).translate(0.62, 0.056 + i * 0.035, 0.26));
}

/** A domed clay kiln. The mouth faces +z. */
function kiln(kit: Kit, seed: number): void {
  const surface = new Surface3();
  const [around, up] = [44, 16];
  const radius = 1.15;
  const mouth = { half: 0.42, top: 0.62 };
  const skin = (a: number, t: number, r: number): THREE.Vector3 => {
    const lean = t * Math.PI * 0.44;
    const wobble = 1 + 0.02 * Math.sin(a * 5 + seed) + 0.015 * Math.sin(a * 3 + t * 9);
    return v3(Math.sin(a) * Math.cos(lean) * r * wobble, Math.sin(lean) * r * 1.05, Math.cos(a) * Math.cos(lean) * r * wobble);
  };
  const cut = (p: THREE.Vector3, slack: number): boolean => {
    const half = mouth.half + slack;
    return p.z > 0 && Math.abs(p.x) < half && p.y < (mouth.top + slack) * Math.sqrt(Math.max(0, 1 - (p.x / half) ** 2)) + 0.03;
  };
  for (const [r, tone] of [[radius, '#c08a62'], [radius - 0.13, '#2a1c14']] as const) {
    const base = surface.positions.length / 3;
    const [cr, cg, cb] = rgb(tone);
    for (let i = 0; i <= around; i += 1) {
      for (let j = 0; j <= up; j += 1) {
        const a = (i / around) * Math.PI * 2;
        const p = skin(a, j / up, r);
        // Smoke has blackened the clay over the mouth and round the vent.
        const soot = Math.max(j / up > 0.86 ? 0.65 : 0, p.z > 0.2 && Math.abs(p.x) < 0.45 && p.y > 0.5 && p.y < 1.02 ? 0.8 * (1 - Math.abs(p.x) / 0.45) : 0);
        const light = (0.86 + chance(i * 7 + j) * 0.22) * (1 - soot) * (0.7 + 0.3 * Math.min(1, p.y * 2.5));
        surface.vertex(p.x, p.y - 0.04, p.z, (i / around) * 6, (j / up) * 1.6, [cr * light, cg * light, cb * light]);
      }
    }
    for (let i = 0; i < around; i += 1) {
      for (let j = 0; j < up; j += 1) {
        if (cut(skin(((i + 0.5) / around) * Math.PI * 2, (j + 0.5) / up, r), r < radius ? 0.12 : 0)) continue;
        const k = base + i * (up + 1) + j;
        surface.quad(k, k + up + 1, k + up + 2, k + 1);
      }
    }
  }
  kit.add('clay', surface.build());
  const lip = Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI;
    const x = -Math.cos(a) * (mouth.half + 0.05);
    const y = Math.sin(a) * (mouth.top + 0.06);
    const flat = Math.sqrt(Math.max(0.01, 1 - (Math.min(y, 1.1) / (radius * 1.05)) ** 2)) * radius;
    return v3(x, y - 0.02, Math.sqrt(Math.max(0.05, flat * flat - x * x)) - 0.03);
  });
  kit.add('clay', tube(lip, 0.1, { sides: 8, color: '#9a6c4c', seed, tile: 0.8 }));
  const rim = Array.from({ length: 13 }, (_, i) => v3(Math.cos((i / 12) * 6.283) * 0.26, 1.13, Math.sin((i / 12) * 6.283) * 0.26));
  kit.add('clay', tube(rim, 0.06, { sides: 6, color: '#5d4232', seed: seed + 1, tile: 0.8 }));
  kit.add('pottery', pot(COOKPOT, PAINT.plain, 0.9, 14).translate(-0.12, 0.05, 0.62), pot(BOWL, PAINT.spirals, 0.9, 14).translate(0.18, 0.05, 0.7));
  for (let i = 0; i < 5; i += 1) kit.add('bark', log(v3(-0.3 + i * 0.13, 0.05, 0.75), v3(-0.36 + i * 0.16, 0.06, 1.55 + (i % 2) * 0.12), 0.04, { sides: 6, bend: 0.02, seed: i, color: '#8a7866', ends: '#a88a66' }));
}

/** A hull half dug out, propped on rollers, with chips round it. */
function stockCanoe(kit: Kit, seed: number): void {
  for (const x of [-1.5, 0, 1.5]) kit.add('bark', log(v3(x, 0.1, -0.65), v3(x, 0.1, 0.65), 0.1, { sides: 8, bend: 0.01, seed: x + 4, color: '#a8927c', ends: '#c2a27a' }));
  kit.add('timber', hullGeometry('#d0a878').rotateY(Math.PI / 2).translate(0, 0.2, 0));
  for (let i = 0; i < 60; i += 1) {
    const a = chance(seed + i) * 6.28;
    const r = 0.5 + chance(seed + i * 2) * 1.1;
    kit.add('timber', tint(new THREE.BoxGeometry(0.05 + chance(i) * 0.05, 0.008, 0.03), '#d8b98a').rotateX(chance(i * 3) * 0.6).rotateY(a * 3).translate(Math.cos(a) * r * 2, 0.012, Math.sin(a) * r * 0.75));
  }
  // A stone adze left on the gunwale.
  const [handle, head] = loose('adze', [log(v3(0.55, 0.66, 0.36), v3(1.02, 0.7, 0.5), 0.019, { sides: 6, color: '#8a6644', seed }), stone(seed, 0.06).scale(0.7, 0.8, 1.7).translate(1.03, 0.69, 0.5)], v3(0.47, 0.04, 0.14).normalize());
  kit.add('timber', handle);
  kit.add('rock', head);
}

/* ------------------------------- Table ----------------------------- */

const BUILD: Record<Exclude<DecorKind, 'maloca_post'>, (kit: Kit, seed: number) => void> = {
  jar_big: jarBig,
  jar_trio: jarTrio,
  cook_set: cookSet,
  firewood,
  mortar,
  platform,
  basket_fruit: basketFruit,
  basket_roots: basketRoots,
  basket_stack: basketStack,
  fish_basket: fishBasket,
  stool,
  floor_mat: floorMat,
  drying_mat: dryingMat,
  rolled_mats: rolledMats,
  paddles,
  bow,
  weapon_rack: weaponRack,
  hanging_gourds: hangingGourds,
  hanging_basket: hangingBasket,
  hanging_herbs: hangingHerbs,
  net_frame: netFrame,
  pots_drying: potsDrying,
  trade_mat: tradeMat,
  loom,
  herb_rack: herbRack,
  kiln,
  stock_canoe: stockCanoe,
};

const VARIETY = 4;
const built = new Map<string, Kit>();

/** One of a few versions of a thing. Built the first time it is needed. */
export function propKit(kind: DecorKind, seed: number): Kit | null {
  if (kind === 'maloca_post') return null; // part of the house frame
  const version = seed % VARIETY;
  const key = `${kind}:${version}`;
  const known = built.get(key);
  if (known) return known;
  const kit = new Batch<Stuff>();
  BUILD[kind](kit, version * 17 + 3);
  built.set(key, kit);
  return kit;
}
