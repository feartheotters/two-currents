/* ================================================================== */
/*  From one level of detail to the next without a jump. Over a few    */
/*  metres both are drawn, each in the dots that the other leaves out. */
/*  Each tree carries the distance at which a level comes in and the   */
/*  one at which it goes, and the shader does the rest, so it moves on */
/*  with every frame and not only when the trees are sorted anew.      */
/* ================================================================== */

import type * as THREE from 'three';
import { eye } from './leafMaterial';
import { swap } from './shaderEdit';

/** Share of the distance, to each side of it, over which two levels change over. */
export const BAND = 0.06;
/** For a level that never goes. */
export const NEVER = 1e6;

/** Makes a material of trees drawn many at a time obey the attribute `shown`: metres at which a level comes in, and goes. */
export function blended<M extends THREE.Material>(material: M): M {
  const [before, key] = [material.onBeforeCompile, material.customProgramCacheKey];
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.viewer = eye;
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', '#include <common>\nattribute vec2 shown;\nuniform vec3 viewer;\nvarying vec2 vShown;'],
      ['#include <begin_vertex>', `#include <begin_vertex>
      float outTo = distance(instanceMatrix[3].xz, viewer.xz);
      vShown = smoothstep(shown * ${(1 - BAND).toFixed(3)}, shown * ${(1 + BAND).toFixed(3)} + 0.001, vec2(outTo));`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nvarying vec2 vShown;'],
      ['#include <alphatest_fragment>', `#include <alphatest_fragment>
      if (vShown.x < 1.0 || vShown.y > 0.0) {
        float dot_ = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (dot_ >= vShown.x || dot_ < vShown.y) discard;
      }`],
    );
  };
  material.customProgramCacheKey = () => `blended ${key.call(material)}`;
  return material;
}
