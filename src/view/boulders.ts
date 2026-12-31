/* Stones too big to step over, half sunk where they lie. The sim says where, and what shape: sim/boulders.ts. */
import * as THREE from 'three';
import { pushed, type Boulder } from '../sim/boulders';
import { getLayout } from '../sim/layout';
import { mergeIndexed } from './geo';
import type { Materials } from './materials';
import { settle } from './thrift';
import { byZone, type Zones } from './zones';

/** Metres of stone to one width of the picture. */
const TILE = 1.6;

/** Drawn finely enough that the flat faces between its corners stay within a finger's width of the true stone. A small one needs fewer corners. */
export function boulderShape(stone: Boulder): THREE.BufferGeometry {
  const { size, folds: [, b], stretch: [wide, high, deep] } = stone;
  const around = Math.max(16, Math.round(17 * Math.sqrt(size)));
  const ball = new THREE.SphereGeometry(1, around, Math.round(around * 0.65));
  const position = ball.attributes.position as THREE.BufferAttribute;
  const uv = ball.attributes.uv as THREE.BufferAttribute;
  const color = new Float32Array(position.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    p.multiplyScalar(pushed(stone, p.x, p.y, p.z));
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
  return ball.rotateY(stone.turn).translate(stone.x, stone.y, stone.z);
}

export function buildBoulders(scene: THREE.Scene, materials: Materials, zones: Zones): void {
  for (const stones of byZone(getLayout().boulders)) {
    const mesh = new THREE.Mesh(
      mergeIndexed(stones.map(boulderShape)),
      materials.rock,
    );
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'boulders';
    scene.add(settle(zones.add(mesh, stones)));
  }
}
