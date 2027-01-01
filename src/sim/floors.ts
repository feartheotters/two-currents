/* ================================================================== */
/*  Floors between people and things. The pier and the stilt houses    */
/*  stand on decks high over the river, and someone can swim, wade or  */
/*  paddle underneath. What is on the boards is then close by in plan, */
/*  but there is a floor in between.                                   */
/* ================================================================== */

import { distance } from './math';
import { deckAt } from './terrain';

/** A deck this far above someone's feet is over them, not under them. */
const OVER = 0.5;
/** Feet this far below a deck are not on it, nor on the step up to it. */
const BELOW = 1.1;
/** From the feet of someone beside a deck to the feet of a person on it, at most, for the two to talk or pass things. */
const PERSON_RISE = 2.1;
/** Out in the open and this far off, what is on a deck is somewhere to walk to. Nearer, it is overhead. */
const BESIDE = 4;

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Whether a point is below a deck, rather than on it or out in the open. */
export function isUnder({ x, y, z }: Point): boolean {
  const deck = deckAt(x, z);
  return deck !== null && deck > y + OVER;
}

/** Whether a deck keeps someone, whose feet are at `from`, from a thing or a person at `to`. */
export function floorBetween(from: Point, to: Point, person = false): boolean {
  const own = deckAt(from.x, from.z);
  if (isUnder(to)) return own !== null && !isUnder(from);
  const deck = deckAt(to.x, to.z);
  if (deck === null || from.y > deck - BELOW) return false;
  if (own !== null) return isUnder(from);
  return distance(from.x, from.z, to.x, to.z) < BESIDE && !(person && deck - from.y < PERSON_RISE);
}
