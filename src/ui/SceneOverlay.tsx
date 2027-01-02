/* Scene overlay: letterbox bars and prose over the live 3D world. */

import { actions } from '../app/game';
import { useUi } from '../app/store';
import { UI } from '../data/ui';
import { BUTTON, GHOST } from './styles';

const MOOD_TONE: Record<string, string> = { calm: 'border-earth-line', tense: 'border-terracotta-light', tender: 'border-jade', ominous: 'border-river-light', hopeful: 'border-jade', wistful: 'border-river-light' };

/** Black over the world, for the time that passes between two moments of a scene or on the way to another hearth. Falls faster than it lifts. */
export function Curtain() {
  const dark = useUi((ui) => ui.veil || (ui.scene?.dark ?? false));
  return <div aria-hidden className={`pointer-events-none absolute inset-0 bg-black transition-opacity ease-in-out ${dark ? 'opacity-100 duration-700' : 'opacity-0 duration-[1400ms]'}`} />;
}

/** A white flash that is gone in half a second. */
export function Flash() {
  const flash = useUi((ui) => ui.flash);
  return flash > 0 ? <div key={flash} aria-hidden className="flash pointer-events-none absolute inset-0 bg-white" /> : null;
}

/** Red at the edges of the screen when the player is hurt. */
export function Hurt() {
  const hurt = useUi((ui) => ui.hurt);
  return hurt > 0 ? <div key={hurt} aria-hidden className="flash pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 45%, rgba(140, 20, 10, 0.75) 100%)' }} /> : null;
}

export function SceneOverlay() {
  const scene = useUi((ui) => ui.scene);
  if (!scene) return null;
  const hasChoices = scene.choices.length > 0;
  // A beat with no words is there to be looked at.
  if (!scene.text && !hasChoices) return <div className="absolute inset-x-0 top-0 h-[7vh] bg-black/85" />;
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
