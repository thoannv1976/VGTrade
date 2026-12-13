import { describe, expect, it } from 'vitest';
import { TtlCache } from './ttl-cache.js';

describe('TtlCache', () => {
  it('shares one computation, forgets failures and drops the oldest entry', async () => {
    let n = 0;
    const c = new TtlCache<number>(1000, 2);
    const next = async () => ++n;
    expect(await Promise.all([c.get('a', next), c.get('a', next)])).toEqual([1, 1]);
    await expect(c.get('x', async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    expect(await c.get('x', next)).toBe(2);
    await c.get('b', next); // third key: 'a' is the oldest
    expect(await c.get('a', next)).toBe(4);
  });

  it('is off with ttl 0', async () => {
    let n = 0;
    const c = new TtlCache<number>(0);
    expect([await c.get('a', async () => ++n), await c.get('a', async () => ++n)]).toEqual([1, 2]);
  });
});
