'use client';

import { useCallback } from 'react';
import { API_BASE_URL, ApiError } from './api';
import { useAuth } from './auth-context';

/** Download an authenticated binary API resource (e.g. a PDF) as a file. */
export function useDownload() {
  const { user } = useAuth();
  return useCallback(
    async (path: string, filename: string) => {
      const token = user ? await user.getIdToken() : undefined;
      const res = await fetch(`${API_BASE_URL}${path}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok)
        throw new ApiError(res.status, { code: 'DOWNLOAD_FAILED', message: res.statusText });
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    [user],
  );
}
