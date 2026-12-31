/* An old bend of the river, cut off and deep, where the great fish live. A neck of land leads to the ground inside the bend. */
import { lerp, polylineDistance, smoothstep } from '../../sim/math';
import type { Region } from './types';

const RADIUS = 82;
const NECK = -Math.PI / 4;
/** The way boats come in from the blackwater, in metres from the middle. */
const CHANNEL = [{ x: 4, z: 84 }, { x: -10, z: 150 }, { x: 6, z: 215 }, { x: 0, z: 290 }];

export const deepLake: Region = {
  id: 'deep_lake',
  title: 'Deep Lake',
  place: 'the Deep Lake',
  x: -640,
  z: 60,
  reach: 300,
  found: 104,
  shape(h, dx, dz, rough, fine) {
    const d = Math.hypot(dx, dz);
    const near = 1 - smoothstep(125, 185, d);
    let out = lerp(h, 3.5 + rough * 0.6 + fine * 0.2, near);
    // Inside the bend the ground is high enough to stay dry.
    out = lerp(out, 4.6 + fine * 0.2, 1 - smoothstep(26, 50, d));
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dz, dx) - NECK), Math.cos(Math.atan2(dz, dx) - NECK)));
    const bend = (1 - smoothstep(13, 32, Math.abs(d - RADIUS))) * smoothstep(0.3, 0.62, off);
    out = lerp(out, -6, bend);
    if (dz < 60 || Math.abs(dx) > 40) return out;
    const boat = 1 - smoothstep(4, 15, polylineDistance(dx, dz, CHANNEL));
    return lerp(out, Math.min(out, -0.9), boat);
  },
  forest: (dx, dz) => (Math.hypot(dx, dz) < 20 ? 0 : 1),
  trails: {
    lake_way: [{ x: -560, z: -440 }, { x: -560, z: -380 }, { x: -596, z: -250 }, { x: -604, z: -110 }, { x: -570, z: -12 }, { x: -634, z: 54 }],
  },
  things: [
    { id: 'lake_fire', type: 'hearth', label: 'Fishers’ fire', at: [0, 0], lift: 0.4 },
    { id: 'lake_post', type: 'post', label: 'Post on the neck of land', at: [46, -52], lift: 1.5, solid: 0.18 },
  ],
};
