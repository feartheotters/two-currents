import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA } from '../src/data/rules';
import { CROWNS, PERCH, TRUNKS } from '../src/data/trunks';
import { perchesOf } from '../src/sim/boughs';
import { takeHold, trunkOf, trunksNear, type Trunk } from '../src/sim/climb';
import { getLayout } from '../src/sim/layout';
import { stepPerch, goToPerch, seatUnder } from '../src/sim/perching';
import { playerAgent } from '../src/sim/state';
import type { Body } from '../src/sim/types';
import { ClearView, clearest, hidden, veiled, woodRound } from '../src/view/clearView';
import { newWorld } from './helpers';

const KINDS = Object.keys(CROWNS) as Array<keyof typeof CROWNS>;
const NONE = { yaw: 0, pitch: 0, share: 1 };
const AWAY = CAMERA.distance + CAMERA.perch.away;

function seats(each: number): Body[] {
  return KINDS.flatMap((kind) => {
    const trees: Trunk[] = [];
    for (let i = 0; i < getLayout().trees.length && trees.length < each; i += 7) {
      const trunk = trunkOf(i);
      if (trunk?.form === TRUNKS[kind] && perchesOf(i).length > 0 && trunksNear(trunk.x, trunk.z, 3).length === 1) trees.push(trunk);
    }
    return trees.flatMap((trunk) => perchesOf(trunk.index).slice(0, 2).map((room) => {
      const { body } = playerAgent(newWorld('yara').state)!;
      Object.assign(body, { x: trunk.x + trunk.girth + 0.4, z: trunk.z, y: trunk.y });
      takeHold(body, trunk);
      goToPerch(body, room);
      Object.assign(body.climb!.perch!, { stage: 'sit', t: 0 });
      for (let i = 0; i < 60; i += 1) stepPerch(body, undefined, 1 / 60);
      return body;
    }));
  });
}

const cameraAt = (yaw: number, pitch: number, far: number): THREE.Vector3 => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch) * far, Math.sin(pitch) * far + CAMERA.height + CAMERA.perch.above, -Math.cos(yaw) * Math.cos(pitch) * far);

describe('the view of someone on a branch', () => {
  it('goes round the wood, whichever way they look', () => {
    const [before, after, turns, leaves, fewer]: number[][] = [[], [], [], [], []];
    for (const body of seats(5)) {
      const wood = woodRound(body);
      expect(wood.length).toBeGreaterThan(20);
      for (let yaw = 0; yaw < 6.2; yaw += 0.4) {
        const way = clearest(wood, body.yaw, yaw, CAMERA.pitch, AWAY, NONE);
        before.push(hidden(wood, cameraAt(yaw, CAMERA.pitch, AWAY), body.yaw));
        after.push(hidden(wood, cameraAt(yaw + way.yaw, CAMERA.pitch + way.pitch, AWAY * way.share), body.yaw));
        leaves.push(veiled(wood, cameraAt(yaw, CAMERA.pitch, AWAY)));
        fewer.push(veiled(wood, cameraAt(yaw + way.yaw, CAMERA.pitch + way.pitch, AWAY * way.share)));
        turns.push(Math.abs(way.yaw));
      }
    }
    const share = (list: number[], over: number): number => list.filter((one) => one > over).length / list.length;
    if (process.env.SHOW) console.log(before.length, 'hidden before', share(before, 0.5), share(before, 1.5), 'after', share(after, 0.5), share(after, 1.5), 'turn mean', turns.reduce((a, b) => a + b) / turns.length, 'over .8', share(turns, 0.8));
    const mean = (list: number[]): number => list.reduce((a, b) => a + b) / list.length;
    if (process.env.SHOW) console.log('leaves', mean(leaves), mean(fewer));
    expect(mean(fewer)).toBeLessThan(mean(leaves) * 0.7);
    expect(share(after, 1.5)).toBeLessThan(0.01);
    expect(share(after, 0.5)).toBeLessThan(0.06);
    expect(share(turns, 0.8)).toBeLessThan(0.08);
  });

  it('moves over smoothly, stays put while they look straight on, and comes back when they get down', () => {
    const [body] = seats(1);
    const view = new ClearView();
    const out = seatUnder(body)!.heading;
    let last = { ...view.shift };
    for (let i = 0; i < 180; i += 1) {
      const { yaw, pitch } = view.update(1 / 60, body, out, CAMERA.pitch, AWAY);
      expect(Math.abs(yaw - last.yaw)).toBeLessThan(0.13);
      if (i > 120) expect(Math.abs(yaw - last.yaw) + Math.abs(pitch - last.pitch)).toBeLessThan(0.002);
      last = { ...view.shift };
    }
    body.climb!.perch = null;
    for (let i = 0; i < 120; i += 1) view.update(1 / 60, body, out, CAMERA.pitch, AWAY);
    expect(Math.abs(view.shift.yaw)).toBeLessThan(0.001);
    expect(PERCH.settles).toBeGreaterThan(0);
  });
});
