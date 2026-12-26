/* ================================================================== */
/*  Things a lover can carry: foraged food and a few trade goods.      */
/* ================================================================== */

export interface ItemDefinition {
  id: string;
  name: string;
  /** Endurance restored when eaten. 0 means it is not food. */
  food: number;
  /** How much a resident's regard rises when given this. */
  gift: number;
}

export const ITEMS: readonly ItemDefinition[] = [
  { id: 'acai_berries', name: 'Açaí berries', food: 2, gift: 6 },
  { id: 'cacao_pods', name: 'Wild cacao pods', food: 1, gift: 10 },
  { id: 'peach_palm_fruit', name: 'Peach-palm fruit', food: 3, gift: 7 },
  { id: 'manioc_root', name: 'Manioc root', food: 2, gift: 5 },
  { id: 'dried_pirarucu', name: 'Dried pirarucu', food: 3, gift: 9 },
  { id: 'copaiba_oil', name: 'Copaíba oil', food: 0, gift: 14 },
];

export function findItem(id: string): ItemDefinition | undefined {
  return ITEMS.find((item) => item.id === id);
}

/** What each lover sets out with. */
export const STARTING_ITEMS: Record<'yara' | 'kaue', string[]> = {
  yara: ['dried_pirarucu'],
  kaue: ['copaiba_oil'],
};
