import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from './api';

describe('apiFetch', () => {
  it('sends the bearer token and parses JSON', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const out = await apiFetch<{ ok: boolean }>('/me', { idToken: 'abc' }, fetchImpl);
    expect(out.ok).toBe(true);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer abc');
  });

  it('maps the standard error envelope to ApiError', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'FORBIDDEN', message: 'nope', requestId: 'r1' } }),
          {
            status: 403,
          },
        ),
    );
    await expect(apiFetch('/x', {}, fetchImpl)).rejects.toMatchObject({
      status: 403,
      body: { code: 'FORBIDDEN', requestId: 'r1' },
    });
    await expect(apiFetch('/x', {}, fetchImpl)).rejects.toBeInstanceOf(ApiError);
  });
});
