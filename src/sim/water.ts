/* ================================================================== */
/*  Water as a world system. The level is a function of the clock.     */
/*  Everything else (what floods, what can be waded, where a canoe     */
/*  floats, which routes are cut) is derived from level and terrain.   */
/* ================================================================== */

import { ROUTES } from '../data/places';
import { MOTOR, WATER } from '../data/rules';
import { clamp, pointAlong, polylineLength, type Vec2 } from './math';
import { groundHeight } from './terrain';

/* ------------------------------ Level ------------------------------ */

/** Water level at a time, in metres above the dawn river. `hours` counts from midnight of day 1. */
export function waterLevelAt(hours: number): number {
  let level = WATER.startLevel;
  const day = Math.floor(hours / 24);
  for (let d = 0; d < WATER.dailyRise.length; d += 1) {
    if (d < day) level += WATER.dailyRise[d];
    if (d === day) {
      const hour = hours - day * 24;
      const t = clamp((hour - WATER.riseStartHour) / (WATER.riseEndHour - WATER.riseStartHour), 0, 1);
      level += WATER.dailyRise[d] * t;
    }
  }
  // After the crest the river stands a while, then falls back slowly. It does not go all the way down in one season.
  const falling = hours - (floodPeakHours() + WATER.standHours);
  return falling > 0 ? Math.max(Math.min(level, WATER.restLevel), level - falling * WATER.fallPerHour) : level;
}

export function peakWaterLevel(): number {
  return WATER.startLevel + WATER.dailyRise.reduce((sum, rise) => sum + rise, 0);
}

/** Clock time (hours from midnight of day 1) at which the solstice flood crests. */
export function floodPeakHours(): number {
  return (WATER.peakDay - 1) * 24 + WATER.riseEndHour;
}

export type RiverTrend = 'rising' | 'night' | 'crest' | 'falling' | 'low';

/** What the river is doing at a time. */
export function riverTrend(hours: number): RiverTrend {
  const change = waterLevelAt(hours + 0.05) - waterLevelAt(hours);
  if (change > 1e-6) return 'rising';
  if (change < -1e-6) return 'falling';
  if (hours < floodPeakHours()) return 'night';
  return hours < floodPeakHours() + WATER.standHours ? 'crest' : 'low';
}

/* ------------------------------ Depth ------------------------------ */

export function depthAt(x: number, z: number, level: number): number {
  return level - groundHeight(x, z);
}

export function isFlooded(x: number, z: number, level: number): boolean {
  return depthAt(x, z, level) > 0.05;
}

/** A person on foot can cross water up to wading depth. */
export function canWade(x: number, z: number, level: number): boolean {
  return depthAt(x, z, level) <= MOTOR.wadeDepth;
}

/** A dugout needs enough water under it. */
export function canFloat(x: number, z: number, level: number): boolean {
  return depthAt(x, z, level) >= MOTOR.canoeDraft;
}

/* --------------------------- Route gating -------------------------- */

export type RouteMode = 'foot' | 'canoe';

export interface RouteStatus {
  open: boolean;
  /** Deepest water met along the route. */
  maxDepth: number;
  /** Shallowest water met along the route. */
  minDepth: number;
  /** True once any part of the route is under water. */
  submerged: boolean;
}

const grounds = new Map<readonly Vec2[], { low: number; high: number }>();

/** Lowest and highest ground along a route. */
function groundAlong(points: readonly Vec2[]): { low: number; high: number } {
  const known = grounds.get(points);
  if (known) return known;
  const length = polylineLength(points);
  const found = { low: Infinity, high: -Infinity };
  for (let along = 0; along <= length; along += 2) {
    const p = pointAlong(points, along);
    const h = groundHeight(p.x, p.z);
    found.low = Math.min(found.low, h);
    found.high = Math.max(found.high, h);
  }
  grounds.set(points, found);
  return found;
}

/** Whether a named route can be travelled at a water level, on foot or by canoe. */
export function routeStatus(routeId: string, level: number, mode: RouteMode): RouteStatus {
  const points = ROUTES[routeId];
  if (!points) return { open: false, maxDepth: 0, minDepth: 0, submerged: false };
  const { low, high } = groundAlong(points);
  const [min, max] = [level - high, level - low];
  const open = mode === 'foot' ? max <= MOTOR.wadeDepth : min >= MOTOR.canoeDraft;
  return { open, maxDepth: max, minDepth: min, submerged: max > 0.05 };
}
