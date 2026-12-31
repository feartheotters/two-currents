/* ================================================================== */
/*  Far trees. Each kind is photographed once, from the side, when the */
/*  game starts. Beyond a hundred metres or so a tree is that picture  */
/*  on a card that turns to face you: two triangles instead of a       */
/*  thousand, and one draw for the whole distant forest.               */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { LEAF_LIGHT, LEAF_TINT } from './leafMaterial';
import { swap } from './shaderEdit';
import type { TreeParts } from './trees';

const COLUMNS = 8;
const ROWS = 2;
const CELL = [128, 256] as const;

/** Metres from the camera within which a far thicket is not there at all, and beyond which it stands in full. */
export const THICKET = { gone: 40, grown: 66 };

/** Width and height of each picture in metres, by cell. */
export interface Pictures {
  texture: THREE.Texture;
  sizes: Array<readonly [number, number]>;
}

const SNAP_VERTEX = /* glsl */ `
  attribute vec3 color; varying vec2 vUv; varying vec3 vTint;
  void main() { vUv = uv; vTint = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function snapMaterial(map: THREE.Texture, cut: THREE.Texture | null, light: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { map: { value: map }, cut: { value: cut }, light: { value: light } },
    vertexShader: SNAP_VERTEX,
    // Stored as square roots: eight bits hold dark greens badly otherwise.
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform sampler2D cut; uniform vec3 light; varying vec2 vUv; varying vec3 vTint;
      void main() {
        ${cut ? 'if (texture2D(cut, vUv).g < 0.35) discard;' : ''}
        gl_FragColor = vec4(sqrt(texture2D(map, vUv).rgb * vTint * light), 1.0);
      }`,
  });
}

/** Takes the pictures. Leaves the renderer as it found it. */
export function photograph(renderer: THREE.WebGLRenderer, trees: Array<{ parts: TreeParts; bark: { map: THREE.Texture; light: THREE.Color } }>, foliage: { map: THREE.Texture; data: THREE.Texture }): Pictures {
  const target = new THREE.WebGLRenderTarget(CELL[0] * COLUMNS, CELL[1] * ROWS, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 200);
  const leaves = snapMaterial(foliage.map, foliage.data, LEAF_LIGHT);
  const clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  renderer.setRenderTarget(target);
  // Empty space holds leaf green, so the edges of small copies do not turn dark.
  renderer.setClearColor(new THREE.Color(0.3, 0.38, 0.22), 0);
  renderer.clear();
  renderer.autoClear = false;
  const sizes = trees.map(({ parts, bark }, i): readonly [number, number] => {
    const box = new THREE.Box3();
    for (const geometry of [parts.wood, parts.leaves]) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox as THREE.Box3);
    }
    const width = Math.max(-box.min.x, box.max.x) * 2;
    const height = box.max.y;
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = height;
    camera.bottom = 0;
    camera.position.set(0, 0, 100);
    camera.updateProjectionMatrix();
    scene.clear();
    const wood = snapMaterial(bark.map, null, bark.light);
    scene.add(new THREE.Mesh(parts.wood, wood), new THREE.Mesh(parts.leaves, leaves));
    target.viewport.set((i % COLUMNS) * CELL[0] + 1, Math.floor(i / COLUMNS) * CELL[1] + 1, CELL[0] - 2, CELL[1] - 2);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    wood.dispose();
    return [width, height];
  });
  leaves.dispose();
  target.viewport.set(0, 0, CELL[0] * COLUMNS, CELL[1] * ROWS);
  renderer.setRenderTarget(null);
  renderer.setClearColor(clear, alpha);
  renderer.autoClear = auto;
  return { texture: target.texture, sizes };
}

/** Cards that stand upright and turn to the camera, lit like the rest of the forest. */
export function impostorMaterial(pictures: Pictures): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: pictures.texture, alphaTest: 0.4, alphaToCoverage: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', `#include <common>\nattribute vec4 picture;\nvarying vec3 vTint;\n${LEAF_TINT}`],
      ['#include <uv_vertex>',
        /* glsl */ `vec2 seat = vec2(mod(picture.x, ${COLUMNS}.0), floor(picture.x / ${COLUMNS}.0));
        vMapUv = (seat + vec2(picture.w > 0.0 ? uv.x : 1.0 - uv.x, uv.y)) / vec2(${COLUMNS}.0, ${ROWS}.0);`],
      ['#include <defaultnormal_vertex>',
        /* glsl */ `vec3 foot = instanceMatrix[3].xyz;
        vec2 toEye = normalize(cameraPosition.xz - foot.xz);
        vTint = leafTint(foot.xz) * (abs(picture.w) > 1.5 ? 0.5 : 1.0);
        // Round the card's shading a little from side to side, and turn it up to the sky.
        vec3 sideways = vec3(toEye.y, 0.0, -toEye.x);
        vec3 transformedNormal = normalize((viewMatrix * vec4(vec3(toEye.x, 0.0, toEye.y) * 0.45 + sideways * (uv.x - 0.5) * 1.1 + vec3(0.0, 0.35 + 0.6 * uv.y, 0.0), 0.0)).xyz);`],
      ['#include <project_vertex>',
        /* glsl */ `float big = length(instanceMatrix[1].xyz);
        // Thickets (forest.ts) are only for far away. They sink into the ground as you come nearer.
        if (abs(picture.w) > 1.5) big *= smoothstep(${THICKET.gone.toFixed(1)}, ${THICKET.grown.toFixed(1)}, distance(cameraPosition.xz, foot.xz));
        vec3 stand = foot + sideways * position.x * picture.y * big + vec3(0.0, position.y * picture.z * big, 0.0);
        vec4 mvPosition = viewMatrix * vec4(stand, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nvarying vec3 vTint;'],
      ['#include <map_fragment>', 'vec4 picture = texture2D(map, vMapUv);\n diffuseColor *= vec4(picture.rgb * picture.rgb * vTint, picture.a);'],
    );
  };
  return material;
}
