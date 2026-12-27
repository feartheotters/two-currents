/* Title menu, drawn over the living world. Pick a lover to start walking. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { portraitSlotId } from '../data/images';
import { LOVERS } from '../data/residents';
import { UI } from '../data/ui';
import { narrate, HEAT_LEVELS } from '../sim/config';
import { CHAR_IDS } from '../sim/types';
import { GRAPHICS_CHOICES } from '../view/quality';
import { ImageSlot } from './ImageSlot';
import { BUTTON, GHOST, LABEL, PANEL } from './styles';

export function CoopStub() {
  return (
    <div className="rounded-xl border border-dashed border-earth-line p-3 opacity-70" aria-disabled="true">
      <div className="flex items-center justify-between">
        <span className="font-ui text-sm font-semibold">{UI.coop}</span>
        <span className="rounded-full bg-river px-2 py-0.5 font-ui text-[10px] uppercase tracking-widest">Phase 2</span>
      </div>
      <p className="mt-1 font-ui text-xs text-parchment-dark/80">{UI.coopStub}</p>
      <div className="mt-2 flex gap-2">
        <input disabled aria-label={UI.coopRoom} placeholder={UI.coopRoom} className="min-w-0 flex-1 rounded-lg border border-earth-line bg-earth-soft px-2 py-1 font-ui text-sm text-parchment-dark/60" />
        <button disabled className={GHOST}>{UI.coopJoin}</button>
      </div>
    </div>
  );
}

export function Settings() {
  const heat = useUi((ui) => ui.heat);
  const graphics = useUi((ui) => ui.graphics);
  const muted = useUi((ui) => ui.muted);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-2">
        <span className={LABEL}>{UI.tone}</span>
        {HEAT_LEVELS.map((level) => (
          <button key={level} onClick={() => actions.setHeat(level)} aria-pressed={heat === level} className={`${GHOST} ${heat === level ? 'border-terracotta-light text-terracotta-light' : ''}`}>
            {UI.toneNames[level]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className={LABEL}>{UI.sound}</span>
        <button onClick={() => actions.toggleMute()} className={GHOST}>{muted ? UI.off : UI.on}</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={LABEL}>{UI.graphics}</span>
        {GRAPHICS_CHOICES.map((choice) => (
          <button key={choice} onClick={() => actions.setGraphics(choice)} aria-pressed={graphics.choice === choice} className={`${GHOST} ${graphics.choice === choice ? 'border-terracotta-light text-terracotta-light' : ''}`}>
            {UI.graphicsNames[choice]}
          </button>
        ))}
        <span className="font-ui text-xs text-parchment-dark/80" role="status">{graphics.choice === 'auto' ? UI.graphicsAuto[graphics.level] : UI.graphicsHelp[graphics.level]}</span>
      </div>
    </div>
  );
}

export function Menu() {
  const hasSave = useUi((ui) => ui.hasSave);
  useUi((ui) => ui.heat);
  return (
    <div className="absolute inset-0 flex items-end justify-center overflow-y-auto bg-gradient-to-t from-earth/90 via-earth/30 to-transparent p-3 sm:items-center">
      <div className={`${PANEL} w-full max-w-xl p-4 sm:p-6`}>
        <h1 className="font-display text-3xl leading-tight text-parchment sm:text-4xl">{UI.title}</h1>
        <p className="mt-1 font-display text-sm italic text-parchment-dark">{narrate('title_tagline')}</p>
        <p className="mt-1 font-ui text-xs text-parchment-dark/80">{narrate('title_setting')}</p>

        <p className={`${LABEL} mt-4`}>{UI.playAs}</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {CHAR_IDS.map((id) => {
            const lover = LOVERS[id];
            return (
              <button key={id} onClick={() => actions.start(id)} className="group rounded-xl border border-earth-line bg-earth-soft/80 p-2 text-left transition hover:border-terracotta-light active:scale-[0.98]">
                <div className="flex gap-2">
                  <div className="w-14 shrink-0 overflow-hidden rounded-lg sm:w-20"><ImageSlot slotId={portraitSlotId(id)} /></div>
                  <div className="min-w-0">
                    <div className="font-display text-xl text-parchment group-hover:text-terracotta-light">{lover.name}</div>
                    <div className="font-ui text-[11px] leading-snug text-parchment-dark">{lover.role}</div>
                    <div className="mt-1 hidden font-ui text-[11px] text-parchment-dark/70 sm:block">{lover.strengths.join(' · ')}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={() => actions.continueGame()} disabled={!hasSave} className={BUTTON}>{UI.continue}</button>
        </div>
        <div className="mt-3"><Settings /></div>
        <div className="mt-3"><CoopStub /></div>
      </div>
    </div>
  );
}
