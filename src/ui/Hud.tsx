/* Heads-up display: clock, water, stats, toasts and the touch buttons. */

import { actions } from '../app/game';
import { useUi, type HudSnapshot, type RideView } from '../app/store';
import { RULES } from '../data/rules';
import { UI } from '../data/ui';
import { RoomChips } from './Coop';
import { IconBar } from './IconBar';
import { MiniMap, PinIcon } from './MapView';
import { Meter, MeterButton } from './Meters';
import { CHIP, ROUND } from './styles';
import { ThumbButton } from './ThumbButton';

function clockText(hour: number): string {
  const whole = Math.floor(hour);
  return `${String(whole).padStart(2, '0')}:${String(Math.floor((hour - whole) * 60)).padStart(2, '0')}`;
}

/** What someone on an animal's back needs to see: how firm their hold is, which way to push, and how well it knows them. */
function RideCard({ ride, touch }: { ride: RideView; touch: boolean }) {
  const slipping = ride.push !== null;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-earth-line/70 bg-earth/85 px-3 py-2 font-ui text-xs text-parchment shadow-lg backdrop-blur-sm">
      {ride.name === null && (
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 text-3xl leading-none ${slipping ? 'border-terracotta-light bg-terracotta text-parchment' : 'border-earth-line/60 text-parchment-dark/40'}`} aria-hidden>
          <span style={{ transform: `rotate(${ride.push ?? 0}rad)` }}>{slipping ? '↑' : '·'}</span>
        </span>
      )}
      <div className="flex flex-col gap-1">
        <div className="font-semibold">{ride.name ?? (slipping ? UI.holdOn : ride.stage)}</div>
        {ride.name === null ? (
          <>
            <div className="flex items-center gap-2"><span className="w-10">{UI.grip}</span><Meter value={ride.grip} max={1} tone={ride.grip < 0.35 ? 'bg-red-600' : 'bg-river-light'} /></div>
            <div className="flex items-center gap-2"><span className="w-10">{UI.tameness}</span><Meter value={ride.trust} max={1} tone="bg-jade" /></div>
          </>
        ) : (
          <div className="text-parchment-dark">{ride.stage}{!touch && ride.kind !== 'eagle' && <> · <kbd className="font-semibold">Space</kbd> {ride.kind === 'boto' ? UI.letGo : UI.getOff}</>}</div>
        )}
        {!touch && ride.kind === 'eagle' && (ride.name !== null || ride.trust > 0.5) && (
          <div className="text-parchment-dark"><kbd className="font-semibold">Space</kbd> {UI.up} · <kbd className="font-semibold">C</kbd> {UI.down} · <kbd className="font-semibold">Shift</kbd> {UI.faster}{ride.flying && (ride.holds || ride.prey) && <> · <kbd className="font-semibold">{UI.swoopKey}</kbd> {ride.holds ? UI.dropIt.replace('{what}', ride.holds) : ride.stoops ? UI.callOff : UI.swoop}</>}</div>
        )}
      </div>
    </div>
  );
}

/** Something is hunting them. What to do about it, and the ways to do it. */
function DangerCard({ danger, touch }: { danger: NonNullable<HudSnapshot['danger']>; touch: boolean }) {
  return (
    <div role="alert" className="flex max-w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-red-500/80 bg-earth/90 px-3 py-2 text-center font-ui text-xs text-parchment shadow-lg backdrop-blur-sm">
      <div className="text-sm font-semibold">{danger.title}</div>
      <div>{danger.advice}</div>
      {danger.nerve !== null && <div className="flex items-center gap-2">{danger.meter} <Meter value={danger.nerve} max={1} tone="bg-red-600" /></div>}
      {danger.answers.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {danger.answers.map((answer, i) => (
            <ThumbButton key={answer.id} label={answer.label} onPress={() => actions.face(danger.id, answer.id)} className="pointer-events-auto min-h-11 rounded-xl border border-terracotta-light bg-terracotta/80 px-3 text-xs font-semibold text-parchment">
              {answer.label}{!touch && i === 0 && <kbd className="ml-1.5 rounded border border-parchment/50 px-1">E</kbd>}
            </ThumbButton>
          ))}
        </div>
      )}
    </div>
  );
}

/** Under the small map, as wide as it is: what the pin on it stands for and how far off that is. */
function GoalChip({ hud }: { hud: HudSnapshot }) {
  const place = hud.objective?.place;
  const box = 'w-24 rounded-xl border border-earth-line/70 bg-earth/80 px-1.5 py-1 text-center font-ui text-[11px] leading-tight text-parchment backdrop-blur-sm';
  // Without the map there is no pin to see, so the way to the map comes first.
  if (!hud.hasMap) return hud.mapAt && <div className={box}>{UI.takeMap.replace('{far}', String(Math.round(hud.mapAt.distance))).replace('{way}', hud.mapAt.way)}</div>;
  if (!hud.objective) return null;
  return (
    <button onClick={() => actions.openPanel('map')} className={`${box} transition hover:border-terracotta-light active:scale-95`}>
      {place ? <><span className="block truncate">{place.name}</span><PinIcon /> <span className="font-semibold">{Math.round(place.distance)} m</span></> : UI.noOnePlace}
    </button>
  );
}

const ROUTE_TONE = { open: 'text-jade', wading: 'text-terracotta-light', closed: 'text-parchment-dark/50 line-through' } as const;

export function Hud() {
  const hud = useUi((ui) => ui.hud);
  const focus = useUi((ui) => ui.focus);
  const toasts = useUi((ui) => ui.toasts);
  const touch = useUi((ui) => ui.touch);
  const sprint = useUi((ui) => ui.sprint);
  const wheel = useUi((ui) => ui.wheel);
  const ride = useUi((ui) => ui.ride);
  const leap = useUi((ui) => ui.leap);
  const hangs = useUi((ui) => ui.hangs);
  const covered = useUi((ui) => ui.ending !== null || ui.panel !== null);
  const bar = useUi((ui) => ui.packView === 'icons') && !covered && !wheel;
  if (!hud) return null;
  const jumps = ride ? (ride.kind === 'boto' ? UI.letGo : UI.getOff) : leap ? UI.leap : hangs ? UI.letGo : UI.jump;
  return (
    <>
      <div className="absolute left-2 top-2 flex max-w-[70vw] flex-col items-start gap-1.5">
        <div className={CHIP}>
          <span className="font-semibold">{UI.day} {hud.day}</span> · {clockText(hud.hour)}
          <MeterButton id="river" hud={hud} className="ml-2" reach="before:-bottom-2 before:-left-2 before:-right-3 before:-top-3" />
        </div>
        <div className={CHIP}>
          <span title="Trail resonance">◆ {hud.resonance}/{RULES.resonanceGoal}</span>
          <span className="ml-2" title="Community trust">♥ {hud.trust}</span>
          <MeterButton id="health" hud={hud} className="ml-2" reach="before:-bottom-2.5 before:-left-1 before:-right-1 before:-top-2" />
          <MeterButton id="endurance" hud={hud} className="ml-2" reach="before:-bottom-2.5 before:-left-1 before:-right-3 before:-top-2" />
        </div>
        <div className={`${CHIP} hidden sm:block`}>
          {hud.routes.map((route) => (
            <span key={route.id} className={`mr-2 ${ROUTE_TONE[route.status]}`}>{UI.routeNames[route.id]}</span>
          ))}
        </div>
        {hud.whistle && !touch && <div className={`${CHIP} hidden sm:block`}><kbd className="font-semibold">V</kbd> {UI.whistleHelp}</div>}
        {!touch && (hud.torch || hud.dark) && (
          <div className={`${CHIP} hidden sm:block`}>
            <kbd className="font-semibold">T</kbd> {hud.torch ? UI.torchOutHelp : UI.torchHelp}
            {hud.torch && <span> · <kbd className="font-semibold">B</kbd> {UI.setFireHelp}</span>}
          </div>
        )}
        {hud.weapon && (
          <div className={CHIP}>
            {hud.weapon}
            {!touch && <span className="hidden text-parchment-dark sm:inline"> · <kbd className="font-semibold">F</kbd> {UI.attackHelp} · <kbd className="font-semibold">R</kbd> {UI.changeHelp}</span>}
          </div>
        )}
        {!covered && (
          <button aria-label={UI.goals} onClick={() => actions.openPanel('goals')} className="max-w-[17rem] rounded-xl border border-terracotta-light/50 bg-earth/85 px-2.5 py-1.5 text-left shadow-lg backdrop-blur-sm transition hover:border-terracotta-light active:scale-[0.98]">
            {hud.objective && (
              <>
                <span className="block font-ui text-[10px] uppercase tracking-widest text-terracotta-light">{hud.objective.title}</span>
                <span className="block font-display text-[13px] leading-snug text-parchment">{hud.objective.text}</span>
                {hud.objective.progress && <span className="mt-0.5 block font-ui text-[11px] text-jade">{hud.objective.progress}</span>}
              </>
            )}
            <span className="mt-0.5 block font-ui text-[11px] text-parchment-dark">
              {UI.goals} · {UI.knots.replace('{tied}', String(hud.knots.tied)).replace('{needed}', String(hud.knots.needed))}{hud.before && ` · ${UI.meetBy}`} ›
            </span>
          </button>
        )}
        <div className="px-1 font-ui text-[11px] text-parchment/80 drop-shadow">{hud.place}{hud.mode !== 'foot' ? ` · ${hud.mode}` : ''}</div>
      </div>

      <div className="absolute right-2 top-2 flex flex-col items-end gap-1.5">
        <div className="flex gap-1.5">
          <button aria-label={UI.journal} onClick={() => actions.openPanel('journal')} className={`${ROUND} h-10 w-10 text-base`}>✎</button>
          <button aria-label={UI.pack} onClick={() => actions.openPanel('pack')} className={`${ROUND} h-10 w-10 text-base`}>◉</button>
          <button aria-label={UI.menu} onClick={() => actions.openPanel('pause')} className={`${ROUND} h-10 w-10 text-base`}>☰</button>
        </div>
        {hud.hasMap && !covered && <MiniMap hud={hud} />}
        {!covered && <GoalChip hud={hud} />}
        {hud.hasMap && hud.pin && !covered && <div className={CHIP}>⚑ {Math.round(hud.pin.distance)} m</div>}
      </div>

      {/* On a phone the goal card takes up the top left, so the messages go under it. */}
      <div className={`absolute left-1/2 flex w-[min(92vw,26rem)] -translate-x-1/2 flex-col items-center gap-1.5 ${covered ? 'top-14' : 'top-52 sm:top-14'}`} aria-live="polite">
        {!covered && hud.danger && <DangerCard danger={hud.danger} touch={touch} />}
        {!covered && hud.foes.map((foe) => (
          <div key={foe.id} className={CHIP}>
            {foe.name} <Meter value={foe.health} max={1} tone="bg-red-600" />
          </div>
        ))}
        {!covered && ride && <RideCard ride={ride} touch={touch} />}
        {!covered && <RoomChips />}
        {toasts.map((toast) => (
          <div key={toast.id} className="rounded-xl border border-earth-line/70 bg-earth/85 px-3 py-1.5 text-center font-display text-sm text-parchment shadow-lg backdrop-blur-sm">{toast.text}</div>
        ))}
      </div>

      {focus && !wheel && !touch && !covered && (
        <div className={`absolute left-1/2 -translate-x-1/2 ${bar ? 'bottom-20' : 'bottom-6'}`}>
          <div className={CHIP}><kbd className="mr-1 rounded border border-earth-line px-1 font-semibold">E</kbd>{focus.action} · {focus.label}</div>
        </div>
      )}

      {bar && <IconBar />}

      {/* The open wheel lies over these, so they could not be pressed. */}
      {touch && !covered && !wheel && (
        <div className={`absolute right-3 flex flex-col items-end gap-3 ${bar ? 'bottom-[5.25rem] landscape:bottom-5' : 'bottom-5'}`}>
          {ride?.kind !== 'boto' && hud.mode !== 'swim' && (
            <div className="flex items-end gap-3">
              {hud.torch && !ride && <ThumbButton label={UI.setFireHere} onPress={() => actions.setFire()} className={`${ROUND} h-12 min-w-12 px-2 text-xs`}>{UI.setFire}</ThumbButton>}
              <ThumbButton label={hud.torch ? UI.torchOutHelp : UI.torchHelp} onPress={() => actions.torch()} className={`${ROUND} h-12 min-w-12 px-2 text-xs ${hud.torch ? 'border-terracotta-light text-terracotta-light' : ''}`}>{UI.torch}</ThumbButton>
            </div>
          )}
          <div className="flex items-end gap-3">
            {hud.armed && <ThumbButton label={UI.changeWeapon} onPress={() => actions.nextWeapon()} className={`${ROUND} h-12 w-12 text-lg`}>⇄</ThumbButton>}
            {ride?.kind === 'eagle' && ride.flying && (
              <ThumbButton label={ride.holds ? UI.letFall : ride.stoops ? UI.callOff : UI.swoop} disabled={!ride.holds && !ride.prey} onPress={() => actions.attack()} className={`${ROUND} h-16 w-16 text-xs font-semibold ${ride.holds || ride.prey ? 'border-terracotta-light bg-terracotta/80' : 'opacity-40'}`}>
                {ride.holds ? UI.letFall : ride.stoops ? UI.callOff : UI.swoop}
              </ThumbButton>
            )}
            {!ride && (hud.weapon || hud.foes.length > 0) && <ThumbButton label={UI.attack} onPress={() => actions.attack()} className={`${ROUND} h-14 w-14 border-red-500/80 bg-red-900/70 text-xs font-semibold`}>{UI.attack}</ThumbButton>}
            {hud.whistle && ride?.kind !== 'boto' && <ThumbButton label={UI.whistle} onPress={() => actions.whistle()} className={`${ROUND} h-12 min-w-12 px-2 text-xs`}>{UI.whistle}</ThumbButton>}
            <ThumbButton label={UI.run} onPress={() => actions.toggleSprint()} className={`${ROUND} h-12 w-12 text-xs ${sprint ? 'border-jade text-jade' : ''}`}>{UI.run}</ThumbButton>
          </div>
          <div className="flex items-end gap-3">
            {(!ride || ride.kind === 'eagle') && <ThumbButton label={UI.act} disabled={!focus} onPress={() => actions.interact()} className={`${ROUND} h-16 min-w-16 px-3 text-xs font-semibold ${focus ? 'border-terracotta-light bg-terracotta/80' : 'opacity-40'}`}>{focus ? focus.action : UI.act}</ThumbButton>}
            {ride?.kind === 'eagle' ? (
              <div className="flex flex-col gap-3">
                <ThumbButton label={UI.up} onPress={() => actions.hold('up', true)} onRelease={() => actions.hold('up', false)} className={`${ROUND} h-16 w-16 text-xs font-semibold`}>{ride.flying ? UI.up : UI.takeOff}</ThumbButton>
                <ThumbButton label={UI.down} disabled={!ride.flying} onPress={() => actions.hold('down', true)} onRelease={() => actions.hold('down', false)} className={`${ROUND} h-16 w-16 text-xs font-semibold ${ride.flying ? '' : 'opacity-40'}`}>{UI.down}</ThumbButton>
              </div>
            ) : (
              <ThumbButton label={jumps} onPress={() => actions.jump()} className={`${ROUND} h-16 w-16 text-xs ${leap ? 'border-terracotta-light bg-terracotta/80 font-semibold' : ''}`}>{jumps}</ThumbButton>
            )}
          </div>
        </div>
      )}
    </>
  );
}
