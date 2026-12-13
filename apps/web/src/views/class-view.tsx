'use client';

import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth-context';
import { isPlatformStaff } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import { AiBuyersPanel } from './ai/ai-panels';
import { AssignmentsPanel } from './edu/assignments';
import {
  ActivityPanel,
  GradebookPanel,
  LeaderboardPanel,
  MyGradesPanel,
  RubricPanel,
  ScenariosPanel,
  SimulationPanel,
} from './edu/class-panels';
import { ReportsPanel } from './growth/platform-panels';
import { ImportWizard } from './import-wizard';
import { ProductReviewPanel } from './product-review-panel';
import { MyTeamPanel, TeamsPanel } from './teams-panel';
import { RoleBadges, StatusBadge } from './labels';

export interface ClassInfo {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  status: string;
  studentCount: number;
  settings: { teamSizeMin: number; teamSizeMax: number; teamFormation?: string };
}

interface Member {
  membershipId: string;
  userId: string;
  roles: string[];
  email: string | null;
  fullName: string | null;
  accountStatus: string | null;
  studentId: string | null;
  group: string | null;
  company: string | null;
  companyRole: string | null;
}

export function ClassView() {
  const { classId } = useParams<{ classId: string }>();
  const t = useTranslations('edu');
  const tt = useTranslations('teams');
  const tp = useTranslations('products');
  const tc = useTranslations('common');
  const te = useTranslations('educ');
  const ta = useTranslations('ai');
  const tm = useTranslations('mkt');
  const { me, memberships } = useAuth();
  const tab = useSearchParams().get('tab');
  const cls = useApi<ClassInfo>(`/classes/${classId}`);

  // UI hint only: who may manage this class. The API decides.
  const mine = memberships.filter(
    (m) => m.classId === classId || (m.tenantId === cls.data?.tenantId && m.scopeType !== 'CLASS'),
  );
  const canManage =
    (me && isPlatformStaff(me)) ||
    mine.some((m) =>
      m.roles.some((r) => ['LECTURER', 'UNIVERSITY_ADMIN', 'FACULTY_ADMIN'].includes(r)),
    );
  const canAddLecturer =
    (me && isPlatformStaff(me)) ||
    mine.some((m) => m.roles.some((r) => ['UNIVERSITY_ADMIN', 'FACULTY_ADMIN'].includes(r)));

  if (cls.error)
    return (
      <PageShell title={t('classInfo')}>
        <ApiErrorAlert error={cls.error} />
      </PageShell>
    );
  if (!cls.data) return <PageShell title={tc('loading')}>{null}</PageShell>;
  const c = cls.data;

  return (
    <PageShell title={`${c.code} – ${c.name}`}>
      <div className="mb-6 flex flex-wrap gap-3 text-sm text-muted-foreground">
        <StatusBadge status={c.status} />
        <span>{t('studentCount', { count: c.studentCount })}</span>
        <span>{t('teamSize', { min: c.settings.teamSizeMin, max: c.settings.teamSizeMax })}</span>
      </div>
      {canManage ? (
        <Tabs defaultValue={tab ?? 'members'}>
          <TabsList className="h-auto! flex-wrap justify-start [&>*]:flex-none [&>*]:h-8">
            <TabsTrigger value="members">{t('members')}</TabsTrigger>
            <TabsTrigger value="teams">{tt('tab')}</TabsTrigger>
            <TabsTrigger value="review">{tp('reviewTab')}</TabsTrigger>
            <TabsTrigger value="assignments">{te('assignments')}</TabsTrigger>
            <TabsTrigger value="gradebook">{te('gradebook')}</TabsTrigger>
            <TabsTrigger value="rubric">{te('rubric')}</TabsTrigger>
            <TabsTrigger value="simulation">{te('simulation')}</TabsTrigger>
            <TabsTrigger value="scenarios">{te('scenarios')}</TabsTrigger>
            <TabsTrigger value="leaderboard">{te('leaderboard')}</TabsTrigger>
            <TabsTrigger value="aibuyers">{ta('buyers')}</TabsTrigger>
            <TabsTrigger value="reports">{tm('reports')}</TabsTrigger>
            <TabsTrigger value="activity">{te('activity')}</TabsTrigger>
            <TabsTrigger value="import">{t('import')}</TabsTrigger>
            <TabsTrigger value="add">{t('addMember')}</TabsTrigger>
          </TabsList>
          <TabsContent value="members">
            <MembersTable classId={classId} onChange={cls.reload} />
          </TabsContent>
          <TabsContent value="teams">
            <TeamsPanel cls={c} onChange={cls.reload} />
          </TabsContent>
          <TabsContent value="review">
            <ProductReviewPanel classId={classId} />
          </TabsContent>
          <TabsContent value="assignments">
            <AssignmentsPanel classId={classId} />
          </TabsContent>
          <TabsContent value="gradebook">
            <GradebookPanel classId={classId} />
          </TabsContent>
          <TabsContent value="rubric">
            <RubricPanel classId={classId} />
          </TabsContent>
          <TabsContent value="simulation">
            <SimulationPanel classId={classId} />
          </TabsContent>
          <TabsContent value="scenarios">
            <ScenariosPanel classId={classId} canManage />
          </TabsContent>
          <TabsContent value="leaderboard">
            <LeaderboardPanel classId={classId} canManage />
          </TabsContent>
          <TabsContent value="aibuyers">
            <AiBuyersPanel classId={classId} />
          </TabsContent>
          <TabsContent value="reports">
            <ReportsPanel classId={classId} />
          </TabsContent>
          <TabsContent value="activity">
            <ActivityPanel classId={classId} />
          </TabsContent>
          <TabsContent value="import">
            <ImportWizard classInfo={c} onImported={cls.reload} />
          </TabsContent>
          <TabsContent value="add">
            <AddMember
              classId={classId}
              allowLecturer={Boolean(canAddLecturer)}
              onAdded={cls.reload}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            <RoleBadges roles={[...new Set(mine.flatMap((m) => m.roles))]} />
          </div>
          <Tabs defaultValue={tab ?? 'team'}>
            <TabsList className="h-auto! flex-wrap justify-start [&>*]:flex-none [&>*]:h-8">
              <TabsTrigger value="team">{tt('tab')}</TabsTrigger>
              <TabsTrigger value="assignments">{te('assignments')}</TabsTrigger>
              <TabsTrigger value="grades">{te('myGrades')}</TabsTrigger>
              <TabsTrigger value="scenarios">{te('scenarios')}</TabsTrigger>
              <TabsTrigger value="leaderboard">{te('leaderboard')}</TabsTrigger>
              <TabsTrigger value="rubric">{te('rubric')}</TabsTrigger>
            </TabsList>
            <TabsContent value="team">
              <MyTeamPanel cls={c} />
            </TabsContent>
            <TabsContent value="assignments">
              <AssignmentsPanel classId={classId} />
            </TabsContent>
            <TabsContent value="grades">
              <MyGradesPanel classId={classId} />
            </TabsContent>
            <TabsContent value="scenarios">
              <ScenariosPanel classId={classId} canManage={false} />
            </TabsContent>
            <TabsContent value="leaderboard">
              <LeaderboardPanel classId={classId} canManage={false} />
            </TabsContent>
            <TabsContent value="rubric">
              <RubricPanel classId={classId} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </PageShell>
  );
}

function MembersTable({ classId, onChange }: { classId: string; onChange: () => void }) {
  const t = useTranslations('edu');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const { call } = useAuth();
  const members = useApi<Member[]>(`/classes/${classId}/members`);
  const [filter, setFilter] = useState('');
  const rows = (members.data ?? []).filter((m) =>
    `${m.studentId} ${m.fullName} ${m.email} ${m.group} ${m.company}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );

  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={members.error} />
      <Input
        placeholder={t('search')}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="max-w-sm"
      />
      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('studentId')}</TableHead>
              <TableHead>{tc('name')}</TableHead>
              <TableHead>{tc('email')}</TableHead>
              <TableHead>{t('role')}</TableHead>
              <TableHead>{t('group')}</TableHead>
              <TableHead>{t('company')}</TableHead>
              <TableHead>{t('companyRole')}</TableHead>
              <TableHead>{t('account')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((m) => (
              <TableRow key={m.membershipId}>
                <TableCell className="font-mono text-xs">{m.studentId}</TableCell>
                <TableCell>{m.fullName}</TableCell>
                <TableCell className="text-xs">{m.email}</TableCell>
                <TableCell>
                  <RoleBadges roles={m.roles} />
                </TableCell>
                <TableCell>{m.group}</TableCell>
                <TableCell>{m.company}</TableCell>
                <TableCell>{m.companyRole ? tr(m.companyRole) : ''}</TableCell>
                <TableCell>
                  <StatusBadge status={m.accountStatus} />
                </TableCell>
                <TableCell>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (
                        !window.confirm(t('revokeConfirm', { name: m.fullName ?? m.email ?? '' }))
                      )
                        return;
                      try {
                        await call(`/memberships/${m.membershipId}`, { method: 'DELETE' });
                        await members.reload();
                        onChange();
                      } catch (err) {
                        toast.error((err as Error).message);
                      }
                    }}
                  >
                    {t('revoke')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {members.loading ? <p className="text-sm text-muted-foreground">{tc('loading')}</p> : null}
    </div>
  );
}

function AddMember({
  classId,
  allowLecturer,
  onAdded,
}: {
  classId: string;
  allowLecturer: boolean;
  onAdded: () => void;
}) {
  const t = useTranslations('edu');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const { call } = useAuth();
  const [error, setError] = useState<unknown>();
  const roles = ['STUDENT', 'TEACHING_ASSISTANT', ...(allowLecturer ? ['LECTURER'] : [])];
  return (
    <Card className="mt-4 max-w-lg">
      <CardHeader>
        <CardTitle>{t('addMember')}</CardTitle>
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
              await call('/memberships', {
                method: 'POST',
                body: JSON.stringify({
                  email: String(f.get('email')),
                  fullName: String(f.get('fullName')) || undefined,
                  scopeType: 'CLASS',
                  scopeId: classId,
                  roles: [String(f.get('role'))],
                }),
              });
              toast.success(t('memberAdded'));
              form.reset();
              onAdded();
            } catch (err) {
              setError(err);
            }
          }}
        >
          <Input name="email" type="email" placeholder={tc('email')} required />
          <Input name="fullName" placeholder={tc('name')} maxLength={120} />
          <select
            name="role"
            className="h-9 w-full rounded-md border bg-white px-2 text-sm"
            defaultValue="STUDENT"
            aria-label={t('role')}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </select>
          <ApiErrorAlert error={error} />
          <Button type="submit">{tc('add')}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
