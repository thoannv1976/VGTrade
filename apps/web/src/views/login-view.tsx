'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authErrorKey, useAuth } from '@/lib/auth-context';
import { AuthCard, Field } from './auth-card';

/** Only paths of this site – never another host (`//host`, `/\\host`). */
function safeNext(next: string | null): string | null {
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}

export function LoginView() {
  const t = useTranslations('auth');
  const tc = useTranslations('common');
  const { signIn, signInWithGoogle, landingPage } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>, form?: HTMLFormElement) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      form?.reset(); // Next.js keeps visited pages alive: do not keep the password in them
      router.push(next ?? (await landingPage()));
    } catch (err) {
      const key = authErrorKey(err);
      setError(key ? t(key) : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title={t('signInTitle')}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void run(
            () => signIn(String(f.get('email')), String(f.get('password'))),
            e.currentTarget,
          );
        }}
      >
        <Field id="email" label={tc('email')}>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field id="password" label={t('password')}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {t('signIn')}
        </Button>
      </form>
      <div className="my-4 text-center text-xs uppercase text-muted-foreground">{t('or')}</div>
      <Button
        variant="outline"
        className="w-full"
        disabled={busy}
        onClick={() => void run(signInWithGoogle)}
      >
        {t('google')}
      </Button>
      <div className="mt-6 space-y-2 text-sm">
        <Link href="/forgot-password" className="block text-brand underline">
          {t('forgot')}
        </Link>
        <Link href="/activate" className="block text-brand underline">
          {t('activateLink')}
        </Link>
        <p>
          {t('noAccount')}{' '}
          <Link href="/register" className="text-brand underline">
            {t('signUp')}
          </Link>
        </p>
      </div>
    </AuthCard>
  );
}
