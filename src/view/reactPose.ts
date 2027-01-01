/* ================================================================== */
/*  What a reaction looks like on a body: the head coming round to     */
/*  see, a hand to the mouth or the brow, palms up, a laugh that       */
/*  shakes the shoulders. Worked out on top of the animation, so legs  */
/*  go on walking underneath. What each reaction is made of is in      */
/*  data/reactions.ts, and who does what is in sim/reactions.ts.       */
/* ================================================================== */

import * as THREE from 'three';
import { RESPONSES, type FaceKey, type Gesture, type ResponseId } from '../data/reactions';
import { inFight } from '../sim/fighters';
import { angleDelta, clamp } from '../sim/math';
import { heldBy } from '../sim/snakes';
import type { AgentState, GameState, Reacting } from '../sim/types';
import type { Expression } from './faceMotion';
import type { Holder } from './hold';

/** How far a head turns on a still body, and how far up or down it tips, in radians. */
const TURN = 1.2;
const TIP = 0.75;
/** Further round than this, nobody tries. */
const BEHIND = 2.3;
/** Farther off than this, only the head turns. */
const GESTURES_WITHIN = 40;
/** How quickly the head comes round, and the arms come up, per second. */
const HEAD_RATE = 6;
const ARM_RATE = 8;

/** On top of what the face is doing. A blink below 0 is eyes held wide, and a smile below 0 is a mouth turned down. */
const FACES: Record<FaceKey, Expression> = {
  plain: { blink: 0, open: 0, round: 0, smile: 0 },
  smile: { blink: 0.08, open: 0, round: 0, smile: 0.7 },
  laugh: { blink: 0.4, open: 0.5, round: 0, smile: 1 },
  gasp: { blink: -0.3, open: 0.5, round: 0.45, smile: 0 },
  afraid: { blink: -0.25, open: 0.22, round: 0.1, smile: -0.35 },
  stern: { blink: 0.16, open: 0, round: 0, smile: -0.5 },
  sad: { blink: 0.08, open: 0.06, round: 0, smile: -0.4 },
};
const SHAPES = ['blink', 'open', 'round', 'smile'] as const;

/** Breaths of a laugh in a second, to go with the sound of it. */
const HA = 4.9;

const ease = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));

/** `tall`: arms up and out, to look too big to eat. `bound`: pushing at the coils of a snake. */
type Shown = Gesture | 'tall' | 'bound';

export class ReactPose {
  private yaw = 0;
  private pitch = 0;
  private gesture: Shown = 'none';
  private share = 0;
  private readonly mood: Expression = { ...FACES.plain };

  constructor(private readonly root: THREE.Object3D, private readonly poser: Holder) {}

  /** Call each time the body has been animated, before the face. */
  update(state: GameState, agent: AgentState, distance: number, dt: number): void {
    const reaction = state.reactions[agent.id];
    const now = reaction && state.clock.seconds >= reaction.at && !inFight(state, agent.id) && !state.combat.moves[agent.id] ? reaction : null;
    const def = now ? RESPONSES[now.response as ResponseId] : null;
    const { yaw, pitch } = now ? this.toward(state, agent, now) : { yaw: 0, pitch: 0 };
    this.yaw = ease(this.yaw, yaw, HEAD_RATE, dt);
    this.pitch = ease(this.pitch, pitch, HEAD_RATE, dt);
    const face = FACES[def?.face ?? 'plain'];
    const quick = def ? 10 : 3;
    for (const shape of SHAPES) this.mood[shape] = ease(this.mood[shape], face[shape], quick, dt);

    const wanted: Shown = heldBy(state, agent.id) ? 'bound' : agent.task.tall ? 'tall' : now && distance < GESTURES_WITHIN ? this.wanted(agent, now) : 'none';
    // One gesture goes down before another comes up.
    if (wanted !== this.gesture && this.share < 0.05) this.gesture = wanted;
    this.share = ease(this.share, wanted === this.gesture && wanted !== 'none' ? 1 : 0, ARM_RATE, dt);
    const looking = Math.abs(this.yaw) + Math.abs(this.pitch) > 0.01;
    if (!looking && this.share < 0.01) return;
    this.root.updateMatrixWorld(true);
    if (looking) this.look();
    if (this.share >= 0.01 && this.gesture !== 'none') this.gesticulate(this.gesture, agent, state.clock.seconds, now ? state.clock.seconds - now.at : 9);
  }

  /** The face, with the mood of the moment on it. */
  express(face: Expression): Expression {
    const { blink, open, round, smile } = this.mood;
    if (Math.abs(blink) + open + round + Math.abs(smile) < 0.01) return face;
    // Whatever is being said still moves the mouth, and a real blink still shuts the eye.
    return { blink: face.blink > 0.05 ? Math.max(face.blink, blink) : blink, open: Math.max(face.open, open), round: Math.max(face.round, round), smile: clamp(face.smile + smile, -0.6, 1) };
  }

  /** How far the head has to turn to see whoever did it. */
  private toward(state: GameState, agent: AgentState, reaction: Reacting): { yaw: number; pitch: number } {
    const { feet } = RESPONSES[reaction.response as ResponseId];
    const running = feet === 'flee' && Math.hypot(agent.body.vx, agent.body.vz) > 1;
    if (agent.body.mode === 'climb' || feet === 'turn' || running) return { yaw: 0, pitch: 0 };
    const patient = feet === 'tend' && reaction.to ? state.agents[reaction.to] : undefined;
    const at = (patient ?? state.agents[reaction.by])?.body ?? reaction;
    const [dx, dy, dz] = [at.x - agent.body.x, at.y - agent.body.y, at.z - agent.body.z];
    const yaw = angleDelta(agent.body.yaw, Math.atan2(dx, dz));
    if (Math.abs(yaw) > BEHIND) return { yaw: 0, pitch: 0 };
    return { yaw: clamp(yaw, -TURN, TURN), pitch: clamp(Math.atan2(dy, Math.max(0.6, Math.hypot(dx, dz))), -TIP, TIP) };
  }

  private wanted(agent: AgentState, reaction: Reacting): Gesture {
    // Hands that are busy stay busy.
    if (reaction.stays || agent.anim === 'work' || agent.task.using || agent.body.mode !== 'foot') return 'none';
    const { gesture } = RESPONSES[reaction.response as ResponseId];
    return gesture === 'offer' && !reaction.arrived ? 'none' : gesture;
  }

  private look(): void {
    const { poser } = this;
    const up = new THREE.Vector3(0, 1, 0);
    // The shoulders go a little of the way, the neck some of it, and the head the rest.
    for (const [name, part] of [['spine_03', 0.16], ['neck_01', 0.34], ['Head', 0.5]] as const) poser.bend(name, up, this.yaw * part);
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    const across = poser.direction(cos, 0, -sin);
    poser.bend('neck_01', across, -this.pitch * 0.4);
    poser.bend('Head', across, -this.pitch * 0.45);
  }

  /** Left, up and front from a point, in metres on a body of the usual size. */
  private from(point: THREE.Vector3, size: number, left: number, up: number, front: number): THREE.Vector3 {
    return point.add(this.poser.direction(left * size, up * size, front * size));
  }

  private gesticulate(gesture: Exclude<Shown, 'none'>, agent: AgentState, seconds: number, since: number): void {
    const { poser, share } = this;
    const size = agent.appearance.scale;
    const way = (left: number, up: number, front: number) => poser.direction(left, up, front);
    const chest = () => poser.partAt('chest');
    const across = way(1, 0, 0);
    const lean = (angle: number) => ['spine_01', 'spine_02', 'spine_03'].forEach((name) => poser.bend(name, across, (angle / 3) * share));

    if (gesture === 'tall') {
      lean(-0.06);
      const shake = Math.sin(seconds * 11) * 0.025;
      for (const side of ['l', 'r'] as const) {
        const out = side === 'l' ? 1 : -1;
        poser.press(side, this.from(chest(), size, out * (0.42 + shake), 0.56 + shake, 0.08), way(out * 0.35, 1, 0.1), way(-out * 0.1, 0, 1), 0.05, share);
      }
    } else if (gesture === 'bound') {
      // Bent over the coils, both hands dragging at the topmost one.
      const heave = Math.sin(seconds * 7) * 0.5 + Math.sin(seconds * 4.3) * 0.5;
      lean(0.16 + heave * 0.07);
      poser.bend('Head', across, (-0.22 + heave * 0.05) * share);
      for (const side of ['l', 'r'] as const) {
        const out = side === 'l' ? 1 : -1;
        poser.press(side, this.from(chest(), size, out * (0.15 + heave * 0.02), -0.1 + heave * out * 0.03, 0.3), way(-out * 0.75, 0.1, 0.35), way(0, -0.35, -1), 0.75, share);
      }
    } else if (gesture === 'laugh') {
      const dying = clamp(1.25 - since / 2.6, 0.25, 1);
      const shake = Math.max(0, Math.sin(seconds * HA * Math.PI * 2)) * dying;
      lean(0.14 + shake * 0.09);
      poser.bend('Head', across, (-0.3 - shake * 0.05) * share);
      poser.press('r', this.from(chest(), size, -0.02, -0.22, 0.17), way(0.95, -0.05, 0.2), way(0.1, 0, -1), 0.25, share);
    } else if (gesture === 'shade') {
      poser.press('r', this.from(poser.partAt('face'), size, 0.01, 0.075, 0.06), way(0.95, 0.12, 0.2), way(0.1, -0.9, -0.35), 0.12, share);
    } else if (gesture === 'mouth') {
      poser.press('r', this.from(poser.partAt('face'), size, 0.005, -0.1, 0.03), way(0.8, 0.55, -0.1), way(0.1, 0, -1), 0.3, share);
    } else if (gesture === 'flinch') {
      const jolt = Math.exp(-since * 2.2);
      lean(-0.14 * jolt - 0.04);
      const raised = 0.02 + jolt * 0.14;
      for (const side of ['l', 'r'] as const) {
        const out = side === 'l' ? 1 : -1;
        poser.press(side, this.from(chest(), size, out * 0.16, raised, 0.27), way(-out * 0.2, 1, 0.1), way(-out * 0.15, 0, 1), 0.35, share);
      }
    } else if (gesture === 'palms') {
      const push = Math.sin(seconds * 4.2) * 0.02;
      for (const side of ['l', 'r'] as const) {
        const out = side === 'l' ? 1 : -1;
        poser.press(side, this.from(chest(), size, out * 0.2, -0.06 + push, 0.38 + push), way(-out * 0.12, 0.95, 0.35), way(-out * 0.1, -0.3, 1), 0.12, share);
      }
    } else if (gesture === 'point') {
      // The whole open hand, shaken a little with the words.
      const beat = Math.max(0, Math.sin(seconds * 8)) * 0.05 * clamp(2.4 - since, 0, 1);
      poser.press('r', this.from(chest(), size, -0.12, 0.02 + beat, 0.5), way(0.12, 0.12, 1), way(1, 0, -0.1), 0.15, share);
    } else if (gesture === 'beckon') {
      // Palm down, the fingers drawing in.
      const draw = (Math.sin(seconds * 9) + 1) * 0.5;
      poser.press('r', this.from(chest(), size, -0.2, 0.12, 0.4), way(0.05, 0.25 - draw * 0.75, 1), way(0, -1, -0.1 - draw * 0.6), 0.1 + draw * 0.55, share);
    } else {
      lean(0.3);
      poser.press('r', this.from(chest(), size, -0.1, -0.2, 0.46), way(0.1, -0.15, 1), way(0.35, 0.95, 0), 0.15, share);
    }
  }
}
