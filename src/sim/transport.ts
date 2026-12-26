/* ================================================================== */
/*  Transport seam for co-op. Phase one ships only LocalTransport, a   */
/*  loopback: player intents and world events already travel through   */
/*  it every tick, so a network transport can replace it later with    */
/*  no second code path. No signalling, serialisation or               */
/*  interpolation lives here yet. See PHASE2.md.                       */
/* ================================================================== */

import type { InputIntent, WorldEvent } from './types';

export type Msg =
  | { kind: 'hello'; sessionId: string }
  | { kind: 'intent'; from: string; tick: number; intent: InputIntent }
  | { kind: 'events'; tick: number; events: WorldEvent[] };

export interface Transport {
  send(msg: Msg): void;
  onMessage(cb: (m: Msg) => void): void;
  close(): void;
}

/** Same-process loopback. Every message sent is delivered to every listener, in order. */
export class LocalTransport implements Transport {
  private listeners: Array<(m: Msg) => void> = [];
  /** Messages delivered so far, by kind. Lets tests and the dev panel see the seam is live. */
  readonly delivered: Record<Msg['kind'], number> = { hello: 0, intent: 0, events: 0 };

  send(msg: Msg): void {
    this.delivered[msg.kind] += 1;
    for (const listener of this.listeners) listener(msg);
  }

  onMessage(cb: (m: Msg) => void): void {
    this.listeners.push(cb);
  }

  close(): void {
    this.listeners = [];
  }
}
