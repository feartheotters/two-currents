/* ================================================================== */
/*  Things the flood lifts. Where each one is follows from the water   */
/*  level alone, so a save, a guest in co-op and a game that has       */
/*  skipped ahead all agree, and nothing has to be stored. As the      */
/*  river falls, things settle where they came from.                   */
/* ================================================================== */

import { type FloatRule, FLOATS, LOOSENS, SEAT_FLOATS, SINKS } from '../data/afloat';
import { PROP_USES } from '../data/uses';
import { getLayout } from './layout';
import { distance, smoothstep } from './math';
import { getSeats } from './repose';
import { standingHeight } from './state';
import { deckAt, groundHeight } from './terrain';
import { peakWaterLevel } from './water';

export interface Floating extends FloatRule {
  /** The id of the world object, or `seat_<index in getSeats()>`. */
  id: string;
  x: number;
  z: number;
  /** Height of what it stands on. */
  ground: number;
  /** Where the water carries it to, from its place. */
  toX: number;
  toZ: number;
}

/** Room kept round the end of a drift, from anything solid and from other floating things. */
const ROOM = 0.45;
const APART = 1.1;

let known: Map<string, Floating> | null = null;

/** Everything loose that the flood reaches, by id. */
export function getFloating(): ReadonlyMap<string, Floating> {
  if (known) return known;
  const { decor, colliders } = getLayout();
  const peak = peakWaterLevel();
  const all: Floating[] = [];
  const add = (id: string, x: number, z: number, rule: FloatRule | undefined): void => {
    const ground = standingHeight(x, z);
    if (rule && peak - ground > rule.start) all.push({ ...rule, id, x, z, ground, toX: 0, toZ: 0 });
  };
  decor.forEach(({ kind, x, z, lift }, index) => lift === 0 && add(`${PROP_USES[kind].type}_${index}`, x, z, FLOATS[kind]));
  getSeats().forEach(({ x, z, log }, index) => log !== null && add(`seat_${index}`, x, z, SEAT_FLOATS));

  // Each goes the way that is most open, and never onto a deck, a bank or another thing.
  const placed: Array<{ x: number; z: number }> = all.filter(({ drift }) => drift === 0);
  all.forEach((one, index) => {
    for (let far = one.drift; far > 0.3; far -= 0.3) {
      for (let turn = 0; turn < 12; turn += 1) {
        const angle = index * 2.4 + (turn / 12) * Math.PI * 2;
        const [toX, toZ] = [Math.sin(angle) * far, Math.cos(angle) * far];
        const [x, z] = [one.x + toX, one.z + toZ];
        if (deckAt(x, z) !== null || groundHeight(x, z) > one.ground + 0.1 || colliders.clearance(x, z) < ROOM) continue;
        if (placed.some((other) => distance(other.x, other.z, x, z) < APART)) continue;
        Object.assign(one, { toX, toZ });
        placed.push({ x, z });
        return;
      }
    }
    placed.push({ x: one.x, z: one.z });
  });
  known = new Map(all.map((one) => [one.id, one]));
  return known;
}

/** 0 while a thing stands on the ground, 1 once it floats freely. */
export function loosened({ ground, start }: Pick<Floating, 'ground' | 'start'>, level: number): number {
  return smoothstep(start, start + LOOSENS, level - ground);
}

/** How far a thing has been carried, or null if it still stands in its place. */
export function driftOf(id: string, level: number): { x: number; y: number; z: number } | null {
  const one = getFloating().get(id);
  const share = one ? loosened(one, level) : 0;
  // The hull rides on rollers: what counts is how far it has come up from where it lay.
  return one && share > 0 ? { x: one.toX * share, y: (level - one.ground - (one.drift === 0 ? one.start : one.draught)) * share, z: one.toZ * share } : null;
}

/** Height of what a pile of one kind of thing lies on: the ground or a floor, or the water over it if the thing floats. */
export function pileHeight(itemId: string, ground: number, level: number): number {
  return SINKS.has(itemId) ? ground : Math.max(ground, level);
}
