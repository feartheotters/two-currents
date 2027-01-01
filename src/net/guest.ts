/* ================================================================== */
/*  The guest's side. There is no simulation here: the world is a copy */
/*  that the host keeps in step. Everyone is drawn a moment in the     */
/*  past, between two snapshots, so they move evenly whatever the line */
/*  does. The guest's own person is the exception. Their steering is   */
/*  worked out here at once, by the same motor the host uses, and put  */
/*  right by degrees when the host's answer comes back.                */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { isWeapon, WEAPONS } from '../data/weapons';
import type { Sighting } from '../sim/combat';
import { hampered } from '../sim/combat';
import { NO_MOVE, stepMotor } from '../sim/controller';
import { angleDelta, lerp } from '../sim/math';
import { deserialize } from '../sim/save';
import { playerAgent } from '../sim/state';
import type { AgentState, Body, GameState, InputIntent, WorldEvent } from '../sim/types';
import { waterLevelAt } from '../sim/water';
import { chooseAnim, isHop, isSteering, steerCommand, type World } from '../sim/world';
import { Joiner, type Link } from './link';
import { BUILD, readFromHost, type FromGuest, type FromHost, type Order, type Refusal } from './messages';
import { applyOps } from './patch';
import { decode, type Pose, type Snapshot } from './snapshot';

export const SMOOTH = {
  /** How far in the past the others are drawn, in milliseconds: two snapshots, so that one can go missing. */
  behind: 105,
  /** How long someone goes on as they were when no snapshot comes. */
  beyond: 200,
  /** A jump longer than this is a real one, and is shown as one. Metres. */
  jump: 6,
  /** How quickly the guest's own person is put right: the time in which a third of the error is left, in milliseconds. */
  settle: 100,
  /** A bigger error than this is put right at once, and a smaller one than this not at all. Metres. */
  snap: 2,
  ignore: 0.03,
  /** Milliseconds between intents. */
  intents: 33,
} as const;

const STEP = 1000 / 60;

export interface GuestHooks {
  /** The world has come over, for the first time or afresh. The game makes it its own and returns it as a runnable world. */
  onWorld(state: GameState, fresh: boolean): World;
  onEvents(events: WorldEvent[]): void;
  /** Things in the panels may have changed. */
  onChange(): void;
  onRefused(why: Refusal): void;
  /** The line is gone. `goodbye`: the host left on purpose. */
  onLost(goodbye: boolean): void;
}

type Acts = Pick<InputIntent, 'affordance' | 'interact' | 'focus' | 'travel' | 'attack' | 'wield' | 'agree' | 'whistle'>;

interface Trace {
  at: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: Body['mode'];
}

export class GuestSession {
  world: World | null = null;
  /** The host's world stands still. */
  held = false;
  private readonly names = new Map<number, string>();
  private readonly buffer: Snapshot[] = [];
  /** The host's clock less this one's, at the quickest a snapshot has lately come over. */
  private shift: number | null = null;
  private heardAt = 0;
  private closed = false;

  private seq = 0;
  private sentAt = -Infinity;
  private last = { jump: false, moving: false };
  private acts: Partial<Acts> = {};
  private animalsAt = -Infinity;
  private animalsNear = false;
  private beatAt = 0;
  /** Where the player has asked to be taken, for the ring on the ground. */
  private going: { x: number; z: number; since: number } | null = null;

  /** While a staged scene has the world, what comes in waits here. */
  private frozen = false;
  private readonly waiting: FromHost[] = [];

  /* The guest's own person. */
  private steering = false;
  private body: Body | null = null;
  private carry = 0;
  private time = 0;
  private trace: Trace[] = [];
  private sent: Array<{ seq: number; at: number }> = [];
  private off = { x: 0, y: 0, z: 0 };
  private checked = 0;
  private astray = 0;
  /** The largest correction of the last few seconds, for tests and the dev panel. */
  worst = 0;

  constructor(private readonly link: Link, token: string, private readonly hooks: GuestHooks, private readonly clock: () => number) {
    const joiner = new Joiner();
    this.heardAt = clock();
    link.onMessage = (piece) => {
      if (this.closed) return;
      this.heardAt = this.clock();
      if (typeof piece !== 'string') return this.take(decode(piece));
      const text = joiner.take(piece);
      const message = text === null ? null : readFromHost(text);
      if (!message) return;
      if (this.frozen && message.k !== 'bye') this.waiting.push(message);
      else this.hear(message);
    };
    link.onClose = () => this.lost(false);
    this.say({ k: 'hello', build: BUILD, token });
  }

  private say(message: FromGuest): void {
    this.link.sure(JSON.stringify(message));
  }

  private lost(goodbye: boolean): void {
    if (this.closed) return;
    this.closed = true;
    this.hooks.onLost(goodbye);
  }

  /** Leaves on purpose. */
  leave(): void {
    if (this.closed) return;
    this.closed = true;
    this.say({ k: 'bye' });
    setTimeout(() => this.link.close(), 400);
  }

  /** Gives the line up, saying nothing. */
  drop(): void {
    this.closed = true;
    this.link.close();
  }

  /** Milliseconds since anything was heard from the host. */
  silence(): number {
    return this.clock() - this.heardAt;
  }

  /** What the host's clock says now, so that both see the river and its animals at the same moment. */
  hostTime(now: number): number {
    return now + (this.shift ?? 0);
  }

  /* ---------------------------- Listening -------------------------- */

  private hear(message: FromHost): void {
    switch (message.k) {
      case 'refuse':
        this.closed = true;
        this.link.close();
        return this.hooks.onRefused(message.why);
      case 'full': {
        const state = deserialize(message.state);
        if (!state) return this.lost(false);
        this.learn(message.names);
        this.buffer.length = 0;
        this.release();
        this.off = { x: 0, y: 0, z: 0 };
        this.world = this.hooks.onWorld(state, message.fresh);
        return;
      }
      case 'patch':
        if (!this.world) return;
        if (message.names) this.learn(message.names);
        applyOps(this.world.state, message.ops);
        // Movement of a fight comes and goes many times a second. Only the rest shows in a panel.
        if (message.ops.some(([path]) => path[0] === 'journal' || path[0] === 'characters' || path[0] === 'map' || path[0] === 'flags' || path[2] === 'appearance')) this.hooks.onChange();
        return;
      case 'events':
        return this.hooks.onEvents(message.events);
      case 'hold':
        this.held = message.on;
        return;
      default:
        this.lost(true);
    }
  }

  private learn(names: Record<string, number>): void {
    for (const [id, n] of Object.entries(names)) this.names.set(n, id);
  }

  private take(snapshot: Snapshot | null): void {
    if (!snapshot) return;
    const shift = snapshot.at - this.clock();
    // The quickest one tells the clocks apart best. It is let go of slowly, in case the way has become longer.
    this.shift = this.shift === null || shift > this.shift || shift < this.shift - 1000 ? shift : this.shift + (shift - this.shift) * 0.01;
    const newest = this.buffer[this.buffer.length - 1];
    if (newest && snapshot.seq < newest.seq) {
      const place = this.buffer.findIndex(({ seq }) => seq > snapshot.seq);
      if (this.buffer.every(({ seq }) => seq !== snapshot.seq)) this.buffer.splice(place, 0, snapshot);
      return;
    }
    this.buffer.push(snapshot);
    if (this.buffer.length > 40) this.buffer.shift();
  }

  /** A staged scene takes the world over on this screen, or gives it back. */
  freeze(on: boolean): void {
    if (on === this.frozen) return;
    this.frozen = on;
    if (on) return;
    this.release();
    for (const message of this.waiting.splice(0)) this.hear(message);
  }

  /* ----------------------------- Asking ---------------------------- */

  /** Watching a scene, or back from it. */
  busy(on: boolean): void {
    this.say({ k: 'busy', on });
  }

  sceneSeen(sceneId: string, choices: string[]): void {
    this.say({ k: 'seen', sceneId, choices });
  }

  order(order: Order): void {
    this.say({ k: 'order', order });
  }

  /** Calm animals near this player, which the host cannot see for itself. */
  animals(seen: Sighting[], now: number): void {
    if (now - this.animalsAt < 250 || (seen.length === 0 && !this.animalsNear)) return;
    this.animalsAt = now;
    this.animalsNear = seen.length > 0;
    this.say({ k: 'animals', seen });
  }

  private submit(intent: InputIntent, now: number): void {
    const { acts } = this;
    if (intent.affordance) acts.affordance = intent.affordance;
    if (intent.interact) [acts.interact, acts.focus] = [true, intent.focus];
    if (intent.travel) acts.travel = intent.travel;
    if (intent.attack) acts.attack = true;
    if (intent.agree) acts.agree = true;
    if (intent.whistle) acts.whistle = true;
    if (intent.wield !== undefined) acts.wield = intent.wield;
    const moving = Math.hypot(intent.move.x, intent.move.y) > 0.15;
    const asks = Object.keys(acts).length > 0;
    // The start and the end of a step or a jump must not be lost. What lies between is said again soon enough.
    const turn = intent.jump !== this.last.jump || moving !== this.last.moving;
    if (!asks && !turn && now - this.sentAt < SMOOTH.intents) return;
    if (moving || intent.attack) this.going = null;
    if (intent.travel) this.going = { ...intent.travel, since: now };
    this.sentAt = now;
    this.last = { jump: intent.jump, moving };
    this.seq += 1;
    this.sent.push({ seq: this.seq, at: this.time });
    if (this.sent.length > 120) this.sent.shift();
    const round = (value: number): number => Math.round(value * 1000) / 1000;
    const m: [number, number, number, number, number] = [round(intent.move.x), round(intent.move.y), round(intent.look.yaw), round(intent.look.pitch), (intent.jump ? 1 : 0) | (intent.sprint ? 2 : 0) | (intent.sink ? 4 : 0)];
    const attend = intent.attend ? { attend: intent.attend } : {};
    if (asks || turn) this.say({ k: 'act', s: this.seq, m, ...attend, act: acts });
    else this.link.quick(JSON.stringify({ k: 'i', s: this.seq, m, ...attend } satisfies FromGuest));
    this.acts = {};
  }

  /* ---------------------------- Each frame ------------------------- */

  /** Brings the copy of the world up to this moment. `intent` is null while the player is watching a scene. */
  frame(intent: InputIntent | null, dt: number, now: number): void {
    const { world } = this;
    if (!world) return;
    // Someone who is only watching still has to be heard from.
    if ((!intent || this.frozen) && now - this.beatAt > 2000) {
      this.beatAt = now;
      this.busy(true);
    }
    if (this.frozen) return;
    if (intent) this.submit(intent, now);
    const state = world.state;
    this.others(state, now, dt);
    if (this.going && now - this.going.since > 800 && this.buffer[this.buffer.length - 1]?.led !== 'led') this.going = null;
    world.travel = this.going && { x: this.going.x, z: this.going.z, speed: 0 };
    const player = playerAgent(state);
    if (player) this.own(world, player, intent, dt, now);
    for (const canoe of Object.values(state.canoes)) {
      const rider = canoe.riderId ? state.agents[canoe.riderId]?.body : null;
      // Someone just ashore has left her where she was, though the word that she is free may still be on its way.
      if (rider?.mode === 'canoe') Object.assign(canoe, { x: rider.x, z: rider.z, yaw: rider.yaw });
    }
  }

  /** The two snapshots around a moment, and how far between them it is. */
  private around(at: number): { from: Snapshot; to: Snapshot; share: number } | null {
    const { buffer } = this;
    if (buffer.length === 0) return null;
    while (buffer.length > 2 && buffer[1].at <= at) buffer.shift();
    const to = buffer.find((snapshot) => snapshot.at > at);
    const last = buffer[buffer.length - 1];
    if (!to) return { from: last, to: last, share: 0 };
    const from = buffer[Math.max(0, buffer.indexOf(to) - 1)];
    return { from, to, share: from === to ? 0 : Math.max(0, (at - from.at) / (to.at - from.at)) };
  }

  private others(state: GameState, now: number, dt: number): void {
    const at = this.hostTime(now) - SMOOTH.behind;
    const found = this.around(at);
    if (!found) return;
    const { from, to, share } = found;
    const mix = (a: number, b: number): number => a + (b - a) * share;
    const late = from === to ? Math.min(Math.max(0, at - from.at), SMOOTH.beyond) / 1000 : 0;
    const { clock } = state;
    clock.hours = mix(from.hours, to.hours);
    clock.seconds = mix(from.seconds, to.seconds) + late * to.speed;
    clock.speed = to.speed;
    state.world.waterLevel = waterLevelAt(clock.hours);
    const before = new Map(from.poses.map((pose) => [pose.n, pose]));
    for (const pose of to.poses) {
      const id = this.names.get(pose.n);
      if (!id) continue;
      const was = before.get(pose.n) ?? pose;
      // In a canoe, the place of the body is the middle of the hull, so getting in or out moves it all at once.
      const leap = Math.hypot(gap(pose.x - was.x), gap(pose.z - was.z)) > SMOOTH.jump || !pose.boat !== !was.boat;
      const start = leap ? pose : was;
      const place = { x: wrap(start.x + gap(pose.x - start.x) * share + pose.vx * late), y: mix(start.y, pose.y), z: wrap(start.z + gap(pose.z - start.z) * share + pose.vz * late), yaw: start.yaw + angleDelta(start.yaw, pose.yaw) * share };
      const agent = state.agents[id];
      if (agent) {
        if (id === state.playerChar && this.steering) continue;
        Object.assign(agent.body, place, { vx: mix(start.vx, pose.vx), vy: mix(start.vy, pose.vy), vz: mix(start.vz, pose.vz), mode: pose.mode, grounded: pose.grounded, climb: climbBetween(start, pose, share), boat: boatBetween(start, pose, share), ride: rideBetween(start, pose, share), dive: diveBetween(start, pose, share), swing: swingBetween(start, pose, share), haul: pose.haul && { ...pose.haul, t: start.haul?.pad === pose.haul.pad ? mix(start.haul.t, pose.haul.t) : pose.haul.t } });
        agent.anim = pose.anim;
      } else if (state.combat.animals[id] && state.combat.animals[id].mode !== 'calm') Object.assign(state.combat.animals[id], place);
    }
    for (const shot of state.combat.shots) {
      if (shot.stuck) continue;
      shot.vy -= ((isWeapon(shot.weapon) ? WEAPONS[shot.weapon].shot?.gravity : undefined) ?? 9.8) * dt;
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.z += shot.vz * dt;
    }
  }

  /** Lets go of the guest's own person: the host says where they are until they are steered again. */
  private release(): void {
    this.steering = false;
    this.body = null;
    this.trace = [];
    this.carry = 0;
  }

  private own(world: World, player: AgentState, intent: InputIntent | null, dt: number, now: number): void {
    const newest = this.buffer[this.buffer.length - 1];
    const pose = newest?.poses.find(({ n }) => this.names.get(n) === player.id);
    if (!newest || !pose) return;
    const wants = intent !== null && isSteering(intent) && !isHop(world, player, intent);
    const mine = !this.held && this.silence() < 1500 && newest.led !== 'held' && intent !== null && (wants || newest.led === 'free');
    const shown = this.shownAt ?? { x: player.body.x, y: player.body.y, z: player.body.z };
    if (mine && !this.steering) {
      this.steering = true;
      this.body = bodyFrom(pose, player.body);
      this.trace = [];
      this.carry = 0;
      this.checked = newest.seq;
      this.astray = 0;
      this.off = apart(shown, this.body);
    } else if (!mine && this.steering) {
      this.release();
      // Drawn from the host's word again, from this frame on.
      this.others(world.state, now, 0);
      this.off = apart(shown, player.body);
    }
    const { body } = this;
    if (body && intent) {
      this.correct(newest, pose, body);
      this.carry = Math.min(this.carry + dt * 1000, 150);
      while (this.carry >= STEP) {
        this.carry -= STEP;
        this.time += STEP;
        player.body = body;
        const command = wants || body.mode === 'climb' || body.mode === 'swing' || body.mode === 'ride' ? steerCommand(world, player, intent) : NO_MOVE;
        stepMotor(body, hampered(world.state, player, command), world.env, STEP / 1000);
        this.trace.push({ at: this.time, x: body.x, y: body.y, z: body.z, yaw: body.yaw, mode: body.mode });
      }
      if (this.trace.length > 180) this.trace.splice(0, this.trace.length - 180);
      // Which canoe they are in is not foreseen here. The host says.
      const { canoeId } = player.body;
      player.body = { ...body, canoeId };
      player.anim = chooseAnim(world.state, player);
    }
    const left = Math.exp((-dt * 1000) / SMOOTH.settle);
    if (Math.hypot(this.off.x, this.off.y, this.off.z) > SMOOTH.jump) this.off = { x: 0, y: 0, z: 0 };
    for (const axis of ['x', 'y', 'z'] as const) {
      this.off[axis] *= left;
      player.body[axis] += this.off[axis];
    }
    this.shownAt = { x: player.body.x, y: player.body.y, z: player.body.z };
  }

  private shownAt: { x: number; y: number; z: number } | null = null;

  /** Compares where the host has this person with where they were here after the same intents, and moves them by the difference. */
  private correct(newest: Snapshot, pose: Pose, body: Body): void {
    if (newest.seq <= this.checked) return;
    this.checked = newest.seq;
    const sent = this.sent.find(({ seq }) => seq === newest.ack);
    if (!sent) return;
    const at = sent.at + newest.ackAge;
    const after = this.trace.findIndex((entry) => entry.at >= at);
    if (after < 1) return;
    const [a, b] = [this.trace[after - 1], this.trace[after]];
    const share = (at - a.at) / Math.max(1e-6, b.at - a.at);
    const error = { x: gap(pose.x - a.x - gap(b.x - a.x) * share), y: pose.y - a.y - (b.y - a.y) * share, z: gap(pose.z - a.z - gap(b.z - a.z) * share) };
    // On land here and in the water there: once may be the moment of stepping in. Twice is not.
    this.astray = b.mode === pose.mode ? 0 : this.astray + 1;
    const size = Math.hypot(error.x, error.y, error.z);
    this.worst = Math.max(this.worst, size);
    if (this.astray > 1) {
      const from = { x: body.x, y: body.y, z: body.z };
      Object.assign(body, bodyFrom(pose, body));
      this.trace = [];
      this.astray = 0;
      const change = apart(from, body);
      for (const axis of ['x', 'y', 'z'] as const) this.off[axis] += change[axis];
      return;
    }
    // The way a boat or a dolphin points decides where it goes next, so that is put right as well.
    if ((body.mode === 'canoe' || body.mode === 'ride') && pose.mode === body.mode) {
      const turn = angleDelta(a.yaw + angleDelta(a.yaw, b.yaw) * share, pose.yaw) * 0.3;
      body.yaw += turn;
      for (const entry of this.trace) entry.yaw += turn;
    }
    if (size < SMOOTH.ignore) return;
    for (const axis of ['x', 'y', 'z'] as const) {
      // Height settles by itself on the ground. It is only wrong in earnest when it is far out.
      if (axis === 'y' && Math.abs(error.y) < 0.5) continue;
      body[axis] += error[axis];
      for (const entry of this.trace) entry[axis] += error[axis];
      this.off[axis] = size > SMOOTH.snap ? 0 : this.off[axis] - error[axis];
    }
  }
}

const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): { x: number; y: number; z: number } => ({ x: gap(a.x - b.x), y: a.y - b.y, z: gap(a.z - b.z) });

function climbBetween(a: Pose, b: Pose, share: number): Body['climb'] {
  if (!b.climb) return null;
  if (!a.climb || a.climb.tree !== b.climb.tree) return b.climb;
  const [was, is] = [a.climb.perch, b.climb.perch];
  // Within one stage on one bough they go evenly from the one to the other.
  const perch = was && is && was.stage === is.stage && was.bough === is.bough ? { ...is, t: lerp(was.t, is.t, share), along: lerp(was.along, is.along, share), turn: lerp(was.turn, is.turn, share) } : is;
  return { ...b.climb, ...(perch ? { perch } : {}), angle: a.climb.angle + angleDelta(a.climb.angle, b.climb.angle) * share, height: a.climb.height + (b.climb.height - a.climb.height) * share, ...(b.climb.lean === undefined ? {} : { lean: lerp(a.climb.lean ?? 0, b.climb.lean, share) }) };
}

/** A swing part of the way from one snapshot to the next. */
function swingBetween(a: Pose, b: Pose, share: number): Body['swing'] {
  if (!b.swing) return null;
  if (!a.swing || a.swing.vine !== b.swing.vine || a.swing.stage !== b.swing.stage) return { ...b.swing };
  const mix = (key: 't' | 'hold' | 'leanX' | 'leanZ'): number => lerp(a.swing![key], b.swing![key], share);
  return { ...b.swing, t: mix('t'), hold: mix('hold'), leanX: mix('leanX'), leanZ: mix('leanZ') };
}

/** A dive part of the way from one snapshot to the next. */
function diveBetween(a: Pose, b: Pose, share: number): Body['dive'] {
  if (!b.dive) return null;
  // Into a new stage the clock starts again, so it is run back from there.
  const step = a.dive && a.dive.stage === b.dive.stage ? b.dive.t - a.dive.t : 0;
  return { ...b.dive, t: b.dive.t - step * (1 - share) };
}

/** A ride part of the way from one snapshot to the next. */
function rideBetween(a: Pose, b: Pose, share: number): Body['ride'] {
  if (!b.ride) return null;
  if (!a.ride || a.ride.mount !== b.ride.mount || a.ride.count !== b.ride.count || a.ride.fit !== b.ride.fit) return { ...b.ride };
  const mix = (key: 'at' | 'turn' | 'deep' | 'offX' | 'offZ' | 'speed' | 'grip' | 't'): number => a.ride![key] + (b.ride![key] - a.ride![key]) * share;
  return { ...b.ride, at: mix('at'), turn: mix('turn'), deep: mix('deep'), offX: mix('offX'), offZ: mix('offZ'), speed: mix('speed'), grip: mix('grip'), t: mix('t') };
}

/** A stroke or a step part of the way from one snapshot to the next. */
function boatBetween(a: Pose, b: Pose, share: number): Body['boat'] {
  if (!b.boat) return null;
  if (!a.boat) return b.boat;
  const step = b.boat.step && a.boat.step && a.boat.step.way === b.boat.step.way ? { ...b.boat.step, t: a.boat.step.t + (b.boat.step.t - a.boat.step.t) * share } : b.boat.step;
  const same = a.boat.stroke === b.boat.stroke && a.boat.side === b.boat.side && b.boat.phase >= a.boat.phase;
  if (same) return { ...b.boat, step, phase: a.boat.phase + (b.boat.phase - a.boat.phase) * share };
  return { ...(share < 0.5 ? a.boat : b.boat), step };
}

function bodyFrom(pose: Pose, old: Body): Body {
  const { x, y, z, vx, vy, vz, yaw, mode, grounded, climb, boat, haul, ride, dive, swing } = pose;
  return { ...old, x, y, z, vx, vy, vz, yaw, mode, grounded, climb: climb && { ...climb, ...(climb.perch ? { perch: { ...climb.perch } } : {}) }, boat: boat && { ...boat, step: boat.step && { ...boat.step } }, haul: haul && { ...haul }, ride: ride && { ...ride }, dive: dive && { ...dive }, swing: swing && { ...swing }, airTime: 0, jumpBuffer: 0 };
}
