/* ================================================================== */
/*  The weapons themselves, built from the same parts and materials as */
/*  the household things. In the hand, +y runs out past the thumb and  */
/*  the grip is at the origin. +z is the way the knuckles face.        */
/* ================================================================== */

import * as THREE from 'three';
import type { ShotKind, WeaponId } from '../data/weapons';
import { Batch, chance, pieceTag, lashing, log, mergeIndexed, tint, tube, v3 } from './geo';
import type { Materials, Stuff } from './materials';

type Kit = Batch<Stuff>;
const UP = v3(0, 1, 0);
const DARK_WOOD = '#4a2f20';
const PALM_WOOD = '#3a261b';
const CANE = '#c7a874';

/** Which hand each is carried in, and whether the other one helps. */
export const HAND: Record<WeaponId, 'l' | 'r'> = { fists: 'r', club: 'r', stone_axe: 'r', spear: 'r', bow: 'l', spear_thrower: 'r', blowgun: 'r' };

/** How far the bowstring stands behind the grip, and how far up and down the stave it is tied. */
export const BOW = { string: 0.17, half: 0.84 } as const;
/** Where the hook of the spear-thrower is, and how far ahead of the hook a dart's point lies. */
export const THROWER = { hook: 0.46 } as const;

/** A flat paddle-shaped head with squared edges: the long club of the river towns. */
function club(kit: Kit): void {
  const head = new THREE.CylinderGeometry(0.062, 0.021, 0.62, 10, 5);
  const at = head.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i += 1) at.setX(i, at.getX(i) * 0.42);
  head.computeVertexNormals();
  kit.add('timber', tint(head.translate(0, 0.7, 0), DARK_WOOD, 0.8));
  kit.add('timber', log(v3(0, -0.22, 0), v3(0, 0.42, 0), 0.019, { sides: 8, color: DARK_WOOD, ends: '#7a5638' }));
  // A cotton grip, a band at the neck, and a knob to stop it flying out of the hand.
  kit.add('rope', lashing(v3(0, 0, 0), UP, 0.019, 0.2), lashing(v3(0, 0.41, 0), UP, 0.02, 0.07));
  kit.add('timber', tint(new THREE.SphereGeometry(0.032, 8, 6).scale(1, 0.7, 1).translate(0, -0.225, 0), DARK_WOOD));
}

function stoneAxe(kit: Kit): void {
  kit.add('timber', log(v3(0, -0.2, 0), v3(0, 0.62, 0), 0.021, { sides: 8, bend: 0.008, color: '#6b4a30', ends: '#a8835a', seed: 4 }));
  // Ground greenstone: thick at the poll, a curved edge in front.
  const head = new THREE.SphereGeometry(0.1, 14, 10).scale(0.3, 0.62, 1);
  const at = head.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i += 1) {
    const z = at.getZ(i);
    const front = Math.max(0, z / 0.1);
    at.setXYZ(i, at.getX(i) * (1 - front * 0.75), at.getY(i) * (1 + front * 0.55), z);
  }
  head.computeVertexNormals();
  kit.add('rock', tint(head.translate(0, 0.53, 0.05), '#5d7462'));
  kit.add('rope', lashing(v3(0, 0.6, 0), UP, 0.023, 0.05), lashing(v3(0, 0.45, 0), UP, 0.023, 0.06), lashing(v3(0, 0.53, 0.012), v3(0, 0.7, 0.7), 0.036, 0.05), lashing(v3(0, 0.53, 0.012), v3(0, 0.7, -0.7), 0.036, 0.05), lashing(v3(0, -0.02, 0), UP, 0.021, 0.14));
}

function spear(kit: Kit): void {
  kit.add('timber', log(v3(0, -0.75, 0), v3(0, 1.26, 0), 0.0165, { sides: 7, bend: 0.006, taper: 0.85, color: '#7b563a', ends: '#a8835a', seed: 2 }));
  // A long leaf of black palm wood, bound in.
  const blade = new THREE.CylinderGeometry(0.001, 0.034, 0.34, 8, 4).scale(0.34, 1, 1).translate(0, 1.47, 0);
  const root = new THREE.CylinderGeometry(0.034, 0.014, 0.08, 8, 1).scale(0.34, 1, 1).translate(0, 1.26, 0);
  kit.add('timber', tint(blade, PALM_WOOD), tint(root, PALM_WOOD));
  kit.add('rope', lashing(v3(0, 1.2, 0), UP, 0.017, 0.12));
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * 6.283;
    kit.add('leaf', tint(new THREE.PlaneGeometry(0.018, 0.13).translate(0, -0.07, 0).rotateX(0.22).rotateY(angle).translate(Math.sin(angle) * 0.017, 1.14, Math.cos(angle) * 0.017), i % 2 ? '#a32c1c' : '#e3d9c4'));
  }
}

/** The stave only. The string moves, so fighting.ts draws it. The back of the bow faces +z. */
function bow(kit: Kit): void {
  const stave = Array.from({ length: 13 }, (_, i) => {
    const t = i / 6 - 1;
    return v3(0, t * (BOW.half + 0.05), -BOW.string * Math.pow(Math.abs(t), 1.7) * 1.05);
  });
  kit.add('timber', tube(stave, 0.0155, { sides: 8, color: '#5a3a26', ends: '#a8835a', seed: 3 }));
  kit.add('rope', lashing(v3(0, 0, 0), UP, 0.0165, 0.13), ...[-1, 1].map((end) => lashing(v3(0, end * BOW.half, -BOW.string), UP, 0.012, 0.04)));
}

function spearThrower(kit: Kit): void {
  kit.add('timber', tint(new THREE.CylinderGeometry(0.014, 0.018, 0.58, 8).scale(1, 1, 0.62).translate(0, 0.2, 0), '#6b4630'));
  kit.add('rock', tint(new THREE.ConeGeometry(0.011, 0.05, 6).rotateX(2.4).translate(0, THROWER.hook, 0.022), '#e4dbc6'));
  kit.add('rope', lashing(v3(0, 0, 0), UP, 0.017, 0.11), lashing(v3(0, THROWER.hook - 0.03, 0), UP, 0.013, 0.05));
}

function blowgun(kit: Kit): void {
  kit.add('timber', log(v3(0, -0.13, 0), v3(0, 1.95, 0), 0.0165, { sides: 8, taper: 0.72, color: '#4b3424', ends: '#120d0a', seed: 6 }));
  kit.add('timber', tint(new THREE.CylinderGeometry(0.018, 0.028, 0.07, 10).translate(0, -0.13, 0), '#6b4a30'));
  kit.add('rope', ...[0.04, 0.4, 0.9, 1.4].map((y) => lashing(v3(0, y, 0), UP, 0.0165 - y * 0.0024, 0.06)));
}

const BUILD: Record<Exclude<WeaponId, 'fists'>, (kit: Kit) => void> = { club, stone_axe: stoneAxe, spear, bow, spear_thrower: spearThrower, blowgun };
const kits = new Map<WeaponId, Kit>();

export function weaponKit(id: Exclude<WeaponId, 'fists'>): Kit {
  let kit = kits.get(id);
  if (!kit) {
    kit = new Batch<Stuff>();
    BUILD[id](kit);
    kits.set(id, kit);
  }
  return kit;
}

/** One to hold. Copies share their geometry. */
export function weaponModel(id: Exclude<WeaponId, 'fists'>, materials: Materials): THREE.Group {
  return weaponKit(id).build(materials, (stuff) => stuff === 'timber');
}

/* ------------------------------- Shots ----------------------------- */

const SHAFTS: Record<ShotKind, { length: number; radius: number; feather: number }> = {
  arrow: { length: 1.1, radius: 0.0055, feather: 0.017 },
  long_dart: { length: 1.55, radius: 0.0085, feather: 0.022 },
  small_dart: { length: 0.27, radius: 0.0022, feather: 0.012 },
};

export function shaftLength(kind: ShotKind): number {
  return SHAFTS[kind].length;
}

/** An arrow or a dart as one mesh, point at the origin, flying along +z. */
export function shaft(kind: ShotKind): THREE.BufferGeometry {
  const { length, radius, feather } = SHAFTS[kind];
  const parts = [tint(new THREE.CylinderGeometry(radius, radius, length, 5).rotateX(Math.PI / 2).translate(0, 0, -length / 2), CANE)];
  parts.push(tint(new THREE.ConeGeometry(radius * 2.1, length * 0.12, 5).rotateX(Math.PI / 2).translate(0, 0, -length * 0.05), PALM_WOOD));
  // A tuft of cotton seals a blowgun dart. Feathers steer the others.
  if (kind === 'small_dart') parts.push(tint(new THREE.SphereGeometry(feather, 7, 5).scale(1, 1, 1.7).translate(0, 0, -length), '#efe9da'));
  else for (let i = 0; i < 3; i += 1) parts.push(tint(new THREE.PlaneGeometry(length * 0.1, feather).rotateY(Math.PI / 2).translate(0, feather / 2, -length * 0.88).rotateZ((i / 3) * 6.283), i ? '#a32c1c' : '#e3d9c4'));
  return mergeIndexed(parts);
}

/* -------------------------------- Rack ----------------------------- */

/** Three posts and a rail, with one of everything leaning on it. */
export function weaponRack(kit: Kit, seed: number): void {
  for (const x of [-0.8, 0, 0.8]) {
    kit.add('timber', log(v3(x, -0.3, 0), v3(x, 1.22, 0), 0.036, { sides: 7, bend: 0.012, color: '#8c6f52', ends: '#c09a6a', seed: seed + x, foot: 0.6 }));
    kit.add('rope', lashing(v3(x, 1.1, 0), UP, 0.04, 0.09));
  }
  kit.add('timber', log(v3(-0.96, 1.1, 0.045), v3(0.96, 1.12, 0.045), 0.024, { sides: 7, color: '#8c6f52', ends: '#c09a6a', seed }));
  const lean = (id: Exclude<WeaponId, 'fists'>, x: number, y: number, turn = 0) => {
    const roll = (chance(seed + x * 7) - 0.5) * 0.12;
    kit.place(weaponKit(id), new THREE.Matrix4().compose(v3(x, y, 0.36), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.26, turn, roll, 'XYZ')), v3(1, 1, 1)), undefined, pieceTag(id));
  };
  lean('spear', -0.66, 0.77);
  lean('spear', -0.5, 0.77);
  lean('club', -0.3, 0.24, 1.5);
  lean('club', -0.13, 0.24, 1.5);
  lean('stone_axe', 0.12, 0.22, 1.57);
  lean('stone_axe', 0.3, 0.22, 1.57);
  lean('spear_thrower', 0.45, 0.12);
  lean('blowgun', 0.66, 0.15);
  for (let i = 0; i < 4; i += 1) kit.add('leaf', shaft('long_dart').rotateX(-Math.PI / 2 - 0.2).rotateZ((i - 1.5) * 0.035).translate(0.5 + i * 0.03, 1.55, 0.02));
}
