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
  /** What it becomes over a fire, on a drying rack, or under a pestle. */
  cooksTo?: string;
  driesTo?: string;
  poundsTo?: string;
}

export const ITEMS: readonly ItemDefinition[] = [
  { id: 'acai_berries', name: 'Açaí berries', food: 2, gift: 6 },
  { id: 'cacao_pods', name: 'Wild cacao pods', food: 1, gift: 10 },
  { id: 'peach_palm_fruit', name: 'Peach-palm fruit', food: 3, gift: 7 },
  { id: 'manioc_root', name: 'Manioc root', food: 2, gift: 5, poundsTo: 'farinha' },
  { id: 'dried_pirarucu', name: 'Dried pirarucu', food: 3, gift: 9 },
  { id: 'copaiba_oil', name: 'Copaíba oil', food: 0, gift: 14 },
  { id: 'farinha', name: 'Manioc flour', food: 3, gift: 8 },
  { id: 'firewood', name: 'Firewood', food: 0, gift: 1 },
  { id: 'bait', name: 'Fish scraps for bait', food: 0, gift: 1 },
  { id: 'palm_fibre', name: 'Palm fibre', food: 0, gift: 2 },
  { id: 'clay', name: 'River clay', food: 0, gift: 1 },
  { id: 'unfired_pot', name: 'Unfired pot', food: 0, gift: 2 },
  { id: 'painted_pot', name: 'Painted pot', food: 0, gift: 14 },
  { id: 'woven_band', name: 'Woven band', food: 0, gift: 12 },
  { id: 'herbs', name: 'Healing herbs', food: 0, gift: 8, poundsTo: 'remedy' },
  { id: 'remedy', name: 'Fever remedy', food: 0, gift: 16 },
  { id: 'mussels', name: 'River mussels', food: 1, gift: 4, cooksTo: 'steamed_mussels' },
  { id: 'steamed_mussels', name: 'Steamed mussels', food: 3, gift: 8 },
  { id: 'piaba', name: 'Piaba', food: 1, gift: 3, cooksTo: 'grilled_piaba', driesTo: 'dried_fish' },
  { id: 'tucunare', name: 'Tucunaré', food: 2, gift: 6, cooksTo: 'grilled_tucunare', driesTo: 'dried_fish' },
  { id: 'surubim', name: 'Surubim catfish', food: 2, gift: 7, cooksTo: 'grilled_surubim', driesTo: 'dried_fish' },
  { id: 'pirarucu', name: 'Pirarucu', food: 2, gift: 10, cooksTo: 'grilled_pirarucu', driesTo: 'dried_pirarucu' },
  { id: 'grilled_piaba', name: 'Grilled piaba', food: 3, gift: 6 },
  { id: 'grilled_tucunare', name: 'Grilled tucunaré', food: 5, gift: 10 },
  { id: 'grilled_surubim', name: 'Grilled surubim', food: 5, gift: 10 },
  { id: 'grilled_pirarucu', name: 'Grilled pirarucu', food: 6, gift: 12 },
  { id: 'dried_fish', name: 'Dried fish', food: 3, gift: 8 },
  { id: 'game_meat', name: 'Game meat', food: 1, gift: 7, cooksTo: 'roast_meat' },
  { id: 'roast_meat', name: 'Roast meat', food: 6, gift: 12 },
  { id: 'jaguar_pelt', name: 'Jaguar pelt', food: 0, gift: 22 },
  { id: 'caiman_hide', name: 'Caiman hide', food: 0, gift: 13 },
  { id: 'macaw_feather', name: 'Red macaw feather', food: 0, gift: 12 },
  { id: 'greenstone_bead', name: 'Old greenstone bead', food: 0, gift: 20 },
];

/** Things kept for good. They take no room in the pack. */
export interface ToolDefinition {
  id: string;
  name: string;
  /** What it is for, in a few words. */
  use: string;
}

export const TOOLS: readonly ToolDefinition[] = [
  { id: 'bark_map', name: 'Bark-cloth map', use: 'Shows the land, the water and where you stand.' },
  { id: 'carry_basket', name: 'Carrying basket', use: 'Four more kinds of thing fit in your pack.' },
  { id: 'bow', name: 'Bow and arrows', use: 'Shoots far and straight. Takes fish from a stake by daylight.' },
  { id: 'club', name: 'Hardwood club', use: 'Quick and wide. Knocks people back.' },
  { id: 'stone_axe', name: 'Stone axe', use: 'Slow, and the hardest blow close to. Bites through hide.' },
  { id: 'spear', name: 'Palm-wood spear', use: 'The longest reach of the hand weapons. Best against animals.' },
  { id: 'spear_thrower', name: 'Spear-thrower and darts', use: 'The heaviest thing that flies. Slow to throw again.' },
  { id: 'blowgun', name: 'Blowgun', use: 'A dart hardly hurts, but its poison slows and goes on working.' },
  { id: 'cast_net', name: 'Cast net', use: 'Net small fish from a fishing stake, two at a time.' },
  { id: 'hand_line', name: 'Hand line', use: 'Fish with bait, day or night. The big ones take it.' },
  { id: 'paddle', name: 'Carved paddle', use: 'A canoe goes a quarter faster.' },
  { id: 'gourd', name: 'Water gourd', use: 'Two drinks to carry. Fill it at any water jar.' },
  { id: 'sleeping_mat', name: 'Sleeping mat', use: 'Rest anywhere dry.' },
];

export function findTool(id: string): ToolDefinition | undefined {
  return TOOLS.find((tool) => tool.id === id);
}

export function findItem(id: string): ItemDefinition | undefined {
  return ITEMS.find((item) => item.id === id);
}

/** What each lover sets out with. */
export const STARTING_ITEMS: Record<'yara' | 'kaue', string[]> = {
  yara: ['dried_pirarucu'],
  kaue: ['copaiba_oil'],
};
