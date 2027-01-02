/* ================================================================== */
/*  The black screen between one hearth and another: from when they    */
/*  reach for the fire until the land round the other one is there to  */
/*  be seen. Its horizon may still be filling in.                      */
/* ================================================================== */

import { apart } from '../data/planet';
import type { AgentState } from '../sim/types';
import { isLandNew } from '../view/roll';
import { useUi } from './store';

/** Milliseconds: how long a guest waits for word of where they are, the least time the screen stays black, and the most. */
const VEIL = { word: 500, least: 450, most: 1500 };

export class Veil {
  /** Where from, when it was over, and when they got there. */
  private trip: { x: number; z: number; over: number | null; there: number | null } | null = null;

  /** A new world: whatever trip there was is forgotten. */
  drop(): void {
    this.trip = null;
    useUi.setState({ veil: false });
  }

  /** Call each frame, before the camera is placed. `arrive` is called once, in the first frame at the other hearth. */
  update(player: AgentState | null, now: number, arrive: (player: AgentState) => void): void {
    if (player?.task.journey) {
      this.trip ??= { x: player.body.x, z: player.body.z, over: null, there: null };
      if (!useUi.getState().veil) useUi.setState({ veil: true });
      return;
    }
    const { trip } = this;
    if (!trip) return;
    trip.over ??= now;
    if (player && trip.there === null && apart(player.body, trip) > 3) {
      trip.there = now;
      arrive(player);
    }
    if (trip.there === null ? now - trip.over > VEIL.word : now - trip.there > VEIL.least && (!isLandNew() || now - trip.there > VEIL.most)) this.drop();
  }
}
