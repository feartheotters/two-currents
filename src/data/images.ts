/* ================================================================== */
/*  Image manifest. Every picture in the UI is a slot listed here.     */
/*  Portraits are 3:4 and scene art is 16:9. The file for a slot is    */
/*  src/assets/slots/<id>.svg; `npm run placeholders` writes a         */
/*  labelled placeholder for each. Real art replaces a file of the     */
/*  same name and nothing else changes.                                */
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

const PORTRAITS: ImageSlotDefinition[] = [
  { id: 'portrait_yara', ratio: '3:4', alt: 'Yara, river-scout of Igapó-Açu' },
  { id: 'portrait_kaue', ratio: '3:4', alt: 'Kauê, potter and archer of Itá-Mirim' },
  { id: 'portrait_resident', ratio: '3:4', alt: 'A resident of the two towns' },
];

const SCENE_ART: ImageSlotDefinition[] = [
  { id: 'scene_title', ratio: '16:9', alt: 'Two currents, clear and black, meeting below a giant kapok tree' },
  { id: 'scene_causeway', ratio: '16:9', alt: 'A raised causeway vanishing under floodwater between two towns' },
  { id: 'scene_island', ratio: '16:9', alt: 'The Great Samaúma rising over an island at the confluence' },
  { id: 'scene_sign', ratio: '16:9', alt: 'A hand reaching toward a sign tied to a post' },
  { id: 'scene_ending_a', ratio: '16:9', alt: 'Two halves of a greenstone frog joined in two hands at dawn' },
  { id: 'scene_ending_b', ratio: '16:9', alt: 'One canoe with two paddlers heading upriver in the rain' },
  { id: 'scene_ending_c', ratio: '16:9', alt: 'A cold camp and half a greenstone frog on a buttress root' },
];

export const IMAGE_SLOTS: readonly ImageSlotDefinition[] = [...PORTRAITS, ...SCENE_ART];

export function getSlot(id: string): ImageSlotDefinition | undefined {
  return IMAGE_SLOTS.find((slot) => slot.id === id);
}
