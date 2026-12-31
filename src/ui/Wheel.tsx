/* Affordance wheel: what can be done with the thing that was tapped. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import { ItemIcon } from './ItemIcon';
import { GHOST, PANEL } from './styles';
import { TradeSheet } from './Trade';

const RADIUS = 96;
/** Someone greeted is seen close up in the middle of the screen, so their wheel sits under their face. */
const BELOW_FACE = 'min(74%, calc(100% - 136px))';

export function Wheel() {
  const wheel = useUi((ui) => ui.wheel);
  if (!wheel) return null;
  if (wheel.deal) return <TradeSheet key={wheel.targetId} targetId={wheel.targetId} />;
  if (wheel.ask) {
    return (
      <div className="ui absolute inset-0 flex items-center justify-center" onClick={() => actions.closeWheel()}>
        <div className={`${PANEL} max-h-[84%] w-72 overflow-y-auto p-3`} onClick={(event) => event.stopPropagation()}>
          <div className="font-display text-base">{wheel.ask.title}</div>
          <div className="mt-2 flex flex-col gap-1.5">
            {wheel.ask.choices.map((choice) => (
              <button key={choice.id} onClick={() => actions.chooseAsk(choice.id)} className={`${GHOST} flex items-center gap-2 text-left`}><ItemIcon id={choice.id} size="h-9 w-9" />{choice.label}</button>
            ))}
            {wheel.ask.choices.length === 0 && <p className="font-ui text-sm text-parchment-dark">{UI.emptyPack}</p>}
            <button onClick={() => actions.closeWheel()} className="mt-1 font-ui text-xs text-parchment-dark underline">{UI.cancel}</button>
          </div>
        </div>
      </div>
    );
  }
  const count = wheel.options.length;
  return (
    <div className="ui absolute inset-0" onPointerUp={(event) => actions.tapWheel(event.clientX, event.clientY, event.timeStamp)} onClick={() => actions.dismissWheel()}>
      <div className="absolute left-1/2" style={{ top: wheel.greeted ? BELOW_FACE : '50%' }} role="menu" aria-label={wheel.label}>
        <div className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-earth-line/70 bg-earth/80 px-3 py-2 text-center backdrop-blur-sm" style={{ width: 112 }}>
          <div className="font-display text-sm leading-tight text-parchment">{wheel.label}</div>
          {wheel.sublabel && <div className="font-ui text-[10px] leading-tight text-parchment-dark/80">{wheel.sublabel}</div>}
        </div>
        {wheel.options.map((option, index) => {
          const angle = (index / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
          const style = { transform: `translate(${Math.cos(angle) * RADIUS}px, ${Math.sin(angle) * RADIUS}px) translate(-50%, -50%)` };
          return (
            <button
              key={option.id}
              role="menuitem"
              style={style}
              onClick={(event) => {
                event.stopPropagation();
                actions.chooseWheel(option.id);
              }}
              className="absolute flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border border-terracotta-light/80 bg-earth/90 text-parchment shadow-lg backdrop-blur-sm transition hover:bg-terracotta active:scale-90"
            >
              <span className="text-lg leading-none">{option.glyph}</span>
              <span className="mt-0.5 font-ui text-[10px] font-semibold leading-none">{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
