/* The pack as one slim row of icons along the bottom, for while playing. It slides sideways when there is more than fits. */

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { actions, getGame } from '../app/game';
import { useUi } from '../app/store';
import { findItem, findTool, ITEM_KINDS } from '../data/items';
import { UI } from '../data/ui';
import { stacksOf } from '../sim/pack';
import { flagKey } from '../sim/stats';
import { ItemIcon } from './ItemIcon';
import { aboutItem, ItemActions, toolUse } from './Pack';
import { GHOST } from './styles';

/** Moves shorter than this are a tap, not a swipe. */
const SLOP = 8;
/** Share of its speed the row keeps each millisecond after it is let go. */
const GLIDE = 0.996;

/**
 * Slides the row under a finger or the mouse. The browser's own scrolling stops working when another thumb is
 * already down on the stick, and it never follows a mouse, so this does it for both.
 */
function useSwipe(onTap: (id: string) => void) {
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; id: string | null; startX: number; startLeft: number; lastX: number; lastAt: number; speed: number; moved: boolean } | null>(null);
  const gliding = useRef(0);
  const [more, setMore] = useState({ left: false, right: false });
  const look = (): void => {
    const row = strip.current;
    if (!row) return;
    const next = { left: row.scrollLeft > 2, right: row.scrollLeft + row.clientWidth < row.scrollWidth - 2 };
    setMore((now) => (now.left === next.left && now.right === next.right ? now : next));
  };
  useLayoutEffect(look);
  useEffect(() => {
    window.addEventListener('resize', look);
    return () => {
      window.removeEventListener('resize', look);
      cancelAnimationFrame(gliding.current);
    };
  }, []);
  const glide = (speed: number, at: number): void => {
    gliding.current = requestAnimationFrame((now) => {
      const row = strip.current;
      const passed = Math.min(50, Math.max(0, now - at));
      if (!row || Math.abs(speed) < 0.02) return;
      row.scrollLeft -= speed * passed;
      glide(speed * GLIDE ** passed, now);
    });
  };
  const end = (event: PointerEvent, tapped: boolean): void => {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    drag.current = null;
    if (held.moved) {
      if (event.timeStamp - held.lastAt < 80) glide(held.speed, performance.now());
    } else if (tapped && held.id) onTap(held.id);
  };
  return {
    more,
    row: {
      ref: strip,
      onScroll: look,
      onWheel: (event: { deltaX: number; deltaY: number }) => strip.current?.scrollBy({ left: event.deltaX + event.deltaY }),
      // Keeps the keyboard with the game: a button that was clicked would take the next Space for itself.
      onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0 || drag.current) return;
        cancelAnimationFrame(gliding.current);
        event.currentTarget.setPointerCapture(event.pointerId);
        const id = (event.target as Element).closest<HTMLElement>('[data-thing]')?.dataset.thing ?? null;
        drag.current = { pointer: event.pointerId, id, startX: event.clientX, startLeft: strip.current?.scrollLeft ?? 0, lastX: event.clientX, lastAt: event.timeStamp, speed: 0, moved: false };
      },
      onPointerMove: (event: PointerEvent) => {
        const held = drag.current;
        if (!held || held.pointer !== event.pointerId || !strip.current) return;
        if (Math.abs(event.clientX - held.startX) > SLOP) held.moved = true;
        if (!held.moved) return;
        strip.current.scrollLeft = held.startLeft - (event.clientX - held.startX);
        const passed = event.timeStamp - held.lastAt;
        if (passed > 0) Object.assign(held, { speed: held.speed * 0.4 + ((event.clientX - held.lastX) / passed) * 0.6, lastX: event.clientX, lastAt: event.timeStamp });
      },
      onPointerUp: (event: PointerEvent) => end(event, true),
      onPointerCancel: (event: PointerEvent) => end(event, false),
    },
  };
}

export function IconBar() {
  useUi((ui) => ui.revision);
  const touch = useUi((ui) => ui.touch);
  const [open, setOpen] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const pick = (id: string): void => setOpen((now) => (now === id ? null : id));
  const { more, row } = useSwipe(pick);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event: globalThis.PointerEvent): void => {
      if (!bar.current?.contains(event.target as Node)) setOpen(null);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);

  const state = getGame()?.world.state;
  const charId = state?.playerChar;
  if (!state || !charId) return null;
  const { inventory, tools, stats } = state.characters[charId];
  const stacks = stacksOf(inventory);
  const things = [
    ...ITEM_KINDS.flatMap((kind) => stacks.filter(({ itemId }) => findItem(itemId)?.kind === kind)).map(({ itemId, count }) => ({ id: itemId, name: findItem(itemId)?.name ?? itemId, count, tool: false })),
    ...tools.map((id) => ({ id, name: findTool(id)?.name ?? id, count: id === 'gourd' ? state.flags[flagKey(charId, 'gourd')] ?? 0 : 1, tool: true })),
  ];
  const inHand = state.combat.wielding[charId];
  const chosen = things.find(({ id }) => id === open);
  const item = chosen && !chosen.tool ? findItem(chosen.id) : null;
  const use = chosen?.tool ? toolUse(state, charId, chosen.id) : undefined;
  const fade = `linear-gradient(to right, ${more.left ? 'transparent' : 'black'}, black 1.75rem, black calc(100% - 1.75rem), ${more.right ? 'transparent' : 'black'})`;
  return (
    // Held sideways, a phone has the stick on one side of the bar and the buttons on the other.
    <div ref={bar} className={`absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1.5 ${touch ? 'w-[calc(100vw-1rem)] landscape:w-[44vw]' : 'w-[calc(100vw-1rem)] sm:w-auto sm:max-w-[60vw]'}`} style={{ bottom: 'max(0.4rem, calc(env(safe-area-inset-bottom) - 0.6rem))' }}>
      {chosen && (
        <div role="dialog" aria-label={chosen.name} className="ui w-64 max-w-full rounded-xl border border-earth-line/70 bg-earth p-2 text-parchment shadow-xl">
          <div className="flex items-center gap-2">
            <ItemIcon id={chosen.id} />
            <div className="min-w-0">
              <div className="font-display text-sm leading-tight">{chosen.name}{!chosen.tool && chosen.count > 1 && <span className="font-ui text-xs font-semibold"> × {chosen.count}</span>}</div>
              <div className="font-ui text-[11px] leading-snug text-parchment-dark/80">{item ? aboutItem(item, chosen.count) : findTool(chosen.id)?.use}</div>
            </div>
          </div>
          {item && <ItemActions item={item} count={chosen.count} hurt={stats.health < 100} onUse={() => setOpen(null)} />}
          {use && <button onClick={() => { use.run(); setOpen(null); }} className={`${GHOST} mt-1.5 !px-2.5 !py-2 text-xs`}>{use.label}</button>}
        </div>
      )}
      <div className="ui flex max-w-full items-center rounded-2xl border border-earth-line/70 bg-earth/75 p-1 backdrop-blur-sm">
        <div {...row} role="toolbar" aria-label={UI.pack} className="flex min-w-0 touch-none gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ maskImage: fade, WebkitMaskImage: fade }}>
          {things.map(({ id, name, count, tool }) => {
            const held = inHand === id;
            return (
              <button key={id} data-thing={id} aria-label={count > 1 ? `${name}, ${count}` : name} aria-expanded={open === id} title={touch ? undefined : name} onClick={(event) => event.detail === 0 && pick(id)} className={`relative shrink-0 rounded-lg border ${open === id ? 'border-parchment' : held ? 'border-terracotta-light bg-terracotta/50' : 'border-transparent'}`}>
                <ItemIcon id={id} size="h-11 w-11" />
                {(tool ? count !== 1 || id === 'gourd' : count > 1) && <span aria-hidden className="absolute bottom-0 right-0 rounded bg-earth/85 px-1 font-ui text-[11px] font-semibold leading-tight text-parchment">{count}</span>}
              </button>
            );
          })}
          {things.length === 0 && <span className="flex h-11 items-center px-3 font-ui text-xs text-parchment-dark">{UI.emptyPack}</span>}
        </div>
        <button aria-label={UI.openPack} title={touch ? undefined : UI.openPack} onClick={() => actions.openPanel('pack')} className="ml-1 flex h-11 w-9 shrink-0 items-center justify-center rounded-lg border-l border-earth-line/70 font-ui text-lg text-parchment-dark">⌃</button>
      </div>
    </div>
  );
}
