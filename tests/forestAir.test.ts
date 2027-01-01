import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ROUTES, TRAILS } from '../src/data/places';
import { getLayout } from '../src/sim/layout';
import { polylineDistance } from '../src/sim/math';
import { mistAt } from '../src/view/air';
import { createCanopy } from '../src/view/canopy';
import { exposureFor } from '../src/view/eye';
import { River, type Pond } from '../src/view/fishSim';
import { farThickets, youngTrees } from '../src/view/planting';
import { forMany, ownShadow, restWhileHidden, settle } from '../src/view/thrift';

const { ShaderChunk, ShaderLib } = THREE;

describe('shade under the trees', () => {
  const canopy = createCanopy();

  it('is deep in the forest and absent in the plaza', () => {
    const at = (x: number, z: number) => {
      canopy.follow({ x, z });
      return canopy.thickness(new THREE.Vector3(x, 0, z));
    };
    const { trees } = getLayout();
    const thickest = trees.filter((tree) => tree.species === 'canopy').map((tree) => at(tree.x, tree.z));
    expect(Math.max(...thickest)).toBeGreaterThan(0.8);
    expect(at(-150, -165)).toBeLessThan(0.05);
  });

  it('opens the camera, so faces can be made out, and more by day than by night', () => {
    const lift = (daylight: number) => exposureFor({ open: 1, forest: 1, daylight, towardSun: 0 }) / exposureFor({ open: 1, daylight, towardSun: 0 });
    expect(lift(1)).toBeGreaterThan(1.3);
    expect(lift(0)).toBeGreaterThan(1);
    expect(lift(0)).toBeLessThan(lift(1));
  });

  it('is read once for each dot, and shared by every material', () => {
    expect(ShaderChunk.lights_fragment_begin.split('canopyOver(')).toHaveLength(2);
    expect(ShaderChunk.fog_fragment).toContain('#ifndef CANOPY_READ');
    // three.js copies a material's uniforms when it is first drawn. A copy of these would never change again.
    for (const kind of ['standard', 'physical', 'lambert', 'basic'] as const) {
      const copy = THREE.UniformsUtils.clone(ShaderLib[kind].uniforms);
      expect(copy.canopyShade.value).toBe(ShaderLib.standard.uniforms.canopyShade.value);
      expect(copy.air.value).toBe(ShaderLib.standard.uniforms.air.value);
    }
  });
});

describe('the air', () => {
  it('is misty at daybreak and clear by mid-morning', () => {
    expect(mistAt(6.3, 0.8)).toBeGreaterThan(5 * mistAt(10, 1));
    expect(mistAt(22, 0)).toBeGreaterThan(mistAt(12, 1));
  });

  it('has haze that every material can take, the river among them', () => {
    expect(ShaderChunk.fog_fragment).toContain('fogTone, fogFactor');
    expect(THREE.UniformsLib.fog).toHaveProperty('air');
  });
});

describe('far thickets', () => {
  it('stand on dry ground and never on a trail', () => {
    const thickets = farThickets();
    expect(thickets.length).toBeGreaterThan(200);
    for (const { x, z } of thickets) for (const name of TRAILS) expect(polylineDistance(x, z, ROUTES[name])).toBeGreaterThanOrEqual(2.6);
  });
});

describe('young trees', () => {
  const young = youngTrees();

  it('leave the trails open and keep off trunks and houses', () => {
    expect(young.length).toBeGreaterThan(500);
    const { colliders } = getLayout();
    for (const { x, z } of young) {
      for (const name of TRAILS) expect(polylineDistance(x, z, ROUTES[name])).toBeGreaterThan(4.5);
      expect(colliders.clearance(x, z)).toBeGreaterThan(0.5);
    }
  });

  it('stand in clumps with gaps between them', () => {
    const cells = new Map<string, number>();
    const add = ({ x, z }: { x: number; z: number }, by: number) => {
      const key = `${Math.floor(x / 30)},${Math.floor(z / 30)}`;
      cells.set(key, (cells.get(key) ?? 0) + by);
    };
    for (const tree of getLayout().trees) if (tree.species === 'canopy') add(tree, 1);
    const wooded = new Set([...cells].filter(([, trees]) => trees >= 6).map(([key]) => key));
    cells.clear();
    for (const key of wooded) cells.set(key, 0);
    for (const plant of young) if (wooded.has(`${Math.floor(plant.x / 30)},${Math.floor(plant.z / 30)}`)) add(plant, 1);
    const counts = [...cells.values()].sort((a, b) => a - b);
    expect(counts[Math.floor(counts.length * 0.9)]).toBeGreaterThan(3 * counts[Math.floor(counts.length * 0.1)]);
  });
});

describe('ways to save time', () => {
  const parent = () => {
    const root = new THREE.Group();
    const part = new THREE.Object3D();
    root.add(part);
    return { root, part };
  };

  it('leave a settled thing where it was put', () => {
    const { root, part } = parent();
    root.position.set(3, 0, 0);
    settle(root);
    expect(part.matrixWorld.elements[12]).toBe(3);
  });

  it('leave a hidden body alone until it is seen or asked for', () => {
    const { root, part } = parent();
    restWhileHidden(root);
    root.visible = false;
    root.position.set(5, 0, 0);
    root.updateMatrixWorld();
    expect(part.matrixWorld.elements[12]).toBe(0);
    root.updateMatrixWorld(true);
    expect(part.matrixWorld.elements[12]).toBe(5);
    root.position.set(6, 0, 0);
    root.visible = true;
    root.updateMatrixWorld();
    expect(part.matrixWorld.elements[12]).toBe(6);
  });

  it('give things drawn many times a material of their own that looks the same', () => {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.3 });
    material.onBeforeCompile = () => {};
    const many = forMany(material);
    expect(many).not.toBe(material);
    expect(many).toBe(forMany(material));
    expect([many.roughness, many.onBeforeCompile]).toEqual([0.3, material.onBeforeCompile]);
    const box = new THREE.BoxGeometry();
    expect(ownShadow(new THREE.InstancedMesh(box, material, 1)).customDepthMaterial).toBeDefined();
    // A cut-out needs its own picture in the shadow pass, and three.js sees to that.
    expect(ownShadow(new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ alphaTest: 0.5 }), 1)).customDepthMaterial).toBeUndefined();
  });

  it('keep fish that nobody can see swimming, only less often', () => {
    const river = new River();
    const pond: Pond = { time: 0, dt: 1 / 60, level: 0, threat: null, lure: null, ring: () => {}, splash: () => {} };
    const from = river.of('pirarucu').map(({ x, z }) => [x, z]);
    for (let i = 0; i < 1200; i += 1) river.update({ ...pond, time: i / 60 }, { x: 9000, z: 9000 });
    const moved = river.of('pirarucu').filter(({ x, z }, i) => Math.hypot(x - from[i][0], z - from[i][1]) > 1);
    expect(moved.length).toBeGreaterThan(0);
  });
});
