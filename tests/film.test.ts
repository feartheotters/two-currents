import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asOnFilm, OFF_FILM_GLSL } from '../src/view/film';
import { QUALITY } from '../src/view/quality';

/** The numbers in a mat3 of shader text, column by column. */
const matrixIn = (glsl: string): THREE.Matrix3 => new THREE.Matrix3().fromArray(glsl.match(/-?\d+\.\d+/g)!.map(Number));
const spread = (c: THREE.Color): number => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

/** What the shader of three.js does with a colour, read from its own text. */
function drawn(color: THREE.Color, exposure: number): THREE.Vector3 {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const aces = chunk.slice(chunk.indexOf('vec3 ACESFilmicToneMapping'), chunk.indexOf('vec3 AgXToneMapping'));
  const [into, out, grade] = [...aces.matchAll(/mat3\(([^;]*?)\)(?:;| \*)/g)].map((m) => matrixIn(m[1].replace(/vec3/g, '')));
  const seen = new THREE.Vector3(color.r, color.g, color.b).multiplyScalar(exposure / 0.6).applyMatrix3(into);
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  return seen.set(fit(seen.x), fit(seen.y), fit(seen.z)).applyMatrix3(out).applyMatrix3(grade).clampScalar(0, 1);
}

describe('the film', () => {
  it('gives haze the colour the shader gives everything else', () => {
    for (const color of ['#c6dae2', '#f0a067', '#2b2f4c', '#3f7a2a']) {
      const shader = drawn(new THREE.Color(color), 1.1);
      const code = asOnFilm(new THREE.Color(color), 1.1);
      for (const [a, b] of [[shader.x, code.r], [shader.y, code.g], [shader.z, code.b]]) expect(b).toBeCloseTo(a, 3);
    }
  });

  it('keeps greys grey, and calms greens', () => {
    for (const grey of [0.05, 0.4, 2]) expect(spread(asOnFilm(new THREE.Color(grey, grey, grey), 1))).toBeLessThan(0.004);
    const leaf = asOnFilm(new THREE.Color('#3f7a2a'), 1);
    expect(leaf.g).toBeGreaterThan(leaf.r);
    expect(leaf.g).toBeGreaterThan(leaf.b);
  });

  it('can be taken off again for what the river mirrors', () => {
    const white = new THREE.Vector3(1, 1, 1).applyMatrix3(matrixIn(OFF_FILM_GLSL.replace('mat3', '')));
    for (const part of white.toArray()) expect(part).toBeCloseTo(1, 2);
  });

  it('has shafts of sun on High only', () => {
    expect(QUALITY.low.shafts.steps).toBe(0);
    expect(QUALITY.high.shafts.steps).toBeGreaterThan(0);
  });
});
