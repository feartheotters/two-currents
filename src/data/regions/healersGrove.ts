/* A clearing ringed with copaíba and cacao that somebody planted, with one longhouse. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

const ring = (count: number, radius: number, from: number) => Array.from({ length: count }, (_, i) => [Math.cos(from + (i / count) * Math.PI * 2) * radius, Math.sin(from + (i / count) * Math.PI * 2) * radius] as const);

export const healersGrove: Region = {
  id: 'healers_grove',
  title: 'Healer’s Grove',
  place: 'the healer’s grove',
  x: 170,
  z: 720,
  reach: 90,
  found: 38,
  shape: (h, dx, dz, _rough, fine) => lerp(h, 6.4 + fine * 0.12, 1 - smoothstep(30, 82, Math.hypot(dx, dz))),
  look: (dx, dz) => ({ earth: 0.85 * (1 - smoothstep(13, 21, Math.hypot(dx, dz))) }),
  forest: (dx, dz) => (Math.hypot(dx, dz) < 38 ? 0 : 1),
  trails: {
    grove_way: [{ x: -90, z: 414 }, { x: -20, z: 486 }, { x: 66, z: 600 }, { x: 156, z: 704 }],
  },
  things: [
    { id: 'grove_fire', type: 'hearth', label: 'Healer’s fire', at: [-7, 5], lift: 0.4 },
    { id: 'grove_post', type: 'post', label: 'Post by the grove', at: [-17, -9], lift: 1.5, solid: 0.18 },
  ],
  plants: [
    ...ring(9, 27, 0.3).map((at) => ({ species: 'copaiba' as const, at })),
    ...ring(14, 21, 0.1).filter(([x, z]) => !(x < 0 && z < -8)).map((at) => ({ species: 'cacao' as const, at })),
  ],
  houses: [{ id: 'grove_house', at: [7, -4], turn: 0.5 }],
};
