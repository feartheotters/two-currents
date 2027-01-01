import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { apart, nearTo, WORLD_HALF } from '../src/data/planet';
import { PATCH } from '../src/sim/woods';
import { hazeAt } from '../src/view/air';
import { THICKET_KINDS } from '../src/view/forest';
import { Horizon, type Known } from '../src/view/horizon';
import { growPatch, SMALL } from '../src/view/planting';
import { MOST_TREES, QUALITY } from '../src/view/quality';
import { inWorld, newFrame } from '../src/view/roll';
import { TREES, type TreeKind } from '../src/view/trees';
import { Zones } from '../src/view/zones';

const SEATS = new Map((Object.keys(TREES) as TreeKind[]).filter((kind) => THICKET_KINDS.includes(kind) || !SMALL.includes(kind)).map((kind, i) => [kind, i]));
const NEAR = 2;

type Spot = [number, number, number];
/** How many of these are the same spot, but for rounding. */
const atSpot = (all: Spot[], [x, z, y]: Spot): number => all.reduce((sum, [a, b, c]) => sum + Number(Math.abs(a - x) < 0.002 && Math.abs(b - z) < 0.002 && Math.abs(c - y) < 0.002), 0);

/** Where each card stands, as it is drawn. */
function cards(scene: THREE.Scene): Spot[] {
  const mesh = scene.getObjectByName('horizon') as THREE.Mesh;
  const geometry = mesh.geometry as THREE.InstancedBufferGeometry;
  const spot = geometry.attributes.spot;
  return Array.from({ length: geometry.instanceCount }, (_, i) => [spot.getX(i) + mesh.position.x, spot.getZ(i) + mesh.position.z, spot.getY(i)]);
}

describe('the far forest', () => {
  for (const [name, x, z] of [['in the middle of the world', 30, -140], ['across the seam', WORLD_HALF - 20, 300]] as const) {
    it(`has every tree in reach once, and none that stands near, ${name}`, () => {
      const scene = new THREE.Scene();
      const horizon = new Horizon(scene, { texture: new THREE.Texture(), sizes: [...SEATS].map(() => [1, 1, 1] as const) }, SEATS);
      const reach = 300;
      horizon.setReach(reach);
      const [ci, cj] = [Math.floor(x / PATCH), Math.floor(z / PATCH)];
      const known: Known = ({ i, j }) => (Math.max(Math.abs(i - ci), Math.abs(j - cj)) <= NEAR ? growPatch(inWorld(i), inWorld(j)) : null);
      do {
        newFrame();
        horizon.update({ x, z }, known, false);
      } while (!horizon.ready);
      const drawn = cards(scene);
      const wanted: Spot[] = [];
      const out = Math.ceil(reach / PATCH) + 1;
      for (let j = cj - out; j <= cj + out; j += 1) {
        for (let i = ci - out; i <= ci + out; i += 1) {
          if (known({ i, j })) continue;
          const { plants, thickets } = growPatch(inWorld(i), inWorld(j));
          for (const tree of [...plants.filter(({ kind }) => !SMALL.includes(kind)), ...thickets]) {
            if (apart(tree, { x, z }) < reach) wanted.push([nearTo(tree.x, x), nearTo(tree.z, z), tree.y]);
          }
        }
      }
      expect(wanted.length).toBeGreaterThan(500);
      expect(wanted.filter((spot) => atSpot(drawn, spot) !== atSpot(wanted, spot))).toEqual([]);
      const inside = drawn.filter(([cx, cz]) => Math.max(Math.abs(cx - (ci + 0.5) * PATCH), Math.abs(cz - (cj + 0.5) * PATCH)) < (NEAR + 0.5) * PATCH - 8);
      expect(inside).toEqual([]);
    });
  }

  it('refuses to reach farther than the ground does', () => {
    const horizon = new Horizon(new THREE.Scene(), { texture: new THREE.Texture(), sizes: [] }, new Map());
    expect(() => horizon.setReach(MOST_TREES + 1)).toThrow('farther than any setting');
  });
});

describe('haze from up high', () => {
  it('is as thick as ever on the ground, and thins until the last trees are nearly gone in it', () => {
    for (const { farTrees } of Object.values(QUALITY)) {
      expect(hazeAt(1.7, farTrees)).toBe(hazeAt(0, farTrees));
      const up = hazeAt(60, farTrees);
      expect(up).toBeLessThan(hazeAt(20, farTrees));
      expect(hazeAt(20, farTrees)).toBeLessThan(hazeAt(0, farTrees));
      const left = Math.exp(-((up * farTrees) ** 2));
      expect(left).toBeGreaterThan(0.03);
      expect(left).toBeLessThan(0.07);
    }
  });
});

describe('places seen over the seam', () => {
  it('are drawn where they look to be, and go back', () => {
    const zones = new Zones();
    const house = zones.add(new THREE.Group(), [{ x: WORLD_HALF - 200, z: 0 }]);
    zones.update({ x: -WORLD_HALF + 20, z: 0 });
    expect(house.visible).toBe(true);
    expect(house.position.x).toBe(-2 * WORLD_HALF);
    expect(house.matrixWorld.elements[12]).toBe(-2 * WORLD_HALF);
    zones.update({ x: WORLD_HALF - 100, z: 0 });
    expect(house.position.x).toBe(0);
    zones.update({ x: 0, z: 0 });
    expect(house.visible).toBe(false);
  });
});
