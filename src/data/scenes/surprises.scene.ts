/* Surprises that ask something of you: the tracks on the ridge, the urn in the bank, the stranger by the fire. */

import type { CameraBeat, SceneDefinition } from '../../sim/scenes';

const close: CameraBeat = { target: 'player', framing: 'close', duration: 2.4 };
const behind: CameraBeat = { target: 'player', framing: 'over_shoulder', duration: 2.4 };

const scenes: SceneDefinition[] = [
  {
    id: 'curupira',
    act: 2,
    title: 'Tracks on the Ridge',
    gallery: false,
    beats: [
      { camera: behind, proseId: 'curupira_1' },
      {
        camera: close,
        proseId: 'curupira_2',
        choices: [
          { id: 'gift', labelId: 'curupira_choice_gift', requires: { anyItem: true }, effects: [{ stat: 'flag.curupira_gift', delta: 1 }], then: [{ proseId: 'curupira_gift', camera: behind }] },
          { id: 'follow', labelId: 'curupira_choice_follow', effects: [{ stat: 'flag.curupira_followed', delta: 1 }], then: [{ proseId: 'curupira_followed', camera: { target: 'player', framing: 'medium', duration: 3 } }] },
          { id: 'leave', labelId: 'curupira_choice_leave', then: [{ proseId: 'curupira_left', camera: behind }] },
        ],
      },
    ],
  },
  {
    id: 'urn',
    act: 2,
    title: 'What the Bank Was Keeping',
    gallery: false,
    beats: [
      { camera: behind, proseId: 'urn_1' },
      {
        camera: close,
        proseId: 'urn_2',
        choices: [
          { id: 'cover', labelId: 'urn_choice_cover', effects: [{ stat: 'communityTrust', delta: 1 }, { stat: 'personal.warmth', delta: 1 }], then: [{ proseId: 'urn_covered', camera: behind }] },
          { id: 'take', labelId: 'urn_choice_take', effects: [{ stat: 'flag.urn_taken', delta: 1 }, { stat: 'personal.longing', delta: 1 }], then: [{ proseId: 'urn_took', camera: close }] },
        ],
      },
    ],
  },
  {
    id: 'stranger',
    act: 2,
    title: 'The Man in the Leaf Hat',
    gallery: false,
    beats: [
      { camera: { target: 'player', framing: 'medium', duration: 3 }, proseId: 'stranger_1' },
      {
        camera: close,
        proseId: 'stranger_2',
        choices: [
          { id: 'hat', labelId: 'stranger_choice_hat', effects: [{ stat: 'flag.stranger_hat', delta: 1 }], then: [{ proseId: 'stranger_hat', camera: { target: 'pier', framing: 'wide', duration: 4 } }] },
          { id: 'follow', labelId: 'stranger_choice_follow', effects: [{ stat: 'flag.stranger_followed', delta: 1 }], then: [{ proseId: 'stranger_followed', camera: { target: 'river', framing: 'high', duration: 4 } }] },
          { id: 'watch', labelId: 'stranger_choice_watch', then: [{ proseId: 'stranger_watched', camera: close }] },
        ],
      },
    ],
  },
];

export default scenes;
