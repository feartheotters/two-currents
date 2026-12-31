/* Strengthening dishes, on the food tab of the pack: what each does, and what goes into it. */

import { useState } from 'react';
import { DISHES, type Dish, type DishNeed } from '../data/dishes';
import { findItem, type ItemDefinition } from '../data/items';
import { UI } from '../data/ui';
import { ItemIcon } from './ItemIcon';
import { LABEL } from './styles';

const NOTE = 'font-ui text-[11px] leading-snug text-parchment-dark/80';
/** Every fire takes one. */
const WOOD: DishNeed = { anyOf: ['firewood'], count: 1 };

/** What a dish does to its bar, in a few words. */
export function liftText({ lifts }: ItemDefinition): string {
  return lifts ? UI.lifts[lifts.stat].replace('{by}', String(lifts.by)).replace('{minutes}', String(lifts.minutes)) : '';
}

/** What goes in, with what to call it, what to show for it and how much of it is carried. */
function partsOf(dish: Dish, pack: readonly string[]) {
  return [...dish.needs, WOOD].map(({ anyOf, count, name }) => {
    const held = pack.filter((id) => anyOf.includes(id));
    return { count, held: Math.min(held.length, count), icon: held[0] ?? anyOf[0], name: name ?? findItem(anyOf[0])?.name ?? '' };
  });
}

function Needs({ dish, pack }: { dish: Dish; pack: readonly string[] }) {
  return (
    <div className="font-ui text-xs leading-snug">
      {partsOf(dish, pack).map(({ name, held, count }, index) => (
        <span key={name} className={held >= count ? 'text-parchment' : 'text-parchment-dark/70'}>{index > 0 && ' · '}{name} {held}/{count}</span>
      ))}
    </div>
  );
}

export function Dishes({ pack }: { pack: readonly string[] }) {
  return (
    <section className="mt-4">
      <p className={LABEL}>{UI.dishes}</p>
      <p className={`${NOTE} mt-1`}>{UI.dishesHint}</p>
      <ul className="mt-1.5 space-y-1.5">
        {DISHES.map((dish) => {
          const item = findItem(dish.id);
          return item && (
            <li key={dish.id} className="flex items-center gap-2 rounded-lg bg-earth-soft/70 p-2">
              <ItemIcon id={dish.id} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm leading-tight">{item.name}</div>
                <div className={NOTE}>{liftText(item)}</div>
                <Needs dish={dish} pack={pack} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The same in icons: what goes in, and what comes out. Tapping what comes out says what it is. */
export function BareDishes({ pack }: { pack: readonly string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-label={UI.dishes} className="mt-3 space-y-1.5 border-t border-earth-line/60 pt-3">
      {DISHES.map((dish) => {
        const item = findItem(dish.id);
        return item && (
          <div key={dish.id}>
            <div className="flex items-center gap-1.5">
              {partsOf(dish, pack).map(({ name, icon, held, count }) => (
                <span key={name} role="img" aria-label={`${name}, ${held}/${count}`} title={name} className={`flex items-center gap-0.5 font-ui text-xs ${held >= count ? '' : 'opacity-60'}`}><ItemIcon id={icon} size="h-8 w-8" />{held}/{count}</span>
              ))}
              <span aria-hidden className="font-ui text-parchment-dark">→</span>
              <button aria-label={`${item.name}. ${liftText(item)}`} aria-expanded={open === dish.id} title={item.name} onClick={() => setOpen(open === dish.id ? null : dish.id)} className={`flex shrink-0 items-center gap-1 rounded-lg border-2 pr-1.5 ${open === dish.id ? 'border-terracotta-light' : 'border-transparent'}`}>
                <ItemIcon id={dish.id} size="h-11 w-11" />
                <span aria-hidden className={`font-ui text-base ${item.lifts?.stat === 'health' ? 'text-terracotta-light' : 'text-jade'}`}>{item.lifts?.stat === 'health' ? '✚' : '⚡'}</span>
              </button>
            </div>
            {open === dish.id && (
              <div className="mt-1 rounded-lg bg-earth-soft/70 p-2">
                <div className="font-display text-sm">{item.name}</div>
                <div className={NOTE}>{liftText(item)}</div>
                <Needs dish={dish} pack={pack} />
                <p className={`${NOTE} mt-1`}>{UI.dishesHint}</p>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
