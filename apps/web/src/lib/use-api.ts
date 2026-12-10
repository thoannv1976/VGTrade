'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './auth-context';

/** Fetch an API resource for the signed-in user. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const { call, me } = useAuth();
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(Boolean(path));

  const reload = useCallback(async () => {
    if (!path || me?.status !== 'ACTIVE') return;
    setLoading(true);
    setError(undefined);
    try {
      setData(await call<T>(path));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [path, call, me?.status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetching on mount / dependency change
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}
