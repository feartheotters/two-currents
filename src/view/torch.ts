/* ================================================================== */
/*  A torch in someone's hand: held up and a little ahead in the left, */
/*  lowered to what it lights, or stood in the ground while both hands */
/*  are busy. In a canoe it stands in the bow. The flame trails behind */
/*  as they go.                                                        */
/* ================================================================== */

import * as THREE from 'three';
import { HANDLING } from '../data/handling';
import { isTorchLit } from '../sim/blazes';
import { HULL } from '../sim/boating';
import { standingHeight } from '../sim/state';
import type { AgentState, GameState } from '../sim/types';
import type { Holder } from './hold';
import type { Materials } from './materials';
import { thingModel, TORCH_TOP } from './things';

/** One torch that burns, as it is drawn in this frame. */
export interface TorchFlame {
  id: string;
  /** Where the flame stands on the torch. */
  at: THREE.Vector3;
  /** Which way its tip is blown, in metres for each metre of its height. */
  lean: [number, number];
  /** How strongly it burns, 0 to 1. */
  share: number;
  seed: number;
}

/** From the left shoulder to the hand, and the way the torch points: left, up and front. */
const HELD = { hand: [0.09, -0.13, 0.41], stick: [0.2, 0.93, 0.34] } as const;
const RIDING = { hand: [0.2, 0.0, 0.33], stick: [0.25, 0.95, 0.2] } as const;
/** Seconds to raise it, and to catch or go out. */
const RAISES = 0.35;
const CATCHES = 0.5;
const UP = new THREE.Vector3(0, 1, 0);

export class TorchPose {
  private model: THREE.Group | null = null;
  private raised = 0;
  private share = 0;
  private readonly lean = new THREE.Vector2();
  private readonly was = new THREE.Vector3();

  constructor(private readonly scene: THREE.Object3D, private readonly root: THREE.Object3D, private readonly body: Holder, private readonly materials: Materials, private readonly id: string) {}

  /** Call last, when the rest of the body is where it will be drawn. `busy`: the hands are at something else. */
  update(state: GameState, { body, charId, task }: AgentState, size: number, busy: boolean, visible: boolean, dt: number): TorchFlame | null {
    const lit = charId !== null && isTorchLit(state, charId);
    const { using } = task;
    const mine = busy && using?.thing === 'torch';
    const since = mine && using ? (state.clock.seconds - using.at) / HANDLING[using.move].seconds : 1;
    // Worked over in both hands, it is the other one that is drawn, until it burns.
    const making = mine && using?.move === 'tend';
    // Held to a fire to light it, it does not burn before it has been there a moment. Held to dry leaves, it burns already.
    const catching = mine && (making || (using?.move === 'kindle' && this.share === 0 && since < HANDLING.kindle.placed));
    const wanted = lit && !catching ? 1 : 0;
    this.share = THREE.MathUtils.clamp(this.share + Math.sign(wanted - this.share) * Math.min(Math.abs(wanted - this.share), dt / CATCHES), 0, 1);
    const planted = (busy && !mine) || body.mode === 'canoe';
    this.raised = THREE.MathUtils.clamp(this.raised + (lit && !planted ? dt : -dt) / RAISES, 0, 1);
    if (!lit && this.share === 0) {
      this.drop();
      return null;
    }
    this.model ??= this.take();
    this.model.visible = visible && !making;

    const at = new THREE.Vector3();
    const stick = new THREE.Vector3();
    if (planted || !visible) this.stand(body, state.world.waterLevel, at, stick, visible);
    else this.inHand(body.mode === 'ride' ? RIDING : HELD, size, mine && using && !making ? new THREE.Vector3(using.x, using.y, using.z) : null, at, stick);
    this.model.position.copy(at);
    this.model.quaternion.setFromUnitVectors(UP, stick);
    this.model.scale.setScalar(size);

    const top = at.clone().addScaledVector(stick, TORCH_TOP * size);
    // Fire goes straight up in still air, and is left behind by whoever runs.
    if (dt > 0) {
      const gone = top.clone().sub(this.was).divideScalar(dt);
      const blown = gone.lengthSq() > 900 ? new THREE.Vector2() : new THREE.Vector2(-gone.x, -gone.z).multiplyScalar(0.3);
      if (blown.length() > 1.3) blown.setLength(1.3);
      this.lean.lerp(blown, 1 - Math.exp(-7 * dt));
      this.was.copy(top);
    }
    return { id: this.id, at: top, lean: [this.lean.x, this.lean.y], share: this.share, seed: this.id === 'yara' ? 0.23 : 0.67 };
  }

  private take(): THREE.Group {
    const model = thingModel('torch', this.materials) ?? new THREE.Group();
    this.scene.add(model);
    return model;
  }

  /** In the bow, or in the ground to the left of them. Out of sight, it is wherever they are. */
  private stand({ x, y, z, yaw, mode }: AgentState['body'], level: number, at: THREE.Vector3, stick: THREE.Vector3, visible: boolean): void {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    if (mode === 'canoe') {
      at.set(x + sin * HULL.half * 0.78, level + 0.42, z + cos * HULL.half * 0.78);
      stick.set(sin * 0.3, 1, cos * 0.3).normalize();
      return;
    }
    const [aside, ahead] = visible ? [0.55, 0.3] : [0.25, 0.35];
    at.set(x + cos * aside + sin * ahead, 0, z - sin * aside + cos * ahead);
    at.y = visible ? Math.max(standingHeight(at.x, at.z), y - 0.4) + 0.3 : y + 1.3;
    stick.set(cos * 0.08, 1, -sin * 0.08).normalize();
  }

  private inHand(way: typeof HELD | typeof RIDING, size: number, toward: THREE.Vector3 | null, at: THREE.Vector3, stick: THREE.Vector3): void {
    this.root.updateMatrixWorld(true);
    const { body } = this;
    at.copy(body.joint('upperarm_l')).add(body.direction(...(way.hand as unknown as [number, number, number])).multiplyScalar(size));
    stick.copy(body.direction(...(way.stick as unknown as [number, number, number])));
    // The hand itself has been taken down to the fire by handling.ts. Here it is only turned, so that the head of the torch is in it.
    if (toward) {
      const palm = body.partAt('hand_l');
      const near = THREE.MathUtils.clamp(1 - (palm.distanceTo(toward) - 0.4) / 0.5, 0, 1);
      at.lerp(palm, Math.min(1, near * 1.5));
      stick.lerp(toward.clone().sub(palm).normalize(), near).normalize();
    }
    const share = THREE.MathUtils.smoothstep(this.raised, 0, 1);
    body.grasp('l', at, stick, body.direction(-0.45, 0.15, 1), toward ? Math.max(share, 0.999) : share);
    at.copy(body.partAt('hand_l')).addScaledVector(body.palmOf('l'), 0.026 * size);
  }

  drop(): void {
    this.model?.removeFromParent();
    this.model = null;
    this.share = this.raised = 0;
  }
}
