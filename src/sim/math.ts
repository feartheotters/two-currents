/* ================================================================== */
/*  Small math helpers shared by the whole simulation. No three.js.    */
/* ================================================================== */

import { gap, WORLD_SIZE } from '../data/planet';

export interface Vec2 {
  x: number;
  z: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(gap(bx - ax), gap(bz - az));
}

/** Moves `current` toward `target` by at most `maxDelta`. */
export function approach(current: number, target: number, maxDelta: number): number {
  const delta = target - current;
  return Math.abs(delta) <= maxDelta ? target : current + Math.sign(delta) * maxDelta;
}

/** Shortest signed angle from a to b, in radians. */
export function angleDelta(a: number, b: number): number {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function approachAngle(current: number, target: number, maxDelta: number): number {
  const delta = angleDelta(current, target);
  return Math.abs(delta) <= maxDelta ? target : current + Math.sign(delta) * maxDelta;
}

/** Yaw whose forward vector (sin, cos) points along (dx, dz). */
export function yawOf(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/* --------------------------- Segments ------------------------------ */

/** Distance from a point to a segment, and how far along the segment (0..1) the nearest point is. */
export function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const [ox, oz] = [gap(px - ax), gap(pz - az)];
  const t = lengthSq === 0 ? 0 : clamp((ox * dx + oz * dz) / lengthSq, 0, 1);
  return { d: Math.hypot(ox - dx * t, oz - dz * t), t };
}

export function polylineDistance(px: number, pz: number, points: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const { d } = segmentDistance(px, pz, points[i].x, points[i].z, points[i + 1].x, points[i + 1].z);
    if (d < best) best = d;
  }
  return best;
}

export function polylineLength(points: readonly Vec2[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) total += distance(points[i].x, points[i].z, points[i + 1].x, points[i + 1].z);
  return total;
}

/** Point at a given distance along a polyline. */
export function pointAlong(points: readonly Vec2[], along: number): Vec2 {
  let left = along;
  for (let i = 0; i < points.length - 1; i += 1) {
    const length = distance(points[i].x, points[i].z, points[i + 1].x, points[i + 1].z);
    if (left <= length) {
      const t = length === 0 ? 0 : left / length;
      return { x: lerp(points[i].x, points[i + 1].x, t), z: lerp(points[i].z, points[i + 1].z, t) };
    }
    left -= length;
  }
  return points[points.length - 1];
}

/* ------------------------------ Noise ------------------------------ */

function hash(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const top = lerp(hash(ix, iz), hash(ix + 1, iz), ux);
  const bottom = lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), ux);
  return lerp(top, bottom, uz) * 2 - 1;
}

/** Three octaves of value noise, roughly in [-1, 1]. Deterministic. */
export function fbm(x: number, z: number): number {
  return valueNoise(x, z) * 0.57 + valueNoise(x * 2.03 + 17.1, z * 2.03 - 9.4) * 0.29 + valueNoise(x * 4.01 - 31.7, z * 4.01 + 5.3) * 0.14;
}

/** One octave of noise that closes on itself: `count` bumps in once round the world, each way. */
function roundNoise(x: number, z: number, count: number, salt: number): number {
  const [u, v] = [(x / WORLD_SIZE + 0.5) * count, (z / WORLD_SIZE + 0.5) * count];
  const [ix, iz] = [Math.floor(u), Math.floor(v)];
  const [fx, fz] = [u - ix, v - iz];
  const at = (i: number, j: number): number => hash((((ix + i) % count) + count) % count + salt, (((iz + j) % count) + count) % count - salt);
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(at(0, 0), at(1, 0), ux), lerp(at(0, 1), at(1, 1), ux), uz) * 2 - 1;
}

/** As `fbm`, but with no seam: the same all the way round the world. `size` is metres from bump to bump. */
export function roundFbm(x: number, z: number, size: number, salt = 0): number {
  const count = Math.max(1, Math.round(WORLD_SIZE / size));
  return roundNoise(x, z, count, salt) * 0.57 + roundNoise(x, z, count * 2, salt + 71) * 0.29 + roundNoise(x, z, count * 4, salt + 137) * 0.14;
}

/** The same number every time for the same input, 0 to 1. For variety that must not change between runs. */
export function chance(seed: number): number {
  const wave = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return wave - Math.floor(wave);
}
