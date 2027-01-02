/* How large the big map is drawn. The panel around it cuts off what does not fit, so the map has to leave room for it. */

/** The panel's own padding and border, both sides together. */
export const MAP_FRAME = 26;
/** Kept clear around the panel, both sides together. */
export const MAP_MARGIN = 16;

/** Dots a side. Choosing a hearth, the map leaves room for the list and the button below it. */
export function mapSide(width: number, height: number, travelling: boolean): number {
  return Math.floor(Math.min(width - MAP_FRAME - MAP_MARGIN, height * (travelling ? 0.4 : 0.62), travelling ? height - 230 : 560));
}
