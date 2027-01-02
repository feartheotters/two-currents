import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BLUFF, ISLAND, ROUTES, TRAILS } from '../src/data/places';
import { polylineDistance } from '../src/sim/math';
import { getLayout } from '../src/sim/layout';
import { deckAt, groundHeight } from '../src/sim/terrain';
import type { Assets } from '../src/view/assets';
import { BAND } from '../src/view/blend';
import { createFlora, type Flora } from '../src/view/flora';
import { createSky } from '../src/view/sky';
import { drawnGround, litterAt } from '../src/view/litter';
import { groundMaterial } from '../src/view/terrainMesh';
import { TREES, type TreeKind } from '../src/view/trees';
import { createLandMap } from '../src/view/waterMesh';
import { blankSurfaces, lookAtForest } from './viewHelpers';

const EYE = 1.75;
/** Places where the most forest is in view. */
const SPOTS: Array<readonly [number, number]> = [[-60, -20], [-20, -120], [-150, -60], [-118, -100], [-124, 40], [150, 140], [0, 60], [-13, -145]];

function look(camera: THREE.PerspectiveCamera, x: number, z: number, turn: number): void {
  const y = groundHeight(x, z) + EYE;
  camera.position.set(x, y, z);
  camera.lookAt(x + Math.sin(turn), y, z + Math.cos(turn));
  camera.updateMatrixWorld();
}

describe('forest', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, 0.55, 0.15, 900);
  let flora: Flora;
  beforeAll(() => {
    flora = createFlora(scene, blankSurfaces() as unknown as Assets, null);
  });
  const instanced = () => scene.children.filter((node): node is THREE.InstancedMesh => (node as THREE.InstancedMesh).isInstancedMesh);

  it('stays inside its share of the frame from the thickest spots', () => {
    let most = { calls: 0, tris: 0 };
    for (const [x, z] of SPOTS) {
      for (let turn = 0; turn < 8; turn += 1) {
        look(camera, x, z, (turn / 8) * Math.PI * 2);
        lookAtForest(flora, camera);
        let calls = 0;
        let tris = 0;
        for (const node of scene.children) {
          const mesh = node as THREE.InstancedMesh;
          const count = mesh.isInstancedMesh ? mesh.count : 1;
          if (!mesh.visible || count === 0) continue;
          const passes = mesh.castShadow ? 2 : 1;
          const { index, attributes } = mesh.geometry;
          calls += passes;
          tris += passes * count * ((index ? index.count : attributes.position.count) / 3);
        }
        most = { calls: Math.max(most.calls, calls), tris: Math.max(most.tris, tris) };
      }
    }
    expect(most.calls, JSON.stringify(most)).toBeLessThanOrEqual(80);
    // The vines people swing on are about 6000 of these.
    expect(most.tris, JSON.stringify(most)).toBeLessThanOrEqual(426000);
  });

  it('draws every tree that stands near you in full, whichever way you face', () => {
    for (const [x, z] of SPOTS) {
      const close = getLayout().trees.filter((tree) => tree.species !== 'great_samauma' && Math.hypot(tree.x - x, tree.z - z) < 14);
      for (const turn of [0, Math.PI]) {
        look(camera, x, z, turn);
        lookAtForest(flora, camera);
        const drawn = new Set<string>();
        const matrix = new THREE.Matrix4();
        for (const mesh of instanced()) {
          if (!mesh.castShadow) continue;
          for (let i = 0; i < mesh.count; i += 1) {
            mesh.getMatrixAt(i, matrix);
            drawn.add(`${matrix.elements[12].toFixed(1)},${matrix.elements[14].toFixed(1)}`);
          }
        }
        for (const tree of close) expect(drawn.has(`${tree.x.toFixed(1)},${tree.z.toFixed(1)}`), `${tree.species} at ${tree.x},${tree.z}`).toBe(true);
      }
    }
  });

  it('shows each tree once in all, also half way from one level of detail to the next, and before the trees are sorted again', () => {
    const [matrix, spot, size] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3()];
    let halfway = 0;
    for (const [x, z] of SPOTS) {
      look(camera, x, z, 0.5);
      lookAtForest(flora, camera);
      camera.translateZ(-1.1);
      camera.updateMatrixWorld();
      // As in the shader (blend.ts).
      const share = (at: number, away: number) => THREE.MathUtils.smoothstep(away, at * (1 - BAND), at * (1 + BAND) + 0.001);
      const sums = new Map<string, number[]>();
      const heights = new Map<string, number[]>();
      for (const mesh of instanced()) {
        const { shown } = mesh.geometry.attributes;
        if (!shown || mesh.name) continue;
        for (let i = 0; i < mesh.count; i += 1) {
          mesh.getMatrixAt(i, matrix);
          spot.setFromMatrixPosition(matrix);
          const away = Math.hypot(spot.x - camera.position.x, spot.z - camera.position.z);
          const key = `${spot.x.toFixed(1)},${spot.z.toFixed(1)}`;
          heights.set(key, [...(heights.get(key) ?? []), size.setFromMatrixColumn(matrix, 1).length()]);
          // Leaves and wood are two meshes, and a picture is one.
          const parts = mesh.geometry.attributes.picture ? 1 : 0.5;
          sums.set(key, [...(sums.get(key) ?? []), parts * (share(shown.getX(i), away) - share(shown.getY(i), away))]);
        }
      }
      for (const tree of getLayout().trees) {
        spot.set(tree.x, groundHeight(tree.x, tree.z) + 5, tree.z);
        const away = spot.distanceTo(camera.position);
        spot.project(camera);
        if (['great_samauma', 'cacao'].includes(tree.species) || away > 200 || spot.z > 1 || Math.abs(spot.x) > 0.8 || Math.abs(spot.y) > 0.8) continue;
        const talls = heights.get(`${tree.x.toFixed(1)},${tree.z.toFixed(1)}`) ?? [];
        expect(Math.max(...talls) - Math.min(...talls), `${tree.species} is as high at every level`).toBeLessThan(0.001);
        const levels = sums.get(`${tree.x.toFixed(1)},${tree.z.toFixed(1)}`) ?? [];
        if (levels.filter((level) => level > 0.01 && level < 0.49).length > 1) halfway += 1;
        expect(levels.reduce((sum, level) => sum + level, 0), `${tree.species} at ${tree.x},${tree.z}, ${away} m off`).toBeCloseTo(1, 3);
      }
    }
    expect(halfway).toBeGreaterThan(5);
  });

  it('strews leaves and pebbles flat on the ground as it is drawn, and none on decks or in houses', () => {
    const matrix = new THREE.Matrix4();
    const lying: Record<string, number> = {};
    for (const [x, z] of [[BLUFF.x, BLUFF.z], [-150, -80], [-165, 200], [-60, -150]]) {
      look(camera, x, z, 0);
      lookAtForest(flora, camera);
      for (const mesh of instanced().filter(({ name }) => name.startsWith('litter'))) {
        for (let i = 0; i < mesh.count; i += 1) {
          mesh.getMatrixAt(i, matrix);
          const [px, py, pz] = [12, 13, 14].map((at) => matrix.elements[at]);
          expect(deckAt(px, pz)).toBeNull();
          expect(getLayout().colliders.clearance(px, pz)).toBeGreaterThan(0.3);
          expect(Math.abs(py - drawnGround(px, pz).y)).toBeLessThan(0.01);
          lying[mesh.name] = (lying[mesh.name] ?? 0) + 1;
        }
      }
    }
    for (const kind of ['litter_drift', 'litter_loose', 'litter_pebbles']) expect(lying[kind], kind).toBeGreaterThan(20);
  });

  it('lays leaves in the forest, sweeps the towns and leaves bare stone bare', () => {
    const share = (x: number, z: number) => litterAt(x, z, 0.99).share;
    expect(share(-60, -150)).toBeGreaterThan(0.6);
    expect(share(BLUFF.x, BLUFF.z)).toBeLessThan(0.1);
    expect(share(40, -620)).toBeLessThan(0.2);
  });

  it('keeps small plants off the trails, the decks and out of the houses', () => {
    const matrix = new THREE.Matrix4();
    const seen = { plants: 0, onTrail: 0 };
    for (const [x, z] of [[BLUFF.x, BLUFF.z], [-150, -80], [-140, 140], [-165, 200], [-60, -20]]) {
      look(camera, x, z, 0);
      lookAtForest(flora, camera);
      for (const mesh of instanced()) {
        if (mesh.castShadow || mesh.count < 1 || !mesh.name.startsWith('undergrowth')) continue;
        for (let i = 0; i < mesh.count; i += 1) {
          mesh.getMatrixAt(i, matrix);
          const [px, pz] = [matrix.elements[12], matrix.elements[14]];
          seen.plants += 1;
          expect(deckAt(px, pz)).toBeNull();
          expect(getLayout().colliders.clearance(px, pz)).toBeGreaterThan(0);
          if (TRAILS.some((name) => polylineDistance(px, pz, ROUTES[name]) < 0.8)) seen.onTrail += 1;
        }
      }
    }
    expect(seen.plants).toBeGreaterThan(300);
    expect(seen.onTrail).toBe(0);
  });

  it('gives every kind of tree sound shapes at both levels of detail', () => {
    for (const kind of Object.keys(TREES) as TreeKind[]) {
      const triangles = [true, false].map((close) => {
        const parts = TREES[kind].build(close);
        let total = 0;
        for (const geometry of [parts.wood, parts.leaves]) {
          const { position, normal, uv } = geometry.attributes;
          for (const attribute of [position, normal, uv]) for (const value of attribute.array) if (!Number.isFinite(value)) throw new Error(`${kind} has a broken number`);
          total += (geometry.index ? geometry.index.count : position.count) / 3;
        }
        for (const value of parts.leaves.attributes.uv.array) expect(value >= 0 && value <= 1).toBe(true);
        return total;
      });
      expect(triangles[1], kind).toBeLessThan(triangles[0]);
    }
  });
});

describe('river', () => {
  it('knows the land it mirrors', () => {
    const map = createLandMap();
    const data = map.texture.image.data as unknown as Uint16Array;
    const read = (x: number, z: number, channel: number) => {
      map.update({ x: x + 90, z: z - 70 });
      return THREE.DataUtils.fromHalfFloat(data[map.at(x, z) + channel]);
    };
    expect(Math.abs(read(BLUFF.x, BLUFF.z, 0) - groundHeight(BLUFF.x, BLUFF.z))).toBeLessThan(0.6);
    expect(read(ISLAND.x, ISLAND.z, 1)).toBeGreaterThan(30);
    const house = getLayout().buildings[0];
    expect(read(house.x, house.z, 1)).toBeGreaterThan(groundHeight(house.x, house.z) + 2);
    expect(read(house.x, house.z, 2)).toBe(1);
  });
});

describe('the ground', () => {
  it('gives each kind of ground its own colour, bumps, roughness and shade', () => {
    const kind = () => ({ map: new THREE.Texture(), normalMap: new THREE.Texture(), arm: new THREE.Texture() });
    const [forest, earth, mud] = [kind(), kind(), kind()];
    const material = groundMaterial({ ...blankSurfaces(), surfaces: { ...blankSurfaces().surfaces, forest, earth, mud } });
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    const bound = new Set(Object.values(shader.uniforms).map((uniform) => uniform.value));
    for (const texture of [earth.map, earth.normalMap, earth.arm, mud.map, mud.normalMap, mud.arm]) expect(bound.has(texture)).toBe(true);
    // Every map that is sent is also read.
    for (const [name, { value }] of Object.entries(shader.uniforms)) if (value instanceof THREE.Texture) expect(shader.fragmentShader, name).toMatch(new RegExp(`(texture2D|READ_STONE)\\(${name}, `));
    expect([material.map, material.normalMap, material.roughnessMap, material.aoMap]).toEqual([forest.map, forest.normalMap, forest.arm, forest.arm]);
  });
});

describe('daylight', () => {
  it('is full at midday, gone at night, and never leaves the night black', () => {
    const scene = new THREE.Scene();
    const sky = createSky(scene, new THREE.Texture());
    const hemisphere = scene.children.find((node): node is THREE.HemisphereLight => (node as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight;
    const at = (hour: number) => {
      sky.update(hour, new THREE.Vector3(), 1);
      return { day: sky.daylight, fill: hemisphere.intensity };
    };
    expect(at(12).day).toBe(1);
    expect(at(23).day).toBe(0);
    expect(at(3).day).toBe(0);
    expect(at(3).fill).toBeGreaterThan(1);
    for (let hour = 0; hour < 24; hour += 0.25) expect(at(hour).day).toBeGreaterThanOrEqual(0);
  });
});
