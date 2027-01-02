import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BULKY, TONES } from '../src/view/furnish';
import { Batch, tint } from '../src/view/geo';

const box = (x: number) => tint(new THREE.BoxGeometry(1, 1, 1).translate(x, 0, 0), '#ffffff');
const wood = new THREE.MeshStandardMaterial({ vertexColors: true });
const clay = new THREE.MeshStandardMaterial({ vertexColors: true });
const net = new THREE.MeshStandardMaterial({ vertexColors: true });
const plain = new THREE.MeshStandardMaterial({ vertexColors: true });

describe('things seen from far off', () => {
  const batch = new Batch<'wood' | 'clay' | 'net' | 'cord'>().add('wood', box(0)).add('clay', box(3)).add('net', box(6)).add('cord', box(9));
  const casts = (stuff: string) => stuff === 'wood' || stuff === 'clay';
  const close = batch.build({ wood, clay, net, cord: clay }, casts, ['cord']);
  const far = batch.distant({ wood, clay, net, cord: clay }, casts, ['cord'], { wood: new THREE.Color(0.5, 0.25, 0.1) }, plain);
  const one = far.getObjectByName('distant') as THREE.Mesh;

  it('draws all that is solid in one go, and leaves the rest as it was', () => {
    expect(close.children.map(({ name }) => name)).toEqual(['wood', 'clay', 'net', 'cord']);
    expect(far.children.map(({ name }) => name)).toEqual(['net', 'distant']);
    expect(one.geometry.index?.count).toBe(108);
  });

  it('throws the shadow of what has bulk only', () => {
    const drawn = (mesh: THREE.Mesh): number => {
      const args = [] as unknown as Parameters<typeof mesh.onBeforeShadow>;
      mesh.onBeforeShadow(...args);
      const { count } = mesh.geometry.drawRange;
      mesh.onAfterShadow(...args);
      return count;
    };
    expect(close.children.filter((mesh) => (mesh as THREE.Mesh).castShadow).map((mesh) => drawn(mesh as THREE.Mesh))).toEqual([72]);
    expect(one.castShadow && drawn(one)).toBe(72);
    expect(one.geometry.drawRange.count).toBe(Infinity);
  });

  it('gives each part the average colour of its stuff, without touching the near version', () => {
    const near = (close.getObjectByName('wood') as THREE.Mesh).geometry.attributes;
    expect(one.geometry.attributes.color.getY(0)).toBeCloseTo(0.25);
    expect(one.geometry.attributes.color.getY(24)).toBeCloseTo(1);
    expect(near.color.getY(0)).toBeCloseTo(1);
  });

  it('shares its shape with the near version, so what floats away or is picked up is gone from both', () => {
    const near = (close.getObjectByName('wood') as THREE.Mesh).geometry;
    expect(one.geometry.attributes.position).toBe(near.attributes.position);
    expect(one.geometry.index).toBe(near.index);
  });

  it('has a colour for every stuff with bulk, or it would turn white a few steps away', () => {
    expect(BULKY.filter((stuff) => !TONES[stuff])).toEqual([]);
  });
});
