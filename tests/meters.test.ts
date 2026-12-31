import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/data/items';
import { METER_IDS, METERS } from '../src/data/meters';
import { MOTOR } from '../src/data/rules';
import { KNOTS } from '../src/data/goals';
import { findStat } from '../src/data/stats';
import { TEMPERAMENTS } from '../src/data/temperaments';
import { TRADE_GOODS } from '../src/data/uses';
import { REMEDIES } from '../src/data/weapons';
import { getLayout } from '../src/sim/layout';
import { floodPeakHours, peakWaterLevel, riverTrend, routeStatus, waterLevelAt } from '../src/sim/water';

const at = (day: number, hour: number): number => waterLevelAt((day - 1) * 24 + hour);

describe('what the bars say when tapped', () => {
  it('says what each is and gives several things to do', () => {
    for (const id of METER_IDS) {
      expect(METERS[id].about.length, id).toBeGreaterThan(40);
      expect(METERS[id].ways.length, id).toBeGreaterThanOrEqual(4);
      expect(JSON.stringify(METERS[id]), id).not.toMatch(/undefined|NaN/);
    }
  });

  it('is right about the crossings', () => {
    expect(routeStatus('ford', at(1, 12), 'foot').open).toBe(true);
    expect(routeStatus('ford', at(2, 12), 'foot').open).toBe(false);
    expect(routeStatus('causeway', at(2, 12), 'foot').open).toBe(true);
    expect(routeStatus('causeway', at(2, 18), 'foot').open).toBe(false);
    expect(routeStatus('ridge', peakWaterLevel(), 'foot')).toMatchObject({ open: true, submerged: false });
    expect(routeStatus('igapo_channel', at(1, 15), 'canoe').open).toBe(true);
    for (const id of ['ford', 'causeway']) expect(routeStatus(id, at(8, 12), 'foot').open, id).toBe(true);
  });

  it('is right about what the river is doing', () => {
    expect(riverTrend(10)).toBe('rising');
    expect(riverTrend(22)).toBe('night');
    expect(riverTrend(floodPeakHours() + 1)).toBe('crest');
    expect(riverTrend(floodPeakHours() + 20)).toBe('falling');
    expect(riverTrend(floodPeakHours() + 200)).toBe('low');
  });

  it('is right about food, remedies and who helps', () => {
    const food = (id: string): number => ITEMS.find((item) => item.id === id)?.food ?? 0;
    const best = [...ITEMS].sort((a, b) => b.food - a.food).slice(0, 4).map(({ id }) => id);
    expect(best.every((id) => id.startsWith('grilled_') || id === 'roast_meat')).toBe(true);
    for (const id of Object.keys(REMEDIES)) expect(food(id), id).toBe(0);
    expect(ITEMS.find(({ id }) => id === 'herbs')?.poundsTo).toBe('remedy');
    expect(REMEDIES.remedy).toBeGreaterThan(REMEDIES.herbs * 2);
    expect(TRADE_GOODS).toEqual(expect.arrayContaining(['herbs', 'copaiba_oil']));
    expect(TEMPERAMENTS.ubirajara.favour).toHaveProperty('endurance');
    expect(KNOTS.endurance).toBe(findStat('endurance')?.max);
    // Paddling at an easy pace is below the speed that costs strength.
    expect(MOTOR.canoeCruise).toBeLessThan(MOTOR.runSpeed + 0.5);
  });

  it('sends people to things that are there', () => {
    const { objects } = getLayout();
    for (const type of ['hammock', 'platform', 'hearth', 'jar', 'gourds', 'mats', 'mortar', 'herbs', 'copaiba', 'trade_mat', 'flood_marker', 'fishing_spot', 'shell_bed', 'acai', 'peach_palm', 'cacao', 'manioc']) {
      expect(objects.some((object) => object.type === type), type).toBe(true);
    }
  });
});
