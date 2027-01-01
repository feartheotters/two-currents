/* ================================================================== */
/*  Keeps one character model in step with every agent in the sim:     */
/*  position, facing, animation, face and appearance. Models far from  */
/*  the camera or outside its view are hidden and animate less often.  */
/* ================================================================== */

import * as THREE from 'three';
import { appearanceKey } from '../sim/appearance';
import { horizontalSpeed } from '../sim/controller';
import { angleDelta, smoothstep } from '../sim/math';
import { MOTOR } from '../data/rules';
import type { BodyMetrics } from '../data/bodies';
import type { BodyPart, Hold } from '../sim/scenes';
import type { AgentState, CharId, GameState, Variant } from '../sim/types';
import { breathAt, KICKS, SURFACES } from './breaststroke';
import { padUnder } from '../sim/pads';
import { mountOf } from '../sim/riding';
import { Trailing } from './dolphinPose';
import type { Rig } from './animals';
import { DivePose } from './divePose';
import { SwingPose } from './swingPose';
import { DIVE_SPLASH } from './splash';
import { Astride } from './steedPose';
import { mountKind } from '../sim/bonds';
import { poseClimber } from './climbPose';
import { posePerched, seated } from './perchPose';
import { ON_ROCK } from '../sim/climb';
import { RockPose } from './rockPose';
import { createCharacter, setFineHair, type Character } from './character';
import { FaceMotion, lidsWith } from './faceMotion';
import { OUT_OF_WATER, poseHaul } from './haulPose';
import { GazeMotion, turnTo, watched } from './gaze';
import { Pupils } from './pupil';
import { FootingPose } from './footing';
import { Fighting } from './fighting';
import type { Boat } from './canoe';
import { HandlingPose } from './handling';
import type { Materials } from './materials';
import { TorchPose, type TorchFlame } from './torch';
import { BoatPose } from './paddling';
import type { Pieces } from './pieces';
import { QUALITY, type Quality } from './quality';
import { ReactPose } from './reactPose';
import { ReposePose } from './reposePose';
import { restWhileHidden } from './thrift';

interface Leaving {
  from: THREE.Vector3;
  /** 0 to 1. */
  t: number;
}

/** Seconds from an animal's back to the ground. */
const SLIDES = 0.34;

interface Avatar {
  character: Character;
  /** Only the lovers carry one. `flame` is how it burns now. */
  torch?: TorchPose;
  flame?: TorchFlame | null;
  look: string;
  yaw: number;
  sinceUpdate: number;
  near: boolean;
  face: FaceMotion;
  /** Made the first time they are seen up close. */
  gaze?: GazeMotion;
  pupils?: Pupils;
  footing?: FootingPose;
  astride?: Astride;
  trailing?: Trailing;
  /** Getting off an animal: where the hips were, then how far they still are from where they will be. */
  leaving?: Leaving;
  /** They were on an animal when last seen. */
  rode?: boolean;
  fighting: Fighting | null;
  reacting: ReactPose;
  handling: HandlingPose | null;
  repose: ReposePose;
  diving: DivePose;
  swinging: SwingPose;
  /** Speed downward last frame, for the size of the splash. */
  falling: number;
  /** The feet have still to follow the hands into the water. */
  feetFollow: boolean;
  riding: BoatPose;
  /** How far the hands and feet have gone to the bark of a tree, 0 to 1. */
  holding: number;
  /** Made the first time they climb a rock. `lean` is how far the body is tipped to it: it straightens up a little after they let go. */
  onRock?: RockPose;
  lean: number;
  /** Metres this body is raised so that the water comes to the right place on it. Eases in and out of a swim. */
  buoyancy: number;
  /** How far through a swimming stroke it was last frame, or null. */
  stroke: number | null;
  /** In the water last frame, or half way up onto a lily pad: the splash of getting in or out is still to come. */
  wet: boolean;
  /** Whether the paddle was in the water last frame, or null for someone without one. */
  dipped: boolean | null;
}

/** The moments of a swimming stroke that show and sound on the water, and of a paddle going in and coming out. */
export type StrokeMoment = 'surface' | 'kick' | 'dip' | 'lift' | 'plunge' | 'dive';
const STROKE_MOMENTS: ReadonlyArray<readonly ['surface' | 'kick', number]> = [['surface', SURFACES], ['kick', KICKS]];
/** From the hips of a swimmer to their face, and back to their feet, in metres. */
const REACH: Record<'surface' | 'kick', number> = { surface: 0.55, kick: -0.75 };

const FAR = 70;
/** Someone on a dolphin is in the water. Someone on a tapir or an eagle is not. */
const onDolphin = ({ mode, ride }: AgentState['body']): boolean => mode === 'ride' && mountKind(ride?.mount ?? '') === 'boto';
/** Someone already in full detail counts as this much closer, so nobody flickers at the edge. */
const STICKY = 1.5;
/** People this near have their feet set on the ground, in metres. */
const SURE_FOOTED = 32;

export class CharacterLayer {
  private readonly avatars = new Map<string, Avatar>();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  /** How many character models were drawn last frame. */
  visibleCount = 0;

  /** Both lovers' poses while a scene is staged. */
  private holds: Record<CharId, Hold | null> | null = null;
  /** They have just been moved to their marks, so nothing should ease there. */
  private placed = false;
  /** Every torch that burns in someone's hand, as they were last drawn. */
  readonly torches: TorchFlame[] = [];

  private readonly metrics = new Map<Variant, BodyMetrics>();
  private fullDetail = true;
  /** How light it is where the player looks, from 0 to 1. Pupils answer to it. */
  light = 1;
  /** People are drawn in full detail within this distance, the nearest few only. The rest are the crowd version. */
  private close = QUALITY.low.people;

  /** `onStroke` hears of each moment of a swimmer's stroke, and where on the water it happens. Without materials nobody carries or uses a weapon. */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly onStroke?: (moment: StrokeMoment, x: number, z: number) => void,
    private readonly materials: Materials | null = null,
    private readonly pieces: Pieces | null = null,
    private readonly boats: ((id: string) => Boat | undefined) | null = null,
    /** An animal as it is drawn, for whoever sits on it. */
    private readonly steeds: ((id: string) => Rig | null) | null = null,
  ) {}

  /** Tries out proportions on everyone with this body. Null goes back to data/bodies.ts. Not saved. */
  setMetrics(variant: Variant, metrics: BodyMetrics | null): void {
    if (metrics) this.metrics.set(variant, metrics);
    else this.metrics.delete(variant);
    for (const [id, avatar] of this.avatars) if (avatar.character.variant === variant) this.remove(id);
  }

  get isFullDetail(): boolean {
    return this.fullDetail;
  }

  /** Off: everyone is the crowd version, even up close. For comparing speed. Not saved. */
  setFullDetail(on: boolean): void {
    this.fullDetail = on;
  }

  setQuality({ people, fineHair }: Quality): void {
    this.close = people;
    setFineHair(fineHair);
  }

  /** The nearest few people, who get full detail this frame. */
  private nearest(state: GameState, camera: THREE.Camera): Set<string> {
    if (!this.fullDetail) return new Set();
    const point = new THREE.Vector3();
    const near: Array<{ id: string; distance: number }> = [];
    for (const { id, body } of Object.values(state.agents)) {
      const distance = camera.position.distanceTo(point.set(body.x, body.y + 0.9, body.z)) - (this.avatars.get(id)?.near ? STICKY : 0);
      if (distance < this.close.near) near.push({ id, distance });
    }
    return new Set(near.sort((a, b) => a.distance - b.distance).slice(0, this.close.most).map(({ id }) => id));
  }

  get(agentId: string): Character | undefined {
    return this.avatars.get(agentId)?.character;
  }

  /** Poses both lovers for a staged scene, at once. Null lets them go. */
  pose(holds: Record<CharId, Hold | null> | null): void {
    this.holds = holds;
    this.placed = holds !== null;
  }

  /** Where a part of someone's body is in the world, or null if they have no model yet. */
  partAt(agentId: string, part: BodyPart): THREE.Vector3 | null {
    const character = this.avatars.get(agentId)?.character;
    // Someone out of view is not kept in step.
    if (character && !character.root.visible) character.root.updateMatrixWorld(true);
    return character?.poser.partAt(part) ?? null;
  }

  /** Where a bird would sit on someone, and the way they face. */
  shoulderOf(agentId: string): { at: THREE.Vector3; yaw: number } | null {
    const character = this.avatars.get(agentId)?.character;
    if (!character) return null;
    character.root.updateMatrixWorld(true);
    return { at: character.poser.shoulder(), yaw: character.root.rotation.y };
  }

  private hold(state: GameState, dt: number): void {
    if (!this.holds) return;
    const cast = Object.entries(this.holds).flatMap(([id, hold]) => (state.agents[id] ? [{ hold, poser: this.ensure(state.agents[id]).character.poser }] : []));
    const everyone = cast.map(({ poser }) => poser);
    if (this.placed) cast.forEach(({ hold, poser }) => poser.start(hold, everyone.find((other) => other !== poser) ?? null));
    this.placed = false;
    everyone.forEach((poser) => poser.lean(dt));
    everyone.forEach((poser) => poser.look());
    everyone.forEach((poser) => poser.reach(false));
    everyone.forEach((poser) => poser.reach(true));
  }

  private ensure(agent: AgentState): Avatar {
    let avatar = this.avatars.get(agent.id);
    if (!avatar) {
      const character = createCharacter(agent.variant, { id: agent.id, appearance: agent.appearance, metrics: this.metrics.get(agent.variant) });
      this.scene.add(restWhileHidden(character.root));
      avatar = { character, look: appearanceKey(agent.appearance), yaw: agent.body.yaw, sinceUpdate: 0, near: true, face: new FaceMotion(agent.id), buoyancy: 0, stroke: null, wet: agent.body.mode === 'swim', dipped: null, holding: 0, lean: 0, reacting: new ReactPose(character.root, character.poser), repose: new ReposePose(character.root, character.poser), diving: new DivePose(character.root, character.poser), swinging: new SwingPose(character.root, character.poser), falling: 0, feetFollow: false, riding: new BoatPose(character.root, character.poser), handling: this.materials && new HandlingPose(this.scene, character.root, character.poser, this.materials, this.pieces), fighting: this.materials && new Fighting(character.root, character.poser, this.materials) };
      this.avatars.set(agent.id, avatar);
    }
    return avatar;
  }

  private remove(agentId: string): void {
    this.avatars.get(agentId)?.handling?.dispose();
    this.avatars.get(agentId)?.torch?.drop();
    this.avatars.get(agentId)?.character.dispose();
    this.avatars.delete(agentId);
  }

  /** The sim has someone beside the animal at once. Here they swing off its back and down, in a third of a second. */
  private slideOff(avatar: Avatar, dt: number, skip: boolean): void {
    const leaving = avatar.leaving as Leaving;
    const { root, poser } = avatar.character;
    root.updateMatrixWorld(true);
    const [first, now] = [leaving.t === 0, poser.joint('pelvis')];
    if (first) leaving.from.sub(now);
    leaving.t += dt / SLIDES;
    if (skip || leaving.t >= 1 || leaving.from.length() > 2.5) {
      avatar.leaving = undefined;
      return;
    }
    const left = 1 - smoothstep(0, 1, leaving.t);
    root.position.addScaledVector(leaving.from, left);
    root.position.y += Math.sin(leaving.t * Math.PI) * 0.12;
    root.updateMatrixWorld(true);
  }

  /** The foot that someone walking has just put down, or null. Undefined when their feet are not followed: out of sight or far off. */
  footfall(id: string): 'l' | 'r' | null | undefined {
    const footing = this.avatars.get(id)?.footing;
    return footing?.active ? footing.landed : undefined;
  }

  /** Tells of the moments a swimmer's stroke has passed since the last frame. */
  private strokes(avatar: Avatar, body: AgentState['body']): void {
    const [before, now] = [avatar.stroke, avatar.character.stroke];
    avatar.stroke = now;
    if (before === null || now === null) return;
    for (const [moment, when] of STROKE_MOMENTS) {
      if (before <= now ? before < when && when <= now : before < when || when <= now) this.onStroke?.(moment, body.x + Math.sin(avatar.yaw) * REACH[moment], body.z + Math.cos(avatar.yaw) * REACH[moment]);
    }
  }

  /** The water closes over someone who drops in, and lets go of someone who climbs out. */
  private wade(avatar: Avatar, body: AgentState['body'], visible: boolean): void {
    const wet = body.mode === 'swim' || onDolphin(body) || (body.haul ? body.haul.t < OUT_OF_WATER : false);
    const ahead = (metres: number): [number, number] => [body.x + Math.sin(avatar.yaw) * metres, body.z + Math.cos(avatar.yaw) * metres];
    if (wet !== avatar.wet && visible && body.dive) {
      // The hands make the hole, and the rest of the body goes in after them.
      this.onStroke?.('dive', ...ahead(DIVE_SPLASH.hands));
      avatar.feetFollow = true;
    } else if (wet !== avatar.wet && visible && (body.haul || (wet && !body.grounded))) this.onStroke?.(avatar.falling > DIVE_SPLASH.plunge ? 'plunge' : 'kick', body.x, body.z);
    if (avatar.feetFollow && (body.dive?.t ?? 1) > DIVE_SPLASH.feetAfter) {
      avatar.feetFollow = false;
      if (visible) this.onStroke?.('kick', ...ahead(-0.1));
    }
    avatar.falling = -body.vy;
    avatar.wet = wet;
  }

  /** Seats someone in their canoe with the paddle in hand, and tells of the blade going in and out. */
  private ride(state: GameState, agent: AgentState, avatar: Avatar, away: boolean): void {
    const { body } = agent;
    const boat = body.mode === 'canoe' && body.canoeId ? this.boats?.(body.canoeId) : undefined;
    if (!boat || !body.boat || away) {
      avatar.riding.leave();
      avatar.dipped = null;
      return;
    }
    avatar.riding.update(state, agent, boat, avatar.handling?.busy ?? false, avatar.sinceUpdate);
    if (body.boat.seat === 'bow') return;
    const dipped = body.boat.stroke !== 'rest' && body.boat.phase > 0.04 && body.boat.phase < 0.5;
    if (avatar.dipped !== null && dipped !== avatar.dipped) {
      const { x, z } = BoatPose.blade(boat);
      this.onStroke?.(dipped ? 'dip' : 'lift', x, z);
    }
    avatar.dipped = dipped;
  }

  /** Tips someone forward to lie along a rock, or straightens them up. Null does it at once. */
  private tip(avatar: Avatar, lean: number | null, rate: number): void {
    avatar.lean += ((lean ?? 0) - avatar.lean) * (lean === null ? 1 : 1 - Math.exp(-rate * avatar.sinceUpdate));
    if (lean === 0 && Math.abs(avatar.lean) < 0.01) avatar.lean = 0;
    const { root } = avatar.character;
    root.rotation.set(0, avatar.yaw, 0);
    root.rotateX(avatar.lean);
  }

  update(state: GameState, camera: THREE.Camera, dt: number): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.visibleCount = 0;
    this.torches.length = 0;
    for (const id of this.avatars.keys()) if (!state.agents[id]) this.remove(id);
    const nearest = this.nearest(state, camera);

    for (const agent of Object.values(state.agents)) {
      const avatar = this.ensure(agent);
      const { character } = avatar;
      const look = appearanceKey(agent.appearance);
      if (look !== avatar.look) {
        character.applyAppearance(agent.appearance);
        avatar.look = look;
      }
      const body = agent.body;
      const hold = this.holds?.[agent.id as CharId] ?? null;
      const staged = this.holds !== null && agent.id in this.holds;
      avatar.diving.begin(body, !staged && character.root.visible && avatar.sinceUpdate === 0);
      avatar.swinging.begin(body, !staged && character.root.visible && avatar.sinceUpdate === 0);
      avatar.yaw += angleDelta(avatar.yaw, body.yaw) * (staged ? 1 : 1 - Math.exp(-14 * dt));
      const afloat = body.mode === 'swim' ? MOTOR.swimSubmerge - character.floatLine * agent.appearance.scale : 0;
      avatar.buoyancy += (afloat - avatar.buoyancy) * (1 - Math.exp(-6 * dt));
      character.root.position.set(body.x, body.y + avatar.buoyancy, body.z);
      // A rider's whole body was turned with the animal. It is turned anew from upright, and once more when they are off it.
      if (body.ride || avatar.rode || avatar.lean !== 0) character.root.rotation.set(0, avatar.yaw, 0);
      else character.root.rotation.y = avatar.yaw;
      avatar.rode = Boolean(body.ride);
      // Stepping back from something, still facing it, is the walk played the other way.
      const backward = body.mode === 'foot' && body.vx * Math.sin(body.yaw) + body.vz * Math.cos(body.yaw) < -0.2;
      character.setAnim(agent.anim, horizontalSpeed(body) * (backward ? -1 : 1), avatar.footing?.active ?? false);

      this.sphere.center.set(body.x, body.y + 0.9, body.z);
      const distance = camera.position.distanceTo(this.sphere.center);
      const visible = distance < 190 && this.frustum.intersectsSphere(this.sphere);
      character.root.visible = visible;
      const near = nearest.has(agent.id);
      if (near !== avatar.near) {
        avatar.near = near;
        character.setNear(near);
      }
      avatar.sinceUpdate += dt;
      const due = staged || visible ? (distance > FAR ? avatar.sinceUpdate > 0.1 : true) : avatar.sinceUpdate > 0.5;
      if (due) {
        // A second is enough for the last animation to have faded out.
        character.update(staged && this.placed ? 1 : avatar.sinceUpdate);
        if (visible && distance < SURE_FOOTED) {
          avatar.footing ??= new FootingPose(agent.id, character.root, character.poser);
          const free = near && !staged && !(avatar.handling?.busy ?? false) && !(avatar.fighting?.hand ?? null) && !agent.task.using && !state.reactions[agent.id];
          avatar.footing.update(agent, character.stride, (avatar.fighting?.braced ?? false) || agent.id in state.combat.moves, avatar.sinceUpdate, body.haul != null || body.dive != null || padUnder(body, state.world.waterLevel) !== null, near && !staged ? (free ? 'free' : 'busy') : null);
        } else avatar.footing?.drop();
        // Sat down first: a bow is drawn from the seat.
        const sits = staged ? 0 : seated(body);
        if (sits > 0) {
          if (sits < 1) poseClimber(character.poser, body, agent.appearance.scale, 1);
          posePerched(character.root, character.poser, body, agent.appearance.scale, state.clock.seconds, avatar.fighting?.hand ?? null);
        }
        if (staged) character.root.updateMatrixWorld(true);
        else avatar.fighting?.update(state, agent, avatar.sinceUpdate);
        if (!staged) avatar.repose.update(state, agent, distance, visible, avatar.sinceUpdate);
        // Seated first: whatever the hands then do, they do from the seat.
        this.ride(state, agent, avatar, staged || !visible);
        if (staged || !visible) avatar.handling?.drop();
        else {
          avatar.handling?.update(state, agent, avatar.sinceUpdate, camera.position);
          avatar.fighting?.tuck(avatar.handling?.busy ?? false);
        }
        if (!staged && visible && !avatar.repose.lying) avatar.reacting.update(state, agent, distance, avatar.sinceUpdate);
        const climbing = body.mode === 'climb' && !staged && sits === 0;
        avatar.holding = sits > 0 ? 1 : climbing ? Math.min(1, avatar.holding + avatar.sinceUpdate / 0.25) : 0;
        if (climbing) {
          const rock = body.climb?.tree === ON_ROCK;
          if (rock) this.tip(avatar, body.climb?.lean ?? 0, 8);
          character.root.updateMatrixWorld(true);
          if (rock) (avatar.onRock ??= new RockPose()).update(character.root, character.poser, body, agent.appearance.scale, avatar.holding, avatar.sinceUpdate);
          else poseClimber(character.poser, body, agent.appearance.scale, avatar.holding);
        } else {
          avatar.onRock?.drop();
          if (avatar.lean !== 0) this.tip(avatar, body.mode === 'foot' && !staged ? 0 : null, 11);
        }
        character.gather((Boolean(body.ride) && !onDolphin(body) || sits > 0.5) && !staged);
        const mount = body.ride && !staged && visible ? mountOf(body, state.world.waterLevel) : null;
        if (avatar.diving.active && !staged && visible) avatar.diving.update(body, state.world.waterLevel, agent.appearance.scale, avatar.sinceUpdate);
        else if (avatar.swinging.active && !staged && visible) avatar.swinging.update(body, agent.appearance.scale, avatar.sinceUpdate);
        else if (mount && body.ride) {
          if (onDolphin(body)) avatar.trailing ??= new Trailing();
          else avatar.astride ??= new Astride();
          (onDolphin(body) ? avatar.trailing : avatar.astride)?.pose(character.root, character.poser, mount, body.ride, agent.appearance.scale, state.clock.seconds, avatar.sinceUpdate, this.steeds?.(body.ride.mount) ?? null);
          avatar.leaving = { from: character.poser.joint('pelvis'), t: 0 };
        }
        else if (body.haul && !staged && visible) poseHaul(character.root, character.poser, body.haul, state.world.waterLevel, agent.appearance.scale);
        else if (character.root.rotation.x !== 0 && avatar.lean === 0 && body.mode !== 'canoe' && !avatar.repose.lying) character.root.rotation.set(0, avatar.yaw, 0);
        if (!mount && avatar.leaving) this.slideOff(avatar, avatar.sinceUpdate, staged || !visible);
        if (agent.charId && this.materials && !staged) {
          avatar.torch ??= new TorchPose(this.scene, character.root, character.poser, this.materials, agent.id);
          avatar.flame = avatar.torch.update(state, agent, agent.appearance.scale, avatar.handling?.busy ?? false, visible, avatar.sinceUpdate);
        } else if (avatar.torch) {
          avatar.torch.drop();
          avatar.flame = null;
        }
        avatar.sinceUpdate = 0;
        if (visible) this.strokes(avatar, body);
        this.wade(avatar, body, visible);
      }
      if (visible && near) {
        const other = watched(agent, state);
        const theirs = other ? this.partAt(other, 'face') : null;
        avatar.gaze ??= new GazeMotion(agent.id);
        const gaze = avatar.gaze.update(theirs && turnTo(character.faceAnchor.matrixWorld, theirs), dt);
        const resting = avatar.face.update(agent, state, dt, avatar.gaze.jumped);
        const moved = staged ? resting : avatar.reacting.express(resting);
        const chewed = { ...moved, open: Math.max(moved.open, avatar.handling?.mouth ?? 0) };
        const face = character.stroke === null ? chewed : { ...moved, open: Math.max(moved.open, breathAt(character.stroke)) };
        const shown = hold ? { ...face, blink: Math.max(face.blink, hold.eyes ?? 0), smile: Math.max(face.smile, hold.smile ?? 0) } : face;
        const shut = Math.max(0, shown.blink);
        // A shutting eye dips a little, down and toward the nose.
        character.gaze({ side: gaze.side, up: gaze.up - 0.05 * shut, inward: gaze.inward + 0.03 * shut }, (avatar.pupils ??= new Pupils()).update(this.light, shut, dt));
        character.express({ ...shown, blink: lidsWith(gaze.up, shown.blink) });
      }
      if (avatar.flame) this.torches.push(avatar.flame);
      if (visible) this.visibleCount += 1;
    }
    this.hold(state, dt);
    // Last, because hair hangs from the head and lies on the shoulders wherever those have ended up.
    for (const [id, { character, near, repose }] of this.avatars) {
      const body = state.agents[id]?.body;
      if (near && character.root.visible) character.swingSkirt(dt);
      if (near && body && character.root.visible) character.flowHair(dt, state.world.waterLevel, repose.bed ?? (body.mode === 'foot' ? body.y : undefined));
    }
  }
}
