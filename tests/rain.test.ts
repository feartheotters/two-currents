import { describe, expect, it } from 'vitest';
import { getLayout, toWorld, type BuildingDef } from '../src/sim/layout';
import { COVER_SIDE, coverHeights, createRainCover, OPEN_SKY, roofReach } from '../src/view/rainCover';
import { toLocal } from '../src/view/roofShape';

const { buildings } = getLayout();
const heights = coverHeights(buildings);

/** Height of the thatch over a world spot, looked up the way the shader does. */
function thatchOver(x: number, z: number): number {
  let over = OPEN_SKY;
  buildings.forEach((b, i) => {
    const reach = roofReach(b);
    const at = toLocal(b, x, z);
    const [u, v] = [at.x / reach.x, at.z / reach.z];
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
    for (const b of buildings) {
      const top = spot(b, 0, 0);
      expect(thatchOver(top.x, top.z) - b.floorY).toBeLessThan(6.6);
      const reach = roofReach(b);
      for (const [x, z] of [[reach.x + 0.2, 0], [-reach.x - 0.2, 0], [0, reach.z + 0.2], [0, -reach.z - 0.2]]) {
        const out = toWorld(b, x, z);
        expect(thatchOver(out.x, out.z)).toBe(OPEN_SKY);
      }
    }
  });

  it('gives the shader one place and one size for each roof', () => {
    const { uniforms, glsl } = createRainCover(buildings);
    expect(uniforms.roofPlace.value).toHaveLength(buildings.length);
    expect(uniforms.roofReach.value).toHaveLength(buildings.length);
    expect(glsl).toContain(`#define ROOFS ${buildings.length}`);
  });
});
