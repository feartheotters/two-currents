/* Bare pale ground where salt has been made from ash for a very long time. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

const PANS = [[-14, -9, 7], [4, -16, 6], [17, -2, 8], [6, 14, 6], [-12, 13, 7]] as const;
const pan = (dx: number, dz: number): number => Math.max(...PANS.map(([x, z, r]) => 1 - smoothstep(r - 2.2, r, Math.hypot(dx - x, dz - z))));

export const saltPans: Region = {
  id: 'salt_pans',
  title: 'Salt Pans',
  place: 'the salt pans',
  x: -420,
  z: 640,
  reach: 90,
  found: 40,
  shape: (h, dx, dz, _rough, fine) => lerp(h, 5 + fine * 0.1, 1 - smoothstep(34, 84, Math.hypot(dx, dz))) - pan(dx, dz) * 0.45,
  look: (dx, dz) => ({ earth: 1 - smoothstep(26, 44, Math.hypot(dx, dz)), pale: Math.max(pan(dx, dz), 0.45 * (1 - smoothstep(18, 40, Math.hypot(dx, dz)))) }),
  forest: (dx, dz) => (Math.hypot(dx, dz) < 38 ? 0 : 1),
  trails: {
    salt_way: [{ x: -90, z: 414 }, { x: -170, z: 474 }, { x: -280, z: 560 }, { x: -396, z: 632 }],
    far_way: [{ x: -442, z: 646 }, { x: -620, z: 690 }, { x: -850, z: 640 }, { x: -1100, z: 655 }, { x: -1320, z: 628 }, { x: -1462, z: 634 }],
  },
  things: [
    { id: 'salt_fire', type: 'hearth', label: 'Ash fire', at: [-3, 1], lift: 0.4 },
    { id: 'salt_post', type: 'post', label: 'Post by the pans', at: [26, -14], lift: 1.5, solid: 0.18 },
  ],
};
