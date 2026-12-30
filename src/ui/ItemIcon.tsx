/* The picture of a thing: one square of the sheet that scripts/drawIcons.mjs makes from the game's own models. */

import sheet from '../assets/icons.webp';
import { ICON_COLUMNS, ICON_IDS } from '../data/icons';

const ROWS = Math.ceil(ICON_IDS.length / ICON_COLUMNS);

/** `size` is a pair of Tailwind classes. Draws nothing for something with no picture. */
export function ItemIcon({ id, size = 'h-10 w-10' }: { id: string; size?: string }) {
  const index = ICON_IDS.indexOf(id);
  if (index < 0) return null;
  const across = ((index % ICON_COLUMNS) / (ICON_COLUMNS - 1)) * 100;
  const down = (Math.floor(index / ICON_COLUMNS) / Math.max(1, ROWS - 1)) * 100;
  return (
    // Lighter than the panels, so that dark things such as mussels show.
    <span aria-hidden className={`${size} block shrink-0 rounded-lg bg-parchment/35 p-0.5`}>
      <span className="block h-full w-full bg-no-repeat" style={{ backgroundImage: `url(${sheet})`, backgroundSize: `${ICON_COLUMNS * 100}% ${ROWS * 100}%`, backgroundPosition: `${across}% ${down}%` }} />
    </span>
  );
}
