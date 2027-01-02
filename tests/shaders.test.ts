import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { animalMaterial } from '../src/view/animals';
import { blended } from '../src/view/blend';
import { createBodyLook } from '../src/view/bodyLook';
import { impostorMaterial } from '../src/view/impostors';
import { leafMaterial, leafShadowMaterial, shapeBoughs } from '../src/view/leafMaterial';
import { swap } from '../src/view/shaderEdit';
import '../src/view/roomLight';
import '../src/view/skyLight';
import { scannedWood } from '../src/view/scans';
import { boulderMaterial } from '../src/view/stone';
import { groundMaterial } from '../src/view/terrainMesh';
import { soakWood } from '../src/view/wet';
import type { Assets } from '../src/view/assets';
import { blankSurfaces } from './viewHelpers';

const { ShaderChunk, ShaderLib } = THREE;

/** Runs a material's own changes on the shader that three.js would hand it. */
function edited(material: THREE.Material, kind: 'standard' | 'physical' | 'lambert' | 'depth'): { vertexShader: string; fragmentShader: string } {
  const { vertexShader, fragmentShader } = ShaderLib[kind];
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  return shader;
}

describe('changes to the shaders of three.js', () => {
  it('fail loudly when the piece is gone or there twice', () => {
    expect(swap('a b c', ['b', '$&x'], ['c', 'd'])).toBe('a $&x d');
    expect(() => swap('a c', ['b', 'x'])).toThrow('found 0');
    expect(() => swap('b b', ['b', 'x'])).toThrow('found 2');
  });

  it('all find their piece in this version of three.js', () => {
    const assets = blankSurfaces() as Assets;
    const blank = new THREE.Texture();
    const skin = { map: blank, normalMap: blank, arm: blank, tone: new THREE.Color(1, 1, 1) };
    const leaf = { sway: 0.1, tall: 3 };
    for (const [material, kind] of [
      [groundMaterial(assets), 'standard'],
      [boulderMaterial(assets.plain.rock), 'standard'],
      [soakWood(new THREE.MeshStandardMaterial()), 'standard'],
      [animalMaterial(assets.animals), 'standard'],
      [scannedWood(assets), 'lambert'],
      [createBodyLook(skin, blank).body, 'physical'],
      [createBodyLook(skin, blank, blank).body, 'physical'],
      [leafMaterial(assets, leaf), 'lambert'],
      [leafShadowMaterial(assets, leaf), 'depth'],
      [leafMaterial(assets, { ...leaf, loose: 0.9, boughs: true }), 'lambert'],
      [shapeBoughs(new THREE.MeshLambertMaterial(), 0.9), 'lambert'],
      [shapeBoughs(new THREE.MeshDepthMaterial(), 0.9), 'depth'],
      [blended(leafMaterial(assets, { ...leaf, loose: 0.9, boughs: true })), 'lambert'],
      [blended(leafShadowMaterial(assets, leaf)), 'depth'],
      [blended(shapeBoughs(new THREE.MeshLambertMaterial(), 0.9)), 'lambert'],
      [blended(new THREE.MeshDepthMaterial()), 'depth'],
      [blended(impostorMaterial({ texture: blank, sizes: [] })), 'lambert'],
      [createBodyLook(skin, blank).hair, 'standard'],
      [impostorMaterial({ texture: blank, sizes: [] }), 'lambert'],
      [impostorMaterial({ texture: blank, sizes: [] }, { end: { value: 500 } }), 'lambert'],
    ] as const) expect(edited(material, kind)).not.toMatchObject({ vertexShader: ShaderLib[kind].vertexShader, fragmentShader: ShaderLib[kind].fragmentShader });
  });

  it('let a room take its share of the light, on every lit material, from one list', () => {
    expect(ShaderChunk.lights_fragment_begin).toContain('irradiance = roomShade(');
    expect(ShaderChunk.lights_fragment_begin).toContain('directLight.color *= roomSun(');
    for (const kind of ['physical', 'lambert'] as const) expect(ShaderLib[kind].uniforms.room.value).toBe(ShaderLib.standard.uniforms.room.value);
    expect(THREE.UniformsUtils.clone(ShaderLib.standard.uniforms).room.value).toBe(ShaderLib.standard.uniforms.room.value);
  });

  it('light every lit material from all round once, and share one list of colours', () => {
    expect(ShaderChunk.lights_fragment_begin).toContain('irradiance += skyIrradiance(');
    expect(ShaderChunk.lights_fragment_maps).not.toContain('getIBLIrradiance');
    const colours = ShaderLib.standard.uniforms.skyAround.value as Float32Array;
    for (const kind of ['physical', 'lambert'] as const) expect(ShaderLib[kind].uniforms.skyAround.value).toBe(colours);
    // three.js copies a material's uniforms when it is first drawn. A copy of this one would never change again.
    expect(THREE.UniformsUtils.clone(ShaderLib.standard.uniforms).skyAround.value).toBe(colours);
  });
});
