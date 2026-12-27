/* ================================================================== */
/*  How leaves take the light. Cards from the leaf atlas are shaded as */
/*  parts of a whole crown, glow a little when the sun is behind them, */
/*  keep their fullness when small, and move in the wind.              */
/* ================================================================== */

import * as THREE from 'three';
import type { Assets } from './assets';

/** Shared by every leaf material, so the whole forest moves together. */
const wind = { value: 0 };

/** What the camera is looking at. Leaves between the two dissolve, so a bush never hides Yara. */
const watched = { value: new THREE.Vector3() };

/** Where the camera is. The shadow pass has a camera of its own, and leaves shrink by distance from this one. */
const eye = { value: new THREE.Vector3() };

/** Once a frame, before anything is drawn. */
export function updateLeaves(time: number, camera: THREE.Vector3, focus: THREE.Vector3): void {
  wind.value = time;
  eye.value.copy(camera);
  watched.value.copy(focus);
}

/** The photographs were lit softly. This brings leaves up to how they look in open sun. */
export const LEAF_LIGHT = new THREE.Color(1.95, 1.8, 1.75);

const ATLAS = 2048;

export interface LeafOptions {
  /** Sideways movement in metres at `tall` metres up. */
  sway: number;
  tall: number;
  /** Multiplies the leaves' own colour. */
  light?: THREE.Color;
  /** Shrinks to nothing between these distances from the camera, so plants do not pop in. Can be changed at any time. */
  fade?: { value: THREE.Vector2 };
}

/** Moves a leaf in the wind and shrinks far plants. The leaves and their shadows share it, or the two would part. */
function moveLeaves(shader: THREE.WebGLProgramParametersWithUniforms, { sway, tall, fade }: LeafOptions): void {
  shader.uniforms.windTime = wind;
  shader.uniforms.eye = eye;
  if (fade) shader.uniforms.fade = fade;
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float windTime; uniform vec3 eye; uniform vec2 fade;').replace(
    '#include <begin_vertex>',
    /* glsl */ `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz;
      #else
        vec3 root = modelMatrix[3].xyz;
      #endif
      float high = clamp(position.y / ${tall.toFixed(1)}, 0.0, 1.0);
      float gust = 0.6 + 0.4 * sin(windTime * 0.31 + root.x * 0.013 + root.z * 0.017);
      transformed.x += (sin(windTime * 0.9 + root.x * 0.21 + root.z * 0.13) + 0.35 * sin(windTime * 2.9 + position.z * 1.9 + root.z)) * high * gust * ${sway.toFixed(3)};
      transformed.z += (cos(windTime * 0.7 + root.z * 0.19) + 0.35 * cos(windTime * 2.5 + position.x * 2.1 + root.x)) * high * gust * ${sway.toFixed(3)};
      ${fade ? 'float away = distance(root, eye); transformed *= (1.0 - smoothstep(fade.x, fade.y, away)) * smoothstep(0.7, 1.9, away);' : ''}`,
  );
}

const programKey = (kind: string, { sway, tall, fade }: LeafOptions): string => `${kind}:${sway}:${tall}:${fade !== undefined}`;

/** Draws leaves into the shadow picture where the wind has them. Without it a shadow stays still, at full size. */
export function leafShadowMaterial(assets: Assets, options: LeafOptions): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: assets.foliage.data, alphaTest: 0.42, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => moveLeaves(shader, options);
  material.customProgramCacheKey = () => programKey('leaf-shadow', options);
  return material;
}

export function leafMaterial(assets: Assets, options: LeafOptions): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: assets.foliage.map, alphaMap: assets.foliage.data, alphaTest: 0.42, alphaToCoverage: true, vertexColors: true, color: options.light ?? LEAF_LIGHT, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    moveLeaves(shader, options);
    shader.uniforms.watched = watched;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 watched;')
      .replace(
        '#include <alphamap_fragment>',
        /* glsl */ `
        vec3 leafData = texture2D(alphaMap, vAlphaMapUv).rgb;
        // Small copies of a leafy picture average out thin. Give back what they lose.
        vec2 stepX = dFdx(vMapUv) * ${ATLAS}.0; vec2 stepY = dFdy(vMapUv) * ${ATLAS}.0;
        float shrunk = max(0.0, 0.5 * log2(max(dot(stepX, stepX), dot(stepY, stepY))));
        diffuseColor.a *= leafData.g * (1.0 + shrunk * 0.22);
        // Leaves in the line of sight, or right against the lens, come apart into dots and vanish.
        vec3 spot = -vViewPosition; vec3 aim = (viewMatrix * vec4(watched, 1.0)).xyz;
        float down = clamp(dot(spot, aim) / max(dot(aim, aim), 0.01), 0.0, 0.88);
        float clearance = smoothstep(0.45, 1.25, distance(spot, aim * down));
        if (clearance < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `
        // The normal belongs to the crown, not to the card, so both faces use it as it is.
        vec3 normal = normalize(vNormal);
        vec3 across = dFdx(vViewPosition); vec3 upward = dFdy(vViewPosition);
        vec3 leafU = across * stepY.y - upward * stepX.y; vec3 leafV = upward * stepX.x - across * stepY.x;
        float size = inversesqrt(max(max(dot(leafU, leafU), dot(leafV, leafV)), 1e-12));
        vec2 bend = (leafData.rb - 0.5) * 2.0 / (1.0 + shrunk * 0.8);
        normal = normalize(normal + (leafU * bend.x + leafV * bend.y) * size * 0.9);
        vec3 nonPerturbedNormal = normal;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          // Sunlight that comes through the leaf. directLight still holds the sun, with its shadow.
          float through = saturate(dot(-normal, directLight.direction) * 0.8 + 0.2);
          reflectedLight.directDiffuse += through * 0.55 * directLight.color * BRDF_Lambert(diffuseColor.rgb * vec3(1.25, 1.35, 0.55));
        #endif`,
      );
  };
  material.customProgramCacheKey = () => programKey('leaf', options);
  return material;
}
