/* ================================================================== */
/*  Fallen trunks, stumps and torn-up roots on the forest floor, where */
/*  it is made from scans (scans.ts). They are solid, so they are part */
/*  of the world and not only of the picture.                          */
/* ================================================================== */

import { ROUTES } from '../data/places';
import { gap } from '../data/planet';
import type { ColliderField } from './colliders';
import { smoothstep } from './math';

/** The piece of forest with a scanned floor: on the ridge trail, a short walk east of Itá-Mirim, above any flood. */
export const SCANNED = { x: -13, z: -145.2, reach: 25 };

/** 1 in the middle of it, 0 outside. Its edge is soft. */
export function scannedAt(x: number, z: number): number {
  return 1 - smoothstep(SCANNED.reach * 0.68, SCANNED.reach, Math.hypot(gap(x - SCANNED.x), z - SCANNED.z));
}

export type WoodKind = 'log' | 'stump' | 'roots';

export interface Deadwood {
  kind: WoodKind;
  x: number;
  z: number;
  /** Which way it is turned. A log lies along its own x. */
  yaw: number;
  scale: number;
}

/** Metres along the trail from the middle, metres to the left of it, turn from the trail's own line, and size. */
const PLACES: ReadonlyArray<readonly [WoodKind, along: number, aside: number, turn: number, scale: number]> = [
  ['log', 2.5, 5.2, 0.16, 1],
  ['roots', 5.4, 6.1, 2.2, 0.62],
  ['log', -12.5, -6.6, 0.95, 0.9],
  ['log', 13, 10.5, 2.5, 1.15],
  ['roots', -16, 9.5, 0.4, 0.75],
  ['stump', -4.6, 4.7, 0.5, 1.25],
  ['stump', 9.2, -5.6, 2.1, 1.4],
  ['stump', -14, 5.6, 4, 1],
];

export function listDeadwood(): Deadwood[] {
  const [from, to] = ROUTES.ridge;
  const line = Math.atan2(to.z - from.z, to.x - from.x);
  const [c, s] = [Math.cos(line), Math.sin(line)];
  return PLACES.map(([kind, along, aside, turn, scale]) => ({ kind, x: SCANNED.x + along * c - aside * s, z: SCANNED.z + along * s + aside * c, yaw: -line - turn, scale }));
}

/** Half a log's length, and how far from its line a body must stay. Measured on the scan. */
const LOG = { half: 1.75, r: 0.3 };
const ROUND = { stump: 0.5, roots: 1.45 } as const;

export function addDeadwood(colliders: ColliderField): void {
  for (const { kind, x, z, yaw, scale } of listDeadwood()) {
    if (kind === 'log') {
      const [dx, dz] = [Math.cos(yaw) * LOG.half * scale, -Math.sin(yaw) * LOG.half * scale];
      colliders.add({ kind: 'segment', ax: x - dx, az: z - dz, bx: x + dx, bz: z + dz, r: LOG.r * scale });
    } else colliders.add({ kind: 'circle', x, z, r: ROUND[kind] * scale });
  }
}
