/* Side panels: journal, pack and attire, pause, and the dev panel. */

import type { ReactNode } from 'react';
import { actions, getGame } from '../app/game';
import { useUi } from '../app/store';
import { findGarment, garmentsFor } from '../data/garments';
import { findItem } from '../data/items';
import { LANDMARKS } from '../data/places';
import { STATS } from '../data/stats';
import { UI } from '../data/ui';
import { narrate } from '../sim/config';
import { listGallery } from '../sim/gallery';
import { listScenes } from '../sim/scenes';
import { playerAgent } from '../sim/state';
import { readStat } from '../sim/stats';
import { LAYER_IDS, type GameState } from '../sim/types';
import { CoopStub, Settings } from './Menu';
import { BUTTON, GHOST, HEADING, LABEL, PANEL } from './styles';

function Sheet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center p-2 sm:inset-y-0 sm:left-auto sm:right-0 sm:items-start sm:pt-14">
      <div className={`${PANEL} flex max-h-[72vh] w-full max-w-md flex-col sm:max-h-[84vh] sm:w-96`}>
        <div className="flex items-center justify-between border-b border-earth-line/60 px-4 py-2">
          <h2 className={HEADING}>{title}</h2>
          <button onClick={() => actions.openPanel(null)} className="font-ui text-sm text-parchment-dark underline">{UI.close}</button>
        </div>
        <div className="overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

function stamp(hours: number): string {
  const hour = hours % 24;
  return `${UI.day} ${Math.floor(hours / 24) + 1}, ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
}

function Journal({ state }: { state: GameState }) {
  const gallery = listGallery(state);
  return (
    <Sheet title={UI.journal}>
      <p className={LABEL}>{UI.signs}</p>
      <ul className="mt-1 space-y-2">
        {[...state.journal].reverse().map((entry) => (
          <li key={entry.id} className="rounded-lg bg-earth-soft/70 p-2">
            <div className="font-ui text-[10px] uppercase tracking-widest text-parchment-dark/60">{stamp(entry.hours)} · {entry.kind}</div>
            <div className="font-display text-sm leading-snug">{narrate(entry.proseId, entry.vars)}</div>
          </li>
        ))}
      </ul>
      <p className={`${LABEL} mt-4`}>{UI.gallery}</p>
      <ul className="mt-1 space-y-1.5">
        {gallery.length === 0 && <li className="font-ui text-xs text-parchment-dark/70">{UI.nothing}</li>}
        {gallery.map((entry) => (
          <li key={entry.sceneId} className="flex items-center justify-between gap-2 rounded-lg bg-earth-soft/70 px-2 py-1.5">
            <span className="font-display text-sm">{entry.title}</span>
            <button onClick={() => actions.replayScene(entry.sceneId)} className={GHOST}>{UI.replay}</button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function Pack({ state }: { state: GameState }) {
  const player = playerAgent(state);
  if (!player || !state.playerChar) return null;
  const pack = state.characters[state.playerChar].inventory;
  return (
    <Sheet title={UI.pack}>
      {pack.length === 0 && <p className="font-ui text-sm text-parchment-dark">{UI.emptyPack}</p>}
      <ul className="grid grid-cols-2 gap-1.5">
        {pack.map((itemId, index) => {
          const item = findItem(itemId);
          return (
            <li key={`${itemId}_${index}`} className="rounded-lg bg-earth-soft/70 p-2">
              <div className="font-display text-sm">{item?.name ?? itemId}</div>
              <div className="font-ui text-[11px] leading-snug text-parchment-dark/80">{item && item.food > 0 ? `${UI.food} +${item.food}` : UI.gift}</div>
            </li>
          );
        })}
      </ul>
      <p className={`${LABEL} mt-4`}>{UI.attire}</p>
      <div className="mt-1 space-y-2">
        {LAYER_IDS.map((layer) => (
          <div key={layer}>
            <div className="font-ui text-xs text-parchment-dark">{UI.layers[layer]}</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <button onClick={() => actions.wear(layer, null)} aria-pressed={player.appearance.layers[layer] === null} className={`${GHOST} ${player.appearance.layers[layer] === null ? 'border-terracotta-light' : ''}`}>{UI.nothing}</button>
              {garmentsFor(layer).map((garment) => (
                <button key={garment.id} onClick={() => actions.wear(layer, garment.id)} aria-pressed={player.appearance.layers[layer] === garment.id} className={`${GHOST} ${player.appearance.layers[layer] === garment.id ? 'border-terracotta-light' : ''}`}>
                  {findGarment(garment.id)?.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

function Pause() {
  return (
    <Sheet title={UI.menu}>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => actions.save()} className={BUTTON}>{UI.save}</button>
        <button onClick={() => actions.continueGame()} className={GHOST}>{UI.load}</button>
        <button onClick={() => actions.toMenu()} className={GHOST}>{UI.newJourney}</button>
        <button onClick={() => actions.openPanel('dev')} className={GHOST}>{UI.dev}</button>
      </div>
      <div className="mt-3"><Settings /></div>
      <div className="mt-3"><CoopStub /></div>
    </Sheet>
  );
}

function Dev({ state }: { state: GameState }) {
  const hud = useUi((ui) => ui.hud);
  const player = playerAgent(state);
  if (!player || !state.playerChar) return null;
  const charId = state.playerChar;
  return (
    <Sheet title={UI.dev}>
      <p className="font-ui text-xs text-parchment-dark">
        {hud?.fps} fps · {UI.perf} {hud?.drawCalls} · {UI.people} {hud?.people} · seed {state.meta.seed} · save v{state.meta.version}
      </p>
      <p className="font-ui text-xs text-parchment-dark">{UI.companion}: {hud?.companionPlace}</p>
      <p className={`${LABEL} mt-3`}>{UI.stats}</p>
      <ul className="mt-1 grid grid-cols-2 gap-x-3 font-ui text-xs">
        {STATS.map((stat) => (
          <li key={stat.path} className="flex justify-between"><span>{stat.label}</span><span>{readStat(state, charId, stat.path).toFixed(1)}</span></li>
        ))}
      </ul>
      <p className={`${LABEL} mt-3`}>{UI.teleport}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {LANDMARKS.map((mark) => (
          <button key={mark.id} onClick={() => actions.devTeleport(mark.id)} className={GHOST}>{mark.id}</button>
        ))}
      </div>
      <p className={`${LABEL} mt-3`}>{UI.setHour}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {[6, 12, 16, 20, 30, 40, 54, 64].map((hours) => (
          <button key={hours} onClick={() => actions.devSetHour(hours)} className={GHOST}>d{Math.floor(hours / 24) + 1} {hours % 24}h</button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button onClick={() => actions.devSpawn()} className={GHOST}>{UI.spawn}</button>
        <button onClick={() => actions.setUndressed(!player.appearance.undressed)} aria-pressed={player.appearance.undressed} className={GHOST}>{UI.undressed}: {player.appearance.undressed ? UI.on : UI.off}</button>
      </div>
      <p className={`${LABEL} mt-3`}>{UI.playScene}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {listScenes().filter((scene) => !scene.id.startsWith('sign_')).map((scene) => (
          <button key={scene.id} onClick={() => actions.replayScene(scene.id)} className={GHOST}>{scene.id}</button>
        ))}
      </div>
    </Sheet>
  );
}

export function Panels() {
  const panel = useUi((ui) => ui.panel);
  useUi((ui) => ui.revision);
  const state = getGame()?.world.state;
  if (!panel || !state) return null;
  if (panel === 'journal') return <Journal state={state} />;
  if (panel === 'pack') return <Pack state={state} />;
  if (panel === 'dev') return <Dev state={state} />;
  return <Pause />;
}
