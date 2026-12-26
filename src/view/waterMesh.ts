/* ================================================================== */
/*  The water plane. It sits at the sim's water level, so the flood    */
/*  you watch rise is the flood that gates the routes. The shader      */
/*  reads ground height to fade shallows, draw a foam line at the      */
/*  shore, and keep the two currents (black and clear) side by side    */
/*  without mixing.                                                    */
/* ================================================================== */

import * as THREE from 'three';
import { BASIN, ISLAND, WORLD_HALF } from '../data/places';
import { createHeightTexture } from './terrainMesh';

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D heightMap;
  uniform float level;
  uniform float time;
  uniform float half_;
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform vec3 skyColor;
  uniform vec3 blackWater;
  uniform vec3 clearWater;
  uniform vec2 confluence;
  uniform vec2 flowDir;
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_fragment>

  vec3 ripple(vec2 p, float t) {
    vec2 a = vec2(sin(p.x * 0.9 + t * 1.1) + sin(p.y * 1.3 - t * 0.8), cos(p.y * 0.8 + t * 0.9) + cos(p.x * 1.7 + t * 1.2));
    vec2 b = vec2(sin(p.x * 3.1 - t * 1.7 + p.y * 1.1), cos(p.y * 2.7 + t * 1.5 - p.x * 0.7));
    return normalize(vec3(a * 0.035 + b * 0.02, 1.0)).xzy;
  }

  void main() {
    vec2 uv = (vWorld.xz + half_) / (half_ * 2.0);
    float ground = texture2D(heightMap, uv).r;
    float depth = level - ground;
    if (depth < -0.02) discard;

    // Two currents: clear water from the north-east, blackwater from the west. They run side by side.
    vec2 rel = vWorld.xz - confluence;
    float across = dot(rel, vec2(-flowDir.y, flowDir.x));
    float wobble = sin(dot(rel, flowDir) * 0.09 + time * 0.25) * 3.0 + sin(dot(rel, flowDir) * 0.31 - time * 0.4) * 1.0;
    float clearSide = smoothstep(-1.5, 1.5, across + wobble);
    float eastRiver = smoothstep(150.0, 205.0, vWorld.x) * (1.0 - smoothstep(120.0, 190.0, vWorld.z));
    vec3 body = mix(blackWater, clearWater, max(clearSide * smoothstep(60.0, 150.0, vWorld.x + vWorld.z - 250.0), eastRiver));

    vec3 view = normalize(cameraPosition - vWorld);
    float calm = 1.0 / (1.0 + distance(cameraPosition, vWorld) * 0.035);
    vec3 normal = normalize(mix(vec3(0.0, 1.0, 0.0), ripple(vWorld.xz, time), calm));
    float fresnel = pow(1.0 - max(dot(view, normal), 0.0), 3.0);
    vec3 halfVec = normalize(sunDir + view);
    float spec = pow(max(dot(normal, halfVec), 0.0), 90.0);
    vec3 color = mix(body, skyColor, 0.07 + fresnel * 0.5) + sunColor * spec * 0.9;

    float lap = 0.5 + 0.5 * sin(time * 1.6 + vWorld.x * 0.7 + sin(vWorld.z * 0.9) * 2.0);
    float foam = (1.0 - smoothstep(0.0, 0.07 + 0.06 * lap, depth));
    color = mix(color, vec3(0.8, 0.78, 0.7), foam * 0.4);
    float alpha = clamp(0.5 + smoothstep(0.0, 1.4, depth) * 0.42 + fresnel * 0.2, 0.0, 0.97);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export interface Water {
  mesh: THREE.Mesh;
  update(level: number, time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color): void;
}

export function createWater(): Water {
  const flow = new THREE.Vector2(1, 1).normalize();
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        heightMap: { value: null },
        level: { value: 0 },
        time: { value: 0 },
        half_: { value: WORLD_HALF },
        sunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        sunColor: { value: new THREE.Color('#fff2d6') },
        skyColor: { value: new THREE.Color('#9fc4e0') },
        blackWater: { value: new THREE.Color('#231a12') },
        clearWater: { value: new THREE.Color('#2f6a66') },
        confluence: { value: new THREE.Vector2((ISLAND.x + BASIN.x) / 2 - 30, (ISLAND.z + BASIN.z) / 2 - 30) },
        flowDir: { value: flow },
      },
    ]),
  });
  material.uniforms.heightMap.value = createHeightTexture();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, 1, 1).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 2;
  mesh.name = 'water';
  return {
    mesh,
    update(level, time, sunDir, sunColor, skyColor) {
      mesh.position.y = level;
      material.uniforms.level.value = level;
      material.uniforms.time.value = time;
      material.uniforms.sunDir.value.copy(sunDir);
      material.uniforms.sunColor.value.copy(sunColor);
      material.uniforms.skyColor.value.copy(skyColor);
    },
  };
}
