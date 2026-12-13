'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth-context';
import { isPlatformStaff } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import {
  AuditPanel,
  CompaniesAdmin,
  PlatformOverview,
  ReportsPanel,
} from './growth/platform-panels';

interface University {
  id: string;
  name: string;
  shortName: string;
  country: string;
  status: string;
}

export function AdminHome() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const tcat = useTranslations('catalog');
  const tm = useTranslations('mkt');
  const { me, call } = useAuth();
  const unis = useApi<University[]>('/universities');
  const [error, setError] = useState<unknown>();
  const staff = me ? isPlatformStaff(me) : false;

  return (
    <PageShell
      title={t('title')}
      actions={
        staff ? (
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/catalog" />}>
            {tcat('title')}
          </Button>
        ) : null
      }
    >
      {staff ? (
        <div className="mb-8 space-y-6">
          <PlatformOverview />
          <Tabs defaultValue="reports">
            <TabsList>
              <TabsTrigger value="reports">{tm('moderation')}</TabsTrigger>
              <TabsTrigger value="companies">{tm('companies')}</TabsTrigger>
              <TabsTrigger value="audit">{tm('audit')}</TabsTrigger>
            </TabsList>
            <TabsContent value="reports">
              <ReportsPanel />
            </TabsContent>
            <TabsContent value="companies">
              <CompaniesAdmin />
            </TabsContent>
            <TabsContent value="audit">
              <AuditPanel />
            </TabsContent>
          </Tabs>
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-semibold">{t('universities')}</h2>
          <ApiErrorAlert error={unis.error} />
          {unis.data?.length === 0 ? (
            <p className="text-muted-foreground">{t('noAccess')}</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {(unis.data ?? []).map((u) => (
              <Link key={u.id} href={`/admin/universities/${u.id}`}>
                <Card className="transition hover:shadow-md">
                  <CardHeader>
                    <CardTitle className="text-brand">{u.name}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    {u.shortName} · {u.id} · {u.country}
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
        {staff ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('newUniversity')}</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  setError(undefined);
                  try {
                    await call('/universities', {
                      method: 'POST',
                      body: JSON.stringify({
                        name: f.get('name'),
                        shortName: f.get('shortName'),
                        slug: f.get('slug'),
                        country: 'VN',
                      }),
                    });
                    form.reset();
                    await unis.reload();
                  } catch (err) {
                    setError(err);
                  }
                }}
              >
                <Input name="name" placeholder={tc('name')} required />
                <Input name="shortName" placeholder={t('shortName')} required />
                <Input
                  name="slug"
                  placeholder={t('slug')}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                />
                <ApiErrorAlert error={error} />
                <Button type="submit">{tc('create')}</Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </PageShell>
  );
}
