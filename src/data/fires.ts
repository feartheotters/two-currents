/* ================================================================== */
/*  Torches, and the small fires set in the forest: how long they      */
/*  burn, how far they creep and what they do to whoever is near.      */
/*  Hours are game hours. One of them passes in 25 seconds.            */
/* ================================================================== */

export const TORCH = {
  /** From dusk to dawn. */
  hours: 12,
  /** With this little left, its bearer is told. */
  low: 1,
  /** A fire this near lights it, without the drill. */
  fromFire: 2.6,
} as const;

/** A fire in the leaves creeps outward in a thin low line, burns what has fallen, and dies for want of more. */
export const BLAZE = {
  /** How far from the one who sets it, in metres. */
  ahead: 1.15,
  /** How far it creeps, and how long it takes over it. It is quick at first and slower as it goes. */
  reach: 2.7,
  creeps: 3.2,
  slows: 1.5,
  /** The line of flame dies down in this time once it has gone as far as it goes, or when something puts it out. */
  fades: 0.5,
  quenched: 0.06,
  /** The heap in the middle burns on for this long, and sinks for the last part of it. */
  burns: 7,
  sinks: 1.2,
  catches: 0.25,
  /** The burnt ground stays to be seen for this long after. */
  scar: 30,
  /** How many one player may have alight, and how many burnt places are remembered. */
  atOnce: 3,
  kept: 16,
  /** Metres between two of them, and from a fire ring, a house or a canoe. */
  apart: 6,
  clear: 5,
  /** What it does to bare feet each time it is asked about, in the middle and on the line, and how wide each is. */
  burn: { middle: 4, line: 1, core: 0.5, width: 0.22, every: 20 },
  /** Animals keep this far from one. */
  scares: 9,
} as const;
