/* The frame every side panel sits in. */

import type { ReactNode } from 'react';
import { actions } from '../app/game';
import { UI } from '../data/ui';
import { HEADING, PANEL } from './styles';

/** `head` stays put above what scrolls. `mark` stands in for the title, and then the way out is a cross, not a word. */
export function Sheet({ title, mark, head, children }: { title: string; mark?: ReactNode; head?: ReactNode; children: ReactNode }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center p-2 sm:inset-y-0 sm:left-auto sm:right-0 sm:items-start sm:pt-14">
      <div className={`${PANEL} flex max-h-[72vh] w-full max-w-md flex-col sm:max-h-[84vh] sm:w-96`}>
        <div className="flex items-center justify-between border-b border-earth-line/60 px-4 py-2">
          <h2 aria-label={title} className={HEADING}>{mark ?? title}</h2>
          <button onClick={() => actions.openPanel(null)} aria-label={UI.close} className={mark ? '-my-1 -mr-3 h-11 w-11 font-ui text-lg text-parchment-dark' : 'font-ui text-sm text-parchment-dark underline'}>{mark ? '✕' : UI.close}</button>
        </div>
        {head}
        <div className="overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}
