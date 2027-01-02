/* ================================================================== */
/*  Far trees. Each kind is photographed twice when the game starts,   */
/*  from the side and from higher up. Beyond a hundred metres or so a  */
/*  tree is those pictures on a card that turns and tilts to face you: */
/*  two triangles instead of a thousand, and one draw for them all.    */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { LEAF_LIGHT, LEAF_TINT } from './leafMaterial';
import { swap } from './shaderEdit';
import type { TreeParts } from './trees';

const COLUMNS = 8;
/** Two rows from the side, then the same two from above. */
const ROWS = 4;
/** How far above the side the second picture is taken from. An eagle sees the nearest cards about this steeply. */
const STEEP = (26 / 180) * Math.PI;
const CELL = [128, 256] as const;

/** Metres from the camera within which a far thicket is not there at all, and beyond which it stands in full. */
export const THICKET = { gone: 40, grown: 66 };

/** Metres beyond which bushes are left out: too small to see. The ground is green there (terrainMesh.ts). They shrink away before it. */
export const BUSHES = 400;

export interface Pictures {
  texture: THREE.Texture;
  /** By cell, in metres: width and height of its pictures, and the height of the tree in the middle of them. */
  sizes: Array<readonly [number, number, number]>;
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
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const leaves = snapMaterial(foliage.map, foliage.data, LEAF_LIGHT);
  const clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  renderer.setRenderTarget(target);
  // Empty space holds leaf green, so the edges of small copies do not turn dark.
  renderer.setClearColor(new THREE.Color(0.3, 0.38, 0.22), 0);
  renderer.clear();
  renderer.autoClear = false;
  const sizes = trees.map(({ parts, bark }, i): readonly [number, number, number] => {
    const box = new THREE.Box3();
    for (const geometry of [parts.wood, parts.leaves]) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox as THREE.Box3);
    }
    const width = Math.max(-box.min.x, box.max.x) * 2;
    const tall = box.max.y;
    // Room for both pictures, so that one turns into the other in place.
    const height = Math.max(tall, tall * Math.cos(STEEP) + width * Math.sin(STEEP));
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = height / 2;
    camera.bottom = -height / 2;
    camera.updateProjectionMatrix();
    scene.clear();
    const wood = snapMaterial(bark.map, null, bark.light);
    scene.add(new THREE.Mesh(parts.wood, wood), new THREE.Mesh(parts.leaves, leaves));
    [0, STEEP].forEach((angle, k) => {
      camera.position.set(0, tall / 2 + Math.sin(angle) * 100, Math.cos(angle) * 100);
      camera.lookAt(0, tall / 2, 0);
      target.viewport.set((i % COLUMNS) * CELL[0] + 1, (Math.floor(i / COLUMNS) + (k * ROWS) / 2) * CELL[1] + 1, CELL[0] - 2, CELL[1] - 2);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    });
    wood.dispose();
    return [width, height, tall];
  });
  leaves.dispose();
  target.viewport.set(0, 0, CELL[0] * COLUMNS, CELL[1] * ROWS);
  renderer.setRenderTarget(null);
  renderer.setClearColor(clear, alpha);
  renderer.autoClear = auto;
  return { texture: target.texture, sizes };
}

/** Metres over which the farthest trees grow out of the haze. */
const EDGE = 60;

/**
 * Cards that turn to the camera, lit like the rest of the forest. Each has a `picture`: its cell, and which way round, 1 or
 * -1, or 2 or -2 for a thicket, or 3 or -3 for one of bushes alone, and how wide it is for its height. They stand where their instance matrix says, or with `spots`, where the attribute `spot`
 * does: place and size in four numbers (horizon.ts). `end` is where the last of them stand.
 */
export function impostorMaterial(pictures: Pictures, spots?: { end: { value: number } }): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: pictures.texture, alphaTest: 0.4, alphaToCoverage: true });
  const frames = { value: pictures.sizes.map((size) => new THREE.Vector3(...size)) };
  material.customProgramCacheKey = () => `far trees ${spots ? 'by spot' : 'by matrix'}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { frames, ...(spots && { treesEnd: spots.end }) });
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', `#include <common>\nattribute vec3 picture;\n${spots ? 'attribute vec4 spot;\nuniform float treesEnd;' : ''}\nuniform vec3 frames[${frames.value.length}];\nvarying vec3 vTint;\nvarying float vAbove;\n${LEAF_TINT}`],
      ['#include <uv_vertex>',
        /* glsl */ `vec2 seat = vec2(mod(picture.x, ${COLUMNS}.0), floor(picture.x / ${COLUMNS}.0));
        vMapUv = (seat + vec2(picture.y > 0.0 ? uv.x : 1.0 - uv.x, uv.y)) / vec2(${COLUMNS}.0, ${ROWS}.0);`],
      ['#include <defaultnormal_vertex>',
        /* glsl */ `vec3 foot = ${spots ? 'spot.xyz + modelMatrix[3].xyz' : 'instanceMatrix[3].xyz'};
        vec2 toEye = normalize(cameraPosition.xz - foot.xz);
        vTint = leafTint(foot.xz) * (abs(picture.y) > 1.5 ? 0.6 : 1.0);
        // Round the card's shading a little from side to side, and turn it up to the sky.
        vec3 sideways = vec3(toEye.y, 0.0, -toEye.x);
        vec3 transformedNormal = normalize((viewMatrix * vec4(vec3(toEye.x, 0.0, toEye.y) * 0.45 + sideways * (uv.x - 0.5) * 1.1 + vec3(0.0, 0.35 + 0.6 * uv.y, 0.0), 0.0)).xyz);`],
      ['#include <project_vertex>',
        /* glsl */ `float big = ${spots ? 'spot.w' : 'length(instanceMatrix[1].xyz)'};
        vec3 frame = frames[int(picture.x + 0.5)];
        float off = distance(cameraPosition.xz, foot.xz);
        // Thickets (forest.ts) are only for far away. They sink into the ground as you come nearer.
        if (abs(picture.y) > 1.5) big *= smoothstep(${THICKET.gone.toFixed(1)}, ${THICKET.grown.toFixed(1)}, off);
        ${spots ? `big *= 1.0 - smoothstep(treesEnd - ${EDGE.toFixed(1)}, treesEnd, off);
        if (abs(picture.y) > 2.5) big *= 1.0 - smoothstep(${(BUSHES - 80).toFixed(1)}, ${BUSHES.toFixed(1)}, off);` : ''}
        vec3 heart = foot + vec3(0.0, frame.z * 0.5 * big, 0.0);
        // Seen from higher up, the card leans back, and the picture from above shows through.
        float steep = clamp(atan(cameraPosition.y - heart.y, off), 0.0, ${STEEP.toFixed(4)});
        vAbove = smoothstep(0.25, 0.75, steep / ${STEEP.toFixed(4)});
        vec3 upward = vec3(-toEye.x * sin(steep), cos(steep), -toEye.y * sin(steep));
        vec3 stand = heart + (sideways * position.x * frame.x * picture.z + upward * (position.y - 0.5) * frame.y) * big;
        vec4 mvPosition = viewMatrix * vec4(stand, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vAbove;'],
      ['#include <map_fragment>', 'vec4 picture = mix(texture2D(map, vMapUv), texture2D(map, vMapUv + vec2(0.0, 0.5)), vAbove);\n diffuseColor *= vec4(picture.rgb * picture.rgb * vTint, picture.a);'],
    );
  };
  return material;
}
