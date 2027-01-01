/* ================================================================== */
/*  Animals of the two currents: how many there are, and where home    */
/*  is. How they look and move is in the view.                         */
/* ================================================================== */

import { ISLAND, PORT } from './places';

export interface AnimalDef {
  species: 'boto' | 'macaw' | 'morpho' | 'caiman' | 'otter' | 'howler' | 'jaguar' | 'tapir' | 'eagle' | 'boa' | 'anaconda' | 'viper' | 'coral';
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
  { species: 'macaw', name: 'Scarlet macaw', x: -150, z: -30, range: 34, count: 2 },
  { species: 'morpho', name: 'Blue morpho', x: 70, z: -100, range: 30, count: 12 },
  { species: 'morpho', name: 'Blue morpho', x: -80, z: -150, range: 24, count: 10 },
  { species: 'caiman', name: 'Black caiman', x: -120, z: 60, range: 30, count: 3 },
  { species: 'caiman', name: 'Black caiman', x: PORT.bayX + 30, z: PORT.bayZ + 24, range: 14, count: 2 },
  { species: 'otter', name: 'Giant otter', x: -146, z: 226, range: 13, count: 3 },
  { species: 'howler', name: 'Howler monkey', x: 0, z: -136, range: 34, count: 5 },
  { species: 'jaguar', name: 'Jaguar', x: 105, z: -40, range: 34, count: 1 },
];

/** Animals beyond the first valley. Kept apart, because an animal goes by its number among its kind and these come last. */
export const WILD_ANIMALS: readonly AnimalDef[] = [
  { species: 'boto', name: 'Pink river dolphin', x: -698, z: 118, range: 12, count: 2 },
  { species: 'otter', name: 'Giant otter', x: -90, z: 330, range: 13, count: 3 },
  { species: 'caiman', name: 'Black caiman', x: -640, z: 60, range: 34, count: 2 },
  { species: 'macaw', name: 'Scarlet macaw', x: 40, z: -620, range: 40, count: 6 },
  { species: 'howler', name: 'Howler monkey', x: 640, z: -210, range: 34, count: 4 },
  { species: 'morpho', name: 'Blue morpho', x: 170, z: 760, range: 26, count: 8 },
  { species: 'jaguar', name: 'Jaguar', x: -505, z: -425, range: 34, count: 1 },
  { species: 'jaguar', name: 'Jaguar', x: 590, z: -95, range: 34, count: 1 },
  /* The ones to ride (data/steeds.ts). The first two eagles stand near the two towns, each with a tapir and tall trees close by. */
  { species: 'tapir', name: 'Tapir', x: -32, z: -176, range: 5, count: 1 },
  { species: 'tapir', name: 'Tapir', x: -223, z: 164, range: 5, count: 1 },
  { species: 'tapir', name: 'Tapir', x: 90, z: -9, range: 5, count: 1 },
  { species: 'tapir', name: 'Tapir', x: 148, z: 699, range: 5, count: 1 },
  { species: 'tapir', name: 'Tapir', x: 589, z: -97, range: 5, count: 1 },
  { species: 'eagle', name: 'Giant harpy eagle', x: -66, z: -193, range: 0, count: 1 },
  { species: 'eagle', name: 'Giant harpy eagle', x: -204, z: 150, range: 0, count: 1 },
  { species: 'eagle', name: 'Giant harpy eagle', x: 622, z: -130, range: 0, count: 1 },
  /* Snakes (data/snakes.ts). A boa keeps to one bough, and this is the ground under the bend of it. */
  { species: 'boa', name: 'Boa constrictor', x: 69.6, z: -102.2, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: 113.7, z: 11.3, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -144, z: 34, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -32.2, z: -156.7, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -600.8, z: -186.3, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -155.7, z: -328.9, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -6, z: 498, range: 0, count: 1 },
  { species: 'boa', name: 'Boa constrictor', x: -263.7, z: 542, range: 0, count: 1 },
  { species: 'anaconda', name: 'Green anaconda', x: -104, z: 86, range: 13, count: 1 },
  { species: 'anaconda', name: 'Green anaconda', x: 60, z: 232, range: 20, count: 1 },
  { species: 'anaconda', name: 'Green anaconda', x: -64, z: 322, range: 16, count: 1 },
  { species: 'anaconda', name: 'Green anaconda', x: -714, z: 24, range: 12, count: 1 },
  { species: 'anaconda', name: 'Mother of the River', x: -640, z: 142, range: 15, count: 1 },
  { species: 'viper', name: 'Lancehead', x: 23, z: -132.5, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: 127, z: 32.5, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: -56, z: -169, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: 63, z: 132, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: -607, z: -143, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: -300, z: -380, range: 4, count: 1 },
  { species: 'viper', name: 'Lancehead', x: 45.5, z: 581, range: 4, count: 1 },
  { species: 'coral', name: 'Coral snake', x: 40.5, z: -122.5, range: 3, count: 1 },
  { species: 'coral', name: 'Coral snake', x: 133.5, z: 93, range: 3, count: 1 },
  { species: 'coral', name: 'Coral snake', x: -23, z: -144, range: 3, count: 1 },
  { species: 'coral', name: 'Coral snake', x: -588, z: -260.5, range: 3, count: 1 },
  { species: 'coral', name: 'Coral snake', x: -35.5, z: 477, range: 3, count: 1 },
];

/** Tame macaws that live in the towns, on the roof of a house. `along` is where on the ridge, -1 to 1. */
export const ROOF_MACAWS: ReadonlyArray<{ building: string; along: number; turn: number }> = [
  { building: 'maloca_2', along: 0.7, turn: 0.5 },
  { building: 'maloca_2', along: 0.52, turn: -0.4 },
  { building: 'maloca_0', along: -0.6, turn: 0.2 },
  { building: 'stilt_1', along: 0.8, turn: 0.3 },
  { building: 'stilt_3', along: -0.75, turn: -0.5 },
];

/** Where a caiman hauls out to lie in the sun: it takes the lowest dry ground near here, and swims when that floods. */
export const BASKING: ReadonlyArray<{ x: number; z: number }> = [
  { x: -112, z: 200 },
  { x: -196, z: 196 },
];
