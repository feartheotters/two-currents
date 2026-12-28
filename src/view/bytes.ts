/* Getting the bytes of an asset, from the web or from inside the page. */

const RETRY_AFTER = [600, 2000];

/** Tries a download again if it fails. A weak signal drops one request in many, and one lost file would stop the game. */
export async function withRetry<T>(load: () => Promise<T>, waits: readonly number[] = RETRY_AFTER): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (waits.length === 0) throw error;
    await new Promise((resolve) => setTimeout(resolve, waits[0]));
    return withRetry(load, waits.slice(1));
  }
}

/**
 * The bytes behind an asset URL. In the single-file build every asset is a data: URL, and it is
 * decoded here rather than fetched: sandboxed previews block fetch(), even for data: URLs.
 */
export async function bytesOf(url: string): Promise<ArrayBuffer> {
  const marker = ';base64,';
  const at = url.indexOf(marker);
  if (!url.startsWith('data:') || at < 0) {
    return withRetry(async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
      return response.arrayBuffer();
    });
  }
  const text = atob(url.slice(at + marker.length));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}
