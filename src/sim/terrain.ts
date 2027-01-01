/* ================================================================== */
/*  Terrain: one pure height function for the whole world, plus the    */
/*  raised decks of the stilt port. The mesh, collision, nav and       */
/*  flood gating all read these same functions. The first valley has   */
/*  its own shape. Beyond it: rolling forest, the two rivers, and the  */
/*  places in data/regions. Every function takes any x and z, and      */
/*  brings them back into the world.                                   */
/* ================================================================== */

import { BASIN, BLUFF, ISLAND, PORT, ROUTES, TRAILS, VALLEY_ROUTES } from '../data/places';
import { gap, VALLEY_HALF, wrap } from '../data/planet';
import { REGIONS } from '../data/regions';
import type { GroundLook, Region } from '../data/regions/types';
import { blackwaterAt, clearwaterAt, halfWidth, WEST_HOLLOW } from '../data/rivers';
import { boulderTop } from './boulders';
import { clamp, distance, fbm, lerp, polylineDistance, roundFbm, smoothstep, type Vec2 } from './math';
import { troddenAt, type Trodden } from './trodden';

const RIVER_BED = -3.6;

/* ------------------------------ Masks ------------------------------ */

function ellipseMask(x: number, z: number, cx: number, cz: number, rx: number, rz: number, inner: number, outer: number): number {
  const d = Math.hypot((x - cx) / rx, (z - cz) / rz);
  return 1 - smoothstep(inner, outer, d);
}

function discMask(x: number, z: number, cx: number, cz: number, inner: number, outer: number): number {
  return 1 - smoothstep(inner, outer, distance(x, z, cx, cz));
}

/** Metres over which the valley gives way to the land beyond it. */
const BORDER = 60;

/** 1 in the first valley, 0 well outside it. */
function inValley(x: number, z: number): number {
  return 1 - smoothstep(VALLEY_HALF, VALLEY_HALF + BORDER, Math.max(Math.abs(x), Math.abs(z)));
}

/** 0 on dry land, 1 in open river. */
export function riverMask(atX: number, atZ: number): number {
  const [x, z] = [wrap(atX), wrap(atZ)];
  const valley = inValley(x, z);
  return valley === 1 ? valleyRiver(x, z) : lerp(wildRiver(x, z), valleyRiver(x, z), valley);
}

/** Metres from the edge of the nearer river's deep water, and whether that river is the clear one. Below 0 in it. Good beyond the valley only. */
export function riverSide(x: number, z: number): { away: number; clear: boolean } {
  const black = Math.abs(gap(z - blackwaterAt(x))) - halfWidth(x);
  const clear = Math.abs(gap(x - clearwaterAt(z))) - halfWidth(z);
  return clear < black ? { away: clear, clear: true } : { away: black, clear: false };
}

function wildRiver(x: number, z: number): number {
  return 1 - smoothstep(-8, 22, riverSide(x, z).away);
}

/** Two rivers meet in the confluence basin. */
function valleyRiver(x: number, z: number): number {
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

/** The places that change the ground at a point. */
function regionsAt(x: number, z: number): Region[] {
  return REGIONS.filter((region) => {
    const [dx, dz] = [gap(x - region.x), gap(z - region.z)];
    return dx * dx + dz * dz < region.reach * region.reach;
  });
}

interface Way {
  points: readonly Vec2[];
  cx: number;
  cz: number;
  rx: number;
  rz: number;
}

function boxed(points: readonly Vec2[]): Way {
  const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { points, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2 };
}

/** One box for each stretch of a trail, so that most of a long way is ruled out without measuring it. */
const stretches = (points: readonly Vec2[]): Way[] => points.slice(1).map((to, i) => boxed([points[i], to]));

/** Metres to the nearest of these ways, or `within` if none is nearer than that. */
function nearestWay(ways: readonly Way[], x: number, z: number, within: number): number {
  let best = within;
  for (const way of ways) {
    if (Math.abs(gap(x - way.cx)) > way.rx + best || Math.abs(gap(z - way.cz)) > way.rz + best) continue;
    best = Math.min(best, polylineDistance(x, z, way.points));
  }
  return best;
}

const HOLLOW = stretches(WEST_HOLLOW.points);
const FAR_WAYS = TRAILS.filter((name) => !VALLEY_ROUTES[name]).flatMap((name) => stretches(ROUTES[name]));
const ALL_WAYS = TRAILS.flatMap((name) => stretches(ROUTES[name]));

/** Metres to the nearest trail, or `within` if there is none that near. */
export function trailDistance(x: number, z: number, within: number): number {
  return nearestWay(ALL_WAYS, x, z, within);
}

/** As `trailDistance`, for the trails that lead out of the first valley and on. */
export function farTrailDistance(x: number, z: number, within: number): number {
  return nearestWay(FAR_WAYS, x, z, within);
}

/** Trails beyond the valley are banked up to here, so the flood at its height leaves them dry. */
const DRY_WAY = 3.3;

/** The land beyond the first valley. */
function wildHeight(x: number, z: number): number {
  const rough = roundFbm(x, z, 82, 3);
  const fine = roundFbm(x, z, 14.3, 11);
  let h = 6 + roundFbm(x, z, 275, 29) * 4.4 + rough * 1.3 + fine * 0.22;
  const { away } = riverSide(x, z);
  // Along the rivers lie low flats that the flood takes, wide in some reaches and missing in others.
  const flats = smoothstep(-0.25, 0.3, roundFbm(x, z, 220, 47));
  h = lerp(h, 0.5 + fine * 0.3, flats * (1 - smoothstep(35, 95, away)));
  const hollow = nearestWay(HOLLOW, x, z, WEST_HOLLOW.half + 22);
  h = lerp(h, WEST_HOLLOW.height + fine * 0.3, 1 - smoothstep(WEST_HOLLOW.half, WEST_HOLLOW.half + 22, hollow));
  h = lerp(h, RIVER_BED, 1 - smoothstep(-8, 22, away));
  for (const region of regionsAt(x, z)) if (region.shape) h = region.shape(h, gap(x - region.x), gap(z - region.z), rough, fine);
  const way = farTrailDistance(x, z, 12);
  return way < 12 ? lerp(h, Math.max(h, DRY_WAY), 1 - smoothstep(3, 12, way)) : h;
}

/** Metres between the corners of the ground as it is drawn near the camera. Goes evenly into a patch of it (view/terrainMesh.ts). */
export const GROUND_CELL = 50 / 27;
/** Heights already worked out at corners on bare stone, of which there are few. */
const corners = new Map<number, number>();

function cornerHeight(i: number, j: number): number {
  const key = i * 100003 + j;
  const known = corners.get(key);
  if (known !== undefined) return known;
  const h = smoothHeight(wrap(i * GROUND_CELL), wrap(j * GROUND_CELL));
  corners.set(key, h);
  return h;
}

/** How much of the ground at a point is bare stone, 0 to 1. */
export function bareRock(atX: number, atZ: number): number {
  const [x, z] = [wrap(atX), wrap(atZ)];
  return regionsAt(x, z).reduce((most, region) => Math.max(most, region.look?.(gap(x - region.x), gap(z - region.z)).rock ?? 0), 0);
}

/**
 * Height of the bare ground at a point, in metres. Water level 0 is the dawn river.
 * A cliff bends so sharply that its drawn faces would stand up to a metre off the true curve, and people would sink into
 * them. So on bare stone the ground is those flat faces.
 */
export function groundHeight(atX: number, atZ: number): number {
  const [x, z] = [wrap(atX), wrap(atZ)];
  const valley = inValley(x, z);
  if (valley === 1 || bareRock(x, z) <= 0.02) return smoothHeight(x, z, valley);
  const [i, j] = [Math.floor(x / GROUND_CELL + 1e-6), Math.floor(z / GROUND_CELL + 1e-6)];
  const [u, v] = [Math.max(0, x / GROUND_CELL - i), Math.max(0, z / GROUND_CELL - j)];
  const [east, south] = [cornerHeight(i + 1, j), cornerHeight(i, j + 1)];
  if (u + v <= 1) {
    const here = cornerHeight(i, j);
    return here + u * (east - here) + v * (south - here);
  }
  const far = cornerHeight(i + 1, j + 1);
  return far + (1 - u) * (south - far) + (1 - v) * (east - far);
}

function smoothHeight(x: number, z: number, valley = inValley(x, z)): number {
  if (valley === 1) return valleyHeight(x, z);
  return valley === 0 ? wildHeight(x, z) : lerp(wildHeight(x, z), valleyHeight(x, z), valley);
}

function valleyHeight(x: number, z: number): number {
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
  h = lerp(h, RIVER_BED, valleyRiver(x, z));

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
export function deckAt(atX: number, atZ: number): number | null {
  const [x, z] = [wrap(atX), wrap(atZ)];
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
 * (within `stepUp`), so you can walk under the stilts but not pop up through the floor. The same goes for the top of a boulder.
 */
export function surfaceHeight(x: number, z: number, bodyY: number, stepUp: number): number {
  const ground = groundHeight(x, z);
  const deck = deckAt(x, z);
  const floor = deck !== null && deck <= bodyY + stepUp && deck > ground ? deck : ground;
  const stone = boulderTop(x, z);
  return stone !== null && stone <= bodyY + stepUp && stone > floor ? stone : floor;
}

/* ------------------------------ Zones ------------------------------ */

export interface GroundBlend {
  /** Swept red earth: plaza, trails, town ground. */
  earth: number;
  /** Wet banks and the flood forest floor. */
  mud: number;
  /** Earth bleached to sand or salt. */
  pale: number;
  /** Bare stone. Counts as earth too. */
  rock: number;
  /** How the town's people use it (trodden.ts). All 0 outside the hill town. */
  use: Trodden;
}

/** Texture weights for the ground at a point. The remainder is forest floor. `height` saves working it out again. */
export function groundBlend(x: number, z: number, height = groundHeight(x, z)): GroundBlend {
  const path = 1 - smoothstep(1.4, 3.6, trailDistance(x, z, 4));
  const use = troddenAt(x, z);
  const town = discMask(x, z, BLUFF.x, BLUFF.z, BLUFF.palisadeRadius - 6, BLUFF.palisadeRadius + 2) * (1 - use.weeds * 0.8);
  const landing = discMask(x, z, PORT.x, PORT.z, 16, 28);
  let bare = 0;
  let pale = 0;
  let rock = 0;
  for (const region of regionsAt(x, z)) {
    const look: GroundLook = region.look?.(gap(x - region.x), gap(z - region.z)) ?? {};
    bare = Math.max(bare, look.earth ?? 0);
    pale = Math.max(pale, look.pale ?? 0);
    rock = Math.max(rock, look.rock ?? 0);
  }
  const earth = Math.max(path, town, landing * 0.85, bare, pale, rock);
  const low = 1 - smoothstep(0.9, 2.4, height);
  return { earth, mud: clamp(low * (1 - earth), 0, 1), pale, rock: rock * (1 - path * 0.6), use };
}

/** How much of the usual forest grows at a point, 0 to 1. */
export function forestAt(x: number, z: number): number {
  return regionsAt(x, z).reduce((least, region) => Math.min(least, region.forest?.(gap(x - region.x), gap(z - region.z)) ?? 1), 1);
}
