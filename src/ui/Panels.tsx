/* Side panels: journal, pack and attire, pause, and the dev panel. */

import { useState, type ReactNode } from 'react';
import { actions, getGame } from '../app/game';
import { useUi } from '../app/store';
import { BODIES, METRIC_KEYS, type BodyMetrics } from '../data/bodies';
import { findGarment, garmentsFor } from '../data/garments';
import { findItem, findTool } from '../data/items';
import { LANDMARKS } from '../data/places';
import { SOUNDS, type VoiceId } from '../data/sounds';
import { STATS } from '../data/stats';
import { UI } from '../data/ui';
import { isWeapon, REMEDIES } from '../data/weapons';
import { isUndressed } from '../sim/appearance';
import { narrate } from '../sim/config';
import { listGallery } from '../sim/gallery';
import { listScenes } from '../sim/scenes';
import { playerAgent } from '../sim/state';
import { flagKey, readStat } from '../sim/stats';
import { packLimit, stacksOf } from '../sim/pack';
import { LAYER_IDS, type GameState, Variant } from '../sim/types';
import { Goals } from './Goals';
import { MapPanel } from './MapView';
import { RoomCard } from './Coop';
import { Settings } from './Menu';
import { BUTTON, GHOST, HEADING, LABEL, PANEL } from './styles';

function Sheet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center p-2 sm:inset-y-0 sm:left-auto sm:right-0 sm:items-start sm:pt-14">
      <div className={`${PANEL} flex max-h-[72vh] w-full max-w-md flex-col sm:max-h-[84vh] sm:w-96`}>
        <div className="flex items-center justify-between border-b border-earth-line/60 px-4 py-2">
          <h2 className={HEADING}>{title}</h2>
          <button onClick={() => actions.openPanel(null)} className="font-ui text-sm text-parchment-dark underline">{UI.close}</button>
        </div>
        <div className="overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

function stamp(hours: number): string {
  const hour = hours % 24;
  return `${UI.day} ${Math.floor(hours / 24) + 1}, ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
}

function Journal({ state }: { state: GameState }) {
  const gallery = listGallery(state);
  return (
    <Sheet title={UI.journal}>
      <p className={LABEL}>{UI.signs}</p>
      <ul className="mt-1 space-y-2">
        {state.journal.filter((entry) => !entry.for || entry.for === state.playerChar).reverse().map((entry) => (
          <li key={entry.id} className="rounded-lg bg-earth-soft/70 p-2">
            <div className="font-ui text-[10px] uppercase tracking-widest text-parchment-dark/60">{stamp(entry.hours)} · {entry.kind}</div>
            <div className="font-display text-sm leading-snug">{narrate(entry.proseId, entry.vars)}</div>
          </li>
        ))}
      </ul>
      <p className={`${LABEL} mt-4`}>{UI.gallery}</p>
      <ul className="mt-1 space-y-1.5">
        {gallery.length === 0 && <li className="font-ui text-xs text-parchment-dark/70">{UI.nothing}</li>}
        {gallery.map((entry) => (
          <li key={entry.sceneId} className="flex items-center justify-between gap-2 rounded-lg bg-earth-soft/70 px-2 py-1.5">
            <span className="font-display text-sm">{entry.title}</span>
            <button onClick={() => actions.replayScene(entry.sceneId)} className={GHOST}>{UI.replay}</button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** A small button on a thing in the pack. */
const SMALL = `${GHOST} !px-2.5 !py-2 text-xs`;

function Pack({ state }: { state: GameState }) {
  const player = playerAgent(state);
  if (!player || !state.playerChar) return null;
  const { inventory: pack, tools } = state.characters[state.playerChar];
  const hurt = state.characters[state.playerChar].stats.health < 100;
  const gourd = state.flags[flagKey(state.playerChar, 'gourd')] ?? 0;
  const inHand = state.combat.wielding[state.playerChar];
  /** What can be done with a tool from here, if anything. */
  const toolUse: Record<string, { label: string; run: () => void } | undefined> = {
    bark_map: { label: UI.openIt, run: () => actions.openPanel('map') },
    gourd: gourd > 0 ? { label: `${UI.drink} (${gourd})`, run: () => actions.useOnSelf('drink_gourd') } : undefined,
    sleeping_mat: { label: UI.restHere, run: () => actions.useOnSelf('make_camp') },
  };
  const stacks = stacksOf(pack);
  return (
    <Sheet title={`${UI.pack} · ${stacks.length}/${packLimit(state, state.playerChar)}`}>
      {pack.length === 0 && <p className="font-ui text-sm text-parchment-dark">{UI.emptyPack}</p>}
      <ul className="grid grid-cols-2 gap-1.5">
        {stacks.map(({ itemId, count }) => {
          const item = findItem(itemId);
          const uses = [item?.cooksTo && UI.cooks, item?.driesTo && UI.dries, item?.poundsTo && UI.pounds].filter(Boolean).join(' · ');
          const name = item?.name ?? itemId;
          return (
            <li key={itemId} className="flex flex-col rounded-lg bg-earth-soft/70 p-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-sm">{name}</span>
                {count > 1 && <span className="shrink-0 font-ui text-xs font-semibold text-parchment">× {count}</span>}
              </div>
              <div className="font-ui text-[11px] leading-snug text-parchment-dark/80">{item && item.food > 0 ? `${UI.food} +${item.food}` : item && item.gift >= 6 ? UI.gift : UI.material}{uses && ` · ${uses}`}</div>
              <div className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
                {item && item.food > 0 && <button onClick={() => actions.useOnSelf('eat_here', item.id)} className={SMALL}>{UI.eat}</button>}
                {hurt && REMEDIES[itemId] && <button onClick={() => actions.useOnSelf('tend_wounds', itemId)} className={SMALL}>{UI.tendWounds}</button>}
                <button onClick={() => actions.drop(itemId, false)} aria-label={`${count > 1 ? UI.dropOne : UI.drop}: ${name}`} className={SMALL}>{count > 1 ? UI.dropOne : UI.drop}</button>
                {count > 1 && <button onClick={() => actions.drop(itemId, true)} aria-label={`${UI.dropAll}: ${name}`} className={SMALL}>{UI.dropAll}</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {tools.length > 0 && <p className={`${LABEL} mt-4`}>{UI.tools}</p>}
      <ul className="mt-1 space-y-1.5">
        {tools.map((toolId) => {
          const tool = findTool(toolId);
          const use = isWeapon(toolId) ? { label: inHand === toolId ? UI.putAway : UI.hold, run: () => actions.wield(inHand === toolId ? null : toolId) } : toolUse[toolId];
          return (
            <li key={toolId} className="flex items-center justify-between gap-2 rounded-lg bg-earth-soft/70 px-2 py-1.5">
              <div>
                <div className="font-display text-sm">{tool?.name ?? toolId}</div>
                <div className="font-ui text-[11px] leading-snug text-parchment-dark/80">{tool?.use}</div>
              </div>
              {use && <button onClick={use.run} className={`${GHOST} shrink-0 px-2 py-1 text-xs`}>{use.label}</button>}
            </li>
          );
        })}
      </ul>
      <p className={`${LABEL} mt-4`}>{UI.attire}</p>
      <div className="mt-1 space-y-2">
        {LAYER_IDS.filter((layer) => garmentsFor(layer).length > 0).map((layer) => (
          <div key={layer}>
            <div className="font-ui text-xs text-parchment-dark">{UI.layers[layer]}</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <button onClick={() => actions.wear(layer, null)} aria-pressed={player.appearance.layers[layer] === null} className={`${GHOST} ${player.appearance.layers[layer] === null ? 'border-terracotta-light' : ''}`}>{UI.nothing}</button>
              {garmentsFor(layer).map((garment) => (
                <button key={garment.id} onClick={() => actions.wear(layer, garment.id)} aria-pressed={player.appearance.layers[layer] === garment.id} className={`${GHOST} ${player.appearance.layers[layer] === garment.id ? 'border-terracotta-light' : ''}`}>
                  {findGarment(garment.id)?.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

function Pause() {
  const together = useUi((ui) => ui.coop.stage === 'playing' || ui.coop.stage === 'lost');
  if (together) {
    return (
      <Sheet title={UI.menu}>
        <RoomCard />
        <div className="mt-3"><Settings /></div>
      </Sheet>
    );
  }
  return (
    <Sheet title={UI.menu}>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => actions.save()} className={BUTTON}>{UI.save}</button>
        <button onClick={() => actions.continueGame()} className={GHOST}>{UI.load}</button>
        <button onClick={() => actions.toMenu()} className={GHOST}>{UI.newJourney}</button>
        <button onClick={() => actions.openPanel('dev')} className={GHOST}>{UI.dev}</button>
      </div>
      <div className="mt-3"><Settings /></div>
    </Sheet>
  );
}

function WorldTab({ state }: { state: GameState }) {
  const hud = useUi((ui) => ui.hud);
  const player = playerAgent(state);
  if (!player || !state.playerChar) return null;
  const charId = state.playerChar;
  return (
    <>
      <p className="font-ui text-xs text-parchment-dark">
        {hud?.fps} fps · {UI.perf} {hud?.drawCalls} · {UI.people} {hud?.people} · seed {state.meta.seed} · save v{state.meta.version}
      </p>
      <p className="font-ui text-xs text-parchment-dark">{UI.companion}: {hud?.companionPlace}</p>
      <p className={`${LABEL} mt-3`}>{UI.stats}</p>
      <ul className="mt-1 grid grid-cols-2 gap-x-3 font-ui text-xs">
        {STATS.map((stat) => (
          <li key={stat.path} className="flex justify-between"><span>{stat.label}</span><span>{readStat(state, charId, stat.path).toFixed(1)}</span></li>
        ))}
      </ul>
      <p className={`${LABEL} mt-3`}>{UI.teleport}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {LANDMARKS.map((mark) => (
          <button key={mark.id} onClick={() => actions.devTeleport(mark.id)} className={GHOST}>{mark.id}</button>
        ))}
      </div>
      <p className={`${LABEL} mt-3`}>{UI.setHour}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {[6, 12, 16, 20, 30, 40, 54, 64].map((hours) => (
          <button key={hours} onClick={() => actions.devSetHour(hours)} className={GHOST}>d{Math.floor(hours / 24) + 1} {hours % 24}h</button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button onClick={() => actions.devSpawn()} className={GHOST}>{UI.spawn}</button>
        <button onClick={() => actions.setUndressed(!isUndressed(player.appearance))} aria-pressed={isUndressed(player.appearance)} className={GHOST}>{UI.nudity}: {UI.nudityNames[player.appearance.nudity]}</button>
      </div>
      <p className={`${LABEL} mt-3`}>{UI.playScene}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {listScenes().filter((scene) => !scene.id.startsWith('sign_')).map((scene) => (
          <button key={scene.id} onClick={() => actions.replayScene(scene.id)} className={GHOST}>{scene.id}</button>
        ))}
      </div>
    </>
  );
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    const done = (): void => setCopied(true);
    // Embedded viewers may refuse the clipboard; the text stays selectable either way.
    navigator.clipboard?.writeText(text).then(done).catch(() => setCopied(false));
  };
  return (
    <div className="mt-2">
      <button onClick={copy} className={GHOST}>{copied ? UI.copied : UI.copy}</button>
      <pre className="mt-1.5 max-h-48 select-text overflow-auto whitespace-pre-wrap break-words rounded-lg bg-earth-soft/80 p-2 font-mono text-[11px] text-parchment">{text}</pre>
    </div>
  );
}

/** Edits survive closing the panel, because the world keeps showing them. */
const drafts: Partial<Record<Variant, BodyMetrics>> = {};

function BodyTab({ initial }: { initial: Variant }) {
  const [body, setBody] = useState<Variant>(initial);
  const [json, setJson] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const fullDetail = getGame()?.view.characters.isFullDetail ?? true;
  const base = BODIES[body].metrics;
  const metrics = drafts[body] ?? base;
  const change = (next: BodyMetrics | undefined): void => {
    drafts[body] = next;
    setJson(null);
    actions.devSetMetrics(body, next ?? null);
    redraw((n) => n + 1);
  };
  const log = (): void => {
    const text = JSON.stringify(metrics);
    console.info(`[body metrics] ${body} ${text}`);
    setJson(text);
  };
  return (
    <>
      <button onClick={() => actions.devToggleFullDetail()} aria-pressed={fullDetail} className={`${GHOST} mb-3`}>{UI.fullDetail}: {fullDetail ? UI.on : UI.off}</button>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(UI.bodies) as Variant[]).map((id) => (
          <button key={id} aria-pressed={body === id} onClick={() => { setBody(id); setJson(null); }} className={`${GHOST} ${body === id ? 'border-terracotta-light' : ''}`}>{UI.bodies[id]}</button>
        ))}
      </div>
      <p className="mt-2 font-ui text-xs text-parchment-dark/80">{UI.metricsHelp}</p>
      {METRIC_KEYS.map((key) => (
        <label key={key} className="mt-2 block font-ui text-xs">
          <span className="flex justify-between"><span>{UI.metrics[key]}</span><span>{metrics[key].toFixed(3)}{key === 'headScale' ? '' : ' m'}</span></span>
          <input
            type="range"
            aria-label={UI.metrics[key]}
            min={base[key] * 0.7}
            max={base[key] * 1.4}
            step={0.001}
            value={metrics[key]}
            onChange={(event) => change({ ...metrics, [key]: Number(Number(event.target.value).toFixed(4)) })}
            className="w-full accent-terracotta-light"
          />
        </label>
      ))}
      <div className="mt-3 flex gap-1.5">
        <button onClick={log} className={BUTTON}>{UI.logJson}</button>
        <button onClick={() => change(undefined)} className={GHOST}>{UI.reset}</button>
      </div>
      {json && <CopyBox text={json} />}
    </>
  );
}

function PerfTab() {
  const perfOn = useUi((ui) => ui.perfOn);
  const captureText = useUi((ui) => ui.captureText);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => actions.togglePerf()} aria-pressed={perfOn} className={GHOST}>{UI.perfOverlay}: {perfOn ? UI.on : UI.off}</button>
        <button onClick={() => actions.runCapture()} className={BUTTON}>{UI.runCapture}</button>
        <button onClick={() => actions.runLoadTest()} className={BUTTON}>{UI.runLoadTest}</button>
      </div>
      <p className="mt-2 font-ui text-xs text-parchment-dark/80">{UI.captureHelp}</p>
      <p className="mt-2 font-ui text-xs text-parchment-dark/80">{UI.loadTestHelp}</p>
      {captureText && <p className={`${LABEL} mt-3`}>{UI.lastCapture}</p>}
      {captureText && <CopyBox text={captureText} />}
    </>
  );
}

/** Every sound by name, so one that is wrong can be pointed at. */
function SoundTab() {
  return (
    <div>
      <p className="mb-3 font-ui text-xs text-parchment-dark/80">{UI.soundHelp}</p>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(SOUNDS) as VoiceId[]).map((id) => (
          <button key={id} onClick={() => actions.devPlaySound(id)} className={GHOST}>{SOUNDS[id].label}</button>
        ))}
      </div>
    </div>
  );
}

type DevTab = keyof typeof UI.devTabs;

function Dev({ state }: { state: GameState }) {
  // A finished capture reopens this panel, so start on its results.
  const [tab, setTab] = useState<DevTab>(useUi.getState().captureText ? 'perf' : 'world');
  return (
    <Sheet title={UI.dev}>
      <div className="mb-3 flex gap-1.5" role="tablist">
        {(Object.keys(UI.devTabs) as DevTab[]).map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`${GHOST} ${tab === id ? 'border-terracotta-light' : ''}`}>{UI.devTabs[id]}</button>
        ))}
      </div>
      {tab === 'world' && <WorldTab state={state} />}
      {tab === 'body' && <BodyTab initial={playerAgent(state)?.variant ?? 'masc'} />}
      {tab === 'perf' && <PerfTab />}
      {tab === 'sound' && <SoundTab />}
    </Sheet>
  );
}

export function Panels() {
  const panel = useUi((ui) => ui.panel);
  useUi((ui) => ui.revision);
  const state = getGame()?.world.state;
  if (!panel || !state) return null;
  if (panel === 'journal') return <Journal state={state} />;
  if (panel === 'pack') return <Pack state={state} />;
  if (panel === 'dev') return <Dev state={state} />;
  if (panel === 'goals') return <Sheet title={UI.goals}><Goals state={state} /></Sheet>;
  if (panel === 'map') return <MapPanel state={state} />;
  return <Pause />;
}
