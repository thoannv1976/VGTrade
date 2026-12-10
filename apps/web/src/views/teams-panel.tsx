'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert, errorMessage } from '@/components/api-error';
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
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import type { ClassInfo } from './class-view';

export interface TeamRow {
  id: string;
  name: string;
  memberCount: number;
  joinCode?: string;
  companyId: string;
  companyName: string | null;
  companyStatus: string | null;
  planStatus?: string | null;
  storeStatus: string | null;
  storeSlug: string | null;
  mine: boolean;
}

const selectCls = 'h-9 rounded-md border bg-white px-2 text-sm';

export function StatusPill({
  group,
  value,
}: {
  group: 'companyStatus' | 'planStatus' | 'storeStatus';
  value?: string | null;
}) {
  const t = useTranslations('company');
  if (!value) return null;
  const good = ['ACTIVE', 'APPROVED', 'PUBLISHED'].includes(value);
  const warn = ['SUBMITTED', 'PLAN_SUBMITTED'].includes(value);
  const bad = ['REJECTED', 'SUSPENDED'].includes(value);
  return (
    <Badge variant={good ? 'default' : bad ? 'destructive' : warn ? 'secondary' : 'outline'}>
      {t(`${group}.${value}` as 'companyStatus.DRAFT')}
    </Badge>
  );
}

/** Lecturer view: class team settings, bulk formation and plan reviews. */
export function TeamsPanel({
  cls,
  onChange,
}: {
  cls: ClassInfo & { settings: ClassInfo['settings'] & { teamFormation?: string } };
  onChange: () => void;
}) {
  const t = useTranslations('teams');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const teams = useApi<TeamRow[]>(`/classes/${cls.id}/teams`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [comment, setComment] = useState('');

  async function run(fn: () => Promise<unknown>, success?: (r: never) => string) {
    setBusy(true);
    setError(undefined);
    try {
      const r = await fn();
      if (success) toast.success(success(r as never));
      await teams.reload();
      onChange();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body: object = {}) =>
    call(path, { method: 'POST', body: JSON.stringify(body) });

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('settings')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run(
                  () =>
                    call(`/classes/${cls.id}/settings`, {
                      method: 'PATCH',
                      body: JSON.stringify({
                        teamFormation: f.get('teamFormation'),
                        teamSizeMin: Number(f.get('min')),
                        teamSizeMax: Number(f.get('max')),
                      }),
                    }),
                  () => tc('saved'),
                );
              }}
            >
              <label className="block">
                {t('formation')}
                <select
                  name="teamFormation"
                  className={`${selectCls} mt-1 w-full`}
                  defaultValue={cls.settings.teamFormation ?? 'LECTURER'}
                >
                  <option value="LECTURER">{t('formationLECTURER')}</option>
                  <option value="SELF">{t('formationSELF')}</option>
                </select>
              </label>
              <div className="flex gap-2">
                <label className="flex-1">
                  {t('sizeMin')}
                  <Input
                    name="min"
                    type="number"
                    min={1}
                    max={20}
                    defaultValue={cls.settings.teamSizeMin}
                  />
                </label>
                <label className="flex-1">
                  {t('sizeMax')}
                  <Input
                    name="max"
                    type="number"
                    min={1}
                    max={20}
                    defaultValue={cls.settings.teamSizeMax}
                  />
                </label>
              </div>
              <Button type="submit" size="sm" disabled={busy}>
                {tc('save')}
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('fromImport')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () => post(`/classes/${cls.id}/teams/from-import`),
                  (r: { teamsCreated: number; membersAdded: number }) =>
                    t('formed', { teams: r.teamsCreated, members: r.membersAdded }),
                )
              }
            >
              {t('fromImport')}
            </Button>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const size = Number(new FormData(e.currentTarget).get('size'));
                void run(
                  () => post(`/classes/${cls.id}/teams/auto-split`, { teamSize: size }),
                  (r: { teamsCreated: number; membersAdded: number }) =>
                    t('formed', { teams: r.teamsCreated, members: r.membersAdded }),
                );
              }}
            >
              <label className="text-sm">
                {t('teamSize')}
                <Input
                  name="size"
                  type="number"
                  min={1}
                  max={20}
                  defaultValue={5}
                  className="w-20"
                />
              </label>
              <Button
                type="submit"
                variant="outline"
                disabled={busy}
                className="h-auto whitespace-normal py-1.5 text-left"
              >
                {t('autoSplit')}
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('newTeam')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                void run(
                  async () => {
                    await post(`/classes/${cls.id}/teams`, {
                      name: f.get('name'),
                      companyName: f.get('companyName') || undefined,
                    });
                    form.reset();
                  },
                  () => tc('saved'),
                );
              }}
            >
              <Input name="name" placeholder={t('teamName')} required minLength={2} />
              <Input name="companyName" placeholder={t('companyName')} />
              <Button type="submit" size="sm" disabled={busy}>
                {tc('create')}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <ApiErrorAlert error={error ?? teams.error} />
      <Input
        placeholder={t('reviewComment')}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={2000}
        className="max-w-xl"
      />
      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('teamName')}</TableHead>
              <TableHead>{t('company')}</TableHead>
              <TableHead>{t('members')}</TableHead>
              <TableHead>{t('companyStatus')}</TableHead>
              <TableHead>{t('planStatus')}</TableHead>
              <TableHead>{t('storeStatus')}</TableHead>
              <TableHead>{t('joinCode')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(teams.data ?? []).map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>
                  <Link
                    className="text-brand underline"
                    href={`/seller/companies/${row.companyId}`}
                  >
                    {row.companyName}
                  </Link>
                </TableCell>
                <TableCell>
                  {row.memberCount}/{cls.settings.teamSizeMax}
                </TableCell>
                <TableCell>
                  <StatusPill group="companyStatus" value={row.companyStatus} />
                </TableCell>
                <TableCell>
                  <StatusPill group="planStatus" value={row.planStatus} />
                </TableCell>
                <TableCell>
                  <StatusPill group="storeStatus" value={row.storeStatus} />
                </TableCell>
                <TableCell className="font-mono text-xs">{row.joinCode}</TableCell>
                <TableCell className="space-x-1 whitespace-nowrap">
                  {row.planStatus === 'SUBMITTED' ? (
                    <>
                      <Button
                        size="xs"
                        disabled={busy}
                        onClick={() => void review(row.companyId, 'approve')}
                      >
                        {t('approve')}
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void review(row.companyId, 'reject')}
                      >
                        {t('reject')}
                      </Button>
                    </>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  async function review(companyId: string, action: 'approve' | 'reject') {
    try {
      await post(`/companies/${companyId}/plan/${action}`, { comment: comment || undefined });
      setComment('');
      await teams.reload();
    } catch (err) {
      toast.error(errorMessage(err, tc('error')));
    }
  }
}

/** Student view: my team, or create/join one when the class uses self-formation. */
export function MyTeamPanel({
  cls,
}: {
  cls: ClassInfo & { settings: ClassInfo['settings'] & { teamFormation?: string } };
}) {
  const t = useTranslations('teams');
  const { memberships, call, refresh } = useAuth();
  const [error, setError] = useState<unknown>();
  const mine = memberships.find((m) => m.scopeType === 'COMPANY' && m.classId === cls.id);

  async function act(path: string, body: object) {
    setError(undefined);
    try {
      await call(path, { method: 'POST', body: JSON.stringify(body) });
      await refresh();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('myTeam')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {mine ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-lg font-semibold text-brand">{mine.companyName}</span>
            <StatusPill group="companyStatus" value={mine.companyStatus} />
            <Button
              nativeButton={false}
              render={<Link href={`/seller/companies/${mine.companyId}`} />}
            >
              {t('openCompany')}
            </Button>
          </div>
        ) : cls.settings.teamFormation === 'SELF' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void act(`/classes/${cls.id}/teams`, {
                  name: f.get('name'),
                  companyName: f.get('companyName') || undefined,
                });
              }}
            >
              <p className="text-sm font-medium">{t('createOwn')}</p>
              <Input name="name" placeholder={t('teamName')} required minLength={2} />
              <Input name="companyName" placeholder={t('companyName')} />
              <Button type="submit" size="sm">
                {t('newTeam')}
              </Button>
            </form>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act(`/classes/${cls.id}/teams/join`, {
                  joinCode: new FormData(e.currentTarget).get('code'),
                });
              }}
            >
              <p className="text-sm font-medium">{t('joinWithCode')}</p>
              <Input
                name="code"
                placeholder="ABC234"
                required
                minLength={4}
                maxLength={12}
                className="font-mono uppercase"
              />
              <Button type="submit" size="sm" variant="outline">
                {t('join')}
              </Button>
            </form>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noTeamLecturer')}</p>
        )}
        <ApiErrorAlert error={error} />
      </CardContent>
    </Card>
  );
}
