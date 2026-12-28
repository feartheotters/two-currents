/* ================================================================== */
/*  Terrain mesh. Heights come from the sim's groundHeight, so what    */
/*  you see is exactly what bodies collide with. Three scanned ground  */
/*  textures are blended per vertex: forest floor, red earth, mud.     */
/* ================================================================== */

import * as THREE from 'three';
import { WORLD_HALF } from '../data/places';
import { fbm } from '../sim/math';
import { groundBlend, groundHeight } from '../sim/terrain';
import { surfaceMaterial, type Assets } from './assets';
import { swap } from './shaderEdit';
import { plantsReach, THICK } from './undergrowth';
import { soak, wetLevel } from './wet';

const SEGMENTS = 320;
const TILE = 5.5;

function buildGeometry(): THREE.BufferGeometry {
  const size = WORLD_HALF * 2;
  const geometry = new THREE.PlaneGeometry(size, size, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const count = position.count;
  const blend = new Float32Array(count * 2);
  const tint = new Float32Array(count * 3);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, groundHeight(x, z));
    const weights = groundBlend(x, z);
    blend[i * 2] = weights.earth;
    blend[i * 2 + 1] = weights.mud;
    // Slow colour drift hides texture repetition and bakes a little occlusion into hollows.
    const drift = 0.86 + 0.16 * fbm(x * 0.021 + 9, z * 0.021 - 4) + 0.06 * fbm(x * 0.11, z * 0.11);
    // Moss and seedlings green the forest floor in patches. Trodden earth is paler than the photograph of it, and the forest floor is damp and darker.
    const green = Math.max(0, fbm(x * 0.045 - 7, z * 0.045 + 12) * 1.5 - 0.35) * (1 - weights.earth);
    const pale = 0.86 + weights.earth * 0.46;
    tint[i * 3] = drift * pale * (1.12 - green * 0.42);
    tint[i * 3 + 1] = drift * pale * (1.1 + green * 0.12 + weights.earth * 0.05);
    tint[i * 3 + 2] = drift * pale * (1.06 - green * 0.4 + weights.earth * 0.04);
    uv.setXY(i, x / TILE, z / TILE);
  }
  geometry.setAttribute('blend', new THREE.BufferAttribute(blend, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Standard PBR material that blends three grounds by the `blend` attribute. Colour, bumps, roughness and shade in the
 * hollows all use the same weights, so mud shines like mud and trodden earth is not embossed with leaves.
 */
export function groundMaterial(assets: Pick<Assets, 'surfaces'>): THREE.MeshStandardMaterial {
  const { forest, earth, mud } = assets.surfaces;
  // Nothing on the ground is metal. Leaving that map out saves a read.
  const material = surfaceMaterial(forest, { vertexColors: true, metalnessMap: null, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      wetLevel,
      plantsReach,
      earthMap: { value: earth.map },
      mudMap: { value: mud.map },
      earthNormal: { value: earth.normalMap },
      mudNormal: { value: mud.normalMap },
      earthArm: { value: earth.arm },
      mudArm: { value: mud.arm },
    });
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', '#include <common>\nattribute vec2 blend;\nvarying vec2 vBlend;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvBlend = blend;'],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>',
      `#include <common>
       uniform float wetLevel;
       uniform sampler2D earthMap;
       uniform sampler2D mudMap;
       uniform sampler2D earthNormal;
       uniform sampler2D mudNormal;
       uniform sampler2D earthArm;
       uniform sampler2D mudArm;
       uniform float plantsReach;
       varying vec2 vBlend;
       /** How much earth, and mud, lies at this dot. */
       vec2 laid;
       vec3 ground(vec3 forest, vec3 earth, vec3 mud) { return mix(mix(forest, mud, laid.y), earth, laid.x); }
       float thickAt(float x, float z) { return ${THICK}; }`],
      ['#include <map_fragment>',
      `vec3 forestFine = texture2D(map, vMapUv).rgb; vec3 forestWide = texture2D(map, vMapUv * 0.23).rgb;
       vec3 forestTex = mix(forestFine, forestWide, 0.35);
       vec3 earthTex = mix(texture2D(earthMap, vMapUv).rgb, texture2D(earthMap, vMapUv * 0.27).rgb, 0.35);
       vec3 mudTex = mix(texture2D(mudMap, vMapUv).rgb, texture2D(mudMap, vMapUv * 0.31).rgb, 0.35);
       // One ground does not fade into another. Leaves lie over the edge of a path, and earth shows between them.
       float litter = (forestFine.g - forestWide.g) * 1.6 + (forestWide.g - 0.2) * 0.7;
       laid = clamp((vBlend - 0.5) * 2.6 + 0.5 - litter * vec2(1.0, 0.6), 0.0, 1.0);
       diffuseColor.rgb *= ground(forestTex, earthTex, mudTex);
       // Past the last small plant, the ground takes their colour.
       vec2 spot = vMapUv * ${TILE.toFixed(1)};
       float plants = smoothstep(plantsReach * 0.55, plantsReach, length(vViewPosition)) * smoothstep(0.3, 0.75, thickAt(spot.x, spot.y) + (forestFine.g - forestWide.g)) * (1.0 - laid.x) * (1.0 - laid.y * 0.7);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.085, 0.022) * (0.6 + 2.4 * forestFine.g), plants * 0.75);
       vec3 groundArm = ground(texture2D(roughnessMap, vMapUv).rgb, texture2D(earthArm, vMapUv).rgb, texture2D(mudArm, vMapUv).rgb);`],
      ['#include <roughnessmap_fragment>', `float roughnessFactor = roughness * groundArm.g;\n${soak(0.42, '(mudTex.g - 0.3) * 0.5')}`],
      ['#include <normal_fragment_maps>', swap(THREE.ShaderChunk.normal_fragment_maps, ['vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = ground(texture2D(normalMap, vMapUv).xyz, texture2D(earthNormal, vMapUv).xyz, texture2D(mudNormal, vMapUv).xyz) * 2.0 - 1.0;'])],
      ['#include <aomap_fragment>', swap(THREE.ShaderChunk.aomap_fragment, ['texture2D( aoMap, vAoMapUv ).r', 'groundArm.r'])],
    );
  };
  return material;
}

export function createTerrain(assets: Assets): THREE.Mesh {
  const mesh = new THREE.Mesh(buildGeometry(), groundMaterial(assets));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
