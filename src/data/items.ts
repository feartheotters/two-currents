/* ================================================================== */
/*  Things a lover can carry: foraged food and a few trade goods.      */
/* ================================================================== */

/** Things of one kind lie on one tab of the pack. A carrier is something to carry other things in. */
export const ITEM_KINDS = ['food', 'remedy', 'material', 'goods', 'carrier'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** What a cooked dish does besides feeding: it fills a bar, and the bar holds `by` more for this many minutes of play. */
export interface Lift {
  stat: 'health' | 'endurance';
  by: number;
  minutes: number;
}

export interface ItemDefinition {
  id: string;
  name: string;
  kind: ItemKind;
  /** Endurance restored when eaten. 0 means it is not food. */
  food: number;
  /** How much a resident's regard rises when given this. */
  gift: number;
  /** What it is worth in a trade, set by the work and luck it takes to come by. See sim/trading.ts. */
  value: number;
  /** What it becomes over a fire, on a drying rack, or under a pestle. */
  cooksTo?: string;
  driesTo?: string;
  poundsTo?: string;
  /** How many more kinds of thing fit in the pack for each one carried. See sim/pack.ts. */
  room?: number;
  /** What is left in the hand once it is eaten, kept if the pack has room. Eating it is told by the line `toast_ate_<id>`. */
  leaves?: string;
  /** Made from several things over a fire: see data/dishes.ts. */
  lifts?: Lift;
}

export const ITEMS: readonly ItemDefinition[] = [
  { id: 'acai_berries', name: 'Açaí berries', kind: 'food', food: 2, gift: 6, value: 4 },
  { id: 'cacao_pods', name: 'Wild cacao pods', kind: 'food', food: 2, gift: 10, value: 8, leaves: 'cacao_seeds' },
  { id: 'peach_palm_fruit', name: 'Peach-palm fruit', kind: 'food', food: 3, gift: 7, value: 5 },
  { id: 'manioc_root', name: 'Manioc root', kind: 'food', food: 2, gift: 5, value: 4, poundsTo: 'farinha' },
  { id: 'dried_pirarucu', name: 'Dried pirarucu', kind: 'food', food: 3, gift: 9, value: 12 },
  { id: 'copaiba_oil', name: 'Copaíba oil', kind: 'remedy', food: 0, gift: 14, value: 14 },
  { id: 'farinha', name: 'Manioc flour', kind: 'food', food: 3, gift: 8, value: 8 },
  { id: 'firewood', name: 'Firewood', kind: 'material', food: 0, gift: 1, value: 1 },
  { id: 'bait', name: 'Fish scraps for bait', kind: 'material', food: 0, gift: 1, value: 1 },
  { id: 'palm_fibre', name: 'Palm fibre', kind: 'material', food: 0, gift: 2, value: 2 },
  { id: 'clay', name: 'River clay', kind: 'material', food: 0, gift: 1, value: 1 },
  { id: 'unfired_pot', name: 'Unfired pot', kind: 'material', food: 0, gift: 2, value: 3 },
  { id: 'painted_pot', name: 'Painted pot', kind: 'carrier', food: 0, gift: 14, value: 12, room: 3 },
  { id: 'woven_band', name: 'Woven band', kind: 'goods', food: 0, gift: 12, value: 12 },
  { id: 'herbs', name: 'Healing herbs', kind: 'remedy', food: 0, gift: 8, value: 6, poundsTo: 'remedy' },
  { id: 'remedy', name: 'Fever remedy', kind: 'remedy', food: 0, gift: 16, value: 16 },
  { id: 'mussels', name: 'River mussels', kind: 'food', food: 1, gift: 4, value: 3, cooksTo: 'steamed_mussels' },
  { id: 'steamed_mussels', name: 'Steamed mussels', kind: 'food', food: 3, gift: 8, value: 6 },
  { id: 'piaba', name: 'Piaba', kind: 'food', food: 1, gift: 3, value: 3, cooksTo: 'grilled_piaba', driesTo: 'dried_fish' },
  { id: 'tucunare', name: 'Tucunaré', kind: 'food', food: 2, gift: 6, value: 6, cooksTo: 'grilled_tucunare', driesTo: 'dried_fish' },
  { id: 'surubim', name: 'Surubim catfish', kind: 'food', food: 2, gift: 7, value: 7, cooksTo: 'grilled_surubim', driesTo: 'dried_fish' },
  { id: 'pirarucu', name: 'Pirarucu', kind: 'food', food: 2, gift: 10, value: 10, cooksTo: 'grilled_pirarucu', driesTo: 'dried_pirarucu' },
  { id: 'grilled_piaba', name: 'Grilled piaba', kind: 'food', food: 3, gift: 6, value: 5 },
  { id: 'grilled_tucunare', name: 'Grilled tucunaré', kind: 'food', food: 5, gift: 10, value: 8 },
  { id: 'grilled_surubim', name: 'Grilled surubim', kind: 'food', food: 5, gift: 10, value: 9 },
  { id: 'grilled_pirarucu', name: 'Grilled pirarucu', kind: 'food', food: 6, gift: 12, value: 12 },
  { id: 'dried_fish', name: 'Dried fish', kind: 'food', food: 3, gift: 8, value: 8 },
  { id: 'game_meat', name: 'Game meat', kind: 'food', food: 1, gift: 7, value: 7, cooksTo: 'roast_meat' },
  { id: 'roast_meat', name: 'Roast meat', kind: 'food', food: 6, gift: 12, value: 10 },
  { id: 'jaguar_pelt', name: 'Jaguar pelt', kind: 'goods', food: 0, gift: 22, value: 28 },
  { id: 'caiman_hide', name: 'Caiman hide', kind: 'goods', food: 0, gift: 13, value: 14 },
  { id: 'macaw_feather', name: 'Red macaw feather', kind: 'goods', food: 0, gift: 12, value: 16 },
  { id: 'greenstone_bead', name: 'Old greenstone bead', kind: 'goods', food: 0, gift: 20, value: 30 },
  { id: 'aruma_cane', name: 'Arumã cane', kind: 'material', food: 0, gift: 2, value: 2 },
  { id: 'carry_basket', name: 'Carrying basket', kind: 'carrier', food: 0, gift: 12, value: 12, room: 3 },
  // New things go at the end: a save tells what hangs on a drying rack by its place in this list.
  { id: 'fish_broth', name: 'Fish broth with herbs', kind: 'food', food: 3, gift: 13, value: 14, lifts: { stat: 'health', by: 25, minutes: 5 } },
  { id: 'hunters_stew', name: 'Hunter’s stew', kind: 'food', food: 4, gift: 16, value: 20, lifts: { stat: 'health', by: 50, minutes: 8 } },
  { id: 'peach_palm_mash', name: 'Boiled peach-palm mash', kind: 'food', food: 4, gift: 11, value: 12, lifts: { stat: 'endurance', by: 3, minutes: 5 } },
  { id: 'cacao_porridge', name: 'Cacao and manioc porridge', kind: 'food', food: 4, gift: 15, value: 18, lifts: { stat: 'endurance', by: 5, minutes: 8 } },
  { id: 'cacao_seeds', name: 'Cacao seeds', kind: 'material', food: 0, gift: 7, value: 6 },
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
  { id: 'torch', name: 'Resin torch', use: 'Burns from dusk to dawn. Lights your way, keeps jaguars off, and sets small fires in the forest. Firewood makes it new.' },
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

/** Everyone has a torch, whatever else they carry. It is not in the save, so old saves have one too. */
export const toolsCarried = (tools: readonly string[]): string[] => [...tools, 'torch'];
