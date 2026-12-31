/* ================================================================== */
/*  What the animals' movements have in common: restlessness, turning  */
/*  the head to look at someone, and where a foot is in a stride.      */
/* ================================================================== */

import * as THREE from 'three';
import type { Side } from './animals';

const { sin, cos, PI } = Math;
export const smooth = (a: number, b: number, x: number): number => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Slow restless movement, -1 to 1, that does not repeat in a way you would notice. */
export const drift = (t: number, seed: number): number => (sin(t + seed * 7.1) + sin(t * 0.61 + seed * 3.7) + sin(t * 0.37 + seed)) / 3;
/** Something that happens now and then: rises to 1 and back over `length` seconds, every `every` seconds. */
export const now_and_then = (t: number, every: number, length: number): number => {
  const at = THREE.MathUtils.euclideanModulo(t, every);
  return at < length ? smooth(0, length * 0.2, at) * smooth(length, length * 0.8, at) : 0;
};

/** How far to turn the head, left and up, to look at someone. Fades out past `range`. */
export function glance(root: THREE.Object3D, head: number, person: THREE.Vector3 | null, range: number): { yaw: number; pitch: number; keen: number } {
  if (!person) return { yaw: 0, pitch: 0, keen: 0 };
  const [dx, dy, dz] = [person.x - root.position.x, person.y - root.position.y - head, person.z - root.position.z];
  const away = Math.hypot(dx, dz);
  const yaw = Math.atan2(sin(Math.atan2(dx, dz) - root.rotation.y), cos(Math.atan2(dx, dz) - root.rotation.y));
  const keen = smooth(range, range * 0.7, away) * smooth(2.6, 1.9, Math.abs(yaw));
  return { yaw: THREE.MathUtils.clamp(yaw, -1.1, 1.1) * keen, pitch: THREE.MathUtils.clamp(-Math.atan2(dy, away), -0.6, 0.6) * keen, keen };
}

/** `down` is the share of a stride a foot is on the ground, `start` when each foot begins it. */
export interface Gait {
  down: number;
  stride: number;
  lift: number;
  start: Record<'hind_l' | 'hind_r' | 'fore_l' | 'fore_r', number>;
}

/** Where a paw is at a moment of the stride, and how far through its push it is. */
export function pawAt(phase: number, { down, stride, lift }: Gait): Side & { push: number; swing: number } {
  const p = THREE.MathUtils.euclideanModulo(phase, 1);
  if (p < down) return { y: 0, z: stride * (0.5 - p / down), push: p / down, swing: 0 };
  const s = (p - down) / (1 - down);
  return { y: lift * sin(s * PI), z: stride * (-0.5 + smooth(0, 1, s)), push: 1 - s, swing: sin(s * PI) };
}

