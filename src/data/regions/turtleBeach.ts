/* A long bar of sand in the clear river, where turtles come up to lay. */
import { lerp, smoothstep } from '../../sim/math';
import { clearwaterAt } from '../rivers';
import type { Region } from './types';

const Z = -700;
const bar = (dx: number, dz: number): number => Math.hypot(dx / 17, dz / 62);

export const turtleBeach: Region = {
  id: 'turtle_beach',
  title: 'Turtle Beach',
  place: 'the turtle beach',
  x: Math.round(clearwaterAt(Z)),
  z: Z,
  reach: 100,
  found: 50,
  shape: (h, dx, dz, _rough, fine) => Math.max(h, lerp(-3.6, 4 + fine * 0.15, 1 - smoothstep(0.35, 1.5, bar(dx, dz)))),
  look: (dx, dz) => ({ pale: 1 - smoothstep(1.2, 1.5, bar(dx, dz)) }),
  forest: (dx, dz) => (bar(dx, dz) < 1.7 ? 0 : 1),
  things: [{ id: 'beach_fire', type: 'hearth', label: 'Turtle hunters’ fire', at: [0, 6], lift: 0.4 }],
};
