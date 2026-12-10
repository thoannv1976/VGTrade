'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { PageShell } from '@/components/require-auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth-context';
import { RoleBadges } from './labels';
import { StatusPill } from './teams-panel';

export function SellerHome() {
  const t = useTranslations('company');
  const { memberships } = useAuth();
  const companies = memberships.filter((m) => m.scopeType === 'COMPANY' && m.companyId);
  return (
    <PageShell title={t('seller')}>
      <h2 className="mb-3 text-lg font-semibold">{t('myCompanies')}</h2>
      {companies.length === 0 ? (
        <p className="text-muted-foreground">{t('noCompanies')}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {companies.map((m) => (
            <Link key={m.id} href={`/seller/companies/${m.companyId}`}>
              <Card className="h-full transition hover:shadow-md">
                <CardHeader>
                  <CardTitle className="text-brand">{m.companyName}</CardTitle>
                  <CardDescription>
                    {m.classCode} · {m.universityName}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <StatusPill group="companyStatus" value={m.companyStatus} />
                  <RoleBadges roles={m.roles.filter((r) => r.startsWith('COMPANY_'))} />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </PageShell>
  );
}
