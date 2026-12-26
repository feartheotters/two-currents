/* One "read a sign" scene for every sign type and meaning, built from the clue data. */

import { CLUE_MEANINGS, CLUE_TYPES, clueProseIdFor, clueSceneIdFor, type ClueMeaningDefinition, type ClueTypeDefinition } from '../clues';
import { RULES } from '../rules';
import type { SceneChoice, SceneDefinition } from '../../sim/scenes';

function guess(option: ClueMeaningDefinition, truth: ClueMeaningDefinition): SceneChoice {
  const correct = option.id === truth.id;
  return {
    id: option.id,
    labelId: option.guessLabelId,
    effects: correct
      ? [{ stat: 'trailResonance', delta: RULES.clueReadResonance }, { stat: 'personal.warmth', delta: 1 }]
      : [{ stat: 'personal.longing', delta: RULES.clueMisreadLonging }],
    then: [{ proseId: correct ? 'clue_read_right' : 'clue_read_wrong', camera: { target: 'player', framing: 'close', duration: 2 } }],
  };
}

function signScene(type: ClueTypeDefinition, meaning: ClueMeaningDefinition): SceneDefinition {
  return {
    id: clueSceneIdFor(type.id, meaning.id),
    act: 2,
    title: `A Sign: ${type.name}`,
    gallery: false,
    beats: [
      { camera: { target: 'player', framing: 'over_shoulder', duration: 1.6 }, proseId: 'clue_found_intro' },
      { proseId: clueProseIdFor(type.id, meaning.id), choices: CLUE_MEANINGS.map((option) => guess(option, meaning)) },
    ],
  };
}

const scenes: SceneDefinition[] = CLUE_TYPES.flatMap((type) => CLUE_MEANINGS.map((meaning) => signScene(type, meaning)));

export default scenes;
