/* ================================================================== */
/*  Dishes cooked from more than one thing. Eating one fills a bar and */
/*  raises how much it holds for a while: `lifts` on the item in       */
/*  data/items.ts says which bar, by how much and for how long. To add */
/*  a dish: an item there, a row here, a model in view/things.ts, and  */
/*  npm run icons.                                                     */
/* ================================================================== */

export interface DishNeed {
  /** Any of these will do. The one the player can best spare is used. */
  anyOf: readonly string[];
  count: number;
  /** What to call them together, when there are several. */
  name?: string;
}

export interface Dish {
  /** The item it makes. */
  id: string;
  /** What goes in, besides the firewood that all cooking takes. The first is what is seen in the hands. */
  needs: readonly DishNeed[];
}

export const DISHES: readonly Dish[] = [
  { id: 'fish_broth', needs: [{ anyOf: ['piaba', 'tucunare', 'surubim', 'pirarucu'], count: 1, name: 'Any fresh fish' }, { anyOf: ['herbs'], count: 1 }] },
  { id: 'hunters_stew', needs: [{ anyOf: ['game_meat'], count: 1 }, { anyOf: ['manioc_root'], count: 1 }, { anyOf: ['herbs'], count: 1 }] },
  { id: 'peach_palm_mash', needs: [{ anyOf: ['peach_palm_fruit'], count: 2 }] },
  { id: 'cacao_porridge', needs: [{ anyOf: ['cacao_seeds', 'cacao_pods'], count: 1, name: 'Cacao seeds, or a pod' }, { anyOf: ['farinha'], count: 1 }] },
];

export const findDish = (id: string): Dish | undefined => DISHES.find((dish) => dish.id === id);

/** Whether a thing goes into any dish. */
export const goesInDish = (itemId: string): boolean => DISHES.some(({ needs }) => needs.some(({ anyOf }) => anyOf.includes(itemId)));
