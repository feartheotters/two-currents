/* ================================================================== */
/*  Boulders: the one shape of each, for the eye and for the feet.     */
/*  The view draws them from `pushed`; bodies are kept out of the same */
/*  stone by `outline`, and stand on it by `boulderTop`.               */
/* ================================================================== */

import { gap } from '../data/planet';
import { chance, clamp, lerp } from './math';

export interface Boulder {
  x: number;
  /** Height of its middle. It lies half sunk. */
  y: number;
  z: number;
  size: number;
  /** Which way it is turned. */
  turn: number;
  /** How far its folds are shifted, and how it is stretched along its own x, y and z. */
  folds: readonly [number, number, number];
  stretch: readonly [number, number, number];
  /** No part of it is farther from its middle than this. */
  most: number;
}

export function makeBoulder(x: number, z: number, size: number, ground: number): Boulder {
  const seed = x * 1.3 + z;
  const stretch = [0.92 + chance(seed + 3) * 0.2, 0.62 + chance(seed + 4) * 0.4, 0.78 + chance(seed + 5) * 0.28] as const;
  return {
    x, z, size, stretch,
    y: ground + size * 0.12,
    turn: chance(x + z) * 6.28,
    folds: [chance(seed) * 6.28, chance(seed + 1) * 6.28, chance(seed + 2) * 6.28],
    most: size * Math.max(...stretch) * 1.5,
  };
}

/**
 * How far out the stone is in one direction, in its own turn and before it is stretched, at size 1. It is a block with
 * its corners worn off: a ball pushed toward the faces of a cube, and in and out in broad folds.
 */
export function pushed({ folds: [a, b, c] }: Boulder, x: number, y: number, z: number): number {
  const square = 1 / (0.45 + 0.55 * Math.max(Math.abs(x), Math.abs(y), Math.abs(z))) / 1.12;
  const [px, py, pz] = [x * square, y * square, z * square];
  return square * (1 + 0.09 * Math.sin(px * 3.1 + a) * Math.sin(pz * 2.7 + b) + 0.05 * Math.sin(py * 6.3 + px * 4 + c) + 0.025 * Math.sin(pz * 11 + py * 7 + a));
}

/** Metres from a point to the stone, along the line to its middle. Less than nothing inside it. */
export function boulderGap(stone: Boulder, x: number, y: number, z: number): number {
  const [dx, dy, dz] = [gap(x - stone.x), y - stone.y, gap(z - stone.z)];
  const away = Math.hypot(dx, dy, dz);
  if (away < 1e-6) return -stone.size;
  const [sin, cos] = [Math.sin(stone.turn), Math.cos(stone.turn)];
  const [wide, high, deep] = stone.stretch;
  const [lx, ly, lz] = [(cos * dx - sin * dz) / wide, dy / high, (sin * dx + cos * dz) / deep];
  const long = Math.hypot(lx, ly, lz);
  return away * (1 - (pushed(stone, lx / long, ly / long, lz / long) * stone.size) / long);
}

/* ------------------------------ Outline ---------------------------- */

const SIDES = 72;
const LAYERS = 40;

/** How far the stone reaches from its middle, on the level: for each side, layer by layer from the bottom up. */
const profiles = new WeakMap<Boulder, Float32Array>();

function profileOf(stone: Boulder): Float32Array {
  const known = profiles.get(stone);
  if (known) return known;
  const profile = new Float32Array(SIDES * LAYERS);
  for (let side = 0; side < SIDES; side += 1) {
    const angle = (side / SIDES) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    for (let step = 0; step <= 240; step += 1) {
      const rise = (step / 240 - 0.5) * Math.PI;
      const [flat, up] = [Math.cos(rise), Math.sin(rise)];
      const far = stone.most - boulderGap(stone, stone.x + cos * flat * stone.most, stone.y + up * stone.most, stone.z + sin * flat * stone.most);
      const layer = clamp(Math.floor(((up * far) / stone.most + 1) * 0.5 * LAYERS), 0, LAYERS - 1);
      profile[side * LAYERS + layer] = Math.max(profile[side * LAYERS + layer], flat * far);
    }
  }
  profiles.set(stone, profile);
  return profile;
}

/** How far the stone stands out on one side (0 is +x, turning toward +z), counting only what is between two heights. 0 where there is none. */
export function outline(stone: Boulder, angle: number, low = -Infinity, high = Infinity): number {
  const profile = profileOf(stone);
  const layerOf = (y: number): number => clamp(Math.floor(((y - stone.y) / stone.most + 1) * 0.5 * LAYERS), -1, LAYERS);
  const [from, to] = [Math.max(0, layerOf(low)), Math.min(LAYERS - 1, layerOf(high))];
  const at = (((angle / (Math.PI * 2)) % 1) + 1) % 1 * SIDES;
  const reach = (side: number): number => {
    let most = 0;
    for (let layer = from; layer <= to; layer += 1) most = Math.max(most, profile[(side % SIDES) * LAYERS + layer]);
    return most;
  };
  return lerp(reach(Math.floor(at)), reach(Math.floor(at) + 1), at % 1);
}

/* --------------------------- All of them --------------------------- */

const boulders: Boulder[] = [];

export function registerBoulder(stone: Boulder): void {
  boulders.push(stone);
}

/** The boulders that may reach within `range` of a point, on the level. */
export function bouldersNear(x: number, z: number, range = 0): Boulder[] {
  return boulders.filter((stone) => Math.abs(gap(x - stone.x)) < stone.most + range && Math.abs(gap(z - stone.z)) < stone.most + range);
}

/** The top of the highest boulder over a point, or null. */
export function boulderTop(x: number, z: number): number | null {
  let top: number | null = null;
  for (const stone of boulders) {
    const [dx, dz] = [gap(x - stone.x), gap(z - stone.z)];
    if (dx * dx + dz * dz >= stone.most * stone.most) continue;
    const step = stone.most / 16;
    for (let y = stone.y + stone.most; y > stone.y - stone.size * 0.3; y -= step) {
      if (boulderGap(stone, x, y, z) > 0) continue;
      let [low, high] = [y, y + step];
      for (let i = 0; i < 9; i += 1) {
        const middle = (low + high) / 2;
        if (boulderGap(stone, x, middle, z) > 0) high = middle;
        else low = middle;
      }
      if (top === null || high > top) top = high;
      break;
    }
  }
  return top;
}
