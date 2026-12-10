'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-context';
import { AuthCard, Field } from './auth-card';

/** Password reset; also the activation path for students imported by a lecturer. */
export function ResetView({ mode }: { mode: 'reset' | 'activate' }) {
  const t = useTranslations('auth');
  const tc = useTranslations('common');
  const { sendReset } = useAuth();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <AuthCard
      title={mode === 'activate' ? t('activateTitle') : t('resetTitle')}
      description={mode === 'activate' ? t('activateHelp') : t('resetHelp')}
    >
      {sent ? (
        <Alert>
          <AlertDescription>{t('linkSent')}</AlertDescription>
        </Alert>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await sendReset(String(new FormData(e.currentTarget).get('email')));
              setSent(true);
            } catch {
              setError(tc('error'));
            }
          }}
        >
          <Field id="email" label={tc('email')}>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" className="w-full">
            {t('sendLink')}
          </Button>
        </form>
      )}
      <Link href="/login" className="mt-6 block text-sm text-brand underline">
        {t('signIn')}
      </Link>
    </AuthCard>
  );
}
