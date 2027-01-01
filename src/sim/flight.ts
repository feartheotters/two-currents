/* ================================================================== */
/*  How a bird flies. Wings only hold it up while air goes over them,  */
/*  so in the air it never stops. It turns by banking, and the faster  */
/*  it goes the wider it turns. Height is traded for speed and back,   */
/*  and only beating its wings adds to the two together. The numbers   */
/*  of each bird are in data/flight.ts. Nothing here knows of riders,  */
/*  ground or trees.                                                   */
/* ================================================================== */

import type { Wings } from '../data/flight';
import { approach, clamp } from './math';

const G = 9.81;
/** Kilograms in a cubic metre of warm air near the sea. */
const AIR = 1.18;

export interface Flight {
  /** Along the way it is going, in m/s. */
  speed: number;
  /** Up, in m/s. */
  vy: number;
  /** Radians a second, + to the left. */
  turn: number;
}

/** What the bird, or its rider, would like. */
export interface Course {
  turn: number;
  climb: number;
  speed: number;
  /** It is coming down to stand on something, or has just left it, so it may be slower than its wings can bear. */
  perches?: boolean;
}

/** The slowest the wings hold it up, carrying `load` times its own weight, pulling `pull` times its weight in a turn. */
export const stallSpeed = ({ mass, area, lift }: Wings, load = 1, pull = 1): number => Math.sqrt((2 * mass * G * load * pull) / (AIR * area * lift));

/** The slowest it chooses to fly: a little over the stall. */
export const slowest = (wings: Wings, load = 1): number => stallSpeed(wings, load) * 1.1;

/** The speed at which it glides the farthest. */
export const glideSpeed = (wings: Wings, load = 1): number => stallSpeed(wings, load) * 1.5;

/** How fast it goes down with its wings held still. Part is the price of lift, and is worst when slow. Part is the drag of its body, and is worst when fast. */
export function sinkRate(wings: Wings, speed: number, load = 1, pull = 1): number {
  const best = glideSpeed(wings, load);
  const half = best / wings.glide / 2;
  return half * ((best / speed) * pull * pull + (speed / best) ** 3);
}

/** Beats a second, by Pennycuick's rule (1996). */
export const beatRate = ({ mass, span, area }: Wings, load = 1): number => (mass ** (3 / 8) * G ** 0.5 * span ** (-23 / 24) * area ** (-1 / 3) * AIR ** (-3 / 8)) * Math.sqrt(load);

/** How far over it lies in a turn. */
export const bankOf = (speed: number, turn: number): number => Math.atan((speed * turn) / G);

/** The steepest bank in which its wings still hold it up at this speed. */
export function bankLimit(wings: Wings, speed: number, load = 1): number {
  const spare = (stallSpeed(wings, load) / Math.max(0.1, speed)) ** 2;
  return Math.min(wings.bank, spare >= 1 ? 0.2 : Math.acos(spare));
}

/** The fastest turn there is at this speed. Coming in to land, it can swing round on spread wings. */
export const turnLimit = (wings: Wings, speed: number, load = 1, perches = false): number => Math.max((G * Math.tan(bankLimit(wings, speed, load))) / Math.max(1, speed), perches && speed < stallSpeed(wings, load) ? 1.5 : 0);

/** How fast it can go up without losing speed. */
export const climbRate = (wings: Wings, speed: number, load = 1): number => wings.power / load - sinkRate(wings, speed, load);

/** One moment of flight. Changes `flight`. */
export function fly(flight: Flight, wings: Wings, course: Course, load: number, dt: number): void {
  const { perches = false } = course;
  const slow = slowest(wings, load);
  const limit = turnLimit(wings, flight.speed, load, perches);
  flight.turn = approach(flight.turn, clamp(course.turn, -limit, limit), ((G * wings.rolls) / Math.max(slow, flight.speed)) * dt);
  const pull = 1 / Math.cos(Math.min(1.2, Math.abs(bankOf(flight.speed, flight.turn))));
  const sink = sinkRate(wings, Math.max(slow, flight.speed), load, pull);
  const power = (perches || flight.speed < slow ? wings.burst : wings.power) / load;

  // Up as fast as its strength allows, and faster for as long as it has speed to spare.
  const spare = Math.max(0, flight.speed - slow - 1);
  const down = -flight.speed * 0.72;
  const climb = clamp(course.climb, down, Math.max(-sink, power - sink + spare * 0.55));
  flight.vy = approach(flight.vy, climb, (climb > flight.vy ? 11 : 9) * dt);

  const least = perches ? wings.lands : slow;
  const wanted = clamp(course.speed, least, wings.fastest);
  const change = clamp((wanted - flight.speed) * 1.6, -wings.brake, 7);
  const beats = clamp(flight.vy + sink + (flight.speed * change) / G, 0, power);
  // What the air, the climb and the wings do to its speed. Spread wings take off what it does not want.
  const gain = Math.max((G * (beats - sink - flight.vy)) / Math.max(slow * 0.6, flight.speed), -12);
  flight.speed += (gain > change ? Math.max(change, gain - wings.brake) : gain) * dt;
  // Only a moment after leaving the ground is it slower than this, and then it makes up for it at once.
  if (flight.speed < least) flight.speed = Math.min(least, Math.max(wings.lands, flight.speed) + 7 * dt);
  flight.speed = Math.min(flight.speed, wings.fastest);
}

/** How fast it goes over the ground. */
export const onward = ({ speed, vy }: Pick<Flight, 'speed' | 'vy'>): number => Math.sqrt(Math.max(speed * speed * 0.25, speed * speed - vy * vy));

/** The share of its strength that its wings are putting in, from how it has just moved: 0 in a glide. For the view. */
export function effortOf(wings: Wings, speed: number, rise: number, gain: number, turn: number, load = 1): number {
  const safe = Math.max(stallSpeed(wings, load), speed);
  const pull = 1 / Math.cos(Math.min(1.2, Math.abs(bankOf(safe, turn))));
  return clamp((rise + sinkRate(wings, safe, load, pull) + (speed * gain) / G) / (wings.power / load), 0, 1.4);
}

/**
 * The turn that brings it to a place `ahead` metres in front and `aside` metres to its left. A place inside its
 * turning circle cannot be reached by turning, so it flies on until it can.
 */
export function turnToward(ahead: number, aside: number, speed: number, limit: number): number {
  const away = Math.hypot(ahead, aside);
  const off = Math.atan2(aside, ahead);
  const radius = speed / Math.max(0.05, limit);
  const inside = Math.hypot(ahead, Math.abs(aside) - radius) < radius * 1.02;
  if (inside && Math.abs(off) > 0.25 && away > 0.5) return 0;
  return clamp(off * 2.6, -limit, limit);
}
