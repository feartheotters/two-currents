/* ================================================================== */
/*  Keeps one character model in step with every agent in the sim:     */
/*  position, facing, animation state and appearance. Models far from  */
/*  the camera or outside its view are hidden and animate less often.  */
/* ================================================================== */

import * as THREE from 'three';
import { appearanceKey } from '../sim/appearance';
import { horizontalSpeed } from '../sim/controller';
import { angleDelta } from '../sim/math';
import { bodyFor, type BodyId, type BodyMetrics } from '../data/bodies';
import type { AgentState, GameState } from '../sim/types';
import { createCharacter, type Character } from './character';

interface Avatar {
  character: Character;
  look: string;
  yaw: number;
  sinceUpdate: number;
  near: boolean;
}

const SEATED_DROP: Partial<Record<AgentState['anim'], number>> = { paddle: 0.2 };
const FAR = 70;
/** Realistic bodies swap to their crowd version past this, and back a little nearer, so nobody flickers at the edge. */
const CROWD_FROM = 16;
const CROWD_UNTIL = 14;

export class CharacterLayer {
  private readonly avatars = new Map<string, Avatar>();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  /** How many character models were drawn last frame. */
  visibleCount = 0;

  private readonly metrics = new Map<BodyId, BodyMetrics>();
  private realistic = true;

  constructor(private readonly scene: THREE.Scene) {}

  /** Tries out proportions on everyone with this body. Null goes back to data/bodies.ts. Not saved. */
  setMetrics(body: BodyId, metrics: BodyMetrics | null): void {
    if (metrics) this.metrics.set(body, metrics);
    else this.metrics.delete(body);
    for (const [id, avatar] of this.avatars) if (avatar.character.body === body) this.remove(id);
  }

  get isRealistic(): boolean {
    return this.realistic;
  }

  /** Off: everyone is a mannequin again. For comparing the two in the same place. Not saved. */
  setRealistic(on: boolean): void {
    this.realistic = on;
    for (const id of [...this.avatars.keys()]) this.remove(id);
  }

  get(agentId: string): Character | undefined {
    return this.avatars.get(agentId)?.character;
  }

  private ensure(agent: AgentState): Avatar {
    let avatar = this.avatars.get(agent.id);
    if (!avatar) {
      const body = this.realistic ? bodyFor(agent.id, agent.variant) : agent.variant;
      const character = createCharacter(agent.variant, { id: agent.id, appearance: agent.appearance, body, metrics: this.metrics.get(body) });
      this.scene.add(character.root);
      avatar = { character, look: appearanceKey(agent.appearance), yaw: agent.body.yaw, sinceUpdate: 0, near: true };
      this.avatars.set(agent.id, avatar);
    }
    return avatar;
  }

  private remove(agentId: string): void {
    this.avatars.get(agentId)?.character.dispose();
    this.avatars.delete(agentId);
  }

  update(state: GameState, camera: THREE.Camera, dt: number): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.visibleCount = 0;
    for (const id of this.avatars.keys()) if (!state.agents[id]) this.remove(id);

    for (const agent of Object.values(state.agents)) {
      const avatar = this.ensure(agent);
      const { character } = avatar;
      const look = appearanceKey(agent.appearance);
      if (look !== avatar.look) {
        character.applyAppearance(agent.appearance);
        avatar.look = look;
      }
      const body = agent.body;
      avatar.yaw += angleDelta(avatar.yaw, body.yaw) * (1 - Math.exp(-14 * dt));
      character.root.position.set(body.x, body.y - (SEATED_DROP[agent.anim] ?? 0), body.z);
      character.root.rotation.y = avatar.yaw;
      character.setAnim(agent.anim, horizontalSpeed(body));

      this.sphere.center.set(body.x, body.y + 0.9, body.z);
      const distance = camera.position.distanceTo(this.sphere.center);
      const visible = distance < 190 && this.frustum.intersectsSphere(this.sphere);
      character.root.visible = visible;
      const near = distance < (avatar.near ? CROWD_FROM : CROWD_UNTIL);
      if (near !== avatar.near) {
        avatar.near = near;
        character.setNear(near);
      }
      avatar.sinceUpdate += dt;
      const due = visible ? (distance > FAR ? avatar.sinceUpdate > 0.1 : true) : avatar.sinceUpdate > 0.5;
      if (due) {
        character.update(avatar.sinceUpdate);
        avatar.sinceUpdate = 0;
      }
      if (visible) this.visibleCount += 1;
    }
  }
}
