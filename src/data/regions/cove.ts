/* A round bay in the south bank, with high ground on both sides and a beach at the back: a place to land, and to live. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

export const cove: Region = {
  id: 'cove',
  title: 'Still Cove',
  place: 'the still cove',
  x: -90,
  z: 392,
  reach: 120,
  found: 48,
  shape(h, dx, dz, _rough, fine) {
    const land = smoothstep(-66, -44, dz);
    const heads = Math.max(1 - smoothstep(14, 40, Math.hypot(dx + 62, dz + 26)), 1 - smoothstep(14, 40, Math.hypot(dx - 62, dz + 26))) * land;
    let out = lerp(h, 9 + fine * 0.4, heads);
    out = lerp(out, 4.6 + fine * 0.12, 1 - smoothstep(26, 52, Math.hypot(dx, dz - 24)));
    // Shelves gently from the back of the beach.
    const bay = Math.hypot(dx, dz + 44);
    return lerp(Math.min(out, lerp(-1.4, out, smoothstep(24, 52, bay))), -1.6, 1 - smoothstep(16, 30, bay));
  },
  look: (dx, dz) => ({ pale: (1 - smoothstep(40, 54, Math.hypot(dx, dz + 44))) * smoothstep(-66, -56, dz), earth: 0.7 * (1 - smoothstep(10, 22, Math.hypot(dx, dz - 26))) }),
  forest: (dx, dz) => (Math.hypot(dx, dz - 24) < 26 || Math.hypot(dx, dz + 44) < 48 ? 0 : 1),
  things: [
    { id: 'cove_fire', type: 'hearth', label: 'Fire above the beach', at: [0, 22], lift: 0.4 },
    { id: 'cove_post', type: 'post', label: 'Post above the beach', at: [-12, 14], lift: 1.5, solid: 0.18 },
  ],
  boulders: [[-40, -34, 1.9], [38, -36, 2.3], [45, -28, 1.2]],
};
