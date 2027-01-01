/* ================================================================== */
/*  Every sound in the world: what it is called, how loud it is, and   */
/*  how far it carries. How each is made is in src/audio/voices.ts.    */
/* ================================================================== */

export type VoiceId =
  | 'howl_deep' | 'howl_high' | 'macaw_1' | 'macaw_2' | 'macaw_chat' | 'boto_blow' | 'boto_dive' | 'otter_call' | 'otter_snort' | 'caiman_hiss' | 'caiman_bellow' | 'jaguar_saw' | 'jaguar_growl' | 'tapir_whistle' | 'eagle_scream' | 'snake_hiss' | 'snake_rattle' | 'snake_whisper'
  | 'piha' | 'tinamou' | 'toucan' | 'wren' | 'oropendola' | 'antbird' | 'potoo' | 'nightjar' | 'siren_cicada' | 'frog_trill'
  | 'swing' | 'blow_land' | 'body_fall' | 'bow_loose' | 'dart_puff' | 'shaft_stick' | 'grunt' | 'gasp' | 'whistle' | 'laugh_low' | 'laugh_high'
  | 'step_earth' | 'step_leaf' | 'step_wood' | 'step_wade' | 'paddle'
  | 'leaves' | 'river' | 'cicadas' | 'crickets' | 'frogs' | 'fire';

export interface VoiceInfo {
  /** Name in the Dev panel. */
  label: string;
  /** Loudness up close, 0 to 1. */
  level: number;
  /** Metres at which it has dropped to half. */
  carry: number;
  /** For what an animal says to itself: once heard, it is not heard again for this many seconds, whichever animal it is. Warnings have none. */
  rest?: number;
}

export const SOUNDS: Record<VoiceId, VoiceInfo> = {
  howl_deep: { label: 'Howler, deep', level: 0.44, carry: 48, rest: 16 },
  howl_high: { label: 'Howler, higher', level: 0.36, carry: 45, rest: 16 },
  macaw_1: { label: 'Macaw, flying', level: 0.26, carry: 34, rest: 30 },
  macaw_2: { label: 'Macaw, answering', level: 0.23, carry: 34, rest: 30 },
  macaw_chat: { label: 'Tame macaw muttering', level: 0.14, carry: 12, rest: 60 },
  boto_blow: { label: 'Dolphin breath', level: 0.38, carry: 18 },
  boto_dive: { label: 'Dolphin going under', level: 0.3, carry: 14 },
  otter_call: { label: 'Giant otter calling', level: 0.28, carry: 24, rest: 45 },
  otter_snort: { label: 'Giant otter snort', level: 0.28, carry: 16, rest: 20 },
  snake_hiss: { label: 'Snake hiss', level: 0.45, carry: 8 },
  snake_rattle: { label: 'Tail shaken in dry leaves', level: 0.5, carry: 9 },
  snake_whisper: { label: 'Snake speaking', level: 0.5, carry: 8 },
  caiman_hiss: { label: 'Caiman hiss', level: 0.5, carry: 9 },
  caiman_bellow: { label: 'Caiman rumble', level: 0.48, carry: 30, rest: 45 },
  jaguar_saw: { label: 'Jaguar calling', level: 0.6, carry: 45, rest: 90 },
  jaguar_growl: { label: 'Jaguar growl', level: 0.65, carry: 11 },
  tapir_whistle: { label: 'Tapir whistling', level: 0.24, carry: 22, rest: 90 },
  eagle_scream: { label: 'Giant eagle', level: 0.42, carry: 70, rest: 100 },
  piha: { label: 'Screaming piha', level: 0.24, carry: 46 },
  tinamou: { label: 'Tinamou', level: 0.17, carry: 46 },
  toucan: { label: 'Toucan', level: 0.17, carry: 44 },
  wren: { label: 'Musician wren', level: 0.16, carry: 30 },
  oropendola: { label: 'Oropendola', level: 0.19, carry: 34 },
  antbird: { label: 'Antbird', level: 0.13, carry: 28 },
  potoo: { label: 'Potoo', level: 0.22, carry: 60 },
  nightjar: { label: 'Nightjar', level: 0.15, carry: 40 },
  siren_cicada: { label: 'Evening cicada', level: 0.06, carry: 40 },
  frog_trill: { label: 'Cane toad', level: 0.13, carry: 26 },
  swing: { label: 'A weapon swung', level: 0.3, carry: 7 },
  blow_land: { label: 'A blow landing', level: 0.55, carry: 12 },
  body_fall: { label: 'Someone falling', level: 0.5, carry: 11 },
  bow_loose: { label: 'Bowstring', level: 0.42, carry: 11 },
  dart_puff: { label: 'Blowgun', level: 0.36, carry: 7 },
  shaft_stick: { label: 'An arrow sticking', level: 0.42, carry: 12 },
  grunt: { label: 'Someone hurt', level: 0.4, carry: 12 },
  gasp: { label: 'Someone startled', level: 0.26, carry: 7 },
  whistle: { label: 'Whistling for an animal', level: 0.42, carry: 40 },
  laugh_low: { label: 'A man laughing', level: 0.34, carry: 11 },
  laugh_high: { label: 'A woman laughing', level: 0.34, carry: 11 },
  step_earth: { label: 'Step on earth', level: 0.3, carry: 6 },
  step_leaf: { label: 'Step on leaves', level: 0.3, carry: 6 },
  step_wood: { label: 'Step on boards', level: 0.34, carry: 6 },
  step_wade: { label: 'Step in water', level: 0.2, carry: 6 },
  paddle: { label: 'Paddle stroke', level: 0.36, carry: 8 },
  leaves: { label: 'Wind in leaves', level: 0.11, carry: 1 },
  river: { label: 'River', level: 0.18, carry: 1 },
  cicadas: { label: 'Day cicadas', level: 0.035, carry: 1 },
  crickets: { label: 'Night crickets', level: 0.08, carry: 1 },
  frogs: { label: 'Frogs by the water', level: 0.09, carry: 1 },
  fire: { label: 'Fire', level: 0.34, carry: 3.5 },
};

/** Birds and others you hear but do not see. */
export interface Unseen {
  voice: VoiceId;
  /** Hours of the day it calls. */
  hours: readonly [number, number];
  /** Average seconds before its kind is heard again. */
  rest: number;
  /** How many times it calls from one spot, and the seconds from one call to the next. */
  bout: readonly [number, number];
  pause: readonly [number, number];
  home: 'woods' | 'water';
  /** How far from you it sits, in metres. From the shore, for those by the water. */
  away: readonly [number, number];
}

/** Seconds of quiet after one of them has finished. Half as long at first light. */
export const LULL: readonly [number, number] = [14, 40];

export const UNSEEN: readonly Unseen[] = [
  { voice: 'piha', hours: [6.3, 17], rest: 100, bout: [2, 4], pause: [7, 13], home: 'woods', away: [45, 120] },
  { voice: 'toucan', hours: [5.8, 18], rest: 110, bout: [2, 3], pause: [5, 9], home: 'woods', away: [50, 130] },
  { voice: 'wren', hours: [6, 11], rest: 120, bout: [1, 3], pause: [6, 11], home: 'woods', away: [20, 55] },
  { voice: 'oropendola', hours: [6, 17.5], rest: 100, bout: [2, 3], pause: [6, 12], home: 'woods', away: [30, 80] },
  { voice: 'antbird', hours: [5.8, 17.5], rest: 80, bout: [2, 3], pause: [8, 14], home: 'woods', away: [18, 50] },
  { voice: 'tinamou', hours: [16.8, 19.4], rest: 60, bout: [1, 2], pause: [12, 20], home: 'woods', away: [35, 100] },
  { voice: 'tinamou', hours: [5, 6.6], rest: 60, bout: [1, 2], pause: [12, 20], home: 'woods', away: [35, 100] },
  { voice: 'siren_cicada', hours: [17.4, 18.8], rest: 60, bout: [1, 1], pause: [8, 8], home: 'woods', away: [35, 80] },
  { voice: 'potoo', hours: [18.8, 24], rest: 90, bout: [1, 3], pause: [11, 18], home: 'woods', away: [45, 120] },
  { voice: 'potoo', hours: [0, 5], rest: 110, bout: [1, 3], pause: [11, 18], home: 'woods', away: [45, 120] },
  { voice: 'nightjar', hours: [18.4, 21], rest: 70, bout: [2, 4], pause: [4, 8], home: 'woods', away: [25, 65] },
  { voice: 'nightjar', hours: [4.4, 5.6], rest: 70, bout: [2, 4], pause: [4, 8], home: 'woods', away: [25, 65] },
  { voice: 'frog_trill', hours: [18.6, 24], rest: 70, bout: [1, 3], pause: [8, 14], home: 'water', away: [10, 35] },
  { voice: 'frog_trill', hours: [0, 5], rest: 80, bout: [1, 3], pause: [8, 14], home: 'water', away: [10, 35] },
];

/** A sound an animal makes at a place. The view reports these; the sound engine plays them. */
export interface Call {
  voice: VoiceId;
  x: number;
  y: number;
  z: number;
  /** Said to itself, not to you: its `rest` holds. */
  idle?: boolean;
}
