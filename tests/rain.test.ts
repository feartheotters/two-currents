import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getLayout, toWorld, type BuildingDef } from '../src/sim/layout';
import { standingHeight } from '../src/sim/state';
import { SHELTER } from '../src/view/finds';
import { allRoofs, COVER_SIDE, coverHeights, createRainCover, OPEN_SKY } from '../src/view/rainCover';
import { newWorld } from './helpers';

const { buildings, objects } = getLayout();
const roofs = allRoofs();
const heights = coverHeights(roofs);

/** Height of the thatch over a world spot, looked up the way the shader does. */
function thatchOver(x: number, z: number): number {
  let over = OPEN_SKY;
  roofs.forEach((roof, i) => {
    const [dx, dz, c, s] = [x - roof.x, z - roof.z, Math.cos(roof.theta), Math.sin(roof.theta)];
    const [u, v] = [(dx * c + dz * s) / roof.reach.x, (dz * c - dx * s) / roof.reach.z];
    if (Math.max(Math.abs(u), Math.abs(v)) >= 1) return;
    const cell = (t: number) => Math.floor((t * 0.5 + 0.5) * COVER_SIDE);
    over = Math.max(over, heights[(i * COVER_SIDE + cell(v)) * COVER_SIDE + cell(u)]);
  });
  return over;
}

const spot = (b: BuildingDef, u: number, v: number) => toWorld(b, u * b.halfLength, v * b.halfWidth);

describe('rain and roofs', () => {
  it('keeps every room dry from the floor to the thatch', () => {
    for (const b of buildings) {
      for (const [u, v] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.95], [0, -0.95], [0.5, 0.6], [-0.5, -0.6]]) {
        const { x, z } = spot(b, u, v);
        expect(thatchOver(x, z) - b.floorY).toBeGreaterThan(1.7);
      }
    }
  });

  it('still falls above the ridge and beyond the eaves', () => {
    buildings.forEach((b, i) => {
      const top = spot(b, 0, 0);
      expect(thatchOver(top.x, top.z) - b.floorY).toBeLessThan(6.6);
      const { reach } = roofs[i];
      for (const [x, z] of [[reach.x + 0.2, 0], [-reach.x - 0.2, 0], [0, reach.z + 0.2], [0, -reach.z - 0.2]]) {
        const out = toWorld(b, x, z);
        expect(thatchOver(out.x, out.z)).toBe(OPEN_SKY);
      }
    });
  });

  it('stops at the thatch of the lean-to, turned the way it is drawn', () => {
    const site = objects.find((object) => object.type === 'shelter_site')!;
    const holder = new THREE.Group();
    holder.position.set(site.x, standingHeight(site.x, site.z), site.z);
    holder.rotation.y = Math.atan2(site.standX - site.x, site.standZ - site.z);
    for (const [stuff, geometry] of SHELTER[2]) if (stuff === 'thatch') holder.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    holder.updateMatrixWorld(true);
    for (const [lx, lz] of [[0, 0], [1.4, 1.1], [-1.4, 1.1], [1.4, -1.2], [-1.4, -1.2]]) {
      const at = holder.localToWorld(new THREE.Vector3(lx, 0, lz));
      const [hit] = new THREE.Raycaster(new THREE.Vector3(at.x, at.y + 10, at.z), new THREE.Vector3(0, -1, 0)).intersectObject(holder);
      expect(Math.abs(thatchOver(at.x, at.z) - hit.point.y)).toBeLessThan(0.06);
    }
    const front = holder.localToWorld(new THREE.Vector3(0, 0, 1.5));
    expect(thatchOver(front.x, front.z)).toBe(OPEN_SKY);
  });

  it('counts the lean-to only once its roof is on', () => {
    const { state } = newWorld('yara');
    const cover = createRainCover(roofs);
    const standing = () => {
      cover.update(state);
      return (cover.uniforms.roofReach.value as THREE.Vector3[]).filter((reach) => reach.z === 1).length;
    };
    state.flags['story.roof'] = 2;
    expect(standing()).toBe(buildings.length);
    state.flags['story.roof'] = 3;
    expect(standing()).toBe(buildings.length + 1);
  });
});
