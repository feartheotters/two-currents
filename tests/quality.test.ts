import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { keepChoice, markSlow, readChoice, resolveLevel } from '../src/app/graphics';
import { groundHeight } from '../src/sim/terrain';
import { memoryStorage } from '../src/sim/save';
import type { Assets } from '../src/view/assets';
import { createFlora } from '../src/view/flora';
import { dotsPerPixel, levelFor, QUALITY, SlowWatch } from '../src/view/quality';
import { createSky } from '../src/view/sky';
import { gatherSky } from '../src/view/skyLight';
import { blankSurfaces } from './viewHelpers';

const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)';

describe('which graphics a device gets', () => {
  it('gives High to graphics cards', () => {
    for (const gpu of [RTX, 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti Direct3D11)', 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)']) expect(levelFor({ gpu, touch: false }), gpu).toBe('high');
  });

  it('gives Low to phones, to graphics built into a processor, and to anything it does not know', () => {
    for (const gpu of ['Apple GPU', 'Adreno (TM) 750', 'Mali-G715', 'ANGLE (Intel, Intel(R) UHD Graphics (0x0000A788) Direct3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) Direct3D11)', 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)', 'ANGLE (AMD, AMD Radeon(TM) RX Vega 10 Graphics Direct3D11)', 'ANGLE (AMD, AMD Radeon 780M Graphics Direct3D11)', 'ANGLE (NVIDIA, NVIDIA GeForce GT 710 Direct3D11)', 'WebKit WebGL', '']) expect(levelFor({ gpu, touch: false }), gpu).toBe('low');
    expect(levelFor({ gpu: RTX, touch: true })).toBe('low');
  });

  it('keeps the player’s choice over its own', () => {
    const storage = memoryStorage();
    const device = { gpu: RTX, touch: false };
    expect(readChoice(storage)).toBe('auto');
    expect(resolveLevel(storage, 'auto', device)).toBe('high');
    keepChoice(storage, 'low');
    expect(resolveLevel(storage, readChoice(storage), device)).toBe('low');
    storage.setItem('two-currents-3d/graphics', 'ultra');
    expect(readChoice(storage)).toBe('auto');
  });

  it('does not try High again on a chip that was too slow for it, unless asked', () => {
    const storage = memoryStorage();
    markSlow(storage, RTX);
    expect(resolveLevel(storage, 'auto', { gpu: RTX, touch: false })).toBe('low');
    expect(resolveLevel(storage, 'high', { gpu: RTX, touch: false })).toBe('high');
    expect(resolveLevel(storage, 'auto', { gpu: 'NVIDIA GeForce RTX 5090', touch: false })).toBe('high');
  });

  it('calls High too slow after two slow stretches in a row, not after one', () => {
    const watch = new SlowWatch();
    const stretch = (p50: number): boolean => Array.from({ length: 51 }, () => watch.tooSlow(0.1, () => p50)).some(Boolean);
    expect([stretch(50), stretch(6), stretch(50)]).toEqual([false, false, false]);
    expect(stretch(50)).toBe(true);
  });
});

describe('what each setting draws', () => {
  it('keeps phones at the sharpness they were measured at, and High inside its limit', () => {
    expect(dotsPerPixel(QUALITY.low, { width: 440, height: 806, ratio: 3 })).toBe(1.5);
    expect(dotsPerPixel(QUALITY.low, { width: 1280, height: 720, ratio: 1 })).toBe(1);
    expect(dotsPerPixel(QUALITY.high, { width: 1920, height: 1080, ratio: 1 })).toBe(1.5);
    const ratio = dotsPerPixel(QUALITY.high, { width: 3840, height: 2160, ratio: 2 });
    expect(3840 * 2160 * ratio * ratio).toBeLessThanOrEqual(QUALITY.high.dots.most * 1.001);
  });

  it('grows more forest on High, and goes back to exactly the same on Low', () => {
    const scene = new THREE.Scene();
    const flora = createFlora(scene, blankSurfaces() as unknown as Assets, null);
    const camera = new THREE.PerspectiveCamera(68, 1.6, 0.15, 900);
    camera.position.set(-20, groundHeight(-20, -120) + 1.75, -120);
    const draw = () => {
      flora.update(camera, camera.position, 0, 0);
      const meshes = scene.children.filter((node): node is THREE.InstancedMesh => node instanceof THREE.InstancedMesh);
      const plants = meshes.filter((mesh) => mesh.name.startsWith('undergrowth'));
      return { ...flora.forest.counts(), plants: plants.reduce((sum, mesh) => sum + mesh.count, 0), shadows: meshes.filter((mesh) => mesh.castShadow).length };
    };
    const low = draw();
    flora.setQuality(QUALITY.high);
    const high = draw();
    expect(high.near).toBeGreaterThan(low.near);
    expect(high.plants).toBeGreaterThan(low.plants * 2);
    expect(high.shadows).toBeGreaterThan(low.shadows);
    flora.setQuality(QUALITY.low);
    expect(draw()).toEqual(low);
  });

  it('resizes the sun’s shadows', () => {
    const sky = createSky(new THREE.Scene(), new THREE.Texture());
    expect(sky.sun.shadow.mapSize.x).toBe(1024);
    sky.setQuality(QUALITY.high);
    expect(sky.sun.shadow.mapSize.x).toBe(4096);
    expect(sky.sun.shadow.camera.right).toBe(80);
  });
});

describe('light from the whole sky, for High', () => {
  const luminance = (c: THREE.Vector3) => 0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z;
  const lightAt = (hours: number) => {
    const sky = createSky(new THREE.Scene(), new THREE.Texture());
    sky.update(hours, new THREE.Vector3(), 1);
    const all = new THREE.SphericalHarmonics3();
    gatherSky(all, sky, sky.fill);
    return { sky, on: (facing: THREE.Vector3) => all.getIrradianceAt(facing, new THREE.Vector3()) };
  };

  it('is as bright from above as the light of Low, at every hour', () => {
    for (const hours of [0, 5.5, 6.7, 9, 12, 16, 17.6, 19, 22]) {
      const { sky, on } = lightAt(hours);
      const { r, g, b } = sky.fill.color;
      const low = luminance(new THREE.Vector3(r, g, b)) * sky.fill.intensity;
      const high = luminance(on(new THREE.Vector3(0, 1, 0)));
      expect(high / low, `at ${hours}`).toBeGreaterThan(0.85);
      expect(high / low, `at ${hours}`).toBeLessThan(1.15);
    }
  });

  it('is brighter on the side toward a low sun', () => {
    const { sky, on } = lightAt(7);
    const toward = new THREE.Vector3(sky.sunDir.x, 0, sky.sunDir.z).normalize();
    expect(luminance(on(toward))).toBeGreaterThan(luminance(on(toward.clone().negate())) * 1.05);
  });

  it('and contact shadows are left out of Low', () => {
    expect(QUALITY.low.skyLight).toBe(false);
    expect(QUALITY.low.contact).toBeNull();
    expect(QUALITY.high.skyLight).toBe(true);
    expect(QUALITY.high.contact).not.toBeNull();
  });
});
