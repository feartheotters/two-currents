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
}

export const SOUNDS: Record<VoiceId, VoiceInfo> = {
  howl_deep: { label: 'Howler, deep', level: 0.62, carry: 48 },
  howl_high: { label: 'Howler, higher', level: 0.52, carry: 45 },
  macaw_1: { label: 'Macaw, flying', level: 0.42, carry: 34 },
  macaw_2: { label: 'Macaw, answering', level: 0.38, carry: 34 },
  macaw_chat: { label: 'Tame macaw muttering', level: 0.22, carry: 12 },
  boto_blow: { label: 'Dolphin breath', level: 0.5, carry: 18 },
  boto_dive: { label: 'Dolphin going under', level: 0.4, carry: 14 },
  otter_call: { label: 'Giant otter calling', level: 0.4, carry: 24 },
  otter_snort: { label: 'Giant otter snort', level: 0.36, carry: 16 },
  snake_hiss: { label: 'Snake hiss', level: 0.45, carry: 8 },
  snake_rattle: { label: 'Tail shaken in dry leaves', level: 0.5, carry: 9 },
  snake_whisper: { label: 'Snake speaking', level: 0.5, carry: 8 },
  caiman_hiss: { label: 'Caiman hiss', level: 0.5, carry: 9 },
  caiman_bellow: { label: 'Caiman rumble', level: 0.6, carry: 30 },
  jaguar_saw: { label: 'Jaguar calling', level: 0.7, carry: 45 },
  jaguar_growl: { label: 'Jaguar growl', level: 0.65, carry: 11 },
  tapir_whistle: { label: 'Tapir whistling', level: 0.34, carry: 22 },
  eagle_scream: { label: 'Giant eagle', level: 0.6, carry: 70 },
  piha: { label: 'Screaming piha', level: 0.4, carry: 46 },
  tinamou: { label: 'Tinamou', level: 0.24, carry: 46 },
  toucan: { label: 'Toucan', level: 0.28, carry: 44 },
  wren: { label: 'Musician wren', level: 0.24, carry: 30 },
  oropendola: { label: 'Oropendola', level: 0.32, carry: 34 },
  antbird: { label: 'Antbird', level: 0.2, carry: 28 },
  potoo: { label: 'Potoo', level: 0.34, carry: 60 },
  nightjar: { label: 'Nightjar', level: 0.24, carry: 40 },
  siren_cicada: { label: 'Evening cicada', level: 0.14, carry: 40 },
  frog_trill: { label: 'Cane toad', level: 0.26, carry: 26 },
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
  step_wade: { label: 'Step in water', level: 0.4, carry: 6 },
  paddle: { label: 'Paddle stroke', level: 0.36, carry: 8 },
  leaves: { label: 'Wind in leaves', level: 0.11, carry: 1 },
  river: { label: 'River', level: 0.18, carry: 1 },
  cicadas: { label: 'Day cicadas', level: 0.07, carry: 1 },
  crickets: { label: 'Night crickets', level: 0.17, carry: 1 },
  frogs: { label: 'Frogs by the water', level: 0.2, carry: 1 },
  fire: { label: 'Fire', level: 0.34, carry: 3.5 },
};

/** Birds and others you hear but do not see. */
export interface Unseen {
  voice: VoiceId;
  /** Hours of the day it calls. */
  hours: readonly [number, number];
  /** Average seconds between calls. Twice as often at first light. */
  gap: number;
  home: 'woods' | 'water';
  /** How far from you it sits, in metres. */
  away: readonly [number, number];
}

export const UNSEEN: readonly Unseen[] = [
  { voice: 'piha', hours: [6.3, 17], gap: 24, home: 'woods', away: [22, 80] },
  { voice: 'toucan', hours: [5.8, 18], gap: 34, home: 'woods', away: [30, 90] },
  { voice: 'wren', hours: [6, 11], gap: 32, home: 'woods', away: [14, 45] },
  { voice: 'oropendola', hours: [6, 17.5], gap: 30, home: 'woods', away: [18, 60] },
  { voice: 'antbird', hours: [5.8, 17.5], gap: 17, home: 'woods', away: [8, 35] },
  { voice: 'tinamou', hours: [16.8, 19.4], gap: 20, home: 'woods', away: [25, 80] },
  { voice: 'tinamou', hours: [5, 6.6], gap: 20, home: 'woods', away: [25, 80] },
  { voice: 'siren_cicada', hours: [17.4, 18.8], gap: 14, home: 'woods', away: [12, 50] },
  { voice: 'potoo', hours: [18.8, 24], gap: 38, home: 'woods', away: [30, 90] },
  { voice: 'potoo', hours: [0, 5], gap: 46, home: 'woods', away: [30, 90] },
  { voice: 'nightjar', hours: [18.4, 21], gap: 22, home: 'woods', away: [15, 50] },
  { voice: 'nightjar', hours: [4.4, 5.6], gap: 22, home: 'woods', away: [15, 50] },
  { voice: 'frog_trill', hours: [18.6, 24], gap: 13, home: 'water', away: [8, 35] },
  { voice: 'frog_trill', hours: [0, 5], gap: 16, home: 'water', away: [8, 35] },
];

/** A sound an animal makes at a place. The view reports these; the sound engine plays them. */
export interface Call {
  voice: VoiceId;
  x: number;
  y: number;
  z: number;
}
