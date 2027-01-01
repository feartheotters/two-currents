import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILD, MOTHER, SNAKES, type SnakeKind } from '../src/data/snakes';
import { noteAnimals, type Sighting } from '../src/sim/combat';
import { hangsFrom, lairOf } from '../src/sim/snakes';
import { createInitialState, startGame } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import type { AnimalRecord, GameState } from '../src/sim/types';
import type { Moment } from '../src/view/fauna';
import type { Ripples } from '../src/view/ripples';
import { createSnakes } from '../src/view/snakes';

describe('snakes, drawn', () => {
  const scene = new THREE.Scene();
  const snakes = createSnakes(scene);
  const state: GameState = startGame(createInitialState(1300), 'yara', 1300);
  let time = 10;

  const partOf = (id: string) => scene.getObjectByName(id);
  /** Lives on for some frames, seen from beside `id`. */
  const live = (id: string, seconds: number, hour = 12, step = 1 / 30): void => {
    const def = SNAKES.find((snake) => snake.id === id);
    for (let t = 0; t < seconds; t += step) {
      time += step;
      state.clock.seconds += step;
      const record = state.combat.animals[id];
      const eye = record ?? partOf(id)?.position ?? { x: def?.x ?? 0, y: 0, z: def?.z ?? 0 };
      const now: Moment = { time, hour, level: state.world.waterLevel, person: null, escort: null, ripples: { add: () => undefined } as unknown as Ripples, hunted: null, seconds: state.clock.seconds, call: () => undefined, load: 1, strikes: 0 };
      snakes.update(state, now, new THREE.Vector3(eye.x + 3, 2, eye.z), 40);
    }
  };
  const spine = (id: string): THREE.Vector3[] => {
    const root = partOf(id);
    const body = root?.children[0] as THREE.Mesh;
    const { array, count } = body.geometry.attributes.position;
    const row = 11;
    return Array.from({ length: count / row }, (_, i) => {
      const at = new THREE.Vector3();
      // The seam is there twice.
      for (let j = 0; j < row - 1; j += 1) at.add(new THREE.Vector3().fromArray(array as unknown as number[], (i * row + j) * 3));
      return at.divideScalar(row - 1).add(root?.position ?? at);
    });
  };
  const long = (id: string): number => spine(id).reduce((sum, at, i, all) => (i ? sum + at.distanceTo(all[i - 1]) : 0), 0);
  const record = (id: string, mode: AnimalRecord['mode'], more: Partial<AnimalRecord>): AnimalRecord => {
    const at = partOf(id)?.position ?? new THREE.Vector3();
    noteAnimals(state, [{ id, species: id.slice(0, id.lastIndexOf('_')) as Sighting['species'], x: at.x, y: at.y, z: at.z, yaw: 0 }]);
    return Object.assign(state.combat.animals[id], { mode, since: state.clock.seconds, ...more });
  };

  it('each lives where it belongs, at its full length, over the ground', () => {
    state.world.waterLevel = 1.4;
    for (const { id, kind } of SNAKES) {
      live(id, 1);
      const size = id === MOTHER.id ? MOTHER.size : 1;
      const points = spine(id);
      expect(partOf(id)?.visible, id).toBe(true);
      expect(points.every(({ x, y, z }) => Number.isFinite(x + y + z)), id).toBe(true);
      expect(Math.abs(long(id) / (BUILD[kind].length * size) - 1), id).toBeLessThan(0.06);
      for (const at of points) expect(at.y - groundHeight(at.x, at.z), id).toBeGreaterThan(-0.02);
      if (kind === 'anaconda') for (const at of points) expect(Math.abs(at.y - state.world.waterLevel), id).toBeLessThan(0.3);
      if (kind === 'boa') {
        const lair = lairOf(id);
        const from = lair && hangsFrom(lair);
        expect((from?.y ?? 0) - points[0].y, id).toBeGreaterThan(0.5);
        expect(points.slice(25).every(({ y }) => Math.abs(y - (from?.y ?? 0)) < 1.3), id).toBe(true);
      }
    }
    live(SNAKES[0].id, 0.1);
    expect(snakes.sightings(SNAKES[0].x, SNAKES[0].z).map(({ id }) => id)).toContain(SNAKES[0].id);
  });

  it('keeps its length and its head through a fall, a hold and a flight, with no jump between them', () => {
    const id = 'boa_1';
    live(id, 1);
    const boa = record(id, 'drop', {});
    const floor = groundHeight(boa.x, boa.z);
    const heads: THREE.Vector3[] = [];
    const watch = (seconds: number, move: (t: number) => void) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        move(t);
        live(id, 1 / 30);
        heads.push(spine(id)[30]);
      }
    };
    watch(0.9, (t) => (boa.y = Math.max(floor + 1.2, boa.y - 9.8 * t * (1 / 30))));
    expect(Math.abs(long(id) / BUILD.boa.length - 1)).toBeLessThan(0.06);
    Object.assign(boa, { mode: 'hold', nerve: 1, since: state.clock.seconds, y: floor + 1.1, biteAt: state.clock.seconds });
    watch(2, () => undefined);
    // Most of her is wound close about them.
    expect(spine(id).filter((at) => Math.hypot(at.x - boa.x, at.z - boa.z) < 0.6).length).toBeGreaterThan(45);
    Object.assign(boa, { mode: 'flee', since: state.clock.seconds, y: floor });
    watch(4, () => Object.assign(boa, { x: boa.x + 1.3 / 30, yaw: Math.PI / 2 }));
    expect(spine(id)[0].distanceTo(new THREE.Vector3(boa.x, floor, boa.z))).toBeLessThan(0.6);
    for (let i = 1; i < heads.length; i += 1) expect(heads[i].distanceTo(heads[i - 1])).toBeLessThan(0.75);
  });

  it('a lancehead lies still by day and goes about at night', () => {
    const roams = (hour: number): number => {
      const from = new THREE.Vector3();
      let far = 0;
      live('viper_2', 1, hour);
      from.copy(spine('viper_2')[20]);
      for (let i = 0; i < 100; i += 1) {
        live('viper_2', 1, hour, 0.1);
        far = Math.max(far, spine('viper_2')[20].distanceTo(from));
      }
      return far;
    };
    state.combat.animals = {};
    expect(roams(12)).toBeLessThan(0.1);
    expect(roams(22)).toBeGreaterThan(1);
  });

  it('costs nothing when nobody is near', () => {
    const eye = new THREE.Vector3(0, 5, 1100);
    snakes.update(state, { time, hour: 12, level: 1, person: null, escort: null, ripples: { add: () => undefined } as unknown as Ripples, hunted: null, seconds: 0, call: () => undefined, load: 1, strikes: 0 }, eye, 40);
    expect(SNAKES.every(({ id }) => !partOf(id)?.visible)).toBe(true);
    const kinds: SnakeKind[] = ['boa', 'anaconda', 'viper', 'coral'];
    expect(kinds.every((kind) => SNAKES.some((snake) => snake.kind === kind))).toBe(true);
  });
});
