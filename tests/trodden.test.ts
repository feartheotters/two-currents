import { describe, expect, it } from 'vitest';
import { BLUFF } from '../src/data/places';
import { RESIDENTS } from '../src/data/residents';
import { getLayout, findObject, toWorld } from '../src/sim/layout';
import { groundBlend } from '../src/sim/terrain';
import { troddenAt } from '../src/sim/trodden';
import { litterAt } from '../src/view/litter';
import { puddled, rainOn } from '../src/view/wet';

describe('the ground of the hill town', () => {
  it('is worn by the fire and at every front door, and nowhere outside the palisade', () => {
    expect(troddenAt(BLUFF.x + 1, BLUFF.z + 2).worn).toBe(1);
    for (const house of getLayout().buildings.filter((b) => b.settlement === 'ita_mirim')) {
      const doors = [-1, 1].map((side) => toWorld(house, 0, side * (house.halfWidth + 2.5)));
      const [front] = doors.sort((a, b) => Math.hypot(a.x - BLUFF.x, a.z - BLUFF.z) - Math.hypot(b.x - BLUFF.x, b.z - BLUFF.z));
      expect(troddenAt(front.x, front.z).worn, house.id).toBeGreaterThan(0.5);
    }
    expect(troddenAt(-20, -145)).toEqual({ worn: 0, weeds: 0, damp: 0 });
  });

  it('has weeds and low spots in some places, mostly away from the plaza, and never both', () => {
    const tally = { near: { all: 0, weeds: 0 }, far: { all: 0, weeds: 0 }, damp: 0 };
    for (let dx = -49; dx <= 49; dx += 1) {
      for (let dz = -49; dz <= 49; dz += 1) {
        const away = Math.hypot(dx, dz);
        if (away > 49) continue;
        const { worn, weeds, damp } = troddenAt(BLUFF.x + dx, BLUFF.z + dz);
        for (const value of [worn, weeds, damp]) expect(value >= 0 && value <= 1).toBe(true);
        expect(weeds + damp).toBeLessThanOrEqual(1.0001);
        const part = away < 26 ? tally.near : tally.far;
        part.all += 1;
        part.weeds += Number(weeds > 0.5);
        tally.damp += Number(damp > 0.5);
      }
    }
    expect(tally.near.weeds / tally.near.all).toBeLessThan(0.2);
    expect(tally.far.weeds / tally.far.all).toBeGreaterThan(tally.near.weeds / tally.near.all);
    expect(tally.damp).toBeGreaterThan(100);
  });

  it('still counts as earth on the paths, and lies under the scraps of the day', () => {
    expect(groundBlend(BLUFF.x + 3, BLUFF.z).earth).toBeGreaterThan(0.9);
    expect(litterAt(BLUFF.x + 3, BLUFF.z, 0.2).kind).toBe('scraps');
  });

  it('gives those who work away from town something to do in the plaza', () => {
    const chores = RESIDENTS.flatMap((person) => person.chores ?? []);
    expect(chores.length).toBeGreaterThanOrEqual(3);
    for (const id of chores) {
      const spot = findObject(id)!;
      expect(spot.type, id).toBe('workspot');
      expect(Math.hypot(spot.x - BLUFF.x, spot.z - BLUFF.z), id).toBeLessThan(BLUFF.plazaRadius);
      expect(getLayout().colliders.clearance(spot.standX, spot.standZ), id).toBeGreaterThan(0.2);
    }
  });
});

describe('puddles', () => {
  it('fill in the rain, go down slowly, and never quite dry out', () => {
    const dry = puddled.value;
    for (let i = 0; i < 60; i += 1) rainOn(true, 1);
    expect(puddled.value).toBe(1);
    for (let i = 0; i < 30; i += 1) rainOn(false, 1);
    expect(puddled.value).toBeGreaterThan(0.8);
    for (let i = 0; i < 600; i += 1) rainOn(false, 1);
    expect(puddled.value).toBe(dry);
  });
});
