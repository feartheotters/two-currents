import { describe, expect, it, vi } from 'vitest';
import { bytesOf, withRetry } from '../src/view/assets';

describe('loading files', () => {
  it('tries again after a lost request, and gives up after three', async () => {
    let calls = 0;
    const flaky = (failures: number) => async () => {
      calls += 1;
      if (calls <= failures) throw new Error('lost');
      return 'here';
    };
    expect(await withRetry(flaky(2), [1, 1])).toBe('here');
    expect(calls).toBe(3);
    calls = 0;
    await expect(withRetry(flaky(9), [1, 1])).rejects.toThrow('lost');
    expect(calls).toBe(3);
  });

  it('never fetches what is already inside the page', async () => {
    const fetching = vi.spyOn(globalThis, 'fetch');
    expect(new Uint8Array(await bytesOf('data:model/gltf-binary;base64,AQID'))).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetching).not.toHaveBeenCalled();
    fetching.mockRestore();
  });
});
