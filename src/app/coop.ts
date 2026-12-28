/* ================================================================== */
/*  Playing together. Opens and joins rooms, keeps the room's own      */
/*  save, and finds the way back after a lost connection. The game     */
/*  loop asks it a few things each frame; while nobody plays together  */
/*  the answer to all of them is no.                                   */
/* ================================================================== */

import { narrate } from '../sim/config';
import { LOVERS } from '../data/residents';
import { GuestSession } from '../net/guest';
import { HostSession, type GuestStatus } from '../net/host';
import type { Link } from '../net/link';
import type { Order } from '../net/messages';
import { callRoom, newCode, openRoom, readCode, RoomError, type Room } from '../net/peer';
import type { Sighting } from '../sim/combat';
import { randomSeed } from '../sim/rng';
import { deserialize, serialize, type StorageLike } from '../sim/save';
import { flagKey, partnerOf } from '../sim/stats';
import { startTogether } from '../sim/together';
import { CHAR_IDS, type CharId, type GameState, type InputIntent, type WorldEvent } from '../sim/types';
import { createWorld, type World } from '../sim/world';
import { bumpRevision, pushToast, useUi, type CoopView } from './store';

const RECORD = 'two-currents-3d/coop';
const saveKeyOf = (charId: CharId): string => `${RECORD}/${charId}`;

/** How long a line may be silent before the guest gives it up, and how long it then looks for the host before asking what to do. Milliseconds. */
const PATIENCE = { silence: 9000, search: 25000, again: 2500, join: 120000 } as const;
/** This many times "no such room", one after the other, means that the host has really gone. */
const GONE = 2;

interface Kept {
  code: string;
  charId: CharId;
  /** A word only this browser knows. With it, a player gets their own place back. */
  token: string;
  /** Nobody has come yet. */
  waiting?: boolean;
}

export interface CoopHooks {
  /** Makes this the live world. */
  adopt(world: World): void;
  /** The live world, without a staged scene's changes. */
  current(): GameState;
  onEvents(events: WorldEvent[]): void;
  playOpening(charId: CharId): void;
}

/** The room last played in. This tab's own comes first, so that two tabs side by side can be two players. */
function readKept(storage: StorageLike): Kept | null {
  const read = (from: Pick<StorageLike, 'getItem'>): Kept | null => {
    try {
      const raw = JSON.parse(from.getItem(RECORD) ?? 'null') as Partial<Kept> | null;
      const code = typeof raw?.code === 'string' ? readCode(raw.code) : null;
      const charId = CHAR_IDS.find((id) => id === raw?.charId);
      return code && charId && typeof raw?.token === 'string' ? { code, charId, token: raw.token, waiting: raw.waiting === true } : null;
    } catch {
      return null;
    }
  };
  try {
    const own = read(window.sessionStorage);
    if (own) return own;
  } catch {
    // Without it, the browser's last room will do.
  }
  const last = read(storage);
  // A room that is waiting belongs to the tab that opened it.
  return last && { ...last, waiting: false };
}

export class Coop {
  host: HostSession | null = null;
  guest: GuestSession | null = null;
  private room: Room | null = null;
  private kept: Kept | null;
  /** Goes up whenever the player changes their mind. What was under way for an earlier one is dropped. */
  private turn = 0;
  private lostAt = 0;
  private ticker: Worker | null = null;

  constructor(private readonly storage: StorageLike, private readonly hooks: CoopHooks) {
    this.kept = readKept(storage);
    this.show({ last: this.kept?.code ?? null });
    document.addEventListener('visibilitychange', () => void this.stayAwake());
    // A page that closes says so at once. Then a guest can go on with the world without waiting to see.
    window.addEventListener('pagehide', () => {
      if (this.together) this.save(this.hooks.current());
      this.host?.close();
      this.guest?.drop();
    });
  }

  /** In a world for two, whichever side of it. */
  get active(): boolean {
    return this.host !== null && this.playing;
  }

  private get playing(): boolean {
    return useUi.getState().coop.stage === 'playing';
  }

  /** This game only shows a world that runs somewhere else, or did until a moment ago. */
  get away(): boolean {
    const { stage } = useUi.getState().coop;
    return this.guest !== null || stage === 'lost';
  }

  /** Playing with someone, or trying to get back to them. */
  get together(): boolean {
    return this.active || this.away;
  }

  private show(change: Partial<CoopView>): void {
    useUi.setState((ui) => ({ coop: { ...ui.coop, ...change } }));
  }

  private toast(proseId: string, charId: CharId | null): void {
    if (charId) pushToast(narrate(proseId, { partner: LOVERS[charId].name }), 7);
  }

  private keep(code: string, charId: CharId, waiting = false): void {
    const token = this.kept?.token ?? newCode() + newCode();
    this.kept = { code, charId, token, waiting };
    const text = JSON.stringify(this.kept);
    try {
      this.storage.setItem(RECORD, text);
      window.sessionStorage.setItem(RECORD, text);
    } catch {
      // The room still works. Only the way back to it after a reload is lost.
    }
    this.show({ last: code });
  }

  /** The room's own save. It never touches the one-player journey. */
  save(state: GameState): void {
    if (!state.playerChar || !state.other) return;
    try {
      this.storage.setItem(saveKeyOf(state.playerChar), serialize(state));
    } catch {
      return;
    }
  }

  private saved(): GameState | null {
    const text = this.kept && this.storage.getItem(saveKeyOf(this.kept.charId));
    const state = text ? deserialize(text) : null;
    return state?.other ? state : null;
  }

  /* ----------------------------- Opening --------------------------- */

  /** A phone may throw a page away while its player sends the code to the other one. Then the same room is opened again. */
  resume(): void {
    if (this.kept?.waiting) void this.open(this.kept.charId, this.kept.code);
  }

  /** Opens a room and waits in it, as this lover. */
  async open(charId: CharId, wanted?: string): Promise<void> {
    this.stop();
    const { turn } = this;
    this.show({ stage: 'opening', role: 'host', trouble: null, me: charId });
    for (let tries = 0; tries < 3; tries += 1) {
      const code = (tries === 0 && wanted) || newCode();
      try {
        const world = createWorld(startTogether(this.hooks.current(), charId, randomSeed()));
        await this.enter(code, world, false, turn);
        return;
      } catch (error) {
        if (turn !== this.turn) return;
        if (!(error instanceof RoomError) || error.trouble !== 'taken') return this.fail(error);
      }
    }
    this.fail(new RoomError('network'));
  }

  /** Takes the room and starts to host this world in it. `begun`: it was played before. */
  private async enter(code: string, world: World, begun: boolean, turn: number): Promise<void> {
    const waiting: Link[] = [];
    const me = world.state.playerChar as CharId;
    this.kept ??= { code, charId: me, token: newCode() + newCode() };
    const room = await openRoom(code, `${this.kept.token}-${me}`, (link) => (this.host && turn === this.turn ? this.host.accept(link, performance.now()) : waiting.push(link)), () => void this.takenOver(turn));
    if (turn !== this.turn) return room.close();
    this.room = room;
    this.keep(code, me, !begun);
    this.host = new HostSession(world, { onStatus: (status) => this.guestIs(status, world), offstage: () => (world.state.phase === 'menu' ? world.state : this.offstageOf(world)) }, { now: performance.now(), begun });
    this.show({ role: 'host', code, me, partner: this.host.status, trouble: null, stage: begun ? 'playing' : 'waiting' });
    if (begun) this.hooks.adopt(world);
    for (const link of waiting) this.host.accept(link, performance.now());
    this.keepTime();
  }

  /** The world as it is without a staged scene. Until it is the live one, no scene can have touched it. */
  private offstageOf(world: World): GameState {
    return this.playing && this.begun ? this.hooks.current() : world.state;
  }

  private begun = false;

  private guestIs(status: GuestStatus, world: World): void {
    const before = useUi.getState().coop.partner;
    this.show({ partner: status });
    const them = world.state.other?.charId ?? null;
    if (status === 'here' && useUi.getState().coop.stage === 'waiting') {
      this.show({ stage: 'playing' });
      this.keep(this.kept?.code ?? '', world.state.playerChar as CharId);
      this.hooks.adopt(world);
      this.hooks.playOpening(world.state.playerChar as CharId);
      this.toast('toast_coop_joined', them);
    } else if (status === 'here') this.toast(before === 'never' ? 'toast_coop_joined' : 'toast_coop_back', them);
    else if (status === 'away') this.toast('toast_coop_dropped', them);
    else if (status === 'alone') this.toast('toast_coop_alone', them);
  }

  /** This game was cut off, and the other one has gone on with the world and the room. Join it there. */
  private async takenOver(turn: number): Promise<void> {
    if (turn !== this.turn || !this.kept) return;
    await this.search(this.kept.code);
  }

  /* ----------------------------- Joining --------------------------- */

  async join(text: string): Promise<void> {
    const code = readCode(text);
    if (!code) return this.show({ stage: 'off', trouble: 'code' });
    this.stop();
    const { turn } = this;
    this.show({ stage: 'joining', role: 'guest', code, trouble: null });
    const until = performance.now() + PATIENCE.join;
    let trouble: unknown = null;
    while (performance.now() < until) {
      try {
        this.meet(await callRoom(code), code, turn);
        return;
      } catch (error) {
        if (turn !== this.turn) return;
        trouble = error;
      }
      // It may be one's own room, left a while ago with nobody in it.
      const state = this.kept?.code === code ? this.saved() : null;
      if (state) {
        try {
          await this.enter(code, createWorld(state), true, turn);
          return;
        } catch (error) {
          if (turn !== this.turn) return;
          trouble = error;
        }
      }
      // A room on a phone is out of reach while its player is away from the game. Say so, and go on looking.
      this.show({ trouble: trouble instanceof RoomError && trouble.trouble === 'nobody' ? 'nobody' : 'network' });
      await new Promise((resolve) => setTimeout(resolve, PATIENCE.again));
      if (turn !== this.turn) return;
    }
    this.fail(trouble);
  }

  /** The line to the host is up. Says who is calling, and waits for the world. */
  private meet(link: Link, code: string, turn: number): void {
    if (turn !== this.turn) return link.close();
    const token = this.kept?.token ?? newCode() + newCode();
    this.kept ??= { code, charId: 'yara', token };
    const session = new GuestSession(
      link,
      token,
      {
        onWorld: (state, fresh) => {
          const own = this.hooks.current();
          Object.assign(state, { config: own.config, gallery: own.gallery });
          const world = createWorld(state);
          const me = state.playerChar as CharId;
          this.keep(code, me);
          this.show({ stage: 'playing', role: 'guest', me, partner: 'here', trouble: null });
          this.hooks.adopt(world);
          if (fresh) this.hooks.playOpening(me);
          else this.toast('toast_coop_back', partnerOf(me));
          return world;
        },
        onEvents: this.hooks.onEvents,
        onChange: bumpRevision,
        onRefused: (why) => {
          if (this.guest !== session) return;
          this.stop();
          this.show({ stage: this.inWorld() ? 'lost' : 'off', trouble: why });
        },
        onLost: (goodbye) => {
          if (this.guest === session) this.lost(goodbye, turn);
        },
      },
      () => performance.now(),
    );
    this.guest = session;
    this.keepTime();
  }

  private inWorld(): boolean {
    return this.hooks.current().phase !== 'menu' && this.hooks.current().other !== null;
  }

  private lost(goodbye: boolean, turn: number): void {
    this.guest = null;
    if (turn !== this.turn) return;
    if (!this.inWorld()) return this.fail(new RoomError('network'));
    if (goodbye) void this.carryOn();
    else void this.search(useUi.getState().coop.code ?? '');
  }

  /** Looks for the room again. If it is gone, this game takes the world over. */
  async search(code: string): Promise<void> {
    this.stop();
    const { turn } = this;
    this.lostAt = performance.now();
    this.show({ stage: 'lost', role: 'guest', trouble: null, searching: true });
    let gone = 0;
    while (performance.now() - this.lostAt < PATIENCE.search) {
      try {
        this.meet(await callRoom(code), code, turn);
        return;
      } catch (error) {
        if (turn !== this.turn) return;
        gone = error instanceof RoomError && error.trouble === 'nobody' ? gone + 1 : 0;
        if (gone >= GONE) return this.carryOn();
      }
      await new Promise((resolve) => setTimeout(resolve, PATIENCE.again));
      if (turn !== this.turn) return;
    }
    this.show({ searching: false });
  }

  /**
   * The other player's game has gone, so the world goes on in this one. They can come back with the same code.
   * `anyway`: the player does not want to wait for a host who is out of reach but still has the room. Then it is a new room.
   */
  async carryOn(anyway = false): Promise<void> {
    const code = this.kept?.code;
    const current = this.hooks.current();
    if (!code || !current.other) return;
    this.stop();
    const { turn } = this;
    this.show({ stage: 'lost', trouble: null, searching: true });
    const world = createWorld(structuredClone({ ...current, combat: { ...current.combat, animals: {} } }));
    const take = (room: string): Promise<void> => this.enter(room, world, true, turn);
    try {
      await take(code).catch((error: unknown) => {
        const taken = error instanceof RoomError && error.trouble === 'taken' && turn === this.turn;
        return anyway && taken ? take(newCode()) : Promise.reject(error);
      });
      if (turn === this.turn) this.toast('toast_coop_took_over', world.state.other?.charId ?? null);
    } catch (error) {
      if (turn !== this.turn) return;
      // The other one was back sooner.
      if (error instanceof RoomError && error.trouble === 'taken') return this.search(code);
      this.show({ stage: 'lost', trouble: 'network', searching: false });
    }
  }

  retry(): void {
    if (this.kept) void this.search(this.kept.code);
  }

  /* ----------------------------- Leaving --------------------------- */

  private fail(error: unknown): void {
    this.stop();
    this.show({ stage: 'off', trouble: error instanceof RoomError ? (error.trouble === 'taken' ? 'network' : error.trouble) : 'network' });
  }

  /** Lets go of whatever line and room there are. */
  private stop(): void {
    this.turn += 1;
    this.begun = false;
    const { host, guest, room } = this;
    this.host = this.guest = this.room = null;
    host?.close();
    guest?.leave();
    room?.close();
    this.ticker?.terminate();
    this.ticker = null;
    void this.awake?.release().catch(() => undefined);
    this.awake = null;
  }

  /** Leaves the room, or stops waiting for it. The other player keeps the world. */
  leave(): void {
    this.stop();
    if (this.kept?.waiting) this.keep(this.kept.code, this.kept.charId);
    this.show({ stage: 'off', role: null, code: null, trouble: null, searching: false });
  }

  /* ---------------------------- Each frame ------------------------- */

  /** What to do while the page is hidden, when browsers stop drawing. Another player may be relying on this game to go on. */
  onHiddenTick: () => void = () => undefined;

  private awake: WakeLockSentinel | null = null;

  /** Keeps the screen from going dark. On a phone that would stop the game for both. */
  private async stayAwake(): Promise<void> {
    if (document.hidden || (!this.host && !this.guest) || (this.awake && !this.awake.released)) return;
    this.awake = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
    if (!this.host && !this.guest) void this.awake?.release().catch(() => undefined);
  }

  private keepTime(): void {
    void this.stayAwake();
    if (this.ticker) return;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' }));
      this.ticker = new Worker(url);
      URL.revokeObjectURL(url);
      this.ticker.onmessage = () => {
        if (document.hidden) this.onHiddenTick();
      };
    } catch {
      this.ticker = null;
    }
  }

  /** Someone in the room without a world yet still has to be let in. Called every frame. */
  before(now: number): void {
    if (this.host) this.host.before(now);
    this.begun = this.playing;
    const { guest } = this;
    if (guest?.world && guest.silence() > PATIENCE.silence) {
      guest.drop();
      this.lost(false, this.turn);
    }
  }

  /** The guest's share of a frame: send what the player wants, and bring the picture of the world up to now. */
  mirror(intent: InputIntent | null, dt: number, now: number): void {
    this.guest?.frame(intent, dt, now);
  }

  /** A scene has taken this player's screen, or given it back. */
  watching(on: boolean): void {
    const me = this.host && useUi.getState().coop.me;
    if (this.host && me) {
      const { absent } = this.host.world;
      if (on) absent.add(me);
      else absent.delete(me);
    }
    this.guest?.busy(on);
  }

  noteAnimals(seen: Sighting[], now: number): void {
    this.host?.noteAnimals(seen);
    this.guest?.animals(seen, now);
  }

  /** Asks the host for something that is not a movement. True if the host has to be asked at all. */
  order(order: Order): boolean {
    this.guest?.order(order);
    return this.away;
  }

  /** What the panels and the chips show, a few times a second. */
  report(state: GameState): void {
    const { coop } = useUi.getState();
    if (coop.stage !== 'playing' || !state.playerChar || !state.other) return;
    const set = (id: CharId, what: string): boolean => (state.flags[flagKey(id, what)] ?? 0) > 0;
    const [me, them] = [state.playerChar, state.other.charId];
    const playing = state.agents[them].kind === 'player';
    const next = {
      partner: this.guest ? 'here' : coop.partner,
      held: this.guest?.held ?? false,
      slow: (this.guest?.silence() ?? 0) > 1500,
      theyRest: playing && set(them, 'resting') && !set(me, 'resting') && !set(me, 'agrees'),
      iWait: playing && coop.partner === 'here' && set(me, 'resting') && !set(them, 'resting') && !set(them, 'agrees') && state.clock.speed === 1,
    } satisfies Partial<CoopView>;
    if (Object.entries(next).some(([key, value]) => coop[key as keyof CoopView] !== value)) this.show(next);
  }
}
