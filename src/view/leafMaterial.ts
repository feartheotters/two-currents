/* ================================================================== */
/*  How leaves take the light. Cards from the leaf atlas are shaded as */
/*  parts of a whole crown, glow a little when the sun is behind them, */
/*  keep their fullness when small, and move in the wind.              */
/* ================================================================== */

import * as THREE from 'three';
import { WORLD_SIZE } from '../data/planet';
import type { Assets } from './assets';
import { swap } from './shaderEdit';

/** Shared by every leaf material, so the whole forest moves together. */
const wind = { value: 0 };

/** What the camera is looking at. Leaves between the two dissolve, so a bush never hides Yara. */
const watched = { value: new THREE.Vector3() };

/** Where the camera is. The shadow pass has a camera of its own, and leaves shrink by distance from this one. */
const eye = { value: new THREE.Vector3() };

/** Ground that fire has gone over: where its middle is, and how far out. Small plants there are gone. */
export const BURNT = 6;
const burnt = { value: Array.from({ length: BURNT }, () => new THREE.Vector3()) };

/** Says where fire has been, the nearest first. */
export function scorchPlants(places: ReadonlyArray<{ x: number; z: number; reach: number }>): void {
  burnt.value.forEach((spot, i) => spot.set(places[i]?.x ?? 0, places[i]?.z ?? 0, places[i]?.reach ?? -1));
}

/** How far the leaves have parted for someone who looks out from among them, 0 to 1. */
const parted = { value: 0 };

/** For someone who sits up in a tree: parts the leaves along the way they look, and opens the wood that comes between them and the camera. */
export function lookOut(from: boolean, dt: number): void {
  parted.value = THREE.MathUtils.clamp(parted.value + (from ? dt : -dt) * 1.6, 0, 1);
}

/** What lies in the line of sight, or right against the lens, comes apart into dots and vanishes: all of it within `near` metres of that line, none past `far`. `reach` is how far along, where 1 is at who is followed, and `below` how far down from the line it all goes, as that passes over their head. */
const VANISH = /* glsl */ `
  uniform vec3 watched; uniform float parted;
  bool vanish(vec3 spot, float reach, float near, float far, float below) {
    vec3 aim = (viewMatrix * vec4(watched, 1.0)).xyz;
    float down = clamp(dot(spot, aim) / max(dot(aim, aim), 0.01), 0.0, reach);
    vec3 off = spot - aim * down;
    off.y += clamp(-off.y, 0.0, below * down);
    return smoothstep(near, far, length(off)) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }`;

/** Once a frame, before anything is drawn. */
export function updateLeaves(time: number, camera: THREE.Vector3, focus: THREE.Vector3): void {
  wind.value = time;
  eye.value.copy(camera);
  watched.value.copy(focus);
}

/** The photographs were lit softly. This brings leaves up to how they look in open sun. */
export const LEAF_LIGHT = new THREE.Color(1.95, 1.8, 1.75);

const ATLAS = 2048;

/** Where in the world a tree stands, however many times round it is drawn. */
const HOME = /* glsl */ `vec2 home(vec2 at) { return at - ${WORLD_SIZE.toFixed(1)} * floor(at / ${WORLD_SIZE.toFixed(1)} + 0.5); }`;

/** No two trees are the same green. One in thirty or so is putting out new leaves, which are red-brown in these forests. */
export const LEAF_TINT = /* glsl */ `
  ${HOME}
  vec3 leafTint(vec2 at) {
    // To the nearest eighth of a metre: finer than that, the number is not the same on both sides of the seam.
    vec2 root = floor(home(at) * 8.0 + 0.5) * 0.125;
    vec2 own = fract(sin(vec2(dot(root, vec2(12.9898, 78.233)), dot(root, vec2(39.346, 11.135)))) * 43758.5453);
    vec3 tint = mix(vec3(0.74, 0.9, 0.86), vec3(1.3, 1.12, 0.72), own.x) * (0.84 + 0.36 * own.y);
    return own.x + own.y > 1.75 ? vec3(1.62, 1.08, 0.74) : tint;
  }`;

export interface LeafOptions {
  /** Sideways movement in metres at `tall` metres up. */
  sway: number;
  tall: number;
  /** Pushes the clumps of a crown about, differently for each tree, by up to this many metres. */
  loose?: number;
  /** The crown has branches of its own (`shapeBoughs`), which must bend along with the leaves. Near the trunk nothing moves. */
  boughs?: boolean;
  /** Multiplies the leaves' own colour. */
  light?: THREE.Color;
  /** Shrinks to nothing between these distances from the camera, so plants do not pop in. Can be changed at any time. */
  fade?: { value: THREE.Vector2 };
}

/** Each tree's own shape, from where it stands. `loosened` in sim/boughs.ts is the same sum for whoever sits on a bough. Goes after `root` is known. */
const looseShape = (loose: number, boughs: boolean): string => /* glsl */ `vec3 bulge = position * 0.27 + vec3(root.x, 0.0, root.z) * 1.7;
      transformed += vec3(sin(bulge.y * 1.3 + bulge.z * 1.1), 0.75 * sin(bulge.x * 1.2 + bulge.z * 0.9), sin(bulge.x * 1.1 + bulge.y * 1.5)) * ${loose.toFixed(2)} * smoothstep(4.0, 9.0, position.y)${boughs ? ' * smoothstep(0.7, 2.6, length(position.xz))' : ''};`;

/** Bends the boughs of a tree the way its leaves are bent. For the bark and for its shadow. */
export function shapeBoughs<T extends THREE.Material>(material: T, loose: number): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = swap(shader.vertexShader, ['#include <common>', `#include <common>\n${HOME}`], ['#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 stood = instanceMatrix[3].xyz;
      #else
        vec3 stood = modelMatrix[3].xyz;
      #endif
      vec3 root = vec3(home(stood.xz), stood.y).xzy;
      ${looseShape(loose, true)}`]);
    // A shadow stays whole.
    if (material instanceof THREE.MeshDepthMaterial) return;
    Object.assign(shader.uniforms, { watched, parted });
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', `#include <common>\n${VANISH}`],
      ['#include <alphatest_fragment>', /* glsl */ `#include <alphatest_fragment>
        if (parted > 0.0 && vanish(-vViewPosition, 0.8, 0.5 * parted, 0.001 + 0.85 * parted, 1.3)) discard;`],
    );
  };
  material.customProgramCacheKey = () => `boughs:${loose}:${material.type}`;
  return material;
}

/** Moves a leaf in the wind and shrinks far plants. The leaves and their shadows share it, or the two would part. */
function moveLeaves(shader: THREE.WebGLProgramParametersWithUniforms, { sway, tall, loose, boughs = false, fade }: LeafOptions): void {
  shader.uniforms.windTime = wind;
  shader.uniforms.eye = eye;
  if (fade) Object.assign(shader.uniforms, { fade, burnt });
  shader.vertexShader = swap(
    shader.vertexShader,
    ['#include <common>', `#include <common>\nuniform float windTime; uniform vec3 eye; uniform vec2 fade;\n${fade ? `uniform vec3 burnt[${BURNT}];\n` : ''}${LEAF_TINT}`],
    ['#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 stood = instanceMatrix[3].xyz;
      #else
        vec3 stood = modelMatrix[3].xyz;
      #endif
      vec3 root = vec3(home(stood.xz), stood.y).xzy;
      ${loose ? looseShape(loose, boughs) : ''}
      float high = clamp(position.y / ${tall.toFixed(1)}, 0.0, 1.0);
      float gust = 0.6 + 0.4 * sin(windTime * 0.31 + root.x * 0.013 + root.z * 0.017);
      transformed.x += (sin(windTime * 0.9 + root.x * 0.21 + root.z * 0.13) + 0.35 * sin(windTime * 2.9 + position.z * 1.9 + root.z)) * high * gust * ${sway.toFixed(3)};
      transformed.z += (cos(windTime * 0.7 + root.z * 0.19) + 0.35 * cos(windTime * 2.5 + position.x * 2.1 + root.x)) * high * gust * ${sway.toFixed(3)};
      ${fade ? `float away = distance(stood, eye); transformed *= (1.0 - smoothstep(fade.x, fade.y, away)) * smoothstep(0.7, 1.9, away);\n      for (int i = 0; i < ${BURNT}; i++) transformed *= burnt[i].z <= 0.0 ? 1.0 : smoothstep(burnt[i].z - 0.3, burnt[i].z + 0.12, distance(stood.xz, burnt[i].xy));` : ''}`],
  );
}

const programKey = (kind: string, { sway, tall, loose, boughs = false, fade }: LeafOptions): string => `${kind}:${sway}:${tall}:${loose ?? 0}:${boughs}:${fade !== undefined}`;

/** Draws leaves into the shadow picture where the wind has them. Without it a shadow stays still, at full size. */
export function leafShadowMaterial(assets: Pick<Assets, 'foliage'>, options: LeafOptions): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: assets.foliage.data, alphaTest: 0.42, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => moveLeaves(shader, options);
  material.customProgramCacheKey = () => programKey('leaf-shadow', options);
  return material;
}

export function leafMaterial(assets: Pick<Assets, 'foliage'>, options: LeafOptions): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: assets.foliage.map, alphaMap: assets.foliage.data, alphaTest: 0.42, alphaToCoverage: true, vertexColors: true, color: options.light ?? LEAF_LIGHT, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    moveLeaves(shader, options);
    shader.vertexShader = swap(shader.vertexShader, ['float high = clamp(', 'vColor.rgb *= leafTint(root.xz);\n      float high = clamp(']);
    Object.assign(shader.uniforms, { watched, parted });
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', `#include <common>\n${VANISH}`],
      ['#include <alphamap_fragment>',
        /* glsl */ `
        vec3 leafData = texture2D(alphaMap, vAlphaMapUv).rgb;
        // Small copies of a leafy picture average out thin. Give back what they lose.
        vec2 stepX = dFdx(vMapUv) * ${ATLAS}.0; vec2 stepY = dFdy(vMapUv) * ${ATLAS}.0;
        float shrunk = max(0.0, 0.5 * log2(max(dot(stepX, stepX), dot(stepY, stepY))));
        diffuseColor.a *= leafData.g * (1.0 + shrunk * 0.22);
        if (vanish(-vViewPosition, 0.88 + 2.2 * parted, 0.45 + 0.5 * parted, 1.25 + 0.75 * parted, parted)) discard;`],
      ['#include <normal_fragment_begin>',
        /* glsl */ `
        // The normal belongs to the crown, not to the card, so both faces use it as it is.
        vec3 normal = normalize(vNormal);
        vec3 across = dFdx(vViewPosition); vec3 upward = dFdy(vViewPosition);
        vec3 leafU = across * stepY.y - upward * stepX.y; vec3 leafV = upward * stepX.x - across * stepY.x;
        float size = inversesqrt(max(max(dot(leafU, leafU), dot(leafV, leafV)), 1e-12));
        vec2 bend = (leafData.rb - 0.5) * 2.0 / (1.0 + shrunk * 0.8);
        normal = normalize(normal + (leafU * bend.x + leafV * bend.y) * size * 0.9);
        vec3 nonPerturbedNormal = normal;`],
      ['#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          // Sunlight that comes through the leaf. directLight still holds the sun, with its shadow.
          float through = saturate(dot(-normal, directLight.direction) * 0.8 + 0.2);
          reflectedLight.directDiffuse += through * 0.55 * directLight.color * BRDF_Lambert(diffuseColor.rgb * vec3(1.25, 1.35, 0.55));
          // Leaves here are waxy, so rain runs off them, and they shine. Far off, the shine of many leaves is one soft sheen.
          float wax = pow(saturate(dot(normal, normalize(directLight.direction + geometryViewDir))), mix(38.0, 9.0, saturate(shrunk * 0.4)));
          reflectedLight.directDiffuse += directLight.color * wax * mix(0.03, 0.006, saturate(shrunk * 0.4));
        #endif`],
    );
  };
  material.customProgramCacheKey = () => programKey('leaf', options);
  return material;
}
