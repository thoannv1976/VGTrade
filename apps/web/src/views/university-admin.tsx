'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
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
import { useApi } from '@/lib/use-api';
import { StatusBadge } from './labels';

type Row = Record<string, unknown> & { id: string };

const selectCls = 'h-9 w-full rounded-md border bg-white px-2 text-sm';

function CreateForm({
  title,
  onSubmit,
  children,
}: {
  title: string;
  onSubmit: (f: FormData) => Promise<void>;
  children: React.ReactNode;
}) {
  const tc = useTranslations('common');
  const [error, setError] = useState<unknown>();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            setError(undefined);
            try {
              await onSubmit(new FormData(form));
              form.reset();
              toast.success(tc('saved'));
            } catch (err) {
              setError(err);
            }
          }}
        >
          {children}
          <ApiErrorAlert error={error} />
          <Button type="submit">{tc('create')}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function SimpleTable({
  columns,
  rows,
}: {
  columns: { key: string; label: string; render?: (r: Row) => React.ReactNode }[];
  rows: Row[];
}) {
  const tc = useTranslations('common');
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{tc('empty')}</p>;
  return (
    <div className="rounded-md border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c.key}>{c.label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              {columns.map((c) => (
                <TableCell key={c.key}>{c.render ? c.render(r) : String(r[c.key] ?? '')}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function UniversityAdmin() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const te = useTranslations('edu');
  const tr = useTranslations('roles');
  const format = useFormatter();
  const { call } = useAuth();
  const base = `/universities/${tenantId}`;
  const uni = useApi<Row & { name: string }>(base);
  const faculties = useApi<Row[]>(`${base}/faculties`);
  const semesters = useApi<Row[]>(`${base}/semesters`);
  const courses = useApi<Row[]>(`${base}/courses`);
  const classes = useApi<Row[]>(`${base}/classes`);
  const users = useApi<{ items: Row[] }>(`${base}/users?limit=100`);
  const audit = useApi<Row[]>(`/admin/audit-logs?tenantId=${tenantId}&limit=100`);
  const post = (path: string, body: object) =>
    call(path, { method: 'POST', body: JSON.stringify(body) });

  if (uni.error)
    return (
      <PageShell title={t('title')}>
        <ApiErrorAlert error={uni.error} />
      </PageShell>
    );

  const nameOf = (list: Row[] | undefined, id: unknown) =>
    String(list?.find((x) => x.id === id)?.name ?? '');

  return (
    <PageShell title={uni.data?.name ?? tc('loading')}>
      <Tabs defaultValue="classes">
        <TabsList className="flex-wrap">
          <TabsTrigger value="classes">{t('classes')}</TabsTrigger>
          <TabsTrigger value="courses">{t('courses')}</TabsTrigger>
          <TabsTrigger value="semesters">{t('semesters')}</TabsTrigger>
          <TabsTrigger value="faculties">{t('faculties')}</TabsTrigger>
          <TabsTrigger value="users">{t('users')}</TabsTrigger>
          <TabsTrigger value="admins">{t('admins')}</TabsTrigger>
          <TabsTrigger value="audit">{t('audit')}</TabsTrigger>
        </TabsList>

        <TabsContent value="classes" className="mt-4 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <ApiErrorAlert error={classes.error} />
            <SimpleTable
              rows={classes.data ?? []}
              columns={[
                {
                  key: 'code',
                  label: tc('code'),
                  render: (r) => (
                    <Link className="text-brand underline" href={`/edu/classes/${r.id}`}>
                      {String(r.code)}
                    </Link>
                  ),
                },
                { key: 'name', label: tc('name') },
                {
                  key: 'semesterId',
                  label: t('semester'),
                  render: (r) => nameOf(semesters.data, r.semesterId),
                },
                { key: 'studentCount', label: te('students') },
                {
                  key: 'status',
                  label: tc('status'),
                  render: (r) => <StatusBadge status={String(r.status)} />,
                },
              ]}
            />
          </div>
          <div className="space-y-6">
            <CreateForm
              title={`${tc('create')} – ${t('classes')}`}
              onSubmit={async (f) => {
                await post(`${base}/classes`, {
                  code: f.get('code'),
                  name: f.get('name'),
                  semesterId: f.get('semesterId'),
                  courseId: f.get('courseId'),
                  teamSizeMin: Number(f.get('teamSizeMin') || 4),
                  teamSizeMax: Number(f.get('teamSizeMax') || 8),
                });
                await classes.reload();
              }}
            >
              <Input name="code" placeholder={`${tc('code')} (ECOM2027-01)`} required />
              <Input name="name" placeholder={tc('name')} required />
              <select name="semesterId" className={selectCls} required aria-label={t('semester')}>
                {(semesters.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {String(s.name)}
                  </option>
                ))}
              </select>
              <select name="courseId" className={selectCls} required aria-label={t('course')}>
                {(courses.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{`${String(c.code)} – ${String(c.name)}`}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <Input name="teamSizeMin" type="number" min={1} max={20} placeholder="min 4" />
                <Input name="teamSizeMax" type="number" min={1} max={20} placeholder="max 8" />
              </div>
            </CreateForm>
            <CreateForm
              title={t('assignLecturer')}
              onSubmit={async (f) => {
                await post('/memberships', {
                  email: f.get('email'),
                  fullName: f.get('fullName') || undefined,
                  scopeType: 'CLASS',
                  scopeId: f.get('classId'),
                  roles: ['LECTURER'],
                });
              }}
            >
              <select name="classId" className={selectCls} required aria-label={t('classes')}>
                {(classes.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {String(c.code)}
                  </option>
                ))}
              </select>
              <Input name="email" type="email" placeholder={tc('email')} required />
              <Input name="fullName" placeholder={tc('name')} />
            </CreateForm>
          </div>
        </TabsContent>

        <TabsContent value="courses" className="mt-4 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SimpleTable
              rows={courses.data ?? []}
              columns={[
                { key: 'code', label: tc('code') },
                { key: 'name', label: tc('name') },
                {
                  key: 'facultyId',
                  label: t('faculty'),
                  render: (r) => nameOf(faculties.data, r.facultyId),
                },
              ]}
            />
          </div>
          <CreateForm
            title={`${tc('create')} – ${t('courses')}`}
            onSubmit={async (f) => {
              await post(`${base}/courses`, {
                code: f.get('code'),
                name: f.get('name'),
                facultyId: f.get('facultyId') || undefined,
              });
              await courses.reload();
            }}
          >
            <Input name="code" placeholder={tc('code')} required />
            <Input name="name" placeholder={tc('name')} required />
            <select name="facultyId" className={selectCls} aria-label={t('faculty')}>
              <option value="">{t('none')}</option>
              {(faculties.data ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {String(x.name)}
                </option>
              ))}
            </select>
          </CreateForm>
        </TabsContent>

        <TabsContent value="semesters" className="mt-4 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SimpleTable
              rows={semesters.data ?? []}
              columns={[
                { key: 'code', label: tc('code') },
                { key: 'name', label: tc('name') },
                { key: 'startDate', label: t('startDate') },
                { key: 'endDate', label: t('endDate') },
              ]}
            />
          </div>
          <CreateForm
            title={`${tc('create')} – ${t('semesters')}`}
            onSubmit={async (f) => {
              await post(`${base}/semesters`, {
                code: f.get('code'),
                name: f.get('name'),
                startDate: f.get('startDate'),
                endDate: f.get('endDate'),
              });
              await semesters.reload();
            }}
          >
            <Input name="code" placeholder={`${tc('code')} (2026-HK2)`} required />
            <Input name="name" placeholder={tc('name')} required />
            <label className="block text-xs text-muted-foreground">
              {t('startDate')}
              <Input name="startDate" type="date" required />
            </label>
            <label className="block text-xs text-muted-foreground">
              {t('endDate')}
              <Input name="endDate" type="date" required />
            </label>
          </CreateForm>
        </TabsContent>

        <TabsContent value="faculties" className="mt-4 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SimpleTable
              rows={faculties.data ?? []}
              columns={[
                { key: 'code', label: tc('code') },
                { key: 'name', label: tc('name') },
              ]}
            />
          </div>
          <CreateForm
            title={`${tc('create')} – ${t('faculties')}`}
            onSubmit={async (f) => {
              await post(`${base}/faculties`, { code: f.get('code'), name: f.get('name') });
              await faculties.reload();
            }}
          >
            <Input name="code" placeholder={tc('code')} required />
            <Input name="name" placeholder={tc('name')} required />
          </CreateForm>
        </TabsContent>

        <TabsContent value="users" className="mt-4">
          <ApiErrorAlert error={users.error} />
          <SimpleTable
            rows={users.data?.items ?? []}
            columns={[
              { key: 'fullName', label: tc('name') },
              { key: 'email', label: tc('email') },
              {
                key: 'studentIds',
                label: te('studentId'),
                render: (r) =>
                  String((r.studentIds as Record<string, string> | undefined)?.[tenantId] ?? ''),
              },
              {
                key: 'status',
                label: tc('status'),
                render: (r) => <StatusBadge status={String(r.status)} />,
              },
              {
                key: 'actions',
                label: tc('actions'),
                render: (r) => (
                  <div className="flex gap-1">
                    {(r.status === 'SUSPENDED'
                      ? ['ACTIVE']
                      : r.status === 'ARCHIVED'
                        ? []
                        : ['SUSPENDED', 'ARCHIVED']
                    ).map((s) => (
                      <Button
                        key={s}
                        size="xs"
                        variant={s === 'ACTIVE' ? 'outline' : 'ghost'}
                        onClick={async () => {
                          try {
                            await call(`/users/${r.id}/status`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: s }),
                            });
                            await users.reload();
                          } catch (err) {
                            toast.error((err as Error).message);
                          }
                        }}
                      >
                        {s === 'ACTIVE'
                          ? t('reactivate')
                          : s === 'SUSPENDED'
                            ? t('suspend')
                            : t('archive')}
                      </Button>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </TabsContent>

        <TabsContent value="admins" className="mt-4 max-w-lg">
          <CreateForm
            title={t('grantAdmin')}
            onSubmit={async (f) => {
              const facultyId = String(f.get('facultyId') || '');
              await post(
                '/memberships',
                facultyId
                  ? {
                      email: f.get('email'),
                      scopeType: 'FACULTY',
                      scopeId: facultyId,
                      roles: ['FACULTY_ADMIN'],
                    }
                  : {
                      email: f.get('email'),
                      scopeType: 'UNIVERSITY',
                      scopeId: tenantId,
                      roles: ['UNIVERSITY_ADMIN'],
                    },
              );
            }}
          >
            <Input name="email" type="email" placeholder={tc('email')} required />
            <select name="facultyId" className={selectCls} aria-label={t('faculty')}>
              <option value="">{tr('UNIVERSITY_ADMIN')}</option>
              {(faculties.data ?? []).map((x) => (
                <option
                  key={x.id}
                  value={x.id}
                >{`${tr('FACULTY_ADMIN')} – ${String(x.name)}`}</option>
              ))}
            </select>
          </CreateForm>
        </TabsContent>

        <TabsContent value="audit" className="mt-4">
          <ApiErrorAlert error={audit.error} />
          <SimpleTable
            rows={audit.data ?? []}
            columns={[
              {
                key: 'at',
                label: t('at'),
                render: (r) =>
                  r.at
                    ? format.dateTime(new Date(String(r.at)), {
                        dateStyle: 'short',
                        timeStyle: 'medium',
                      })
                    : '',
              },
              { key: 'action', label: t('action') },
              {
                key: 'targetType',
                label: t('target'),
                render: (r) => `${String(r.targetType)} ${String(r.targetId)}`,
              },
              { key: 'actorUid', label: t('actor') },
            ]}
          />
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}
