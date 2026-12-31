/* White sand with thin low forest, round a still black pool. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

export const whiteSands: Region = {
  id: 'white_sands',
  title: 'White Sands',
  place: 'the white sands',
  x: 680,
  z: 640,
  reach: 190,
  found: 92,
  shape(h, dx, dz, rough, fine) {
    const d = Math.hypot(dx, dz);
    const sand = lerp(h, 4.4 + rough * 0.7 + fine * 0.1, 1 - smoothstep(120, 188, d));
    const edge = 34 + 7 * Math.sin(Math.atan2(dz, dx) * 3 + 0.6);
    return lerp(sand, -2.2, 1 - smoothstep(edge - 14, edge + 22, d));
  },
  look: (dx, dz) => ({ pale: 0.95 * (1 - smoothstep(118, 158, Math.hypot(dx, dz) + 9 * Math.sin(dx * 0.11) * Math.cos(dz * 0.09))) }),
  forest: (dx, dz) => lerp(0, 1, smoothstep(64, 170, Math.hypot(dx, dz))) * (Math.hypot(dx, dz) < 130 ? 0.45 : 1),
  things: [
    { id: 'sands_fire', type: 'hearth', label: 'Fire on the sand', at: [62, 6], lift: 0.4 },
    { id: 'sands_post', type: 'post', label: 'Post by the pool', at: [70, -4], lift: 1.5, solid: 0.18 },
  ],
};
