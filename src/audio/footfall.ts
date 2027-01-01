/* ================================================================== */
/*  Footsteps: when one is heard, and how hard the foot comes down.    */
/*  They are recordings of real steps, five for each kind of ground.   */
/* ================================================================== */

import type { VoiceId } from '../data/sounds';

export type Side = 'l' | 'r';

const FILES = import.meta.glob<string>('../assets/sounds/*.mp3', { eager: true, query: '?url', import: 'default' });

/** Gets the recorded steps, a few kilobytes each. What does not arrive is left out, and the made-up step plays instead. */
export async function loadSteps(context: BaseAudioContext, got: (id: VoiceId, take: AudioBuffer) => void): Promise<void> {
  await Promise.all(Object.entries(FILES).map(async ([path, url]) => {
    const ground = /\/(\w+)_\d+\.mp3$/.exec(path)?.[1];
    try {
      const reply = await fetch(url);
      if (ground && reply.ok) got(`step_${ground}` as VoiceId, await context.decodeAudioData(await reply.arrayBuffer()));
    } catch (error) {
      console.warn('A footstep could not be loaded', path, error);
    }
  }));
}

/** No two steps come closer together than this, in seconds. */
const SOONEST = 0.17;

export class Gait {
  private since = 1;
  private gone = 0;
  private side: Side = 'r';

  /**
   * The foot that is heard landing now, or null. `seen` is the foot that came down on screen this frame, null if none
   * did, and undefined if nobody is watching the feet: then steps are counted from the way gone.
   */
  next(speed: number, dt: number, seen: Side | null | undefined): Side | null {
    this.since += dt;
    if (speed < 0.5) {
      this.gone = 0;
      return null;
    }
    this.gone += speed * dt;
    const length = 0.5 + speed * 0.24;
    const due = this.gone > length * (seen === undefined ? 1 : 1.9);
    if (this.since < SOONEST || (!seen && !due)) return null;
    this.since = 0;
    this.gone = 0;
    this.side = seen ?? (this.side === 'l' ? 'r' : 'l');
    return this.side;
  }
}

/** A walk is hardly heard, a run is, and a sprint is heavier and brighter. `cut` is in Hz. */
export function footWeight(speed: number): { push: number; cut: number } {
  return { push: Math.min(1, 0.1 + speed * 0.15), cut: 1500 + Math.min(speed, 6.5) * 900 };
}
