'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { AuthCard } from './auth-card';

export function VerifyView() {
  const t = useTranslations('auth');
  const { user, me, loading, resendVerification, refresh, landingPage } = useAuth();
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace('/login');
    else if (me?.status === 'ACTIVE') void landingPage().then((to) => router.replace(to));
  }, [loading, user, me, router, landingPage]);

  return (
    <AuthCard title={t('verifyTitle')} description={t('verifyHelp', { email: user?.email ?? '' })}>
      {msg ? (
        <Alert className="mb-4">
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col gap-3">
        <Button
          onClick={async () => {
            const profile = await refresh(true);
            if (profile?.status !== 'ACTIVE') setMsg(t('stillUnverified'));
          }}
        >
          {t('verified')}
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            await resendVerification();
            setMsg(t('linkSent'));
          }}
        >
          {t('resend')}
        </Button>
      </div>
    </AuthCard>
  );
}
