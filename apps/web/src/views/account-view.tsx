'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { RoleBadges, scopeLabel } from './labels';

interface LoginEvent {
  id: string;
  at: string;
  ip: string | null;
  userAgent: string;
}

export function AccountView() {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const ts = useTranslations('status');
  const format = useFormatter();
  const { me, memberships, call, refresh } = useAuth();
  const { locale } = useLocale();
  const history = useApi<LoginEvent[]>('/me/login-events');
  const [error, setError] = useState<unknown>();
  if (!me) return null;

  return (
    <PageShell title={t('title')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('profile')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(undefined);
                try {
                  await call('/me', {
                    method: 'PATCH',
                    body: JSON.stringify({
                      fullName: String(new FormData(e.currentTarget).get('fullName')),
                      preferredLanguage: locale,
                    }),
                  });
                  await refresh();
                  toast.success(tc('saved'));
                } catch (err) {
                  setError(err);
                }
              }}
            >
              <div className="text-sm text-muted-foreground">
                {tc('email')}: <span className="font-medium text-foreground">{me.email}</span> ·{' '}
                <Badge variant="secondary">{ts(me.status)}</Badge>
              </div>
              <Input
                name="fullName"
                defaultValue={me.fullName ?? ''}
                maxLength={120}
                required
                aria-label={tc('name')}
              />
              <ApiErrorAlert error={error} />
              <Button type="submit">{tc('save')}</Button>
            </form>
            {me.platformRoles.length ? (
              <p className="mt-4 text-sm">
                {t('platformRoles')}: <RoleBadges roles={me.platformRoles} />
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('memberships')}</CardTitle>
          </CardHeader>
          <CardContent>
            {memberships.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noMemberships')}</p>
            ) : (
              <ul className="space-y-2">
                {memberships.map((m) => (
                  <li key={m.id} className="rounded-md border p-3 text-sm">
                    <div className="font-medium">{scopeLabel(m)}</div>
                    <RoleBadges roles={m.roles} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t('loginHistory')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ApiErrorAlert error={history.error} />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('time')}</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>{t('device')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(history.data ?? []).map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    {e.at
                      ? format.dateTime(new Date(e.at), { dateStyle: 'medium', timeStyle: 'short' })
                      : ''}
                  </TableCell>
                  <TableCell>{e.ip}</TableCell>
                  <TableCell className="max-w-md truncate text-xs text-muted-foreground">
                    {e.userAgent}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </PageShell>
  );
}
