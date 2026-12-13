import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../config/env.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { FirebaseTokenVerifier } from './firebase-token-verifier.js';

const SIGNED_IN = 1_800_000_000; // seconds
function setup(platformRoles: string[] = []) {
  const account = { disabled: false, tokensValidAfterTime: new Date(0).toUTCString() };
  const getUser = vi.fn(async () => ({ ...account }));
  const auth = {
    verifyIdToken: async () => ({ uid: 'u1', auth_time: SIGNED_IN, platformRoles }),
    getUser,
  };
  const verifier = new FirebaseTokenVerifier(
    { auth } as unknown as FirebaseService,
    { AUTH_SESSION_CACHE_MS: 60_000 } as AppEnv,
  );
  const revoke = () => {
    account.tokensValidAfterTime = new Date((SIGNED_IN + 10) * 1000).toUTCString();
  };
  return { verifier, getUser, revoke };
}

describe('FirebaseTokenVerifier', () => {
  it('reuses the session check for a minute, then notices a revoked session', async () => {
    vi.useFakeTimers();
    const { verifier, getUser, revoke } = setup();
    await verifier.verify('t');
    await verifier.verify('t');
    expect(getUser).toHaveBeenCalledTimes(1);
    revoke();
    await vi.advanceTimersByTimeAsync(61_000);
    await verifier.verify('t'); // answered from memory while the check runs in the background
    await vi.advanceTimersByTimeAsync(1);
    await expect(verifier.verify('t')).rejects.toThrow('revoked');
    vi.useRealTimers();
  });

  it('never trusts an old answer after five minutes', async () => {
    vi.useFakeTimers();
    const { verifier, revoke } = setup();
    await verifier.verify('t');
    revoke();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    await expect(verifier.verify('t')).rejects.toThrow('revoked');
    vi.useRealTimers();
  });

  it('checks platform staff live on every request', async () => {
    const { verifier, revoke } = setup(['SUPER_ADMIN']);
    await verifier.verify('t');
    revoke();
    await expect(verifier.verify('t')).rejects.toThrow('revoked');
  });
});
