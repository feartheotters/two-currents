import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/data/rules';
import { cloudyAt, createSky } from '../src/view/sky';

const sky = createSky(new THREE.Scene(), new THREE.Texture());
const at = (hours: number, overcast = 0) => {
  sky.update(hours, new THREE.Vector3(), 1, overcast);
  return { light: sky.sun.intensity, from: sky.sunDir.clone(), sun: sky.sunAt.clone() };
};

describe('the sky', () => {
  it('never swings its light while that light throws a shadow', () => {
    let before = at(24);
    for (let hours = 24.02; hours < 48.5; hours += 0.02) {
      const now = at(hours);
      if (before.from.angleTo(now.from) > 0.05) expect(Math.max(before.light, now.light), `at ${hours.toFixed(2)}`).toBeLessThan(0.05);
      before = now;
    }
  });

  it('has its light above the ground at every hour, by sun and by moon', () => {
    for (let hours = 0; hours < 48; hours += 0.25) expect(at(hours).from.y).toBeGreaterThan(0.1);
    expect(at(22).light).toBeGreaterThan(0.5);
  });

  it('sets the sun when the clock says so', () => {
    expect(at(CLOCK.sunset - 0.1).sun.y).toBeGreaterThan(0);
    expect(at(CLOCK.sunset + 0.1).sun.y).toBeLessThan(0);
  });

  it('loses the sun and its colour in the rain', () => {
    const fair = at(14);
    const blue = (sky.uniforms.zenith.value as THREE.Color).clone();
    const wet = at(14, 1);
    const grey = sky.uniforms.zenith.value as THREE.Color;
    expect(wet.light).toBeLessThan(fair.light * 0.2);
    expect(grey.b - grey.r).toBeLessThan((blue.b - blue.r) * 0.35);
  });

  it('piles clouds up in the afternoon', () => {
    const mean = (hour: number) => Array.from({ length: 30 }, (_, day) => cloudyAt(day * 24 + hour)).reduce((a, b) => a + b) / 30;
    expect(mean(16)).toBeGreaterThan(mean(8) + 0.1);
  });
});
