/* The trade sheet: what to give on the left, what to get on the right. Only what makes a fair trade can be picked. */

import { useState } from 'react';
import { actions, getGame } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import { adjust, canAdd, countOf, judge, offers, wares, worthOf, type Deal, type Lot, type Side, type Verdict } from '../sim/trading';
import { ItemIcon } from './ItemIcon';
import { BUTTON, GHOST, HEADING, LABEL, PANEL } from './styles';

const VERDICTS: Record<Verdict, string> = { fair: UI.dealFair, short: UI.dealShort, over: UI.dealOver, full: UI.dealFull, gone: UI.dealShort };

function Goods({ side, toThem, lots, deal, onPick }: { side: Side; toThem: boolean; lots: Record<Side, Lot[]>; deal: Deal; onPick: (deal: Deal) => void }) {
  const change = (itemId: string, by: number): void => onPick({ ...deal, [side]: adjust(deal[side], itemId, by) });
  return (
    <ul className="mt-1 space-y-1.5">
      {lots[side].map(({ itemId, item, count, worth, prized }) => {
        const picked = countOf(deal[side], itemId);
        const open = canAdd(deal, side, itemId, lots);
        return (
          <li key={itemId} className={`flex items-stretch overflow-hidden rounded-xl border ${picked > 0 ? 'border-terracotta-light bg-terracotta/40' : 'border-earth-line bg-earth-soft/80'}`}>
            <button disabled={!open} onClick={() => change(itemId, 1)} aria-label={`${side === 'give' ? UI.youGive : UI.youGet}: ${item.name}`} className={`flex min-h-[48px] min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left active:scale-[0.98] ${!open && picked === 0 ? 'opacity-40' : ''}`}>
              <ItemIcon id={itemId} size="h-9 w-9" />
              <span className="min-w-0">
                <span className="block font-display text-sm leading-tight">{item.name}{side === 'give' && count > 1 && <span className="font-ui text-xs text-parchment-dark"> × {count}</span>}</span>
                <span className="block font-ui text-[11px] leading-snug text-parchment-dark/80">{(toThem && side === 'give' ? UI.worthToThem : UI.worth).replace('{value}', String(worth))}{prized && ` · ${UI.prizes}`}</span>
              </span>
            </button>
            {picked > 0 && (
              <button onClick={() => change(itemId, -1)} aria-label={UI.takeBack.replace('{item}', item.name)} className="flex w-12 shrink-0 flex-col items-center justify-center border-l border-terracotta-light/50 font-ui active:scale-95">
                <span className="text-sm font-semibold leading-none">{picked}</span>
                <span className="mt-1 text-base leading-none">−</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TradeSheet({ targetId }: { targetId: string }) {
  useUi((ui) => ui.revision);
  const [deal, setDeal] = useState<Deal>({ give: [], get: [] });
  const state = getGame()?.world.state;
  if (!state?.playerChar) return null;
  const { playerChar } = state;
  const trader = state.agents[targetId];
  const lots = { give: offers(state, playerChar, targetId), get: wares(state, targetId) };
  const verdict = judge(state, playerChar, targetId, deal);
  const [given, gotten] = [worthOf(deal.give, lots.give), worthOf(deal.get, lots.get)];
  const words = ((): string => {
    if (deal.give.length > 0 && deal.get.length > 0) return VERDICTS[verdict];
    if (deal.give.length === deal.get.length) return UI.dealEmpty;
    const empty: Side = deal.give.length === 0 ? 'give' : 'get';
    if (!lots[empty].some(({ itemId }) => canAdd(deal, empty, itemId, lots))) return UI.dealNoMatch;
    return empty === 'give' ? UI.dealGive : UI.dealGet;
  })();
  return (
    <div className="ui absolute inset-0 z-10 flex items-end justify-center p-2 sm:items-center" onClick={() => actions.closeWheel()}>
      <div role="dialog" aria-label={UI.trade} className={`${PANEL} flex max-h-[84%] w-full max-w-md flex-col`} onClick={(event) => event.stopPropagation()}>
        <h2 className={`${HEADING} border-b border-earth-line/60 px-3 py-2`}>{trader ? UI.tradeWith.replace('{name}', trader.name) : UI.tradeAtMat}</h2>
        <div className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto px-3 py-2">
          <div>
            <p className={LABEL}>{UI.youGive}{given > 0 && ` · ${given}`}</p>
            <Goods side="give" toThem={trader !== undefined} lots={lots} deal={deal} onPick={setDeal} />
            {lots.give.length === 0 && <p className="mt-1 font-ui text-sm text-parchment-dark">{UI.emptyPack}</p>}
          </div>
          <div>
            <p className={LABEL}>{UI.youGet}{gotten > 0 && ` · ${gotten}`}</p>
            <Goods side="get" toThem={trader !== undefined} lots={lots} deal={deal} onPick={setDeal} />
            {lots.get.length === 0 && <p className="mt-1 font-ui text-sm text-parchment-dark">{UI.carriesNothing.replace('{name}', trader?.name ?? '')}</p>}
          </div>
        </div>
        <div className="border-t border-earth-line/60 px-3 py-2 landscape:flex landscape:items-center landscape:gap-3">
          <p aria-live="polite" className="min-h-[2.5em] font-ui landscape:flex-1 text-xs leading-snug text-parchment">{words}</p>
          <div className="mt-1 flex shrink-0 justify-end gap-2 landscape:mt-0">
            <button onClick={() => actions.closeWheel()} className={GHOST}>{UI.cancel}</button>
            <button disabled={verdict !== 'fair'} onClick={() => actions.strikeDeal(deal)} className={BUTTON}>{UI.trade}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
