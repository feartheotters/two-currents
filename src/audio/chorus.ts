/* ================================================================== */
/*  Who calls from the forest, and when. A real forest is mostly       */
/*  quiet: one animal settles somewhere, calls a few times from that   */
/*  spot in its own voice, and stops. Then nothing for a while.        */
/* ================================================================== */

import { LULL, UNSEEN, type Unseen, type VoiceId } from '../data/sounds';
import type { Place } from './ear';

export interface ChorusCall {
  voice: VoiceId;
  x: number;
  y: number;
  z: number;
  pitch: number;
  /** Share of its usual loudness. */
  push: number;
}

interface Bout {
  one: Unseen;
  x: number;
  y: number;
  z: number;
  /** This one animal's voice, higher or lower than others of its kind. */
  pitch: number;
  left: number;
  wait: number;
}

/** It stops when somebody comes this near, in metres. */
const SHY = 9;

export class Chorus {
  private bout: Bout | null = null;
  private quiet: number;
  /** Seconds until each kind may call again. */
  private readonly resting = UNSEEN.map(() => 0);

  constructor(private readonly random: () => number = Math.random) {
    this.quiet = 4 + random() * 12;
  }

  private between([low, high]: readonly [number, number]): number {
    return low + this.random() * (high - low);
  }

  /** The call that is due now, if one is. Nobody starts in the `rain`. */
  next(place: Place, ear: { x: number; y: number; z: number }, hour: number, dt: number, rain = false): ChorusCall | null {
    for (let i = 0; i < this.resting.length; i += 1) this.resting[i] -= dt;
    if (!this.bout) {
      this.quiet -= dt;
      if (this.quiet > 0 || rain) return null;
      this.bout = this.settle(place, ear, hour);
      if (!this.bout) {
        this.quiet = 3;
        return null;
      }
    }
    const { bout } = this;
    bout.wait -= dt;
    if (bout.wait > 0) return null;
    bout.left -= 1;
    bout.wait = this.between(bout.one.pause);
    const disturbed = rain || Math.hypot(bout.x - ear.x, bout.z - ear.z) < SHY;
    if (disturbed || bout.left <= 0) {
      this.bout = null;
      const dawn = hour > 5.2 && hour < 7.8;
      this.quiet = bout.wait * 0.5 + this.between(LULL) * (dawn ? 0.5 : 1);
    }
    if (disturbed) return null;
    return { voice: bout.one.voice, x: bout.x, y: bout.y, z: bout.z, pitch: bout.pitch * (0.994 + this.random() * 0.012), push: 0.8 + this.random() * 0.2 };
  }

  /** Picks who is next, and where it sits. The ones that call more often are likelier. */
  private settle(place: Place, ear: { x: number; y: number; z: number }, hour: number): Bout | null {
    const able = UNSEEN.map((one, i) => (hour >= one.hours[0] && hour <= one.hours[1] && this.resting[i] <= 0 && (one.home === 'woods' || place.water <= 40) ? 1 / one.rest : 0));
    let pick = this.random() * able.reduce((sum, share) => sum + share, 0);
    const i = able.findIndex((share) => share > 0 && (pick -= share) <= 0);
    if (i < 0) return null;
    const one = UNSEEN[i];
    this.resting[i] = one.rest * (0.7 + this.random() * 0.6);
    const turn = this.random() * Math.PI * 2;
    const water = one.home === 'water';
    // From a clearing, the woods are further off.
    const reach = this.between(one.away) * (water ? 1 : 1.7 - 0.7 * place.woods);
    const from = water ? place.shore : ear;
    return { one, x: from.x + Math.cos(turn) * reach, y: ear.y + (water ? -1 : 4 + this.random() * 10), z: from.z + Math.sin(turn) * reach, pitch: 0.96 + this.random() * 0.08, left: Math.round(this.between(one.bout)), wait: 0 };
  }
}
