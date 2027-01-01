/* ================================================================== */
/*  Wet banks and wet posts. What stands near the river's level is     */
/*  darker and shines, as earth and wood do when water has just been   */
/*  there. It is worked out from height alone, so it follows the flood */
/*  up and down, and costs no texture read.                            */
/* ================================================================== */

import * as THREE from 'three';
import { dropOf } from './curve';
import { swap } from './shaderEdit';

/** The river's height, shared by everything that can be wet. */
export const wetLevel = { value: -100 };

/** How hard it is raining this moment, 0 to 1. The river shows a ring for every drop. */
export const fallingRain = { value: 0 };

/** How full the puddles are: 0 is dry earth, 1 is pouring rain. They never dry out quite: it rained last night, and will again. */
export const puddled = { value: 0.4 };
const LEAST = 0.4;

/** Rain fills the puddles in half a minute. They take some minutes to go down. */
export function rainOn(raining: boolean, dt: number): void {
  puddled.value = Math.min(1, Math.max(LEAST, puddled.value + (raining ? dt / 40 : -dt / 300)));
}

/** Goes after `roughnessFactor` and `diffuseColor` are known. `reach` is how many metres up the water soaks, `grain` a rough edge for it. */
export const soak = (reach: number, grain: string): string => /* glsl */ `
  vec3 wetAt = ( ( vec4( - vViewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
  float overWater = wetAt.y + ${dropOf('( wetAt.xz - cameraPosition.xz )')} - wetLevel;
  float wet = 1.0 - smoothstep(0.02, ${reach.toFixed(2)}, overWater + ${grain});
  diffuseColor.rgb *= 1.0 - 0.5 * wet;
  roughnessFactor = mix(roughnessFactor, 0.32, wet * 0.8);
`;

/** Makes the wood of posts, ladders and hulls dark where the river wets it. */
export function soakWood(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wetLevel = wetLevel;
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nuniform float wetLevel;'],
      ['#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${soak(0.34, '(diffuseColor.g - 0.3) * 0.25')}`],
    );
  };
  return material;
}
