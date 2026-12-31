/* A table of sandstone that stands over the forest. Its south face is painted. The way up is from the east. */
import { lerp, smoothstep } from '../../sim/math';
import type { Region } from './types';

const TOP = 34;
const FLAT = 32;

/** Cliffs all round, but for a long slope to the east. */
const fall = (dx: number, dz: number): number => lerp(9, 116, smoothstep(0.72, 0.97, dx / (Math.hypot(dx, dz) || 1)));

export const carvedRock: Region = {
  id: 'carved_rock',
  title: 'Painted Rock',
  place: 'the Painted Rock',
  x: 40,
  z: -620,
  reach: 160,
  found: 62,
  shape(h, dx, dz, rough, fine) {
    const base = lerp(h, 5.4 + rough, 1 - smoothstep(110, 155, Math.hypot(dx, dz)));
    return lerp(base, TOP + rough * 0.8 + fine * 0.3, 1 - smoothstep(FLAT, FLAT + fall(dx, dz), Math.hypot(dx, dz)));
  },
  look(dx, dz) {
    const d = Math.hypot(dx, dz);
    return { rock: 1 - smoothstep(FLAT + Math.min(18, fall(dx, dz)) - 2, FLAT + Math.min(18, fall(dx, dz)) + 5, d) };
  },
  forest: (dx, dz) => (Math.hypot(dx, dz) < 58 || (dx > 0 && Math.abs(dz) < 12) ? 0 : 1),
  trails: {
    north_way: [{ x: -62, z: -165 }, { x: -46, z: -230 }, { x: -20, z: -310 }, { x: 0, z: -400 }, { x: 26, z: -480 }, { x: 36, z: -556 }],
    rock_climb: [{ x: 36, z: -556 }, { x: 120, z: -552 }, { x: 186, z: -590 }, { x: 188, z: -618 }, { x: 60, z: -620 }],
    polar_way: [{ x: 36, z: -556 }, { x: -34, z: -575 }, { x: -44, z: -680 }, { x: 40, z: -800 }, { x: 90, z: -960 }, { x: 120, z: -1150 }, { x: 150, z: -1340 }, { x: 166, z: -1478 }],
  },
  things: [
    { id: 'rock_fire', type: 'hearth', label: 'Lookout fire', at: [6, 4], lift: 0.4 },
    { id: 'rock_post', type: 'post', label: 'Lookout post', at: [22, -5], lift: 1.5, solid: 0.18 },
    { id: 'rock_foot_post', type: 'post', label: 'Post at the foot of the rock', at: [-9, 60], lift: 1.5, solid: 0.18 },
  ],
  boulders: [[14, 48, 2.4], [-22, 46, 3.1], [-30, 41, 1.7], [44, 24, 2.8], [-48, 6, 2.2], [-42, -26, 3.4], [6, -50, 2.6], [-14, 12, 1.2], [15, 16, 0.9], [-18, -14, 1.6]],
};
