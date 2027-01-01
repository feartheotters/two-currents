/* ================================================================== */
/*  Sound. Nothing here is a recording: src/audio makes every sound    */
/*  from numbers, once, after the first tap or key. This file plays    */
/*  them: steady sounds for the place, calls from animals where they   */
/*  stand, birds nobody sees, footsteps, and the menu's small tones.   */
/* ================================================================== */

import type { Camera } from 'three';
import { SOUNDS, UNSEEN, type Call, type VoiceId } from '../data/sounds';
import { beds, gustAt, hear, stepSound, survey, type Ear, type Heard, type Place } from '../audio/ear';
import { makeAllVoices } from '../audio/studio';
import type { Voice } from '../audio/voices';
import { isBurning } from '../sim/blazes';
import { ON_ROCK } from '../sim/climb';
import { isLit } from '../sim/fires';
import type { AgentState, GameState } from '../sim/types';

export type Cue = 'ui' | 'sign' | 'chime' | 'splash' | 'gift' | 'drum';

/** What the sound engine needs to know each frame, besides the world. */
export interface Listening {
  camera: Camera;
  indoors: boolean;
  /** Seconds, the same clock the wind in the leaves runs on. */
  time: number;
  dt: number;
  /** Sounds the animals made. Emptied here. */
  calls: Call[];
  /** Rain on the leaves: the rustle of the forest, much louder, everywhere. */
  rain?: boolean;
}

const VOLUME = 1.05;
const MOST_AT_ONCE = 18;
const FAINTEST = 0.003;
const SURVEY_SECONDS = 0.6;
const BEDS = ['leaves', 'river', 'cicadas', 'crickets', 'frogs'] as const;

export class SoundScape {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Everything out in the open. Walls take the edge off it. */
  private outside: BiquadFilterNode | null = null;
  private outsideGain: GainNode | null = null;
  private echo: ConvolverNode | null = null;
  private readonly tapes = new Map<VoiceId, AudioBuffer>();
  private readonly steady = new Map<VoiceId, GainNode>();
  private readonly nextUnseen = UNSEEN.map((one) => one.gap * Math.random() * 0.6);
  private playing = 0;
  private stride = 0;
  /** How they hung on a vine a moment ago. */
  private hung: { stage: string; out: number } | null = null;
  private foot = 1;
  private place: Place | null = null;
  /** A staged scene's fire, heard instead of the nearest hearth. */
  private camp: Place['fire'] = null;
  private surveyed = Infinity;
  muted = false;

  /** Call from a user gesture. Safe to call more than once. */
  start(): void {
    if (this.context) {
      if (this.context.state !== 'running') void this.context.resume();
      return;
    }
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    this.context = context;
    // Keeps a dawn chorus from overloading a small speaker.
    const limit = context.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.knee.value = 6;
    limit.ratio.value = 12;
    limit.attack.value = 0.004;
    limit.release.value = 0.22;
    limit.connect(context.destination);
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : VOLUME;
    this.master.connect(limit);
    this.outsideGain = context.createGain();
    this.outsideGain.connect(this.master);
    this.outside = context.createBiquadFilter();
    this.outside.type = 'lowpass';
    this.outside.frequency.value = 18000;
    this.outside.connect(this.outsideGain);
    this.echo = context.createConvolver();
    this.echo.buffer = this.forestEcho(context);
    this.echo.connect(this.outside);
    makeAllVoices((id, voice) => this.keep(id, voice));
    document.addEventListener('visibilitychange', () => void (document.hidden ? context.suspend() : context.resume()));
  }

  /** Sound coming back off thousands of trunks: soon, soft and dull, never a clear repeat. */
  private forestEcho(context: AudioContext): AudioBuffer {
    const length = Math.round(context.sampleRate * 1.7);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const dull = 0.42 - 0.34 * t;
        last += dull * ((Math.random() * 2 - 1) * Math.min(1, i / 700) * Math.exp(-5.2 * t) - last);
        data[i] = last;
      }
    }
    return buffer;
  }

  private keep(id: VoiceId, voice: Voice): void {
    const { context, outside, master } = this;
    if (!context || !outside || !master) return;
    const buffer = context.createBuffer(1, voice.data.length, voice.rate);
    buffer.getChannelData(0).set(voice.data);
    this.tapes.set(id, buffer);
    if (!voice.loop) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(id === 'fire' ? master : outside);
    source.start(0, Math.random() * buffer.duration);
    this.steady.set(id, gain);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(muted ? 0 : VOLUME, this.context.currentTime, 0.05);
  }

  /** Plays a sound once, as heard. */
  private play(id: VoiceId, heard: Heard, pitch = 1, near = false): void {
    const { context, outside, master, echo } = this;
    const buffer = this.tapes.get(id);
    if (!context || !outside || !master || !echo || !buffer || heard.gain < FAINTEST || this.playing >= MOST_AT_ONCE || context.state !== 'running') return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    const air = context.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.min(heard.cut, context.sampleRate * 0.45);
    const gain = context.createGain();
    gain.gain.value = heard.gain;
    const side = context.createStereoPanner();
    side.pan.value = heard.pan;
    source.connect(air).connect(gain).connect(side).connect(near ? master : outside);
    if (heard.echo > 0.01) {
      const send = context.createGain();
      send.gain.value = heard.echo;
      gain.connect(send).connect(echo);
    }
    this.playing += 1;
    source.onended = () => {
      this.playing -= 1;
      side.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  /** Plays a sound by itself, close by. For the Dev panel. */
  sample(id: VoiceId): void {
    this.start();
    this.play(id, { gain: Math.max(0.35, SOUNDS[id].level), pan: 0, cut: 16000, echo: 0.08 }, 1, true);
  }

  private tone(frequency: number, to: number, seconds: number, volume: number, delay = 0, type: OscillatorType = 'sine'): void {
    if (!this.context || !this.master) return;
    const at = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(at);
    oscillator.stop(at + seconds + 0.05);
  }

  cue(kind: Cue): void {
    if (kind === 'ui') this.tone(520, 660, 0.08, 0.04);
    if (kind === 'sign') [392, 494, 587].forEach((note, index) => this.tone(note, note, 0.5, 0.055, index * 0.11, 'triangle'));
    if (kind === 'chime') [294, 440].forEach((note, index) => this.tone(note, note, 1.4, 0.045, index * 0.25, 'triangle'));
    if (kind === 'gift') [523, 659].forEach((note, index) => this.tone(note, note, 0.35, 0.045, index * 0.1));
    // A hollow root struck three times: low, and long in dying.
    if (kind === 'drum') [0, 0.42, 0.84].forEach((delay) => this.tone(92, 58, 0.5, 0.16, delay));
    if (kind === 'splash') this.play('boto_dive', { gain: 0.5, pan: 0, cut: 14000, echo: 0.1 }, 0.9);
  }

  /** The player has just been put somewhere else. Listens afresh, with this fire nearby if there is one. */
  moveTo(camp: Place['fire']): void {
    this.camp = camp;
    this.place = null;
  }

  update(state: GameState, player: AgentState | null, now: Listening): void {
    const calls = now.calls.splice(0);
    const { context, outside, outsideGain } = this;
    if (!context || !outside || !outsideGain || !player) return;
    const { body } = player;
    const at = context.currentTime;
    const hour = state.clock.hours % 24;
    const level = state.world.waterLevel;
    this.surveyed += now.dt;
    if (!this.place || this.surveyed > SURVEY_SECONDS) {
      this.surveyed = 0;
      this.place = survey(body.x, body.z, level, (fire) => isLit(state, fire), Object.values(state.blazes).filter((blaze) => isBurning(blaze, state.clock.hours)));
    }
    const place = this.camp ? { ...this.place, fire: this.camp } : this.place;

    // The ear is where the person stands and faces the way the camera looks.
    const e = now.camera.matrixWorld.elements;
    const flat = Math.hypot(e[8], e[10]) || 1;
    const ear: Ear = { x: body.x, y: body.y + 1.6, z: body.z, fx: -e[8] / flat, fz: -e[10] / flat };

    outside.frequency.setTargetAtTime(now.indoors ? 1100 : 18000, at, 0.25);
    outsideGain.gain.setTargetAtTime(now.indoors ? 0.62 : 1, at, 0.25);
    const shares = beds(place, hour, gustAt(now.time, body.x, body.z));
    if (now.rain) Object.assign(shares, { leaves: 2.6, cicadas: 0, crickets: shares.crickets * 0.2 });
    for (const id of BEDS) this.steady.get(id)?.gain.setTargetAtTime(shares[id] * SOUNDS[id].level, at, now.rain ? 1.5 : 0.5);
    this.steady.get('fire')?.gain.setTargetAtTime(place.fire ? hear('fire', place.fire, ear, 0).gain : 0, at, 0.2);

    for (const call of calls) this.play(call.voice, hear(call.voice, call, ear, place.woods), 0.94 + Math.random() * 0.12);
    this.unseen(place, ear, hour, now.dt);
    this.steps(body, level, now.dt);
  }

  /** Birds, frogs and insects that call from somewhere out there. */
  private unseen(place: Place, ear: Ear, hour: number, dt: number): void {
    const dawn = hour > 5.2 && hour < 7.8 ? 2 : 1;
    UNSEEN.forEach((one, i) => {
      if (hour < one.hours[0] || hour > one.hours[1]) return;
      this.nextUnseen[i] -= dt * dawn;
      if (this.nextUnseen[i] > 0) return;
      this.nextUnseen[i] = one.gap * (0.45 + Math.random() * 1.1);
      const turn = Math.random() * Math.PI * 2;
      // From a clearing, the woods are further off.
      const reach = one.home === 'water' ? 6 + Math.random() * 14 : (one.away[0] + Math.random() * (one.away[1] - one.away[0])) * (1.7 - 0.7 * place.woods);
      if (one.home === 'water' && place.water > 40) return;
      const from = one.home === 'water' ? place.shore : ear;
      const spot = { x: from.x + Math.cos(turn) * reach, y: ear.y + (one.home === 'water' ? -1 : 4 + Math.random() * 10), z: from.z + Math.sin(turn) * reach };
      this.play(one.voice, hear(one.voice, spot, ear, place.woods), 0.93 + Math.random() * 0.14);
    });
  }

  /** Leaves shaken as hands take hold of a vine or leave it, and the creak of it at the bottom of each swing, where it bears the most. */
  private swings(body: AgentState['body']): void {
    const { swing } = body;
    const now = body.mode === 'swing' && swing ? { stage: swing.stage, out: Math.sign(swing.leanX * body.vx + swing.leanZ * body.vz) } : null;
    const was = this.hung;
    this.hung = now;
    const speed = Math.hypot(body.vx, body.vz);
    const rustle = (gain: number, pitch: number): void => this.play('step_leaf', { gain: SOUNDS.step_leaf.level * gain, pan: 0, cut: 7000, echo: 0.05 }, pitch * (0.92 + Math.random() * 0.16), true);
    if (now?.stage !== was?.stage) rustle(now?.stage === 'hold' ? 1.1 : 0.75, now?.stage === 'hold' ? 0.8 : 1.1);
    else if (now?.stage === 'hold' && was && now.out > 0 && was.out <= 0 && speed > 1.2) this.play('step_wood', { gain: SOUNDS.step_wood.level * Math.min(0.5, speed * 0.07), pan: 0, cut: 2600, echo: 0.05 }, 0.5 + Math.random() * 0.12, true);
  }

  private steps(body: AgentState['body'], waterLevel: number, dt: number): void {
    if (body.mode === 'climb') {
      // Hands and feet on bark or stone, one after the other.
      const rock = body.climb?.tree === ON_ROCK;
      this.stride += (rock ? Math.hypot(body.vx, body.vy, body.vz) : Math.abs(body.vy)) * dt;
      if (this.stride < 0.31) return;
      this.stride = 0;
      const voice = rock ? 'step_earth' : 'step_leaf';
      this.play(voice, { gain: SOUNDS[voice].level * (0.5 + Math.random() * 0.25), pan: 0, cut: 5000, echo: 0.03 }, 0.7 + Math.random() * 0.2, true);
      return;
    }
    if (body.mode === 'swing' || this.hung !== null) return this.swings(body);
    const speed = Math.hypot(body.vx, body.vz);
    // A swimmer's strokes are heard as the legs kick, and a paddle as it goes in: see src/view/characters.ts.
    if (body.mode !== 'foot') return;
    if (speed < 0.6 || !body.grounded) return;
    this.stride += speed * dt;
    if (this.stride < 0.62 + speed * 0.13) return;
    this.stride = 0;
    this.foot = -this.foot;
    const id = stepSound(body.x, body.y, body.z, waterLevel);
    const push = 0.55 + Math.min(1, speed / 6) * 0.5;
    this.play(id, { gain: SOUNDS[id].level * push * (0.8 + Math.random() * 0.3), pan: this.foot * 0.09, cut: 12000, echo: 0.03 }, 0.9 + Math.random() * 0.2, true);
  }
}
