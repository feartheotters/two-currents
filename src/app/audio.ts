/* ================================================================== */
/*  Sound, synthesised in the browser. No audio files: river and       */
/*  forest are filtered noise, birds and insects are short tones,      */
/*  footsteps are noise bursts. Starts on the first tap or key.        */
/* ================================================================== */

import { depthAt } from '../sim/water';
import type { AgentState, GameState } from '../sim/types';

export type Cue = 'ui' | 'sign' | 'chime' | 'splash' | 'gift';

export class SoundScape {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private river: GainNode | null = null;
  private forest: GainNode | null = null;
  private insects: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private stride = 0;
  private nextBird = 3;
  muted = false;

  /** Call from a user gesture. Safe to call more than once. */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(context.destination);

    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < length; i += 1) {
      brown = (brown + (Math.random() * 2 - 1) * 0.06) / 1.02;
      data[i] = brown * 3.2;
    }
    this.river = this.bed(520, 0.7);
    this.forest = this.bed(1900, 0.4);
    this.insects = this.bed(5200, 6);
  }

  /** A looping band of noise with its own volume. */
  private bed(frequency: number, q: number): GainNode | null {
    if (!this.context || !this.master || !this.noise) return null;
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return gain;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.context.currentTime, 0.05);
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

  private burst(frequency: number, seconds: number, volume: number): void {
    if (!this.context || !this.master || !this.noise) return;
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    const gain = this.context.createGain();
    const at = this.context.currentTime;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(at, Math.random() * 1.5, seconds + 0.05);
  }

  cue(kind: Cue): void {
    if (kind === 'ui') this.tone(520, 660, 0.08, 0.05);
    if (kind === 'sign') [392, 494, 587].forEach((note, index) => this.tone(note, note, 0.5, 0.07, index * 0.11, 'triangle'));
    if (kind === 'chime') [294, 440].forEach((note, index) => this.tone(note, note, 1.4, 0.06, index * 0.25, 'triangle'));
    if (kind === 'gift') [523, 659].forEach((note, index) => this.tone(note, note, 0.35, 0.06, index * 0.1));
    if (kind === 'splash') this.burst(1400, 0.45, 0.5);
  }

  /** Follows the player: water gets louder near water, insects at night, steps underfoot. */
  update(state: GameState, player: AgentState | null, dt: number): void {
    if (!this.context || !player) return;
    const now = this.context.currentTime;
    const { body } = player;
    const hour = state.clock.hours % 24;
    const night = hour < 5.5 || hour > 18.5;
    let wet = 0;
    for (const [dx, dz] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) wet = Math.max(wet, depthAt(body.x + dx, body.z + dz, state.world.waterLevel) > 0.1 ? (dx === 0 && dz === 0 ? 1 : 0.55) : 0);
    this.river?.gain.setTargetAtTime(0.1 + wet * 0.5, now, 0.6);
    this.forest?.gain.setTargetAtTime(night ? 0.05 : 0.11, now, 1);
    this.insects?.gain.setTargetAtTime(night ? 0.035 * (0.6 + 0.4 * Math.sin(now * 9)) : 0.004, now, 0.08);

    this.nextBird -= dt;
    if (this.nextBird <= 0 && !night) {
      const base = 1500 + Math.random() * 1800;
      const notes = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i += 1) this.tone(base, base * (0.75 + Math.random() * 0.6), 0.12, 0.025, i * 0.16);
      this.nextBird = 2 + Math.random() * 6;
    }

    const speed = Math.hypot(body.vx, body.vz);
    if (body.mode === 'foot' && body.grounded && speed > 0.6) {
      this.stride += speed * dt;
      if (this.stride > 1.45) {
        this.stride = 0;
        const wading = depthAt(body.x, body.z, state.world.waterLevel) > 0.12;
        this.burst(wading ? 1200 : 420, wading ? 0.2 : 0.09, wading ? 0.3 : 0.22);
      }
    } else if (body.mode !== 'foot' && speed > 0.8) {
      this.stride += speed * dt;
      if (this.stride > 3.2) {
        this.stride = 0;
        this.burst(900, 0.3, 0.2);
      }
    }
  }
}
