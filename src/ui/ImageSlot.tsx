/* ================================================================== */
/*  ImageSlot: the only way a picture gets on screen.                  */
/*  Takes a slot id, looks up the manifest entry, and falls back to a  */
/*  labelled box if the slot or its file is missing.                   */
/* ================================================================== */

import { useEffect, useState } from 'react';
import { getSlot, type Ratio } from '../data/images';
import { slotUrl } from '../data/imageUrls';

interface Props {
  slotId: string;
  className?: string;
}

const ASPECT: Record<Ratio, string> = { '3:4': '3 / 4', '16:9': '16 / 9' };

export function ImageSlot({ slotId, className = '' }: Props) {
  const slot = getSlot(slotId);
  const url = slotUrl(slotId);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [slotId]);

  const style = { aspectRatio: ASPECT[slot?.ratio ?? '16:9'] };
  const label = slot?.alt ?? slotId;

  if (!slot || !url || failed) {
    return (
      <div role="img" aria-label={label} style={style} className={`flex w-full items-center justify-center border border-dashed border-earth-line bg-earth-soft p-2 text-center font-ui text-xs text-parchment-dark ${className}`}>
        {label}
      </div>
    );
  }
  return <img src={url} alt={slot.alt} style={style} className={`block w-full object-cover ${className}`} onError={() => setFailed(true)} />;
}
