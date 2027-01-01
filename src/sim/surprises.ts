/* ================================================================== */
/*  Surprises. Things that happen to you once, when you are in the     */
/*  right place at the right hour: the forest floor glowing, eyes      */
/*  beyond the firelight, the dolphins that turn a canoe toward the    */
/*  island, the tracks that point the wrong way. Each is a row: when   */
/*  it happens, and what it does. Some open a scene with a choice;     */
/*  what the choice leads to is a row in AFTERMATH.                    */
/* ================================================================== */

import { gap } from '../data/planet';
import { ISLAND, ROUTES } from '../data/places';
import { findItem } from '../data/items';
import { LOVERS } from '../data/residents';
import { addJournal } from './interactions';
import { buildingAt, getLayout } from './layout';
import { distance, polylineDistance } from './math';
import { whatFits } from './pack';
import { draw } from './rng';
import { playerAgent } from './state';
import { bumpStat, flagKey, maxOf, partnerOf, setStat } from './stats';
import { groundHeight } from './terrain';
import { settlementAt } from './useObjects';
import type { AgentState, CharId, GameState, WorldEvent } from './types';
import { treesNear } from './woods';

/** What a surprise can look at. Worked out once a second. */
export interface Moment {
  state: GameState;
  player: AgentState;
  charId: CharId;
  /** Hour of the day, 0 to 24. */
  hour: number;
  night: boolean;
  /** Among trees, and outside both towns. */
  woods: boolean;
  wild: boolean;
  /** Metres of water where the player stands. */
  depth: number;
  /** A fire someone has fed is burning close by. */
  byFire: boolean;
  emit(event: WorldEvent): void;
}

export interface Surprise {
  id: string;
  /** How many times it can happen. */
  times?: number;
  /** Hours before it can happen again. */
  rest?: number;
  when(now: Moment): boolean;
  /** Returns false if, after all, nothing happened. */
  then(now: Moment): boolean | void;
}

const RAW = ['pirarucu', 'surubim', 'tucunare', 'piaba', 'mussels'];
const happened = (state: GameState, id: string): number => state.flags[`wonder_${id}`] ?? 0;
const count = (state: GameState, id: string): number => state.flags[`wonders_${id}`] ?? 0;

/** Says it, and writes it in the journal. */
function tell(now: Moment, id: string, proseId: string, vars: Record<string, string> = {}): void {
  addJournal(now.state, 'event', proseId, vars);
  now.emit({ type: 'surprise', targetId: id, proseId, vars });
}

function among(x: number, z: number): boolean {
  let near = 0;
  for (const index of treesNear(x, z, 14)) {
    const tree = getLayout().trees[index];
    if (tree.species === 'manioc' || Math.abs(gap(tree.x - x)) > 14 || Math.abs(gap(tree.z - z)) > 14) continue;
    near += 1;
    if (near >= 4) return true;
  }
  return false;
}

function firelit(state: GameState, x: number, z: number): boolean {
  return getLayout().objects.some((object) => object.type === 'hearth' && (state.flags[`fed_${object.id}`] ?? 0) > state.clock.hours && distance(object.x, object.z, x, z) < 16);
}

export const SURPRISES: readonly Surprise[] = [
  {
    // Fungus on the fallen wood gives off its own light. It is only seen away from fires, on a dark night.
    id: 'night_glow',
    when: (now) => now.night && now.woods && now.wild && !now.byFire && now.player.body.mode === 'foot',
    then: (now) => {
      const { state, player } = now;
      Object.assign(state.flags, { glow_until: state.clock.hours + 2.5, glow_x: player.body.x, glow_z: player.body.z });
      bumpStat(state, now.charId, 'personal.warmth', 1);
      tell(now, 'night_glow', 'wonder_night_glow');
    },
  },
  {
    // The jaguar watches from beyond the light. She takes fresh fish from anyone careless enough to carry it at night.
    id: 'jaguar_eyes',
    times: 2,
    rest: 20,
    when: (now) => now.night && now.woods && now.wild && !now.byFire && now.player.body.mode === 'foot' && happened(now.state, 'night_glow') > 0 && now.state.clock.hours - happened(now.state, 'night_glow') > 1.2,
    then: (now) => {
      const { state, player } = now;
      const angle = draw(state.meta) * Math.PI * 2;
      Object.assign(state.flags, { eyes_until: state.clock.seconds + 11, eyes_x: player.body.x + Math.sin(angle) * 12, eyes_z: player.body.z + Math.cos(angle) * 12 });
      const pack = state.characters[now.charId].inventory;
      const fish = RAW.find((id) => pack.includes(id));
      if (fish) pack.splice(pack.indexOf(fish), 1);
      tell(now, 'jaguar_eyes', fish ? 'wonder_jaguar_took' : 'wonder_jaguar_eyes', { item: findItem(fish ?? '')?.name ?? '' });
    },
  },
  {
    // The poraquê, the electric eel, lies in the flooded forest. People who wade there learn to shuffle their feet.
    id: 'poraque',
    when: (now) => now.wild && now.player.body.mode === 'foot' && now.depth > 0.3 && now.depth < 0.95 && now.woods && now.state.clock.hours > 12,
    then: (now) => {
      bumpStat(now.state, now.charId, 'endurance', -2);
      tell(now, 'poraque', 'wonder_poraque');
    },
  },
  {
    // Botos come to a canoe at first and last light. People say they know where a paddler wants to go.
    id: 'boto_escort',
    when: (now) => now.player.body.mode === 'canoe' && now.depth > 1.2 && ((now.hour > 16.8 && now.hour < 19) || (now.hour > 5 && now.hour < 7)),
    then: (now) => {
      now.state.flags.boto_until = now.state.clock.seconds + 45;
      bumpStat(now.state, now.charId, 'trailResonance', 1);
      tell(now, 'boto_escort', 'wonder_boto_escort');
    },
  },
  {
    // The macaws leave the great tree at sunrise. A red tail feather is worth having.
    id: 'macaw_feather',
    when: (now) => now.hour > 5.6 && now.hour < 8 && now.player.body.mode === 'foot' && distance(now.player.body.x, now.player.body.z, ISLAND.x, ISLAND.z) < 24,
    then: (now) => {
      if (whatFits(now.state, now.charId, ['macaw_feather']).length === 0) return false;
      now.state.characters[now.charId].inventory.push('macaw_feather');
      tell(now, 'macaw_feather', 'wonder_macaw_feather');
    },
  },
  {
    // The rains of the flood season come in the afternoon, all at once.
    id: 'rain_squall',
    when: (now) => now.state.clock.hours >= 37.5 && now.state.clock.hours < 41 && now.state.phase === 'playing',
    then: (now) => {
      now.state.flags.rain_until = now.state.clock.hours + 2.5;
      tell(now, 'rain_squall', 'wonder_rain');
    },
  },
  {
    // Tracks that point the wrong way belong to the Curupira, who keeps the forest and turns hunters round.
    id: 'curupira',
    when: (now) => !now.night && now.woods && now.wild && now.player.body.mode === 'foot' && now.state.clock.hours > 9 && polylineDistance(now.player.body.x, now.player.body.z, ROUTES.ridge) < 26,
    then: (now) => {
      addJournal(now.state, 'event', 'curupira_1');
      now.emit({ type: 'scene', sceneId: 'curupira' });
    },
  },
  {
    // A stranger who keeps his hat on by the fire is the boto, come ashore as a man.
    id: 'stranger',
    when: (now) => now.night && now.player.task.kind === 'rest' && (now.player.task.targetId === 'landing_hearth' || now.player.task.targetId === 'port_hearth') && now.state.clock.hours > 20,
    then: (now) => {
      addJournal(now.state, 'event', 'stranger_1');
      now.emit({ type: 'scene', sceneId: 'stranger' });
    },
  },
];

/** What follows from something done elsewhere: a choice made in a scene, a root drummed at midnight, a great fish landed. */
export const AFTERMATH: Record<string, (now: Moment) => void> = {
  struck_urn: (now) => {
    addJournal(now.state, 'event', 'urn_1');
    now.emit({ type: 'scene', sceneId: 'urn' });
  },
  urn_taken: (now) => {
    now.state.characters[now.charId].inventory.push('greenstone_bead');
  },
  curupira_gift: (now) => {
    // The least of what you carry is what goes on the stump.
    const pack = now.state.characters[now.charId].inventory;
    const least = [...pack].sort((a, b) => (findItem(a)?.gift ?? 0) - (findItem(b)?.gift ?? 0))[0];
    if (least) pack.splice(pack.indexOf(least), 1);
    setStat(now.state, now.charId, 'endurance', maxOf(now.state, now.charId, 'endurance'));
    bumpStat(now.state, now.charId, 'personal.warmth', 1);
    tell(now, 'curupira', 'wonder_curupira_gift', { item: findItem(least ?? '')?.name ?? '' });
  },
  curupira_followed: (now) => {
    // An hour gone, and you are where you began.
    now.state.clock.hours += 1;
    bumpStat(now.state, now.charId, 'endurance', -1);
    tell(now, 'curupira', 'wonder_curupira_followed');
  },
  stranger_hat: (now) => {
    bumpStat(now.state, now.charId, 'trailResonance', 1);
    tell(now, 'stranger', 'wonder_stranger_hat');
  },
  stranger_followed: (now) => {
    // He shows you where the other one is, and it costs you the night's rest.
    const other = now.state.agents[partnerOf(now.charId)];
    now.state.map.rumour = { x: other.body.x, z: other.body.z, hours: now.state.clock.hours };
    bumpStat(now.state, now.charId, 'endurance', -3);
    tell(now, 'stranger', 'wonder_stranger_followed', { partner: LOVERS[partnerOf(now.charId)].name });
  },
  drummed: (now) => {
    // At midnight the tree answers.
    if (now.hour < 23 && now.hour > 1.5) return;
    if (happened(now.state, 'samauma_knock') > 0) return;
    now.state.flags.wonder_samauma_knock = now.state.clock.hours + 1;
    bumpStat(now.state, now.charId, 'trailResonance', 1);
    tell(now, 'samauma_knock', 'wonder_samauma_knock');
  },
  landed_pirarucu: (now) => {
    if (happened(now.state, 'giant_fish') > 0) return;
    now.state.flags.wonder_giant_fish = now.state.clock.hours + 1;
    bumpStat(now.state, now.charId, 'personal.warmth', 1);
    tell(now, 'giant_fish', 'wonder_giant_fish');
  },
};

export function isRaining(state: GameState): boolean {
  return (state.flags.rain_until ?? 0) > state.clock.hours;
}

function momentOf(state: GameState, player: AgentState, charId: CharId, emit: (event: WorldEvent) => void): Moment {
  const { x, z } = player.body;
  const hour = state.clock.hours % 24;
  return { state, player, charId, hour, night: hour >= 19.4 || hour < 5, woods: among(x, z), wild: settlementAt(x, z) === null, depth: state.world.waterLevel - groundHeight(x, z), byFire: firelit(state, x, z), emit };
}

/** Call about once a second while the game is being played. */
export function stepSurprises(state: GameState, emit: (event: WorldEvent) => void): void {
  const player = playerAgent(state);
  if (!player?.charId || state.phase === 'menu') return;
  const now = momentOf(state, player, player.charId, emit);
  for (const [flag, follow] of Object.entries(AFTERMATH)) {
    const key = flagKey(now.charId, flag);
    if ((state.flags[key] ?? 0) <= 0) continue;
    state.flags[key] = 0;
    follow(now);
  }
  // Rain wears at anyone out in it, and a roof is a comfort.
  // Nobody is worn down on the back of a tame animal.
  const carried = player.body.mode === 'ride' && (player.body.ride?.trust ?? 0) >= 1;
  if (isRaining(state) && !carried) bumpStat(state, now.charId, 'endurance', buildingAt(player.body.x, player.body.z) ? 0.02 : -0.02);
  // Nothing stops someone in the middle of a leap.
  if (player.body.mode === 'foot' && !player.body.grounded) return;
  for (const surprise of SURPRISES) {
    if (count(state, surprise.id) >= (surprise.times ?? 1)) continue;
    const last = happened(state, surprise.id);
    if (last > 0 && state.clock.hours - last < (surprise.rest ?? 0)) continue;
    if (!surprise.when(now) || surprise.then(now) === false) continue;
    state.flags[`wonder_${surprise.id}`] = state.clock.hours + 1e-3;
    state.flags[`wonders_${surprise.id}`] = count(state, surprise.id) + 1;
    // One at a time. The rest can wait a second.
    return;
  }
}
