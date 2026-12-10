'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';

/** Client-side redirect for signed-out / not-yet-active users. The API still enforces everything. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, me, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations('auth');

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (me && (me.status === 'PENDING_VERIFICATION' || me.status === 'INVITED'))
      router.replace('/verify-email');
  }, [loading, user, me, router, pathname]);

  if (me?.status === 'SUSPENDED' || me?.status === 'ARCHIVED') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Alert variant="destructive">
          <AlertDescription>{t('suspended')}</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (loading || !user || me?.status !== 'ACTIVE') {
    return (
      <div className="mx-auto max-w-5xl space-y-3 px-4 py-10">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  return <>{children}</>;
}

export function PageShell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-brand">{title}</h1>
        {actions}
      </div>
      {children}
    </div>
  );
}
