/* ================================================================== */
/*  A flight that is the same every time, to find what pops and what   */
/*  flickers. Run `npm run dev`, then open                             */
/*  /scripts/flight.html?path=eagle&level=low in a small window.       */
/*  The title says `ready` when it is done, the numbers are in         */
/*  `window.report`, and pictures of the worst jumps in `worst`. With  */
/*  &film=1 it waits, and `window.frame(k)` draws one frame of a film  */
/*  of the flight. See PERF.md.                                        */
/* ================================================================== */

import * as THREE from 'three';
import { createInitialState, standingHeight, startGame } from '../src/sim/state';
import { createView, type View } from '../src/view/engine';
import { Forest } from '../src/view/forest';
import { LandWindow } from '../src/view/landWindow';
import { Litter } from '../src/view/litter';
import { ScannedFloor } from '../src/view/scans';
import { Undergrowth } from '../src/view/undergrowth';
import { Vines } from '../src/view/vines';

interface Path {
  hour: number;
  /** Where it starts, and which way it goes, in degrees: 0 is north, 90 is east. */
  from: [x: number, z: number];
  heading: number;
  /** Metres above the ground or the river. */
  up: number;
  /** How far down the camera looks, in degrees. */
  down: number;
  /** Metres a second. */
  speed: number;
}

const PATHS: Record<string, Path> = {
  eagle: { hour: 9.5, from: [-60, 120], heading: 26, up: 40, down: 14, speed: 22 },
  low: { hour: 15, from: [60, 40], heading: 320, up: 16, down: 8, speed: 16 },
  town: { hour: 10, from: [-150, -60], heading: 0, up: 14, down: 9, speed: 16 },
  river: { hour: 16, from: [-175, 215], heading: 20, up: 14, down: 10, speed: 16 },
  walk: { hour: 10, from: [-60, -20], heading: 0, up: 1.7, down: 2, speed: 5 },
  scans: { hour: 10, from: [-34, -149], heading: 104, up: 1.7, down: 4, speed: 5 },
};

/** Metres from one look to the next. Lists of what to draw are made anew at least this often (forest.ts). */
const STEP = 1.25;
/** Dots along each side of the blocks that pictures are compared by. Smaller than that, a change is not seen as a pop. */
const BLOCK = 8;
/** How much the mean brightness of a block has to jump, out of 255, to count. */
const SEEN = 5;

/** What can change by itself while the camera stands still, in the order it is let go. */
const held: Record<string, boolean> = {};
function hold(name: string, owner: object, method: string): void {
  const own = owner as Record<string, (...rest: unknown[]) => unknown>;
  const real = own[method];
  own[method] = function (this: unknown, ...rest: unknown[]) {
    return held[name] ? undefined : real.apply(this, rest);
  };
}
const PARTS = ['trees', 'ground', 'plants', 'land', 'houses'] as const;

async function fly(path: Path, level: 'low' | 'high', steps: number, film: boolean): Promise<void> {
  const canvas = document.getElementById('flight') as HTMLCanvasElement;
  const view: View = await createView(canvas, () => level);
  hold('trees', Forest.prototype, 'update');
  hold('ground', view.terrain, 'update');
  hold('plants', Undergrowth.prototype, 'update');
  hold('plants', Litter.prototype, 'update');
  hold('plants', Vines.prototype, 'update');
  hold('plants', ScannedFloor.prototype, 'update');
  hold('land', LandWindow.prototype, 'update');
  hold('houses', view.settlements, 'update');
  const houses: THREE.LOD[] = [];
  view.scene.traverse((node) => {
    if (node instanceof THREE.LOD) houses.push(node);
  });

  const state = startGame(createInitialState(7), 'yara', 7);
  state.clock.hours = 24 + path.hour;
  state.world.waterLevel = 2.6;
  for (const agent of Object.values(state.agents)) Object.assign(agent.body, { x: 400, z: 400 });
  const { camera, focus } = view.rig;
  const way = THREE.MathUtils.degToRad(path.heading);
  const ahead = new THREE.Vector3(Math.sin(way), -Math.tan(THREE.MathUtils.degToRad(path.down)), -Math.cos(way));
  let level0 = Number.NaN;
  const goTo = (along: number): void => {
    const [x, z] = [path.from[0] + ahead.x * along, path.from[1] + ahead.z * along];
    // Hills and hollows are smoothed out, as a bird or a walker would.
    const ground = [-12, -6, 0, 6, 12].reduce((sum, off) => sum + Math.max(standingHeight(x + ahead.x * off, z + ahead.z * off), 2.6), 0) / 5;
    if (Number.isNaN(level0)) level0 = ground;
    camera.position.set(x, (path.up > 10 ? level0 : ground) + path.up, z);
    camera.lookAt(camera.position.clone().add(ahead));
    camera.updateMatrixWorld();
    focus.copy(camera.position);
  };

  const { renderer } = view;
  const draw = renderer.render;
  /** Lets everything that is not held catch up, without drawing. */
  const settle = (frames: number): void => {
    renderer.render = () => undefined;
    for (let k = 0; k < frames || (!view.flora.forest.ready && !held.trees && k < 2000); k += 1) view.render(state, 0, 50);
    renderer.render = draw;
  };
  const gl = renderer.getContext();
  view.resize();
  const [wide, high] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const raw = new Uint8Array(wide * high * 4);
  const look = (): Float32Array => {
    for (const house of houses) house.autoUpdate = !held.houses;
    view.render(state, 0, 50);
    gl.readPixels(0, 0, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    return Float32Array.from({ length: wide * high }, (_, i) => raw[i * 4] * 0.3 + raw[i * 4 + 1] * 0.59 + raw[i * 4 + 2] * 0.11);
  };
  const letGo = (...names: string[]): void => PARTS.forEach((part) => (held[part] = !names.includes(part)));
  /** Blocks whose mean brightness jumps, and the largest jump. */
  const jumps = (a: Float32Array, b: Float32Array): { blocks: number; most: number } => {
    let [blocks, most] = [0, 0];
    for (let y = 0; y + BLOCK <= high; y += BLOCK) {
      for (let x = 0; x + BLOCK <= wide; x += BLOCK) {
        let sum = 0;
        for (let j = 0; j < BLOCK; j += 1) for (let i = 0; i < BLOCK; i += 1) sum += b[(y + j) * wide + x + i] - a[(y + j) * wide + x + i];
        const jump = Math.abs(sum) / BLOCK ** 2;
        if (jump > SEEN) blocks += 1;
        most = Math.max(most, jump);
      }
    }
    return { blocks, most };
  };

  goTo(0);
  view.cut();
  letGo(...PARTS);
  view.render(state, 0.1, 50);
  settle(60);
  if (film) {
    Object.assign(window, {
      frame: (k: number, rate = 24) => {
        goTo((k / rate) * path.speed);
        settle(3);
        view.render(state, 1 / rate, 50 + k / rate);
      },
    });
    document.title = 'ready';
    return;
  }

  /** What the last look saw, as a picture. */
  const kept = (): string => {
    const sheet = new OffscreenCanvas(wide, high);
    const picture = new ImageData(wide, high);
    for (let y = 0; y < high; y += 1) picture.data.set(raw.subarray((high - 1 - y) * wide * 4, (high - y) * wide * 4), y * wide * 4);
    for (let i = 3; i < picture.data.length; i += 4) picture.data[i] = 255;
    (sheet.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(picture, 0, 0);
    const plain = document.createElement('canvas');
    [plain.width, plain.height] = [wide, high];
    plain.getContext('2d')?.drawImage(sheet, 0, 0);
    return plain.toDataURL();
  };
  /** The worst jump of each part, before and after. Under `flicker`, the last look and a map of where it flickers. */
  const worst: Record<string, [string, string]> = {};
  const pops = Object.fromEntries(PARTS.map((part) => [part, { blocks: 0, most: 0, worst: 0 }]));
  // The first few pictures still differ: some numbers reach the shaders a frame late.
  for (let k = 0; k < 3; k += 1) look();
  for (let k = 1; k <= steps; k += 1) {
    goTo(k * STEP);
    letGo();
    let before = look();
    let earlier = kept();
    PARTS.forEach((part, i) => {
      letGo(...PARTS.slice(0, i + 1));
      settle(8);
      const after = look();
      const now = kept();
      const { blocks, most } = jumps(before, after);
      pops[part].blocks += blocks / steps;
      if (most > pops[part].most) {
        Object.assign(pops[part], { most, worst: k });
        worst[part] = [earlier, now];
      }
      [before, earlier] = [after, now];
    });
  }

  // Three looks a finger's breadth apart. What is drawn smoothly lies half way between its neighbours. What flickers does not.
  let flicker = 0;
  letGo();
  const shots = [0, 1, 2].map((n) => {
    goTo(steps * STEP + n * 0.02);
    return look();
  });
  const last = kept();
  for (let i = 0; i < wide * high; i += 1) {
    const off = Math.abs(shots[1][i] - (shots[0][i] + shots[2][i]) / 2);
    flicker += off / (wide * high);
    raw.fill(Math.min(255, off * 8), i * 4, i * 4 + 3);
  }
  worst.flicker = [last, kept()];
  const round = (value: number) => Number(value.toFixed(2));
  Object.assign(window, { worst, report: { flicker: round(flicker), pops: Object.fromEntries(Object.entries(pops).map(([part, { blocks, most, worst }]) => [part, [round(blocks), round(most), worst]])), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles } });
  document.title = 'ready';
}

const asked = new URLSearchParams(location.search);
const path = PATHS[asked.get('path') ?? 'eagle'];
fly(path, asked.get('level') === 'high' ? 'high' : 'low', Number(asked.get('steps') ?? 24), asked.has('film')).catch((error) => {
  document.title = `failed: ${String(error)}`;
});
