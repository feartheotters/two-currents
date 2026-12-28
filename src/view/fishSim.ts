/* ================================================================== */
/*  How the river's animals move. Schools of small fish that snake     */
/*  along behind a leader, scatter from a wader and close up again;    */
/*  tucunaré that cruise in threes; pirarucu that come up to breathe;  */
/*  rays that glide over the bed of the shallows; turtles that drift   */
/*  with their heads out and go under when anyone comes near.          */
/*  No three.js here: it runs in tests. Nothing in the story depends   */
/*  on it, so it is not saved.                                         */
/* ================================================================== */

import { ROUTES } from '../data/places';
import { getLayout } from '../sim/layout';
import { pointAlong, polylineLength } from '../sim/math';
import { groundHeight } from '../sim/terrain';
import { waterOf } from '../sim/useObjects';

export type SwimmerKind = 'small' | 'tucunare' | 'pirarucu' | 'ray' | 'turtle';

/** One animal as the view needs it this frame. */
export interface Swimmer {
  x: number;
  y: number;
  z: number;
  /** Yaw: the way it points is (sin, cos). */
  heading: number;
  /** Nose up, in radians. */
  pitch: number;
  /** How fast the tail or wings beat, and how hard the body is bent into a turn. */
  beat: number;
  bend: number;
  phase: number;
  size: number;
}

/** The water this frame, and who is in or beside it. */
export interface Pond {
  time: number;
  dt: number;
  level: number;
  /** Someone wading, swimming or paddling. Fish keep clear. */
  threat: { x: number; z: number } | null;
  /** A float on the water. Small fish gather under it. */
  lure: { x: number; z: number } | null;
  /** Called when something breaks the surface. */
  ring(x: number, z: number, size: number): void;
  splash(x: number, z: number): void;
}

/** A repeatable number from 0 to 1. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const depthAt = (x: number, z: number, level: number): number => level - groundHeight(x, z);
const turnToward = (from: number, to: number, most: number): number => {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-most, Math.min(most, delta));
};

interface Range {
  /** Depth of water it will swim in, in metres. */
  shallowest: number;
  deepest: number;
  /** How far it strays from home. */
  roam: number;
  cruise: number;
  dash: number;
  /** How near a wader may come. */
  wary: number;
  turn: number;
}

/** Something that wanders from point to point through water of the right depth, and bolts from a threat. */
class Roamer {
  x: number;
  z: number;
  heading: number;
  speed = 0;
  /** 1 just after a fright, falling back to 0. */
  fright = 0;
  /** How hard it is turning, for bending the body. */
  turning = 0;
  private goal: { x: number; z: number } | null = null;
  private patience = 0;
  private picks = 0;
  /** No water that suits it anywhere near: it is not drawn until the flood brings some. */
  stranded = false;
  private lookAgain = 0;

  constructor(readonly home: { x: number; z: number }, readonly range: Range, protected readonly seed: number) {
    this.x = home.x;
    this.z = home.z;
    this.heading = hash(seed) * Math.PI * 2;
  }

  protected fits(x: number, z: number, level: number): boolean {
    const depth = depthAt(x, z, level);
    return depth >= this.range.shallowest && depth <= this.range.deepest;
  }

  private pick(level: number, from: { x: number; z: number }, reach: number, toward: number | null): void {
    for (let i = 0; i < 10; i += 1) {
      this.picks += 1;
      const angle = toward === null ? hash(this.seed + this.picks * 1.7) * Math.PI * 2 : toward + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5;
      const far = reach * (toward === null ? 0.25 + 0.75 * hash(this.seed + this.picks * 3.1) : 1);
      const spot = { x: from.x + Math.sin(angle) * far, z: from.z + Math.cos(angle) * far };
      if (!this.fits(spot.x, spot.z, level)) continue;
      this.goal = spot;
      return;
    }
    this.goal = null;
  }

  /** Moves on a step. Returns true if it took fright this frame. */
  roam(pond: Pond, lure: { x: number; z: number } | null = null): boolean {
    const { dt, level, threat } = pond;
    const { range } = this;
    let startled = false;
    if (this.stranded) {
      this.lookAgain -= dt;
      if (this.lookAgain <= 0) this.rescue(level);
      return false;
    }
    this.patience -= dt;
    const scared = threat !== null && Math.hypot(threat.x - this.x, threat.z - this.z) < range.wary;
    if (scared && threat && this.fright < 0.6) {
      startled = this.fright < 0.2;
      this.fright = 1;
      this.pick(level, this, 9, Math.atan2(this.x - threat.x, this.z - threat.z));
      this.patience = 2.5;
    } else if (lure && this.fright < 0.1 && this.fits(lure.x, lure.z, level)) {
      this.goal = Math.hypot(lure.x - this.x, lure.z - this.z) > 0.7 ? lure : null;
      this.patience = 1;
    } else if (!this.goal || this.patience <= 0 || Math.hypot(this.goal.x - this.x, this.goal.z - this.z) < 0.5) {
      // Home may have dried out, or flooded too deep. Then anywhere nearby that suits will do.
      const base = this.fits(this.home.x, this.home.z, level) ? this.home : this;
      this.pick(level, base, range.roam, null);
      this.patience = 3 + hash(this.seed + this.picks) * 6;
    }
    this.fright = Math.max(0, this.fright - dt * 0.55);
    const wanted = this.goal ? Math.atan2(this.goal.x - this.x, this.goal.z - this.z) : this.heading;
    const before = this.heading;
    this.heading = turnToward(this.heading, wanted, range.turn * (1 + this.fright * 2) * dt);
    this.turning += ((this.heading - before) / Math.max(dt, 1e-3) - this.turning) * Math.min(1, dt * 6);
    // Small fish swim in bursts: a few quick beats, then a glide.
    const burst = 0.55 + 0.75 * Math.max(0, Math.sin(pond.time * 1.4 + this.seed));
    const target = this.goal ? range.cruise * burst + (range.dash - range.cruise) * this.fright : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 3.5);
    const [nx, nz] = [this.x + Math.sin(this.heading) * this.speed * dt, this.z + Math.cos(this.heading) * this.speed * dt];
    if (this.fits(nx, nz, level)) [this.x, this.z] = [nx, nz];
    else {
      // The bank, or the deep. Turn away and think again.
      this.goal = null;
      this.speed *= 0.5;
      if (!this.fits(this.x, this.z, level)) this.rescue(level);
    }
    return startled;
  }

  /** The water has left it behind, or drowned its shallows: go to the nearest water that suits. */
  private rescue(level: number): void {
    this.stranded = false;
    for (const from of [this, this.home]) {
      if (this.fits(from.x, from.z, level)) return void ([this.x, this.z] = [from.x, from.z]);
      for (let r = 2; r < 40; r += 2) {
        for (let i = 0; i < 10; i += 1) {
          const angle = (i / 10) * Math.PI * 2 + r;
          const spot = { x: from.x + Math.sin(angle) * r, z: from.z + Math.cos(angle) * r };
          if (this.fits(spot.x, spot.z, level)) return void ([this.x, this.z] = [spot.x, spot.z]);
        }
      }
    }
    // Nothing yet. Wait for the water, and look again in a while.
    this.stranded = true;
    this.lookAgain = 4 + hash(this.seed + level) * 3;
  }
}

/* ------------------------------ Schools ---------------------------- */

const TRAIL = 72;
const TRAIL_STEP = 0.05;

interface Follower {
  /** Seconds behind the leader, metres to one side, and metres deeper than the school. */
  delay: number;
  side: number;
  deep: number;
  phase: number;
}

/** A leader nobody sees, and fish that follow the path it has just swum, each a little behind and to one side. */
export class School extends Roamer {
  private readonly trail = new Float32Array(TRAIL * 3);
  private head = 0;
  private since = 0;
  private readonly followers: Follower[];
  private leap: { who: number; at: number } | null = null;
  /** Fright, eased, so the school opens out over a few frames. */
  private burst = 0;
  private readonly sizes: number[];
  private nextLeap: number;
  readonly swimmers: Swimmer[];

  constructor(home: { x: number; z: number }, range: Range, seed: number, count: number, size: number, private readonly swimDepth: number, private readonly leaps: boolean) {
    super(home, range, seed);
    this.followers = Array.from({ length: count }, (_, i) => ({ delay: 0.15 + hash(seed + i * 2.3) * (count > 4 ? 2.6 : 1.4), side: (hash(seed + i * 5.1) - 0.5) * (count > 4 ? 1.5 : 1.1), deep: hash(seed + i * 7.7) * 0.3, phase: hash(seed + i * 9.3) * 6.283 }));
    this.swimmers = this.followers.map((f) => ({ x: home.x, y: 0, z: home.z, heading: this.heading, pitch: 0, beat: 8, bend: 0, phase: f.phase, size: size * (0.8 + hash(seed + f.phase) * 0.4) }));
    this.sizes = this.swimmers.map((fish) => fish.size);
    for (let i = 0; i < TRAIL; i += 1) this.trail.set([home.x, home.z, this.heading], i * 3);
    this.nextLeap = 6 + hash(seed) * 20;
  }

  private past(seconds: number): [number, number, number] {
    const back = Math.min(TRAIL - 2, seconds / TRAIL_STEP);
    const i = Math.floor(back);
    const t = back - i;
    const a = ((this.head - i + TRAIL * 2) % TRAIL) * 3;
    const b = ((this.head - i - 1 + TRAIL * 2) % TRAIL) * 3;
    const { trail } = this;
    return [trail[a] + (trail[b] - trail[a]) * t, trail[a + 1] + (trail[b + 1] - trail[a + 1]) * t, trail[a + 2] + Math.atan2(Math.sin(trail[b + 2] - trail[a + 2]), Math.cos(trail[b + 2] - trail[a + 2])) * t];
  }

  update(pond: Pond): void {
    const startled = this.roam(pond, this.leaps ? pond.lure : null);
    this.burst += (this.fright - this.burst) * Math.min(1, pond.dt * 5);
    this.since += pond.dt;
    while (this.since >= TRAIL_STEP) {
      this.since -= TRAIL_STEP;
      this.head = (this.head + 1) % TRAIL;
      this.trail.set([this.x, this.z, this.heading], this.head * 3);
    }
    const { level, time } = pond;
    const bed = groundHeight(this.x, this.z);
    // When startled, the school bursts open, then closes up again.
    const spread = 1 + this.burst * 1.6;
    this.followers.forEach((f, i) => {
      const [x, z, heading] = this.past(f.delay / (1 + this.burst));
      const drift = Math.sin(time * 0.7 + f.phase) * 0.12;
      const out = this.swimmers[i];
      out.x = x + Math.cos(heading) * (f.side + drift) * spread;
      out.z = z - Math.sin(heading) * (f.side + drift) * spread;
      out.y = Math.max(bed + 0.07, level - this.swimDepth - f.deep);
      out.heading = heading + Math.sin(time * 1.9 + f.phase) * 0.12;
      out.pitch = Math.sin(time * 1.3 + f.phase * 2) * 0.08;
      out.beat = 5 + this.speed * 9;
      out.bend = Math.max(-1, Math.min(1, this.turning * 0.35));
      out.size = this.stranded ? 0 : this.sizes[i];
    });
    if (!this.leaps) return;
    // Now and then one clears the water: when frightened, or after flies at first and last light.
    this.nextLeap -= pond.dt;
    if (!this.leap && !this.stranded && (startled || this.nextLeap <= 0)) {
      const who = Math.floor(hash(this.seed + time) * this.followers.length);
      this.leap = { who, at: time };
      this.nextLeap = 9 + hash(this.seed + time * 1.3) * 26;
      pond.ring(this.swimmers[who].x, this.swimmers[who].z, 0.45);
    }
    if (this.leap) {
      // It goes up and ahead of its place in the school, and the school has caught it up by the time it lands.
      const t = time - this.leap.at;
      const out = this.swimmers[this.leap.who];
      const [up, ahead] = [2.5, 1.5];
      const air = (2 * up) / 9.8;
      const lead = ahead * t * Math.max(0, 1 - t / air);
      const y = up * t - 4.9 * t * t;
      out.x += Math.sin(out.heading) * lead;
      out.z += Math.cos(out.heading) * lead;
      out.y = Math.max(out.y, level - 0.05 + y);
      out.pitch = Math.atan2(up - 9.8 * t, ahead);
      out.beat = 22;
      if (t >= air) {
        pond.ring(out.x, out.z, 0.55);
        this.leap = null;
      }
    }
  }
}

/* ------------------------------ Pirarucu --------------------------- */

/** The great fish of the river. It breathes air, so every minute or so it comes up, rolls its back out of the water, and goes down again. */
export class Pirarucu extends Roamer {
  readonly swimmer: Swimmer;
  private breath: number;
  /** Seconds into a breath, or -1 between breaths. */
  private rising = -1;
  /** How many times it has come up. */
  breaths = 0;
  private readonly length: number;

  constructor(home: { x: number; z: number }, range: Range, seed: number) {
    super(home, range, seed);
    this.swimmer = { x: home.x, y: 0, z: home.z, heading: this.heading, pitch: 0, beat: 2, bend: 0, phase: hash(seed) * 6, size: 1.7 + hash(seed * 3) * 0.5 };
    this.length = this.swimmer.size;
    this.breath = 12 + hash(seed) * 40;
  }

  update(pond: Pond): void {
    this.roam(pond);
    this.swimmer.size = this.stranded ? 0 : this.length;
    const { dt, level, time } = pond;
    this.breath -= dt;
    if (this.rising < 0 && this.breath <= 0) this.rising = 0;
    let lift = 0;
    if (this.rising >= 0) {
      this.rising += dt;
      // Up for a second and a half, a second at the top, down for two.
      lift = this.rising < 1.5 ? this.rising / 1.5 : this.rising < 2.5 ? 1 : Math.max(0, 1 - (this.rising - 2.5) / 2);
      if (this.rising >= 1.5 && this.rising - dt < 1.5) {
        this.breaths += 1;
        pond.ring(this.x, this.z, 2.2);
        pond.splash(this.x, this.z);
      }
      if (this.rising > 4.5) {
        this.rising = -1;
        this.breath = 45 + hash(this.seed + time) * 50;
      }
    }
    const out = this.swimmer;
    const cruise = Math.min(1.1, Math.max(0.3, depthAt(this.x, this.z, level) * 0.5));
    const smooth = lift * lift * (3 - 2 * lift);
    out.x = this.x;
    out.z = this.z;
    // At the top of the roll, the back is a hand's breadth out of the water.
    out.y = level - cruise + (cruise - 0.02 * out.size) * smooth;
    out.heading = this.heading;
    out.pitch = this.rising >= 0 ? (this.rising < 1.5 ? 0.28 : this.rising < 2.5 ? 0 : -0.3) * Math.sin(Math.min(1, lift) * Math.PI * 0.5 + 0.2) : Math.sin(time * 0.4 + out.phase) * 0.04;
    out.beat = 1.6 + this.speed * 3;
    out.bend = Math.max(-1, Math.min(1, this.turning * 0.8));
  }
}

/* -------------------------------- Rays ----------------------------- */

/** Flat on the sand of the shallows, sliding along a finger above the bed. */
export class Ray extends Roamer {
  readonly swimmer: Swimmer;
  private readonly width: number;

  constructor(home: { x: number; z: number }, range: Range, seed: number) {
    super(home, range, seed);
    this.width = 0.42 + hash(seed * 5) * 0.2;
    this.swimmer = { x: home.x, y: 0, z: home.z, heading: this.heading, pitch: 0, beat: 2, bend: 0, phase: hash(seed) * 6, size: this.width };
  }

  update(pond: Pond): void {
    this.roam(pond);
    const out = this.swimmer;
    out.size = this.stranded ? 0 : this.width;
    out.x = this.x;
    out.z = this.z;
    out.y = groundHeight(this.x, this.z) + 0.05;
    out.heading = this.heading;
    out.beat = 1.2 + this.speed * 5;
    out.bend = 0;
  }
}

/* ------------------------------ Turtles ---------------------------- */

/** Drifts at the surface with its head out. Goes under when anyone comes near, and comes up somewhere else. */
export class Turtle extends Roamer {
  readonly swimmer: Swimmer;
  /** 0 at the surface, 1 well under. */
  under = 0;
  private hidden = 0;
  private readonly length: number;

  constructor(home: { x: number; z: number }, range: Range, seed: number) {
    super(home, range, seed);
    this.length = 0.3 + hash(seed * 7) * 0.12;
    this.swimmer = { x: home.x, y: 0, z: home.z, heading: this.heading, pitch: 0, beat: 1.5, bend: 0, phase: hash(seed) * 6, size: this.length };
  }

  update(pond: Pond): void {
    const startled = this.roam(pond);
    if (startled) {
      this.hidden = 7 + hash(this.seed + pond.time) * 8;
      pond.ring(this.x, this.z, 0.7);
    }
    this.hidden -= pond.dt;
    const before = this.under;
    this.under = Math.max(0, Math.min(1, this.under + (this.hidden > 0 ? pond.dt * 1.4 : -pond.dt * 0.6)));
    if (before > 0 && this.under === 0) pond.ring(this.x, this.z, 0.5);
    const out = this.swimmer;
    out.size = this.stranded ? 0 : this.length;
    out.x = this.x;
    out.z = this.z;
    out.y = pond.level - 0.035 + Math.sin(pond.time * 1.1 + out.phase) * 0.012 - this.under * 0.75;
    out.heading = this.heading;
    out.pitch = -this.under * 0.35;
    out.beat = 1.2 + this.speed * 6;
  }
}

/* ------------------------------- River ----------------------------- */

const RANGES: Record<SwimmerKind, Range> = {
  small: { shallowest: 0.35, deepest: 30, roam: 9, cruise: 0.5, dash: 3.2, wary: 4.5, turn: 2.2 },
  tucunare: { shallowest: 0.6, deepest: 30, roam: 16, cruise: 0.55, dash: 3.6, wary: 5, turn: 1.6 },
  pirarucu: { shallowest: 1.2, deepest: 30, roam: 28, cruise: 0.45, dash: 2.4, wary: 4, turn: 0.7 },
  ray: { shallowest: 0.2, deepest: 2.6, roam: 12, cruise: 0.3, dash: 3.4, wary: 3, turn: 1.4 },
  turtle: { shallowest: 0.5, deepest: 30, roam: 14, cruise: 0.22, dash: 0.9, wary: 9, turn: 0.9 },
};

/** Points along the canoe ways, which are water at any stage of the flood. */
function openWater(count: number): Array<{ x: number; z: number }> {
  const ways = [ROUTES.river_run, ROUTES.igapo_channel];
  return Array.from({ length: count }, (_, i) => {
    const way = ways[i % ways.length];
    const p = pointAlong(way, polylineLength(way) * (0.08 + 0.84 * hash(i * 3.3 + 1)));
    return { x: p.x + (hash(i * 5.9) - 0.5) * 16, z: p.z + (hash(i * 7.1) - 0.5) * 16 };
  });
}

/** Farther off than this, in metres, nobody sees how a fish moves. A school reaches a few metres from its leader. */
const NOTICED = 100;
const TURNS = 6;

export class River {
  readonly schools: School[] = [];
  readonly trios: School[] = [];
  readonly pirarucu: Pirarucu[] = [];
  readonly rays: Ray[] = [];
  readonly turtles: Turtle[] = [];
  private readonly all: ReadonlyArray<School | Pirarucu | Ray | Turtle>;

  constructor() {
    const objects = getLayout().objects;
    const stakes = objects.filter((object) => object.type === 'fishing_spot').map(waterOf);
    const beds = objects.filter((object) => object.type === 'shell_bed' || object.type === 'shell_pen');
    const open = openWater(14);
    // A school off every fishing stake, and more out in the river. Two off the busy ones.
    [...stakes, ...stakes.slice(0, 3), ...open.slice(0, 5)].forEach((home, i) => this.schools.push(new School(home, RANGES.small, 11 + i * 17, 26, 0.17, 0.18, true)));
    [...stakes.slice(0, 4), ...open.slice(5, 8)].forEach((home, i) => this.trios.push(new School(home, RANGES.tucunare, 301 + i * 13, 3, 0.46, 0.55, false)));
    open.slice(8, 12).forEach((home, i) => this.pirarucu.push(new Pirarucu(home, RANGES.pirarucu, 501 + i * 7)));
    beds.forEach((bed, i) => this.rays.push(new Ray(bed, RANGES.ray, 701 + i * 3)));
    [...stakes.slice(1, 5), ...open.slice(12, 14)].forEach((home, i) => this.turtles.push(new Turtle(home, RANGES.turtle, 901 + i * 5)));
    this.all = [...this.schools, ...this.trios, ...this.pirarucu, ...this.rays, ...this.turtles];
  }

  /** How many animals there are in the water. */
  get count(): number {
    return [...this.schools, ...this.trios].reduce((sum, school) => sum + school.swimmers.length, 0) + this.pirarucu.length + this.rays.length + this.turtles.length;
  }

  private frame = 0;

  /** With an `eye`, those too far from it to be seen move on in turns, some each frame, and make up for the time between. */
  update(pond: Pond, eye?: { x: number; z: number }): void {
    this.frame += 1;
    const slow: Pond = { ...pond, dt: Math.min(pond.dt * TURNS, 0.1) };
    this.all.forEach((one, i) => {
      if (!eye || Math.hypot(one.x - eye.x, one.z - eye.z) < NOTICED) one.update(pond);
      else if ((this.frame + i) % TURNS === 0) one.update(slow);
    });
  }

  /** Every animal of a kind, for drawing. */
  of(kind: SwimmerKind): Swimmer[] {
    if (kind === 'small') return this.schools.flatMap((school) => school.swimmers);
    if (kind === 'tucunare') return this.trios.flatMap((school) => school.swimmers);
    if (kind === 'pirarucu') return this.pirarucu.map((fish) => fish.swimmer);
    if (kind === 'ray') return this.rays.map((ray) => ray.swimmer);
    return this.turtles.map((turtle) => turtle.swimmer);
  }
}
