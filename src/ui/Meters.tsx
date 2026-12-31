/* The bars at the top of the screen, and what each says about itself when tapped. */

import { actions } from '../app/game';
import { useUi, type HudSnapshot } from '../app/store';
import { METER_LOW, METERS, type MeterId } from '../data/meters';
import { UI } from '../data/ui';
import { riverTrend } from '../sim/water';
import { Sheet } from './Sheet';
import { BUTTON, LABEL } from './styles';
import { ThumbButton } from './ThumbButton';

export function Meter({ value, max, tone, size = 'h-1.5 w-16' }: { value: number; max: number; tone: string; size?: string }) {
  return (
    <span className={`inline-block overflow-hidden rounded-full bg-earth-line/60 align-middle ${size}`}>
      <span className={`block h-full ${tone}`} style={{ width: `${Math.max(0, Math.min(1, value / max)) * 100}%` }} />
    </span>
  );
}

interface Reading {
  value: number;
  max: number;
  tone: string;
  /** In figures. */
  text: string;
}

function read(id: MeterId, hud: HudSnapshot): Reading {
  if (id === 'river') return { value: hud.waterLevel, max: hud.waterPeak, tone: 'bg-river-light', text: UI.metres.replace('{now}', hud.waterLevel.toFixed(1)).replace('{most}', hud.waterPeak.toFixed(1)) };
  const max = id === 'health' ? 100 : 10;
  const value = hud[id];
  const low = value < METER_LOW[id];
  const tone = id === 'health' ? (low ? 'bg-red-600' : 'bg-terracotta-light') : low ? 'bg-terracotta-light' : 'bg-jade';
  return { value, max, tone, text: UI.outOf.replace('{now}', String(Math.round(value))).replace('{most}', String(max)) };
}

/** One bar on the screen. What takes the tap is larger than what is seen: `reach` is how far it goes past it. */
export function MeterButton({ id, hud, reach, className }: { id: MeterId; hud: HudSnapshot; reach: string; className: string }) {
  const { title, glyph } = METERS[id];
  const { text, ...bar } = read(id, hud);
  return (
    <ThumbButton label={`${title}, ${text}`} onPress={() => actions.openPanel(id)} className={`relative before:absolute before:content-[''] ${reach} ${className}`}>
      <span className={id === 'river' ? 'text-river-light' : ''}>{glyph}</span> <Meter {...bar} />
    </ThumbButton>
  );
}

function Crossings({ hud }: { hud: HudSnapshot }) {
  return (
    <>
      <p className={`${LABEL} mt-4`}>{UI.crossingsNow}</p>
      <ul className="mt-1 space-y-1 rounded-lg bg-earth-soft/70 p-2 font-ui text-xs">
        {hud.routes.map(({ id, status }) => (
          <li key={id} className="flex justify-between gap-2">
            <span>{UI.routeNames[id]}</span>
            <span className={status === 'open' ? 'text-jade' : status === 'wading' ? 'text-terracotta-light' : 'text-parchment-dark/70'}>{status === 'closed' && id === 'igapo_channel' ? UI.tooShallow : UI[status]}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function MeterPanel({ id }: { id: MeterId }) {
  const hud = useUi((ui) => ui.hud);
  if (!hud) return null;
  const guide = METERS[id];
  const { text, ...bar } = read(id, hud);
  return (
    <Sheet title={guide.title} mark={<><span aria-hidden className="mr-2">{guide.glyph}</span>{guide.title}</>}>
      <div className="flex items-center gap-3">
        <Meter {...bar} size="h-2.5 flex-1" />
        <span className="font-ui text-sm font-semibold tabular-nums">{text}</span>
      </div>
      {id === 'river' && <p className="mt-1 font-ui text-xs text-parchment-dark">{UI.riverNow[riverTrend((hud.day - 1) * 24 + hud.hour)]}</p>}
      <p className="mt-3 font-display text-[15px] leading-snug">{guide.about}</p>
      {id === 'river' && <Crossings hud={hud} />}
      <p className={`${LABEL} mt-4`}>{guide.help}</p>
      <ul className="mt-1 space-y-1.5">
        {guide.ways.map(({ lead, text: how }) => (
          <li key={lead} className="rounded-lg bg-earth-soft/70 p-2 font-ui text-[13px] leading-snug text-parchment-dark"><strong className="font-semibold text-parchment">{lead}</strong> {how}</li>
        ))}
      </ul>
      {guide.note && <p className="mt-2 font-ui text-xs text-parchment-dark">{guide.note}</p>}
      {guide.pack && <button onClick={() => actions.openPanel('pack')} className={`${BUTTON} mt-3 min-h-11 w-full`}>{UI.openPack}</button>}
      {guide.drains.length > 0 && (
        <>
          <p className={`${LABEL} mt-4`}>{UI.drains}</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 font-ui text-[13px] leading-snug text-parchment-dark">{guide.drains.map((drain) => <li key={drain}>{drain}</li>)}</ul>
        </>
      )}
    </Sheet>
  );
}
