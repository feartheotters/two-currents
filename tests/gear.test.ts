import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { axeShapes, basketShape } from '../src/view/gear';
import { merge } from '../src/view/geo';

const trianglesOf = (shape: THREE.BufferGeometry): number => (shape.index?.count ?? 0) / 3;
const boxOf = (shape: THREE.BufferGeometry): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(shape.attributes.position as THREE.BufferAttribute);

describe('the scanned axe', () => {
  it('sits in the hand as the old one did: the grip at the origin, the blade up and ahead', () => {
    for (const level of ['near', 'far'] as const) {
      const [head, haft] = axeShapes(level).map(boxOf);
      expect(haft.min.y).toBeCloseTo(-0.2, 2);
      expect(haft.max.x - haft.min.x).toBeLessThan(0.05);
      // The handle ends inside the cord, so no gap shows.
      expect(haft.max.y).toBeGreaterThan(head.min.y + 0.01);
      expect(head.max.y).toBeGreaterThan(0.6);
      expect(head.max.y).toBeLessThan(0.68);
      expect(head.max.z).toBeGreaterThan(0.15);
      expect(head.min.z).toBeGreaterThan(-0.05);
      expect(head.max.x - head.min.x).toBeLessThan(0.08);
    }
  });

  it('is light enough for a phone, and lighter still on a rack', () => {
    const [near, far] = (['near', 'far'] as const).map((level) => axeShapes(level).reduce((sum, shape) => sum + trianglesOf(shape), 0));
    expect(near).toBeLessThan(800);
    expect(far).toBeLessThan(320);
  });

  it('keeps every part on its own room of the sheet', () => {
    const [near, far] = (['near', 'far'] as const).map((level) => axeShapes(level)[0].attributes.uv as THREE.BufferAttribute);
    for (const [uv, from, to] of [[near, 0, 720], [far, 872, 1024]] as const) {
      for (let i = 0; i < uv.count; i += 1) {
        expect(uv.getX(i) * 1024).toBeGreaterThanOrEqual(from);
        expect(uv.getX(i) * 1024).toBeLessThanOrEqual(to);
        // Below the basket's wall.
        expect((1 - uv.getY(i)) * 768).toBeGreaterThanOrEqual(279);
      }
    }
  });
});

describe('a basket', () => {
  const shape = basketShape(0.235, 0.22, '#c9a070');

  it('has the size it was asked for, and stands on the ground', () => {
    const box = boxOf(shape);
    expect(box.min.y).toBeGreaterThanOrEqual(0);
    expect(box.max.y).toBeCloseTo(0.232, 3);
    expect(box.max.x).toBeCloseTo(0.246, 2);
    expect(trianglesOf(shape)).toBeLessThan(300);
  });

  it('is closed: from every side, above and below, one sees the front of it', () => {
    const mesh = new THREE.Mesh(merge([shape.clone()]), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Raycaster();
    let hits = 0;
    let backs = 0;
    for (let i = 0; i < 300; i += 1) {
      const from = new THREE.Vector3().setFromSphericalCoords(2, Math.acos(1 - (2 * (i + 0.5)) / 300), i * 2.4 + 0.07);
      const aim = new THREE.Vector3(Math.cos(i) * 0.15, 0.1 + Math.sin(i * 1.7) * 0.09, Math.sin(i) * 0.15);
      ray.set(from, aim.sub(from).normalize());
      const [hit] = ray.intersectObject(mesh);
      if (!hit?.face) continue;
      hits += 1;
      if (hit.face.normal.dot(ray.ray.direction) > 0.01) backs += 1;
    }
    expect(hits).toBeGreaterThan(200);
    // A ray that runs along an edge can slip between two triangles.
    expect(backs / hits).toBeLessThan(0.01);
  });

  it('shows the weave in its own proportions, whatever the basket', () => {
    const wall = (radius: number, height: number) => {
      const { uv, position } = basketShape(radius, height, '#ffffff').attributes;
      // The outline runs foot first. The third and the fifth corner are on the outside of the wall.
      return (uv.getY(4) - uv.getY(3)) / ((position.getY(4) - position.getY(3)) / radius);
    };
    expect(wall(0.235, 0.22)).toBeCloseTo(wall(0.29, 0.2), 5);
  });
});
