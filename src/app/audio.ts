/* ================================================================== */
/*  Sound. Footsteps and some animals are recordings. The rest is made */
/*  from numbers by src/audio, once, after the first tap or key. This  */
/*  file plays them: steady sounds for the place, calls from animals   */
/*  where they stand, birds nobody sees, footsteps, and small tones.   */
/* ================================================================== */

import type { Camera } from 'three';
import { SOUNDS, type Call, type VoiceId } from '../data/sounds';
import { Chorus } from '../audio/chorus';
import { beds, gustAt, hear, stepSound, survey, swellAt, type Ear, type Heard, type Place } from '../audio/ear';
import { footWeight, Gait, type Side } from '../audio/footfall';
import { loadRecordings } from '../audio/recordings';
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
  /** The player's foot that came down in this frame, null if none did. Undefined: nobody is watching their feet. */
  footfall?: Side | null;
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
  /** Recorded takes of one sound. Never the same one twice running. */
  private readonly takes = new Map<VoiceId, AudioBuffer[]>();
  private readonly lastTake = new Map<VoiceId, number>();
  /** Seconds until an animal may say this again to itself. */
  private readonly resting = new Map<VoiceId, number>();
  private readonly chorus = new Chorus();
  private readonly gait = new Gait();
  private playing = 0;
  private stride = 0;
  /** How they hung on a vine a moment ago. */
  private hung: { stage: string; out: number } | null = null;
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
    void loadRecordings(context, (id, take) => this.takes.set(id, [...(this.takes.get(id) ?? []), take]));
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
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(id === 'fire' ? master : outside);
    // Heard all round, from two places in the loop at two speeds, so that it never comes round the same. A fire is one thing in one place.
    for (const [side, speed] of id === 'fire' ? [[0, 1]] : [[-0.6, 1], [0.6, 0.94]]) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = speed;
      const pan = context.createStereoPanner();
      pan.pan.value = side;
      const half = context.createGain();
      half.gain.value = id === 'fire' ? 1 : Math.SQRT1_2;
      source.connect(half).connect(pan).connect(gain);
      source.start(0, Math.random() * buffer.duration);
    }
    this.steady.set(id, gain);
  }

  /** The sound to play: one of its recordings, or the one made from numbers. */
  private tape(id: VoiceId): AudioBuffer | undefined {
    const takes = this.takes.get(id);
    if (!takes) return this.tapes.get(id);
    const last = this.lastTake.get(id) ?? 0;
    const next = takes.length > 1 ? (last + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length : 0;
    this.lastTake.set(id, next);
    return takes[next];
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(muted ? 0 : VOLUME, this.context.currentTime, 0.05);
  }

  /** Plays a sound once, as heard. With `made`, the one made from numbers even if there are recordings. */
  private play(id: VoiceId, heard: Heard, pitch = 1, near = false, made = false): void {
    const { context, outside, master, echo } = this;
    if (!context || !outside || !master || !echo || heard.gain < FAINTEST || this.playing >= MOST_AT_ONCE || context.state !== 'running') return;
    const buffer = made ? this.tapes.get(id) : this.tape(id);
    if (!buffer) return;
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
    BEDS.forEach((id, i) => {
      const alive = id === 'leaves' || id === 'river' ? 1 : swellAt(now.time, i);
      this.steady.get(id)?.gain.setTargetAtTime(shares[id] * alive * SOUNDS[id].level, at, now.rain ? 1.5 : 0.5);
    });
    this.steady.get('fire')?.gain.setTargetAtTime(place.fire ? hear('fire', place.fire, ear, 0).gain : 0, at, 0.2);

    for (const [id, left] of this.resting) this.resting.set(id, left - now.dt);
    for (const call of calls) {
      const heard = hear(call.voice, call, ear, place.woods);
      const { rest } = SOUNDS[call.voice];
      if (call.idle && rest && heard.gain >= FAINTEST) {
        if ((this.resting.get(call.voice) ?? 0) > 0) continue;
        this.resting.set(call.voice, rest * (0.8 + Math.random() * 0.5));
      }
      this.play(call.voice, heard, 0.96 + Math.random() * 0.08);
    }
    // Birds, frogs and insects that call from somewhere out there.
    const song = this.chorus.next(place, ear, hour, now.dt, now.rain);
    if (song) {
      const heard = hear(song.voice, song, ear, place.woods);
      this.play(song.voice, { ...heard, gain: heard.gain * song.push }, song.pitch);
    }
    this.steps(body, level, now.dt, now.footfall);
  }

  /** Leaves shaken as hands take hold of a vine or leave it, and the creak of it at the bottom of each swing, where it bears the most. */
  private swings(body: AgentState['body']): void {
    const { swing } = body;
    const now = body.mode === 'swing' && swing ? { stage: swing.stage, out: Math.sign(swing.leanX * body.vx + swing.leanZ * body.vz) } : null;
    const was = this.hung;
    this.hung = now;
    const speed = Math.hypot(body.vx, body.vz);
    const rustle = (gain: number, pitch: number): void => this.play('step_leaf', { gain: SOUNDS.step_leaf.level * gain, pan: 0, cut: 7000, echo: 0.05 }, pitch * (0.92 + Math.random() * 0.16), true, true);
    if (now?.stage !== was?.stage) rustle(now?.stage === 'hold' ? 1.1 : 0.75, now?.stage === 'hold' ? 0.8 : 1.1);
    else if (now?.stage === 'hold' && was && now.out > 0 && was.out <= 0 && speed > 1.2) this.play('step_wood', { gain: SOUNDS.step_wood.level * Math.min(0.5, speed * 0.07), pan: 0, cut: 2600, echo: 0.05 }, 0.5 + Math.random() * 0.12, true, true);
  }

  private steps(body: AgentState['body'], waterLevel: number, dt: number, seen: Side | null | undefined): void {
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
    if (!body.grounded) return;
    const side = this.gait.next(speed, dt, seen);
    if (!side) return;
    const id = stepSound(body.x, body.y, body.z, waterLevel);
    const { push, cut } = footWeight(speed);
    // The made-up step is denser than a recorded one, so it is turned down to match.
    const even = this.takes.has(id) || id === 'step_wade' ? 1 : 0.4;
    this.play(id, { gain: SOUNDS[id].level * push * even * (0.75 + Math.random() * 0.4), pan: side === 'l' ? -0.07 : 0.07, cut: cut * (0.85 + Math.random() * 0.3), echo: 0.02 }, 0.92 + Math.random() * 0.16, true);
  }
}
