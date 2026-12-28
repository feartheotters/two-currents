/* ================================================================== */
/*  Rooms. Two browsers find each other by a short code, through the   */
/*  free public meeting point of PeerJS, and then talk directly.       */
/*  Nothing here is loaded until someone opens or joins a room, so a   */
/*  game for one still needs no network at all.                        */
/* ================================================================== */

import type { DataConnection, Peer, PeerOptions } from 'peerjs';
import type { Link, Payload } from './link';

/** No letter or digit here can be taken for another. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 6;
const PREFIX = 'TC-';

/** `taken`: someone has this room already. `nobody`: there is no such room. `network`: the meeting point or the other browser cannot be reached. */
export type Trouble = 'taken' | 'nobody' | 'network';

export class RoomError extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}

export function newCode(): string {
  const picks = crypto.getRandomValues(new Uint32Array(LENGTH));
  return PREFIX + Array.from(picks, (pick) => LETTERS[pick % LETTERS.length]).join('');
}

/** A code as someone typed or pasted it, tidied. Null if it cannot be one. */
export function readCode(text: string): string | null {
  const plain = text.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^TC(?=.{6}$)/, '');
  return plain.length === LENGTH && [...plain].every((letter) => LETTERS.includes(letter)) ? PREFIX + plain : null;
}

/** What the room goes by at the meeting point, which other games use too. */
const addressOf = (code: string): string => `two-currents-${code.toLowerCase()}`;

/** How long to wait for the meeting point, and then for the other browser. Milliseconds. */
const WAIT = { broker: 12000, answer: 15000, second: 2500 };
/** With this many bytes still unsent, a snapshot is skipped: a newer one is coming. */
const FULL = 48000;

/** Tests put their own meeting point here. */
function brokerOptions(): PeerOptions {
  return { debug: 0, ...(window as { __TC_BROKER__?: PeerOptions }).__TC_BROKER__ };
}

function troubleOf(error: unknown): Trouble {
  const type = (error as { type?: string } | null)?.type;
  return type === 'unavailable-id' ? 'taken' : type === 'peer-unavailable' ? 'nobody' : 'network';
}

/** Signs on at the meeting point. */
async function signOn(address?: string): Promise<Peer> {
  const { Peer: PeerClass } = await import('peerjs').catch(() => {
    throw new RoomError('network');
  });
  const peer = address ? new PeerClass(address, brokerOptions()) : new PeerClass(brokerOptions());
  return new Promise((resolve, reject) => {
    const fail = (trouble: Trouble): void => {
      clearTimeout(timer);
      peer.destroy();
      reject(new RoomError(trouble));
    };
    const timer = setTimeout(() => fail('network'), WAIT.broker);
    peer.once('open', () => {
      clearTimeout(timer);
      peer.off('error', failed);
      resolve(peer);
    });
    const failed = (error: unknown): void => fail(troubleOf(error));
    peer.on('error', failed);
  });
}

/** Two channels as one line. Without the second, everything goes by the first. */
class PeerLink implements Link {
  onMessage: (message: Payload) => void = () => undefined;
  onClose: () => void = () => undefined;
  private second: DataConnection | null = null;
  private open = true;

  constructor(private readonly first: DataConnection, private readonly onEnd: () => void = () => undefined) {
    first.on('data', this.pass);
    first.on('close', () => this.end());
    first.on('error', () => this.end());
    first.on('iceStateChanged', (state) => {
      if (state === 'failed') this.end();
    });
  }

  add(second: DataConnection): void {
    this.second = second;
    second.on('data', this.pass);
    const gone = (): void => {
      if (this.second === second) this.second = null;
    };
    second.on('close', gone);
    second.on('error', gone);
  }

  private readonly pass = (data: unknown): void => {
    if (this.open && (typeof data === 'string' || data instanceof ArrayBuffer)) this.onMessage(data);
  };

  private end(): void {
    if (!this.open) return;
    this.open = false;
    this.second?.close();
    this.first.close();
    this.onClose();
    this.onEnd();
  }

  sure(message: string): void {
    if (this.open && this.first.open) void this.first.send(message);
  }

  quick(message: Payload): void {
    const line = this.second?.open ? this.second : this.first;
    if (this.open && line.open && (line.dataChannel?.bufferedAmount ?? 0) < FULL) void line.send(message);
  }

  close(): void {
    this.end();
  }
}

export interface Room {
  close(): void;
}

/** Opens a room under this code. `onCaller` is given a line to everyone who comes. `onTaken`: while the network was away, someone else took the room over. */
export async function openRoom(code: string, onCaller: (link: Link) => void, onTaken: () => void): Promise<Room> {
  const peer = await signOn(addressOf(code));
  const callers = new Map<string, PeerLink>();
  let closed = false;
  let waits = 1000;
  peer.on('connection', (connection) => {
    // The second channel of someone who is already here, or the first of someone new.
    const quick = connection.label === 'quick';
    connection.once('open', () => {
      if (quick) callers.get(connection.peer)?.add(connection);
      else {
        const link = new PeerLink(connection, () => callers.delete(connection.peer));
        callers.set(connection.peer, link);
        onCaller(link);
      }
    });
  });
  peer.on('open', () => (waits = 1000));
  // Losing the meeting point does not touch a line that is already up. It is needed again for the next one.
  peer.on('disconnected', () => {
    if (closed || peer.destroyed) return;
    setTimeout(() => {
      if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect();
    }, waits);
    waits = Math.min(waits * 2, 30000);
  });
  peer.on('error', (error) => {
    if (closed || troubleOf(error) !== 'taken') return;
    closed = true;
    peer.destroy();
    onTaken();
  });
  const close = (): void => {
    if (closed) return;
    closed = true;
    removeEventListener('pagehide', close);
    // A goodbye may still be on its way.
    setTimeout(() => peer.destroy(), 600);
    peer.disconnect();
  };
  addEventListener('pagehide', close);
  return { close };
}

/** Calls the room of this code, and gives the line to it. */
export async function callRoom(code: string): Promise<Link> {
  const peer = await signOn();
  return new Promise((resolve, reject) => {
    const first = peer.connect(addressOf(code), { label: 'sure', reliable: true, serialization: 'raw' });
    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(new RoomError(troubleOf(error)));
    };
    const timer = setTimeout(() => fail(null), WAIT.answer);
    peer.on('error', fail);
    first.on('error', fail);
    first.once('open', () => {
      if (settled) return;
      clearTimeout(timer);
      const link = new PeerLink(first, () => peer.destroy());
      const second = peer.connect(addressOf(code), { label: 'quick', reliable: false, serialization: 'raw' });
      const ready = (): void => {
        if (settled) return;
        settled = true;
        resolve(link);
      };
      second.once('open', () => {
        link.add(second);
        ready();
      });
      setTimeout(ready, WAIT.second);
    });
  });
}
