'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { PageShell } from '@/components/require-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth-context';
import { isAdmin } from '@/lib/roles';
import { RoleBadges } from './labels';

export function EduHome() {
  const t = useTranslations('edu');
  const { me, memberships } = useAuth();
  const classes = memberships.filter((m) => m.scopeType === 'CLASS' && m.classId);
  return (
    <PageShell
      title={t('title')}
      actions={
        me && isAdmin(me, memberships) ? (
          <Button variant="outline" nativeButton={false} render={<Link href="/admin" />}>
            {t('manageUniversity')}
          </Button>
        ) : null
      }
    >
      <h2 className="mb-3 text-lg font-semibold">{t('myClasses')}</h2>
      {classes.length === 0 ? (
        <p className="text-muted-foreground">{t('noClasses')}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {classes.map((m) => (
            <Link key={m.id} href={`/edu/classes/${m.classId}`}>
              <Card className="h-full transition hover:shadow-md">
                <CardHeader>
                  <CardTitle className="text-brand">{m.classCode}</CardTitle>
                  <CardDescription>{m.className}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <div>{m.universityName}</div>
                  <RoleBadges roles={m.roles} />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </PageShell>
  );
}
