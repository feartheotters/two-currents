/* The scenes that open and close each chapter of the story after the flood. */

import type { CameraBeat, Condition, SceneBeat, SceneDefinition } from '../../sim/scenes';
import { GOALS } from '../goals';

const shot = (target: string, framing: CameraBeat['framing'], duration = 4): CameraBeat => ({ target, framing, duration });
/** Which ending the story goes on from: a, b or c. */
const path = (letter: 'a' | 'b' | 'c'): Condition => ({ stat: `flag.path_${letter}`, min: 1 });
const notPath = (letter: 'a' | 'b' | 'c'): Condition => ({ stat: `flag.path_${letter}`, max: 0 });

const scenes: SceneDefinition[] = [
  {
    id: 'other_tide_opens',
    act: 3,
    title: 'The Other Tide',
    gallery: false,
    beats: [
      { camera: shot('island', 'high', 5), proseId: 'tide_1' },
      { camera: shot('player', 'close', 3), proseId: 'tide_2' },
    ],
  },
  {
    id: 'reunion',
    act: 3,
    title: 'Different Tides, One Shore',
    beats: [
      { camera: shot('island', 'orbit', 6), proseId: 'reunion_1', imageSlot: 'scene_island' },
      { camera: shot('companion', 'medium', 4), proseId: 'reunion_2' },
      { camera: shot('player', 'close', 3), proseId: 'reunion_3' },
    ],
  },
  {
    id: 'cord_opens',
    act: 3,
    title: 'The Cord',
    gallery: false,
    beats: [
      { camera: shot('island', 'high', 5), proseId: 'cord_open_a', when: path('a') },
      { camera: shot('river', 'high', 5), proseId: 'roof_open_b', when: path('b') },
      { camera: shot('island', 'high', 5), proseId: 'roof_open_c', when: path('c') },
      { camera: shot('player', 'medium', 4), proseId: 'cord_open_2' },
    ],
  },
  {
    id: 'cord_full',
    act: 3,
    title: 'Four Knots',
    gallery: false,
    beats: [
      { camera: shot('companion', 'medium', 4), proseId: 'cord_full_1' },
      { camera: shot('player', 'close', 3), proseId: 'cord_full_2' },
    ],
  },
  {
    id: 'roof_done',
    act: 3,
    title: 'Under Our Own Thatch',
    gallery: false,
    beats: [
      { camera: shot('island', 'wide', 5), proseId: 'roof_done_1' },
      { camera: shot('companion', 'close', 3), proseId: 'roof_done_2' },
    ],
  },
  {
    id: 'fever_opens',
    act: 3,
    title: 'What the Water Left',
    beats: [
      { camera: shot('river', 'high', 5), proseId: 'fever_1' },
      { camera: shot('port', 'wide', 5), proseId: 'fever_2' },
      { camera: shot('bluff', 'wide', 4), proseId: 'fever_3_a', when: path('a') },
      { camera: shot('player', 'close', 4), proseId: 'fever_3_b', when: notPath('a') },
      { camera: shot('kaue', 'close', 4), proseId: 'fever_4' },
    ],
  },
  {
    id: 'fever_breaks',
    act: 3,
    title: 'The Fever Breaks',
    gallery: false,
    beats: [
      { camera: shot('port', 'wide', 5), proseId: 'fever_done_swift', when: { stat: 'flag.fever_swift', min: 1 } },
      { camera: shot('port', 'wide', 5), proseId: 'fever_done_slow', when: { stat: 'flag.fever_swift', max: 0 } },
      { camera: shot('ubirajara', 'medium', 4), proseId: 'fever_done_2' },
    ],
  },
  {
    id: 'weir_shared',
    act: 3,
    title: 'What One Weir Feeds',
    beats: [
      { camera: shot('taina', 'medium', 4), proseId: 'weir_done_1' },
      { camera: shot('ford', 'wide', 5), proseId: 'weir_done_2' },
      { camera: shot('ford', 'high', 5), proseId: 'weir_done_3' },
    ],
  },
  {
    id: 'joining_opens',
    act: 3,
    title: 'Word From Both Councils',
    gallery: false,
    beats: [
      { camera: shot('island', 'high', 5), proseId: 'joining_open_1' },
      { camera: shot('bluff', 'wide', 5), proseId: 'joining_open_a', when: path('a') },
      { camera: shot('bluff', 'wide', 5), proseId: 'joining_open_b', when: path('b') },
      { camera: shot('port', 'wide', 5), proseId: 'joining_open_c', when: path('c') },
      { camera: shot('player', 'medium', 4), proseId: 'joining_open_3' },
    ],
  },
  {
    id: 'joining',
    act: 3,
    title: 'The Joining',
    beats: [
      { camera: shot('island', 'orbit', 6), proseId: 'joining_1', imageSlot: 'scene_island' },
      { camera: shot('island', 'wide', 5), proseId: 'joining_2' },
      // What they have heard: one line for each knot in the cord.
      ...GOALS.map(({ id }, index): SceneBeat => ({ camera: shot(index % 2 ? 'player' : 'island', index % 2 ? 'medium' : 'wide', 4), proseId: `joining_knot_${id}`, when: { stat: `flag.knot_${id}`, min: 1 } })),
      { camera: shot('companion', 'medium', 5), proseId: 'joining_3' },
      { camera: shot('island', 'orbit', 6), proseId: 'joining_a', when: path('a') },
      { camera: shot('island', 'orbit', 6), proseId: 'joining_b', when: path('b') },
      { camera: shot('island', 'orbit', 6), proseId: 'joining_c', when: path('c') },
    ],
  },
];

export default scenes;
