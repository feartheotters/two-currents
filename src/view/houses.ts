/* ================================================================== */
/*  The two kinds of house. Malocas: a cane wall round an oval, a      */
/*  timber frame, and palm thatch laid in overlapping courses. Stilt   */
/*  houses: woven mat walls with an air gap under a pitched roof.      */
/*  Shapes are in building space: x along the house, floor at y = 0.   */
/* ================================================================== */

import * as THREE from 'three';
import type { BuildingDef } from '../sim/layout';
import { Batch, Surface3, chance, lashing, mergeIndexed, log, tube, v3, type Rgb } from './geo';
import type { Stuff } from './materials';
import { HOUSE, MALOCA, houseRoofPoint, malocaRoofPoint, roofHeight, type Point3 } from './roofShape';

/** Colours for wood by age and smoke. */
export const WOOD = { smoked: '#6b5038', weathered: '#9c8467', fresh: '#c39b6a', cut: '#c9a878' } as const;

const toVector = (p: Point3): THREE.Vector3 => new THREE.Vector3(p.x, p.y, p.z);

/* ------------------------------ Thatch ----------------------------- */

/** A roof as the thatcher sees it: `s` goes along the eave (0 to 1), `t` up the slope (0 to 1). */
export interface Slope {
  at(s: number, t: number): Point3;
  /** The eave joins up with itself. */
  closed: boolean;
}

/** Old thatch goes grey where the rain hits it and stays gold where it does not. */
function weathering(p: THREE.Vector3, course: number): Rgb {
  const patch = 0.5 + 0.5 * Math.sin(p.x * 0.9 + course * 1.7) * Math.cos(p.z * 1.1 - course * 0.6);
  const fine = chance(Math.round(p.x * 3) + Math.round(p.z * 3) * 7 + course * 13);
  const light = 0.94 + 0.2 * patch + 0.14 * fine;
  return [light * 1.04, light * (0.98 - patch * 0.02), light * (0.88 + patch * 0.16)];
}

function slopeFrame(slope: Slope, s: number, t: number): { point: THREE.Vector3; down: THREE.Vector3; out: THREE.Vector3 } {
  const step = 0.02;
  const from = Math.min(t, 1 - step);
  const point = toVector(slope.at(s, t));
  const down = toVector(slope.at(s, from)).sub(toVector(slope.at(s, from + step))).normalize();
  const near = slope.closed ? s - step : Math.max(0, s - step);
  const far = slope.closed ? s + step : Math.min(1, s + step);
  const along = toVector(slope.at(far, Math.min(t, 0.96))).sub(toVector(slope.at(near, Math.min(t, 0.96)))).normalize();
  const out = new THREE.Vector3().crossVectors(down, along).normalize();
  if (out.y < 0) out.negate();
  return { point, down, out };
}

interface CourseOptions {
  segments: number;
  /** Metres of slope from one course to the next. */
  spacing: number;
  slopeLength: number;
  eaveLength: number;
  seed: number;
}

/** Hanging palm leaves in overlapping rows, each row standing a little proud of the one below. */
export function thatchCourses(slope: Slope, options: CourseOptions): THREE.BufferGeometry {
  const { segments, spacing, slopeLength, eaveLength, seed } = options;
  const surface = new Surface3();
  const rows = Math.max(3, Math.round(slopeLength / spacing));
  // Three layers at the eave make it look as thick as it is.
  const courses = [
    { t: 0, hang: 0.4, lift: 0.0 },
    { t: 0.004, hang: 0.33, lift: 0.055 },
    { t: 0.012, hang: 0.25, lift: 0.11 },
    ...Array.from({ length: rows - 1 }, (_, i) => ({ t: (i + 1) / rows, hang: 0.17, lift: 0.1 })),
  ];
  courses.forEach(({ t, hang, lift }, course) => {
    const reach = Math.min(1, t + (spacing * 1.5) / slopeLength);
    const span = eaveLength * (toVector(slope.at(0.25, t)).distanceTo(toVector(slope.at(0.75, t))) / toVector(slope.at(0.25, 0)).distanceTo(toVector(slope.at(0.75, 0))));
    const tiles = Math.max(1, Math.round((slope.closed ? span : eaveLength) / 1.5));
    const slide = chance(seed + course * 3.7);
    let previous: [number, number] | null = null;
    for (let i = 0; i <= segments; i += 1) {
      const s = i / segments;
      const ragged = (chance(seed + course * 17 + (i % segments) * 1.3) - 0.5) * 0.07;
      const low = slopeFrame(slope, s, t);
      const high = slopeFrame(slope, s, reach);
      const tint = weathering(low.point, course);
      // Leaves tip outward at their ends, so rows catch the light along their lower edge.
      const facing = low.out.clone().addScaledVector(low.down, 0.25).normalize();
      const foot = low.point.addScaledVector(low.down, hang + ragged).addScaledVector(low.out, lift + 0.02);
      const head = high.point.addScaledVector(high.out, 0.012);
      const u = s * tiles + slide;
      const now: [number, number] = [surface.vertex(foot.x, foot.y, foot.z, u, 0, tint, facing), surface.vertex(head.x, head.y, head.z, u, 1, tint, high.out)];
      if (previous) surface.quad(previous[0], now[0], now[1], previous[1]);
      previous = now;
    }
  });
  return surface.build();
}

/** The solid roof under the leaves. It throws the shadow, and it is what you see from indoors. */
export function thatchSkin(slope: Slope, segments: number, rings: number, tilesAlong: number, tilesUp: number, tone = 1): THREE.BufferGeometry {
  const surface = new Surface3();
  for (let i = 0; i <= segments; i += 1) {
    for (let r = 0; r <= rings; r += 1) {
      const p = slope.at(i / segments, r / rings);
      surface.vertex(p.x, p.y, p.z, (i / segments) * tilesAlong, (r / rings) * tilesUp, (0.95 - 0.25 * (r / rings)) * tone);
    }
  }
  for (let i = 0; i < segments; i += 1) for (let r = 0; r < rings; r += 1) surface.quad(i * (rings + 1) + r, (i + 1) * (rings + 1) + r, (i + 1) * (rings + 1) + r + 1, i * (rings + 1) + r + 1);
  return surface.build();
}

/** Leaves folded over the ridge, a pole to hold them down, and crossed pegs through it. */
function ridgeCap(into: Batch<Stuff>, from: number, to: number, height: (x: number) => number, slopeDrop: number, seed: number): void {
  const surface = new Surface3();
  const steps = 14;
  const width = 0.62;
  for (const side of [-1, 1]) {
    for (let layer = 0; layer < 2; layer += 1) {
      let previous: [number, number] | null = null;
      for (let i = 0; i <= steps; i += 1) {
        const x = from + ((to - from) * i) / steps;
        const y = height(x) + 0.13 - layer * 0.02;
        const reach = width + layer * 0.26 + (chance(seed + i + layer * 9 + side * 3) - 0.5) * 0.08;
        const drop = Math.sin(slopeDrop) * reach;
        const out = Math.cos(slopeDrop) * reach;
        const facing = v3(0, Math.cos(slopeDrop), side * Math.sin(slopeDrop));
        const tint = weathering(v3(x, y, side), 40 + layer);
        const u = ((x - from) / 1.5) + layer * 0.37 + (side > 0 ? 0.2 : 0);
        const now: [number, number] = [surface.vertex(x, y - drop, side * out, u, 0, tint, facing), surface.vertex(x, y, 0, u, 0.86, tint, v3(0, 1, side * 0.3).normalize())];
        if (previous) surface.quad(previous[0], now[0], now[1], previous[1]);
        previous = now;
      }
    }
  }
  into.add('fringe', surface.build());
  const crest = Array.from({ length: 7 }, (_, i) => {
    const x = from + 0.1 + ((to - from - 0.2) * i) / 6;
    return v3(x, height(x) + 0.17, 0);
  });
  into.add('timber', tube(crest, 0.05, { color: WOOD.weathered, seed, ends: WOOD.cut }));
  for (let x = from + 0.45; x < to - 0.2; x += 0.95) {
    const lean = (chance(seed + x) - 0.5) * 0.1;
    for (const side of [-1, 1]) into.add('timber', log(v3(x + lean, height(x) - 0.2, side * 0.34), v3(x - lean, height(x) + 0.5, -side * 0.22), 0.026, { sides: 5, color: WOOD.weathered, seed: x * side, ends: WOOD.cut }));
  }
}

/* ------------------------------ Maloca ----------------------------- */

function malocaSlope(b: BuildingDef): Slope {
  return { closed: true, at: (s, t) => malocaRoofPoint(b, s * Math.PI * 2, t) };
}

const wallPoint = (b: BuildingDef, angle: number, out = 0): THREE.Vector3 => v3(Math.cos(angle) * (b.halfLength + out), 0, Math.sin(angle) * (b.halfWidth + out));

/** Upright canes from the ground to the thatch, in two curved halves with a doorway between them. */
function malocaWall(into: Batch<Stuff>, b: BuildingDef, segments: number, detail: boolean): void {
  const surface = new Surface3();
  const stop = Math.acos(MALOCA.doorHalf / b.halfLength);
  for (const turn of [0, Math.PI]) {
    let run = 0;
    let previous: [number, number, number] | null = null;
    let last: THREE.Vector3 | null = null;
    const line: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i += 1) {
      const angle = turn - stop + (2 * stop * i) / segments;
      const p = wallPoint(b, angle);
      line.push(p);
      if (last) run += p.distanceTo(last);
      last = p;
      const top = roofHeight(b, p.x, p.z) - 0.02;
      const out = v3(Math.cos(angle) / b.halfLength, 0, Math.sin(angle) / b.halfWidth).normalize();
      // Splashed and dark at the foot, shaded under the eave.
      const now: [number, number, number] = [surface.vertex(p.x, -0.2, p.z, run / 1.7, -0.06, [0.42, 0.36, 0.32], out), surface.vertex(p.x, 0.42, p.z, run / 1.7, 0.31, [0.92, 0.88, 0.84], out), surface.vertex(p.x, top, p.z, run / 1.7, (top + 0.1) / 1.7, [0.62, 0.58, 0.54], out)];
      if (previous) {
        surface.quad(previous[1], now[1], now[0], previous[0]);
        surface.quad(previous[2], now[2], now[1], previous[1]);
      }
      previous = now;
    }
    if (!detail) continue;
    for (const [height, radius, out] of [[0.07, 0.085, 0.05], [0.62, 0.036, 0.045], [1.2, 0.036, 0.045], [0.62, 0.036, -0.045], [1.2, 0.036, -0.045]] as const) {
      const rail = line.map((p) => p.clone().multiply(v3(1 + out / b.halfLength, 1, 1 + out / b.halfWidth)).setY(height));
      into.add('timber', tube(rail, radius, { sides: 5, color: out > 0 ? WOOD.weathered : WOOD.smoked, seed: height + turn }));
    }
    for (let i = 2; i < segments - 1; i += 4) {
      const p = line[i].clone().multiply(v3(1 + 0.06 / b.halfLength, 1, 1 + 0.06 / b.halfWidth));
      const top = roofHeight(b, p.x, p.z);
      into.add('timber', log(p.clone().setY(-0.1), p.clone().setY(top), 0.055, { sides: 5, bend: 0.03, color: WOOD.weathered, seed: i + turn, foot: 0.5 }));
      for (const height of [0.62, 1.2]) into.add('rope', lashing(p.clone().setY(height), v3(0, 1, 0), 0.075, 0.09));
    }
  }
  into.add('cane', surface.build());
}

function malocaDoors(into: Batch<Stuff>, b: BuildingDef): void {
  for (const side of [-1, 1]) {
    const z = side * b.halfWidth;
    for (const end of [-1, 1]) {
      const x = end * MALOCA.doorHalf;
      into.add('timber', log(v3(x, -0.15, z), v3(x, MALOCA.doorHeight + 0.35, z), 0.105, { sides: 8, bend: 0.03, taper: 0.88, color: WOOD.weathered, seed: x + z, foot: 0.45, ends: WOOD.cut }));
      into.add('rope', lashing(v3(x, MALOCA.doorHeight + 0.12, z), v3(0, 1, 0), 0.1, 0.2));
    }
    into.add('timber', log(v3(-MALOCA.doorHalf - 0.35, MALOCA.doorHeight + 0.12, z), v3(MALOCA.doorHalf + 0.35, MALOCA.doorHeight + 0.12, z), 0.085, { sides: 8, bend: 0.03, color: WOOD.weathered, seed: z, ends: WOOD.cut }));
    // A worn sill, low enough to step over without noticing.
    into.add('timber', log(v3(-MALOCA.doorHalf, 0.0, z), v3(MALOCA.doorHalf, 0.0, z), 0.07, { sides: 8, color: WOOD.smoked, seed: z + 2 }));
  }
}

/** Where the main posts stand. The sim gives these the same spots to bump into. */
export const MALOCA_POSTS: ReadonlyArray<readonly [number, number]> = [[-3.4, -2.5], [-3.4, 2.5], [3.4, -2.5], [3.4, 2.5]];
/** Cross beams, by x. Hammocks and baskets hang from these. */
export const MALOCA_BEAMS = { xs: [-5.3, -3.4, -1.25, 1.25, 3.4, 5.3], y: MALOCA.beams } as const;

function malocaFrame(into: Batch<Stuff>, b: BuildingDef): void {
  const smoked = { color: WOOD.smoked, sides: 7 };
  const { y, xs } = MALOCA_BEAMS;
  for (const [x, z] of MALOCA_POSTS) {
    into.add('timber', log(v3(x, -0.2, z), v3(x, y - 0.05, z), 0.15, { ...smoked, sides: 9, bend: 0.04, taper: 0.86, seed: x * z, foot: 0.5 }));
    into.add('rope', lashing(v3(x, y - 0.1, z), v3(0, 1, 0), 0.135, 0.24));
  }
  for (const z of [-2.5, 2.5]) into.add('timber', log(v3(-6.1, y - 0.13, z), v3(6.1, y - 0.13, z), 0.095, { ...smoked, bend: 0.05, seed: z, ends: WOOD.fresh }));
  for (const x of xs) {
    const reach = b.halfWidth * Math.sqrt(1 - (x / (b.halfLength + 0.6)) ** 2) - 0.25;
    into.add('timber', log(v3(x, y, -reach), v3(x, y, reach), 0.085, { ...smoked, bend: 0.05, seed: x, ends: WOOD.fresh }));
    for (const z of [-2.5, 2.5]) if (Math.abs(z) < reach) into.add('rope', lashing(v3(x, y - 0.02, z), v3(0, 0, 1), 0.1, 0.16));
  }
  for (const x of [-3.4, 3.4]) into.add('timber', log(v3(x, y, 0), v3(x, MALOCA.ridge - 0.2, 0), 0.1, { ...smoked, bend: 0.05, seed: x }));
  into.add('timber', log(v3(-3.75, MALOCA.ridge - 0.2, 0), v3(3.75, MALOCA.ridge - 0.2, 0), 0.085, { ...smoked, bend: 0.04, seed: 3 }));
  // Rafters follow the thatch, and thin poles run round them to tie the leaves to.
  const inside = (angle: number, t: number, depth: number): THREE.Vector3 => {
    const p = malocaRoofPoint(b, angle, t);
    return v3(p.x * (1 - depth / b.halfLength), p.y - depth, p.z * (1 - depth / b.halfWidth));
  };
  const rafters = 30;
  for (let i = 0; i < rafters; i += 1) {
    const angle = ((i + 0.5) / rafters) * Math.PI * 2;
    into.add('timber', tube([0.0, 0.22, 0.45, 0.7, 0.96].map((t) => inside(angle, t, 0.12)), 0.048, { ...smoked, sides: 5, taper: 0.7, seed: i }));
  }
  for (const t of [0.12, 0.27, 0.42, 0.57, 0.72, 0.86]) {
    into.add('timber', tube(Array.from({ length: 33 }, (_, i) => inside((i / 32) * Math.PI * 2, t, 0.055)), 0.024, { ...smoked, sides: 4, seed: t * 10 }));
  }
}

/* ---------------------------- Stilt house -------------------------- */

const MAT_TILE = 1.7;

function houseSlope(b: BuildingDef, side: number): Slope {
  const reach = b.halfLength + HOUSE.endOverhang;
  return { closed: false, at: (s, t) => houseRoofPoint(b, (s * 2 - 1) * reach, t, side) };
}

/** A flat panel of matting from (x0, z0) to (x1, z1). Both edges take a list of heights so it can fit under a slope. */
function matPanel(surface: Surface3, x0: number, z0: number, x1: number, z1: number, low: number, high: readonly number[], out: THREE.Vector3): void {
  const length = Math.hypot(x1 - x0, z1 - z0);
  const slide = chance(x0 * 3 + z0) * 3;
  // Triangles must turn the way the panel faces, or its two sides swap their light.
  const ahead = (x1 - x0) * out.z - (z1 - z0) * out.x > 0;
  let previous: [number, number] | null = null;
  high.forEach((top, i) => {
    const t = i / (high.length - 1);
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    const u = slide + (length * t) / MAT_TILE;
    const now: [number, number] = [surface.vertex(x, low, z, u, low / MAT_TILE, low < 0.5 ? [0.72, 0.68, 0.64] : 0.86, out), surface.vertex(x, top, z, u, top / MAT_TILE, [0.96, 0.93, 0.9], out)];
    if (previous && ahead) surface.quad(previous[0], now[0], now[1], previous[1]);
    else if (previous) surface.quad(previous[1], now[1], now[0], previous[0]);
    previous = now;
  });
}

function houseWalls(into: Batch<Stuff>, b: BuildingDef, doorSide: number): void {
  const surface = new Surface3();
  const l = b.halfLength;
  const w = b.halfWidth;
  const { wall, doorHalf } = HOUSE;
  const level = [wall, wall];
  matPanel(surface, -l, -doorSide * w, l, -doorSide * w, 0.05, level, v3(0, 0, -doorSide));
  matPanel(surface, -l, doorSide * w, -doorHalf, doorSide * w, 0.05, level, v3(0, 0, doorSide));
  matPanel(surface, doorHalf, doorSide * w, l, doorSide * w, 0.05, level, v3(0, 0, doorSide));
  for (const end of [-1, 1]) {
    matPanel(surface, end * l, -w, end * l, w, 0.05, level, v3(end, 0, 0));
    const steps = 8;
    const gable = Array.from({ length: steps + 1 }, (_, i) => Math.max(2.08, roofHeight(b, end * l, -w + (2 * w * i) / steps) - 0.02));
    matPanel(surface, end * l, -w, end * l, w, 2.08, gable, v3(end, 0, 0));
  }
  into.add('mat', surface.build());
}

/** Tie beams by x, and their height. The hammock hangs between the first two. */
export const HOUSE_BEAMS = { xs: [-3.3, 0.1, 3.3], y: HOUSE.beams } as const;

function houseFrame(into: Batch<Stuff>, b: BuildingDef, doorSide: number, detail: boolean): void {
  const l = b.halfLength;
  const w = b.halfWidth;
  const wood = { color: WOOD.weathered, sides: 7 };
  const { wall, doorHalf, doorHeight } = HOUSE;
  const plate = HOUSE_BEAMS.y - 0.06;
  const post = (x: number, z: number, top: number, radius: number) => into.add('timber', log(v3(x, -0.12, z), v3(x, top, z), radius, { ...wood, bend: 0.02, seed: x * 3 + z, foot: 0.6, ends: WOOD.cut }));
  for (const x of [-l, l]) for (const z of [-w, w]) post(x, z, plate + 0.06, 0.085);
  for (const x of [-l / 3, l / 3]) for (const z of [-w, w]) if (z * doorSide < 0 || Math.abs(x) > doorHalf + 0.1) post(x, z, plate, 0.06);
  for (const x of [-doorHalf, doorHalf]) post(x, doorSide * w, plate, 0.075);
  into.add('timber', log(v3(-doorHalf - 0.2, doorHeight - 0.02, doorSide * w), v3(doorHalf + 0.2, doorHeight - 0.02, doorSide * w), 0.055, { ...wood, seed: 5, ends: WOOD.cut }));
  // Rails hold the matting: one at the floor, one along its top edge.
  const rails = (z: number, x0: number, x1: number) => {
    for (const [y, r] of [[0.06, 0.05], [wall, 0.036]] as const) into.add('timber', log(v3(x0, y, z), v3(x1, y, z), r, { ...wood, sides: 6, bend: 0.012, seed: y + z + x0 }));
  };
  rails(-doorSide * w, -l, l);
  rails(doorSide * w, -l, -doorHalf);
  rails(doorSide * w, doorHalf, l);
  for (const x of [-l, l]) {
    for (const [y, r] of [[0.06, 0.05], [wall, 0.036], [HOUSE_BEAMS.y + 0.02, 0.06]] as const) into.add('timber', log(v3(x, y, -w - 0.1), v3(x, y, w + 0.1), r, { ...wood, sides: 6, bend: 0.012, seed: x + y, ends: WOOD.cut }));
    if (detail) for (const z of [-w, w]) into.add('rope', lashing(v3(x, plate - 0.06, z), v3(0, 1, 0), 0.08, 0.16), lashing(v3(x, wall, z), v3(0, 1, 0), 0.08, 0.1));
  }
  for (const z of [-w, w]) into.add('timber', log(v3(-l - 0.45, plate, z), v3(l + 0.45, plate, z), 0.062, { ...wood, bend: 0.02, seed: z, ends: WOOD.cut }));
  for (const x of HOUSE_BEAMS.xs) into.add('timber', log(v3(x, HOUSE_BEAMS.y, -w - 0.15), v3(x, HOUSE_BEAMS.y, w + 0.15), 0.058, { ...wood, color: WOOD.smoked, bend: 0.02, seed: x, ends: WOOD.fresh }));
  const reach = l + HOUSE.endOverhang - 0.06;
  into.add('timber', log(v3(-reach, HOUSE.ridge - 0.24, 0), v3(reach, HOUSE.ridge - 0.24, 0), 0.055, { ...wood, color: WOOD.smoked, bend: -0.04, seed: 8, ends: WOOD.fresh }));
  const under = (u: number, t: number, side: number, depth: number): THREE.Vector3 => {
    const p = houseRoofPoint(b, u, t, side);
    return v3(p.x, p.y - depth, p.z);
  };
  for (const side of [-1, 1]) {
    const rafters = 9;
    for (let i = 0; i < rafters && detail; i += 1) {
      const u = -reach + (2 * reach * i) / (rafters - 1);
      into.add('timber', tube([0.0, 0.5, 0.99].map((t) => under(u, t, side, 0.09)), 0.036, { ...wood, color: WOOD.smoked, sides: 5, seed: i * side }));
    }
    if (detail) for (const t of [0.05, 0.24, 0.43, 0.62, 0.81]) into.add('timber', tube([-1, -0.33, 0.33, 1].map((k) => under(k * reach, t, side, 0.035)), 0.02, { ...wood, color: WOOD.smoked, sides: 4, seed: t * 7 + side }));
    // Barge poles cover the cut ends of the thatch and cross above the ridge.
    for (const end of [-1, 1]) {
      const top = houseRoofPoint(b, end * (reach + 0.07), 1, side);
      const foot = houseRoofPoint(b, end * (reach + 0.07), 0, side);
      const run = v3(top.x - foot.x, top.y - foot.y, top.z - foot.z).normalize();
      into.add('timber', log(toVector(foot).addScaledVector(run, -0.18), toVector(top).addScaledVector(run, 0.5), 0.045, { ...wood, bend: -0.03, seed: end * side + 4, ends: WOOD.cut }));
    }
  }
  if (detail) for (const end of [-1, 1]) into.add('rope', lashing(v3(end * (reach + 0.07), HOUSE.ridge + 0.02, 0), v3(1, 0, 0), 0.075, 0.16));
}

/* -------------------------------- Kits ----------------------------- */

export interface HouseKit {
  /** Roof skin on its own, because it turns see-through when the camera is outside and the player is in. */
  skin: THREE.BufferGeometry;
  near: Batch<Stuff | 'skin'>;
  /** Roof leaves and walls only, with fewer pieces, for across the plaza. */
  middle: Batch<Stuff | 'skin'>;
  far: Batch<Stuff>;
}

function withSkin(skin: THREE.BufferGeometry, near: HouseKit['near'], middle: HouseKit['middle'], far: Batch<Stuff>): HouseKit {
  for (const batch of [near, middle]) batch.add('skin', skin);
  middle.recast('rope', 'timber');
  return { skin, near, middle, far };
}

function malocaKit(b: BuildingDef): HouseKit {
  const slope = malocaSlope(b);
  const course = { spacing: 0.44, slopeLength: 6.9, eaveLength: 42, seed: 3 };
  const cap = (into: Batch<Stuff>) => ridgeCap(into, -3.95, 3.95, () => MALOCA.ridge, 0.52, 5);
  const near = new Batch<Stuff>().add('fringe', thatchCourses(slope, { ...course, segments: 84 }));
  cap(near);
  malocaWall(near, b, 34, true);
  malocaDoors(near, b);
  malocaFrame(near, b);
  const middle = new Batch<Stuff>().add('fringe', thatchCourses(slope, { ...course, segments: 44 }));
  cap(middle);
  malocaWall(middle, b, 18, false);
  malocaDoors(middle, b);
  const far = new Batch<Stuff>().add('thatch', thatchSkin(slope, 20, 4, 14, 3.2, 0.72));
  malocaWall(far, b, 10, false);
  return withSkin(thatchSkin(slope, 64, 7, 14, 3.4), near, middle, far);
}

function houseKit(b: BuildingDef, doorSide: number): HouseKit {
  const course = { spacing: 0.4, slopeLength: 4.1, eaveLength: 8, segments: 14 };
  const near = new Batch<Stuff>();
  const middle = new Batch<Stuff>();
  const far = new Batch<Stuff>();
  const skins: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const slope = houseSlope(b, side);
    near.add('fringe', thatchCourses(slope, { ...course, seed: 20 + side }));
    middle.add('fringe', thatchCourses(slope, { ...course, segments: 6, seed: 20 + side }));
    skins.push(thatchSkin(slope, 8, 5, 5, 2.4));
    far.add('thatch', thatchSkin(slope, 2, 2, 5, 2.4, 0.85));
  }
  const reach = b.halfLength + HOUSE.endOverhang + 0.05;
  for (const into of [near, middle]) ridgeCap(into, -reach, reach, (x) => houseRoofPoint(b, x, 1, 1).y, 0.5, 9);
  for (const into of [near, middle, far]) houseWalls(into, b, doorSide);
  houseFrame(near, b, doorSide, true);
  houseFrame(middle, b, doorSide, false);
  return withSkin(mergeIndexed(skins), near, middle, far);
}

const kits = new Map<string, HouseKit>();

/** Every maloca is the same size, and so is every stilt house, so each shape is built once and shared. */
export function kitFor(b: BuildingDef, doorSide: number): HouseKit {
  const key = `${b.kind}:${b.halfLength}:${b.halfWidth}:${b.kind === 'maloca' ? 0 : doorSide}`;
  const known = kits.get(key);
  if (known) return known;
  const kit = b.kind === 'maloca' ? malocaKit(b) : houseKit(b, doorSide);
  kits.set(key, kit);
  return kit;
}
