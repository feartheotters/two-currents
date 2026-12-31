/* ================================================================== */
/*  Image manifest. Every picture in the UI is a slot listed here.     */
/*  Portraits are 3:4 and scene art is 16:9. The file for a slot is    */
/*  src/assets/slots/<id>.webp, a still from the game itself, taken    */
/*  with scripts/stills.ts.                                            */
/* ================================================================== */

export type Ratio = '3:4' | '16:9';

export interface ImageSlotDefinition {
  id: string;
  ratio: Ratio;
  alt: string;
}

export function portraitSlotId(personId: string): string {
  return `portrait_${personId}`;
}

export const IMAGE_SLOTS: readonly ImageSlotDefinition[] = [
  { id: 'portrait_yara', ratio: '3:4', alt: 'Yara, river-scout of Igapó-Açu' },
  { id: 'portrait_kaue', ratio: '3:4', alt: 'Kauê, potter and archer of Itá-Mirim' },
  { id: 'scene_island', ratio: '16:9', alt: 'The Great Samaúma rising over its island at the confluence' },
  { id: 'scene_ending_a', ratio: '16:9', alt: 'Yara and Kauê hand in hand under the Great Samaúma at dawn, each with half of the greenstone frog' },
  { id: 'scene_ending_b', ratio: '16:9', alt: 'Yara and Kauê in one canoe, heading upriver in the rain' },
  { id: 'scene_ending_c', ratio: '16:9', alt: 'Half of the greenstone frog, left on a buttress root' },
];

export function getSlot(id: string): ImageSlotDefinition | undefined {
  return IMAGE_SLOTS.find((slot) => slot.id === id);
}
