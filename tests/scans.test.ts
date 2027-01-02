import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ROUTES, TRAILS } from '../src/data/places';
import { listDeadwood, scannedAt, SCANNED } from '../src/sim/deadwood';
import { getLayout } from '../src/sim/layout';
import { polylineDistance } from '../src/sim/math';
import { groundHeight } from '../src/sim/terrain';
import type { Assets } from '../src/view/assets';
import { drawnGround } from '../src/view/litter';
import { QUALITY } from '../src/view/quality';
import { plantScans, ScannedFloor, shapeDeadwood } from '../src/view/scans';
import { blankSurfaces } from './viewHelpers';

const assets = blankSurfaces() as unknown as Assets;
/** The river never stands higher than this. */
const FLOOD = 5.2;

describe('the scanned forest floor', () => {
  it('grows on dry ground, off the trail, and not inside anything', () => {
    const plants = plantScans();
    expect(plants.length).toBeGreaterThan(400);
    expect(new Set(plants.map(({ plant }) => plant)).size).toBe(6);
    for (const { x, z } of plants) {
      expect(scannedAt(x, z)).toBeGreaterThan(0);
      expect(groundHeight(x, z), `${x} ${z}`).toBeGreaterThan(FLOOD);
      expect(polylineDistance(x, z, ROUTES.ridge)).toBeGreaterThan(1.5);
      expect(getLayout().colliders.clearance(x, z)).toBeGreaterThan(0);
    }
  });

  it('has dead wood that is solid, lies clear of every trail and tree, and touches the ground', () => {
    for (const { kind, x, z } of listDeadwood()) {
      expect(getLayout().colliders.clearance(x, z), kind).toBeLessThan(0);
      for (const trail of TRAILS) expect(polylineDistance(x, z, ROUTES[trail]), kind).toBeGreaterThan(4);
      for (const tree of getLayout().trees) expect(Math.hypot(tree.x - x, tree.z - z), kind).toBeGreaterThan(3);
    }
    for (const level of ['near', 'far'] as const) {
      const { position, normal, uv } = shapeDeadwood(assets.scans.shapes, level).attributes;
      let [lowest, highest] = [Infinity, -Infinity];
      for (let i = 0; i < position.count; i += 1) {
        const over = position.getY(i) - drawnGround(position.getX(i) + SCANNED.x, position.getZ(i) + SCANNED.z).y;
        [lowest, highest] = [Math.min(lowest, over), Math.max(highest, over)];
      }
      expect(lowest).toBeLessThan(0);
      expect(highest).toBeGreaterThan(0.3);
      expect(highest).toBeLessThan(1.6);
      expect(Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0))).toBeCloseTo(1, 1);
      expect(uv.getX(0)).toBeLessThanOrEqual(1);
    }
  });

  it('costs little, costs nothing from afar, and goes back to exactly the same on Low', () => {
    const scene = new THREE.Scene();
    const floor = new ScannedFloor(scene, assets);
    const camera = new THREE.PerspectiveCamera();
    const cost = (x: number, z: number) => {
      camera.position.set(x, groundHeight(x, z) + 1.75, z);
      floor.update(camera);
      let [calls, triangles] = [0, 0];
      for (const mesh of scene.children as THREE.InstancedMesh[]) {
        if (!mesh.visible) continue;
        const passes = mesh.castShadow ? 2 : 1;
        const { index, attributes } = mesh.geometry;
        calls += passes;
        triangles += passes * (mesh.isInstancedMesh ? mesh.count : 1) * ((index ?? attributes.position).count / 3);
      }
      return { calls, triangles };
    };
    const low = cost(SCANNED.x, SCANNED.z);
    expect(low.calls).toBeLessThanOrEqual(8);
    expect(low.triangles, JSON.stringify(low)).toBeLessThan(180_000);
    floor.setQuality(QUALITY.high);
    const high = cost(SCANNED.x, SCANNED.z);
    expect(high.calls).toBeLessThanOrEqual(20);
    expect(high.triangles, JSON.stringify(high)).toBeGreaterThan(low.triangles);
    expect(high.triangles, JSON.stringify(high)).toBeLessThan(900_000);
    expect(cost(SCANNED.x + 120, SCANNED.z)).toEqual({ calls: 0, triangles: 0 });
    floor.setQuality(QUALITY.low);
    expect(cost(SCANNED.x, SCANNED.z)).toEqual(low);
  });
});
