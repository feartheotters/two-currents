/* ================================================================== */
/*  The shape of the two kinds of roof, as plain maths. The house      */
/*  builder lays thatch on it, and the camera uses it to stay under    */
/*  the roof when its person is indoors.                               */
/* ================================================================== */

import { buildingAt, type BuildingDef } from '../sim/layout';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ------------------------------ Maloca ----------------------------- */

export const MALOCA = {
  ridge: 6.4,
  /** The ridge runs this share of the half length each way. */
  ridgeReach: 0.5,
  eave: 1.35,
  overhang: 0.75,
  /** Eave height over a door, and half the width of the doorway. */
  doorEave: 2.5,
  doorHalf: 1.2,
  doorHeight: 2.15,
  /** Cross beams, and the clear height a camera has under them. */
  beams: 2.78,
  headroom: 2.4,
} as const;

/** Eave height round the oval: low everywhere, lifted like an eyebrow over the two doors. */
export function malocaEave(angle: number, halfLength: number): number {
  const along = Math.abs(Math.cos(angle)) * halfLength;
  return mix(MALOCA.doorEave, MALOCA.eave, smooth(0.9, 3.6, along));
}

/** A point on the thatch in building space. `angle` goes round the oval, `t` from eave (0) to ridge (1). */
export function malocaRoofPoint(b: BuildingDef, angle: number, t: number): Point3 {
  const bulge = Math.sin(t * Math.PI) * 0.55;
  const rx = mix(b.halfLength + MALOCA.overhang, b.halfLength * MALOCA.ridgeReach, t) + bulge;
  const rz = mix(b.halfWidth + MALOCA.overhang, 0, t) + bulge;
  return { x: Math.cos(angle) * rx, y: mix(malocaEave(angle, b.halfLength), MALOCA.ridge, Math.pow(t, 0.8)), z: Math.sin(angle) * rz };
}

function malocaRoofHeight(b: BuildingDef, lx: number, lz: number): number {
  // Rings shrink as they climb, so search for the ring that passes through this spot.
  let low = 0;
  let high = 1;
  let angle = 0;
  for (let i = 0; i < 12; i += 1) {
    const t = (low + high) / 2;
    const bulge = Math.sin(t * Math.PI) * 0.55;
    const rx = mix(b.halfLength + MALOCA.overhang, b.halfLength * MALOCA.ridgeReach, t) + bulge;
    const rz = mix(b.halfWidth + MALOCA.overhang, 0, t) + bulge;
    angle = Math.atan2(lz / rz, lx / rx);
    if ((lx / rx) ** 2 + (lz / rz) ** 2 > 1) high = t;
    else low = t;
  }
  return malocaRoofPoint(b, angle, low).y;
}

/* ---------------------------- Stilt house -------------------------- */

export const HOUSE = {
  ridge: 3.75,
  eave: 1.8,
  /** How far the roof passes the walls: at the ends, and at the sides. */
  endOverhang: 0.6,
  sideOverhang: 0.75,
  wall: 1.58,
  doorHalf: 0.85,
  doorHeight: 1.98,
  beams: 2.06,
  headroom: 1.84,
} as const;

/** `u` runs along the ridge, `t` from eave (0) to ridge (1), `side` is -1 or 1. Old thatch sags a little. */
export function houseRoofPoint(b: BuildingDef, u: number, t: number, side: number): Point3 {
  const length = b.halfLength + HOUSE.endOverhang;
  const sag = 0.1 * (1 - (u / length) ** 2) * t + 0.05 * Math.sin(t * Math.PI);
  return { x: u, y: mix(HOUSE.eave, HOUSE.ridge, t) - sag, z: side * (b.halfWidth + HOUSE.sideOverhang) * (1 - t) };
}

/* -------------------------------- Lean-to -------------------------- */

/** The shelter raised on the island: low at the back, high at the open side (+z), a hand wider than its rafters. */
export const LEAN_TO = { halfWidth: 1.62, back: -1.4, front: 1.3 } as const;

export function leanToHeight(z: number): number {
  return 1.08 + (z + 1.25) * 0.4;
}

/* -------------------------------- Both ----------------------------- */

/** World to building space. */
export function toLocal(b: BuildingDef, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(b.theta);
  const s = Math.sin(b.theta);
  return { x: (x - b.x) * c + (z - b.z) * s, z: -(x - b.x) * s + (z - b.z) * c };
}

/** Height of the thatch over a spot in building space, above the floor. */
export function roofHeight(b: BuildingDef, lx: number, lz: number): number {
  if (b.kind === 'maloca') return malocaRoofHeight(b, lx, lz);
  const across = Math.min(1, Math.abs(lz) / (b.halfWidth + HOUSE.sideOverhang));
  return houseRoofPoint(b, lx, 1 - across, 1).y;
}

/** World height a camera should stay below in this house, so no beam crosses the view. */
export function headroom(b: BuildingDef): number {
  return b.floorY + (b.kind === 'maloca' ? MALOCA.headroom : HOUSE.headroom);
}

/** True when a world point is in the room: inside the walls and below the thatch. */
export function underRoof(b: BuildingDef, x: number, y: number, z: number, margin = 0): boolean {
  if (buildingAt(x, z, y) !== b) return false;
  const local = toLocal(b, x, z);
  return y - b.floorY < roofHeight(b, local.x, local.z) - margin;
}

/** True when a world point is in the open doorway, where a view may pass in or out. */
export function inDoorway(b: BuildingDef, x: number, y: number, z: number): boolean {
  const local = toLocal(b, x, z);
  const [half, height] = b.kind === 'maloca' ? [MALOCA.doorHalf, MALOCA.doorHeight] : [HOUSE.doorHalf, HOUSE.doorHeight];
  const beyond = Math.abs(local.z) - b.halfWidth;
  return Math.abs(local.x) < half - 0.15 && y - b.floorY < height - 0.1 && beyond > -0.4;
}
