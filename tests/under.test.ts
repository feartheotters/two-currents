import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { placeAlong } from '../src/app/picking';
import { CAMERA, MOTOR } from '../src/data/rules';
import { stepMotor } from '../src/sim/controller';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { hasPath } from '../src/sim/mover';
import { padNear } from '../src/sim/pads';
import { deckAt, groundHeight } from '../src/sim/terrain';
import type { Body } from '../src/sim/types';
import { IDLE_INTENT, submitIntent, type World } from '../src/sim/world';
import { CameraRig } from '../src/view/cameraRig';
import { newWorld, run } from './helpers';

const TOP = 3.6;
/** The river at dawn, after each day's rise, and at its height. */
const LEVELS = [0, 1.1, 2.1, 3];
/** Under the shore end of the ramp there is no room for a head. */
const RAMP = 148.2;

const me = (world: World): Body => world.state.agents[world.state.playerChar as string].body;

function swimAt(world: World, x: number, z: number, level: number): Body {
  world.state.world.waterLevel = level;
  return Object.assign(me(world), { x, z, y: level - MOTOR.swimSubmerge, vx: 0, vy: 0, vz: 0, mode: 'swim', grounded: false });
}

const towards = (dirX: number, dirZ: number) => ({ dirX, dirZ, sprint: false, jump: false, jumpHeld: false, speed: MOTOR.runSpeed });

describe('under the pier and the stilt houses', () => {
  it('lets a swimmer go any way, whatever stands on the boards overhead', () => {
    const world = newWorld('yara');
    // The moored canoes are solid too, and are tried in solids.test.ts.
    world.state.canoes = {};
    const stuck: string[] = [];
    for (const level of LEVELS) {
      for (let x = -179; x <= -151; x += 2) {
        for (let z = 151; z <= 237; z += 2) {
          if (deckAt(x, z) === null || level - groundHeight(x, z) < 1) continue;
          for (let way = 0; way < 4; way += 1) {
            const [dx, dz] = [Math.round(Math.sin((way * Math.PI) / 2)), Math.round(Math.cos((way * Math.PI) / 2))];
            const body = swimAt(world, x, z, level);
            for (let t = 0; t < 2; t += 1 / 30) stepMotor(body, towards(dx, dz), world.env, 1 / 30);
            const went = (body.x - x) * dx + (body.z - z) * dz;
            const ramp = body.z < RAMP + 0.6 && body.z > RAMP;
            // Lily pads float there in plain sight, and are climbed onto.
            const pad = padNear(body.x, body.z, level, 0.8);
            if (went < 2 && body.mode === 'swim' && !ramp && !pad) stuck.push(`${x},${z} way ${way} at ${level}: ${body.x.toFixed(1)},${body.z.toFixed(1)}`);
          }
        }
      }
    }
    expect(stuck).toEqual([]);
  });

  it('keeps the walls, pots and rails solid for people on the boards', () => {
    const world = newWorld('yara');
    for (const collider of getLayout().colliders.all) {
      if (collider.kind !== 'circle' || collider.floor !== TOP) continue;
      expect(world.env.resolve(collider.x + 0.05, collider.z, MOTOR.radius, TOP).hit).toBe(collider.floatsAt === undefined || collider.floatsAt > world.env.waterLevel);
    }
    teleport(world.state, 'yara', { x: -165, z: 155 });
    for (let t = 0; t < 3; t += 1 / 30) stepMotor(me(world), towards(1, 0), world.env, 1 / 30);
    expect(me(world)).toMatchObject({ y: TOP, mode: 'foot' });
    expect(me(world).x).toBeLessThan(-163.4);
  });

  it('still has the whole ramp open to walkers, and stops a swimmer before their head is in it', () => {
    const world = newWorld('yara');
    teleport(world.state, 'yara', { x: -165, z: 137 });
    for (let t = 0; t < 6; t += 1 / 30) stepMotor(me(world), towards(0, 1), world.env, 1 / 30);
    expect(me(world).z).toBeGreaterThan(152);
    expect(me(world).y).toBeCloseTo(TOP, 2);
    const body = swimAt(world, -165, 156, 3);
    for (let t = 0; t < 8; t += 1 / 30) stepMotor(body, towards(0, -1), world.env, 1 / 30);
    expect(body.z).toBeGreaterThan(RAMP);
    for (let t = 0; t < 4; t += 1 / 30) stepMotor(body, towards(1, 0), world.env, 1 / 30);
    expect(body.x).toBeGreaterThan(-162);
  });

  it('finds the way by itself from under the boards to open water, and through to the other side', () => {
    for (const [from, to] of [[{ x: -156, z: 197 }, { x: -140, z: 197 }], [{ x: -174, z: 188 }, { x: -174, z: 197.5 }], [{ x: -185, z: 200 }, { x: -145, z: 200 }]]) {
      const world = newWorld('yara');
      const level = 1.1;
      const body = swimAt(world, from.x, from.z, level);
      submitIntent(world, { ...IDLE_INTENT, travel: to });
      run(world, 0.1);
      expect(world.travel).not.toBeNull();
      for (let t = 0; t < 40 && hasPath(world.state.agents.yara); t += 1) {
        run(world, 1);
        expect(body.y).toBeLessThan(TOP - 1);
      }
      expect(Math.hypot(body.x - to.x, body.z - to.z)).toBeLessThan(1);
    }
  });

  it('lets a canoe pass below the houses too', () => {
    const world = newWorld('yara');
    world.state.world.waterLevel = 0;
    const body = Object.assign(me(world), { x: -145, z: 197, y: 0, vx: 0, vy: 0, vz: 0, yaw: -Math.PI / 2, mode: 'canoe', canoeId: 'canoe_bluff' });
    for (let t = 0; t < 20; t += 1 / 30) stepMotor(body, towards(-1, 0), world.env, 1 / 30);
    expect(body.x).toBeLessThan(-175);
  });

  it('takes a tap from under the boards for the water there', () => {
    const level = 1.1;
    const eye = new THREE.Vector3(-165, level + 1.4, 205);
    const aimed = new THREE.Vector3(-165, level, 196);
    const ray = new THREE.Ray(eye, aimed.clone().sub(eye).normalize());
    const at = placeAlong(ray, { x: -165, y: level - MOTOR.swimSubmerge, z: 200 }, level);
    expect(Math.hypot(at.x - aimed.x, at.z - aimed.z)).toBeLessThan(1);
  });

  it('keeps the view back from the swimmer, over the water and below the boards', () => {
    for (const level of LEVELS) {
      for (const [x, z] of [[-156, 197], [-165, 200], [-174, 188], [-165, 232]]) {
        for (let way = 0; way < 8; way += 1) {
          const rig = new CameraRig(0.5);
          const follow = new THREE.Vector3(x, level - MOTOR.swimSubmerge, z);
          for (let t = 0; t < 2; t += 1 / 30) rig.update(1 / 30, follow, (way * Math.PI) / 4, CAMERA.pitch, CAMERA.distance, level);
          const eye = rig.camera.position;
          expect(Math.hypot(eye.x - x, eye.z - z), `${x},${z} way ${way} at ${level}`).toBeGreaterThan(3.5);
          expect(eye.y).toBeGreaterThan(level + 0.1);
          expect(eye.y).toBeLessThan(TOP - 0.3);
        }
      }
    }
  });

  it('brings the view down after someone who dives off the edge and swims back in beneath it', () => {
    const level = 1.1;
    const rig = new CameraRig(0.5);
    const edge = new THREE.Vector3(-165, TOP, 237.5);
    const look = (at: THREE.Vector3, seconds: number, course: 'air' | 'under' | null) => {
      for (let t = 0; t < seconds; t += 1 / 30) rig.update(1 / 30, at, 0, CAMERA.pitch, CAMERA.distance, level, course);
    };
    look(edge, 1, null);
    look(new THREE.Vector3(-165, level - MOTOR.swimSubmerge, 239.5), 0.5, 'air');
    look(new THREE.Vector3(-165, level - MOTOR.swimSubmerge, 236), 2, null);
    expect(rig.camera.position.y).toBeLessThan(TOP);
  });
});
