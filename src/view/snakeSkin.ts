/* ================================================================== */
/*  What the snakes wear: a skin for each kind, painted from rules     */
/*  when the first of it comes into view, a tile of scales that they   */
/*  share, and heads with jaws that open. Nothing here is loaded, so   */
/*  snakes add no download.                                            */
/* ================================================================== */

import * as THREE from 'three';
import { BUILD, type SnakeKind } from '../data/snakes';
import { chance } from './geo';

type Color = readonly [number, number, number];

const { abs, cos, floor, hypot, max, min, PI, pow, sin, sqrt } = Math;
const clamp01 = (v: number): number => max(0, min(1, v));
const step = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: Color, b: Color, t: number): Color => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Smooth patches, 0 to 1. */
function patches(x: number, y: number, seed: number): number {
  const [ix, iy] = [floor(x), floor(y)];
  const [fx, fy] = [step(0, 1, x - ix), step(0, 1, y - iy)];
  const at = (i: number, j: number) => chance((ix + i) * 12.9 + (iy + j) * 78.2 + seed);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
}

/* ------------------------------ Patterns --------------------------- */

/**
 * The colour of a skin: `along` in metres from the neck, `share` of the way to the tail, and `round` from the middle of the back:
 * 0 there, 1 at the middle of the belly, with `side` telling left from right.
 */
type Pattern = (along: number, share: number, round: number, side: number) => Color;

const TAN: Color = [0.6, 0.5, 0.37];

const PATTERNS: Record<SnakeKind, Pattern> = {
  /* Dark saddles down a tan back, joined along their edges. They turn to brick red on the tail. */
  boa(along, share, round, side) {
    const every = 0.17;
    const wobble = patches(along * 14, side * 3, 4) * 0.25;
    const at = along / every + wobble * 0.3;
    const u = abs((at - floor(at)) - 0.5) * 2;
    const red = step(0.72, 0.86, share);
    const dark = mix([0.29, 0.19, 0.13], [0.5, 0.17, 0.1], red);
    const ground = mix(mix(TAN, [0.78, 0.68, 0.52], step(0.25, 0.55, round)), [0.84, 0.76, 0.6], red * 0.5);
    // A saddle is wide on the back and narrow down the sides.
    const reach = 0.62 + 0.3 * (1 - round * 2.2) + wobble * 0.2;
    const saddle = step(0.06, -0.04, u - reach * 0.72) * step(0.42, 0.34, round);
    const edge = step(0.13, 0.03, abs(u - reach * 0.72)) * step(0.44, 0.36, round);
    const spot = along / every + 0.5;
    const low = hypot(((spot - floor(spot)) - 0.5) * 1.5, (round - 0.52) * 4.2);
    let color = mix(ground, mix(ground, [1, 0.95, 0.8], 0.4), edge * (1 - saddle));
    color = mix(color, dark, saddle * 0.94);
    color = mix(color, dark, step(0.34, 0.24, low) * 0.85);
    return mix(color, [0.82, 0.76, 0.62], step(0.72, 0.86, round) * (0.7 + 0.3 * patches(along * 60, round * 9, 2)));
  },
  /* Olive, with pairs of black ovals on the back and smaller ones with yellow hearts low on the sides. */
  anaconda(along, _share, round, side) {
    const ground = mix([0.34, 0.36, 0.19], [0.43, 0.43, 0.22], step(0.1, 0.55, round));
    const oval = (every: number, shift: number, where: number, long: number, tall: number): number => {
      const at = along / every + shift;
      const n = floor(at);
      return hypot(((at - n) - 0.5) * every / long, (round - where) / tall) + (patches(n * 3.1 + side * 7, 1, 8) - 0.5) * 0.25;
    };
    const big = oval(0.24, side > 0 ? 0 : 0.42, 0.12, 0.088, 0.14);
    const small = oval(0.17, side > 0 ? 0.3 : 0.65, 0.5, 0.05, 0.085);
    let color = mix(ground, [0.06, 0.06, 0.045], step(1.04, 0.9, big));
    color = mix(color, [0.07, 0.065, 0.04], step(1.08, 0.94, small));
    color = mix(color, [0.72, 0.58, 0.22], step(0.62, 0.45, small));
    const belly = patches(along * 22, round * 5 + side, 6) > 0.62 ? [0.1, 0.1, 0.07] as Color : [0.74, 0.66, 0.38] as Color;
    return mix(color, belly, step(0.68, 0.8, round));
  },
  /* The colour of dead leaves, with dark wedges up the sides that are edged in something paler. */
  viper(along, share, round, side) {
    const ground = mix([0.47, 0.4, 0.3], [0.36, 0.3, 0.23], patches(along * 40, round * 6 + side * 2, 3));
    const every = 0.088;
    const at = along / every + (side > 0 ? 0 : 0.18);
    const u = abs((at - floor(at)) - 0.5) * 2;
    // Broad at the belly and narrow at the back: two of them together make an hourglass.
    const wide = 0.3 + 0.62 * clamp01(round * 1.55);
    const wedge = step(0.07, -0.05, u - wide) * step(0.0, 0.05, round + 0.03);
    const rim = step(0.16, 0.05, abs(u - wide));
    let color = mix(ground, [0.72, 0.64, 0.5], rim * 0.5);
    color = mix(color, mix([0.22, 0.17, 0.125], ground, step(0.3, 0.0, abs(u - wide * 0.2)) * 0.35), wedge * 0.92);
    color = mix(color, [0.7, 0.64, 0.52], step(0.66, 0.78, round));
    return mix(color, [0.72, 0.62, 0.42], step(0.93, 0.98, share));
  },
  /* Red, and then three black rings with two pale ones between them. */
  coral(along) {
    const every = 0.118;
    const at = ((along / every) % 1) * every;
    const edge = (from: number, to: number) => step(from - 0.0012, from + 0.0012, at) * step(to + 0.0012, to - 0.0012, at);
    let color: Color = [0.74, 0.09, 0.05];
    color = mix(color, [0.93, 0.85, 0.58], edge(0.05, 0.106));
    for (const [from, to] of [[0.046, 0.06], [0.07, 0.088], [0.098, 0.112]] as const) color = mix(color, [0.035, 0.03, 0.03], edge(from, to));
    return color;
  },
};

/** How big a scale is, in metres, and how wet the skin looks. */
const SCALES: Record<SnakeKind, { size: number; rough: number; relief: number }> = {
  boa: { size: 0.0105, rough: 0.4, relief: 0.5 },
  anaconda: { size: 0.0125, rough: 0.3, relief: 0.32 },
  viper: { size: 0.0062, rough: 0.72, relief: 0.9 },
  coral: { size: 0.0042, rough: 0.22, relief: 0.22 },
};

const ALONG = 1024;
const ROUND = 96;

function picture(data: Uint8Array<ArrayBuffer>, width: number, height: number, color: boolean): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  Object.assign(texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function paint(kind: SnakeKind): THREE.DataTexture {
  const pattern = PATTERNS[kind];
  const { length } = BUILD[kind];
  const data = new Uint8Array(ALONG * ROUND * 4);
  for (let j = 0; j < ROUND; j += 1) {
    const v = (j + 0.5) / ROUND;
    const [round, side] = [abs(v - 0.5) * 2, v > 0.5 ? 1 : 0];
    for (let i = 0; i < ALONG; i += 1) {
      const share = (i + 0.5) / ALONG;
      const color = pattern(share * length, share, round, side);
      // No two scales are quite the same.
      const grain = 0.9 + 0.2 * chance(floor(i / 2) * 3.7 + floor(j / 3) * 91.3);
      const k = (j * ALONG + i) * 4;
      for (let c = 0; c < 3; c += 1) data[k + c] = clamp01(color[c] * grain) * 255;
      data[k + 3] = 255;
    }
  }
  return picture(data, ALONG, ROUND, true);
}

/** Two rows of scales, each lying over the one behind it. Repeats in both directions. */
function scales(): THREE.DataTexture {
  const size = 64;
  const height = (x: number, y: number): number => {
    let top = 0;
    for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [-0.5, 0.5], [1.5, 0.5], [0.5, -0.5], [0.5, 1.5]] as const) {
      const away = abs(x - cx) * 1.9 + abs(y - cy) * 1.9;
      const round = hypot(x - cx, y - cy) * 2.3;
      top = max(top, sqrt(max(0, 1 - pow(min(1, away * 0.55 + round * 0.45), 3))) * (0.8 + 0.2 * (0.5 - (x - cx))));
    }
    return top;
  };
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const at = (di: number, dj: number) => height(((i + di + size) % size) / size, ((j + dj + size) % size) / size);
      const [dx, dy] = [(at(-1, 0) - at(1, 0)) * 3.2, (at(0, -1) - at(0, 1)) * 3.2];
      const long = hypot(dx, dy, 1);
      const k = (j * size + i) * 4;
      data.set([((dx / long) * 0.5 + 0.5) * 255, ((dy / long) * 0.5 + 0.5) * 255, ((1 / long) * 0.5 + 0.5) * 255, 255], k);
    }
  }
  return picture(data, size, size, false);
}

export interface Skin {
  body: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
}

const skins = new Map<SnakeKind, Skin>();
let tile: THREE.DataTexture | null = null;

export function skinOf(kind: SnakeKind): Skin {
  const known = skins.get(kind);
  if (known) return known;
  tile ??= scales();
  const { length, girth } = BUILD[kind];
  const { size, rough, relief } = SCALES[kind];
  const relievo = tile.clone();
  relievo.needsUpdate = true;
  relievo.repeat.set(Math.round(length / size / 2), Math.round((girth * 2 * PI) / size / 2));
  const body = new THREE.MeshStandardMaterial({ map: paint(kind), normalMap: relievo, normalScale: new THREE.Vector2(relief, relief), roughness: rough, metalness: 0 });
  const head = new THREE.MeshStandardMaterial({ vertexColors: true, normalMap: tile, normalScale: new THREE.Vector2(relief, relief).multiplyScalar(0.8), roughness: min(0.5, rough), metalness: 0, side: THREE.DoubleSide });
  const skin = { body, head };
  skins.set(kind, skin);
  return skin;
}

/* -------------------------------- Heads ---------------------------- */

/** Metres from neck to snout. */
export const HEAD_LONG: Record<SnakeKind, number> = { boa: 0.145, anaconda: 0.23, viper: 0.068, coral: 0.03 };

/** Half the width, the height over the mouth and the depth under it, at shares of the way from neck to snout. All in head lengths. */
type Section = readonly [at: number, wide: number, high: number, deep: number];
const SHAPES: Record<SnakeKind, readonly Section[]> = {
  boa: [[0, 0.265, 0.255, 0.2], [0.26, 0.34, 0.275, 0.17], [0.45, 0.33, 0.28, 0.15], [0.7, 0.23, 0.22, 0.11], [0.9, 0.16, 0.16, 0.08], [1, 0.07, 0.06, 0.03]],
  anaconda: [[0, 0.3, 0.27, 0.19], [0.25, 0.35, 0.28, 0.19], [0.5, 0.31, 0.26, 0.16], [0.72, 0.24, 0.2, 0.12], [0.91, 0.18, 0.14, 0.08], [1, 0.09, 0.05, 0.03]],
  viper: [[0, 0.22, 0.2, 0.13], [0.18, 0.43, 0.24, 0.15], [0.38, 0.41, 0.25, 0.14], [0.66, 0.25, 0.2, 0.11], [0.88, 0.17, 0.16, 0.08], [1, 0.08, 0.07, 0.03]],
  coral: [[0, 0.27, 0.24, 0.16], [0.3, 0.3, 0.25, 0.16], [0.55, 0.28, 0.24, 0.14], [0.78, 0.22, 0.19, 0.1], [0.93, 0.15, 0.12, 0.07], [1, 0.06, 0.04, 0.03]],
};
/** Where the eye is, in shares of the length, and how big. */
const EYES: Record<SnakeKind, { at: number; up: number; size: number; iris: Color }> = {
  boa: { at: 0.66, up: 0.56, size: 0.05, iris: [0.55, 0.43, 0.27] },
  anaconda: { at: 0.72, up: 0.72, size: 0.042, iris: [0.55, 0.4, 0.12] },
  viper: { at: 0.66, up: 0.6, size: 0.06, iris: [0.66, 0.5, 0.2] },
  coral: { at: 0.68, up: 0.55, size: 0.04, iris: [0.05, 0.05, 0.05] },
};

const linear = (color: Color): number[] => new THREE.Color().setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace).toArray();

/** `up`: 0 at the edge of the mouth, 1 on top of the head. `at`: 0 neck, 1 snout. */
function headColor(kind: SnakeKind, at: number, up: number, upper: boolean): Color {
  const speck = chance(floor(at * 22) * 7.3 + floor(up * 9) * 31.7);
  if (kind === 'coral') return at > 0.72 ? [0.05, 0.04, 0.04] : at > 0.42 ? [0.92, 0.83, 0.55] : [0.05, 0.04, 0.04];
  const pale: Color = kind === 'anaconda' ? [0.6, 0.55, 0.3] : kind === 'viper' ? [0.68, 0.61, 0.48] : [0.8, 0.71, 0.56];
  if (!upper) return mix(pale, [0.3, 0.25, 0.18], speck * 0.25);
  const top: Color = kind === 'anaconda' ? [0.3, 0.31, 0.17] : kind === 'viper' ? [0.4, 0.33, 0.24] : TAN;
  let color = mix(pale, top, step(0.08, 0.36, up));
  // A dark stripe from the eye to the corner of the mouth, and down the middle of a boa's crown.
  const stripe = step(0.1, 0.02, abs(up - 0.34 - (at - 0.66) * 0.35) - 0.09) * step(0.78, 0.66, at);
  color = mix(color, [0.12, 0.09, 0.06], stripe * 0.9);
  if (kind === 'anaconda') color = mix(color, [0.68, 0.48, 0.16], step(0.05, 0.01, abs(up - 0.58 - (at - 0.66) * 0.35) - 0.05) * step(0.72, 0.6, at) * 0.85);
  if (kind === 'boa') color = mix(color, [0.28, 0.18, 0.12], step(0.97, 0.995, up) * step(0.9, 0.7, at));
  return mix(color, [0.1, 0.08, 0.06], speck * 0.18);
}

function section(kind: SnakeKind, at: number): [number, number, number] {
  const rows = SHAPES[kind];
  const k = max(1, rows.findIndex(([share]) => share >= at));
  const [from, to] = [rows[k - 1], rows[k]];
  const t = step(0, 1, (at - from[0]) / (to[0] - from[0])) * 0.5 + 0.5 * ((at - from[0]) / (to[0] - from[0]));
  return [from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t, from[3] + (to[3] - from[3]) * t];
}

/** One half of a head: a shell over (or under) the mouth, and the pink inside it. */
function shell(kind: SnakeKind, upper: boolean): THREE.BufferGeometry {
  const [rows, columns] = [13, 13];
  const [position, color, index]: [number[], number[], number[]] = [[], [], []];
  const back = upper ? 0 : 0.06;
  // The last row is the tip of the snout, drawn together to close it.
  for (let i = 0; i <= rows; i += 1) {
    const last = i === rows;
    const at = last ? 1.025 : back + (1 - back) * (1 - pow(1 - i / (rows - 1), 1.35));
    const [wide, high, deep] = last ? [0.012, 0.012, 0.008] : section(kind, at);
    // As round as the neck where they meet.
    const square = 2 + 0.5 * step(0, 0.3, at);
    for (let j = 0; j <= columns; j += 1) {
      const a = (j / columns) * PI;
      // Square shoulders: the flat crown of a snake, and cheeks that stand straight up from the lip.
      const [c, s] = [cos(a), sin(a)];
      const k = pow(pow(abs(c), square) + pow(s, square), -1 / square);
      position.push(c * k * wide, upper ? s * k * high : -s * k * deep, at);
      color.push(...linear(headColor(kind, at, s, upper)));
    }
  }
  const row = columns + 1;
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < columns; j += 1) {
      const [a, b] = [i * row + j, (i + 1) * row + j];
      if (upper) index.push(a, b, a + 1, a + 1, b, b + 1);
      else index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const mouth = position.length / 3;
  for (let i = 0; i <= rows; i += 1) {
    const [left, right] = [i * row, i * row + columns];
    for (const from of [left, right]) {
      position.push(position[from * 3] * 0.9, upper ? 0.006 : -0.006, min(0.94, position[from * 3 + 2] * 0.97));
      color.push(...linear([0.78, 0.5, 0.47]));
    }
  }
  for (let i = 0; i < rows; i += 1) {
    const a = mouth + i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  if (upper) {
    const { at, up, size, iris } = EYES[kind];
    const [wide, high] = section(kind, at);
    for (const side of [1, -1]) {
      const eye = new THREE.SphereGeometry(size, 10, 8);
      const first = position.length / 3;
      const point = eye.attributes.position;
      const a = Math.asin(up);
      const k = pow(pow(cos(a), 2.5) + pow(sin(a), 2.5), -1 / 2.5);
      for (let i = 0; i < point.count; i += 1) {
        const [x, y, z] = [point.getX(i), point.getY(i), point.getZ(i)];
        position.push(side * (cos(a) * k * wide - size * 0.62) + x, sin(a) * k * high * 0.96 + y, at + z);
        // An upright slit in all but the coral snake.
        const pupil = abs(z) < size * 0.28 && abs(y) < size * 0.8;
        color.push(...linear(pupil ? [0.02, 0.02, 0.02] : iris));
      }
      for (const i of eye.index?.array ?? []) index.push(first + i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  // Small scales, laid on from above and from the side at once.
  const points = position.length / 3;
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: points }, (_, i) => [position[i * 3 + 2] * 7, (position[i * 3] + position[i * 3 + 1] * 0.6) * 9]).flat(), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const heads = new Map<SnakeKind, { upper: THREE.BufferGeometry; jaw: THREE.BufferGeometry }>();

/** In head lengths: z runs from the neck to the snout, and the mouth is at y 0. */
export function headOf(kind: SnakeKind): { upper: THREE.BufferGeometry; jaw: THREE.BufferGeometry } {
  let head = heads.get(kind);
  if (!head) heads.set(kind, (head = { upper: shell(kind, true), jaw: shell(kind, false) }));
  return head;
}

/** Forked, in head lengths, from the lip outward. */
export const TONGUE = ((): THREE.BufferGeometry => {
  const w = 0.016;
  const flat = [[-w, 0, 0], [w, 0, 0], [-w, 0, 0.36], [w, 0, 0.36], [-0.1, 0, 0.62], [0.1, 0, 0.62]].flat();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(flat.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 2, 5, 3]);
  return geometry;
})();
export const TONGUE_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x1a0d10, roughness: 0.4, side: THREE.DoubleSide });
