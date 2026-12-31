/* ================================================================== */
/*  The host's side. This game runs the one simulation there is. The   */
/*  guest's intents go into the second player's inbox, just as the     */
/*  local player's go into the first; what comes of it goes back as    */
/*  snapshots, changes and events.                                     */
/* ================================================================== */

import { clearLayer, setLayer, setUndressed } from '../sim/appearance';
import { noteAnimals, type Sighting } from '../sim/combat';
import { isDown } from '../sim/fighters';
import { setPin } from '../sim/mapping';
import { hasPath } from '../sim/mover';
import { asPlayer, fromOtherSide, IDLE_INTENT } from '../sim/players';
import { deserialize, serialize } from '../sim/save';
import { follow } from '../sim/goals';
import { beginStory } from '../sim/story';
import { handBack, settleScene, takeOver } from '../sim/together';
import type { CharId, GameState, WorldEvent } from '../sim/types';
import type { World } from '../sim/world';
import { Joiner, pieces, type Link } from './link';
import { BUILD, readFromGuest, type Asked, type FromHost, type Order } from './messages';
import { Sharer } from './patch';
import { encode, type Led, type Pose } from './snapshot';

export const RATES = {
  /** Milliseconds between snapshots, and between lots of changes. */
  snapshot: 50,
  changes: 100,
  /** With no word from the guest for this long, their person stops walking; and for this long, the line counts as dead. */
  quiet: 600,
  dead: 9000,
  /** How long their person stands and waits before going on alone. */
  waits: 60000,
} as const;

/** `never`: nobody has come yet. `away`: gone, and waited for. `alone`: gone so long that their person goes on without them. */
export type GuestStatus = 'never' | 'here' | 'away' | 'alone';

export interface HostHooks {
  onStatus(status: GuestStatus): void;
  /** The world without a staged scene's changes, which are for one screen only. */
  offstage(state: GameState): GameState;
}

export class HostSession {
  status: GuestStatus;
  /** Who the guest is, told by a word only their browser knows. Kept so that they, and nobody else, get their place back. */
  token: string | null;
  private readonly charId: CharId;
  private link: Link | null = null;
  private sharer: Sharer | null = null;
  private readonly names = new Map<string, number>();
  private newNames: Record<string, number> | null = null;
  private seq = 0;
  private heardAt = 0;
  private goneAt: number;
  private newest = 0;
  private ack = 0;
  private ackAge = 0;
  private busy = false;
  private idle = true;
  private holding = false;
  private heldAt = 0;
  /** What happened this frame. It is told after the changes it made, so the guest's world already shows them. */
  private readonly outbox: WorldEvent[] = [];
  private sentAt = { snapshot: 0, changes: 0 };
  private seen: { at: number; animals: Sighting[] } = { at: 0, animals: [] };
  /** Scenes the guest has been shown and not yet answered for. */
  private readonly shown = new Map<string, number>();

  /** `waitsFrom` is when the wait for the guest begins, for a world that already had one. */
  constructor(readonly world: World, private readonly hooks: HostHooks, options: { token?: string | null; now: number; begun: boolean }) {
    const { other } = world.state;
    if (!other) throw new Error('This world has only one player.');
    this.charId = other.charId;
    this.token = options.token ?? null;
    this.goneAt = options.now;
    this.status = !options.begun ? 'never' : world.state.agents[other.charId].kind === 'player' ? 'away' : 'alone';
    world.absent.add(this.charId);
    world.transport.onMessage((msg) => {
      if (msg.kind === 'events') this.tell(msg.events);
    });
  }

  get connected(): boolean {
    return this.link !== null;
  }

  private setStatus(status: GuestStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.hooks.onStatus(status);
  }

  private send(message: FromHost, link = this.link): void {
    if (link) for (const piece of pieces(JSON.stringify(message))) link.sure(piece);
  }

  /* ---------------------------- The line --------------------------- */

  /** Someone has called. They are let in once they have said who they are. */
  accept(link: Link, now: number): void {
    const joiner = new Joiner();
    link.onMessage = (piece) => {
      if (typeof piece !== 'string') return;
      const text = joiner.take(piece);
      const asked = text === null ? null : readFromGuest(text);
      if (!asked) return;
      if (asked.k === 'hello') this.greet(link, asked, this.clockAt);
      else if (link === this.link) this.hear(asked);
    };
    link.onClose = () => {
      if (link === this.link) this.lose(this.clockAt, false);
    };
    this.clockAt = Math.max(this.clockAt, now);
  }

  /** The time of the last frame. Messages come in between frames. */
  private clockAt = 0;

  private greet(link: Link, { build, token }: Extract<Asked, { k: 'hello' }>, now: number): void {
    const refuse = (why: 'version' | 'full'): void => {
      this.send({ k: 'refuse', why }, link);
      setTimeout(() => link.close(), 1500);
    };
    if (build !== BUILD) return refuse('version');
    const known = this.token === null || this.token === token;
    if (!token || (!known && this.status !== 'alone')) return refuse('full');
    const before = this.link;
    this.link = link;
    if (before && before !== link) before.close();
    this.token = token;
    const fresh = this.status === 'never';
    this.newest = this.ack = this.ackAge = 0;
    this.heardAt = now;
    this.busy = false;
    this.idle = true;
    this.holding = false;
    this.shown.clear();
    if (fresh) this.shown.set(`opening_${this.charId}`, 1);
    handBack(this.world, this.charId);
    this.world.absent.delete(this.charId);
    const state = this.hooks.offstage(this.world.state);
    const theirSide = fromOtherSide(state);
    const roused = Object.entries(theirSide.combat.animals).filter(([, { mode }]) => mode !== 'calm');
    const whole = serialize({ ...theirSide, combat: { ...theirSide.combat, animals: Object.fromEntries(roused) } });
    // A save leaves some things out. Changes are counted from what the guest will make of it, so those follow at once.
    const theirs = deserialize(whole);
    this.sharer = new Sharer(theirs ? fromOtherSide(theirs) : state);
    this.poses(state);
    this.newNames = null;
    this.outbox.length = 0;
    this.sentAt = { snapshot: 0, changes: 0 };
    this.send({ k: 'full', state: whole, fresh, names: Object.fromEntries(this.names) });
    this.setStatus('here');
  }

  private lose(now: number, forGood: boolean): void {
    this.link = null;
    this.sharer = null;
    this.goneAt = now;
    this.world.second.inbox.length = 0;
    this.world.absent.add(this.charId);
    if (forGood) this.leaveToThemselves();
    else this.setStatus('away');
  }

  private leaveToThemselves(): void {
    takeOver(this.world, this.charId);
    this.setStatus('alone');
  }

  /** Says goodbye. The guest's game takes the world over from here. */
  close(): void {
    const { link } = this;
    this.send({ k: 'bye' });
    this.link = null;
    if (link) setTimeout(() => link.close(), 400);
  }

  /* ---------------------------- Listening -------------------------- */

  private hear(asked: Asked): void {
    this.heardAt = this.clockAt;
    const { world, charId } = this;
    switch (asked.k) {
      case 'intent':
        return this.steer(asked);
      case 'animals':
        this.seen = { at: this.clockAt, animals: asked.seen };
        return;
      case 'busy':
        this.busy = asked.on;
        return;
      case 'seen': {
        // Only what they were really shown counts, and only once each time.
        const times = this.shown.get(asked.sceneId) ?? 0;
        if (times <= 0) return;
        this.shown.set(asked.sceneId, times - 1);
        asPlayer(world, charId, () => settleScene(world.state, asked.sceneId, charId, asked.choices));
        return;
      }
      case 'order':
        asPlayer(world, charId, () => this.follow(asked.order));
        return;
      case 'bye':
        return this.lose(this.clockAt, true);
      default:
    }
  }

  private steer({ seq, acts, intent }: Extract<Asked, { k: 'intent' }>): void {
    const { second } = this.world;
    if (seq > this.newest) {
      this.newest = seq;
      this.idle = false;
      second.inbox.push(intent);
    } else if (acts) {
      // Late, so newer steering stands. What it asks for is still done.
      const { move, look, sprint, sink } = second.inbox[second.inbox.length - 1] ?? second.held;
      second.inbox.unshift({ ...intent, move, look, sprint, sink });
    }
  }

  private follow(order: Order): void {
    const { state } = this.world;
    if (order.do === 'pin') setPin(state.map, order.at);
    else if (order.do === 'undress') setUndressed(state, this.charId, order.on);
    else if (order.do === 'goOn') beginStory(state);
    else if (order.do === 'follow') follow(state, this.charId, order.road);
    else if (order.garment) setLayer(state, this.charId, order.layer, order.garment);
    else clearLayer(state, this.charId, order.layer);
  }

  /* ----------------------------- Telling --------------------------- */

  private tell(events: readonly WorldEvent[]): void {
    if (!this.link) return;
    const theirs = events.filter((event) => !event.for || event.for === this.charId);
    for (const { type, sceneId } of theirs) if (sceneId && (type === 'scene' || type === 'ending')) this.shown.set(sceneId, (this.shown.get(sceneId) ?? 0) + 1);
    this.outbox.push(...theirs);
  }

  private nameOf(id: string): number {
    let n = this.names.get(id);
    if (n === undefined) {
      n = this.names.size + 1;
      this.names.set(id, n);
      this.newNames = { ...this.newNames, [id]: n };
    }
    return n;
  }

  private poses(state: GameState): Pose[] {
    const people = Object.values(state.agents).map(({ id, body, anim }): Pose => ({ n: this.nameOf(id), x: body.x, y: body.y, z: body.z, yaw: body.yaw, vx: body.vx, vy: body.vy, vz: body.vz, mode: body.mode, grounded: body.grounded, anim, climb: body.mode === 'climb' ? body.climb ?? null : null, boat: body.mode === 'canoe' ? body.boat ?? null : null, haul: body.haul ?? null, ride: body.mode === 'ride' ? body.ride ?? null : null, dive: body.dive ?? null, swing: body.mode === 'swing' ? body.swing ?? null : null }));
    const hunted = Object.entries(state.combat.animals)
      .filter(([, { mode }]) => mode !== 'calm' && mode !== 'gone')
      .map(([id, { x, y, z, yaw }]): Pose => ({ n: this.nameOf(id), x, y, z, yaw, vx: 0, vy: 0, vz: 0, mode: 'foot', grounded: true, anim: 'idle', climb: null }));
    return [...people, ...hunted];
  }

  private led(): Led {
    const { state, second, absent } = this.world;
    const agent = state.agents[this.charId];
    const move = state.combat.moves[agent.id];
    if (absent.has(agent.id) || isDown(state, agent.id) || (move?.kind === 'strike' && move.until > state.clock.seconds) || agent.body.boat?.step || agent.body.haul) return 'held';
    const busy = hasPath(agent) || Boolean(agent.body.boat?.ashore) || agent.pending !== null || state.other?.engage || second.travel || ((agent.task.kind === 'wait' || agent.task.kind === 'rest') && agent.task.until > state.clock.seconds);
    return busy ? 'led' : 'free';
  }

  /* ----------------------------- Each frame ------------------------ */

  /** Animals near either player. Where both see the same one, the host's is the one that counts. */
  noteAnimals(own: readonly Sighting[]): void {
    const ids = new Set(own.map(({ id }) => id));
    const theirs = this.link && this.clockAt - this.seen.at < 1500 ? this.seen.animals.filter(({ id }) => !ids.has(id)) : [];
    noteAnimals(this.world.state, [...own, ...theirs]);
  }

  /** Before the world is stepped. */
  before(now: number): void {
    this.clockAt = now;
    const { world, charId } = this;
    if (this.link && now - this.heardAt > RATES.dead) {
      const { link } = this;
      this.lose(now, false);
      link.close();
    }
    if (!this.link) {
      if (this.status === 'away' && now - this.goneAt > RATES.waits) this.leaveToThemselves();
      return;
    }
    if (this.busy) world.absent.add(charId);
    else world.absent.delete(charId);
    if (!this.idle && now - this.heardAt > RATES.quiet) {
      this.idle = true;
      world.second.inbox.push({ ...IDLE_INTENT, look: world.second.held.look });
    }
  }

  /** After each step of the world, `ms` long. */
  stepped(ms: number): void {
    if (this.ack !== this.newest) {
      this.ack = this.newest;
      this.ackAge = 0;
    }
    this.ackAge += ms;
  }

  private sendChanges(now: number): void {
    this.sentAt.changes = now;
    const state = this.hooks.offstage(this.world.state);
    const ops = this.sharer?.changes(state) ?? [];
    for (const id of Object.keys(state.agents)) this.nameOf(id);
    for (const [id, { mode }] of Object.entries(state.combat.animals)) if (mode !== 'calm') this.nameOf(id);
    if (ops.length > 0 || this.newNames) this.send({ k: 'patch', ops, ...(this.newNames ? { names: this.newNames } : {}) });
    this.newNames = null;
    if (this.outbox.length > 0) this.send({ k: 'events', events: this.outbox.splice(0) });
  }

  /** At the end of a frame. `at` is the moment the world has got to, on the clock both games go by. `still`: a scene has stopped the world. */
  after(now: number, at: number, still: boolean): void {
    if (!this.link || !this.sharer) return;
    if (this.outbox.length > 0 || (!still && now - this.sentAt.changes >= RATES.changes)) this.sendChanges(now);
    // Said again now and then, so the guest knows the line is alive.
    if (still !== this.holding || (still && now - this.heldAt > 2000)) {
      this.holding = still;
      this.heldAt = now;
      this.send({ k: 'hold', on: still });
    }
    if (still) return;
    const { state } = this.world;
    if (now - this.sentAt.snapshot >= RATES.snapshot) {
      this.sentAt.snapshot = now;
      this.seq += 1;
      const { hours, seconds, speed } = state.clock;
      this.link.quick(encode({ seq: this.seq, at, hours, seconds, speed, ack: this.ack, ackAge: this.ackAge, led: this.led(), poses: this.poses(state) }));
    }
  }
}
