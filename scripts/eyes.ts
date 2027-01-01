/* ================================================================== */
/*  Looks at one person's eyes from close by, with the lids and the    */
/*  gaze set by hand. Run `npm run dev`, open /scripts/eyes.html, and   */
/*  call `look({ ... })` from the console or from Playwright.          */
/* ================================================================== */

import * as THREE from 'three';
import { createInitialState, idleTask, standingHeight, startGame } from '../src/sim/state';
import { createView } from '../src/view/engine';

interface Look {
  who?: string;
  hour?: number;
  level?: 'low' | 'high';
  /** Where the camera stands around the face, in degrees from straight ahead, and how far off in metres. */
  around?: number;
  above?: number;
  away?: number;
  lens?: number;
  /** Lids, mouth and gaze to hold. What is left out moves by itself. */
  face?: Record<string, number>;
  gaze?: Record<string, number>;
  pupil?: number;
  /** Metres to shift the camera to its right, to look at one eye. */
  eye?: number;
  /** Seconds to let pass first, and how long a frame is. */
  wait?: number;
  frame?: number;
}

const AT = { x: -165.2, z: 170.2, yaw: -0.65 };
const canvas = document.getElementById('still') as HTMLCanvasElement;
const view = await createView(canvas, () => 'high');
const state = startGame(createInitialState(7), 'yara', 7);
state.world.waterLevel = 2.6;
let time = 0;
let held: Look = {};
const patched = new WeakSet<object>();

function look(next: Look): void {
  const { who = 'yara', hour = 16.4, level = 'high', around = 0, above = 0, away = 0.6, lens = 14, wait = 0.1, frame = 0.05 } = (held = next);
  if (view.quality !== level) view.setQuality(level);
  state.clock.hours = 24 + hour;
  for (const agent of Object.values(state.agents)) Object.assign(agent.body, { x: 400, z: 400 });
  Object.assign(state.agents[who].body, { ...AT, y: standingHeight(AT.x, AT.z), mode: 'foot', grounded: true, canoeId: null });
  Object.assign(state.agents[who], { anim: 'idle', speech: null, task: idleTask(AT.x, AT.z) });
  const { camera } = view.rig;
  view.resize();
  const place = (): void => {
    const body = view.characters.get(who);
    if (!body) return;
    const face = body.face.clone();
    const turn = AT.yaw + THREE.MathUtils.degToRad(around);
    camera.fov = lens;
    camera.updateProjectionMatrix();
    camera.position.set(face.x + Math.sin(turn) * away, face.y + above, face.z + Math.cos(turn) * away);
    camera.lookAt(face);
    if (held.eye) camera.translateX(held.eye);
    camera.updateMatrixWorld();
    view.rig.focus.copy(face);
  };
  if (!view.characters.get(who)) {
    camera.position.set(AT.x - 1, state.agents[who].body.y + 1.5, AT.z + 1);
    camera.lookAt(AT.x, state.agents[who].body.y + 1.5, AT.z);
    view.render(state, 0.1, (time += 0.1));
  }
  const body = view.characters.get(who);
  if (body && !patched.has(body)) {
    patched.add(body);
    const { express, gaze } = body;
    body.express = (now) => express({ ...now, ...held.face });
    body.gaze = (now, pupil) => gaze({ ...now, ...held.gaze }, held.pupil ?? pupil);
  }
  place();
  view.cut();
  // Settling frames are drawn small, which is quick.
  view.setSharpness(0.1);
  for (let t = 0; t < wait; t += frame) {
    state.clock.seconds += frame;
    view.render(state, frame, (time += frame));
    place();
  }
  view.setSharpness(1);
  place();
  view.render(state, 0.001, time);
}

/** One more frame of the same view, for filming. */
function step(next: Pick<Look, 'face' | 'gaze' | 'pupil'>, dt = 1 / 30): void {
  Object.assign(held, next);
  state.clock.seconds += dt;
  view.render(state, dt, (time += dt));
}

Object.assign(window, { look, step, view, state });
document.title = 'ready';
