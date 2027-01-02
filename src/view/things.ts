/* ================================================================== */
/*  Everything a hand can hold, small enough to hold: each item, each  */
/*  tool, and a few things of the place. Built from the same parts as  */
/*  the household things. Middle at the origin, the way it is held:    */
/*  +x to the holder's left, +y up, +z away from them.                 */
/* ================================================================== */

import * as THREE from 'three';
import { isWeapon } from '../data/weapons';
import { CLUE_GEOMETRY } from './buildings';
import { paddle } from './canoe';
import { Batch, chance, lashing, log, tint, tube, v3 } from './geo';
import type { Materials, Stuff } from './materials';
import { basket, BOTTLE, BOWL, COOKPOT, fish, heap, HERB_COLORS, herbs, PAINT, pot, stone } from './props';
import { weaponKit } from './weaponModels';

type Kit = Batch<Stuff>;

/** `one`: in the right hand. `two`: between both hands. `pole`: both hands on it, one above the other. */
export type Hold = 'one' | 'two' | 'pole';

export interface Grasp {
  hold: Hold;
  /** From its middle to where a palm lies on it, in metres. */
  half: number;
  /** Which way its long side should run in the hands: left, up and front. Only for pieces that know their long side. */
  axis?: readonly [number, number, number];
  /** Too long for a bag at the waist. It goes over the shoulder. */
  long?: boolean;
  /** What comes off a pile is not what is held: a net is gathered up. */
  gathered?: boolean;
}

/** From the grip of a torch to where its flame stands, in metres. */
export const TORCH_TOP = 0.4;

const SMALL: Grasp = { hold: 'one', half: 0.045 };
const GRASPS: Record<string, Grasp> = {
  carry_basket: { hold: 'two', half: 0.225 },
  firewood: { hold: 'two', half: 0.2, axis: [1, 0, 0] },
  unfired_pot: { hold: 'two', half: 0.145 },
  painted_pot: { hold: 'two', half: 0.145 },
  farinha: { hold: 'two', half: 0.115 },
  cast_net: { hold: 'two', half: 0.13, gathered: true },
  pirarucu: { hold: 'two', half: 0.2 },
  grilled_pirarucu: { hold: 'two', half: 0.2 },
  surubim: { hold: 'two', half: 0.16 },
  grilled_surubim: { hold: 'two', half: 0.16 },
  fish_broth: { hold: 'two', half: 0.115 },
  hunters_stew: { hold: 'two', half: 0.13 },
  peach_palm_mash: { hold: 'two', half: 0.11 },
  cacao_porridge: { hold: 'two', half: 0.11 },
  jaguar_pelt: { hold: 'two', half: 0.17 },
  caiman_hide: { hold: 'two', half: 0.15 },
  clay: { hold: 'two', half: 0.075 },
  aruma_cane: { hold: 'two', half: 0.03, axis: [1, 0, 0], long: true },
  sleeping_mat: { hold: 'two', half: 0.08, long: true },
  bark_map: { hold: 'two', half: 0.2 },
  paddle: { hold: 'pole', half: 0.018, long: true },
  bow: { hold: 'one', half: 0.018, long: true },
  club: { hold: 'pole', half: 0.02, long: true },
  stone_axe: { hold: 'pole', half: 0.02, long: true },
  spear: { hold: 'pole', half: 0.018, long: true },
  spear_thrower: { hold: 'one', half: 0.018, long: true },
  blowgun: { hold: 'pole', half: 0.018, long: true },
  pole: { hold: 'two', half: 0.32 },
  pestle: { hold: 'pole', half: 0.036 },
  adze: { hold: 'pole', half: 0.02, axis: [0, 0.45, 0.9] },
  dig_stick: { hold: 'pole', half: 0.022 },
  drum_club: { hold: 'one', half: 0.026, axis: [0, 0.35, 0.94] },
  stirrer: { hold: 'one', half: 0.014 },
  blade: { hold: 'one', half: 0.02 },
  cup: { hold: 'one', half: 0.075 },
  torch: { hold: 'one', half: 0.018, long: true },
  gourd: { hold: 'one', half: 0.075 },
  greenstone_bead: { hold: 'one', half: 0.018 },
  macaw_feather: { hold: 'one', half: 0.01 },
  palm_fibre: { hold: 'one', half: 0.03 },
  herbs: { hold: 'one', half: 0.03 },
  hand_line: { hold: 'one', half: 0.035 },
};

export const graspOf = (thing: string): Grasp => GRASPS[thing] ?? SMALL;

/* ------------------------------ Shapes ----------------------------- */

const fruit = (count: number, spread: number, size: number, colors: readonly string[], stretch = 1) => heap(count, spread, size, colors, 7, stretch).map((part) => part.translate(0, -spread * 0.3, 0));
const fresh = (scale: number, wide = 1): THREE.BufferGeometry => fish(5).scale(scale, scale, scale * wide);

/** What tells one river fish from another: its shape, its colours, and dark bars or a coloured tail. */
interface Species {
  size: readonly [long: number, deep: number, wide: number];
  back: string;
  belly: string;
  fins: string;
  bars?: string;
  /** Colours the hinder part. */
  tail?: string;
  whiskers?: boolean;
}
const SPECIES = {
  piaba: { size: [0.42, 0.5, 0.42], back: '#6f7d80', belly: '#e6e3d6', fins: '#b8452c' },
  tucunare: { size: [0.85, 1.05, 0.95], back: '#6d7434', belly: '#e2c46a', fins: '#c8642c', bars: '#2b2e1c' },
  surubim: { size: [1.2, 0.72, 1.7], back: '#5b5a55', belly: '#ded8c8', fins: '#6d6a62', bars: '#1f1e1c', whiskers: true },
  pirarucu: { size: [1.5, 1.05, 1.3], back: '#4c5648', belly: '#a5a288', fins: '#7d2a20', tail: '#a8352a' },
} satisfies Record<string, Species>;

/** One of them, fresh or off the fire. Over the fire they brown, char in stripes, and are held by the stick. */
function caught(kit: Kit, name: keyof typeof SPECIES, grilled = false): void {
  const { size, back, belly, fins, bars, tail, whiskers }: Species = SPECIES[name];
  const body = fish(5);
  const [position, colour] = [body.attributes.position, body.attributes.color];
  const paint = new THREE.Color();
  // `fish` makes seven rings of nine corners, tail to nose, and then the fins.
  const rings = 63;
  for (let i = 0; i < position.count; i += 1) {
    const ring = Math.floor(i / 9);
    if (i >= rings) paint.set(fins);
    else {
      paint.set(back).lerp(new THREE.Color(belly), 0.5 - 0.5 * Math.cos(((i % 9) / 8) * Math.PI * 2));
      if (tail && ring < 3) paint.lerp(new THREE.Color(tail), 0.85 - ring * 0.25);
      if (bars && ring > 0 && ring < 6 && ring % 2 === 1) paint.lerp(new THREE.Color(bars), 0.6);
    }
    if (grilled) paint.lerp(new THREE.Color(i < rings && ring % 2 === 0 ? '#4a2712' : '#b06a30'), 0.8);
    colour.setXYZ(i, paint.r, paint.g, paint.b);
  }
  kit.add('leaf', body.scale(...size));
  if (whiskers) for (const side of [-1, 1]) kit.add('leaf', tube([v3(0.27, -0.01, side * 0.02), v3(0.36, 0.02, side * 0.07), v3(0.44, -0.04, side * 0.1)], 0.004, { sides: 4, color: grilled ? '#4a2712' : '#4b4a46' }));
  if (grilled) kit.add('timber', log(v3(-0.36 * size[0], -0.01, 0), v3(0.36 * size[0], 0.01, 0), 0.008, { sides: 5, color: '#8a6644', ends: '#c2a27a' }));
}

/** A fish split down the back and dried flat, pale inside. */
function split(kit: Kit, long: number, wide: number, color: string): void {
  kit.add('leaf', tint(new THREE.SphereGeometry(1, 12, 6).scale(0.24 * long, 0.012, 0.085 * wide), color, 0.75));
  kit.add('leaf', tint(new THREE.CylinderGeometry(0.004, 0.09 * wide, 0.11 * long, 3).scale(1, 1, 0.1).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(-0.26 * long, 0, 0), color, 0.6));
  for (let i = 0; i < 5; i += 1) kit.add('leaf', tint(new THREE.BoxGeometry(0.006, 0.004, 0.12 * wide * (1 - Math.abs(i - 2) * 0.16)).translate((i - 2) * 0.07 * long, 0.013, 0), '#6a4229'));
}
/** A hank of something thin, bound in the middle. */
function hank(kit: Kit, stuff: Stuff, color: string, turns: number, reach: number): void {
  for (let i = 0; i < turns; i += 1) {
    const off = (chance(i + 3) - 0.5) * 0.035;
    kit.add(stuff, tube([v3(off, reach, off), v3(0, 0, 0), v3(-off * 1.4, -reach * (0.8 + chance(i) * 0.4), off)], 0.005, { sides: 4, color, seed: i }));
  }
  kit.add('rope', new THREE.TorusGeometry(0.022, 0.008, 5, 10).rotateX(Math.PI / 2));
}
/** A hide folded over twice. */
function folded(kit: Kit, color: string, spots: string | null, width: number): void {
  for (let i = 0; i < 3; i += 1) kit.add('leaf', tint(new THREE.SphereGeometry(1, 12, 6).scale(width - i * 0.012, 0.022, 0.12).translate(0, (i - 1) * 0.03, 0), color, 0.75));
  if (spots) for (let i = 0; i < 26; i += 1) kit.add('leaf', tint(new THREE.SphereGeometry(0.013, 6, 4).scale(1.2, 0.3, 1).translate((chance(i) - 0.5) * width * 1.5, 0.05, (chance(i + 40) - 0.5) * 0.15), spots));
}
/** A bowl with something in it, filled to just under the rim. */
function bowlOf(kit: Kit, paint: number, scale: number, filling: string, mound = 0): void {
  kit.add('pottery', pot(BOWL, paint, scale, 18).translate(0, -0.06 * scale, 0));
  kit.add('leaf', tint(new THREE.SphereGeometry(0.185 * scale, 18, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.04 + mound, 1).translate(0, 0.042 * scale, 0), filling, 0.85));
}

/** Pieces lying in a bowl, spread evenly over it. */
function morsels(kit: Kit, count: number, spread: number, y: number, size: readonly [number, number, number], colours: readonly string[]): void {
  for (let i = 0; i < count; i += 1) {
    const [turn, out] = [i * 2.4, spread * Math.sqrt((i + 0.5) / count)];
    kit.add('leaf', tint(new THREE.SphereGeometry(1, 8, 6).scale(...size).rotateY(turn * 1.7).translate(Math.cos(turn) * out, y, Math.sin(turn) * out), colours[i % colours.length], 0.75));
  }
}

function shells(kit: Kit, open: boolean): void {
  for (let i = 0; i < 4; i += 1) {
    const [x, z] = [(i % 2 - 0.5) * 0.05, (i < 2 ? -0.5 : 0.5) * 0.045];
    const half = (tip: number) => new THREE.SphereGeometry(0.036, 9, 5).scale(1.25, 0.34, 0.75).rotateX(tip).rotateY(i * 1.3).translate(x, (i % 3) * 0.008, z);
    kit.add('rock', tint(half(open ? -0.45 : 0), '#33302c'));
    if (open) kit.add('leaf', tint(half(0.2).scale(0.9, 1, 0.9), '#e0a050'));
  }
}

const BUILD: Record<string, (kit: Kit) => void> = {
  acai_berries: (kit) => kit.add('leaf', ...fruit(34, 0.055, 0.011, ['#2c1a33', '#3a2240', '#241628'])),
  cacao_pods: (kit) => kit.add('leaf', tint(new THREE.SphereGeometry(0.043, 10, 8).scale(1.9, 1, 1), '#c98a28', 0.6)),
  cacao_seeds: (kit) => kit.add('leaf', ...Array.from({ length: 16 }, (_, i) => tint(new THREE.SphereGeometry(0.0125, 7, 5).scale(1.5, 0.75, 0.95).rotateY(i * 1.9).translate(Math.cos(i * 2.4) * 0.011 * Math.sqrt(i), 0.018 - 0.0012 * i, Math.sin(i * 2.4) * 0.011 * Math.sqrt(i)), ['#6e3f2a', '#7d4c34', '#5c3322'][i % 3], 0.7))),
  peach_palm_fruit: (kit) => kit.add('leaf', ...fruit(9, 0.05, 0.024, ['#d4662a', '#c24a22', '#dd8a34'], 1.2)),
  manioc_root: (kit) => kit.add('bark', log(v3(-0.15, 0, 0), v3(0.15, 0.01, 0), 0.036, { sides: 7, taper: 0.45, bend: 0.02, color: '#8a6a52', ends: '#d8cbb4', tile: 0.5 })),
  dried_pirarucu: (kit) => split(kit, 1.1, 1.5, '#b5583a'),
  copaiba_oil: (kit) =>
    // Stopped with a twist of leaf, so that it does not spill.
    kit.add('pottery', pot(BOTTLE, PAINT.plain, 0.5, 12).translate(0, -0.07, 0)).add('leaf', tint(new THREE.ConeGeometry(0.022, 0.055, 7).rotateX(Math.PI).translate(0, 0.075, 0), '#5f8a3a', 0.7)),
  farinha: (kit) => {
    basket(kit, 0.125, 0.1, 3, '#e8d6b2', -0.05);
    kit.add('leaf', tint(new THREE.SphereGeometry(0.115, 12, 5, 0, 6.283, 0, 1.571).scale(1, 0.45, 1).translate(0, 0.035, 0), '#ead9ae'));
  },
  firewood: (kit) => kit.add('bark', log(v3(-0.42, 0, 0), v3(0.42, 0.01, 0), 0.052, { sides: 7, bend: 0.018, seed: 4, color: '#a8927c', ends: '#c2a27a', tile: 0.8 })),
  bait: (kit) => kit.add('leaf', fresh(0.3), fresh(0.24).rotateY(0.6).translate(0, 0.02, 0.01)),
  palm_fibre: (kit) => hank(kit, 'leaf', '#c9b67e', 14, 0.19),
  aruma_cane: (kit) => {
    for (let i = 0; i < 7; i += 1) {
      const [y, z] = [(chance(i) - 0.5) * 0.045, (chance(i + 9) - 0.5) * 0.045];
      kit.add('leaf', log(v3(-0.55 - chance(i + 4) * 0.08, y, z), v3(0.55, y * 0.8, z * 0.8), 0.009, { sides: 5, color: i % 2 ? '#7f9a4a' : '#93a85a', ends: '#d9d8a8' }));
    }
    for (const x of [-0.25, 0.25]) kit.add('rope', new THREE.TorusGeometry(0.034, 0.006, 5, 10).rotateY(Math.PI / 2).translate(x, 0, 0));
  },
  clay: (kit) => kit.add('clay', stone(3, 0.085).translate(0, 0, 0)),
  unfired_pot: (kit) => kit.add('pottery', pot(COOKPOT, PAINT.plain, 0.75, 16).translate(0, -0.1, 0)),
  painted_pot: (kit) => kit.add('pottery', pot(COOKPOT, PAINT.spirals, 0.75, 16).translate(0, -0.1, 0)),
  woven_band: (kit) => kit.add('cloth', tint(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 16, 1, true), '#a23a24'), tint(new THREE.CylinderGeometry(0.0505, 0.0505, 0.014, 16, 1, true), '#e6d8b8')),
  herbs: (kit) => kit.add('leaf', herbs(9, 0, 0.17, 0, HERB_COLORS[2]).scale(0.75, 0.75, 0.75)),
  remedy: (kit) => kit.add('pottery', pot(BOWL, PAINT.gourd, 0.32, 14).translate(0, -0.02, 0)).add('leaf', tint(new THREE.CircleGeometry(0.055, 12).rotateX(-Math.PI / 2).translate(0, 0.012, 0), '#5f6f38')),
  mussels: (kit) => shells(kit, false),
  steamed_mussels: (kit) => shells(kit, true),
  piaba: (kit) => caught(kit, 'piaba'),
  tucunare: (kit) => caught(kit, 'tucunare'),
  surubim: (kit) => caught(kit, 'surubim'),
  pirarucu: (kit) => caught(kit, 'pirarucu'),
  grilled_piaba: (kit) => caught(kit, 'piaba', true),
  grilled_tucunare: (kit) => caught(kit, 'tucunare', true),
  grilled_surubim: (kit) => caught(kit, 'surubim', true),
  grilled_pirarucu: (kit) => caught(kit, 'pirarucu', true),
  dried_fish: (kit) => split(kit, 0.8, 0.95, '#d2a468'),
  game_meat: (kit) => kit.add('leaf', tint(new THREE.SphereGeometry(0.06, 10, 7).scale(1.5, 0.8, 0.9), '#8f3a30', 0.7)).add('timber', log(v3(0.05, 0, 0), v3(0.17, 0.02, 0), 0.012, { sides: 6, color: '#e8dcc6' })),
  roast_meat: (kit) => kit.add('leaf', tint(new THREE.SphereGeometry(0.058, 10, 7).scale(1.5, 0.8, 0.9), '#6b3d22', 0.6)).add('timber', log(v3(0.05, 0, 0), v3(0.17, 0.02, 0), 0.012, { sides: 6, color: '#cdbb9c' })),
  fish_broth: (kit) => {
    bowlOf(kit, PAINT.spirals, 0.56, '#c99a45');
    morsels(kit, 5, 0.06, 0.03, [0.026, 0.012, 0.016], ['#efe2c4', '#e2cfa6']);
    morsels(kit, 9, 0.085, 0.034, [0.011, 0.003, 0.005], ['#4f7a34', '#6b9442']);
  },
  hunters_stew: (kit) => {
    bowlOf(kit, PAINT.sooty, 0.64, '#6e3a1c');
    morsels(kit, 8, 0.08, 0.034, [0.024, 0.017, 0.019], ['#4a2413', '#e6d7ac', '#5a2d17']);
    morsels(kit, 6, 0.09, 0.05, [0.012, 0.003, 0.005], ['#5c8a3a']);
  },
  peach_palm_mash: (kit) => {
    bowlOf(kit, PAINT.gourd, 0.54, '#e08a2c', 0.3);
    morsels(kit, 5, 0.055, 0.045, [0.014, 0.011, 0.014], ['#c8501e', '#f0a848']);
  },
  cacao_porridge: (kit) => {
    bowlOf(kit, PAINT.frets, 0.54, '#5a3420', 0.1);
    morsels(kit, 9, 0.07, 0.034, [0.007, 0.004, 0.006], ['#e9dcb8', '#d8c492']);
  },
  jaguar_pelt: (kit) => folded(kit, '#c08a42', '#2e2017', 0.19),
  caiman_hide: (kit) => folded(kit, '#4c4f38', '#34372a', 0.165),
  macaw_feather: (kit) => kit.add('leaf', tint(new THREE.SphereGeometry(1, 8, 8).scale(0.017, 0.15, 0.003).translate(0, 0.13, 0), '#b3261e', 0.75)).add('timber', log(v3(0, -0.06, 0), v3(0, 0.2, 0), 0.0025, { sides: 4, color: '#e8dfcc' })),
  greenstone_bead: (kit) => kit.add('rock', tint(new THREE.TorusGeometry(0.014, 0.008, 8, 14), '#4f8a68')),
  /* Tools. */
  bark_map: (kit) => {
    kit.add('cloth', tint(new THREE.CylinderGeometry(0.052, 0.052, 0.46, 12).rotateZ(Math.PI / 2), '#d2b383'));
    for (const x of [-0.13, 0.13]) kit.add('cloth', tint(new THREE.CylinderGeometry(0.056, 0.056, 0.035, 12).rotateZ(Math.PI / 2).translate(x, 0, 0), '#9c3320'));
  },
  carry_basket: (kit) => basket(kit, 0.235, 0.22, 20, '#c9a070', -0.11),
  cast_net: (kit) => {
    for (let i = 0; i < 9; i += 1) kit.add('rope', tint(new THREE.TorusGeometry(0.1 + chance(i) * 0.03, 0.014, 5, 16).rotateX(Math.PI / 2 + (chance(i + 9) - 0.5) * 0.7).translate(0, (i - 4) * 0.012, 0), i % 2 ? '#e8d9b4' : '#cdb98c'));
    for (let i = 0; i < 6; i += 1) kit.add('clay', tint(new THREE.SphereGeometry(0.018, 6, 5), '#8d6248').translate(Math.cos(i) * 0.12, -0.09 - chance(i) * 0.04, Math.sin(i) * 0.12));
  },
  hand_line: (kit) => {
    for (let i = 0; i < 4; i += 1) kit.add('rope', tint(new THREE.TorusGeometry(0.05, 0.005, 5, 14).rotateX((i - 1.5) * 0.12).translate(0, 0, (i - 1.5) * 0.008), '#e4d3a8'));
  },
  paddle: (kit) => kit.add('timber', ...paddle(3).map((part) => part.translate(0, -0.8, 0))),
  gourd: (kit) => kit.add('pottery', pot(BOTTLE, PAINT.gourd, 0.72, 14).translate(0, -0.09, 0)),
  sleeping_mat: (kit) => kit.add('weave', tint(new THREE.CylinderGeometry(0.075, 0.08, 1.2, 12), '#d6bb86', 0.7)).add('rope', new THREE.TorusGeometry(0.08, 0.008, 5, 14).rotateX(Math.PI / 2).translate(0, 0.2, 0)),
  torch: (kit) => {
    kit.add('timber', log(v3(0, -0.3, 0), v3(0, 0.3, 0), 0.016, { sides: 7, bend: 0.008, taper: 1.15, color: '#6b4a30', ends: '#b08d64', seed: 5 }));
    // Strips of bark and resin, bound on and burnt black at the top.
    kit.add('bark', tint(new THREE.CylinderGeometry(0.036, 0.024, 0.2, 10, 3).translate(0, 0.33, 0), '#3a2a1f', 0.8), tint(new THREE.SphereGeometry(0.036, 9, 6).scale(1, 0.55, 1).translate(0, 0.43, 0), '#120d0b'));
    kit.add('rope', ...[0.26, 0.32, 0.38].map((y) => lashing(v3(0, y, 0), v3(0.12, 1, 0.05), 0.029 + (y - 0.26) * 0.06, 0.018)), lashing(v3(0, 0, 0), v3(0, 1, 0), 0.0165, 0.14));
  },
  /* Things of the place, and what one works with. */
  cup: (kit) => kit.add('pottery', pot(BOWL, PAINT.gourd, 0.42, 14).translate(0, -0.027, 0)),
  blade: (kit) => kit.add('rock', tint(new THREE.SphereGeometry(1, 7, 5).scale(0.006, 0.026, 0.075).translate(0, 0, 0.05), '#6f7468')).add('timber', log(v3(0, 0, -0.06), v3(0, 0, 0.02), 0.014, { sides: 6, color: '#7a5636' })),
  stirrer: (kit) => kit.add('timber', log(v3(0, 0.16, -0.05), v3(0, -0.3, 0.08), 0.012, { sides: 6, color: '#8a6644', ends: '#c2a27a' })),
  shuttle: (kit) => kit.add('timber', tint(new THREE.SphereGeometry(1, 10, 6).scale(0.13, 0.012, 0.022), '#7a5636')).add('cloth', tint(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 8).rotateZ(Math.PI / 2), '#a23a24')),
  pole: (kit) => kit.add('timber', log(v3(-0.8, 0, 0), v3(0.8, 0.02, 0), 0.035, { sides: 7, bend: 0.015, color: '#8a6d50', ends: '#c2a27a' })),
  pestle: (kit) => kit.add('timber', log(v3(0, -0.5, 0), v3(0, 0.5, 0), 0.036, { sides: 7, color: '#a27c56' })),
  adze: (kit) => kit.add('timber', log(v3(0, -0.12, -0.2), v3(0, 0.12, 0.25), 0.019, { sides: 6, color: '#8a6644' })).add('rock', stone(2, 0.06).scale(0.7, 0.8, 1.7).translate(0, 0.1, 0.26)),
  dig_stick: (kit) => kit.add('timber', log(v3(0, -0.45, 0), v3(0, 0.4, 0), 0.022, { sides: 5, color: '#7d6248' })),
  drum_club: (kit) => kit.add('timber', log(v3(0, -0.12, -0.33), v3(0, 0.12, 0.33), 0.028, { sides: 6, color: '#6f573f' })),
};

const CLUE_COLORS = { buriti_knot: '#c9b67e', painted_potsherd: '#a9643c', bark_spiral: '#8a6a4a' } as const;
const kits = new Map<string, Kit>();

/** True for everything a hand can be given. */
export function hasModel(thing: string): boolean {
  return thing in BUILD || thing in CLUE_COLORS || (isWeapon(thing) && thing !== 'fists');
}

/** One to hold. Copies share their shapes. Null for something nobody has made a model of. */
export function thingModel(thing: string, materials: Materials): THREE.Group | null {
  if (isWeapon(thing) && thing !== 'fists') return weaponKit(thing).build(materials, (stuff) => stuff === 'timber' || stuff === 'gear');
  let kit = kits.get(thing);
  if (!kit) {
    kit = new Batch<Stuff>();
    if (thing in CLUE_COLORS) kit.add('leaf', tint(CLUE_GEOMETRY[thing as keyof typeof CLUE_COLORS].clone(), CLUE_COLORS[thing as keyof typeof CLUE_COLORS]));
    else if (BUILD[thing]) BUILD[thing](kit);
    else return null;
    kits.set(thing, kit);
  }
  return kit.build(materials);
}
