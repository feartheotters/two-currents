/* The overlay. A thin layer of React over the 3D canvas. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { GOALS, KNOTS } from '../data/goals';
import { UI } from '../data/ui';
import { LostCard } from './Coop';
import { Cord } from './Goals';
import { Hud } from './Hud';
import { ImageSlot } from './ImageSlot';
import { Menu } from './Menu';
import { Panels } from './Panels';
import { Curtain, Flash, Hurt, SceneOverlay } from './SceneOverlay';
import { BUTTON, GHOST, PANEL } from './styles';
import { Wheel } from './Wheel';

function EndCard() {
  const ending = useUi((ui) => ui.ending);
  if (!ending) return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-3">
      <div className={`${PANEL} max-h-full w-full max-w-md overflow-y-auto p-4`}>
        <div className="font-ui text-[11px] uppercase tracking-widest text-terracotta-light">{ending.id === 'joining' ? UI.storyTold : UI.endingReached}</div>
        <h2 className="font-display text-2xl">{ending.title}</h2>
        <div className="mt-2 overflow-hidden rounded-xl"><ImageSlot slotId={ending.id === 'joining' ? 'scene_island' : `scene_${ending.id}`} /></div>
        <p className="mt-2 font-display text-base leading-relaxed">{ending.summary}</p>
        <Cord tied={ending.knots} total={GOALS.length} needed={KNOTS.needed} />
        <p className="mt-1 font-ui text-xs text-parchment-dark">{UI.knotsOf.replace('{tied}', String(ending.knots)).replace('{total}', String(GOALS.length)).replace('{needed}', String(KNOTS.needed))}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => actions.keepWalking()} className={BUTTON}>{ending.id === 'joining' ? UI.keepWalking : UI.goOn}</button>
          <button onClick={() => actions.toMenu()} className={GHOST}>{UI.newJourney}</button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const ready = useUi((ui) => ui.ready);
  const loaded = useUi((ui) => ui.loaded);
  const bootError = useUi((ui) => ui.bootError);
  const phase = useUi((ui) => ui.phase);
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
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-earth font-display text-lg text-parchment-dark">
        <p>{UI.loading}</p>
        <div role="progressbar" aria-label={UI.loading} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(loaded * 100)} className="h-1 w-40 overflow-hidden rounded bg-earth-soft">
          <div className="h-full bg-terracotta-light transition-[width] duration-300" style={{ width: `${loaded * 100}%` }} />
        </div>
      </div>
    );
  }
  if (phase === 'menu') return <Menu />;
  return (
    <>
      {!inScene && <Hud />}
      {!inScene && <Wheel />}
      {!inScene && <Panels />}
      <Curtain />
      <Flash />
      <Hurt />
      <SceneOverlay />
      {!inScene && <EndCard />}
      <LostCard />
    </>
  );
}
