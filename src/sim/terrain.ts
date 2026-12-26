/* ================================================================== */
/*  Terrain: one pure height function for the whole map, plus the      */
/*  raised decks of the stilt port. The mesh, collision, nav and       */
/*  flood gating all read these same functions.                        */
/* ================================================================== */

import { BASIN, BLUFF, ISLAND, PORT, ROUTES, TRAILS, WORLD_HALF } from '../data/places';
import { clamp, distance, fbm, lerp, polylineDistance, smoothstep } from './math';

const RIVER_BED = -3.6;

/* ------------------------------ Masks ------------------------------ */

function ellipseMask(x: number, z: number, cx: number, cz: number, rx: number, rz: number, inner: number, outer: number): number {
  const d = Math.hypot((x - cx) / rx, (z - cz) / rz);
  return 1 - smoothstep(inner, outer, d);
}

function discMask(x: number, z: number, cx: number, cz: number, inner: number, outer: number): number {
  return 1 - smoothstep(inner, outer, distance(x, z, cx, cz));
}

/** 0 on dry land, 1 in open river. Two rivers meet in the confluence basin. */
export function riverMask(x: number, z: number): number {
  const southBank = 212 + 10 * Math.sin(x * 0.02);
  const eastBank = 226 + 9 * Math.sin(z * 0.025);
  const south = smoothstep(southBank - 22, southBank + 8, z);
  const east = smoothstep(eastBank - 22, eastBank + 8, x);
  const basin = discMask(x, z, BASIN.x, BASIN.z, BASIN.inner, BASIN.outer);
  return Math.max(south, east, basin);
}

/** The ditch ring outside the palisade, left open at the south and east gates. */
function ditchDepth(x: number, z: number): number {
  const d = distance(x, z, BLUFF.x, BLUFF.z);
  const ring = 1 - smoothstep(1.2, 3.2, Math.abs(d - BLUFF.ditchRadius));
  if (ring <= 0) return 0;
  const nearSouthGate = Math.abs(x - BLUFF.x) < 7 && z > BLUFF.z;
  const nearEastGate = Math.abs(z - BLUFF.z) < 7 && x > BLUFF.x;
  return nearSouthGate || nearEastGate ? 0 : ring * 1.3;
}

/* --------------------------- Ground height ------------------------- */

/** Height of the bare ground at a point, in metres. Water level 0 is the dawn river. */
export function groundHeight(x: number, z: number): number {
  const rough = fbm(x * 0.012, z * 0.012);
  const fine = fbm(x * 0.07 + 40, z * 0.07 - 12);
  let h = 4.6 + rough * 1.3 + fine * 0.22;

  // Lowlands: the flood forest between the towns, the portage flats, the port's landing.
  h = lerp(h, 0.15 + fine * 0.2, ellipseMask(x, z, -150, 35, 100, 120, 0.75, 1.15));
  h = lerp(h, 0.2 + fine * 0.2, ellipseMask(x, z, -270, 45, 85, 118, 0.75, 1.15));
  h = lerp(h, 1.3 + fine * 0.15, ellipseMask(x, z, -25, 165, 125, 42, 0.7, 1.1));
  h = lerp(h, 1.6, discMask(x, z, PORT.x, PORT.z, PORT.padRadius - 12, PORT.padRadius));
  h = lerp(h, -0.7, discMask(x, z, PORT.bayX, PORT.bayZ, PORT.bayRadius - 12, PORT.bayRadius));
  // A shallow creek through the levee joins the port bay to the flood forest.
  const creek = 1 - smoothstep(3.5, 10, polylineDistance(x, z, ROUTES.igapo_channel));
  h = lerp(h, Math.min(h, 0.3), creek);
  h = lerp(h, RIVER_BED, riverMask(x, z));

  // High ground: the bluff, the ridge trail, the island.
  const bluff = discMask(x, z, BLUFF.x, BLUFF.z, BLUFF.flatRadius, BLUFF.flatRadius + BLUFF.fall);
  h = lerp(h, BLUFF.height + fine * 0.12, bluff) - ditchDepth(x, z);
  const ridge = 1 - smoothstep(12, 40, polylineDistance(x, z, ROUTES.ridge));
  h = lerp(h, Math.max(h, 6.8 + rough * 0.8), ridge);
  h = lerp(h, ISLAND.height + fine * 0.2, discMask(x, z, ISLAND.x, ISLAND.z, ISLAND.flatRadius, ISLAND.flatRadius + ISLAND.fall));

  // Raised crossings: the old causeway and the gravel ford.
  const causeway = 1 - smoothstep(2.6, 6.5, polylineDistance(x, z, ROUTES.causeway));
  h = lerp(h, Math.max(h, 0.9), causeway);
  const ford = 1 - smoothstep(4, 12, polylineDistance(x, z, ROUTES.ford));
  h = lerp(h, Math.max(h, 0.5), ford);
  return h;
}

/* ------------------------------ Decks ------------------------------ */

/** A raised walkable rectangle. `y0`/`y1` are the heights at the low and high end of `axis`. */
export interface Deck {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  axis: 'x' | 'z';
}

const decks: Deck[] = [];

export function registerDeck(deck: Deck): void {
  decks.push(deck);
}

export function listDecks(): readonly Deck[] {
  return decks;
}

function deckHeight(deck: Deck, x: number, z: number): number {
  if (deck.y0 === deck.y1) return deck.y0;
  const t = deck.axis === 'z' ? (z - deck.z0) / (deck.z1 - deck.z0) : (x - deck.x0) / (deck.x1 - deck.x0);
  return lerp(deck.y0, deck.y1, clamp(t, 0, 1));
}

/** Height of the top deck at a point, or null when there is none. */
export function deckAt(x: number, z: number): number | null {
  let top: number | null = null;
  for (const deck of decks) {
    if (x < deck.x0 || x > deck.x1 || z < deck.z0 || z > deck.z1) continue;
    const y = deckHeight(deck, x, z);
    if (top === null || y > top) top = y;
  }
  return top;
}

/**
 * Height a body stands on. A deck counts only if the body is already level with it
 * (within `stepUp`), so you can walk under the stilts but not pop up through the floor.
 */
export function surfaceHeight(x: number, z: number, bodyY: number, stepUp: number): number {
  const ground = groundHeight(x, z);
  const deck = deckAt(x, z);
  return deck !== null && deck <= bodyY + stepUp && deck > ground ? deck : ground;
}

/* ------------------------------ Zones ------------------------------ */

export interface GroundBlend {
  /** Swept red earth: plaza, trails, town ground. */
  earth: number;
  /** Wet banks and the flood forest floor. */
  mud: number;
}

/** Texture weights for the ground at a point. The remainder is forest floor. */
export function groundBlend(x: number, z: number): GroundBlend {
  let trail = Infinity;
  for (const name of TRAILS) trail = Math.min(trail, polylineDistance(x, z, ROUTES[name]));
  const path = 1 - smoothstep(1.4, 3.6, trail);
  const town = discMask(x, z, BLUFF.x, BLUFF.z, BLUFF.palisadeRadius - 6, BLUFF.palisadeRadius + 2);
  const landing = discMask(x, z, PORT.x, PORT.z, 16, 28);
  const earth = Math.max(path, town, landing * 0.85);
  const low = 1 - smoothstep(0.9, 2.4, groundHeight(x, z));
  return { earth, mud: clamp(low * (1 - earth), 0, 1) };
}

export function insideWorld(x: number, z: number, margin = 4): boolean {
  return Math.abs(x) <= WORLD_HALF - margin && Math.abs(z) <= WORLD_HALF - margin;
}
