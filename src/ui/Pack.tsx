/* The pack: what is carried, on one tab for each kind of thing, with tools and clothes on tabs of their own. */

import { useState } from 'react';
import { actions } from '../app/game';
import { useUi } from '../app/store';
import { goesInDish } from '../data/dishes';
import { findGarment, garmentsFor } from '../data/garments';
import { findItem, findTool, toolsCarried, type ItemDefinition, type ItemKind } from '../data/items';
import { SKILLS } from '../data/skills';
import { UI } from '../data/ui';
import { USES } from '../data/uses';
import { isWeapon, REMEDIES } from '../data/weapons';
import { packFilled, packLimit, stacksOf, type Stack } from '../sim/pack';
import { isTorchLit } from '../sim/blazes';
import { playerAgent } from '../sim/state';
import { flagKey, maxOf } from '../sim/stats';
import { LAYER_IDS, type CharId, type GameState } from '../sim/types';
import { BareDishes, Dishes, liftText } from './Dishes';
import { ItemIcon } from './ItemIcon';
import { Sheet } from './Sheet';
import { GHOST, LABEL } from './styles';

type Tab = ItemKind | 'tools' | 'attire';
const TABS: ReadonlyArray<{ id: Tab; icon: string }> = [
  { id: 'food', icon: 'acai_berries' },
  { id: 'remedy', icon: 'remedy' },
  { id: 'material', icon: 'palm_fibre' },
  { id: 'goods', icon: 'greenstone_bead' },
  { id: 'carrier', icon: 'carry_basket' },
  { id: 'tools', icon: 'stone_axe' },
  { id: 'attire', icon: 'cotton_kilt' },
];

/** The pack opens where it was last looked at. */
let lastTab: Tab = 'food';

/** A small button on a thing in the pack. */
const SMALL = `${GHOST} !px-2.5 !py-2 text-xs`;
const CARD = 'rounded-lg bg-earth-soft/70';
const NOTE = 'font-ui text-[11px] leading-snug text-parchment-dark/80';

function TabBar({ tab, bare, counts, onPick }: { tab: Tab; bare: boolean; counts: Partial<Record<Tab, number>>; onPick: (tab: Tab) => void }) {
  return (
    <div role="tablist" aria-label={UI.pack} className="grid grid-cols-7 border-b border-earth-line/60 px-1">
      {TABS.map(({ id, icon }) => {
        const count = counts[id] ?? 0;
        const chosen = id === tab;
        return (
          <button key={id} role="tab" aria-selected={chosen} aria-label={count > 0 ? `${UI.packTabs[id]}, ${count}` : UI.packTabs[id]} onClick={() => onPick(id)} className={`relative flex min-h-[56px] min-w-0 flex-col items-center justify-center border-b-2 font-ui ${chosen ? 'border-terracotta-light text-parchment' : `border-transparent ${count > 0 || id === 'attire' ? 'text-parchment-dark' : 'text-parchment-dark/50'}`}`}>
            <span className={count > 0 || id === 'attire' ? '' : 'opacity-40'}><ItemIcon id={icon} size={bare ? 'h-9 w-9' : 'h-7 w-7'} /></span>
            {!bare && <span className="mt-1 text-[10px] leading-none">{UI.packTabs[id]}</span>}
            {count > 0 && <span aria-hidden className="absolute right-0.5 top-0.5 rounded bg-earth/85 px-0.5 text-[10px] font-semibold leading-none text-parchment">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** What a thing is good for, in a few words. */
export function aboutItem(item: ItemDefinition, count: number): string {
  const uses = [item.cooksTo && UI.cooks, item.driesTo && UI.dries, item.poundsTo && UI.pounds, goesInDish(item.id) && UI.inDish].filter(Boolean).join(' · ');
  const spare = item.room ? count - USES.carriersInUse : 0;
  const about = item.room
    ? `${UI.givesRoom.replace('{count}', String(item.room * Math.min(count, USES.carriersInUse)))}${spare > 0 ? ` · ${UI.spare.replace('{count}', String(spare))}` : ''}`
    : item.lifts ? liftText(item) : item.food > 0 ? `${UI.food} +${item.food}` : item.gift >= 6 ? UI.gift : UI.material;
  return uses ? `${about} · ${uses}` : about;
}

/** What can be done with a thing straight from the pack. `onUse` follows a use, but not a drop: more may be dropped. */
export function ItemActions({ item, count, hurt, onUse }: { item: ItemDefinition; count: number; hurt: boolean; onUse?: () => void }) {
  const use = (affordanceId: string): void => {
    actions.useOnSelf(affordanceId, item.id);
    onUse?.();
  };
  return (
    <div className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
      {item.food > 0 && <button onClick={() => use('eat_here')} className={SMALL}>{UI.eat}</button>}
      {hurt && REMEDIES[item.id] && <button onClick={() => use('tend_wounds')} className={SMALL}>{UI.tendWounds}</button>}
      <button onClick={() => actions.drop(item.id, false)} aria-label={`${count > 1 ? UI.dropOne : UI.drop}: ${item.name}`} className={SMALL}>{count > 1 ? UI.dropOne : UI.drop}</button>
      {count > 1 && <button onClick={() => actions.drop(item.id, true)} aria-label={`${UI.dropAll}: ${item.name}`} className={SMALL}>{UI.dropAll}</button>}
    </div>
  );
}

/** One thing by itself: its name, what it is good for, and what can be done with it. Opened by tapping its icon. */
export function ThingCard({ state, charId, id, onUse }: { state: GameState; charId: CharId; id: string; onUse: () => void }) {
  const { inventory, stats } = state.characters[charId];
  const item = findItem(id);
  const count = inventory.filter((held) => held === id).length;
  const uses = item ? [] : toolUses(state, charId, id);
  return (
    <>
      <div className="flex items-center gap-2">
        <ItemIcon id={id} />
        <div className="min-w-0">
          <div className="font-display text-sm leading-tight">{item?.name ?? findTool(id)?.name}{count > 1 && <span className="whitespace-nowrap font-ui text-xs font-semibold"> × {count}</span>}</div>
          <div className={NOTE}>{item ? aboutItem(item, count) : findTool(id)?.use}</div>
        </div>
      </div>
      {item && <ItemActions item={item} count={count} hurt={stats.health < maxOf(state, charId, 'health')} onUse={onUse} />}
      {uses.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{uses.map(({ label, run }) => <button key={label} onClick={() => { run(); onUse(); }} className={SMALL}>{label}</button>)}</div>}
    </>
  );
}

/** A thing as its icon alone. The name is there for screen readers, and for a mouse that rests on it. */
function Tile({ id, name, count = 1, chosen, onPick }: { id: string; name: string; count?: number; chosen: boolean; onPick: () => void }) {
  return (
    <button aria-label={count > 1 ? `${name}, ${count}` : name} aria-pressed={chosen} title={name} onClick={onPick} className={`relative rounded-lg border-2 ${chosen ? 'border-terracotta-light' : 'border-transparent'}`}>
      <ItemIcon id={id} size="h-12 w-12" />
      {count > 1 && <span aria-hidden className="absolute bottom-0 right-0 rounded bg-earth/85 px-1 font-ui text-[11px] font-semibold leading-tight">{count}</span>}
    </button>
  );
}

function ItemCard({ stack: { itemId, count }, hurt }: { stack: Stack; hurt: boolean }) {
  const item = findItem(itemId);
  if (!item) return null;
  return (
    <li className={`${CARD} flex flex-col p-2`}>
      <div className="flex items-start gap-2">
        <ItemIcon id={itemId} />
        <div className="min-w-0">
          <div className="font-display text-sm leading-tight">{item.name}{count > 1 && <span className="whitespace-nowrap font-ui text-xs font-semibold"> × {count}</span>}</div>
          <div className={NOTE}>{aboutItem(item, count)}</div>
        </div>
      </div>
      <ItemActions item={item} count={count} hurt={hurt} />
    </li>
  );
}

/** What this lover knows how to make, and what they still need for it. */
function Craft({ charId, pack }: { charId: CharId; pack: readonly string[] }) {
  const skill = SKILLS[charId];
  const held = (itemId: string): number => pack.filter((id) => id === itemId).length;
  return (
    <section className="mb-3">
      <p className={LABEL}>{UI.yourCraft} · {skill.name}</p>
      <ul className="mt-1 space-y-1.5">
        {skill.steps.map((step) => {
          const ready = step.needs.every(([itemId, count]) => held(itemId) >= count);
          return (
            <li key={step.id} className={`${CARD} flex items-center justify-between gap-2 p-2`}>
              <ItemIcon id={step.makes} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm">{findItem(step.makes)?.name}</div>
                <div className="font-ui text-xs leading-snug">
                  {step.needs.map(([itemId, count], index) => (
                    <span key={itemId} className={held(itemId) >= count ? 'text-parchment' : 'text-parchment-dark/70'}>{index > 0 && ' · '}{findItem(itemId)?.name} {Math.min(held(itemId), count)}/{count}</span>
                  ))}
                </div>
              </div>
              {step.place
                ? <span className={`${NOTE} shrink-0`}>{step.label} {step.place}</span>
                : <button disabled={!ready} onClick={() => actions.useOnSelf(step.id)} className={`${SMALL} shrink-0`}>{step.label}</button>}
            </li>
          );
        })}
      </ul>
      <p className={`${NOTE} mt-1.5`}>{skill.hint}</p>
    </section>
  );
}

/** The craft in icons: what goes in, and what comes out. Tapping what comes out says how it is made. */
function BareCraft({ charId, pack }: { charId: CharId; pack: readonly string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const skill = SKILLS[charId];
  const held = (itemId: string): number => pack.filter((id) => id === itemId).length;
  const step = skill.steps.find(({ id }) => id === open);
  return (
    <section aria-label={`${UI.yourCraft}: ${skill.name}`} className="mb-3 space-y-1.5 border-b border-earth-line/60 pb-3">
      {skill.steps.map(({ id, needs, makes }) => (
        <div key={id} className="flex items-center gap-2">
          {needs.map(([itemId, count]) => (
            <span key={itemId} role="img" aria-label={`${findItem(itemId)?.name}, ${Math.min(held(itemId), count)}/${count}`} title={findItem(itemId)?.name} className={`flex items-center gap-1 font-ui text-xs ${held(itemId) >= count ? '' : 'opacity-60'}`}>
              <ItemIcon id={itemId} size="h-9 w-9" />{Math.min(held(itemId), count)}/{count}
            </span>
          ))}
          <span aria-hidden className="font-ui text-parchment-dark">→</span>
          <Tile id={makes} name={findItem(makes)?.name ?? makes} chosen={open === id} onPick={() => setOpen(open === id ? null : id)} />
        </div>
      ))}
      {step && (
        <div className={`${CARD} p-2`}>
          <div className="font-display text-sm">{findItem(step.makes)?.name}</div>
          <p className={NOTE}>{step.place && `${step.label} ${step.place}. `}{skill.hint}</p>
          {!step.place && <button disabled={!step.needs.every(([itemId, count]) => held(itemId) >= count)} onClick={() => actions.useOnSelf(step.id)} className={`${SMALL} mt-1.5`}>{step.label}</button>}
        </div>
      )}
    </section>
  );
}

/** What can be done with a tool from here, if anything. */
function toolUses(state: GameState, charId: CharId, toolId: string): Array<{ label: string; run: () => void }> {
  if (isWeapon(toolId)) {
    const held = state.combat.wielding[charId] === toolId;
    return [{ label: held ? UI.putAway : UI.hold, run: () => actions.wield(held ? null : toolId) }];
  }
  if (toolId === 'torch') {
    return isTorchLit(state, charId)
      ? [{ label: UI.torchOut, run: () => actions.torch() }, { label: UI.setFireHere, run: () => actions.setFire() }]
      : [{ label: UI.lightTorch, run: () => actions.torch() }];
  }
  const gourd = state.flags[flagKey(charId, 'gourd')] ?? 0;
  if (toolId === 'bark_map') return [{ label: UI.openIt, run: () => actions.openPanel('map') }];
  if (toolId === 'gourd' && gourd > 0) return [{ label: `${UI.drink} (${gourd})`, run: () => actions.useOnSelf('drink_gourd') }];
  if (toolId === 'sleeping_mat') return [{ label: UI.restHere, run: () => actions.useOnSelf('make_camp') }];
  return [];
}

function Tools({ state, charId }: { state: GameState; charId: CharId }) {
  return (
    <>
      <p className={LABEL}>{UI.tools}</p>
      <ul className="mt-1 space-y-1.5">
        {toolsCarried(state.characters[charId].tools).map((toolId) => {
          const tool = findTool(toolId);
          const uses = toolUses(state, charId, toolId);
          return (
            <li key={toolId} className={`${CARD} flex items-center justify-between gap-2 px-2 py-1.5`}>
              <ItemIcon id={toolId} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm">{tool?.name ?? toolId}</div>
                <div className={NOTE}>{tool?.use}</div>
              </div>
              {uses.length > 0 && <div className="flex shrink-0 flex-col gap-1">{uses.map(({ label, run }) => <button key={label} onClick={run} className={`${GHOST} px-2 py-1 text-xs`}>{label}</button>)}</div>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Attire({ state, bare }: { state: GameState; bare: boolean }) {
  const layers = playerAgent(state)?.appearance.layers;
  if (!layers) return null;
  if (bare) {
    return (
      <div className="space-y-1.5">
        {LAYER_IDS.filter((layer) => garmentsFor(layer).length > 0).map((layer) => (
          <div key={layer} role="group" aria-label={UI.layers[layer]} className="flex flex-wrap gap-1.5">
            <button aria-label={UI.nothing} aria-pressed={layers[layer] === null} title={UI.nothing} onClick={() => actions.wear(layer, null)} className={`flex h-[52px] w-[52px] items-center justify-center rounded-lg border-2 bg-earth-soft/70 font-ui text-xl text-parchment-dark ${layers[layer] === null ? 'border-terracotta-light' : 'border-transparent'}`}>∅</button>
            {garmentsFor(layer).map(({ id, label }) => <Tile key={id} id={id} name={label} chosen={layers[layer] === id} onPick={() => actions.wear(layer, id)} />)}
          </div>
        ))}
      </div>
    );
  }
  const chosen = (on: boolean): string => `${GHOST} flex items-center gap-2 !px-2 !py-1 min-h-[44px] ${on ? 'border-terracotta-light' : ''}`;
  return (
    <div className="space-y-2">
      {LAYER_IDS.filter((layer) => garmentsFor(layer).length > 0).map((layer) => (
        <div key={layer}>
          <div className="font-ui text-xs text-parchment-dark">{UI.layers[layer]}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button onClick={() => actions.wear(layer, null)} aria-pressed={layers[layer] === null} className={chosen(layers[layer] === null)}>{UI.nothing}</button>
            {garmentsFor(layer).map((garment) => (
              <button key={garment.id} onClick={() => actions.wear(layer, garment.id)} aria-pressed={layers[layer] === garment.id} className={chosen(layers[layer] === garment.id)}><ItemIcon id={garment.id} size="h-8 w-8" />{findGarment(garment.id)?.label}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Pack({ state }: { state: GameState }) {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [open, setOpen] = useState<string | null>(null);
  const bare = useUi((ui) => ui.packView === 'icons');
  const charId = state.playerChar;
  if (!charId) return null;
  const { inventory: pack, stats } = state.characters[charId];
  const tools = toolsCarried(state.characters[charId].tools);
  const stacks = stacksOf(pack);
  const on = (kind: Tab): Stack[] => stacks.filter(({ itemId }) => findItem(itemId)?.kind === kind);
  const counts: Partial<Record<Tab, number>> = { tools: tools.length };
  for (const { id } of TABS) if (id !== 'tools' && id !== 'attire') counts[id] = on(id).length;
  const shown = on(tab);
  const show = (next: Tab): void => {
    lastTab = next;
    setTab(next);
    setOpen(null);
  };
  const places = UI.places.replace('{filled}', String(packFilled(state, charId))).replace('{limit}', String(packLimit(state, charId)));
  if (bare) {
    const things = tab === 'tools' ? tools.map((id) => ({ id, count: 1 })) : shown.map(({ itemId, count }) => ({ id: itemId, count }));
    const mark = <span role="img" aria-label={places} className="flex items-center gap-2 font-ui text-sm"><ItemIcon id="carry_basket" size="h-7 w-7" />{packFilled(state, charId)}/{packLimit(state, charId)}</span>;
    return (
      <Sheet title={UI.pack} mark={mark} head={<TabBar tab={tab} bare counts={counts} onPick={show} />}>
        <div role="tabpanel" aria-label={UI.packTabs[tab]} className="min-h-[52px]">
          {tab === 'carrier' && <BareCraft charId={charId} pack={pack} />}
          {counts[tab] === 0 && <p className="sr-only">{UI.emptyTabs[tab]}</p>}
          <div className="flex flex-wrap gap-1.5">
            {things.map(({ id, count }) => <Tile key={id} id={id} count={count} name={findItem(id)?.name ?? findTool(id)?.name ?? id} chosen={open === id} onPick={() => setOpen(open === id ? null : id)} />)}
          </div>
          {things.some(({ id }) => id === open) && open && <div className={`${CARD} mt-2 p-2`}><ThingCard state={state} charId={charId} id={open} onUse={() => setOpen(null)} /></div>}
          {tab === 'food' && <BareDishes pack={pack} />}
          {tab === 'attire' && <Attire state={state} bare />}
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={UI.pack} head={<TabBar tab={tab} bare={false} counts={counts} onPick={show} />}>
      <div role="tabpanel" aria-label={UI.packTabs[tab]}>
        {tab !== 'tools' && tab !== 'attire' && <p className="mb-2 font-ui text-xs text-parchment-dark">{places}</p>}
        {tab === 'carrier' && <Craft charId={charId} pack={pack} />}
        {counts[tab] === 0 && <p className="font-ui text-sm text-parchment-dark">{UI.emptyTabs[tab]}</p>}
        <ul className="grid grid-cols-2 gap-1.5">
          {shown.map((stack) => <ItemCard key={stack.itemId} stack={stack} hurt={stats.health < maxOf(state, charId, 'health')} />)}
        </ul>
        {tab === 'food' && <Dishes pack={pack} />}
        {tab === 'carrier' && <p className={`${NOTE} mt-2`}>{UI.roomNote.replace('{base}', String(USES.packBase)).replace('{room}', String(findItem('carry_basket')?.room)).replace('{most}', String(USES.carriersInUse))}</p>}
        {tab === 'tools' && tools.length > 0 && <Tools state={state} charId={charId} />}
        {tab === 'attire' && <Attire state={state} bare={false} />}
      </div>
    </Sheet>
  );
}
