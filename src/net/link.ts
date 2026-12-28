/* ================================================================== */
/*  A line between two players. Two ways to send: `sure` arrives, in   */
/*  order; `quick` may come late, out of order or not at all, and is   */
/*  never waited for. The game knows only this, so a test can stand in */
/*  for the internet.                                                  */
/* ================================================================== */

export type Payload = string | ArrayBuffer;

export interface Link {
  sure(message: string): void;
  quick(message: Payload): void;
  onMessage: (message: Payload) => void;
  /** Called once, when the line is gone for good. */
  onClose: () => void;
  close(): void;
}

/* ----------------------------- Long messages ----------------------- */

/** Browsers differ on how long one message may be. This is safe in all of them, even if every character takes three bytes. */
const PIECE = 16000;

/** Cuts a long text into pieces that `Joiner` puts together again. Short ones pass as they are. */
export function pieces(text: string): string[] {
  if (text.length <= PIECE) return [text];
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += PIECE) parts.push(text.slice(i, i + PIECE));
  return parts.map((part, i) => `${i === parts.length - 1 ? '=' : '+'}${part}`);
}

/** The longest text accepted: far beyond any world, and short of what would hurt. */
const LONGEST = 8e6;

export class Joiner {
  private held = '';

  /** The whole message, or null while more is to come. */
  take(piece: string): string | null {
    const mark = piece[0];
    if (mark !== '+' && mark !== '=') return piece;
    this.held += piece.slice(1);
    if (this.held.length > LONGEST) this.held = '';
    if (mark === '+') return null;
    const whole = this.held;
    this.held = '';
    return whole;
  }
}

/* -------------------------------- For tests ------------------------ */

export interface Weather {
  /** Milliseconds one way, and how much that varies. */
  delay: number;
  jitter: number;
  /** Share of `quick` messages that never arrive. */
  loss: number;
}

/** Two ends of a pretend line, with a clock of its own. `tick(ms)` moves time on and delivers what is due. */
export function pretendLine(weather: Weather, random: () => number = Math.random): { near: Link; far: Link; tick(ms: number): void; bytes: { near: number; far: number } } {
  let clock = 0;
  let order = 0;
  let open = true;
  const due: Array<{ at: number; order: number; to: Link; message: Payload }> = [];
  const bytes = { near: 0, far: 0 };
  const end = (name: 'near' | 'far'): Link => {
    let lastSure = 0;
    const post = (message: Payload, at: number): void => {
      bytes[name] += typeof message === 'string' ? message.length : message.byteLength;
      if (open) due.push({ at, order: (order += 1), to: name === 'near' ? far : near, message });
    };
    const travel = (): number => clock + weather.delay + random() * weather.jitter;
    return {
      sure: (message) => post(message, (lastSure = Math.max(lastSure, travel()))),
      quick: (message) => (random() < weather.loss ? undefined : post(message, travel())),
      onMessage: () => undefined,
      onClose: () => undefined,
      close: () => {
        if (!open) return;
        open = false;
        near.onClose();
        far.onClose();
      },
    };
  };
  const near = end('near');
  const far = end('far');
  return {
    near,
    far,
    bytes,
    tick(ms) {
      clock += ms;
      const now = due.filter(({ at }) => at <= clock).sort((a, b) => a.at - b.at || a.order - b.order);
      for (const parcel of now) due.splice(due.indexOf(parcel), 1);
      for (const { to, message } of now) if (open) to.onMessage(message);
    },
  };
}
