/* ================================================================== */
/*  Terrain mesh. Heights come from the sim's groundHeight, so what    */
/*  you see is exactly what bodies collide with. It is made in patches */
/*  as the camera moves: fine ones near it, coarse ones beyond, and    */
/*  the coarsest to the horizon. Scanned ground textures are blended   */
/*  per vertex: forest floor, red earth, mud, earth again bleached to  */
/*  sand, and stone.                                                   */
/* ================================================================== */

import * as THREE from 'three';
import { roundFbm, smoothstep } from '../sim/math';
import { GROUND_CELL, groundBlend, groundHeight } from '../sim/terrain';
import { PATCH, treesIn } from '../sim/woods';
import { WORLD_HALF } from '../data/planet';
import { MOST_TREES } from './quality';
import { surfaceMaterial, type Assets } from './assets';
import { edgeOf, PatchWindow, Roll, spend, type Patch } from './roll';
import { swap } from './shaderEdit';
import { STONE_GLSL, stoneUniforms } from './stone';
import { plantsReach, THICK } from './undergrowth';
import { puddled, soak, wetLevel } from './wet';

const TILE = 5.5;
/** Metres over which wooded ground takes the colour of the tree tops above it. */
const TOPS = [90, 260] as const;
/** The colour of the sky low down, as light, for puddles to show. */
export const skyTone = { value: new THREE.Color() };
/** Squares a side of a patch, and patches kept to each side of the camera's own. */
const FINE = { squares: Math.round(PATCH / GROUND_CELL), reach: 2 };
const COARSE = { squares: 10, reach: 6 };
const COARSEST = { squares: 5, reach: Math.ceil(MOST_TREES / PATCH) + 1 };
/** Frames between two lists of the patches to draw, while far ones are still being made. */
const WAIT = 20;
/** Trees in a patch where the forest closes over it. */
const CLOSED = 15;
/** Metres that the edge of a patch hangs down, to close the cracks between fine and coarse. */
const SKIRT = 3;

/** How closed the forest is over a place, 0 to 1, by the trees in the patches round it. Enough for far off, where the tree tops cover the ground. */
function woodsAt(x: number, z: number): number {
  const [u, v] = [(x + WORLD_HALF) / PATCH - 0.5, (z + WORLD_HALF) / PATCH - 0.5];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const { lerp } = THREE.MathUtils;
  const at = (a: number, b: number): number => treesIn(a, b).length;
  return Math.min(1, lerp(lerp(at(i, j), at(i + 1, j), u - i), lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j) / CLOSED);
}

/** One size of patch. All of its patches are one draw. */
class Layer {
  readonly window: PatchWindow;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** Points a side, and points in a patch with its skirt. */
  private readonly n: number;
  private readonly points: number;
  private readonly order: Uint32Array;
  private readonly heights: Float32Array;
  private readonly attributes: Record<'position' | 'normal' | 'uv' | 'blend' | 'color' | 'woods', THREE.BufferAttribute>;
  private row = 0;
  private making: Patch | null = null;

  constructor(private readonly squares: number, reach: number, material: THREE.Material) {
    this.window = new PatchWindow(reach);
    this.n = squares + 1;
    this.points = this.n * this.n + this.n * 4;
    this.heights = new Float32Array((this.n + 2) ** 2);
    this.order = this.triangles();
    const slots = this.window.side ** 2;
    const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(slots * this.points * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.attributes = { position: attribute(3), normal: attribute(3), uv: attribute(2), blend: attribute(4), color: attribute(3), woods: attribute(1) };
    const geometry = new THREE.BufferGeometry();
    for (const [name, value] of Object.entries(this.attributes)) geometry.setAttribute(name, value);
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(slots * this.order.length), 1).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute);
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  private triangles(): Uint32Array {
    const { n } = this;
    const out: number[] = [];
    for (let j = 0; j < n - 1; j += 1) {
      for (let i = 0; i < n - 1; i += 1) {
        const a = j * n + i;
        out.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    // The skirt: a second row of points under each edge, in the order north, south, west, east.
    const edge = (side: number, k: number): number => [k, (n - 1) * n + k, k * n, k * n + n - 1][side];
    for (let side = 0; side < 4; side += 1) {
      for (let k = 0; k < n - 1; k += 1) {
        const [a, b, c, d] = [edge(side, k), edge(side, k + 1), n * n + side * n + k, n * n + side * n + k + 1];
        if (side === 0 || side === 3) out.push(a, b, c, b, d, c);
        else out.push(a, c, b, b, c, d);
      }
    }
    return new Uint32Array(out);
  }

  /** Makes one more row of the nearest patch that is missing. False once there are none. */
  step(): boolean {
    const wanted = this.window.next();
    if (!wanted) return false;
    if (this.making !== wanted) [this.making, this.row] = [wanted, 0];
    const { n, squares, heights } = this;
    const cell = PATCH / squares;
    const [x0, z0] = [edgeOf(wanted.i), edgeOf(wanted.j)];
    // First the heights, with a row to spare on each side for the slope at the edges.
    if (this.row < n + 2) {
      const j = this.row;
      for (let i = 0; i < n + 2; i += 1) heights[j * (n + 2) + i] = groundHeight(x0 + (i - 1) * cell, z0 + (j - 1) * cell);
    } else {
      const j = this.row - n - 2;
      const first = this.window.slotOf(wanted) * this.points;
      for (let i = 0; i < n; i += 1) this.point(first, i, j, x0 + i * cell, z0 + j * cell, cell);
    }
    this.row += 1;
    if (this.row < n * 2 + 2) return true;
    const first = this.window.slotOf(wanted) * this.points;
    for (const attribute of Object.values(this.attributes)) {
      attribute.addUpdateRange(first * attribute.itemSize, this.points * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    this.window.keep(wanted);
    this.making = null;
    return true;
  }

  private point(first: number, i: number, j: number, x: number, z: number, cell: number): void {
    const { n, heights } = this;
    const { position, normal, uv, blend, color, woods } = this.attributes;
    const at = (j + 1) * (n + 2) + i + 1;
    const [dx, dz] = [(heights[at - 1] - heights[at + 1]) / (2 * cell), (heights[at - n - 2] - heights[at + n + 2]) / (2 * cell)];
    const long = Math.hypot(dx, 1, dz);
    const weights = groundBlend(x, z, heights[at]);
    // No earth lies on a face this steep, so stone shows. Going by the steepest side takes the stone right down to its foot.
    const steepest = Math.max(...[-1, 1, -n - 2, n + 2].map((to) => Math.abs(heights[at + to] - heights[at]))) / cell;
    const rock = Math.max(weights.rock, smoothstep(1.1, 1.7, steepest));
    // Slow colour drift hides texture repetition and bakes a little occlusion into hollows.
    const drift = 0.86 + 0.16 * roundFbm(x, z, 48, 9) + 0.06 * roundFbm(x, z, 9, 5);
    const { worn, damp, weeds } = weights.use;
    // Moss and seedlings green the forest floor in patches. Trodden earth is paler than the photograph of it, and the forest floor is damp and darker.
    const green = Math.max(weeds * 0.8, Math.max(0, roundFbm(x, z, 22, 12) * 1.5 - 0.35) * (1 - weights.earth));
    // In town the paths are beaten to pale dust, and the red shows beside them.
    const inTown = worn > 0 || damp > 0 || weeds > 0;
    const pale = (0.86 + weights.earth * 0.46) * (inTown ? 0.84 + worn * 0.58 + weeds * 0.5 : 1);
    const wooded = woodsAt(x, z);
    const put = (k: number, y: number): void => {
      woods.setX(k, wooded);
      position.setXYZ(k, x, y, z);
      normal.setXYZ(k, dx / long, 1 / long, dz / long);
      uv.setXY(k, x / TILE, z / TILE);
      // Below 0 is not pale but low, where water stands.
      blend.setXYZW(k, weights.earth, weights.mud, damp > 0 ? -damp : weights.pale, rock);
      color.setXYZ(k, drift * pale * (1.12 - green * 0.42), drift * pale * (1.1 + green * 0.12 + weights.earth * 0.05 + worn * 0.16), drift * pale * (1.06 - green * 0.4 + weights.earth * 0.04 + worn * 0.2));
    };
    put(first + j * n + i, heights[at]);
    const under = first + n * n;
    if (j === 0) put(under + i, heights[at] - SKIRT);
    if (j === n - 1) put(under + n + i, heights[at] - SKIRT);
    if (i === 0) put(under + n * 2 + j, heights[at] - SKIRT);
    if (i === n - 1) put(under + n * 3 + j, heights[at] - SKIRT);
  }

  /** Lists the patches to draw. */
  draw(shows: (patch: Patch) => boolean): void {
    const index = this.mesh.geometry.index as THREE.BufferAttribute;
    const array = index.array as Uint32Array;
    let count = 0;
    this.window.each((patch, slot) => {
      if (!shows(patch)) return;
      const first = slot * this.points;
      for (let k = 0; k < this.order.length; k += 1) array[count + k] = this.order[k] + first;
      count += this.order.length;
    });
    this.mesh.geometry.setDrawRange(0, count);
    this.mesh.visible = count > 0;
    index.clearUpdateRanges();
    index.addUpdateRange(0, count);
    index.needsUpdate = true;
  }
}

/**
 * Standard PBR material that blends three grounds by the `blend` attribute. Colour, bumps, roughness and shade in the
 * hollows all use the same weights, so mud shines like mud and trodden earth is not embossed with leaves.
 */
export function groundMaterial(assets: Pick<Assets, 'surfaces' | 'plain'>): THREE.MeshStandardMaterial {
  const { forest, earth, mud } = assets.surfaces;
  // Nothing on the ground is metal. Leaving that map out saves a read.
  const material = surfaceMaterial(forest, { vertexColors: true, metalnessMap: null, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      ...stoneUniforms(assets.plain.rock),
      wetLevel,
      puddled,
      skyTone,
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
      ['#include <common>', '#include <common>\nattribute vec4 blend;\nvarying vec4 vBlend;\nvarying vec3 vPlace;\nvarying vec3 vFacing;\nattribute float woods;\nvarying float vWoods;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvBlend = blend;\nvPlace = position;\nvFacing = normal;\nvWoods = woods;'],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>',
      `#include <common>
       uniform float wetLevel;
       uniform float puddled;
       uniform vec3 skyTone;
       uniform sampler2D earthMap;
       uniform sampler2D mudMap;
       uniform sampler2D earthNormal;
       uniform sampler2D mudNormal;
       uniform sampler2D earthArm;
       uniform sampler2D mudArm;
       uniform float plantsReach;
       varying vec4 vBlend;
       varying vec3 vPlace;
       varying vec3 vFacing;
       varying float vWoods;
       ${STONE_GLSL}
       /** How much earth, and mud, lies at this dot. */
       vec2 laid;
       vec3 ground(vec3 forest, vec3 earth, vec3 mud) { return mix(mix(forest, mud, laid.y), earth, laid.x); }
       float thickAt(float x, float z) { return ${THICK}; }`],
      ['#include <map_fragment>',
      `vec3 forestFine = texture2D(map, vMapUv).rgb; vec3 forestWide = texture2D(map, vMapUv * 0.23).rgb;
       vec3 forestTex = mix(forestFine, forestWide, 0.35);
       vec3 earthTex = mix(texture2D(earthMap, vMapUv).rgb, texture2D(earthMap, vMapUv * 0.27).rgb, 0.35);
       // Sand and salt are earth with the red washed out of it.
       float grain = dot(earthTex, vec3(0.4, 0.4, 0.2));
       earthTex = mix(earthTex, vec3(0.7, 0.645, 0.54) * (0.5 + 1.5 * grain), max(vBlend.z, 0.0));
       vec3 mudTex = mix(texture2D(mudMap, vMapUv).rgb, texture2D(mudMap, vMapUv * 0.31).rgb, 0.35);
       // One ground does not fade into another. Leaves lie over the edge of a path, and earth shows between them.
       float litter = (forestFine.g - forestWide.g) * 1.6 + (forestWide.g - 0.2) * 0.7;
       laid = clamp((vBlend.xy - 0.5) * 2.6 + 0.5 - litter * vec2(1.0, 0.6), 0.0, 1.0);
       // Rain water finds the low spots: first the earth darkens, then it is under.
       float lies = -vBlend.z * 0.9 + (0.3 - grain) * 0.9 + puddled * 0.5 - 0.98;
       float damp = smoothstep(-0.3, 0.0, lies) * laid.x;
       float pool = smoothstep(0.0, 0.05, lies) * step(0.001, -vBlend.z) * laid.x;
       earthTex *= 1.0 - 0.42 * damp;
       // Stirred-up clay hides most of the bottom.
       earthTex = mix(earthTex, vec3(0.13, 0.068, 0.036), pool * 0.75);
       vec3 groundTex = ground(forestTex, earthTex, mudTex);
       // Leaves lie over the edge of bare stone too.
       vec3 facing = normalize(vFacing);
       float bare = clamp((vBlend.w - 0.5) * 2.6 + 0.5 - litter * 1.5, 0.0, 1.0);
       Stone stone = Stone(vec3(0.0), vec3(0.0));
       // Outside the branch: inside it, a chip may not know how they change from dot to dot.
       vec3 across = dFdx(vPlace), down = dFdy(vPlace);
       if (bare > 0.0) {
         stone = stoneAt(vPlace, facing, across, down);
         // Weathered darker in broad stains. Its beds stand out here and there as broken ledges.
         float stain = textureLod(mudMap, vec2(vPlace.x + vPlace.z, vPlace.y) * 0.02, 5.0).g;
         float bed = vPlace.y * 1.3 + 2.2 * sin(vPlace.y * 0.41 + vPlace.x * 0.05) + stain * 16.0 + 1.6 * sin(vPlace.x * 0.13 + vPlace.y * 0.2) + 1.6 * sin(vPlace.z * 0.15 - vPlace.y * 0.23);
         stone.lean.y += 0.3 * smoothstep(0.0, 1.0, cos(bed)) * smoothstep(-0.4, 0.8, sin(vPlace.x * 0.31 + vPlace.y * 0.27) + sin(vPlace.z * 0.27 - vPlace.y * 0.33)) * (1.0 - facing.y);
         stone.color *= mix(vec3(0.5, 0.47, 0.44), vec3(0.98, 0.84, 0.68), smoothstep(0.12, 0.34, stain));
         // Bumps finer than a dot would glitter along the skyline.
         stone.lean *= 1.0 - 0.85 * smoothstep(6.0, 40.0, length(vViewPosition) * (1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)))));
         groundTex = mix(groundTex, stone.color, bare);
       }
       diffuseColor.rgb *= groundTex;
       // Past the last small plant, the ground takes their colour.
       vec2 spot = vMapUv * ${TILE.toFixed(1)};
       float plants = smoothstep(plantsReach * 0.55, plantsReach, length(vViewPosition)) * smoothstep(0.3, 0.75, thickAt(spot.x, spot.y) + (forestFine.g - forestWide.g)) * (1.0 - laid.x) * (1.0 - laid.y * 0.7) * (1.0 - bare);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.085, 0.022) * (0.6 + 2.4 * forestFine.g), plants * 0.75);
       // Farther still, what one sees of wooded ground from above is tree tops.
       float tops = vWoods * smoothstep(${TOPS[0]}.0, ${TOPS[1]}.0, length(vViewPosition)) * (1.0 - laid.x) * (1.0 - bare);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.034, 0.062, 0.018) * (0.7 + 0.9 * thickAt(spot.x, spot.y)), tops * 0.9);
       vec3 groundArm = ground(texture2D(roughnessMap, vMapUv).rgb, texture2D(earthArm, vMapUv).rgb, texture2D(mudArm, vMapUv).rgb);
       groundArm = mix(groundArm, vec3(1.0, 0.93, 0.0), bare);`],
      ['#include <roughnessmap_fragment>', `float roughnessFactor = roughness * groundArm.g;\n${soak(0.42, '(mudTex.g - 0.3) * 0.5')}\nroughnessFactor = mix(mix(roughnessFactor, 0.55, damp * 0.7), 0.07, pool);`],
      ['#include <normal_fragment_maps>', `${swap(THREE.ShaderChunk.normal_fragment_maps, ['vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = ground(texture2D(normalMap, vMapUv).xyz, texture2D(earthNormal, vMapUv).xyz, texture2D(mudNormal, vMapUv).xyz) * 2.0 - 1.0;\n mapN.xy *= (1.0 - bare) * (1.0 - pool);'])}\nnormal = normalize(normal + (viewMatrix * vec4(stone.lean * bare, 0.0)).xyz);`],
      // Still water shows the sky. High mirrors it on every smooth thing already.
      ['#include <emissivemap_fragment>', `#ifndef USE_ENVMAP\n totalEmissiveRadiance += skyTone * pool * 0.65 * (0.04 + 0.96 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 5.0));\n#endif`],
      ['#include <aomap_fragment>', swap(THREE.ShaderChunk.aomap_fragment, ['texture2D( aoMap, vAoMapUv ).r', 'groundArm.r'])],
    );
  };
  return material;
}

export interface Terrain {
  meshes: THREE.Mesh[];
  /** Makes the land round the camera, a little each frame. */
  update(camera: { x: number; z: number }): void;
}

export function createTerrain(assets: Pick<Assets, 'surfaces' | 'plain'>): Terrain {
  const material = groundMaterial(assets);
  const layers = [FINE, COARSE, COARSEST].map(({ squares, reach }) => new Layer(squares, reach, material));
  const [fine, coarse, coarsest] = layers;
  ['terrain', 'terrain_far', 'terrain_horizon'].forEach((name, i) => (layers[i].mesh.name = name));
  let [stale, waited] = [false, 0];
  const roll = new Roll();
  return {
    meshes: layers.map(({ mesh }) => mesh),
    update(camera) {
      const leapt = roll.follow(camera);
      for (const { mesh } of layers) mesh.position.set(roll.offX, 0, roll.offZ);
      const moved = layers.map(({ window }) => window.move(roll.x, roll.z)).some(Boolean);
      const near = fine.window.left + coarse.window.left;
      const far = coarsest.window.left;
      if (near + far === 0 && !moved && !stale) return;
      // Coarse land first: there must be something to stand on. The horizon can wait.
      spend(coarse.window, () => coarse.step(), leapt);
      spend(fine.window, () => fine.step(), leapt);
      spend(coarsest.window, () => coarsest.step(), leapt);
      const made = moved || fine.window.left + coarse.window.left !== near;
      const covers = (by: Layer, patch: Patch) => by.window.wants(patch) && by.window.has(patch);
      if (made) {
        fine.draw(() => true);
        coarse.draw((patch) => !covers(fine, patch));
      }
      // Its list is long, so while it fills it is not sent every frame.
      stale ||= made || coarsest.window.left !== far;
      waited += 1;
      if (!made && !(stale && (coarsest.window.left === 0 || waited > WAIT))) return;
      coarsest.draw((patch) => !covers(coarse, patch) && !covers(fine, patch));
      [stale, waited] = [coarsest.window.left > 0, 0];
    },
  };
}
