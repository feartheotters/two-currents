/* ================================================================== */
/*  Works out how much of the web build one player downloads. Most     */
/*  surface pictures are in it twice: a .ktx2 for Low and a .webp for  */
/*  High. A visit loads one of the two (src/view/packed.ts).           */
/* ================================================================== */

/** `earth_albedo-Dur6erux.ktx2` is the picture `earth_albedo`. The bundler adds the eight characters. */
const PICTURE = /^(.+)-[\w-]{8}\.(webp|ktx2)$/;
/** The code that opens .ktx2 files. */
const OPENS_PACKED = /^(packed|basis_transcoder)-[\w-]{8}\.(js|wasm)$/;

/**
 * Takes [file name, bytes] pairs, without folders. Anything not known to be for one setting only counts for both, so a new
 * kind of file can make the answer too big but never too small. That includes what loads late, such as sounds and endings.
 * Low on a graphics chip that cannot keep pictures packed loads the .webp files, so it downloads what High does.
 */
export function playerDownload(files) {
  const kinds = new Map();
  for (const [file] of files) {
    const [, name, kind] = PICTURE.exec(file) ?? [];
    if (name) kinds.set(name, [...(kinds.get(name) ?? []), kind]);
  }
  let low = 0;
  let high = 0;
  for (const [file, bytes] of files) {
    const [, name, kind] = PICTURE.exec(file) ?? [];
    const twice = name !== undefined && new Set(kinds.get(name)).size === 2;
    if (!(twice && kind === 'webp')) low += bytes;
    if (!(twice && kind === 'ktx2') && !OPENS_PACKED.test(file)) high += bytes;
  }
  return { low, high, most: Math.max(low, high) };
}
