/* Opening, the drowning of the causeway, arrival, and the three endings. */

import type { CameraBeat, SceneBeat, SceneDefinition } from '../../sim/scenes';

function shot(target: string, framing: CameraBeat['framing'], duration = 2.4): CameraBeat {
  return { target, framing, duration };
}

/** The last line of an ending: tender or aching, set from both lovers' personal state. */
function coda(tenderId: string, achingId: string): SceneBeat[] {
  return [
    { proseId: tenderId, camera: shot('island', 'orbit', 6), when: { stat: 'flag.coda_tender', min: 1 } },
    { proseId: achingId, camera: shot('island', 'orbit', 6), when: { stat: 'flag.coda_tender', max: 0 } },
  ];
}

const scenes: SceneDefinition[] = [
  {
    id: 'opening_yara',
    act: 1,
    title: 'The Early Flood',
    beats: [
      { camera: shot('causeway', 'high', 4), proseId: 'open_flood', imageSlot: 'scene_causeway' },
      { camera: shot('bluff', 'wide', 4), proseId: 'open_dispute' },
      { camera: shot('pier', 'wide', 4), proseId: 'open_yara_1' },
      { camera: shot('player', 'close', 3), proseId: 'open_yara_2' },
      { camera: shot('player', 'over_shoulder', 3), proseId: 'open_signs' },
      { camera: shot('island', 'orbit', 6), proseId: 'open_goal' },
      { camera: shot('player', 'medium', 4), proseId: 'open_cord' },
    ],
  },
  {
    id: 'opening_kaue',
    act: 1,
    title: 'The Early Flood',
    beats: [
      { camera: shot('causeway', 'high', 4), proseId: 'open_flood', imageSlot: 'scene_causeway' },
      { camera: shot('port', 'wide', 4), proseId: 'open_dispute' },
      { camera: shot('bluff', 'wide', 4), proseId: 'open_kaue_1' },
      { camera: shot('player', 'close', 3), proseId: 'open_kaue_2' },
      { camera: shot('player', 'over_shoulder', 3), proseId: 'open_signs' },
      { camera: shot('island', 'orbit', 6), proseId: 'open_goal' },
      { camera: shot('player', 'medium', 4), proseId: 'open_cord' },
    ],
  },
  {
    id: 'causeway_drowns',
    act: 2,
    title: 'The Causeway Goes Under',
    beats: [
      { camera: shot('causeway', 'high', 5), proseId: 'causeway_drowns_1', imageSlot: 'scene_causeway' },
      { camera: shot('causeway', 'wide', 4), proseId: 'causeway_drowns_2' },
    ],
  },
  {
    id: 'arrive_island',
    act: 3,
    title: 'The Island of the Great Samaúma',
    beats: [
      { camera: shot('island', 'orbit', 6), proseId: 'arrive_island_1', imageSlot: 'scene_island' },
      { camera: shot('island', 'high', 5), proseId: 'arrive_island_2' },
      { camera: shot('player', 'close', 3), proseId: 'arrive_island_warm', when: { stat: 'personal.warmth', min: 6 } },
      { camera: shot('player', 'close', 3), proseId: 'arrive_island_longing', when: { stat: 'personal.longing', min: 6 } },
    ],
  },
  {
    id: 'ending_a',
    act: 3,
    title: 'The Joined Greenstone',
    beats: [
      { camera: shot('island', 'wide', 5), proseId: 'end_a_1', imageSlot: 'scene_ending_a' },
      { camera: shot('companion', 'close', 3), proseId: 'end_a_2' },
      { camera: shot('port', 'wide', 5), proseId: 'end_a_3' },
      { camera: shot('island', 'high', 5), proseId: 'end_a_4' },
      ...coda('end_a_tender', 'end_a_aching'),
    ],
  },
  {
    id: 'ending_b',
    act: 3,
    title: 'Shelter in the Storm',
    beats: [
      { camera: shot('island', 'wide', 5), proseId: 'end_b_1', imageSlot: 'scene_ending_b' },
      { camera: shot('companion', 'close', 3), proseId: 'end_b_2' },
      { camera: shot('bluff', 'wide', 5), proseId: 'end_b_3' },
      { camera: shot('river', 'high', 5), proseId: 'end_b_4' },
      ...coda('end_b_tender', 'end_b_aching'),
    ],
  },
  {
    id: 'ending_c',
    act: 3,
    title: 'Echoes on the Water',
    beats: [
      { camera: shot('island', 'high', 5), proseId: 'end_c_1', imageSlot: 'scene_ending_c' },
      { camera: shot('island_fire', 'medium', 4), proseId: 'end_c_2' },
      { camera: shot('island_root', 'close', 4), proseId: 'end_c_3' },
      { camera: shot('player', 'medium', 4), proseId: 'end_c_4' },
      ...coda('end_c_tender', 'end_c_aching'),
    ],
  },
];

export default scenes;
