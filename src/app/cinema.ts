/* ================================================================== */
/*  Scene camera. Turns a scene's camera beat (target, framing,        */
/*  duration) into a camera pose over the live world, and eases from   */
/*  wherever the camera was. Also flies the camera behind the menu.    */
/* ================================================================== */

import * as THREE from 'three';
import { BLUFF, ISLAND, PORT, ROUTES } from '../data/places';
import { findPlace } from '../sim/debug';
import { clamp, smoothstep } from '../sim/math';
import type { CameraBeat, Framing } from '../sim/scenes';
import { companionAgent, playerAgent, standingHeight } from '../sim/state';
import type { GameState } from '../sim/types';
import type { CameraRig } from '../view/cameraRig';

interface Shot {
  /** Camera distance from the subject, metres. */
  distance: number;
  /** Camera height above the subject's feet. */
  height: number;
  /** Height of the point looked at. */
  aim: number;
  /** Radians per second of drift around the subject. */
  drift: number;
}

const SHOTS: Record<Framing, Shot> = {
  close: { distance: 2.5, height: 1.55, aim: 1.42, drift: 0.02 },
  medium: { distance: 5.5, height: 2.1, aim: 1.2, drift: 0.03 },
  over_shoulder: { distance: 2.6, height: 1.95, aim: 1.3, drift: 0 },
  wide: { distance: 34, height: 11, aim: 2, drift: 0.035 },
  orbit: { distance: 40, height: 15, aim: 5, drift: 0.07 },
  high: { distance: 62, height: 48, aim: 0, drift: 0.02 },
};

const PLACES: Record<string, { x: number; z: number }> = {
  bluff: BLUFF,
  port: { x: PORT.x, z: PORT.z + 22 },
  pier: { x: PORT.pierX, z: 192 },
  island: ISLAND,
  causeway: ROUTES.causeway[Math.floor(ROUTES.causeway.length / 2)],
  river: ROUTES.river_run[Math.floor(ROUTES.river_run.length / 2)],
};

interface Subject {
  x: number;
  y: number;
  z: number;
  /** Facing, when the subject is a person. */
  yaw: number | null;
}

function subjectOf(state: GameState, target: string): Subject {
  const agent = target === 'player' ? playerAgent(state) : target === 'companion' ? companionAgent(state) : state.agents[target];
  if (agent) return { x: agent.body.x, y: agent.body.y, z: agent.body.z, yaw: agent.body.yaw };
  const spot = PLACES[target] ?? findPlace(state, target) ?? BLUFF;
  return { x: spot.x, y: Math.max(standingHeight(spot.x, spot.z), state.world.waterLevel), z: spot.z, yaw: null };
}

export class Cinema {
  private readonly fromPosition = new THREE.Vector3();
  private readonly fromLook = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private beat: CameraBeat | null = null;
  private elapsed = 0;
  private angle = 0;

  constructor(private readonly rig: CameraRig) {}

  /** Starts easing toward a new beat from wherever the camera is now. `snap` skips the ease. */
  cut(beat: CameraBeat, snap = false): void {
    this.fromPosition.copy(this.rig.camera.position);
    this.fromLook.copy(this.rig.focus);
    this.beat = beat;
    this.elapsed = snap ? beat.duration : 0;
    this.angle = Math.atan2(this.fromPosition.x - this.fromLook.x, this.fromPosition.z - this.fromLook.z);
  }

  get current(): CameraBeat | null {
    return this.beat;
  }

  /** True once the camera has settled on the current beat. */
  get settled(): boolean {
    return !this.beat || this.elapsed >= this.beat.duration;
  }

  update(state: GameState, dt: number): void {
    if (!this.beat) return;
    this.elapsed += dt;
    const shot = SHOTS[this.beat.framing];
    const subject = subjectOf(state, this.beat.target);
    this.angle += shot.drift * dt;
    let angle = this.angle;
    // People are framed from the front, or from behind for over-the-shoulder.
    if (subject.yaw !== null && shot.distance < 10) angle = subject.yaw + (this.beat.framing === 'over_shoulder' ? Math.PI + 0.45 : 0.35);
    this.position.set(subject.x + Math.sin(angle) * shot.distance, subject.y + shot.height, subject.z + Math.cos(angle) * shot.distance);
    const floor = Math.max(standingHeight(this.position.x, this.position.z), state.world.waterLevel) + 0.9;
    this.position.y = Math.max(this.position.y, floor);
    this.look.set(subject.x, subject.y + shot.aim, subject.z);
    const t = smoothstep(0, 1, clamp(this.elapsed / Math.max(0.01, this.beat.duration), 0, 1));
    this.rig.place(this.fromPosition.clone().lerp(this.position, t), this.fromLook.clone().lerp(this.look, t));
  }

  stop(): void {
    this.beat = null;
  }
}

/** The slow tour the camera flies behind the menu. */
export const MENU_TOUR: readonly CameraBeat[] = [
  { target: 'bluff', framing: 'orbit', duration: 5 },
  { target: 'pier', framing: 'orbit', duration: 6 },
  { target: 'island', framing: 'orbit', duration: 6 },
  { target: 'causeway', framing: 'wide', duration: 6 },
];
export const MENU_SHOT_SECONDS = 22;
