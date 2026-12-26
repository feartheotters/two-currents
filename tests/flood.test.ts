import { describe, expect, it } from 'vitest';
import { BLUFF, PORT, ROUTES, SETTLEMENT_SPAWN } from '../src/data/places';
import { findPath } from '../src/sim/nav';
import { floodPeakHours, isFlooded, peakWaterLevel, routeStatus, waterLevelAt } from '../src/sim/water';

describe('flood-zone gating', () => {
  it('raises the water through each day and peaks at dusk on day three', () => {
    expect(waterLevelAt(6)).toBeCloseTo(0, 5);
    expect(waterLevelAt(12)).toBeGreaterThan(waterLevelAt(8));
    expect(waterLevelAt(22)).toBeCloseTo(waterLevelAt(18), 5);
    expect(waterLevelAt(40)).toBeGreaterThan(waterLevelAt(20));
    expect(floodPeakHours()).toBe(66);
    expect(waterLevelAt(floodPeakHours())).toBeCloseTo(peakWaterLevel(), 5);
  });

  it('drowns the causeway: dry, then wading, then cut', () => {
    const dry = routeStatus('causeway', 0, 'foot');
    const wading = routeStatus('causeway', 1.3, 'foot');
    const cut = routeStatus('causeway', 2.2, 'foot');
    expect([dry.open, dry.submerged]).toEqual([true, false]);
    expect([wading.open, wading.submerged]).toEqual([true, true]);
    expect(cut.open).toBe(false);
    const middle = ROUTES.causeway[Math.floor(ROUTES.causeway.length / 2)];
    expect(isFlooded(middle.x, middle.z, 0)).toBe(false);
    expect(isFlooded(middle.x, middle.z, 1.3)).toBe(true);
  });

  it('keeps the ridge open at any water level and closes the ford', () => {
    expect(routeStatus('ridge', peakWaterLevel(), 'foot').open).toBe(true);
    expect(routeStatus('ford', 0.2, 'foot').open).toBe(true);
    expect(routeStatus('ford', 2, 'foot').open).toBe(false);
  });

  it('opens the flooded-forest canoe route only once the water is up', () => {
    expect(routeStatus('igapo_channel', 0.3, 'canoe').open).toBe(false);
    expect(routeStatus('igapo_channel', 1, 'canoe').open).toBe(true);
    expect(routeStatus('river_run', 0, 'canoe').open).toBe(true);
  });

  it('cuts the land path between the towns when the flood is high', () => {
    const port = SETTLEMENT_SPAWN.yara;
    const bluff = { x: BLUFF.x, z: BLUFF.z };
    expect(findPath(port, bluff, { level: 0, mode: 'foot' })).not.toBeNull();
    expect(findPath(port, bluff, { level: 2.2, mode: 'foot' })).toBeNull();
    expect(PORT.x).toBeLessThan(0);
  });

  it('lets a canoe reach the foot of the bluff only at high water', () => {
    const bay = { x: PORT.bayX, z: PORT.bayZ };
    const foot = ROUTES.igapo_channel[ROUTES.igapo_channel.length - 1];
    expect(findPath(bay, foot, { level: 0.3, mode: 'canoe' })).toBeNull();
    expect(findPath(bay, foot, { level: 1.2, mode: 'canoe' })).not.toBeNull();
  });
});
