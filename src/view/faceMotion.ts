/* ================================================================== */
/*  What a face is doing from moment to moment: blinking, and moving   */
/*  the mouth to the words in the speech bubble. All of it is worked   */
/*  out from the state and the time. Nothing here is saved.            */
/* ================================================================== */

import { getProse, type ProseMood } from '../data/prose';
import { narrate } from '../sim/config';
import type { AgentState, GameState } from '../sim/types';

/** How far each moving shape is on, 0 to 1. The shapes are built by tools/gen_bodies.py. */
export interface Expression {
  blink: number;
  open: number;
  round: number;
  smile: number;
}

type Mouth = Omit<Expression, 'blink'>;

const CLOSED: Mouth = { open: 0, round: 0, smile: 0 };

/** A repeatable number from 0 to 1 for a person and a count. */
export function hash(seed: number, n: number): number {
  let h = Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function seedOf(id: string): number {
  let seed = 17;
  for (const ch of id) seed = Math.imul(seed, 31) + ch.charCodeAt(0);
  return seed;
}

/* ------------------------------ Blinking --------------------------- */

const BLINK_EVERY = 4;
const BLINK = { shut: 0.07, held: 0.05, open: 0.14 };
const TWICE = 0.15;

function lid(since: number): number {
  if (since < 0) return 0;
  if (since < BLINK.shut) return since / BLINK.shut;
  if (since < BLINK.shut + BLINK.held) return 1;
  return Math.max(0, 1 - (since - BLINK.shut - BLINK.held) / BLINK.open);
}

/** How closed the eyes are. About one blink every four seconds, never quite regular, and now and then two at once. */
export function blinkAt(seed: number, seconds: number): number {
  const slot = Math.floor(seconds / BLINK_EVERY);
  const since = seconds - (slot + hash(seed, slot) * 0.8) * BLINK_EVERY;
  return Math.max(lid(since), hash(~seed, slot) < TWICE ? lid(since - 0.32) : 0);
}

/* ------------------------------- Talking --------------------------- */

interface MouthKey extends Mouth {
  at: number;
}

const VOWELS: Readonly<Record<string, Mouth>> = {
  a: { open: 1, round: 0, smile: 0.1 },
  e: { open: 0.65, round: 0, smile: 0.4 },
  i: { open: 0.4, round: 0, smile: 0.6 },
  y: { open: 0.35, round: 0, smile: 0.5 },
  o: { open: 0.75, round: 0.65, smile: 0 },
  u: { open: 0.35, round: 0.9, smile: 0 },
};
const LOOSE: Mouth = { open: 0.18, round: 0, smile: 0.1 };
const LIPS = /[mbp]/;
const TIMING = { vowel: 0.13, consonant: 0.065, word: 0.03, comma: 0.18, stop: 0.32, lead: 0.12, tail: 0.25 };

/** Turns a line into mouth positions over time. It runs at talking speed, or faster if the bubble would close first. */
export function mouthKeys(text: string, seconds: number): MouthKey[] {
  const keys: MouthKey[] = [{ at: 0, ...CLOSED }];
  let at = TIMING.lead;
  const add = (mouth: Mouth, length: number): void => {
    keys.push({ at: at + length / 2, ...mouth });
    at += length;
  };
  // Letters without their accents, then runs of vowels, of lip sounds, of other consonants, and pauses.
  const plain = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [sound] of plain.matchAll(/[aeiouy]+|w+|[mbp]+|[a-z]|[.!?:]+|[,;]|\s+/g)) {
    if (/[.!?:]/.test(sound)) add(CLOSED, TIMING.stop);
    else if (/[,;]/.test(sound)) add(CLOSED, TIMING.comma);
    else if (/\s/.test(sound)) at += TIMING.word;
    else if (sound.startsWith('w')) add({ open: 0.15, round: 0.8, smile: 0 }, TIMING.consonant);
    else if (LIPS.test(sound)) add(CLOSED, TIMING.consonant);
    else if (sound === 'oo') add(VOWELS.u, TIMING.vowel);
    else if (VOWELS[sound[0]]) add(VOWELS[sound[0]], TIMING.vowel);
    else add(LOOSE, TIMING.consonant);
  }
  keys.push({ at, ...CLOSED });
  const faster = Math.min(1, Math.max(0.1, seconds - TIMING.tail) / at);
  return keys.map((key) => ({ ...key, at: key.at * faster }));
}

/** The mouth at a time, moving smoothly from one sound to the next. */
export function mouthAt(keys: readonly MouthKey[], t: number): Mouth {
  const next = keys.findIndex((key) => key.at > t);
  if (next <= 0) return CLOSED;
  const [a, b] = [keys[next - 1], keys[next]];
  const u = (t - a.at) / (b.at - a.at);
  const s = u * u * (3 - 2 * u);
  const mix = (from: number, to: number) => from + (to - from) * s;
  return { open: mix(a.open, b.open), round: mix(a.round, b.round), smile: mix(a.smile, b.smile) };
}

/** How much of a smile goes with a line. */
const WARMTH: Readonly<Record<ProseMood, number>> = { tender: 0.7, hopeful: 0.5, calm: 0.25, wistful: 0.05, tense: 0, ominous: 0 };

/* Two residents chatting out of earshot have no words on screen, so their mouths move to these, turn by turn. */
const TURN = 2.9;
const MURMURS = ['so we went down to the water, and waited', 'yes, before the rain came over', 'nobody told me about the canoes', 'maybe tomorrow, if the river allows'].map((line) => mouthKeys(line, TURN));

/** The mouth of someone in a chat with no line of their own on screen. One talks while the other listens. */
export function murmurAt(id: string, partnerId: string, seconds: number): Mouth {
  const turn = Math.floor(seconds / TURN);
  const first = id < partnerId;
  if ((turn % 2 === 0) !== first) return CLOSED;
  return mouthAt(MURMURS[Math.floor(hash(seedOf(id), turn) * MURMURS.length)], seconds - turn * TURN);
}

/* -------------------------------- Face ----------------------------- */

const isTalking = (agent: AgentState, now: number) => agent.speech !== null && agent.speech.until > now;

function isAsleep({ id, task, anim }: AgentState, state: GameState): boolean {
  return anim === 'sit' && task.arrived && (task.kind === 'sleep' || (task.kind === 'rest' && id === state.playerChar));
}

/** The clock can stand still for a frame or two on a fast screen. Longer than this, and the world is paused. */
const PAUSED_AFTER = 0.12;

/** One person's face. Ask it once a frame. */
export class FaceMotion {
  readonly now: Expression = { blink: 0, open: 0, round: 0, smile: 0 };
  private readonly seed: number;
  private seconds = 0;
  private line: { key: string; startedAt: number; keys: MouthKey[]; warmth: number } | null = null;
  private clock = -1;
  private stillFor = 0;

  constructor(private readonly id: string) {
    this.seed = seedOf(id);
  }

  private mouth(agent: AgentState, state: GameState): { mouth: Mouth; warmth: number } {
    const now = state.clock.seconds;
    if (agent.speech && isTalking(agent, now)) {
      const { proseId, vars, until } = agent.speech;
      const key = `${proseId}|${until}`;
      if (this.line?.key !== key) this.line = { key, startedAt: now, keys: mouthKeys(narrate(proseId, vars), until - now), warmth: WARMTH[getProse(proseId)?.mood ?? 'calm'] };
      return { mouth: mouthAt(this.line.keys, now - this.line.startedAt), warmth: this.line.warmth };
    }
    const partner = agent.task.kind === 'chat' && agent.task.arrived && agent.anim !== 'idle' && agent.task.targetId ? state.agents[agent.task.targetId] : null;
    if (partner && partner.task.targetId === agent.id && !isTalking(partner, now)) return { mouth: murmurAt(this.id, partner.id, now), warmth: WARMTH.calm };
    return { mouth: CLOSED, warmth: 0 };
  }

  update(agent: AgentState, state: GameState, dt: number): Expression {
    this.seconds += dt;
    this.stillFor = state.clock.seconds === this.clock ? this.stillFor + dt : 0;
    this.clock = state.clock.seconds;
    // Bubbles are hidden while a scene plays, and the clock stops. Mouths rest, but eyes go on blinking.
    const { mouth, warmth } = this.stillFor > PAUSED_AFTER ? { mouth: CLOSED, warmth: 0 } : this.mouth(agent, state);
    const quick = 1 - Math.exp(-28 * dt);
    const slow = 1 - Math.exp(-5 * dt);
    this.now.open += (mouth.open - this.now.open) * quick;
    this.now.round += (mouth.round - this.now.round) * quick;
    const smile = Math.min(1, mouth.smile * 0.6 + warmth);
    this.now.smile += (smile - this.now.smile) * (smile > this.now.smile ? quick * 0.5 : slow);
    if (isAsleep(agent, state)) this.now.blink += (1 - this.now.blink) * slow;
    else this.now.blink = Math.max(blinkAt(this.seed, this.seconds), this.now.blink * (1 - quick));
    return this.now;
  }
}
