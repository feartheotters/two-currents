/* ================================================================== */
/*  What reaches the ear: how loud, from which side, how dull and how  */
/*  much echo. And what kind of place this is, for the steady sounds.  */
/* ================================================================== */

import { gap } from '../data/planet';
import { SOUNDS, type VoiceId } from '../data/sounds';
import { boulderTop } from '../sim/boulders';
import { getLayout } from '../sim/layout';
import { deckAt, groundBlend, groundHeight } from '../sim/terrain';
import { depthAt } from '../sim/water';
import type { WorldObject } from '../sim/types';
import { distance } from '../sim/math';
import { treesNear } from '../sim/woods';

export interface Ear {
  x: number;
  y: number;
  z: number;
  /** Which way it faces, level with the ground. */
  fx: number;
  fz: number;
}

export interface Heard {
  gain: number;
  /** -1 left to 1 right. */
  pan: number;
  /** Everything above this many Hz has been lost on the way. */
  cut: number;
  /** Share that arrives off the trees. */
  echo: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function hear(voice: VoiceId, at: { x: number; y: number; z: number }, ear: Ear, woods: number): Heard {
  const { level, carry } = SOUNDS[voice];
  const [dx, dy, dz] = [gap(at.x - ear.x), at.y - ear.y, gap(at.z - ear.z)];
  const away = Math.hypot(dx, dy, dz);
  const flat = Math.max(0.001, Math.hypot(dx, dz));
  // Facing +z, +x is on the left.
  const right = (dz * ear.fx - dx * ear.fz) / flat;
  const ahead = (dx * ear.fx + dz * ear.fz) / flat;
  return {
    gain: (level / (1 + (away / carry) ** 1.6)) * smooth(carry * 7, carry * 4, away),
    pan: right * 0.65 * smooth(0.5, 4, flat),
    cut: 700 + 14500 * Math.exp(-away / 75) * (ahead < 0 ? 0.75 : 1),
    echo: (0.06 + 0.5 * (away / (away + 40))) * (0.35 + 0.65 * woods),
  };
}

/** Over what the wind blows and the water laps, here. */
export interface Place {
  /** 0 in the open to 1 deep among trees. */
  woods: number;
  /** Metres to the nearest water, and where it is. */
  water: number;
  shore: { x: number; z: number };
  fire: { x: number; y: number; z: number } | null;
}

const LOOK = [0, 4, 9, 16, 26, 40, 60];

/** `burns` says which hearths can be heard, and `others` is where else something burns. */
export function survey(x: number, z: number, waterLevel: number, burns: (fire: WorldObject) => boolean = () => true, others: ReadonlyArray<{ x: number; z: number }> = []): Place {
  const layout = getLayout();
  let trees = 0;
  for (const index of treesNear(x, z, 45)) {
    const tree = layout.trees[index];
    const away = Math.abs(gap(tree.x - x)) + Math.abs(gap(tree.z - z));
    if (away < 45 && tree.species !== 'manioc' && tree.species !== 'cacao') trees += 1 - away / 45;
  }
  let water = 120;
  let shore = { x, z };
  search: for (const reach of LOOK) {
    for (let k = 0; k < (reach === 0 ? 1 : 12); k += 1) {
      const [px, pz] = [x + Math.cos(k * 0.5236) * reach, z + Math.sin(k * 0.5236) * reach];
      if (depthAt(px, pz, waterLevel) < 0.12) continue;
      water = reach;
      shore = { x: px, z: pz };
      break search;
    }
  }
  let fire: Place['fire'] = null;
  let best = 25;
  for (const object of [...layout.objects.filter((one) => one.type === 'hearth' && burns(one)), ...others]) {
    const away = distance(object.x, object.z, x, z);
    if (away >= best) continue;
    best = away;
    fire = { x: object.x, y: (deckAt(object.x, object.z) ?? groundHeight(object.x, object.z)) + 0.2, z: object.z };
  }
  return { woods: Math.min(1, trees / 9), water, shore, fire };
}

/** Loudness of the steady sounds, as shares of their own level. */
export function beds(place: Place, hour: number, gust: number): Record<'leaves' | 'river' | 'cicadas' | 'crickets' | 'frogs', number> {
  const night = Math.max(smooth(18.2, 19.3, hour), 1 - smooth(4.8, 5.9, hour));
  const heat = smooth(8.5, 10.5, hour) * (1 - smooth(16, 17.5, hour));
  const wet = 1 / (1 + (place.water / 13) ** 1.6);
  return {
    leaves: (0.22 + 0.78 * place.woods) * (0.45 + 0.75 * gust),
    river: 0.03 + wet,
    cicadas: heat * (0.25 + 0.75 * place.woods),
    crickets: night * (0.45 + 0.55 * place.woods),
    frogs: night * smooth(48, 8, place.water),
  };
}

/** Insects and frogs swell and sink over minutes and stop for a while, each in its own time. 0.15 to 1. */
export function swellAt(time: number, which: number): number {
  const slow = 0.5 + 0.3 * Math.sin(time * 0.047 + which * 2.1) + 0.2 * Math.sin(time * 0.113 + which * 4.7);
  return 0.15 + 0.85 * smooth(0.1, 0.9, slow);
}

/** How hard the wind blows here and now, 0.2 to 1. The leaves on screen move to the same numbers (leafMaterial.ts). */
export function gustAt(time: number, x: number, z: number): number {
  return 0.6 + 0.4 * Math.sin(time * 0.31 + x * 0.013 + z * 0.017);
}

export function stepSound(x: number, y: number, z: number, waterLevel: number): VoiceId {
  const deck = deckAt(x, z);
  if (deck !== null && Math.abs(deck - y) < 0.5) return 'step_wood';
  const stone = boulderTop(x, z);
  if (stone !== null && Math.abs(stone - y) < 0.4) return 'step_earth';
  if (depthAt(x, z, waterLevel) > 0.12) return 'step_wade';
  return groundBlend(x, z).earth > 0.5 ? 'step_earth' : 'step_leaf';
}
