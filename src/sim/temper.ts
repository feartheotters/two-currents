/* ================================================================== */
/*  Fits of temper: what a half-wild animal does to be rid of whoever  */
/*  is on it, how that loosens their hold, and which way to push to    */
/*  keep it. The same for dolphins, tapirs and the eagle, with numbers */
/*  of their own. Worked out from the ride alone, with no dice of the  */
/*  world's: a guest foresees the same lurches as the host.            */
/* ================================================================== */

import { RIDE } from '../data/dolphins';
import { EAGLE, TAPIR, type Temper } from '../data/steeds';
import { mountKind } from './bonds';
import { chance, clamp, lerp, smoothstep } from './math';
import type { Body, MoveCommand, Riding } from './types';

/** How much of a say the rider has in where it goes, 0 to 1. */
export function sayOf(trust: number): number {
  return lerp(0.1, 1, smoothstep(0.12, 0.92, trust));
}

const TEMPERS: Record<'boto' | 'tapir' | 'eagle', Temper> = { boto: RIDE, tapir: TAPIR, eagle: EAGLE };
export const temperOf = (ride: Riding): Temper => TEMPERS[mountKind(ride.mount) ?? 'boto'];

const between = ([wild, tame]: readonly [number, number], trust: number): number => lerp(wild, tame, trust);

/** How far through its fit it is, 0 to 1. */
export function fitShare(ride: Riding): number {
  return clamp(ride.at / between(temperOf(ride).fit, ride.trust), 0, 1);
}

/** A ride that has just begun. `off` is from the animal to the rider, `deep` how far under their seat they still are. */
export function newRide(mount: string, trust: number, off: { x: number; z: number }, deep: number): Riding {
  return { mount, trust, grip: 1, t: 0, speed: 1.5, turn: 0, fit: 'none', at: 0, quiet: temperOf({ mount } as Riding).quiet[0] + trust * 2, count: Math.floor(trust * 1000), deep, offX: off.x, offZ: off.z, free: false };
}

/** Which way to push to stay on, as a turn from north like `yaw`. Null while there is nothing to hold against. */
export function pushFor(body: Body): number | null {
  const fit = body.ride?.fit ?? 'none';
  if (fit === 'none') return null;
  return body.yaw + (fit === 'left' ? Math.PI / 2 : fit === 'right' ? -Math.PI / 2 : Math.PI);
}

function nextFit(ride: Riding): Riding['fit'] {
  const dice = chance(ride.count * 7.31 + Number(ride.mount.slice(ride.mount.indexOf('_') + 1)) * 3.7);
  if (dice < 0.37) return 'left';
  if (dice < 0.74) return 'right';
  // A tapir has nowhere to dive to: it bucks.
  return dice < 0.87 && mountKind(ride.mount) !== 'tapir' ? 'dive' : 'leap';
}

/** Fits of temper come and go until it is tame. */
export function stepTemper(body: Body, ride: Riding, cmd: MoveCommand, dt: number): void {
  const temper = temperOf(ride);
  if (ride.fit === 'none') {
    ride.grip = Math.min(1, ride.grip + temper.recover * dt);
    if (ride.trust >= 1) return;
    ride.quiet -= dt;
    if (ride.quiet > 0) return;
    ride.count += 1;
    Object.assign(ride, { fit: nextFit(ride), at: 0 });
    return;
  }
  ride.at += dt;
  const push = pushFor(body) as number;
  const along = clamp(cmd.dirX * Math.sin(push) + cmd.dirZ * Math.cos(push), -1, 1);
  ride.grip -= between(temper.slip, ride.trust) * (along > 0 ? 1 - temper.lean * along : 1 - temper.against * along) * dt;
  if (ride.at < between(temper.fit, ride.trust)) return;
  Object.assign(ride, { fit: 'none', at: 0, quiet: between(temper.quiet, ride.trust ** 1.3) * (0.75 + 0.5 * chance(ride.count * 3.17)) });
}

/** The turn it makes: the rider's, its own, or some of each. `own` is what it would do by itself. */
export function wantedTurn(ride: Riding, steered: number, own: number, lurch: number): number {
  const say = sayOf(ride.trust);
  return steered * say + own * (1 - say) + (ride.fit === 'left' ? 1 : ride.fit === 'right' ? -1 : 0) * lurch * Math.sin(fitShare(ride) * Math.PI);
}
