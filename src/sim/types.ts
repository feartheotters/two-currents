/* ================================================================== */
/*  Shared types for the simulation. No logic lives here.              */
/* ================================================================== */

import type { HandlingId } from '../data/handling';
import type { VoiceId } from '../data/sounds';

/* ---------------------------- Identifiers -------------------------- */

export type CharId = 'yara' | 'kaue';
export type Variant = 'masc' | 'fem';
export type LayerId = 'head' | 'face' | 'torso' | 'legs' | 'feet' | 'adornment';
export type Heat = 'plain' | 'warm' | 'explicit';
export type Phase = 'menu' | 'playing' | 'ended';
export type MoveMode = 'foot' | 'swim' | 'canoe' | 'climb' | 'ride' | 'swing';
export type Settlement = 'ita_mirim' | 'igapo_acu';
export type EndingId = 'ending_a' | 'ending_b' | 'ending_c';
export type Coda = 'tender' | 'aching';
export type ClueType = 'buriti_knot' | 'painted_potsherd' | 'bark_spiral';
export type ClueMeaning = 'by_water' | 'by_ridge' | 'wait_samauma';
export type ActNumber = 0 | 1 | 2 | 3;
export type JournalKind = 'note' | 'sign' | 'rumor' | 'event';

export const CHAR_IDS: readonly CharId[] = ['yara', 'kaue'];
export const LAYER_IDS: readonly LayerId[] = ['head', 'face', 'torso', 'legs', 'feet', 'adornment'];

/** Animation states. The view maps each one to a clip and crossfades between them. */
export type AnimKey =
  | 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'fall' | 'land' | 'climb' | 'swim' | 'swimIdle'
  | 'sit' | 'sitTalk' | 'talk' | 'gesture' | 'interact' | 'pickup' | 'work' | 'harvest'
  | 'foldArms' | 'carry' | 'eat' | 'paddle' | 'sitGround' | 'lie';

/* ------------------------------ Bodies ----------------------------- */

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Facing. The forward vector is (sin yaw, cos yaw). */
  yaw: number;
  grounded: boolean;
  mode: MoveMode;
  /** Seconds since the body last stood on something. */
  airTime: number;
  /** Seconds left in which a jump press still counts. */
  jumpBuffer: number;
  canoeId: string | null;
  /** The trunk or rock this body is holding on to, in mode 'climb'. */
  climb?: Climb | null;
  /** How this body sits in its canoe and what the paddle is doing, in mode 'canoe'. */
  boat?: Boating | null;
  /** Climbing out of the water onto a lily pad, in mode 'foot'. */
  haul?: Haul | null;
  /** Diving in head first: in mode 'foot' until the hands touch the water, then in mode 'swim'. */
  dive?: Dive | null;
  /** Riding an animal, in mode 'ride'. */
  ride?: Riding | null;
  /** On a vine, or leaping to one, in mode 'swing'. */
  swing?: Swing | null;
  /** In the air on the way to a tapir's back, in mode 'foot'. */
  leap?: Leap | null;
  /** The highest it has been since it last stood on something. What a landing costs is counted from here. */
  peak?: number;
  /** The jump press that got them off an animal has not ended yet, and does nothing more. */
  spent?: boolean;
}

/** Someone in a canoe. The body's own place is the middle of the hull; where they sit is worked out in sim/boating.ts. */
export interface Boating {
  /** The paddler sits in the stern, a passenger in the bow. */
  seat: 'stern' | 'bow';
  /** 'back' pushes water forward, to slow down. */
  stroke: 'rest' | 'drive' | 'back';
  /** Side the paddle is on: 1 left, -1 right. */
  side: 1 | -1;
  /** 0 to 0.5 with the blade in the water, 0.5 to 1 coming back over it. Below 0 the paddle is crossing to this side. */
  phase: number;
  /** How wide the stroke goes round to turn the boat, 0 to 1. */
  sweep: number;
  /** Strokes made on this side since the last change. */
  count: number;
  /** Rate of turn, rad/s. */
  spin: number;
  step: BoatStep | null;
  /** On the way to land by themselves. */
  ashore: Ashore | null;
}

/** Getting in or out: along a ladder or not, over the side or the bow, along the hull and down onto the seat. */
export interface BoatStep {
  way: 'in' | 'out';
  /** Seconds since it began. */
  t: number;
  /** Where they stand outside the boat, and the way they face there. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Where along the hull they cross, in metres ahead of its middle, and over which side: 1 left, -1 right, 0 the bow. */
  along: number;
  side: 1 | -1 | 0;
  /** Up or down a ladder from a high deck, or out of water too deep to stand in. */
  by: 'step' | 'ladder' | 'water';
  /** The boat is drawn in to here while they come down the ladder. */
  from?: { x: number; z: number; yaw: number };
  dock?: { x: number; z: number; yaw: number };
}

export interface Ashore {
  x: number;
  z: number;
  /** Its place in the layout's list of ladders, or null for a bank. */
  ladder: number | null;
  /** Seconds left before they give up. */
  left: number;
  /** Coming in alongside: from where, and how far it has got, 0 to 1. */
  dock: { x: number; z: number; yaw: number; share: number } | null;
}

/** Holding on to a trunk, or to rock. */
export interface Climb {
  /** Index in the layout's list of trees, or `ON_ROCK`. */
  tree: number;
  /** The side of the trunk the climber is on, or the way the rock faces: 0 is +x, turning toward +z. */
  angle: number;
  /** Metres from the foot of the trunk, or from the ground under the rock, to the climber's feet. */
  height: number;
  /** The jump key has been let go since taking hold, so the next press is a leap. */
  ready: boolean;
  /** Letting themselves down to the ground. */
  sliding: boolean;
  /** On rock only: how far the body tips forward to lie along it, in radians. */
  lean?: number;
  /** On a bough of this tree, or on the way there or back. */
  perch?: Perch | null;
}

/** Sitting on a bough. What happens in each stage is in sim/perching.ts. */
export interface Perch {
  /** Which bough of the tree (sim/boughs.ts). */
  bough: number;
  /** Climbing on up to it, swinging over onto it, sitting, or getting back to the trunk. */
  stage: 'reach' | 'mount' | 'sit' | 'off';
  /** Seconds in this stage. While they sit: how long they have steered toward the trunk. */
  t: number;
  /** Metres from the middle of the trunk, along the bough. */
  along: number;
  /** Which side the legs are to hang: 1 to the left of someone who looks out along the bough, -1 to the right, 0 astride. */
  side: 1 | 0 | -1;
  /** How far they have turned to that side. It runs after `side`. */
  turn: number;
  /** What they do once they are off it: another bough, all the way down, or nothing more. */
  then: number | 'down' | null;
}

/** Swinging on a vine, or in the air on the way to one. Where the hands are is worked out from the feet and the lean. */
export interface Swing {
  /** The vine they hold or fly to. Below 0 it is a tree: -1 less its number. */
  vine: number;
  stage: 'hold' | 'fly';
  /** Seconds in this stage, and how long a flight takes. */
  t: number;
  seconds: number;
  /** From the knot of the vine to the hands. */
  hold: number;
  /** The way from the hands to the feet, along x and z. Its length is 1. */
  leanX: number;
  leanZ: number;
  /** What they will leap to as soon as the swing takes them near enough. Counted like `vine`. */
  goal: number | null;
  /** The jump key has been let go since taking hold, so the next press counts. */
  ready: boolean;
  /** Letting themselves down to the ground. */
  sliding: boolean;
}

export interface Haul {
  /** Index in the layout's list of lilies. */
  pad: number;
  /** How far through it is, 0 to 1. */
  t: number;
  /** The side of the pad they climb over: 0 is +z, turning toward +x. */
  angle: number;
  /** Where they were when they took hold, and the way they faced. */
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A dive, from the crouch before it until they swim. See sim/dive.ts. */
export interface Dive {
  stage: 'gather' | 'fly' | 'under';
  from: 'stand' | 'run' | 'air' | 'boat';
  /** Seconds since this stage began, and how long it lasts. */
  t: number;
  seconds: number;
  /** The way they go, and how fast over the ground as they push off. */
  yaw: number;
  speed: number;
  /** Height when this stage began, and speed upward: for `gather`, the speed it will end with. */
  y: number;
  vy: number;
  /** How far under the surface the hips will go. */
  sinks: number;
  /** Where they were last. */
  x: number;
  z: number;
}

/** Someone on a dolphin's back. Where the dolphin is, is worked out from this in sim/riding.ts. */
/** A leap that ends on an animal's back. It stands still for that long, so where it ends is known. */
export interface Leap {
  mount: string;
  x: number;
  y: number;
  z: number;
  done: boolean;
}

/** Someone on an animal's back. Where the animal is, is worked out from this in sim/riding.ts. */
export interface Riding {
  /** The animal's own id. */
  mount: string;
  /** How well it knows this rider, 0 wild to 1 tame. It grows while they ride. */
  trust: number;
  /** What is left of their hold, 1 to 0. At 0 they are off. */
  grip: number;
  /** Seconds since they took hold. */
  t: number;
  speed: number;
  /** Rate of turn, rad/s. Left is positive. */
  turn: number;
  /** What it is doing to be rid of them, how long for, and the seconds until it does so again. */
  fit: 'none' | 'left' | 'right' | 'dive' | 'leap';
  at: number;
  quiet: number;
  /** Fits so far. What the next one is comes from this. */
  count: number;
  /** How far under its riding depth a dolphin still is, or how far under their seat the rider of anything else is, just after they got on. */
  deep: number;
  /** From the animal to the rider, just after they got on. */
  offX: number;
  offZ: number;
  /** The jump key has been let go since getting on, so the next press counts. */
  free: boolean;
}

/** How a body came down: from what height, and into how much water. */
export interface Landing {
  drop: number;
  depth: number;
}

/** What a body is asked to do this tick. The motor turns it into movement. */
export interface MoveCommand {
  /** World-space direction, length 0..1. */
  dirX: number;
  dirZ: number;
  sprint: boolean;
  jump: boolean;
  jumpHeld: boolean;
  /** The way down is held, for whoever is on the eagle. */
  sink?: boolean;
  /** Where the middle of the eagle has to be to close its feet on what it is going down on. */
  stoop?: { x: number; y: number; z: number } | null;
  /** How many times its own weight it is carrying, itself included, and how far that hangs below its feet. */
  load?: number;
  hangs?: number;
  /** It has just taken hold of something and is climbing away with it. */
  heaves?: boolean;
  /** Slow a canoe down with the paddle when it goes faster than this asks for. */
  hold?: boolean;
  /** Multiplies a canoe's top speed. A good paddle is worth a quarter. */
  boost?: number;
  /** Top ground speed for this body at full stick. */
  speed: number;
  /** Following a path: slips round what it walks into, since nobody steers. */
  rounds?: boolean;
  /** Keeps facing this way whichever way it moves: a step back, or to the side. */
  facing?: number;
  /** The way a body on a vine looks, for a leap without steering. */
  aim?: number;
  /** For a body on a trunk: up, to its own right, and a leap toward `yaw`. */
  climb?: { up: number; around: number; leap: boolean; yaw: number };
}

/* ----------------------------- Appearance -------------------------- */

export type LayerState = Record<LayerId, string | null>;

/** `clad`: dressed. `under`: down to the cotton underlayer, which is part of the body and never comes off. */
export const NUDITY_STATES = ['clad', 'under'] as const;
export type Nudity = (typeof NUDITY_STATES)[number];

export interface AppearanceRecord {
  layers: LayerState;
  /** At `under`, torso, legs and feet garments are not shown. The layers keep their pieces. */
  nudity: Nudity;
  skin: string;
  hair: string;
  hairStyle: 'short' | 'bun' | 'long' | 'cropped';
  scale: number;
}

/* ------------------------------ Agents ----------------------------- */

export interface Needs {
  rest: number;
  hunger: number;
  social: number;
}

/** Something in someone's hands: what they are doing with it, and where. */
export interface Handling {
  move: HandlingId;
  /** An item, a tool, or a thing of the place. Null for bare hands. */
  thing: string | null;
  /** What they get for it, or what it turns into. */
  other: string | null;
  /** Clock seconds when it began, and how long it takes. */
  at: number;
  seconds: number;
  /** Where the hands go. */
  x: number;
  y: number;
  z: number;
}

export interface Task {
  kind: 'idle' | 'wander' | 'goto' | 'work' | 'rest' | 'eat' | 'chat' | 'greet' | 'sleep' | 'travel' | 'wait' | 'react';
  /** Sim seconds at which the task ends by itself. */
  until: number;
  /** Animation to hold once the agent has arrived. */
  anim: AnimKey;
  targetId: string | null;
  /** Where the task happens. The agent walks there first. */
  x: number;
  z: number;
  arrived: boolean;
  /** Arms up, as big as they can make themselves. */
  tall?: boolean;
  /** What their hands are doing, for as long as this task lasts. */
  using?: Handling;
  /** Off to another hearth: which, and at what clock seconds they are gone. */
  journey?: { to: string; at: number };
}

export interface Speech {
  proseId: string;
  vars: Record<string, string>;
  until: number;
}

export interface PendingAct {
  affordanceId: string;
  targetId: string;
  /** Clock seconds when they give up on something that keeps moving off. */
  until?: number;
}

export interface AgentState {
  id: string;
  kind: 'player' | 'companion' | 'resident';
  charId: CharId | null;
  name: string;
  variant: Variant;
  settlement: Settlement;
  role: string;
  /** Object id of the home building's rest spot. */
  homeId: string;
  /** Object id of the daytime work spot. */
  workId: string;
  body: Body;
  anim: AnimKey;
  appearance: AppearanceRecord;
  needs: Needs;
  /** Feeling toward other agents by id, -100..100. */
  relationships: Record<string, number>;
  task: Task;
  /** Flat list of waypoints: x0, z0, x1, z1, ... */
  path: number[];
  pathIndex: number;
  /** An affordance to perform once the walk-to finishes. */
  pending: PendingAct | null;
  /** On their way down after an eagle let go of them. */
  fall?: Fall | null;
  speech: Speech | null;
  greetReadyAt: number;
  stuckFor: number;
  /** Last place and time this agent noticed the companion, for rumours. */
  sighting: { hours: number; x: number; z: number } | null;
  /** The same for each lover, when both are being played and either may ask after the other. */
  sightings?: Partial<Record<CharId, { hours: number; x: number; z: number }>>;
}

/* ------------------------------ World ------------------------------ */

export interface Clue {
  id: string;
  anchorId: string;
  author: CharId;
  type: ClueType;
  meaning: ClueMeaning;
  /** Clock hours when it was placed. */
  placedAt: number;
  discovered: boolean;
}

export interface JournalEntry {
  id: number;
  hours: number;
  kind: JournalKind;
  proseId: string;
  vars: Record<string, string>;
  /** In co-op, the one player whose entry this is. Nobody named: it is for both. */
  for?: CharId;
}

/** The bars a cooked dish can raise. */
export type RaisedStat = 'health' | 'endurance';

export interface CharacterRecord {
  stats: { endurance: number; [key: string]: number };
  personal: { longing: number; warmth: number; [key: string]: number };
  /** How much more a bar holds after a strengthening dish, and the clock second it wears off. */
  raised: Partial<Record<RaisedStat, { by: number; until: number }>>;
  /** One entry for each thing. Things of one kind share a place: see sim/pack.ts. */
  inventory: string[];
  /** Things kept for good: the map, a bow, a net. They take no room in the pack. */
  tools: string[];
  /** Everyone carries one torch. `until` is the clock hour it burns out at, or null when it is not lit. `left` is how long it would burn then. */
  torch: { until: number | null; left: number };
}

/** What the player's map has on it. The ground is always there; these are the marks made on the way. */
export interface MapRecord {
  /** Ground walked, one number per row of cells, one bit per cell. */
  seen: number[];
  /** A mark the player put down to walk toward. */
  pin: { x: number; z: number } | null;
  /** Where someone last said they saw the other lover. */
  rumour: { x: number; z: number; hours: number } | null;
  /** The hearths they have stood at, by id. They can go from any one to any other. */
  hearths: string[];
}

export interface Fishing {
  charId: CharId;
  spotId: string;
  /** The tool in use. */
  method: string;
  /** Clock seconds when the fish takes, and when it is gone again. */
  biteAt: number;
  goneAt: number;
  species: string;
  count: number;
  /** The player has been told of the bite. */
  told: boolean;
}

/** Something someone is in the middle of: a blow, a flinch, lying where they fell, getting up. Times are clock seconds. */
export interface FightMove {
  kind: 'strike' | 'hurt' | 'down' | 'rise';
  weapon: string;
  at: number;
  until: number;
  targetId: string | null;
  yaw: number;
  /** The blow has landed, or the shot has gone. */
  done: boolean;
  /** Which hand or side, so that blows alternate. */
  side: 0 | 1;
}

export interface Poison {
  perSecond: number;
  until: number;
}

/** A resident who has been in a fight. */
export interface FoeRecord {
  health: number;
  /** Who they are fighting now. */
  foe: string | null;
  /** They stop at this time if nobody has been hit by then. */
  until: number;
  nextStrike: number;
  hurtAt: number;
  poison: Poison | null;
}

/** An animal near the player, or one that has been hurt. The view says where the calm ones are. */
export interface AnimalRecord {
  species: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  /**
   * `carry`, `come`, `stay` and `leave` are for an animal that has to do with someone: one under them, on its way to a
   * whistle, waiting nearby, going home. The next four are in sim/wildlife.ts: hunting someone, eating what they threw,
   * leading them somewhere, sitting on their shoulder. `held`, `falling` and `scurry` are in sim/talons.ts: in an eagle's
   * feet, let go of in the air, and running back to where it was taken from.
   * A snake can also `drop` out of a tree, `hold` someone in its coils, and `speak` (sim/snakes.ts).
   */
  mode: 'calm' | 'charge' | 'flee' | 'down' | 'gone' | 'carry' | 'come' | 'stay' | 'leave' | 'stalk' | 'feed' | 'lead' | 'perch' | 'held' | 'falling' | 'scurry' | 'drop' | 'hold' | 'speak';
  /** Clock seconds when the mode began. */
  since: number;
  /** Clock hours when a body or an absence ends. */
  endsAt: number;
  /** Where it was hurt. It does not go far from there. */
  homeX: number;
  homeZ: number;
  nextBite: number;
  biteAt: number;
  hurtAt: number;
  poison: Poison | null;
  /** The lover it is with, or after, and the way it takes: x0, z0, x1, z1, ... */
  with?: CharId | null;
  way?: number[];
  /** How bold a hunting jaguar is. At 0 it gives up. For a snake with someone in its coils, how fast it holds them, 1 to 0. */
  nerve?: number;
  /** Bites left before one that hunts, and was not hurt, has had enough. */
  bites?: number;
  /** What it is leading to: a fishing stake, or a kind of fruit. */
  prize?: string;
  /** Hunters a macaw on someone's shoulder has already screamed at. */
  told?: string[];
  /** How a bird that the sim flies is moving. */
  air?: { speed: number; vy: number; turn: number; flown: number };
  /** Let go of in the air: how it is falling, and from how high. */
  fall?: Fall;
}

export interface Shot {
  id: number;
  kind: string;
  weapon: string;
  from: string;
  /** What a resident's blow is worth, 1 for the player. */
  share: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  flown: number;
  stuck: boolean;
  until: number;
}

export interface CombatRecord {
  /** The weapon in each person's hand. Nobody listed has one out. */
  wielding: Record<string, string>;
  moves: Record<string, FightMove>;
  people: Record<string, FoeRecord>;
  animals: Record<string, AnimalRecord>;
  shots: Shot[];
  /** Who the player is walking up to, to hit. */
  engage: string | null;
  playerHurtAt: number;
  playerPoison: Poison | null;
  safeUntil: number;
}

/** The second player's share of what the state otherwise keeps once, for "the player". See sim/players.ts. */
export interface OtherPlayer {
  charId: CharId;
  map: MapRecord;
  fishing: Fishing | null;
  engage: string | null;
  hurtAt: number;
  poison: Poison | null;
  safeUntil: number;
  /** Something is being worked out for one player alone. Only ever true inside `asPlayer`. */
  acting: boolean;
}

/** What someone is doing about something they have just seen or heard. Times are clock seconds. */
export interface Reacting {
  deed: string;
  response: string;
  /** Who did it. */
  by: string;
  /** Who it was done to, if anyone. */
  to: string | null;
  /** They notice at `at`, a moment after it happens. */
  at: number;
  until: number;
  /** Where it happened. */
  x: number;
  y: number;
  z: number;
  /** They only look: they are in the water, or on their way somewhere that matters more. */
  stays: boolean;
  /** What they say as they begin. */
  line: string | null;
  begun: boolean;
  /** Where their feet are taking them. */
  goal: { x: number; z: number } | null;
  arrived: boolean;
}

/** Some of one kind of thing, lying where someone put it down. */
export interface Dropped {
  item: string;
  count: number;
  x: number;
  z: number;
  /** On its way down from an eagle's feet, and where it is. */
  fall?: Fall & { y: number };
}

/** Something on its way down: its speed, and the height it began from. */
export interface Fall {
  vx: number;
  vy: number;
  vz: number;
  top: number;
}

/** What an eagle has in its feet. */
export type Held = { kind: 'thing'; item: string; count: number } | { kind: 'animal' | 'person'; id: string };

/** An eagle's feet: what its rider has sent it down on, and what it holds. Times are clock seconds. */
export interface Talons {
  aim: string | null;
  holds: Held | null;
  since: number;
}

export interface EndingResolution {
  id: EndingId;
  converged: boolean;
  coda: Coda;
}

export interface GameMeta {
  version: 2;
  seed: number;
  rngState: number;
  /** Identifies this playthrough. Saves are keyed by it; co-op will share it. */
  sessionId: string;
  tick: number;
  journalSeq: number;
  spawnSeq: number;
}

export interface GameState {
  meta: GameMeta;
  config: { content: { heat: Heat } };
  phase: Phase;
  playerChar: CharId | null;
  clock: {
    /** Hours since midnight of day 1. */
    hours: number;
    /** Sim seconds elapsed. */
    seconds: number;
    /** Time multiplier: 1 normally, higher while resting. */
    speed: number;
  };
  world: { trailResonance: number; communityTrust: number; waterLevel: number; [key: string]: number };
  characters: Record<CharId, CharacterRecord>;
  agents: Record<string, AgentState>;
  clues: Clue[];
  canoes: Record<string, { x: number; z: number; yaw: number; riderId: string | null }>;
  journal: JournalEntry[];
  gallery: string[];
  flags: Record<string, number>;
  ending: EndingResolution | null;
  map: MapRecord;
  /** A line in the water right now, if there is one. */
  fishing: Fishing | null;
  /** Where the story after the flood has got to. Null until an ending has been reached and gone on from. */
  story: StoryRecord | null;
  /** The seven goals: how far along each road is, and which are done. */
  goals: GoalsRecord;
  /** Weapons in hand, blows, wounds and arrows. */
  combat: CombatRecord;
  /** The second player, in co-op. Null when one person plays. */
  other: OtherPlayer | null;
  /** Everyone reacting to something a player did, by their own id. */
  reactions: Record<string, Reacting>;
  /** Things put down out of a pack, by the id they are picked up by. */
  dropped: Record<string, Dropped>;
  /** What each eagle is after, or carries, by its id. */
  talons: Record<string, Talons>;
  /** How well each animal that can be ridden knows each lover, 0 to 1, by its id. At 1 it is tame, and comes to their whistle. */
  bonds: Record<string, Partial<Record<CharId, number>>>;
  /** Small fires set in the forest, and the burnt ground they leave, by id. See sim/blazes.ts. */
  blazes: Record<string, Blaze>;
}

/** Written once and then left alone: how it looks follows from the clock. */
export interface Blaze {
  x: number;
  z: number;
  /** Clock hours when it was lit, and when the heap in the middle has burnt down. */
  lit: number;
  until: number;
  /** When something put it out before its time. */
  out?: number;
  by: CharId;
}

export interface GoalsRecord {
  /** By road id: the step it is at, and the clock hours when that step began. */
  roads: Record<string, { step: number; since: number }>;
  /** By goal id: the road that reached it, and when. */
  done: Record<string, { route: string; hours: number }>;
  /** The road each player has picked to follow. */
  follow: Partial<Record<CharId, string>>;
}

export interface StoryRecord {
  /** The ending the story goes on from. */
  path: EndingId;
  /** Chapter id from data/chapters.ts, or 'after' once it is all told. */
  chapter: string;
  /** Step within the chapter. -1 before the chapter has opened. */
  step: number;
  /** Clock hours when this step, and this chapter, began. */
  since: number;
  began: number;
}

/* ------------------------- Intents and events ---------------------- */

/** One tick of player control. Local input and (later) a remote peer both produce this. */
export interface InputIntent {
  /** x: strafe right, y: forward. Length 0..1. */
  move: { x: number; y: number };
  /** Camera yaw and pitch the movement is relative to. */
  look: { yaw: number; pitch: number };
  jump: boolean;
  sprint: boolean;
  /** Pressed "interact" this tick: act on the focused target with its first affordance. */
  interact: boolean;
  /** Id of the target under the reticle, if any. */
  focus: string | null;
  /** A specific affordance picked from the wheel. */
  affordance: { targetId: string; affordanceId: string; arg?: string } | null;
  /** A place to go to by itself, from a double click or double tap. */
  travel?: { x: number; z: number } | null;
  /** Who the player has greeted and is choosing what to do with. They stand and wait for as long as this is set. */
  attend?: string | null;
  /** Pressed "attack" this tick. */
  attack?: boolean;
  /** Take this weapon in hand, or put it away with null. */
  wield?: string | null;
  /** Content to let the hours run while the other player rests. */
  agree?: boolean;
  /** Whistled this tick, for a tame animal. */
  whistle?: boolean;
  /** Down, for as long as it is held: the eagle goes lower, and lands. */
  sink?: boolean;
}

export interface WorldEvent {
  type: 'toast' | 'speech' | 'clue_placed' | 'clue_found' | 'clue_read' | 'stat' | 'journal' | 'scene' | 'ending' | 'flood' | 'canoe' | 'arrive' | 'forage' | 'social' | 'swept' | 'climb' | 'landing' | 'plunge' | 'rest' | 'tool' | 'bite' | 'catch' | 'drum' | 'surprise' | 'story' | 'goal' | 'fight' | 'hurt' | 'react' | 'ride' | 'hearth';
  agentId?: string;
  /** Who did it, when that is someone other than `agentId`. */
  byId?: string;
  targetId?: string;
  proseId?: string;
  sceneId?: string;
  vars?: Record<string, string>;
  value?: number;
  /** In co-op, the one player this is for. Nobody named: it is for both. */
  for?: CharId;
  /** A sound made at a place, by its name in data/sounds.ts. */
  sound?: { voice: VoiceId; x: number; y: number; z: number };
}

/* --------------------------- World objects ------------------------- */

export type ObjectType =
  | 'npc' | 'animal' | 'post' | 'doorframe' | 'hearth' | 'hammock' | 'canoe' | 'clue'
  | 'acai' | 'cacao' | 'peach_palm' | 'manioc' | 'workspot' | 'flood_marker'
  | 'map_roll' | 'self' | 'dropped' | 'blaze'
  /* Household things, from data/uses.ts. */
  | 'jar' | 'cook_set' | 'firewood' | 'mortar' | 'platform' | 'basket' | 'fish_basket' | 'seat' | 'floor_mat' | 'drying' | 'mats' | 'paddles'
  | 'bow_rack' | 'weapon_rack' | 'gourds' | 'herbs' | 'net_frame' | 'pots' | 'trade_mat' | 'loom' | 'kiln' | 'hull' | 'carved_post'
  /* Things of the river and the forest. */
  | 'tree' | 'rock' | 'vine' | 'lily_pad' | 'fishing_spot' | 'shell_bed' | 'shell_pen' | 'clay_bank' | 'aruma' | 'copaiba' | 'drum_root'
  /* Things the story after the flood has you use and build. */
  | 'driftwood' | 'shelter_site' | 'weir_site' | 'feast_site';

/** Something in the world that can be targeted. NPCs become targets through their agent. */
export interface WorldObject {
  id: string;
  type: ObjectType;
  x: number;
  z: number;
  /** Height of the interaction point above the ground. */
  lift: number;
  yaw: number;
  /** Where to stand to use it. */
  standX: number;
  standZ: number;
  label: string;
  settlement: Settlement | null;
  /** Free-form data for the object type: building id, work role, item given. */
  tag: string;
}
