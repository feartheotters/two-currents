/* ================================================================== */
/*  How much of the outside each spot in and round a house can see.    */
/*  Rays go out from a grid of points and stop at thatch and walls, so */
/*  light only comes in where there is a door or a gap. What they hit  */
/*  passes some light on, and that is the bounce. No three.js here:    */
/*  it is worked out once for each kind of house, when the game opens. */
/* ================================================================== */

import type { BuildingDef } from '../sim/layout';
import { HOUSE, MALOCA, roofHeight } from './roofShape';

/** Points along the house, up, and across. The same for both kinds, so they can lie in one picture. */
export const CELLS = { x: 36, y: 12, z: 26 } as const;
/** How far the grid goes past the walls, and up. By its edge a house no longer shades anything. */
const MARGIN = 2.4;
const HIGH = 6.6;
const RAYS = 72;
const STRIDE = 0.24;
const REACH = 16;
/** The share of light that wood, thatch and swept earth pass on. */
const PASSED = 0.42;
const BOUNCES = 3;

export interface RoomField {
  /** Half its size along the house and across, and its height. */
  half: { x: number; z: number };
  high: number;
  /**
   * Four numbers for each point, x fastest, then y, then z. The first is the light from all round, against 1 in the open. The
   * other three say which way it comes from: a side facing `n` gets the first plus their dot product with `n`.
   */
  values: Float32Array;
}

const directions = Array.from({ length: RAYS }, (_, i) => {
  const y = 1 - ((i + 0.5) / RAYS) * 2;
  const flat = Math.sqrt(1 - y * y);
  return [Math.cos(i * 2.399963) * flat, y, Math.sin(i * 2.399963) * flat] as const;
});

/** The roof as a table, because its height takes a search. -1 where there is none. */
function roofTable(b: BuildingDef, half: RoomField['half']): (x: number, z: number) => number {
  const oval = b.kind === 'maloca';
  const [rx, rz] = oval ? [b.halfLength + MALOCA.overhang, b.halfWidth + MALOCA.overhang] : [b.halfLength + HOUSE.endOverhang, b.halfWidth + HOUSE.sideOverhang];
  const [nx, nz] = [128, 96];
  const table = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
    const x = ((i + 0.5) / nx) * 2 * half.x - half.x;
    const z = ((j + 0.5) / nz) * 2 * half.z - half.z;
    const covered = oval ? (x / rx) ** 2 + (z / rz) ** 2 < 1 : Math.abs(x) < rx && Math.abs(z) < rz;
    table[j * nx + i] = covered ? roofHeight(b, x, z) : -1;
  }
  return (x, z) => {
    const i = Math.floor(((x + half.x) / (2 * half.x)) * nx);
    const j = Math.floor(((z + half.z) / (2 * half.z)) * nz);
    return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : table[j * nx + i];
  };
}

export function roomField(b: BuildingDef, doorSide: number): RoomField {
  const half = { x: b.halfLength + MARGIN, z: b.halfWidth + MARGIN };
  const roof = roofTable(b, half);
  const oval = b.kind === 'maloca';
  const within = (x: number, z: number): boolean => (oval ? (x / b.halfLength) ** 2 + (z / b.halfWidth) ** 2 < 1 : Math.abs(x) < b.halfLength && Math.abs(z) < b.halfWidth);
  /** Whether a wall stands where a ray goes in or out. */
  const walled = (x: number, y: number, z: number): boolean => {
    if (oval) return Math.abs(x) > MALOCA.doorHalf || y > MALOCA.doorHeight + 0.2;
    const side = Math.abs(z) / b.halfWidth > Math.abs(x) / b.halfLength;
    if (side && z * doorSide > 0 && Math.abs(x) < HOUSE.doorHalf) return y > HOUSE.doorHeight;
    // Matting stops short of the roof along the sides, and leaves a gap under each gable.
    return y < HOUSE.wall || (!side && y > 2.08);
  };
  const count = CELLS.x * CELLS.y * CELLS.z;
  const place = (i: number, n: number, size: number) => ((i + 0.5) / n) * size;
  const cell = (x: number, y: number, z: number): number => {
    const at = (v: number, n: number, size: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size) * n)));
    return at(x + half.x, CELLS.x, 2 * half.x) + CELLS.x * (at(y, CELLS.y, HIGH) + CELLS.y * at(z + half.z, CELLS.z, 2 * half.z));
  };

  /** For each point and ray, the point next to what it hits, or -1 if it gets out. */
  const met = new Int32Array(count * RAYS).fill(-1);
  const right = Math.floor(CELLS.x / 2);
  for (let k = 0; k < CELLS.z; k += 1) for (let j = 0; j < CELLS.y; j += 1) for (let i = right; i < CELLS.x; i += 1) {
    const [x0, y0, z0] = [place(i, CELLS.x, 2 * half.x) - half.x, place(j, CELLS.y, HIGH), place(k, CELLS.z, 2 * half.z) - half.z];
    const from = i + CELLS.x * (j + CELLS.y * k);
    directions.forEach(([dx, dy, dz], r) => {
      let [x, y, z] = [x0, y0, z0];
      let cover = roof(x, z);
      let above = cover >= 0 && y > cover;
      let inside = within(x, z);
      for (let gone = STRIDE; gone < REACH; gone += STRIDE) {
        const [px, py, pz] = [x, y, z];
        x += dx * STRIDE;
        y += dy * STRIDE;
        z += dz * STRIDE;
        if (Math.abs(x) > half.x || Math.abs(z) > half.z || y > HIGH) return;
        // The earth outside lies in the open and is as bright as the sky's own light makes it. Indoors it is only what the room gives it.
        if (y < 0) {
          if (within(x, z)) met[from * RAYS + r] = cell(px, py, pz);
          return;
        }
        cover = roof(x, z);
        const over = cover >= 0 && y > cover;
        const now = within(x, z);
        if ((cover >= 0 && roof(px, pz) >= 0 && over !== above) || (now !== inside && !over && walled(x, y, z))) {
          met[from * RAYS + r] = cell(px, py, pz);
          return;
        }
        above = over;
        inside = now;
      }
    });
  }

  const values = new Float32Array(count * 4);
  // Both kinds are the same at both ends, so only half the points send out rays.
  const mirror = (): void => {
    for (let c = 0; c < count; c += CELLS.x) for (let i = right; i < CELLS.x; i += 1) {
      const [a, z] = [(c + i) * 4, (c + CELLS.x - 1 - i) * 4];
      for (let n = 0; n < 4; n += 1) values[z + n] = n === 1 ? -values[a + n] : values[a + n];
    }
  };
  for (let round = 0; round <= BOUNCES; round += 1) {
    const before = values.slice();
    for (let c = 0; c < count; c += CELLS.x) for (let i = right; i < CELLS.x; i += 1) {
      const from = c + i;
      let [all, x, y, z] = [0, 0, 0, 0];
      directions.forEach(([dx, dy, dz], r) => {
        const hit = met[from * RAYS + r];
        const light = hit < 0 ? 1 : round === 0 ? 0 : before[hit * 4] * PASSED;
        all += light;
        x += light * dx;
        y += light * dy;
        z += light * dz;
      });
      values.set([all / RAYS, (2 * x) / RAYS, (2 * y) / RAYS, (2 * z) / RAYS], from * 4);
    }
    mirror();
  }
  return { half, high: HIGH, values };
}
