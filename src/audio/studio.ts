/* ================================================================== */
/*  Gets the sounds made: in a worker if the browser allows one, or    */
/*  one at a time between frames if not (a page opened from a file).   */
/* ================================================================== */

import type { VoiceId } from '../data/sounds';
import { makeVoice, VOICE_ORDER, type Voice } from './voices';

const BREATHER_MS = 80;

export function makeAllVoices(got: (id: VoiceId, voice: Voice) => void): void {
  const waiting = new Set<VoiceId>(VOICE_ORDER);
  const take = (id: VoiceId, voice: Voice): void => {
    if (waiting.delete(id)) got(id, voice);
  };
  const makeHere = (): void => {
    const [next] = waiting;
    if (!next) return;
    take(next, makeVoice(next));
    setTimeout(makeHere, BREATHER_MS);
  };
  try {
    const worker = new Worker(new URL('./voiceWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ id: VoiceId; voice: Voice }>) => {
      take(event.data.id, event.data.voice);
      if (waiting.size === 0) worker.terminate();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      makeHere();
    };
  } catch {
    makeHere();
  }
}
