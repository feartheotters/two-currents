import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PORT } from '../src/data/places';
import { MirroredWorld, riverAhead } from '../src/view/mirror';

const LEVEL = 1.4;

function lookingFrom(from: [number, number, number], to: [number, number, number]): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 900);
  camera.position.set(...from);
  camera.lookAt(...to);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

describe('the mirrored world', () => {
  const camera = lookingFrom([-138, 3.2, 190], [-160, 1.2, 200]);
  const under = new MirroredWorld(null as unknown as THREE.WebGLRenderer, 0.5).aim(camera, LEVEL);

  it('shows a thing where its reflection is seen, the right way up once turned over', () => {
    for (const [x, y, z] of [[-150, 2, 194], [-155, 5, 200], [-146, 1.5, 192]]) {
      const reflected = new THREE.Vector3(x, 2 * LEVEL - y, z).project(camera);
      const drawn = new THREE.Vector3(x, y, z).project(under);
      expect(Math.abs(drawn.x)).toBeCloseTo(Math.abs(reflected.x), 4);
      expect(Math.abs(drawn.y)).toBeCloseTo(Math.abs(reflected.y), 4);
      expect(drawn.z).toBeGreaterThan(-1);
    }
  });

  it('cuts away what is under water', () => {
    expect(new THREE.Vector3(-150, LEVEL - 0.3, 194).project(under).z).toBeLessThan(-1);
  });

  it('is only drawn with the river in front', () => {
    expect(riverAhead(camera, LEVEL)).toBe(true);
    expect(riverAhead(lookingFrom([PORT.pierX, 5, PORT.pierEndZ], [PORT.pierX, 3, PORT.pierEndZ + 20]), LEVEL)).toBe(true);
    // The western ridge trail, looking along it.
    expect(riverAhead(lookingFrom([-20, 16, -145], [0, 15, -140]), LEVEL)).toBe(false);
  });
});
