import { describe, expect, it } from 'vitest';
import { groundHeight } from '../src/sim/terrain';
import { Pirarucu, River, type Pond } from '../src/view/fishSim';

interface Watch {
  pond: Pond;
  rings: Array<{ x: number; z: number; size: number }>;
  splashes: number;
}

function watch(level: number): Watch {
  const seen: Watch = { rings: [], splashes: 0, pond: { time: 0, dt: 1 / 30, level, threat: null, lure: null, ring: (x, z, size) => seen.rings.push({ x, z, size }), splash: () => (seen.splashes += 1) } };
  return seen;
}

function run(river: River, pond: Pond, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += pond.dt) {
    pond.time += pond.dt;
    river.update(pond);
    each?.();
  }
}

const depth = (x: number, z: number, level: number): number => level - groundHeight(x, z);

describe('the river is full of life', () => {
  it('holds hundreds of animals of five kinds', () => {
    const river = new River();
    expect(river.count).toBeGreaterThanOrEqual(330);
    expect(river.of('small').length).toBeGreaterThanOrEqual(300);
    expect(river.of('tucunare').length).toBeGreaterThanOrEqual(15);
    expect(river.pirarucu.length).toBeGreaterThanOrEqual(3);
    expect(river.rays.length).toBeGreaterThanOrEqual(8);
    expect(river.turtles.length).toBeGreaterThanOrEqual(5);
  });

  it('keeps every animal in water deep enough for it, at every stage of the flood', () => {
    for (const level of [0, 1.5, 3]) {
      const river = new River();
      const { pond } = watch(level);
      run(river, pond, 90);
      const roamers = [...river.schools, ...river.trios, ...river.pirarucu, ...river.rays, ...river.turtles];
      // Where the flood has not come yet there are no fish to see. Everywhere else, most of them are out.
      for (const school of [...river.schools, ...river.trios]) {
        if (school.stranded) expect(school.swimmers.every((fish) => fish.size === 0)).toBe(true);
        else expect(depth(school.x, school.z, level), `school at ${level}`).toBeGreaterThanOrEqual(school.range.shallowest - 0.01);
      }
      expect(roamers.filter((roamer) => roamer.stranded).length / roamers.length).toBeLessThan(level > 1 ? 0.01 : 0.3);
      for (const fish of [...river.of('small'), ...river.of('tucunare'), ...river.of('pirarucu')]) {
        if (fish.size === 0) continue;
        expect(fish.y, `over the bed at ${level}`).toBeGreaterThan(groundHeight(fish.x, fish.z) - 0.25);
        expect(fish.y).toBeLessThan(level + 0.6);
      }
      for (const ray of river.rays) {
        if (ray.stranded) continue;
        expect(depth(ray.x, ray.z, level)).toBeGreaterThanOrEqual(0.19);
        expect(depth(ray.x, ray.z, level)).toBeLessThanOrEqual(2.61);
        expect(ray.swimmer.y - groundHeight(ray.x, ray.z)).toBeCloseTo(0.05, 3);
      }
      for (const turtle of river.turtles) if (!turtle.stranded) expect(Math.abs(turtle.swimmer.y - level)).toBeLessThan(0.1);
    }
  });

  it('follows the water as it rises, and nothing is left on the mud', () => {
    const river = new River();
    const { pond } = watch(0);
    run(river, pond, 120, () => (pond.level = Math.min(3, pond.level + pond.dt * 0.03)));
    expect(pond.level).toBeCloseTo(3, 1);
    for (const ray of river.rays) expect(depth(ray.x, ray.z, pond.level)).toBeGreaterThan(0.15);
    for (const school of river.schools) expect(depth(school.x, school.z, pond.level)).toBeGreaterThan(0.3);
    expect([...river.schools, ...river.rays, ...river.turtles].some((roamer) => roamer.stranded)).toBe(false);
  });

  it('moves smoothly: no fish jumps from place to place, and none spins on the spot', () => {
    const river = new River();
    const { pond } = watch(1);
    run(river, pond, 5);
    const fish = river.of('small');
    let last = fish.map((f) => ({ x: f.x, z: f.z, heading: f.heading }));
    run(river, pond, 20, () => {
      fish.forEach((f, i) => {
        expect(Math.hypot(f.x - last[i].x, f.z - last[i].z)).toBeLessThan(0.45);
        const turned = Math.abs(Math.atan2(Math.sin(f.heading - last[i].heading), Math.cos(f.heading - last[i].heading)));
        expect(turned).toBeLessThan(0.6);
      });
      last = fish.map((f) => ({ x: f.x, z: f.z, heading: f.heading }));
    });
  });

  it('is the same every time', () => {
    const [a, b] = [new River(), new River()];
    run(a, watch(1).pond, 20);
    run(b, watch(1).pond, 20);
    expect(a.of('small').map((f) => [f.x, f.z])).toEqual(b.of('small').map((f) => [f.x, f.z]));
  });
});

describe('how they behave', () => {
  it('scatters a school from a wader, and lets it close up again', () => {
    const river = new River();
    const { pond } = watch(1);
    run(river, pond, 8);
    const school = river.schools[0];
    const spread = () => Math.max(...school.swimmers.map((f) => Math.hypot(f.x - school.x, f.z - school.z)));
    const calm = spread();
    const wader = { x: school.x + 1, z: school.z };
    pond.threat = wader;
    run(river, pond, 0.4);
    expect(school.fright).toBeGreaterThan(0.5);
    run(river, pond, 2.5);
    expect(Math.hypot(school.x - wader.x, school.z - wader.z)).toBeGreaterThan(4.5);
    pond.threat = null;
    run(river, pond, 12);
    expect(school.fright).toBe(0);
    expect(spread()).toBeLessThan(calm + 2.5);
  });

  it('brings the small fish under a float, and leaves the big ones where they are', () => {
    const river = new River();
    const { pond } = watch(1);
    run(river, pond, 4);
    const school = river.schools[0];
    const float = { x: school.home.x + 3, z: school.home.z + 1 };
    pond.lure = float;
    run(river, pond, 14);
    expect(Math.hypot(school.x - float.x, school.z - float.z)).toBeLessThan(1.6);
    expect(Math.hypot(river.trios[0].x - float.x, river.trios[0].z - float.z)).toBeGreaterThan(0.2);
  });

  it('sends a fish clear of the water now and then, with a ring where it leaves and where it lands', () => {
    const river = new River();
    const seen = watch(1);
    let highest = -Infinity;
    run(river, seen.pond, 60, () => {
      for (const fish of river.of('small')) highest = Math.max(highest, fish.y - seen.pond.level);
    });
    expect(highest).toBeGreaterThan(0.15);
    expect(highest).toBeLessThan(0.5);
    expect(seen.rings.filter((ring) => ring.size < 0.6).length).toBeGreaterThanOrEqual(4);
  });

  it('brings each pirarucu up to breathe, back out of the water, and down again', () => {
    const river = new River();
    const seen = watch(2);
    const tops = river.pirarucu.map(() => -Infinity);
    run(river, seen.pond, 110, () => river.pirarucu.forEach((fish, i) => (tops[i] = Math.max(tops[i], fish.swimmer.y - seen.pond.level))));
    river.pirarucu.forEach((fish: Pirarucu, i) => {
      expect(fish.breaths, 'breaths').toBeGreaterThanOrEqual(1);
      expect(fish.breaths).toBeLessThanOrEqual(4);
      // The spine is at the surface, so the top of the back is out.
      expect(tops[i]).toBeGreaterThan(-0.08);
      expect(tops[i]).toBeLessThan(0.05);
      expect(fish.swimmer.size).toBeGreaterThan(1.6);
    });
    expect(seen.splashes).toBe(river.pirarucu.reduce((sum, fish) => sum + fish.breaths, 0));
    expect(seen.rings.some((ring) => ring.size > 2)).toBe(true);
  });

  it('puts a turtle under when someone comes near, and brings it up again later', () => {
    const river = new River();
    const { pond } = watch(1.5);
    run(river, pond, 3);
    const turtle = river.turtles[0];
    expect(turtle.under).toBe(0);
    pond.threat = { x: turtle.x + 5, z: turtle.z };
    run(river, pond, 1.5);
    expect(turtle.under).toBe(1);
    expect(turtle.swimmer.y).toBeLessThan(pond.level - 0.6);
    pond.threat = null;
    run(river, pond, 22);
    expect(turtle.under).toBe(0);
  });
});
