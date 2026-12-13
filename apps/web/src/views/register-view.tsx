'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authErrorKey, useAuth } from '@/lib/auth-context';
import { AuthCard, Field } from './auth-card';

export function RegisterView() {
  const t = useTranslations('auth');
  const tc = useTranslations('common');
  const { signUp } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <AuthCard title={t('signUpTitle')}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const password = String(f.get('password'));
          if (password.length < 8) return setError(t('weakPassword'));
          setBusy(true);
          setError(null);
          try {
            await signUp(String(f.get('email')), password, String(f.get('fullName')));
            form.reset(); // the page stays alive in memory after leaving it
            router.push('/verify-email');
          } catch (err) {
            const key = authErrorKey(err);
            setError(key ? t(key) : tc('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="fullName" label={t('fullName')}>
          <Input id="fullName" name="fullName" autoComplete="name" required maxLength={120} />
        </Field>
        <Field id="email" label={tc('email')}>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field id="password" label={t('password')}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </Field>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {t('signUp')}
        </Button>
      </form>
      <p className="mt-6 text-sm">
        {t('haveAccount')}{' '}
        <Link href="/login" className="text-brand underline">
          {t('signIn')}
        </Link>
      </p>
    </AuthCard>
  );
}
