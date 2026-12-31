/* Every place beyond the first valley. New ones go at the end: the order decides the ids of trees. */

import type { Region } from './types';
import { carvedRock } from './carvedRock';
import { earthworks } from './earthworks';
import { deepLake } from './deepLake';
import { cove } from './cove';
import { saltPans } from './saltPans';
import { healersGrove } from './healersGrove';
import { oldMounds } from './oldMounds';
import { whiteSands } from './whiteSands';
import { turtleBeach } from './turtleBeach';

export type { Region };
export const REGIONS: readonly Region[] = [carvedRock, earthworks, deepLake, cove, saltPans, healersGrove, oldMounds, whiteSands, turtleBeach];
