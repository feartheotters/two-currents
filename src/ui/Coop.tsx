/* Playing together: the room on the title screen, how the other player is doing, and what to do when the line is lost. */

import { useState, type FormEvent } from 'react';
import { actions } from '../app/game';
import { useUi } from '../app/store';
import { LOVERS } from '../data/residents';
import { UI } from '../data/ui';
import { partnerOf } from '../sim/stats';
import { CHAR_IDS } from '../sim/types';
import { BUTTON, CHIP, GHOST, LABEL, PANEL } from './styles';

const fill = (text: string, words: Record<string, string>): string => text.replace(/\{(\w+)\}/g, (_, key: string) => words[key] ?? '');

/** A code that came with the link this page was opened by. */
export function invited(): string {
  return new URLSearchParams(window.location.search).get('room') ?? '';
}

/** Null where a link would lead nowhere, such as a page opened from a file. */
function linkTo(code: string): string | null {
  const { protocol, origin, pathname } = window.location;
  return protocol.startsWith('http') ? `${origin}${pathname}?room=${code}` : null;
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => setCopied(false));
  };
  return <button onClick={copy} className={GHOST}>{copied ? UI.copied : label}</button>;
}

function Code({ code }: { code: string }) {
  return <p className="select-text font-mono text-2xl tracking-widest text-terracotta-light" data-room={code}>{code}</p>;
}

function Share({ code }: { code: string }) {
  const link = linkTo(code);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <CopyButton label={UI.coopCopyCode} text={code} />
      {link && <CopyButton label={UI.coopCopyLink} text={link} />}
    </div>
  );
}

/** On the title screen: open a room, join one, or wait in one. */
export function Together() {
  const coop = useUi((ui) => ui.coop);
  const [code, setCode] = useState(invited);
  const join = (event: FormEvent): void => {
    event.preventDefault();
    actions.joinRoom(code);
  };
  const { stage } = coop;
  return (
    <section aria-label={UI.coop} className="rounded-xl border border-earth-line p-3">
      <h2 className="font-ui text-sm font-semibold">{UI.coop}</h2>
      {stage === 'waiting' && coop.code && coop.me ? (
        <div className="mt-1">
          <p className="font-ui text-xs text-parchment-dark">{fill(UI.coopWaiting, { name: LOVERS[coop.me].name })}</p>
          <div className="mt-2"><Code code={coop.code} /></div>
          <Share code={coop.code} />
          <p className="mt-2 font-ui text-xs text-parchment-dark/80">{UI.coopKeepOpen}</p>
          <button onClick={() => actions.leaveRoom()} className={`${GHOST} mt-2`}>{UI.coopCancel}</button>
        </div>
      ) : stage === 'opening' || stage === 'joining' ? (
        <div className="mt-1 flex items-center justify-between gap-2" role="status">
          <span className="font-ui text-xs text-parchment-dark">{fill(UI.coopBusy[stage], { code: coop.code ?? '' })}</span>
          <button onClick={() => actions.leaveRoom()} className={GHOST}>{UI.coopCancel}</button>
        </div>
      ) : (
        <>
          <p className="mt-1 font-ui text-xs text-parchment-dark/80">{UI.coopHelp}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CHAR_IDS.map((id) => (
              <button key={id} onClick={() => actions.openRoom(id)} className={GHOST}>{fill(UI.coopOpen, { name: LOVERS[id].name })}</button>
            ))}
          </div>
          <form onSubmit={join} className="mt-2 flex gap-2">
            <input value={code} onChange={(event) => setCode(event.target.value)} aria-label={UI.coopRoom} placeholder={UI.coopRoom} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} className="min-w-0 flex-1 rounded-lg border border-earth-line bg-earth-soft px-3 py-2 font-mono text-base uppercase text-parchment placeholder:font-ui placeholder:text-sm placeholder:normal-case placeholder:text-parchment-dark/60" />
            <button type="submit" disabled={code.trim() === ''} className={BUTTON}>{UI.coopJoin}</button>
          </form>
          {coop.last && <button onClick={() => actions.joinRoom(coop.last ?? '')} className="mt-2 font-ui text-xs text-parchment-dark underline">{fill(UI.coopBack, { code: coop.last })}</button>}
        </>
      )}
      {coop.trouble && <p role="alert" className="mt-2 font-ui text-xs text-terracotta-light">{UI.coopTrouble[coop.trouble]}</p>}
    </section>
  );
}

/** In the pause menu of a game for two. */
export function RoomCard() {
  const { code, me, partner } = useUi((ui) => ui.coop);
  if (!code || !me) return null;
  return (
    <section aria-label={UI.coop}>
      <p className={LABEL}>{UI.coop}</p>
      <div className="mt-1"><Code code={code} /></div>
      <p className="mt-1 font-ui text-sm">{fill(UI.coopWith[partner], { partner: LOVERS[partnerOf(me)].name, code })}</p>
      <Share code={code} />
      <p className="mt-3 font-ui text-xs text-parchment-dark/80">{UI.coopSaves}</p>
      <button onClick={() => actions.toMenu()} className={`${GHOST} mt-3`}>{UI.coopLeave}</button>
      <p className="mt-1 font-ui text-xs text-parchment-dark/80">{UI.coopLeaveHelp}</p>
    </section>
  );
}

/** Small notes at the top of the screen while playing. Nothing shows while all is well. */
export function RoomChips() {
  const { stage, me, partner, held, slow, theyRest, iWait } = useUi((ui) => ui.coop);
  if (stage !== 'playing' || !me) return null;
  const words = { partner: LOVERS[partnerOf(me)].name };
  const note = held ? UI.coopHeld : slow ? UI.coopSlow : partner === 'away' ? UI.coopWith.away : iWait ? UI.coopIWait : null;
  return (
    <>
      {note && <div className={CHIP}>{fill(note, words)}</div>}
      {theyRest && (
        <div className={`${CHIP} flex items-center gap-2`}>
          {fill(UI.coopTheyRest, words)}
          <button onClick={() => actions.letTimePass()} className="pointer-events-auto font-semibold text-terracotta-light underline">{UI.coopAgree}</button>
        </div>
      )}
    </>
  );
}

/** Over the still world, while the other half of it cannot be reached. */
export function LostCard() {
  const { stage, me, searching, trouble } = useUi((ui) => ui.coop);
  if (stage !== 'lost' || !me) return null;
  const words = { partner: LOVERS[partnerOf(me)].name };
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-3">
      <div role="alertdialog" aria-label={UI.coopLost} className={`${PANEL} w-full max-w-md p-4`}>
        <h2 className="font-display text-2xl">{UI.coopLost}</h2>
        <p className="mt-2 font-ui text-sm" role="status">{trouble ? UI.coopTrouble[trouble] : fill(searching ? UI.coopSearching : UI.coopNotFound, words)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {!searching && <button onClick={() => actions.findHost()} className={BUTTON}>{UI.coopRetry}</button>}
          <button onClick={() => actions.carryOn()} className={searching ? GHOST : BUTTON}>{UI.coopCarryOn}</button>
          <button onClick={() => actions.toMenu()} className={GHOST}>{UI.coopMenu}</button>
        </div>
      </div>
    </div>
  );
}
