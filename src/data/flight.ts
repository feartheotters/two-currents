/* ================================================================== */
/*  What holds each kind of bird up. Its weight and its wings are      */
/*  given. How slowly it can fly, how tightly it can turn, how far it  */
/*  glides and how fast it beats its wings follow from those in        */
/*  sim/flight.ts, by the same sums that biologists use. The sources   */
/*  are in HANDOFF.md under "How birds fly".                           */
/* ================================================================== */

import type { ObjectType } from '../sim/types';
import type { Quarry } from './weapons';

export interface Wings {
  /** Kilograms, metres from tip to tip, and square metres of wing. The giant eagle's weight includes someone on its back. */
  mass: number;
  span: number;
  area: number;
  /** The most lift the wings give before they stall. Slotted, broad wings give more. */
  lift: number;
  /** Metres forward for each metre down, at best. */
  glide: number;
  /** How fast all its strength would take it straight up, in m/s, with nothing lost to the air. */
  power: number;
  /** The same for the few hard beats of a take-off. */
  burst: number;
  /** The steepest bank, and how fast it rolls into one, in radians. */
  bank: number;
  rolls: number;
  /** How hard it can brake with its wings and tail spread across the air, in m/s². */
  brake: number;
  /** Wings folded, it goes no faster than this. */
  fastest: number;
  /** How fast its feet may meet the ground. */
  lands: number;
}

export const WINGS = {
  /** Grown to nine metres. The nearest real bird is Argentavis: 7 m and about 70 kg. */
  eagle: { mass: 130, span: 8.9, area: 13, lift: 1.9, glide: 12, power: 4.9, burst: 9, bank: 0.98, rolls: 2.1, brake: 7, fastest: 26, lands: 3 },
  /** A scarlet macaw. */
  macaw: { mass: 1.05, span: 1.02, area: 0.17, lift: 1.6, glide: 7, power: 4.2, burst: 9, bank: 1.05, rolls: 7, brake: 10, fastest: 20, lands: 1.6 },
} as const satisfies Record<string, Wings>;

/** What the eagle can take off the ground, and what it weighs in kilograms. Anything not listed is left alone. A tapir weighs 200, and no wings like these could lift it. */
export const LOADS: Partial<Record<Quarry | 'person' | 'thing', number>> = { thing: 4, person: 60, howler: 8, otter: 28, caiman: 45, jaguar: 85 };

/** What lies about the towns in the open that it can take, and what each is once it has been taken. */
export const LOOSE: Partial<Record<ObjectType, string>> = { firewood: 'firewood', driftwood: 'firewood', pots: 'unfired_pot' };

/** From the feet of an animal, or the middle of it where that is what the sim keeps, up to where the talons close on it. */
export const GRIPS: Partial<Record<Quarry | 'person' | 'thing', number>> = { thing: 0.12, person: 1.42, howler: 0.28, otter: 0.12, caiman: 0.16, jaguar: 0.66 };

export const TALONS = {
  /** From the middle of the eagle down to the soles of its feet, held out to take something. */
  reach: 1.22,
  /** How well it has to know its rider before it stoops on what they point at. */
  trust: 0.6,
  /** How far off something may be, ahead and behind. What lies to the side is as good as this much farther, for each radian. */
  to: 75,
  behind: 34,
  aside: 0.9,
  /** It goes down once its prey is this nearly in front of it, in radians, and no steeper than this many metres down for each metre on. */
  lined: 0.6,
  steep: 0.9,
  /** Otherwise it goes round this far above its prey. */
  rounds: 7,
  /** Room that has to be open round something before it can be taken. */
  open: 0.9,
  /** Speed on the way down, and as its feet close. */
  stoops: 21,
  strikes: 13,
  /** How hard it pulls out of a stoop, in m/s². */
  pulls: 15,
  /** How near is a catch, along and up. */
  catches: 1.15,
  level: 0.95,
  /** Seconds before the catch that its legs swing forward. */
  reaches: 0.9,
  /** Seconds of hard climbing after a catch. */
  lifts: 1.6,
  /** What being carried off does to how someone feels about the rider. */
  snatched: -10,
  /** Seconds a stoop may take before it is given up. */
  patience: 20,
  /** What a fall costs an animal or a resident, as a share of what it would cost a player. They know how to land. */
  falls: 0.8,
  /** Seconds that an animal let go of on dry land runs, if it cannot live there. */
  scurries: 7,
} as const;
