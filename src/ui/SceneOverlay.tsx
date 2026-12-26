/* Scene overlay: letterbox bars and prose over the live 3D world. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import { BUTTON, GHOST } from './styles';

const MOOD_TONE: Record<string, string> = { calm: 'border-earth-line', tense: 'border-terracotta-light', tender: 'border-jade', ominous: 'border-river-light', hopeful: 'border-jade', wistful: 'border-river-light' };

export function SceneOverlay() {
  const scene = useUi((ui) => ui.scene);
  if (!scene) return null;
  const hasChoices = scene.choices.length > 0;
  return (
    <div className="absolute inset-0 flex flex-col justify-between">
      <div className="h-[7vh] bg-black/85" />
      <div className="bg-gradient-to-t from-black/90 via-black/75 to-transparent px-3 pb-4 pt-10">
        <div className={`ui mx-auto max-w-2xl rounded-2xl border-l-4 bg-earth/80 p-4 backdrop-blur-md ${MOOD_TONE[scene.mood] ?? 'border-earth-line'}`}>
          <div className="font-ui text-[11px] uppercase tracking-widest text-terracotta-light">{scene.title}</div>
          {scene.text && <p key={scene.step} className="mt-1 font-display text-base leading-relaxed text-parchment sm:text-lg">{scene.text}</p>}
          {hasChoices ? (
            <div className="mt-3 flex flex-col gap-2">
              {scene.choices.map((choice) => (
                <button key={choice.id} onClick={() => actions.chooseScene(choice.id)} className={`${GHOST} text-left font-display`}>{choice.label}</button>
              ))}
            </div>
          ) : (
            scene.text && (
              <div className="mt-3 flex items-center justify-end gap-2">
                <button onClick={() => actions.skipScene()} className="font-ui text-xs text-parchment-dark underline">{UI.skip}</button>
                <button onClick={() => actions.advanceScene()} className={BUTTON}>{UI.next}</button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
