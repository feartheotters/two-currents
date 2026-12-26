/* ================================================================== */
/*  Seeded randomness (mulberry32). Every roll in the simulation goes  */
/*  through here. The generator position is saved in state.meta, so a  */
/*  loaded save continues the same sequence.                           */
/* ================================================================== */

export function mulberry32Step(position: number): { value: number; next: number } {
  const next = (position + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, next };
}

/** Stand-alone generator for world layout and tools. */
export function createRng(seed: number): () => number {
  let position = seed | 0;
  return () => {
    const step = mulberry32Step(position);
    position = step.next;
    return step.value;
  };
}

/** Anything with a saved generator position. GameState.meta fits. */
export interface RngHolder {
  rngState: number;
}

export function draw(holder: RngHolder): number {
  const step = mulberry32Step(holder.rngState);
  holder.rngState = step.next;
  return step.value;
}

export function chance(holder: RngHolder, probability: number): boolean {
  return draw(holder) < probability;
}

export function drawRange(holder: RngHolder, min: number, max: number): number {
  return min + draw(holder) * (max - min);
}

export function pick<T>(holder: RngHolder, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(draw(holder) * items.length))];
}

/** The only unseeded value: the seed of a brand-new game. */
export function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0;
}
