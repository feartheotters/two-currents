/* The goals panel: the cord with its knots, each goal, and the roads to it. */

import { useState } from 'react';
import { actions } from '../app/game';
import { GOALS, KNOTS } from '../data/goals';
import { UI } from '../data/ui';
import { LOVERS } from '../data/residents';
import { goalsView, knotsTied, type GoalView, type RouteView } from '../sim/goals';
import { useUi } from '../app/store';
import { PinIcon } from './MapView';
import { narrate } from '../sim/config';
import { AFTER } from '../data/chapters';
import { partnerOf } from '../sim/stats';
import type { GameState } from '../sim/types';
import { GHOST } from './styles';

/** A cord with a knot for each goal reached, and a mark at the one that is enough. */
export function Cord({ tied, total, needed }: { tied: number; total: number; needed: number }) {
  const at = (index: number): number => 18 + index * (264 / Math.max(1, total - 1));
  return (
    <svg viewBox="0 0 300 34" className="mt-2 w-full" role="img" aria-label={UI.knots.replace('{tied}', String(tied)).replace('{needed}', String(needed))}>
      <path d="M2 17 Q 75 10 150 17 T 298 17" fill="none" stroke="#b08a5a" strokeWidth="3" strokeLinecap="round" />
      {Array.from({ length: total }, (_, index) => (
        <g key={index} transform={`translate(${at(index)} 17)`}>
          {index < tied ? (
            <path d="M-7 -4 Q 0 -10 7 -4 Q 10 4 0 7 Q -10 4 -7 -4 M-6 4 Q 0 -4 7 3" fill="#c2571f" stroke="#f0d9b0" strokeWidth="1.4" />
          ) : (
            <circle r="4.5" fill="#241a12" stroke="#b08a5a" strokeWidth="1.4" />
          )}
          {index === needed - 1 && <circle r="13" fill="none" stroke="#7fb59a" strokeWidth="1.4" strokeDasharray="3 3" />}
        </g>
      ))}
    </svg>
  );
}

const MARK = { done: '✓', now: '◆', ahead: '○' } as const;
const TONE = { done: 'text-parchment-dark/60', now: 'text-parchment', ahead: 'text-parchment-dark/70' } as const;

function Road({ road, done, tell }: { road: RouteView; done: boolean; tell(id: string): string }) {
  const objective = useUi((ui) => ui.hud?.objective);
  const hasMap = useUi((ui) => ui.hud?.hasMap);
  const here = objective?.routeId === road.id ? objective : null;
  const steps = road.season === 'open' && !done;
  const why = road.season === 'past' ? 'season_past' : road.id === 'weir' ? 'season_crested' : 'season_fever';
  return (
    <li className={`rounded-lg border p-2 ${road.followed ? 'border-terracotta-light/70 bg-earth-soft' : 'border-transparent bg-earth-soft/60'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-sm">{road.tied && '✓ '}{tell(`route_${road.id}`)}</span>
        {steps && (
          <button onClick={() => actions.follow(road.id)} aria-pressed={road.followed} aria-label={`${road.followed ? UI.following : UI.follow}: ${tell(`route_${road.id}`)}`} className={`${GHOST} shrink-0 !px-2.5 !py-2 text-xs ${road.followed ? 'border-terracotta-light' : ''}`}>
            {road.followed ? UI.following : UI.follow}
          </button>
        )}
      </div>
      {!done && road.season !== 'open' && <p className="font-ui text-[11px] text-parchment-dark/80">{tell(why)}</p>}
      {steps && (
        <ol className="mt-1 space-y-1">
          {road.steps.map((step) => (
            <li key={step.id} className={`flex gap-1.5 font-ui text-xs leading-snug ${TONE[step.state]}`}>
              <span aria-hidden className={step.state === 'now' ? 'text-terracotta-light' : ''}>{MARK[step.state]}</span>
              <span>{tell(`step_${step.id}`)}{step.progress && <span className="ml-1 text-jade">{step.progress}</span>}</span>
            </li>
          ))}
        </ol>
      )}
      {steps && here && (
        <div className="mt-1.5 flex items-center justify-between gap-2 font-ui text-xs text-parchment-dark">
          <span>{here.place ? <><PinIcon /> {here.place.name}, {Math.round(here.place.distance)} m</> : UI.noOnePlace}</span>
          {here.place && hasMap && <button onClick={() => actions.openPanel('map')} className={`${GHOST} shrink-0 !px-2.5 !py-2 text-xs`}>{UI.goalOnMap}</button>}
        </div>
      )}
    </li>
  );
}

function Goal({ goal, open, onToggle, tell }: { goal: GoalView; open: boolean; onToggle(): void; tell(id: string): string }) {
  return (
    <li className="rounded-xl border border-earth-line/60 bg-earth/60">
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-baseline justify-between gap-2 px-3 py-2.5 text-left">
        <span className={`font-display text-[15px] ${goal.done ? 'text-jade' : 'text-parchment'}`}>{goal.done ? '✓ ' : ''}{tell(`goal_${goal.id}_title`)}</span>
        <span className="shrink-0 font-ui text-[11px] text-parchment-dark">{goal.done ? UI.goalDone : UI.roads.replace('{count}', String(goal.routes.length))} {open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="px-2 pb-2">
          <p className="px-1 pb-2 font-display text-sm leading-snug text-parchment-dark">{tell(`goal_${goal.id}`)}</p>
          <ul className="space-y-1.5">{goal.routes.map((road) => <Road key={road.id} road={road} done={goal.done} tell={tell} />)}</ul>
        </div>
      )}
    </li>
  );
}

export function Goals({ state }: { state: GameState }) {
  const goals = goalsView(state);
  const [open, setOpen] = useState<string | null>(goals.find((goal) => goal.routes.some((road) => road.followed))?.id ?? null);
  const charId = state.playerChar;
  if (!charId) return null;
  const tell = (id: string): string => narrate(id, { name: LOVERS[charId].name, partner: LOVERS[partnerOf(charId)].name });
  const tied = knotsTied(state);
  const chapter = state.story?.chapter;
  const word = !chapter ? (tied >= KNOTS.needed ? 'goals_enough' : 'goals_meet') : chapter === AFTER ? 'goals_won' : chapter === 'quiet' || chapter === 'joining' ? 'goals_finish' : 'goals_cord';
  return (
    <>
      <Cord tied={tied} total={GOALS.length} needed={KNOTS.needed} />
      <p className="mt-1 font-ui text-xs leading-snug text-parchment-dark">{tell('goals_intro')}</p>
      <p className="mt-2 rounded-lg bg-earth-soft/70 p-2 font-display text-sm leading-snug">{tell(word)}</p>
      <ul className="mt-3 space-y-2">
        {goals.map((goal) => <Goal key={goal.id} goal={goal} open={open === goal.id} onToggle={() => setOpen(open === goal.id ? null : goal.id)} tell={tell} />)}
      </ul>
    </>
  );
}
