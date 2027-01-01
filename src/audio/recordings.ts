/* ================================================================== */
/*  The sounds that are recordings: footsteps, and some of the animals. */
/*  One that does not arrive is left out, and the sound made from       */
/*  numbers plays instead.                                              */
/* ================================================================== */

import type { VoiceId } from '../data/sounds';

const STEPS = import.meta.glob<string>('../assets/sounds/*.mp3', { eager: true, query: '?url', import: 'default' });
const CALLS = import.meta.glob<string>('../assets/sounds/calls/*.mp3', { eager: true, query: '?url', import: 'default' });

/** Each file, and the sound it is a take of: `leaf_3` of step_leaf, `potoo_0` of potoo. */
export const RECORDINGS: ReadonlyArray<readonly [VoiceId, string]> = [
  ...Object.entries(STEPS).map(([path, url]) => [`step_${named(path)}` as VoiceId, url] as const),
  ...Object.entries(CALLS).map(([path, url]) => [named(path) as VoiceId, url] as const),
];

function named(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/_\d+\.mp3$/, '');
}

export async function loadRecordings(context: BaseAudioContext, got: (id: VoiceId, take: AudioBuffer) => void): Promise<void> {
  await Promise.all(RECORDINGS.map(async ([id, url]) => {
    try {
      const reply = await fetch(url);
      if (reply.ok) got(id, await context.decodeAudioData(await reply.arrayBuffer()));
    } catch (error) {
      console.warn('A recording could not be loaded', id, error);
    }
  }));
}
