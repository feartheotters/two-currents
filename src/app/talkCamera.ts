/* ================================================================== */
/*  The close-up while someone answers you. When the player greets,    */
/*  chats, asks or gives, the camera eases in on the person speaking   */
/*  and eases back when they finish. Walking off or looking around     */
/*  ends it at once. People who call out in passing do not trigger it. */
/* ================================================================== */

import * as THREE from 'three';
import { apart, gap } from '../data/planet';
import { CAMERA } from '../data/rules';
import { horizontalSpeed } from '../sim/controller';
import { getLayout } from '../sim/layout';
import { smoothstep } from '../sim/math';
import { playerAgent, standingHeight } from '../sim/state';
import type { AgentState, GameState } from '../sim/types';

interface Talk {
  speakerId: string;
  until: number;
  /** Which side of the player the camera stands on. */
  side: number;
  yaw: number;
  pitch: number;
}

const { talk: SHOT } = CAMERA;

/** The person answering the player right now, if the player started it. */
export function answering(state: GameState): AgentState | null {
  const player = playerAgent(state);
  const other = player?.task.targetId ? state.agents[player.task.targetId] : null;
  if (!player || !other?.speech || player.task.kind !== 'wait' || other.speech.until <= state.clock.seconds) return null;
  return apart(other.body, player.body) < SHOT.reach ? other : null;
}

export class TalkCamera {
  private talk: Talk | null = null;
  /** A line the player turned away from. It does not pull the camera in again. */
  private dismissed = -1;
  private amount = 0;
  /** The close-up has not been framed yet, so there is nothing to ease from. */
  private unframed = true;
  private readonly from = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  /** True while the close-up is showing at all. */
  get active(): boolean {
    return this.amount > 0.001;
  }

  /** Where the camera would stand, or null if a wall is there. */
  private place(head: THREE.Vector3, player: AgentState, side: number): THREE.Vector3 | null {
    const angle = Math.atan2(gap(player.body.x - head.x), gap(player.body.z - head.z)) + side * SHOT.angle;
    const at = new THREE.Vector3(head.x + Math.sin(angle) * SHOT.distance, head.y + SHOT.rise, head.z + Math.cos(angle) * SHOT.distance);
    const clear = getLayout().colliders.clearance(at.x, at.z) > 0.25 && at.y > standingHeight(at.x, at.z) + 0.4;
    return clear ? at : null;
  }

  private start(state: GameState, player: AgentState, camera: THREE.Camera, head: THREE.Vector3, yaw: number, pitch: number): void {
    const speaker = answering(state);
    if (!speaker?.speech || speaker.speech.until === this.dismissed) return;
    // Come in on the side the camera is already on, unless something is in the way.
    const toPlayer = new THREE.Vector3(gap(player.body.x - head.x), 0, gap(player.body.z - head.z));
    const toCamera = camera.position.clone().sub(head);
    const near = toPlayer.z * toCamera.x - toPlayer.x * toCamera.z >= 0 ? 1 : -1;
    const side = [near, -near].find((candidate) => this.place(head, player, candidate));
    if (!side) return;
    this.unframed = this.amount === 0;
    this.talk = { speakerId: speaker.id, until: speaker.speech.until, side, yaw, pitch };
  }

  /**
   * Call after the follow rig has placed the camera. Blends from there to the close-up.
   * `heldId` is someone waiting for the player to choose, who stays in the close-up when their line ends.
   * `headOf` gives a person's head in the world, so sitting and short people are framed right.
   */
  update(state: GameState, camera: THREE.PerspectiveCamera, headOf: (id: string) => THREE.Vector3 | null, yaw: number, pitch: number, dt: number, heldId: string | null = null): void {
    const player = playerAgent(state);
    const speaker = this.talk ? state.agents[this.talk.speakerId] : answering(state);
    const head = speaker ? headOf(speaker.id) : null;
    if (!this.talk && player && head) this.start(state, player, camera, head, yaw, pitch);
    if (this.talk) {
      const { until } = this.talk;
      const finished = state.clock.seconds >= until || speaker?.speech?.until !== until;
      const over = !speaker || !player || (finished && speaker.id !== heldId);
      const left = player !== null && horizontalSpeed(player.body) > 0.3;
      const turned = Math.abs(yaw - this.talk.yaw) + Math.abs(pitch - this.talk.pitch) > 0.12;
      const gone = speaker !== undefined && speaker !== null && horizontalSpeed(speaker.body) > 0.4;
      if (left || turned) this.dismissed = until;
      if (over || left || turned || gone) this.talk = null;
    }
    this.amount = THREE.MathUtils.clamp(this.amount + (this.talk ? dt / SHOT.easeIn : -dt / SHOT.easeOut), 0, 1);
    if (!this.active) return;
    if (this.talk && player && head) {
      const at = this.place(head, player, this.talk.side);
      if (at) {
        // Small head movements should not shake the picture.
        const settle = this.unframed ? 1 : 1 - Math.exp(-6 * dt);
        this.unframed = false;
        this.from.lerp(at, settle);
        this.look.lerp(new THREE.Vector3(head.x, head.y + SHOT.aim, head.z), settle);
      }
    }
    const t = smoothstep(0, 1, this.amount);
    camera.getWorldDirection(this.ahead).multiplyScalar(camera.position.distanceTo(this.look)).add(camera.position);
    camera.position.lerp(this.from, t);
    camera.lookAt(this.ahead.lerp(this.look, t));
    camera.updateMatrixWorld(true);
  }

  /** Drops the close-up at once, for scenes and new journeys. */
  stop(): void {
    this.talk = null;
    this.amount = 0;
  }
}
