/* Makes every sound away from the game's own thread, so nothing on screen waits for it. */

import { makeVoice, VOICE_ORDER } from './voices';

const post = self.postMessage.bind(self) as (message: unknown, transfer: Transferable[]) => void;

for (const id of VOICE_ORDER) {
  const voice = makeVoice(id);
  post({ id, voice }, [voice.data.buffer as ArrayBuffer]);
}
