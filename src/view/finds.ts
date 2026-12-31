/* ================================================================== */
/*  Small things left in the world to be taken: the map on its stake.  */
/*  Each is its own little group, hidden once someone has taken it.    */
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { findObject, getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { isTaken } from '../sim/stats';
import { waterOf } from '../sim/useObjects';
import type { GameState, ObjectType, WorldObject } from '../sim/types';
import { Batch, chance, log, loose, tint, v3 } from './geo';
import type { PieceTag } from './geo';
import { thatchCourses, thatchSkin, type Slope } from './houses';
import type { Materials, Stuff } from './materials';
import type { Pieces } from './pieces';
import { notYet } from '../sim/handling';
import { LEAN_TO, leanToHeight } from './roofShape';

export interface Finds {
  update(state: GameState, time: number): void;
}

/** A stake with a cross-piece, and a roll of bark cloth hung from it by two cords. */
function mapStake(): { stand: Batch<Stuff>; prize: Batch<Stuff> } {
  const stand = new Batch<Stuff>();
  stand.add('timber', log(v3(0, -0.25, 0), v3(0.02, 1.3, 0), 0.034, { sides: 7, bend: 0.01, color: '#8c6f52' }), log(v3(-0.3, 1.2, 0), v3(0.3, 1.23, 0), 0.02, { sides: 6, color: '#8c6f52' }));
  const prize = new Batch<Stuff>();
  const roll = new THREE.CylinderGeometry(0.052, 0.052, 0.46, 12).rotateZ(Math.PI / 2).translate(0, 0.98, 0.03);
  prize.add('cloth', tint(roll, '#d2b383'));
  for (const x of [-0.13, 0.13]) {
    prize.add('cloth', tint(new THREE.CylinderGeometry(0.056, 0.056, 0.035, 12).rotateZ(Math.PI / 2).translate(x, 0.98, 0.03), '#9c3320'));
    prize.add('rope', log(v3(x, 1.21, 0), v3(x, 1.03, 0.03), 0.006, { sides: 5, color: '#b79a6c' }));
  }
  return { stand, prize };
}

const KITS: Partial<Record<ObjectType, () => { stand: Batch<Stuff>; prize: Batch<Stuff> }>> = { map_roll: mapStake };

/* ------------------------- River and forest ------------------------ */
/*  These never change, so the whole world's worth is one mesh for     */
/*  each material.                                                     */

type Maker = (object: WorldObject, seed: number) => Array<[Stuff, THREE.BufferGeometry]>;

const shell = (x: number, z: number, turn: number, size: number, dark: boolean): THREE.BufferGeometry =>
  tint(new THREE.SphereGeometry(0.11 * size, 7, 4).scale(1, 0.36, 0.6).rotateY(turn).translate(x, 0.035, z), dark ? '#2f2d2a' : '#6a6254');

const FIXED: Partial<Record<ObjectType, Maker>> = {
  /** A leaning stake at the water's edge, with a coil of line and a gourd float. */
  fishing_spot: () => [
    ['timber', log(v3(0, -0.3, 0), v3(0.1, 1.55, 0.04), 0.03, { sides: 6, bend: 0.02, color: '#7d6248' })],
    ['timber', log(v3(-0.2, -0.2, 0.15), v3(0.06, 0.9, 0.02), 0.022, { sides: 6, color: '#7d6248' })],
    ['rope', new THREE.TorusGeometry(0.09, 0.018, 5, 12).rotateX(Math.PI / 2).translate(0.08, 1.12, 0.03)],
    ['pottery', tint(new THREE.SphereGeometry(0.07, 8, 6).translate(0.1, 0.98, 0.1), '#c79a52')],
  ],
  /** Dark mussels half sunk in the mud, and a few reeds. */
  shell_bed: (_, seed) => [
    ...Array.from({ length: 13 }, (__, i): [Stuff, THREE.BufferGeometry] => {
      const [turn, far] = [chance(seed + i) * 6.283, 0.15 + chance(seed + i * 3) * 0.7];
      return ['rock', shell(Math.cos(turn) * far, Math.sin(turn) * far, chance(seed + i * 7) * 3, 0.8 + chance(seed + i * 5) * 0.7, i % 3 !== 0)];
    }),
    ...Array.from({ length: 4 }, (__, i): [Stuff, THREE.BufferGeometry] => ['leaf', tint(new THREE.CylinderGeometry(0.006, 0.014, 0.7 + i * 0.12, 4).translate(-0.6 + i * 0.13, 0.35, 0.5 - i * 0.07), '#6f8a3c')]),
  ],
  /** A ring of stakes bound with two bands, to keep the mussels in and the rays out. */
  shell_pen: (_, seed) => [
    ...Array.from({ length: 11 }, (__, i): [Stuff, THREE.BufferGeometry] => {
      const turn = (i / 11) * 6.283;
      return ['timber', log(v3(Math.cos(turn) * 0.9, -0.3, Math.sin(turn) * 0.9), v3(Math.cos(turn) * 0.92, 0.75 + chance(seed + i) * 0.25, Math.sin(turn) * 0.92), 0.024, { sides: 5, color: '#806650' })];
    }),
    ['rope', new THREE.TorusGeometry(0.91, 0.016, 5, 22).rotateX(Math.PI / 2).translate(0, 0.3, 0)],
    ['rope', new THREE.TorusGeometry(0.915, 0.016, 5, 22).rotateX(Math.PI / 2).translate(0, 0.58, 0)],
  ],
  /** A cut in the bank where grey clay shows, and the stick it is dug with. */
  clay_bank: () => [
    ['clay', tint(new THREE.SphereGeometry(0.95, 12, 6).scale(1, 0.22, 0.8).translate(0, 0.02, 0), '#a59a8f')],
    ['clay', tint(new THREE.SphereGeometry(0.3, 8, 5).scale(1, 0.5, 1).translate(0.45, 0.12, 0.3), '#b3a89c')],
    ['timber', ...loose('dig_stick', [log(v3(-0.5, 0.05, -0.2), v3(-0.25, 0.85, -0.05), 0.022, { sides: 5, color: '#7d6248' })], v3(0.25, 0.8, 0.15).normalize())],
  ],
  /** Arumã: a stand of straight green stems as tall as a person, each with a few broad leaves at the top. */
  aruma: (_, seed) =>
    Array.from({ length: 16 }, (__, i): Array<[Stuff, THREE.BufferGeometry]> => {
      const [turn, far, tall] = [chance(seed + i) * 6.283, 0.12 + chance(seed + i * 3) * 0.6, 1.5 + chance(seed + i * 5) * 0.8];
      const [x, z] = [Math.cos(turn) * far, Math.sin(turn) * far];
      const top = v3(x * 1.35, tall, z * 1.35);
      const blades = Array.from({ length: 3 }, (___, j): [Stuff, THREE.BufferGeometry] => [
        'leaf',
        tint(new THREE.SphereGeometry(1, 8, 4).scale(0.085, 0.006, 0.23).translate(0, 0, 0.2).rotateX(0.25 + chance(seed + i + j * 7) * 0.5).rotateY(turn + (j - 1) * 1.9).translate(top.x, top.y - j * 0.07, top.z), j === 1 ? '#3f6a2a' : '#4d7a32'),
      ]);
      return [['leaf', log(v3(x, -0.1, z), top, 0.012, { sides: 5, bend: 0.02, seed: i, color: '#66853c' })], ...blades];
    }).flat(),
  /** A slanting cut in the bark, and a gourd cup hung under it. */
  copaiba: (object) => {
    const [dx, dz] = [object.standX - object.x, object.standZ - object.z];
    const far = Math.hypot(dx, dz);
    const [ux, uz, skin] = [dx / far, dz / far, far - 0.72];
    return [
      ['pottery', tint(new THREE.SphereGeometry(0.085, 8, 6, 0, 6.283, 0.9, 2.3).translate(ux * (skin + 0.07), 1.0, uz * (skin + 0.07)), '#b98b52')],
      ['bark', log(v3(ux * skin - uz * 0.12, 1.34, uz * skin + ux * 0.12), v3(ux * (skin + 0.02) + uz * 0.02, 1.12, uz * (skin + 0.02) - ux * 0.02), 0.014, { sides: 4, color: '#1f1712' })],
    ];
  },
  /** Grey wood the flood left behind, in a heap above the water line. */
  driftwood: (_, seed) =>
    Array.from({ length: 7 }, (__, i): [Stuff, THREE.BufferGeometry] => {
      const [turn, lift] = [chance(seed + i) * 3.1, 0.06 + (i > 3 ? 0.14 : 0)];
      const [dx, dz] = [Math.cos(turn) * (0.5 + chance(seed + i * 3) * 0.3), Math.sin(turn) * (0.5 + chance(seed + i * 3) * 0.3)];
      const off = (chance(seed + i * 5) - 0.5) * 0.5;
      return ['timber', log(v3(-dx + off, lift, -dz), v3(dx + off, lift + 0.05, dz), 0.045 + chance(seed + i * 7) * 0.03, { sides: 6, bend: 0.04, seed: i, color: '#a39a8c' })];
    }),
  /** Broad leaves laid out by the fire, weighted with stones at the corners. */
  feast_site: () => [
    ...[-0.5, 0.1, 0.6].map((x, i): [Stuff, THREE.BufferGeometry] => ['leaf', tint(new THREE.SphereGeometry(0.5, 10, 4).scale(1, 0.03, 0.42).rotateY(0.3 - i * 0.35).translate(x, 0.03, i * 0.15 - 0.1), i === 1 ? '#4f7a33' : '#5f8a3a')]),
    ...[[-0.9, -0.3], [0.95, 0.35], [-0.2, 0.5], [0.4, -0.45]].map(([x, z]): [Stuff, THREE.BufferGeometry] => ['rock', tint(new THREE.SphereGeometry(0.07, 6, 4).scale(1, 0.6, 1).translate(x, 0.04, z), '#77706a')]),
  ],
  /** Two clubs left leaning on the root, for whoever needs to be heard. */
  drum_root: () => [
    ['timber', ...loose('drum_club', [log(v3(0, 0, 0), v3(-0.12, 0.72, -0.1), 0.028, { sides: 6, color: '#6f573f' })], v3(-0.16, 0.98, -0.14).normalize())],
    ['timber', ...loose('drum_club', [log(v3(0.14, 0, 0.05), v3(-0.02, 0.7, -0.12), 0.028, { sides: 6, color: '#6f573f' })], v3(-0.22, 0.94, -0.23).normalize())],
  ],
};

/* ------------------------- Things that get built -------------------- */
/*  The story after the flood has you raise a shelter, build a weir     */
/*  and lay a feast. Each is drawn in stages: a counter in the flags    */
/*  says how many are showing.                                          */

type Parts = Array<[Stuff, THREE.BufferGeometry]>;
const WOOD = '#8a6d50';
const pole = (from: THREE.Vector3, to: THREE.Vector3, radius = 0.035, seed = 0): [Stuff, THREE.BufferGeometry] => ['timber', log(from, to, radius, { sides: 6, bend: 0.015, seed, color: WOOD })];

/** The lean-to's roof, resting on its rafters. */
const THATCH: Slope = {
  closed: false,
  at: (s, t) => {
    const z = LEAN_TO.back + t * (LEAN_TO.front - LEAN_TO.back);
    return { x: (s * 2 - 1) * LEAN_TO.halfWidth, y: leanToHeight(z), z };
  },
};

/** A lean-to: two tall posts in front, two short behind, rafters between, palm thatch over. */
export const SHELTER: Parts[] = [
  [
    ...[-1.3, 1.3].flatMap((x): Parts => [pole(v3(x, -0.3, 0.95), v3(x, 1.95, 0.95), 0.05, x), pole(v3(x, -0.3, -0.95), v3(x, 1.15, -0.95), 0.045, x + 1)]),
    pole(v3(-1.55, 1.9, 0.95), v3(1.55, 1.92, 0.95), 0.04, 3),
    pole(v3(-1.55, 1.1, -0.95), v3(1.55, 1.12, -0.95), 0.04, 4),
  ],
  [
    ...Array.from({ length: 6 }, (_, i) => pole(v3(-1.4 + i * 0.56, 2.0, 1.2), v3(-1.4 + i * 0.56, 1.02, -1.25), 0.024, i)),
    ...[0.35, -0.4].map((z, i): [Stuff, THREE.BufferGeometry] => ['rope', log(v3(-1.5, 1.6 - i * 0.33, z), v3(1.5, 1.6 - i * 0.33, z), 0.012, { sides: 5, color: '#b79a6c' })]),
  ],
  [
    ['thatch', thatchSkin(THATCH, 6, 4, 2.2, 1.8)],
    ['fringe', thatchCourses(THATCH, { segments: 12, spacing: 0.36, slopeLength: 2.9, eaveLength: 3.24, seed: 31 })],
    ['mat', tint(new THREE.BoxGeometry(1.9, 0.03, 0.9).translate(0, 0.02, -0.2), '#c2a878')],
  ],
];

/** Two fences of stakes closing to a gap, wattle woven between, and a cane basket in the gap. Built pointing down +z. */
const WING = [-1, 1].flatMap((side) => Array.from({ length: 7 }, (_, i) => ({ x: side * (2.4 - i * 0.33), z: 0.3 + i * 0.5, i: i + (side + 1) * 4 })));
const WEIR: Parts[] = [
  WING.map(({ x, z, i }) => pole(v3(x, -1.5, z), v3(x + 0.03, 0.75 + chance(i) * 0.2, z - 0.08), 0.03, i)),
  [-1, 1].flatMap((side): Parts => [0.15, 0.4, 0.62].map((y): [Stuff, THREE.BufferGeometry] => ['cane', log(v3(side * 2.45, y, 0.25), v3(side * 0.4, y - 0.02, 3.35), 0.016, { sides: 5, bend: 0.03, seed: y * 9, color: '#a8905e' })])),
  [
    ['cane', tint(new THREE.CylinderGeometry(0.34, 0.1, 1.5, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0.05, 4.1), '#b59b66')],
    ['rope', new THREE.TorusGeometry(0.34, 0.02, 5, 14).translate(0, 0.05, 3.36)],
  ],
];

/** Three dishes set down on the leaves. */
const FEAST: Parts[] = [
  [
    ['pottery', tint(new THREE.SphereGeometry(0.2, 12, 6, 0, 6.283, 1.5, 1.7).translate(-0.45, 0.2, 0.1), '#a9643c')],
    ['rock', tint(new THREE.SphereGeometry(0.15, 9, 5).scale(1, 0.4, 1).translate(-0.45, 0.13, 0.1), '#33302c')],
    ['leaf', tint(new THREE.SphereGeometry(0.3, 10, 5).scale(1, 0.16, 0.34).rotateY(0.5).translate(0.1, 0.07, -0.1), '#8c5b3a')],
    ['leaf', tint(new THREE.SphereGeometry(0.26, 10, 5).scale(1, 0.16, 0.32).rotateY(0.2).translate(0.16, 0.1, 0.06), '#96643f')],
    ['clay', tint(new THREE.ConeGeometry(0.2, 0.2, 10).translate(0.55, 0.12, 0.3), '#e3d3a8')],
  ],
];

const BUILT: Partial<Record<ObjectType, { flag: string; stages: Parts[] }>> = {
  shelter_site: { flag: 'story.roof', stages: SHELTER },
  weir_site: { flag: 'story.weir', stages: WEIR },
  feast_site: { flag: 'story.feast', stages: FEAST },
};

/** Where a fixed thing's shapes are set down: at the thing, or where you stand to use it. */
const AT_STAND: ReadonlySet<ObjectType> = new Set<ObjectType>([]);

export function createFinds(scene: THREE.Scene, materials: Materials, pieces: Pieces): Finds {
  const prizes: Array<{ object: WorldObject; group: THREE.Group }> = [];
  const fixed = new Batch<Stuff>();
  getLayout().objects.forEach((object, index) => {
    const make = FIXED[object.type];
    if (!make) return;
    const [x, z] = AT_STAND.has(object.type) ? [object.standX, object.standZ] : [object.x, object.z];
    for (const [stuff, geometry] of make(object, index * 13 + 5)) {
      const tag = geometry.userData.piece as PieceTag | undefined;
      if (tag) geometry.userData.piece = { ...tag, owner: object.id };
      fixed.add(stuff, geometry.translate(x, standingHeight(x, z), z));
    }
  });
  const everything = fixed.build(materials, (stuff) => stuff === 'timber');
  scene.add(leaveOut(everything));
  pieces.register(everything);
  for (const object of getLayout().objects) {
    const kit = KITS[object.type]?.();
    if (!kit) continue;
    const holder = new THREE.Group();
    holder.position.set(object.x, standingHeight(object.x, object.z), object.z);
    holder.rotation.y = object.x * 1.7;
    const prize = kit.prize.build(materials);
    holder.add(kit.stand.build(materials), prize);
    scene.add(holder);
    prizes.push({ object, group: prize });
  }
  // What gets built, stage by stage. Each stage is hidden until the story has reached it.
  const stages: Array<{ id: string; flag: string; step: number; group: THREE.Object3D }> = [];
  for (const object of getLayout().objects) {
    const built = BUILT[object.type];
    if (!built) continue;
    const holder = new THREE.Group();
    holder.position.set(object.x, standingHeight(object.x, object.z), object.z);
    // A weir points at the deep water it was built to fence. A shelter turns its open side to whoever walks up.
    const toward = object.type === 'weir_site' ? waterOf(object) : { x: object.standX, z: object.standZ };
    holder.rotation.y = Math.atan2(toward.x - object.x, toward.z - object.z);
    // The weir stands out in the channel, a step off the bar.
    if (object.type === 'weir_site') holder.position.add(v3(Math.sin(holder.rotation.y), 0, Math.cos(holder.rotation.y)).multiplyScalar(1.4));
    built.stages.forEach((parts, index) => {
      const batch = new Batch<Stuff>();
      for (const [stuff, geometry] of parts) batch.add(stuff, geometry.clone());
      const group = batch.build(materials, (stuff) => stuff === 'timber' || stuff === 'thatch');
      group.visible = false;
      holder.add(group);
      stages.push({ id: object.id, flag: built.flag, step: index + 1, group });
    });
    scene.add(holder);
  }
  // The float on the water while someone fishes. It bobs, and goes under at the bite.
  const float = new THREE.Mesh(tint(new THREE.SphereGeometry(0.09, 10, 8), '#d8b06a'), materials.pottery);
  float.visible = false;
  scene.add(float);
  return {
    update(state, time) {
      for (const { object, group } of prizes) group.visible = !isTaken(state, object.id) || notYet(state, object.id, 'taken');
      // The newest stage waits for the hands that are raising it.
      for (const { id, flag, step, group } of stages) {
        const built = state.flags[flag] ?? 0;
        group.visible = built > step || (built === step && !notYet(state, id, 'placed'));
      }
      const line = state.fishing;
      const spot = line ? findObject(line.spotId) : undefined;
      float.visible = spot !== undefined;
      if (!line || !spot) return;
      const biting = state.clock.seconds >= line.biteAt;
      const water = waterOf(spot);
      float.position.set(water.x + Math.sin(time * 0.9) * 0.05, state.world.waterLevel + (biting ? -0.09 + Math.sin(time * 26) * 0.03 : 0.03 + Math.sin(time * 2.3) * 0.015), water.z);
    },
  };
}
