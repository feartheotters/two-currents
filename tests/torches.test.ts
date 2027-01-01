import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BLAZE, TORCH } from '../src/data/fires';
import { affordancesFor, describeTarget, SELF, selfTarget } from '../src/sim/affordances';
import { blazeNow, creepsIn, creptTo, isBurning, isTorchLit, torchLeft } from '../src/sim/blazes';
import { teleport } from '../src/sim/debug';
import { findObject, getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { depthAt } from '../src/sim/water';
import { groundHeight } from '../src/sim/terrain';
import { blazeTrouble } from '../src/sim/torches';
import type { GameState, WorldEvent, WorldObject } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { survey } from '../src/audio/ear';
import type { Assets } from '../src/view/assets';
import { createSettlements } from '../src/view/buildings';
import { buildFires } from '../src/view/fires';
import { createMaterials } from '../src/view/materials';
import { act, newWorld, run } from './helpers';
import { blankSurfaces } from './viewHelpers';

const hearth = findObject('landing_hearth') as WorldObject;
const said = (events: WorldEvent[]): string[] => events.flatMap((event) => (event.proseId ? [event.proseId] : []));
const offered = (state: GameState): string[] => affordancesFor(state, state.agents.yara, selfTarget(state.agents.yara)).map(({ id }) => id);

/** Forest floor where a fire can be set, with room round it. */
function woods(state: GameState): { x: number; z: number } {
  for (let r = 0; r < 120; r += 3) {
    for (let a = 0; a < 6.2; a += 0.4) {
      const at = { x: -60 + Math.cos(a) * r, z: -120 + Math.sin(a) * r };
      const flat = [0, 1.57, 3.14, 4.71].every((b) => Math.abs(groundHeight(at.x + Math.cos(b) * 2, at.z + Math.sin(b) * 2) - groundHeight(at.x, at.z)) < 0.4);
      if (flat && !blazeTrouble(state, at) && getLayout().colliders.clearance(at.x, at.z) > 2.5) return at;
    }
  }
  throw new Error('no woods');
}

/** Yara in the forest at night, with her torch burning. */
function torchbearer(): World {
  const world = newWorld();
  world.state.clock.hours = 20;
  teleport(world.state, 'yara', woods(world.state));
  world.state.characters.yara.torch = { until: 30, left: 0 };
  return world;
}

/** Out in the river. */
const deep = [0, 40, 80, 120, 160, 200, 240].flatMap((x) => [0, 60, 120, 180].map((z) => ({ x, z }))).find(({ x, z }) => depthAt(x, z, 0) > 2.5) ?? { x: 0, z: 0 };

describe('a torch', () => {
  it('is lit at a fire or with the drill, and burns from dusk to dawn', () => {
    const world = newWorld();
    const { state } = world;
    teleport(state, 'yara', { x: hearth.standX, z: hearth.standZ });
    expect(said(act(world, 'landing_hearth', 'light_torch', undefined, 2))).toContain('toast_torch_lit');
    expect(isTorchLit(state, 'yara')).toBe(true);
    expect(torchLeft(state, 'yara')).toBeCloseTo(TORCH.hours, 0);

    const wild = torchbearer();
    wild.state.characters.yara.torch = { until: null, left: 5 };
    expect(offered(wild.state)).toContain('light_torch');
    expect(offered(wild.state)).not.toContain('set_blaze');
    expect(said(act(wild, SELF, 'light_torch', undefined, 1))).toContain('toast_torch_drilled');
    expect(torchLeft(wild.state, 'yara')).toBeCloseTo(5, 0);
  });

  it('keeps what is left when it is put out, and firewood makes a spent one new', () => {
    const world = torchbearer();
    const { state } = world;
    act(world, SELF, 'douse_torch', undefined, 0.5);
    const { left } = state.characters.yara.torch;
    expect(left).toBeGreaterThan(9.8);
    run(world, 5);
    expect(state.characters.yara.torch).toEqual({ until: null, left });

    state.characters.yara.torch.left = 0;
    state.characters.yara.inventory = [];
    expect(said(act(world, SELF, 'light_torch', undefined, 0.5))).toContain('toast_torch_spent');
    state.characters.yara.inventory = ['firewood'];
    expect(said(act(world, SELF, 'light_torch', undefined, 0.5))).toContain('toast_torch_new');
    expect(state.characters.yara.inventory).toEqual([]);
    expect(torchLeft(state, 'yara')).toBeGreaterThan(TORCH.hours - 0.2);
  });

  it('warns once when it is low, then burns out', () => {
    const world = torchbearer();
    world.state.characters.yara.torch.until = world.state.clock.hours + 0.2;
    const notes = said(run(world, 8));
    expect(notes.filter((note) => note === 'toast_torch_low')).toHaveLength(1);
    expect(notes).toContain('toast_torch_burnt');
    expect(world.state.characters.yara.torch).toEqual({ until: null, left: 0 });
  });

  it('goes out in the river, and for a weapon', () => {
    const wet = torchbearer();
    teleport(wet.state, 'yara', { x: deep.x, z: deep.z });
    expect(said(run(wet, 0.1))).toContain('toast_torch_wet');
    const armed = torchbearer();
    armed.state.combat.wielding.yara = 'spear';
    expect(said(run(armed, 0.1))).toContain('toast_torch_weapon');
    // Lighting it again puts the spear away.
    act(armed, SELF, 'light_torch', undefined, 0.5);
    expect(armed.state.combat.wielding.yara).toBeUndefined();
    expect(isTorchLit(armed.state, 'yara')).toBe(true);
  });

  it('cannot be drilled alight in the rain, but takes from a fire', () => {
    const world = torchbearer();
    const { state } = world;
    state.characters.yara.torch = { until: null, left: 5 };
    state.flags.rain_until = 90;
    expect(said(act(world, SELF, 'light_torch', undefined, 0.5))).toContain('toast_torch_rain');
    teleport(state, 'yara', { x: hearth.standX, z: hearth.standZ });
    expect(said(act(world, SELF, 'light_torch', undefined, 0.5))).toContain('toast_torch_lit');
  });
});

describe('a small fire in the forest', () => {
  it('is set with a torch, creeps outward and slows, and burns itself out', () => {
    const world = torchbearer();
    const { state } = world;
    expect(said(act(world, SELF, 'set_blaze', undefined, 1))).toContain('toast_blaze_set');
    const [id, blaze] = Object.entries(state.blazes)[0];
    expect(blaze.by).toBe('yara');
    const reach = [0.5, 1, 2, 3.2, 9].map((hours) => blazeNow(blaze, blaze.lit + hours).reach);
    expect(reach[0]).toBeGreaterThan(0.5);
    expect(reach[1] - reach[0]).toBeGreaterThan((reach[3] - reach[2]) / 2);
    expect(reach[4]).toBeCloseTo(BLAZE.reach);
    for (const metres of [0.4, 1.3, 2.2]) expect(creptTo(creepsIn(metres))).toBeCloseTo(metres);
    expect(isBurning(blaze, blaze.lit + 5)).toBe(true);
    expect(isBurning(blaze, blaze.lit + BLAZE.burns + 0.1)).toBe(false);
    // The burnt ground stays for a day, then the forest covers it and it is forgotten.
    expect(blazeNow(blaze, blaze.lit + 24).scar).toBeGreaterThan(0.5);
    state.clock.hours = blaze.lit + BLAZE.burns + BLAZE.scar + 1;
    run(world, 1);
    expect(state.blazes[id]).toBeUndefined();
  });

  it('changes nothing in the state as it burns, so co-op sends it once', () => {
    const world = torchbearer();
    act(world, SELF, 'set_blaze', undefined, 1);
    const before = JSON.stringify([world.state.blazes, world.state.characters.yara.torch]);
    run(world, 6);
    expect(JSON.stringify([world.state.blazes, world.state.characters.yara.torch])).toBe(before);
  });

  it('is refused near houses, in rain, on bare ground and next to another', () => {
    const { state } = newWorld();
    const at = woods(state);
    expect(blazeTrouble(state, at)).toBeNull();
    expect(blazeTrouble(state, { x: hearth.x, z: hearth.z })).not.toBeNull();
    const house = getLayout().buildings[0];
    expect(blazeTrouble(state, house)).toBe('toast_blaze_town');
    state.blazes.blaze_1 = { ...at, lit: 1, until: 8, by: 'yara' };
    expect(blazeTrouble(state, { x: at.x + 2, z: at.z })).toBe('toast_blaze_near');
    state.flags.rain_until = 90;
    expect(blazeTrouble(state, at)).toBe('toast_blaze_rain');
  });

  it('can be cooked at, fed, and put out by hand or by rain', () => {
    const world = torchbearer();
    const { state } = world;
    act(world, SELF, 'set_blaze', undefined, 3);
    const [id] = Object.keys(state.blazes);
    state.characters.yara.inventory = ['firewood', 'tucunare'];
    const target = describeTarget(state, id, standingHeight);
    if (!target) throw new Error('no fire');
    expect(affordancesFor(state, state.agents.yara, target).map((one) => one.id)).toEqual(expect.arrayContaining(['cook', 'feed_fire', 'stamp_out']));
    const { until } = state.blazes[id];
    act(world, id, 'feed_fire', undefined, 4);
    expect(state.blazes[id].until).toBeGreaterThan(until);
    act(world, id, 'stamp_out', undefined, 6);
    expect(isBurning(state.blazes[id], state.clock.hours)).toBe(false);

    const wet = torchbearer();
    act(wet, SELF, 'set_blaze', undefined, 1);
    wet.state.flags.rain_until = 90;
    expect(said(run(wet, 4))).toContain('toast_blaze_rained');
    expect(Object.values(wet.state.blazes).some((blaze) => isBurning(blaze, wet.state.clock.hours))).toBe(false);
  });

  it('burns bare feet that stand in it', () => {
    const world = torchbearer();
    const { state } = world;
    const { x, z } = state.agents.yara.body;
    state.blazes.blaze_1 = { x, z, lit: 19, until: 26, by: 'yara' };
    const { health } = state.characters.yara.stats;
    expect(said(run(world, 1.5))).toContain('toast_blaze_hot');
    expect(state.characters.yara.stats.health).toBeLessThan(health);
  });

  it('can be heard, and is kept in the save with the torch', () => {
    const world = torchbearer();
    act(world, SELF, 'set_blaze', undefined, 1);
    const { state } = world;
    const { x, z } = state.agents.yara.body;
    expect(survey(x, z, 0, () => false, Object.values(state.blazes)).fire).not.toBeNull();
    const loaded = deserialize(serialize(state));
    expect(loaded?.blazes).toEqual(state.blazes);
    expect(loaded?.characters.yara.torch).toEqual(state.characters.yara.torch);
    // A save from before there were torches.
    const old = JSON.parse(serialize(state));
    const inner = old.state ?? old;
    delete inner.blazes;
    for (const who of ['yara', 'kaue']) delete inner.characters[who].torch;
    const opened = deserialize(JSON.stringify(old));
    expect(opened?.blazes).toEqual({});
    expect(opened?.characters.yara.torch).toEqual({ until: null, left: TORCH.hours });
  });
});

describe('fire on the screen', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(hearth.x + 3, groundHeight(hearth.x, hearth.z) + 2, hearth.z + 3);

  /** Everything that is drawn and could be seen to move. Read from the meshes: what drew nothing once was updated every frame. */
  const moving = (scene: THREE.Object3D): string => {
    const seen: unknown[] = [];
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const material = part.material as THREE.Material;
      if (material instanceof THREE.ShaderMaterial && material.uniforms.time) seen.push(['time', material.uniforms.time.value]);
      if (material instanceof THREE.MeshStandardMaterial && material.emissive.r > 0.1 && material.emissiveIntensity > 0) seen.push(['coals', material.emissiveIntensity]);
    });
    return JSON.stringify(seen);
  };

  it('moves: flames, smoke, sparks and coals all change from frame to frame', () => {
    const scene = new THREE.Scene();
    const settlements = createSettlements(scene, blankSurfaces() as Assets);
    const { state } = newWorld();
    settlements.update(state, camera, 10);
    settlements.fires.update(state, camera, 0, 10, false);
    const first = JSON.parse(moving(scene)) as Array<[string, number]>;
    settlements.fires.update(state, camera, 0, 10.4, false);
    const second = JSON.parse(moving(scene)) as Array<[string, number]>;
    expect(first.filter(([kind]) => kind === 'time').length).toBeGreaterThanOrEqual(3);
    expect(first.filter(([kind]) => kind === 'coals').length).toBeGreaterThanOrEqual(1);
    first.forEach(([, value], i) => expect(second[i][1]).not.toBe(value));
  });

  it('lights the way with a torch at night, and a fire in the forest burns and blackens the ground', () => {
    const scene = new THREE.Scene();
    const fires = buildFires(scene, createMaterials(blankSurfaces() as Assets), { register: () => undefined } as never, new THREE.Texture());
    const { state } = newWorld();
    const { x, z } = woods(state);
    const y = groundHeight(x, z);
    camera.position.set(x, y + 2, z + 4);
    const torch = { id: 'yara', at: new THREE.Vector3(x, y + 1.9, z), lean: [0, 0] as [number, number], share: 1, seed: 0.2 };
    for (let t = 0; t < 10; t += 1) fires.update(state, camera, 0, 50 + t * 0.1, false, [torch]);
    expect(Math.max(...fires.lights.map(({ intensity }) => intensity))).toBeGreaterThan(5);
    for (let t = 0; t < 10; t += 1) fires.update(state, camera, 0, 52 + t * 0.1, false, []);
    expect(Math.max(...fires.lights.map(({ intensity }) => intensity))).toBe(0);

    const before = scene.children.length;
    state.blazes.blaze_1 = { x, z, lit: state.clock.hours - 1, until: state.clock.hours + 6, by: 'yara' };
    fires.update(state, camera, 0, 54, false);
    expect(scene.children.length).toBe(before + 1);
    delete state.blazes.blaze_1;
    fires.update(state, camera, 0, 54.1, false);
    expect(scene.children.length).toBe(before);
  });
});
