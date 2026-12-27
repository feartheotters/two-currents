/* The night on the island, before the flood: firelight, the river, and a cut to dawn. Staged on a set of its own. */

import { ISLAND } from '../places';
import type { CameraBeat, Hold, Lens, SceneBeat, SceneDefinition, StageSet } from '../../sim/scenes';

/** The east shore of the island, where the bank drops into deep water and the sun comes up over it. */
const BEARING = (-21 * Math.PI) / 180;
const SHORE = 23.2;
const SET = {
  x: ISLAND.x + Math.cos(BEARING) * SHORE,
  z: ISLAND.z + Math.sin(BEARING) * SHORE,
  facing: Math.PI / 2 - BEARING,
  waterLevel: 3.9,
};
const FIRE = { right: -0.35, out: -4.2, power: 1.1 };
/** To the waist. */
const DEPTH = 0.95;
/** Half the distance between them. */
const APART = 0.25;
const [LEFT, RIGHT, LAND] = [Math.PI / 2, -Math.PI / 2, Math.PI];

function river(yara: Hold, kaue: Hold, apart = APART): StageSet {
  return {
    ...SET,
    hour: 21.5,
    fire: FIRE,
    cast: {
      yara: { right: -apart, out: 0, turn: Math.PI / 2, anim: 'idle', nudity: 'under', depth: DEPTH, hold: { gaze: 'partner', ...yara } },
      kaue: { right: apart, out: 0, turn: -Math.PI / 2, anim: 'idle', nudity: 'under', depth: DEPTH, hold: { gaze: 'partner', ...kaue } },
    },
  };
}

const HOLDING: Hold = { hands: { l: 'held', r: 'held' } };

const DAWN: StageSet = {
  ...SET,
  hour: 6,
  fire: { ...FIRE, power: 0.6 },
  cast: {
    yara: { right: -0.2, out: -2.4, turn: 0.1, anim: 'idle', nudity: 'clad', hold: { gaze: 'water', tip: -0.3, hands: { r: 'beside' } } },
    kaue: { right: 0.2, out: -2.4, turn: -0.1, anim: 'idle', nudity: 'clad', hold: { gaze: 'water', tip: 0.08, hands: { l: 'beside' } } },
  },
};

const shot = (lens: Lens, duration = 3): CameraBeat => ({ target: 'player', framing: 'close', duration, lens });
const middle = (part: 'face' | 'hands'): Lens['on'] =>
  part === 'face' ? [{ who: 'yara', part: 'face' }, { who: 'kaue', part: 'face' }] : (['yara', 'kaue'] as const).flatMap((who) => [{ who, part: 'hand_l' as const }, { who, part: 'hand_r' as const }]);

const beats: SceneBeat[] = [
  { dark: true, camera: { target: 'player', framing: 'medium', duration: 0.9 } },
  { stage: river(HOLDING, HOLDING), camera: shot({ on: { right: -0.22, out: -0.6, up: 0.7 }, angle: 0.3, distance: 6.5, rise: 0.5, size: 2.5, push: 0.1 }), proseId: 'river_1' },
  { camera: shot({ on: [{ who: 'yara', part: 'face' }], angle: RIGHT - 0.62, distance: 1.05, rise: 0.05, size: 0.44, push: 0.012 }), proseId: 'river_2' },
  { camera: shot({ on: middle('hands'), angle: LAND - 0.35, distance: 0.95, rise: 0.4, size: 0.42, drift: 0.02 }, 4) },
  { camera: shot({ on: [{ who: 'kaue', part: 'face' }], angle: LEFT + 0.62, distance: 1.05, rise: 0, size: 0.46, push: 0.012 }), proseId: 'river_3' },
  {
    stage: river({ hands: { l: 'arm' }, eyes: 0.35, smile: 0.4, tip: -0.12 }, { hands: { l: 'cheek', r: 'arm' }, reach: 1.6, bow: 0.05 }),
    camera: shot({ on: [{ who: 'yara', part: 'face' }], angle: RIGHT - 0.8, distance: 1.1, rise: 0.04, size: 0.46, push: 0.01 }),
    proseId: 'river_4',
  },
  {
    stage: river({ lean: 0.05, hands: { l: 'shoulder', r: 'arm' }, eyes: 1, bow: -0.02 }, { lean: 0.08, hands: { r: 'cheek', l: 'shoulder' }, eyes: 1, bow: 0.38 }, 0.175),
    camera: shot({ on: middle('face'), angle: LAND - 0.12, distance: 1.7, rise: 0.02, size: 0.56, drift: 0.015, push: 0.02 }),
    proseId: 'river_5',
  },
  { dark: true, camera: shot({ on: middle('face'), angle: 0.3, distance: 1.6, rise: 0.02, size: 0.68 }, 2) },
  { stage: DAWN, camera: shot({ on: { right: 0, out: 0, up: 1.9 }, angle: LAND + 0.1, distance: 5.4, rise: 0.35, size: 3.3, push: 0.08 }), proseId: 'river_6' },
];

const scenes: SceneDefinition[] = [{ id: 'river_night', act: 1, title: 'The Night of the Greenstone', beats }];

export default scenes;
