/* ================================================================== */
/*  The small things on skin: pores, and patches that are redder or    */
/*  oilier. One small picture, worked out here and repeated over       */
/*  everyone, so there is nothing more to download.                    */
/* ================================================================== */

import * as THREE from 'three';

const SIZE = 256;
const PORES = 1500;

/** Smooth noise that repeats, `cells` across. */
function patches(cells: number, random: () => number): (x: number, y: number) => number {
  const values = Array.from({ length: cells * cells }, random);
  const at = (x: number, y: number) => values[(y % cells) * cells + (x % cells)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const [px, py] = [(x / SIZE) * cells, (y / SIZE) * cells];
    const [ix, iy] = [Math.floor(px), Math.floor(py)];
    const [u, v] = [ease(px - ix), ease(py - iy)];
    return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
  };
}

/** The same numbers in the same order every time. */
export function seeded(seed: number): () => number {
  let now = seed;
  return () => {
    now = (Math.imul(now, 1664525) + 1013904223) >>> 0;
    return now / 4294967296;
  };
}

/** Red and green: which way the surface leans. Blue: redder or paler. Alpha: oily or dry. */
export function skinDetail(): THREE.DataTexture {
  const random = seeded(7);
  const height = new Float32Array(SIZE * SIZE);
  const grain = [patches(64, random), patches(128, random)];
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) height[y * SIZE + x] = grain[0](x, y) * 0.5 + grain[1](x, y) * 0.4;
  for (let i = 0; i < PORES; i += 1) {
    const [px, py, deep, wide] = [random() * SIZE, random() * SIZE, 0.5 + random() * 0.8, 1.2 + random() * 1.3];
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const [x, y] = [Math.floor(px) + dx, Math.floor(py) + dy];
        height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)] -= deep * Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (wide * wide));
      }
    }
  }
  const [large, small] = [patches(5, random), patches(17, random)];
  const [oil, dry] = [patches(4, random), patches(23, random)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const h = (dx: number, dy: number) => height[((y + dy + SIZE) % SIZE) * SIZE + ((x + dx + SIZE) % SIZE)];
      const lean = (slope: number) => 127.5 + 127.5 * THREE.MathUtils.clamp(slope * 0.55, -1, 1);
      data.set([lean(h(-1, 0) - h(1, 0)), lean(h(0, -1) - h(0, 1)), 255 * (large(x, y) * 0.6 + small(x, y) * 0.4), 255 * (oil(x, y) * 0.6 + dry(x, y) * 0.4)], (y * SIZE + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
