import { describe, expect, it } from 'vitest';
import { Chorus, type ChorusCall } from '../src/audio/chorus';
import { beds, gustAt, hear, stepSound, survey, swellAt, type Ear, type Place } from '../src/audio/ear';
import { footWeight, Gait } from '../src/audio/footfall';
import { RECORDINGS } from '../src/audio/recordings';
import { makeVoice, VOICE_ORDER, type Voice } from '../src/audio/voices';
import { BLUFF, PORT, ROUTES } from '../src/data/places';
import { SOUNDS, UNSEEN, type VoiceId } from '../src/data/sounds';
import { createRng } from '../src/sim/rng';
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

  it('has recordings only of sounds in the list', () => {
    for (const [id] of RECORDINGS) expect(SOUNDS[id], id).toBeDefined();
    for (const ground of ['step_earth', 'step_leaf', 'step_wood']) expect(RECORDINGS.filter(([id]) => id === ground)).toHaveLength(5);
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

describe('the forest calling', () => {
  const ear = { x: 0, y: 1.6, z: 0 };
  const place: Place = { woods: 0.8, water: 10, shore: { x: 10, z: 0 }, fire: null };
  const listen = (hour: number, seconds: number, rain = false, at = place): Array<ChorusCall & { when: number }> => {
    const chorus = new Chorus(createRng(Math.round(hour * 100)));
    const heard: Array<ChorusCall & { when: number }> = [];
    for (let t = 0; t < seconds; t += 0.1) {
      const call = chorus.next(at, ear, hour, 0.1, rain);
      if (call) heard.push({ ...call, when: t });
    }
    return heard;
  };

  it('is mostly quiet, day and night, and fuller at first light', () => {
    const minutes = 120;
    const [dawn, noon, night] = [6.5, 12, 22].map((hour) => listen(hour, minutes * 60).length / minutes);
    for (const rate of [noon, night]) {
      expect(rate).toBeGreaterThan(1);
      expect(rate).toBeLessThan(4.5);
    }
    expect(dawn).toBeGreaterThan(noon);
    expect(dawn).toBeLessThan(7);
  });

  it('has one animal call a few times from one spot, in one voice, before the next begins', () => {
    const calls = listen(12, 3600);
    let bouts = 1;
    for (let i = 1; i < calls.length; i += 1) {
      const [was, now] = [calls[i - 1], calls[i]];
      expect(now.when - was.when).toBeGreaterThan(4);
      if (now.x === was.x && now.z === was.z) {
        expect(now.voice).toBe(was.voice);
        expect(Math.abs(now.pitch / was.pitch - 1)).toBeLessThan(0.013);
      } else {
        bouts += 1;
        expect(now.when - was.when).toBeGreaterThan(14);
      }
    }
    expect(calls.length / bouts).toBeGreaterThan(1.8);
  });

  it('keeps still in the rain, and has no frogs far from water', () => {
    expect(listen(12, 1200, true)).toEqual([]);
    expect(listen(22, 3600, false, { ...place, water: 90 }).some((call) => call.voice === 'frog_trill')).toBe(false);
  });

  it('lets insects sink away and come back', () => {
    const swell = Array.from({ length: 600 }, (_, t) => swellAt(t, 3));
    expect(Math.min(...swell)).toBeLessThan(0.25);
    expect(Math.max(...swell)).toBeGreaterThan(0.8);
  });
});

describe('footsteps', () => {
  it('sounds when the foot comes down on screen, and never twice for one step', () => {
    const gait = new Gait();
    expect(gait.next(3.7, 0.016, null)).toBeNull();
    expect(gait.next(3.7, 0.016, 'l')).toBe('l');
    expect(gait.next(3.7, 0.016, 'l')).toBeNull();
    expect(gait.next(0.2, 1, 'r')).toBeNull();
  });

  it('counts steps from the way gone when nobody sees the feet', () => {
    const gait = new Gait();
    const steps: string[] = [];
    for (let t = 0; t < 10; t += 1 / 60) {
      const side = gait.next(1.65, 1 / 60, undefined);
      if (side) steps.push(side);
    }
    expect(steps.length).toBeGreaterThan(15);
    expect(steps.length).toBeLessThan(21);
    expect(steps[1]).not.toBe(steps[0]);
  });

  it('is softer and duller at a walk than at a run', () => {
    const [walk, run, sprint] = [1.65, 3.7, 6.1].map(footWeight);
    expect(walk.push).toBeLessThan(run.push * 0.6);
    expect(run.push).toBeLessThan(sprint.push);
    expect(walk.cut).toBeLessThan(run.cut);
  });
});
