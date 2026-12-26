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
    tint[i * 3] = drift;
    tint[i * 3 + 1] = drift * (0.98 + 0.04 * fbm(x * 0.05, z * 0.05 + 30));
    tint[i * 3 + 2] = drift * 0.97;
    uv.setXY(i, x / TILE, z / TILE);
  }
  geometry.setAttribute('blend', new THREE.BufferAttribute(blend, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Standard PBR material whose colour is a three-way blend picked by the `blend` attribute. */
function buildMaterial(assets: Assets): THREE.MeshStandardMaterial {
  const { forest, earth, mud } = assets.surfaces;
  const material = surfaceMaterial(forest, { vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.earthMap = { value: earth.map };
    shader.uniforms.mudMap = { value: mud.map };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 blend;\nvarying vec2 vBlend;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlend = blend;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D earthMap;\nuniform sampler2D mudMap;\nvarying vec2 vBlend;')
      .replace(
        '#include <map_fragment>',
        `vec3 forestTex = mix(texture2D(map, vMapUv).rgb, texture2D(map, vMapUv * 0.23).rgb, 0.35);
         vec3 earthTex = mix(texture2D(earthMap, vMapUv).rgb, texture2D(earthMap, vMapUv * 0.27).rgb, 0.35);
         vec3 mudTex = mix(texture2D(mudMap, vMapUv).rgb, texture2D(mudMap, vMapUv * 0.31).rgb, 0.35);
         diffuseColor.rgb *= mix(mix(forestTex, mudTex, vBlend.y), earthTex, vBlend.x);`,
      );
  };
  return material;
}

export function createTerrain(assets: Assets): THREE.Mesh {
  const mesh = new THREE.Mesh(buildGeometry(), buildMaterial(assets));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** Ground heights as a texture, so the water shader can tell deep from shallow. */
export function createHeightTexture(resolution = 256): THREE.DataTexture {
  // Half floats: phones cannot smooth full-float textures, and would read this one as empty.
  const data = new Uint16Array(resolution * resolution);
  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      const x = ((i + 0.5) / resolution) * WORLD_HALF * 2 - WORLD_HALF;
      const z = ((j + 0.5) / resolution) * WORLD_HALF * 2 - WORLD_HALF;
      data[j * resolution + i] = THREE.DataUtils.toHalfFloat(groundHeight(x, z));
    }
  }
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
