/* Ditches and banks dug long ago, a square with a ring inside it, on open ground. Modelled on the earthworks of Acre. */
import { smoothstep } from '../../sim/math';
import type { Region } from './types';

const SQUARE = 62;
const RING = 34;

/** Down in the ditch, up on the bank outside it. `off` is metres outward from the line. */
const cut = (off: number): number => -2.3 * (1 - smoothstep(1.6, 5.4, Math.abs(off))) + 0.9 * (1 - smoothstep(1.2, 4.6, Math.abs(off - 7.5)));

export const earthworks: Region = {
  id: 'earthworks',
  title: 'Old Earthworks',
  place: 'the old earthworks',
  x: -560,
  z: -480,
  reach: 130,
  found: 74,
  shape(h, dx, dz, rough, fine) {
    const d = Math.hypot(dx, dz);
    const level = 7.2 + rough * 0.4 + fine * 0.15;
    const open = 1 - smoothstep(88, 128, d);
    // Ways in from the east and the south, and from one to the other inside.
    const gate = Math.max(dx > 0 ? 1 - smoothstep(4, 7, Math.abs(dz)) : 0, dz > 0 ? 1 - smoothstep(4, 7, Math.abs(dx)) : 0);
    const dug = (cut(Math.max(Math.abs(dx), Math.abs(dz)) - SQUARE) + cut(d - RING)) * (1 - gate);
    return h + (level - h) * open + dug * open;
  },
  look: (dx, dz) => {
    const line = Math.min(Math.abs(Math.max(Math.abs(dx), Math.abs(dz)) - SQUARE - 3), Math.abs(Math.hypot(dx, dz) - RING - 3));
    return { earth: 0.75 * (1 - smoothstep(3, 9, line)) };
  },
  forest: (dx, dz) => smoothstep(84, 104, Math.max(Math.abs(dx), Math.abs(dz))),
  trails: {
    west_way: [{ x: -20, z: -310 }, { x: -160, z: -332 }, { x: -330, z: -384 }, { x: -450, z: -470 }, { x: -520, z: -480 }],
  },
  things: [
    { id: 'earthworks_fire', type: 'hearth', label: 'Fire in the ring', at: [0, 0], lift: 0.4 },
    { id: 'earthworks_post', type: 'post', label: 'Post by the east way in', at: [72, -8], lift: 1.5, solid: 0.18 },
    { id: 'earthworks_post_south', type: 'post', label: 'Post by the south way in', at: [-8, 72], lift: 1.5, solid: 0.18 },
  ],
  plants: [[-24, 9], [18, -21], [-12, -26], [47, 30], [-46, -40], [-50, 34]].map(([x, z]) => ({ species: 'peach_palm' as const, at: [x, z] as const })),
};
