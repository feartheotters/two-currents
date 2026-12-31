/* Three great mounds raised by hand above the flood, and a plaza between them. One longhouse still stands. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

const MOUNDS = [[0, 0, 46, 9.5, 26], [-74, 34, 12, 12.5, 24], [66, -44, 14, 13, 26]] as const;

export const oldMounds: Region = {
  id: 'old_mounds',
  title: 'Old Mounds',
  place: 'the old mounds',
  x: 640,
  z: -150,
  reach: 170,
  found: 70,
  shape(h, dx, dz, _rough, fine) {
    let out = lerp(h, 3.4 + fine * 0.2, 1 - smoothstep(120, 166, Math.hypot(dx, dz)));
    for (const [x, z, flat, height, fall] of MOUNDS) out = lerp(out, Math.max(out, height + fine * 0.15), 1 - smoothstep(flat, flat + fall, Math.hypot(dx - x, dz - z)));
    return out;
  },
  look: (dx, dz) => ({ earth: 1 - smoothstep(17, 26, Math.hypot(dx, dz)) }),
  forest: (dx, dz) => (Math.hypot(dx, dz) < 62 ? 0 : 0.8),
  trails: {
    mound_way: [{ x: -634, z: 54 }, { x: -570, z: -12 }, { x: -610, z: -60 }, { x: -740, z: -76 }, { x: -920, z: -60 }, { x: -1120, z: -120 }, { x: -1360, z: -166 }, { x: -1540, z: -152 }],
  },
  things: [
    { id: 'mounds_fire', type: 'hearth', label: 'Old plaza fire', at: [0, 0], lift: 0.4 },
    { id: 'mounds_post', type: 'post', label: 'Plaza post', at: [9, 11], lift: 1.5, solid: 0.18 },
    { id: 'mounds_high_post', type: 'post', label: 'Post on the high mound', at: [66, -44], lift: 1.5, solid: 0.18 },
  ],
  plants: Array.from({ length: 22 }, (_, i) => {
    const [turn, out] = [i * 2.39996, 36 + ((i * 7) % 9)];
    return { species: i % 3 ? ('peach_palm' as const) : ('cacao' as const), at: [Math.cos(turn) * out, Math.sin(turn) * out] as const };
  }).filter(({ at: [x, z] }) => !(x > 20 && Math.abs(z) < 12)),
  houses: [{ id: 'mounds_house', at: [-15, -17], turn: -0.85 }],
};
