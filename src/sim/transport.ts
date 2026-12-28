/* ================================================================== */
/*  How player intents reach the world and events leave it. It is a    */
/*  loopback: in a game for one everything stays here, and in a game   */
/*  for two the host's session listens in and passes things on. See    */
/*  src/net.                                                           */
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
