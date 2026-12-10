'use client';

import { useTranslations } from 'next-intl';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ApiError } from '@/lib/api';

export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const details = Array.isArray(err.body.details)
      ? ` – ${(err.body.details as { path?: string; message?: string }[]).map((d) => `${d.path ? `${d.path}: ` : ''}${d.message ?? ''}`).join('; ')}`
      : '';
    return `${err.body.message}${details}`;
  }
  return err instanceof Error ? err.message : fallback;
}

export function ApiErrorAlert({ error }: { error: unknown }) {
  const t = useTranslations('common');
  if (!error) return null;
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <Alert variant="destructive" className="my-4">
      <AlertDescription>
        {forbidden ? t('forbidden') : errorMessage(error, t('error'))}
        {error instanceof ApiError && error.body.requestId ? (
          <span className="mt-1 block text-xs opacity-70">
            {t('requestId')}: {error.body.requestId}
          </span>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
