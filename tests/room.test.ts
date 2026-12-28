import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getLayout, type BuildingDef } from '../src/sim/layout';
import { adjust, exposureFor } from '../src/view/eye';
import { kitFor } from '../src/view/houses';
import { CELLS, roomField } from '../src/view/roomField';
import { createRoomLight } from '../src/view/roomLight';

const { buildings } = getLayout();
const house = (kind: BuildingDef['kind']) => buildings.find((b) => b.kind === kind) as BuildingDef;
const KINDS = ['maloca', 'stilt_house'] as const;

describe('light in rooms', () => {
  it.each(KINDS)('is dim deep in a %s, brighter by the door, and whole outside', (kind) => {
    const b = house(kind);
    const { half, high, values } = roomField(b, 1);
    const seen = (x: number, y: number, z: number) => {
      const at = (place: number, count: number) => Math.min(count - 1, Math.floor(place * count));
      return values[4 * (at((x + half.x) / (2 * half.x), CELLS.x) + CELLS.x * (at(y / high, CELLS.y) + CELLS.y * at((z + half.z) / (2 * half.z), CELLS.z)))];
    };
    const deep = seen(b.halfLength * 0.6, 1.2, 0);
    const door = seen(0, 1.2, b.halfWidth - 0.3);
    expect(deep).toBeGreaterThan(0.04);
    expect(deep).toBeLessThan(0.35);
    expect(door).toBeGreaterThan(deep * 1.4);
    expect(seen(0, 1.2, half.z - 0.1)).toBeGreaterThan(0.7);
    // Above the thatch nothing is in the way.
    expect(seen(b.halfLength, high - 0.1, half.z - 0.1)).toBeGreaterThan(0.85);
    expect(values.every(Number.isFinite)).toBe(true);
  });

  it('falls on the side of a wall that it comes from', () => {
    for (const b of [house('maloca'), ...buildings.filter((one) => one.kind === 'stilt_house')]) for (const side of [-1, 1]) {
      const { near } = kitFor(b, side);
      const material = b.kind === 'maloca' ? 'cane' : 'mat';
      const { index, attributes } = near.merged(material);
      if (!index) throw new Error('no triangles');
      const corner = (n: number, from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => new THREE.Vector3().fromBufferAttribute(from, index.getX(n));
      let wrong = 0;
      for (let n = 0; n < index.count; n += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => corner(n + k, attributes.position));
        const turned = q.sub(p).cross(r.sub(p));
        if (turned.length() > 1e-6 && turned.dot(corner(n, attributes.normal)) < 0) wrong += 1;
      }
      expect(wrong, `${b.id} ${material}`).toBe(0);
    }
  });
});

describe('the camera', () => {
  const noon = { daylight: 1, towardSun: 0 };

  it('opens in a room and closes toward the sun', () => {
    const outside = exposureFor({ ...noon, open: 1 });
    expect(exposureFor({ ...noon, open: 0.1 })).toBeGreaterThan(outside * 1.5);
    expect(exposureFor({ ...noon, open: 1, towardSun: 1 })).toBeLessThan(outside);
    // Before dawn there is no sun to be blinded by.
    expect(exposureFor({ open: 1, daylight: 0, towardSun: 1 })).toBe(exposureFor({ open: 1, daylight: 0, towardSun: 0 }));
  });

  it('gets used to light sooner than to the dark, and never overshoots', () => {
    expect(2 - adjust(2, 1, 0.2)).toBeGreaterThan(adjust(1, 2, 0.2) - 1);
    expect(adjust(1, 2, 60)).toBeLessThanOrEqual(2);
  });

  it('sees more light toward a door than toward a wall, in both towns', () => {
    const room = createRoomLight();
    for (const b of buildings) {
      const spot = new THREE.Vector3(b.x, b.floorY + 1.4, b.z);
      const along = new THREE.Vector3(Math.cos(b.theta), 0, Math.sin(b.theta));
      const across = new THREE.Vector3(-Math.sin(b.theta), 0, Math.cos(b.theta));
      const doors = Math.max(room.openness(spot, across), room.openness(spot, across.clone().negate()));
      expect(doors, b.id).toBeGreaterThanOrEqual(Math.min(room.openness(spot, along), room.openness(spot, along.clone().negate())));
      expect(doors, b.id).toBeLessThan(0.6);
      expect(room.openness(spot.clone().setY(b.floorY + 12), along)).toBe(1);
    }
    expect(room.openness(new THREE.Vector3(900, 2, 900), new THREE.Vector3(1, 0, 0))).toBe(1);
  });
});
