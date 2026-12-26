/* The overlay. A thin layer of React over the 3D canvas. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import { Hud } from './Hud';
import { ImageSlot } from './ImageSlot';
import { Menu } from './Menu';
import { Panels } from './Panels';
import { SceneOverlay } from './SceneOverlay';
import { SpikePanel } from './SpikePanel';
import { BUTTON, GHOST, PANEL } from './styles';
import { Wheel } from './Wheel';

function EndCard() {
  const ending = useUi((ui) => ui.ending);
  if (!ending) return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-3">
      <div className={`${PANEL} w-full max-w-md p-4`}>
        <div className="font-ui text-[11px] uppercase tracking-widest text-terracotta-light">{UI.endingReached}</div>
        <h2 className="font-display text-2xl">{ending.title}</h2>
        <div className="mt-2 overflow-hidden rounded-xl"><ImageSlot slotId={`scene_${ending.id}`} /></div>
        <p className="mt-2 font-display text-base leading-relaxed">{ending.summary}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => actions.toMenu()} className={BUTTON}>{UI.newJourney}</button>
          <button onClick={() => actions.keepWalking()} className={GHOST}>{UI.keepWalking}</button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const ready = useUi((ui) => ui.ready);
  const bootError = useUi((ui) => ui.bootError);
  const phase = useUi((ui) => ui.phase);
  const inSpike = useUi((ui) => ui.spike !== null);
  const inScene = useUi((ui) => ui.scene !== null);
  if (bootError) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-earth p-6 text-center">
        <p className="font-display text-xl text-parchment">{UI.bootFailed}</p>
        <p className="font-ui text-sm text-parchment-dark">{UI.bootHelp}</p>
        <p className="ui max-w-full select-text break-words rounded-lg bg-earth-soft p-3 font-mono text-xs text-terracotta-light">{bootError}</p>
      </div>
    );
  }
  if (!ready) {
    return <div className="absolute inset-0 flex items-center justify-center bg-earth font-display text-lg text-parchment-dark">{UI.loading}</div>;
  }
  if (inSpike) return <SpikePanel />;
  if (phase === 'menu') return <Menu />;
  return (
    <>
      {!inScene && <Hud />}
      {!inScene && <Wheel />}
      {!inScene && <Panels />}
      <SceneOverlay />
      {!inScene && <EndCard />}
    </>
  );
}
