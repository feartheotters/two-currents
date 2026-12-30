/* The pack: what is carried, on one tab for each kind of thing, with tools and clothes on tabs of their own. */

import { useState } from 'react';
import { actions } from '../app/game';
import { findGarment, garmentsFor } from '../data/garments';
import { findItem, findTool, type ItemKind } from '../data/items';
import { SKILLS } from '../data/skills';
import { UI } from '../data/ui';
import { USES } from '../data/uses';
import { isWeapon, REMEDIES } from '../data/weapons';
import { packFilled, packLimit, stacksOf, type Stack } from '../sim/pack';
import { playerAgent } from '../sim/state';
import { flagKey } from '../sim/stats';
import { LAYER_IDS, type CharId, type GameState } from '../sim/types';
import { Sheet } from './Sheet';
import { GHOST, LABEL } from './styles';

type Tab = ItemKind | 'tools' | 'attire';
const TABS: ReadonlyArray<{ id: Tab; glyph: string }> = [
  { id: 'food', glyph: '◉' },
  { id: 'remedy', glyph: '✚' },
  { id: 'material', glyph: '≋' },
  { id: 'goods', glyph: '◆' },
  { id: 'carrier', glyph: '∪' },
  { id: 'tools', glyph: '⚒' },
  { id: 'attire', glyph: '⌓' },
];

/** The pack opens where it was last looked at. */
let lastTab: Tab = 'food';

/** A small button on a thing in the pack. */
const SMALL = `${GHOST} !px-2.5 !py-2 text-xs`;
const CARD = 'rounded-lg bg-earth-soft/70';
const NOTE = 'font-ui text-[11px] leading-snug text-parchment-dark/80';

function TabBar({ tab, counts, onPick }: { tab: Tab; counts: Partial<Record<Tab, number>>; onPick: (tab: Tab) => void }) {
  return (
    <div role="tablist" aria-label={UI.pack} className="grid grid-cols-7 border-b border-earth-line/60 px-1">
      {TABS.map(({ id, glyph }) => {
        const count = counts[id] ?? 0;
        const chosen = id === tab;
        return (
          <button key={id} role="tab" aria-selected={chosen} aria-label={count > 0 ? `${UI.packTabs[id]}, ${count}` : UI.packTabs[id]} onClick={() => onPick(id)} className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center border-b-2 font-ui ${chosen ? 'border-terracotta-light text-parchment' : `border-transparent ${count > 0 || id === 'attire' ? 'text-parchment-dark' : 'text-parchment-dark/50'}`}`}>
            <span aria-hidden className="text-base leading-none">{glyph}</span>
            <span className="mt-1 text-[10px] leading-none">{UI.packTabs[id]}</span>
            {count > 0 && <span aria-hidden className="absolute right-0.5 top-1 text-[10px] font-semibold leading-none text-parchment">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

function ItemCard({ stack: { itemId, count }, hurt }: { stack: Stack; hurt: boolean }) {
  const item = findItem(itemId);
  if (!item) return null;
  const uses = [item.cooksTo && UI.cooks, item.driesTo && UI.dries, item.poundsTo && UI.pounds].filter(Boolean).join(' · ');
  const spare = item.room ? count - USES.carriersInUse : 0;
  const about = item.room
    ? `${UI.givesRoom.replace('{count}', String(item.room * Math.min(count, USES.carriersInUse)))}${spare > 0 ? ` · ${UI.spare.replace('{count}', String(spare))}` : ''}`
    : item.food > 0 ? `${UI.food} +${item.food}` : item.gift >= 6 ? UI.gift : UI.material;
  return (
    <li className={`${CARD} flex flex-col p-2`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-display text-sm">{item.name}</span>
        {count > 1 && <span className="shrink-0 font-ui text-xs font-semibold text-parchment">× {count}</span>}
      </div>
      <div className={NOTE}>{about}{uses && ` · ${uses}`}</div>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
        {item.food > 0 && <button onClick={() => actions.useOnSelf('eat_here', item.id)} className={SMALL}>{UI.eat}</button>}
        {hurt && REMEDIES[itemId] && <button onClick={() => actions.useOnSelf('tend_wounds', itemId)} className={SMALL}>{UI.tendWounds}</button>}
        <button onClick={() => actions.drop(itemId, false)} aria-label={`${count > 1 ? UI.dropOne : UI.drop}: ${item.name}`} className={SMALL}>{count > 1 ? UI.dropOne : UI.drop}</button>
        {count > 1 && <button onClick={() => actions.drop(itemId, true)} aria-label={`${UI.dropAll}: ${item.name}`} className={SMALL}>{UI.dropAll}</button>}
      </div>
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
              <div className="min-w-0">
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

function Tools({ state, charId }: { state: GameState; charId: CharId }) {
  const gourd = state.flags[flagKey(charId, 'gourd')] ?? 0;
  const inHand = state.combat.wielding[charId];
  /** What can be done with a tool from here, if anything. */
  const toolUse: Record<string, { label: string; run: () => void } | undefined> = {
    bark_map: { label: UI.openIt, run: () => actions.openPanel('map') },
    gourd: gourd > 0 ? { label: `${UI.drink} (${gourd})`, run: () => actions.useOnSelf('drink_gourd') } : undefined,
    sleeping_mat: { label: UI.restHere, run: () => actions.useOnSelf('make_camp') },
  };
  return (
    <>
      <p className={LABEL}>{UI.tools}</p>
      <ul className="mt-1 space-y-1.5">
        {state.characters[charId].tools.map((toolId) => {
          const tool = findTool(toolId);
          const use = isWeapon(toolId) ? { label: inHand === toolId ? UI.putAway : UI.hold, run: () => actions.wield(inHand === toolId ? null : toolId) } : toolUse[toolId];
          return (
            <li key={toolId} className={`${CARD} flex items-center justify-between gap-2 px-2 py-1.5`}>
              <div>
                <div className="font-display text-sm">{tool?.name ?? toolId}</div>
                <div className={NOTE}>{tool?.use}</div>
              </div>
              {use && <button onClick={use.run} className={`${GHOST} shrink-0 px-2 py-1 text-xs`}>{use.label}</button>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Attire({ state }: { state: GameState }) {
  const layers = playerAgent(state)?.appearance.layers;
  if (!layers) return null;
  const chosen = (on: boolean): string => `${GHOST} ${on ? 'border-terracotta-light' : ''}`;
  return (
    <div className="space-y-2">
      {LAYER_IDS.filter((layer) => garmentsFor(layer).length > 0).map((layer) => (
        <div key={layer}>
          <div className="font-ui text-xs text-parchment-dark">{UI.layers[layer]}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button onClick={() => actions.wear(layer, null)} aria-pressed={layers[layer] === null} className={chosen(layers[layer] === null)}>{UI.nothing}</button>
            {garmentsFor(layer).map((garment) => (
              <button key={garment.id} onClick={() => actions.wear(layer, garment.id)} aria-pressed={layers[layer] === garment.id} className={chosen(layers[layer] === garment.id)}>{findGarment(garment.id)?.label}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Pack({ state }: { state: GameState }) {
  const [tab, setTab] = useState<Tab>(lastTab);
  const charId = state.playerChar;
  if (!charId) return null;
  const { inventory: pack, tools, stats } = state.characters[charId];
  const stacks = stacksOf(pack);
  const on = (kind: Tab): Stack[] => stacks.filter(({ itemId }) => findItem(itemId)?.kind === kind);
  const counts: Partial<Record<Tab, number>> = { tools: tools.length };
  for (const { id } of TABS) if (id !== 'tools' && id !== 'attire') counts[id] = on(id).length;
  const shown = on(tab);
  const show = (next: Tab): void => {
    lastTab = next;
    setTab(next);
  };
  return (
    <Sheet title={UI.pack} head={<TabBar tab={tab} counts={counts} onPick={show} />}>
      <div role="tabpanel" aria-label={UI.packTabs[tab]}>
        {tab !== 'tools' && tab !== 'attire' && <p className="mb-2 font-ui text-xs text-parchment-dark">{UI.places.replace('{filled}', String(packFilled(state, charId))).replace('{limit}', String(packLimit(state, charId)))}</p>}
        {tab === 'carrier' && <Craft charId={charId} pack={pack} />}
        {counts[tab] === 0 && <p className="font-ui text-sm text-parchment-dark">{UI.emptyTabs[tab]}</p>}
        <ul className="grid grid-cols-2 gap-1.5">
          {shown.map((stack) => <ItemCard key={stack.itemId} stack={stack} hurt={stats.health < 100} />)}
        </ul>
        {tab === 'carrier' && <p className={`${NOTE} mt-2`}>{UI.roomNote.replace('{base}', String(USES.packBase)).replace('{room}', String(findItem('carry_basket')?.room)).replace('{most}', String(USES.carriersInUse))}</p>}
        {tab === 'tools' && tools.length > 0 && <Tools state={state} charId={charId} />}
        {tab === 'attire' && <Attire state={state} />}
      </div>
    </Sheet>
  );
}
