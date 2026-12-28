/**
 * Swaps pieces of a three.js shader for others, in order. Throws if three.js no longer has a piece exactly once: a plain
 * `replace` would do nothing, and the picture would go wrong with no error after an upgrade.
 */
export function swap(source: string, ...pairs: readonly (readonly [from: string, to: string])[]): string {
  return pairs.reduce((text, [from, to]) => {
    const found = text.split(from).length - 1;
    if (found !== 1) throw new Error(`three.js shader: found ${found} of "${from}", expected 1`);
    // A function, so that a $ in the new text stays a $.
    return text.replace(from, () => to);
  }, source);
}
