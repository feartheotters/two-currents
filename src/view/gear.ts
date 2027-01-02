/* ================================================================== */
/*  Shapes that wear the sheet of scanned gear: the wall of a basket,  */
/*  and a stone axe. tools/pack_gear.py makes the sheet and the axe's  */
/*  head. One sheet, so that all of it at one place is one draw.       */
/* ================================================================== */

import * as THREE from 'three';
import axe from '../assets/models/axe.json';
import { tint, tube, turned, v3 } from './geo';

/** Where things are on the sheet, as in tools/pack_gear.py, in dots from its top left. */
const SHEET = { wide: 1024, high: 768 } as const;
const WALL = { top: 8, high: 256 } as const;
const HAFT = { left: 736, top: 280, wide: 128, high: 488 } as const;
/** How far down the scanned wall goes, as a share of the basket's radius. */
const WALL_DEEP = 1.27;
const SIDES = 18;

/** From the top of the sheet, in dots, to where three.js looks for it. */
const down = (dots: number): number => 1 - dots / SHEET.high;

/**
 * A basket of vine: foot, flared wall, wrapped rim, and the inside down to its floor. The weave keeps its own proportions,
 * so a low basket shows less of the wall and not a flatter one.
 */
export function basketShape(radius: number, height: number, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const r = (share: number, more = 0) => radius * share + more;
  const inside = 7;
  const outline: ReadonlyArray<readonly [number, number]> = [
    [0.001, 0.004], [r(0.72), 0.002], [r(0.78, 0.008), 0.012], [r(0.96), height * 0.62],
    [r(1), height - 0.016], [r(1, 0.011), height - 0.002], [r(1), height + 0.012],
    [r(1, -0.012), height - 0.002], [r(0.76, -0.004), height * 0.12], [0.001, height * 0.1],
  ];
  const shape = turned(outline, SIDES);
  // Where the outline starts and ends in the middle, half of the triangles are only a line.
  const corners = shape.index as THREE.BufferAttribute;
  const middle = (corner: number) => corner % outline.length === 0 || corner % outline.length === outline.length - 1;
  const flat = (a: number, b: number) => middle(a) && middle(b) && a % outline.length === b % outline.length;
  const kept: number[] = [];
  for (let i = 0; i < corners.count; i += 3) {
    const [a, b, c] = [corners.getX(i), corners.getX(i + 1), corners.getX(i + 2)];
    if (!flat(a, b) && !flat(b, c) && !flat(c, a)) kept.push(a, b, c);
  }
  shape.setIndex(kept);
  // Most of its colour is in the scan. This only tells one basket from the next.
  tint(shape, new THREE.Color('#ffffff').lerp(new THREE.Color(color), 0.62), 0.72);
  const { position, uv, color: shade } = shape.attributes as Record<string, THREE.BufferAttribute>;
  for (let i = 0; i < uv.count; i += 1) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    // Across the floor the strands run in to the middle.
    const floor = middle(i) ? radius * 0.5 : 0;
    uv.setY(i, down(WALL.top + Math.min(1, Math.max(0, height + 0.012 - y + floor) / radius / WALL_DEEP) * WALL.high));
    if (i % outline.length < inside) continue;
    // Little light gets in, and less the deeper it is.
    const dim = 0.42 + 0.4 * Math.min(1, Math.max(0, y / height)) * (Math.hypot(x, z) / radius);
    shade.setXYZ(i, shade.getX(i) * dim, shade.getY(i) * dim, shade.getZ(i) * dim);
  }
  return shape;
}

/** Metres of handle that the scan shows. Past that it turns and runs back, so there is no seam. */
const HAFT_LONG = 0.25;

/** The axe in the hand: the grip at the origin, +y out past the thumb, the blade toward +z. `far` is for one that is not in a hand. */
export function axeShapes(level: 'near' | 'far'): THREE.BufferGeometry[] {
  const { position, normal, uv: places, index } = axe[level];
  const numbers = (list: number[], size: number, unit: number) => new THREE.BufferAttribute(Float32Array.from(list, (value) => value / unit), size);
  const head = new THREE.BufferGeometry().setIndex(index);
  head.setAttribute('position', numbers(position, 3, 1e4)).setAttribute('normal', numbers(normal, 3, 100)).setAttribute('uv', numbers(places, 2, 1e4));
  // The handle goes up into the cord.
  const [foot, top] = [-0.2, 0.46];
  const sides = 8;
  const stops = [foot, foot + HAFT_LONG, foot + HAFT_LONG * 2, top];
  const haft = tube(stops.map((y, i) => v3(0, y, [0.004, -0.002, 0, -0.0035][i])), 0.021, { sides, taper: 0.74, seed: 4, ends: '#ffffff' });
  const { uv } = haft.attributes as Record<string, THREE.BufferAttribute>;
  for (let i = 0; i < uv.count; i += 1) {
    const stop = Math.floor(i / (sides + 1));
    // The cut ends come after the sides, and take one light spot of the wood.
    const along = stop < stops.length ? (stops[stop] - foot) / HAFT_LONG : 0.5;
    const across = stop < stops.length ? (i % (sides + 1)) / sides : 0.3;
    const back = along % 2 > 1 ? 2 - (along % 2) : along % 2;
    uv.setXY(i, (HAFT.left + 2 + across * (HAFT.wide - 4)) / SHEET.wide, down(HAFT.top + HAFT.high - 2 - back * (HAFT.high - 4)));
  }
  return [tint(head, '#ffffff'), haft];
}
