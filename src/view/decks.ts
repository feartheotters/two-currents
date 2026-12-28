/* ================================================================== */
/*  Piers and house decks: split boards laid one by one over joists,   */
/*  on driven stilts with cross braces, and the rope rail on the ramp. */
/* ================================================================== */

import * as THREE from 'three';
import { PORT } from '../data/places';
import { LADDER } from '../sim/boating';
import { getLayout, type LadderDef } from '../sim/layout';
import { groundHeight, type Deck } from '../sim/terrain';
import { leaveOut } from './leaveOut';
import { Batch, Surface3, chance, lashing, log, merge, tube, v3, type Rgb } from './geo';
import { WOOD } from './houses';
import type { Materials, Stuff } from './materials';

const THICK = 0.055;

/** One split board. `run` is the way its grain goes; heights come from `top` so it can lie on a slope. */
function board(surface: Surface3, x0: number, z0: number, x1: number, z1: number, run: 'x' | 'z', top: (z: number) => number, seed: number): void {
  const rise = (chance(seed) - 0.5) * 0.014;
  const tilt = (chance(seed + 1) - 0.5) * 0.012;
  const age = chance(seed + 2);
  const light = 0.74 + chance(seed + 3) * 0.34;
  const tone: Rgb = [light * (0.42 - age * 0.06), light * (0.3 - age * 0.01), light * (0.2 + age * 0.04)];
  const edge: Rgb = [tone[0] * 0.42, tone[1] * 0.4, tone[2] * 0.38];
  const u0 = chance(seed + 4);
  const v0 = chance(seed + 5);
  const width = (run === 'x' ? z1 - z0 : x1 - x0) * 0.9;
  const length = (run === 'x' ? x1 - x0 : z1 - z0) / 1.5;
  const height = (x: number, z: number) => top(z) + rise + (run === 'x' ? (z - z0) / (z1 - z0) - 0.5 : (x - x0) / (x1 - x0) - 0.5) * tilt;
  const uv = (across: number, along: number): [number, number] => [u0 + across * width, v0 + along * length];
  const corners: Array<[number, number]> = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
  const share = ([x, z]: [number, number]): [number, number] => (run === 'x' ? uv((z - z0) / (z1 - z0), (x - x0) / (x1 - x0)) : uv((x - x0) / (x1 - x0), (z - z0) / (z1 - z0)));
  const up = v3(0, 1, 0);
  const lid = corners.map((c) => surface.vertex(c[0], height(...c), c[1], ...share(c), tone, up));
  surface.quad(lid[0], lid[1], lid[2], lid[3]);
  const down = v3(0, -1, 0);
  const under = corners.map((c) => surface.vertex(c[0], height(...c) - THICK, c[1], ...share(c), edge, down));
  surface.quad(under[3], under[2], under[1], under[0]);
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4];
    const out = v3(b[1] - a[1], 0, -(b[0] - a[0])).normalize().negate();
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5;
    const q = [surface.vertex(a[0], height(...a) - THICK, a[1], u0, v0, edge, out), surface.vertex(b[0], height(...b) - THICK, b[1], u0, v0 + span, edge, out), surface.vertex(b[0], height(...b), b[1], u0 + 0.05, v0 + span, tone, out), surface.vertex(a[0], height(...a), a[1], u0 + 0.05, v0, tone, out)];
    surface.quad(q[0], q[1], q[2], q[3]);
  });
}

function boards(surface: Surface3, deck: Deck, top: (z: number) => number, seed: number): void {
  // Walkways are boarded across. House decks are boarded the other way, so you can see where one ends.
  const run: 'x' | 'z' = deck.id.startsWith('deck_house') ? 'z' : 'x';
  const [a0, a1, l0, l1] = run === 'x' ? [deck.z0, deck.z1, deck.x0, deck.x1] : [deck.x0, deck.x1, deck.z0, deck.z1];
  const total = l1 - l0;
  const pieces = Math.max(1, Math.round(total / 4));
  let at = a0;
  let row = 0;
  while (at < a1 - 0.02) {
    const width = Math.min(a1 - at, 0.19 + chance(seed + row * 1.9) * 0.1);
    const next = a1 - at - width < 0.12 ? a1 : at + width;
    let from = l0 - chance(seed + row) * 0.05;
    for (let i = 0; i < pieces; i += 1) {
      const joint = i === pieces - 1 ? l1 + chance(seed + row + 0.5) * 0.05 : l0 + (total * (i + 1)) / pieces + (chance(seed + row * 3 + i) - 0.5) * 1.1;
      const s = seed + row * 13 + i * 5;
      if (run === 'x') board(surface, from, at + 0.006, joint - 0.008, next - 0.006, run, top, s);
      else board(surface, at + 0.006, from, next - 0.006, joint - 0.008, run, top, s);
      from = joint + 0.008;
    }
    at = next;
    row += 1;
  }
}

/** Evenly spaced places for posts between two edges. */
function spots(from: number, to: number, apart: number): number[] {
  const count = Math.max(1, Math.round((to - from) / apart));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

function underside(into: Batch<Stuff>, deck: Deck, top: (z: number) => number, seed: number): void {
  const xs = spots(deck.x0 + 0.25, deck.x1 - 0.25, 4);
  const zs = spots(deck.z0 + 0.25, deck.z1 - 0.25, 4);
  const wood = { color: WOOD.weathered, sides: 7 } as const;
  for (const x of xs) {
    into.add('timber', log(v3(x, top(deck.z0) - 0.14, deck.z0 - 0.12), v3(x, top(deck.z1) - 0.14, deck.z1 + 0.12), 0.085, { ...wood, bend: 0, seed: x + seed, ends: WOOD.cut }));
    let last: THREE.Vector3 | null = null;
    for (const z of zs) {
      const ground = groundHeight(x, z);
      const head = top(z) - 0.16;
      if (head - ground < 0.4) continue;
      into.add('bark', log(v3(x, ground - 0.5, z), v3(x, head, z), 0.125, { sides: 7, bend: 0.05, taper: 0.86, seed: x * 3 + z, foot: 0.32, color: '#a39686' }));
      into.add('rope', lashing(v3(x, head - 0.06, z), v3(0, 1, 0), 0.115, 0.2));
      const outer = x === xs[0] || x === xs[xs.length - 1];
      if (outer && last && head - ground > 1.6) {
        const reach = Math.min(2.4, head - ground - 0.4);
        const flip = Math.round(z) % 2 === 0;
        into.add('timber', log(v3(x, head - (flip ? 0.25 : reach), last.z), v3(x, head - (flip ? reach : 0.25), z), 0.045, { ...wood, sides: 5, bend: 0.03, seed: z }));
      }
      last = v3(x, head, z);
    }
  }
  for (const z of [deck.z0 + 0.12, deck.z1 - 0.12]) into.add('timber', log(v3(deck.x0 - 0.1, top(z) - 0.12, z), v3(deck.x1 + 0.1, top(z) - 0.12, z), 0.07, { ...wood, seed: z, ends: WOOD.cut }));
}

/** Posts and two slack ropes, along the part of the pier where the sim keeps people from stepping off. */
function ropeRail(into: Batch<Stuff>, top: (z: number) => number): void {
  const half = 1.6;
  for (const side of [-1, 1]) {
    const x = PORT.pierX + side * (half - 0.05);
    const zs = spots(141, PORT.pierStartZ + 14, 2.6);
    zs.forEach((z, i) => {
      into.add('timber', log(v3(x, top(z) - 0.2, z), v3(x + side * 0.02, top(z) + 1.02, z), 0.045, { sides: 6, color: WOOD.weathered, bend: 0.02, seed: z + side, ends: WOOD.cut }));
      if (i === 0) return;
      const from = zs[i - 1];
      for (const [height, slack] of [[0.92, 0.09], [0.52, 0.12]] as const) {
        into.add('rope', tube([0, 0.25, 0.5, 0.75, 1].map((t) => {
          const at = from + (z - from) * t;
          return v3(x, top(from) + (top(z) - top(from)) * t + height - slack * 4 * t * (1 - t), at);
        }), 0.016, { sides: 5, tile: 0.3, seed: z }));
      }
      for (const height of [0.92, 0.52]) into.add('rope', lashing(v3(x, top(z) + height, z), v3(0, 1, 0), 0.05, 0.06));
    });
  }
}

/** Two rails and lashed rungs at the edge of a deck, from the river bed to a hand-hold above the boards. */
function ladder(into: Batch<Stuff>, { x, z, top, outX, outZ }: LadderDef, seed: number): void {
  const at = (side: number, y: number, out: number = LADDER.off) => v3(x + outX * out - outZ * side, y, z + outZ * out + outX * side);
  const foot = groundHeight(x, z) - 0.4;
  for (const side of [-1, 1]) {
    into.add('timber', log(at(side * LADDER.half, foot), at(side * LADDER.half, top + 0.95), 0.04, { sides: 7, color: WOOD.weathered, bend: 0.01, taper: 0.9, seed: seed + side, ends: WOOD.cut }));
    into.add('rope', lashing(at(side * LADDER.half, top - 0.1), v3(0, 1, 0), 0.05, 0.12));
  }
  for (let y = top - 0.122 - 0.32; y > foot + 0.5; y -= 0.32) into.add('timber', log(at(-LADDER.half - 0.06, y - 0.025), at(LADDER.half + 0.06, y - 0.025), 0.024, { sides: 5, color: WOOD.weathered, bend: 0.01, seed: seed + y, ends: WOOD.cut }));
}

export function buildDecks(scene: THREE.Scene, materials: Materials): void {
  const heights = new Map<string, (z: number) => number>();
  // One plain slab per deck throws its shadow. Thousands of boards need not.
  const slab = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const slabs: THREE.BufferGeometry[] = [];
  // All decks stand together at the port, so they are one thing to draw.
  const kit = new Batch<Stuff>();
  const { ladders } = getLayout();
  getLayout().decks.forEach((deck, index) => {
    const top = (z: number) => deck.y0 + ((deck.y1 - deck.y0) * (z - deck.z0)) / (deck.z1 - deck.z0);
    heights.set(deck.id, top);
    const surface = new Surface3();
    boards(surface, deck, top, index * 101);
    kit.add('timber', surface.build());
    underside(kit, deck, top, index);
    if (deck.id === 'deck_pier') ropeRail(kit, (z) => (z < PORT.pierStartZ ? heights.get('deck_ramp')?.(z) ?? top(z) : top(z)));
    for (const one of ladders) if (one.x >= deck.x0 - 0.01 && one.x <= deck.x1 + 0.01 && one.z >= deck.z0 - 0.01 && one.z <= deck.z1 + 0.01 && one.top === top(one.z)) ladder(kit, one, one.x + one.z);
    const depth = deck.z1 - deck.z0;
    slabs.push(new THREE.BoxGeometry(deck.x1 - deck.x0, 0.05, depth).rotateX(-Math.atan2(deck.y1 - deck.y0, depth)).translate((deck.x0 + deck.x1) / 2, (deck.y0 + deck.y1) / 2 - 0.09, (deck.z0 + deck.z1) / 2));
  });
  scene.add(kit.build(materials, () => false));
  const shade = leaveOut(new THREE.Mesh(merge(slabs), slab));
  shade.castShadow = true;
  scene.add(shade);
}
