import { describe, expect, it } from 'vitest';
import { MAP_FRAME, MAP_MARGIN, mapSide } from '../src/ui/mapSize';

describe('the big map', () => {
  it('fits on the screen with its panel, so that no edge of it is cut off', () => {
    for (const [width, height] of [[320, 568], [390, 700], [402, 874], [844, 390], [1280, 720]]) {
      for (const travelling of [false, true]) {
        const side = mapSide(width, height, travelling);
        expect(side + MAP_FRAME + MAP_MARGIN, `${width}x${height}`).toBeLessThanOrEqual(width);
        expect(side).toBeGreaterThan(100);
      }
    }
  });
});
