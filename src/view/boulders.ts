/* Stones too big to step over, half sunk where they lie. The sim says where, and how wide. */
import * as THREE from 'three';
import { getLayout } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import { chance, mergeIndexed } from './geo';
import type { Materials } from './materials';
import { settle } from './thrift';
import { byZone, type Zones } from './zones';

/** Metres of stone to one width of the picture. */
const TILE = 1.6;

/** A block with its corners worn off, pushed in and out in broad folds. */
function boulder(seed: number, size: number): THREE.BufferGeometry {
  const ball = new THREE.SphereGeometry(1, 18, 12);
  const position = ball.attributes.position as THREE.BufferAttribute;
  const uv = ball.attributes.uv as THREE.BufferAttribute;
  const color = new Float32Array(position.count * 3);
  const p = new THREE.Vector3();
  const [a, b, c] = [chance(seed) * 6.28, chance(seed + 1) * 6.28, chance(seed + 2) * 6.28];
  const [wide, high, deep] = [0.92 + chance(seed + 3) * 0.2, 0.62 + chance(seed + 4) * 0.4, 0.78 + chance(seed + 5) * 0.28];
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    // Squarer than a ball: every point is pushed toward the face of a cube.
    p.multiplyScalar(1 / (0.45 + 0.55 * Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))) / 1.12);
    const fold = 1 + 0.09 * Math.sin(p.x * 3.1 + a) * Math.sin(p.z * 2.7 + b) + 0.05 * Math.sin(p.y * 6.3 + p.x * 4 + c) + 0.025 * Math.sin(p.z * 11 + p.y * 7 + a);
    p.multiplyScalar(fold);
    p.set(p.x * wide, p.y * high, p.z * deep).multiplyScalar(size);
    position.setXYZ(i, p.x, p.y, p.z);
    uv.setXY(i, (p.x + p.z * 0.6) / TILE, (p.y + p.z * 0.5) / TILE);
    // Damp and mossy toward the ground, bleached on top.
    const lift = THREE.MathUtils.clamp(p.y / (size * high) * 0.5 + 0.5, 0, 1);
    const moss = THREE.MathUtils.clamp(0.75 - lift + 0.2 * Math.sin(p.x * 5 + p.z * 4 + b), 0, 1) * 0.5;
    const tone = 0.5 + 0.5 * lift;
    color.set([tone * (0.95 - 0.35 * moss), tone * (0.9 - 0.05 * moss), tone * (0.82 - 0.45 * moss)], i * 3);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(color, 3));
  ball.computeVertexNormals();
  return ball;
}

export function buildBoulders(scene: THREE.Scene, materials: Materials, zones: Zones): void {
  for (const stones of byZone(getLayout().boulders)) {
    const mesh = new THREE.Mesh(
      mergeIndexed(stones.map(({ x, z, size }) => boulder(x * 1.3 + z, size).rotateY(chance(x + z) * 6.28).translate(x, groundHeight(x, z) + size * 0.12, z))),
      materials.rock,
    );
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'boulders';
    scene.add(settle(zones.add(mesh, stones)));
  }
}
