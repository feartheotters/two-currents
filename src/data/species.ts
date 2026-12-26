/* ================================================================== */
/*  Animals of the two currents. Counts and home ranges are data; the  */
/*  view builds a simple animated model for each.                      */
/* ================================================================== */

import { ISLAND, PORT } from './places';

export interface AnimalDef {
  species: 'boto' | 'macaw' | 'morpho' | 'caiman' | 'otter' | 'howler' | 'jaguar';
  name: string;
  /** Centre of the home range. */
  x: number;
  z: number;
  /** Radius the animal moves within. */
  range: number;
  count: number;
}

export const ANIMALS: readonly AnimalDef[] = [
  { species: 'boto', name: 'Pink river dolphin', x: 150, z: 236, range: 26, count: 2 },
  { species: 'boto', name: 'Pink river dolphin', x: -110, z: 240, range: 22, count: 2 },
  { species: 'macaw', name: 'Scarlet macaw', x: ISLAND.x, z: ISLAND.z, range: 26, count: 8 },
  { species: 'morpho', name: 'Blue morpho', x: 70, z: -100, range: 30, count: 12 },
  { species: 'morpho', name: 'Blue morpho', x: -80, z: -150, range: 24, count: 10 },
  { species: 'caiman', name: 'Black caiman', x: -120, z: 60, range: 30, count: 3 },
  { species: 'caiman', name: 'Black caiman', x: PORT.bayX + 30, z: PORT.bayZ + 24, range: 14, count: 2 },
  { species: 'otter', name: 'Giant otter', x: -125, z: 150, range: 20, count: 3 },
  { species: 'howler', name: 'Howler monkey', x: 30, z: -130, range: 60, count: 5 },
  { species: 'jaguar', name: 'Jaguar', x: 105, z: -40, range: 34, count: 1 },
];
