/* Labels and buttons for the realism test stage. Drag anywhere to turn the figures. */

import { useRef, type PointerEvent } from 'react';
import { spikeActions } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import type { FigureFacts, SpikeView } from '../view/spike';
import { CHIP, GHOST } from './styles';

function Label({ title, facts }: { title: string; facts: FigureFacts }) {
  return (
    <div className="flex-1 text-center">
      <div className="font-display text-base text-parchment sm:text-lg">{title}</div>
      <div className="font-ui text-[11px] text-parchment-dark sm:text-xs">
        {Math.round(facts.triangles).toLocaleString('en-US')} {UI.spike.triangles} · {facts.bones} {UI.spike.bones} · {facts.calls} {UI.spike.calls}
      </div>
    </div>
  );
}

function savePicture(): void {
  const url = spikeActions.picture();
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = 'realism-spike.png';
  link.click();
}

export function SpikePanel() {
  const spike = useUi((ui) => ui.spike);
  const dragFrom = useRef<number | null>(null);
  if (!spike) return null;
  if (spike.status !== 'ready' || !spike.facts) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-earth/90 p-6 text-center">
        <p className="font-display text-lg text-parchment">{spike.status === 'failed' ? UI.spike.failed : UI.spike.loading}</p>
        <button onClick={() => spikeActions.close()} className={`ui ${GHOST}`}>{UI.close}</button>
      </div>
    );
  }
  const drag = (event: PointerEvent): void => {
    if (dragFrom.current === null) return;
    spikeActions.turn((event.clientX - dragFrom.current) * 0.01);
    dragFrom.current = event.clientX;
  };
  const lit = (on: boolean): string => `${GHOST} ${on ? 'border-terracotta-light' : ''}`;
  return (
    <>
      <div
        className="ui absolute inset-0 touch-none"
        onPointerDown={(event) => {
          dragFrom.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={drag}
        onPointerUp={() => (dragFrom.current = null)}
        onPointerCancel={() => (dragFrom.current = null)}
      />
      <div className="absolute inset-x-0 top-2 mx-auto flex max-w-3xl gap-2 px-2">
        <Label title={UI.spike.mannequin} facts={spike.facts.mannequin} />
        <Label title={UI.spike.body} facts={spike.facts[spike.detail]} />
      </div>
      <div className="ui absolute inset-x-0 bottom-3 flex flex-wrap items-center justify-center gap-1.5 px-2">
        {(Object.keys(UI.spike.views) as SpikeView[]).map((view) => (
          <button key={view} aria-pressed={spike.view === view} onClick={() => spikeActions.set({ view })} className={lit(spike.view === view)}>{UI.spike.views[view]}</button>
        ))}
        <button onClick={() => spikeActions.set({ walking: !spike.walking })} className={GHOST}>{spike.walking ? UI.spike.rest : UI.spike.walk}</button>
        <button onClick={() => spikeActions.set({ detail: spike.detail === 'full' ? 'crowd' : 'full' })} className={GHOST}>{spike.detail === 'full' ? UI.spike.crowd : UI.spike.full}</button>
        <button onClick={savePicture} className={GHOST}>{UI.spike.save}</button>
        <button onClick={() => spikeActions.close()} className={`${CHIP} py-2`}>{UI.close}</button>
      </div>
    </>
  );
}
