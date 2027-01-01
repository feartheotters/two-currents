/* ================================================================== */
/*  A picture of an iris and of the small veins in the white of an     */
/*  eye, worked out here so there is nothing more to download.         */
/* ================================================================== */

import * as THREE from 'three';
import { seeded } from './skinDetail';

const SIZE = 256;
/** The share of the iris picture that the pupil takes up. The shader stretches the rest to the pupil of the moment. */
export const PUPIL_IN_PICTURE = 0.25;

/** Smooth noise round a circle, `cells` to a turn. */
function around(cells: number, random: () => number): (turn: number) => number {
  const values = Array.from({ length: cells }, random);
  return (turn) => {
    const at = (((turn % 1) + 1) % 1) * cells;
    const [i, t] = [Math.floor(at), at % 1];
    return THREE.MathUtils.lerp(values[i % cells], values[(i + 1) % cells], t * t * (3 - 2 * t));
  };
}

/** Red: the fibres of the iris. Green: the paler ring round the pupil. Blue: dark pits between the fibres. Alpha: veins in the white. */
export function irisPicture(): THREE.DataTexture {
  const random = seeded(23);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const [wave, bundles, fibres, fine, frill] = [around(9, random), around(46, random), around(110, random), around(210, random), around(34, random)];
  const pits = Array.from({ length: 26 }, () => ({ turn: random(), far: 0.5 + random() * 0.38, wide: 0.008 + random() * 0.014, long: 0.05 + random() * 0.09 }));
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const [dx, dy] = [(x + 0.5) / SIZE - 0.5, (y + 0.5) / SIZE - 0.5];
      const far = Math.hypot(dx, dy) * 2;
      const turn = Math.atan2(dy, dx) / (2 * Math.PI) + 0.5 + (wave(far * 0.7) - 0.5) * 0.018;
      const along = THREE.MathUtils.clamp((far - PUPIL_IN_PICTURE) / (1 - PUPIL_IN_PICTURE), 0, 1);
      // Fibres are finer near the pupil and gather into bundles further out.
      const fibre = bundles(turn + along * 0.006) * 0.35 + fibres(turn - along * 0.004) * 0.4 + fine(turn) * 0.25;
      const ring = 0.3 + (frill(turn) - 0.5) * 0.12;
      const collar = Math.exp(-(((along - ring) / 0.075) ** 2)) * 0.55 + (1 - THREE.MathUtils.smoothstep(along, ring - 0.08, ring + 0.12)) * 0.5;
      let pit = 0;
      for (const { turn: t, far: f, wide, long } of pits) {
        const aside = ((turn - t + 1.5) % 1) - 0.5;
        pit = Math.max(pit, Math.exp(-((aside / wide) ** 2) - ((along - f) / long) ** 2));
      }
      data.set([255 * THREE.MathUtils.clamp(0.5 + (fibre - 0.5) * 1.7, 0, 1), 255 * Math.min(1, collar), 255 * pit, 0], (y * SIZE + x) * 4);
    }
  }
  // Veins come in from both corners, wander, fork, and give out before the iris.
  const vein = (x: number, y: number, heading: number, strong: number, steps: number): void => {
    for (let i = 0; i < steps; i += 1) {
      heading += (random() - 0.5) * 0.55;
      [x, y] = [x + Math.cos(heading) * 0.8, y + Math.sin(heading) * 0.8];
      const fade = strong * (1 - i / steps);
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const [px, py] = [Math.floor(x) + ox, Math.floor(y) + oy];
          if (px < 0 || py < 0 || px >= SIZE || py >= SIZE) continue;
          const at = (py * SIZE + px) * 4 + 3;
          data[at] = Math.max(data[at], 255 * fade * Math.exp(-((px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2) / 0.7));
        }
      }
      if (random() < 0.035) vein(x, y, heading + (random() < 0.5 ? 0.6 : -0.6), fade * 0.75, Math.floor((steps - i) * 0.6));
    }
  };
  for (let i = 0; i < 26; i += 1) {
    const left = i % 2 === 0;
    vein(left ? 6 + random() * 20 : SIZE - 6 - random() * 20, SIZE * (0.28 + random() * 0.44), (left ? 0 : Math.PI) + (random() - 0.5) * 0.7, 0.35 + random() * 0.5, 55 + Math.floor(random() * 35));
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
