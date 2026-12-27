import { describe, expect, it } from 'vitest';
import { beds, gustAt, hear, stepSound, survey, type Ear } from '../src/audio/ear';
import { makeVoice, VOICE_ORDER, type Voice } from '../src/audio/voices';
import { BLUFF, PORT, ROUTES } from '../src/data/places';
import { SOUNDS, UNSEEN, type VoiceId } from '../src/data/sounds';
import { groundHeight } from '../src/sim/terrain';
import { waterLevelAt } from '../src/sim/water';

const voices = new Map<VoiceId, Voice>(VOICE_ORDER.map((id) => [id, makeVoice(id)]));
const get = (id: VoiceId): Voice => voices.get(id) as Voice;

/** Energy of a sound at one pitch. */
function energyAt({ data, rate }: Voice, hz: number): number {
  const size = 2048;
  let total = 0;
  for (let from = 0; from + size <= data.length; from += size * 2) {
    let [re, im] = [0, 0];
    for (let i = 0; i < size; i += 1) {
      const w = data[from + i] * (0.5 - 0.5 * Math.cos((i / size) * Math.PI * 2));
      re += w * Math.cos((i / rate) * Math.PI * 2 * hz);
      im += w * Math.sin((i / rate) * Math.PI * 2 * hz);
    }
    total += re * re + im * im;
  }
  return total;
}

/** Share of a sound's energy between two pitches. */
function share(voice: Voice, from: number, to: number): number {
  let [inside, all] = [0, 0];
  for (let hz = 60; hz < voice.rate * 0.47; hz *= 1.035) {
    const e = energyAt(voice, hz) * hz;
    all += e;
    if (hz >= from && hz <= to) inside += e;
  }
  return inside / all;
}

describe('voices', () => {
  it('makes every sound in the list, and nothing else', () => {
    expect([...VOICE_ORDER].sort()).toEqual(Object.keys(SOUNDS).sort());
    for (const one of UNSEEN) expect(SOUNDS[one.voice]).toBeDefined();
  });

  it('makes them loud enough, never too loud, and without clicks', () => {
    for (const [id, { data, loop }] of voices) {
      let [top, square] = [0, 0];
      for (const v of data) {
        if (!Number.isFinite(v)) throw new Error(`${id} has a broken sample`);
        top = Math.max(top, Math.abs(v));
        square += v * v;
      }
      expect(top, id).toBeGreaterThan(0.85);
      expect(top, id).toBeLessThanOrEqual(0.901);
      expect(Math.sqrt(square / data.length), `${id} loudness`).toBeGreaterThan(0.06);
      if (loop) {
        // Where a loop joins, the jump is no bigger than the jumps inside it.
        let usual = 0;
        for (let i = 1; i < data.length; i += 1) usual = Math.max(usual, Math.abs(data[i] - data[i - 1]));
        expect(Math.abs(data[0] - data[data.length - 1]), `${id} join`).toBeLessThanOrEqual(usual);
      } else {
        expect(Math.abs(data[0]), `${id} start`).toBeLessThan(0.02);
        expect(Math.abs(data[data.length - 1]), `${id} end`).toBeLessThan(0.02);
      }
    }
  });

  it('puts big animals where a phone speaker can play them', () => {
    for (const id of ['howl_deep', 'howl_high', 'jaguar_saw', 'jaguar_growl'] as const) expect(share(get(id), 250, 3500), id).toBeGreaterThan(0.6);
  });

  it('gives whistled calls the pitch of the living bird', () => {
    expect(share(get('piha'), 1500, 4200)).toBeGreaterThan(0.8);
    expect(share(get('tinamou'), 1000, 1400)).toBeGreaterThan(0.8);
    expect(share(get('potoo'), 330, 950)).toBeGreaterThan(0.8);
    expect(share(get('crickets'), 3700, 5400)).toBeGreaterThan(0.8);
  });

  it('is the same every time', () => {
    expect(makeVoice('macaw_1').data).toEqual(get('macaw_1').data);
  });

  it('fits in a phone', () => {
    const bytes = [...voices.values()].reduce((sum, voice) => sum + voice.data.byteLength, 0);
    expect(bytes).toBeLessThan(14e6);
  });
});

describe('hearing', () => {
  const ear: Ear = { x: 0, y: 1.6, z: 0, fx: 0, fz: 1 };

  it('fades, dulls and echoes with distance', () => {
    const [near, far] = [hear('howl_deep', { x: 0, y: 8, z: 12 }, ear, 1), hear('howl_deep', { x: 0, y: 8, z: 150 }, ear, 1)];
    expect(near.gain).toBeGreaterThan(far.gain * 3);
    expect(near.cut).toBeGreaterThan(far.cut * 2);
    expect(near.echo).toBeLessThan(far.echo);
    expect(hear('caiman_hiss', { x: 0, y: 0, z: 90 }, ear, 1).gain).toBe(0);
    expect(far.gain).toBeGreaterThan(0.03); // the dawn chorus reaches the towns
  });

  it('comes from the side it is on', () => {
    // Facing +z, +x is on the left.
    expect(hear('piha', { x: 20, y: 5, z: 0 }, ear, 1).pan).toBeLessThan(-0.5);
    expect(hear('piha', { x: -20, y: 5, z: 0 }, ear, 1).pan).toBeGreaterThan(0.5);
    expect(Math.abs(hear('piha', { x: 0, y: 5, z: 20 }, ear, 1).pan)).toBeLessThan(0.05);
    const turned: Ear = { ...ear, fx: 1, fz: 0 };
    expect(Math.abs(hear('piha', { x: 20, y: 5, z: 0 }, turned, 1).pan)).toBeLessThan(0.05);
  });
});

describe('places', () => {
  const dawn = waterLevelAt(6);

  it('knows woods from plaza from shore', () => {
    const [woods, plaza, pier] = [survey(ROUTES.ridge[1].x, ROUTES.ridge[1].z, dawn), survey(BLUFF.x, BLUFF.z, dawn), survey(PORT.pierX, PORT.pierEndZ, dawn)];
    expect(woods.woods).toBeGreaterThan(0.6);
    expect(plaza.woods).toBeLessThan(woods.woods * 0.6);
    expect(plaza.fire).not.toBeNull();
    expect(woods.fire).toBeNull();
    expect(pier.water).toBeLessThan(5);
    expect(plaza.water).toBeGreaterThan(50);
  });

  it('gives day and night, forest and river their own sound', () => {
    const woods = survey(ROUTES.ridge[1].x, ROUTES.ridge[1].z, dawn);
    const pier = survey(PORT.pierX, PORT.pierEndZ, dawn);
    expect(beds(woods, 12, 0.6).cicadas).toBeGreaterThan(0.5);
    expect(beds(woods, 12, 0.6).crickets).toBe(0);
    expect(beds(woods, 22, 0.6).crickets).toBeGreaterThan(0.8);
    expect(beds(woods, 22, 0.6).cicadas).toBe(0);
    expect(beds(pier, 22, 0.6).frogs).toBeGreaterThan(0.9);
    expect(beds(pier, 9, 0.6).river).toBeGreaterThan(beds(woods, 9, 0.6).river * 4);
    expect(beds(woods, 9, gustAt(5, 0, 0)).leaves).toBeGreaterThan(beds(woods, 9, 0.2).leaves);
  });

  it('puts the right ground under your feet', () => {
    const at = (x: number, z: number, y = groundHeight(x, z)) => stepSound(x, y, z, dawn);
    expect(at(BLUFF.x, BLUFF.z)).toBe('step_earth');
    expect(at(PORT.pierX, PORT.pierEndZ - 8, PORT.deckHeight)).toBe('step_wood');
    expect(at(-30, -110)).toBe('step_leaf');
  });
});
