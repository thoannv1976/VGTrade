'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';

export interface I18nText {
  en: string;
  vi?: string;
}
export interface Assignment {
  id: string;
  classId: string;
  week: number;
  title: I18nText;
  description: string;
  deliverable: string;
  type: 'TEAM' | 'INDIVIDUAL';
  dueAt: string;
  criteria: string[];
  maxFiles: number;
  status: 'DRAFT' | 'PUBLISHED';
  submission?: { id: string; status: string; version: number; late: boolean } | null;
}

export function useText() {
  const { locale } = useLocale();
  return (x: I18nText | undefined) => (x ? (locale === 'vi' ? x.vi || x.en : x.en) : '');
}

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Assignments tab: lecturers manage the weekly plan; students see published work and their status. */
export function AssignmentsPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const text = useText();
  const format = useFormatter();
  const { call } = useAuth();
  const list = useApi<{ canManage: boolean; companyId?: string | null; items: Assignment[] }>(
    `/classes/${classId}/assignments`,
  );
  const [error, setError] = useState<unknown>();
  const [start, setStart] = useState('');
  const [editing, setEditing] = useState<Assignment | 'new' | null>(null);
  const manage = list.data?.canManage;

  async function post(path: string, init: RequestInit, ok?: string) {
    setError(undefined);
    try {
      const r = await call<{ created?: number }>(path, init);
      if (ok) toast.success(ok.replace('{created}', String(r.created ?? '')));
      void list.reload();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <ApiErrorAlert error={list.error ?? error} />
      {manage && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="plan-start">{t('startDate')}</Label>
            <Input
              id="plan-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <Button
            variant="outline"
            disabled={!start}
            onClick={() =>
              void post(
                `/classes/${classId}/assignments/apply-plan`,
                { method: 'POST', body: JSON.stringify({ startDate: start }) },
                t('planApplied'),
              )
            }
          >
            {t('applyPlan')}
          </Button>
          <Button onClick={() => setEditing('new')}>{t('newAssignment')}</Button>
        </div>
      )}
      {editing && (
        <AssignmentForm
          classId={classId}
          initial={editing === 'new' ? undefined : editing}
          onDone={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      )}
      {list.data && !list.data.items.length && (
        <p className="text-sm text-muted-foreground">{t('noAssignments')}</p>
      )}
      {!!list.data?.items.length && (
        <div className="rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('week')}</TableHead>
                <TableHead>{t('title')}</TableHead>
                <TableHead>{t('type')}</TableHead>
                <TableHead>{t('due')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>{a.week}</TableCell>
                  <TableCell>
                    <Link
                      href={`/edu/classes/${classId}/assignments/${a.id}`}
                      className="font-medium text-brand hover:underline"
                    >
                      {text(a.title)}
                    </Link>
                    {a.deliverable && (
                      <p className="text-xs text-muted-foreground">{a.deliverable}</p>
                    )}
                  </TableCell>
                  <TableCell>{t(`types.${a.type}`)}</TableCell>
                  <TableCell className="text-xs">
                    {format.dateTime(new Date(a.dueAt), { dateStyle: 'short', timeStyle: 'short' })}
                  </TableCell>
                  <TableCell className="space-x-1">
                    {manage ? (
                      <Badge variant={a.status === 'PUBLISHED' ? 'default' : 'secondary'}>
                        {t(`statuses.${a.status}`)}
                      </Badge>
                    ) : a.submission ? (
                      <>
                        <Badge variant={a.submission.status === 'GRADED' ? 'default' : 'secondary'}>
                          {t(`statuses.${a.submission.status}`)}{' '}
                          {a.submission.version ? t('version', { v: a.submission.version }) : ''}
                        </Badge>
                        {a.submission.late && <Badge variant="destructive">{t('late')}</Badge>}
                      </>
                    ) : (
                      <Badge variant="outline">{t('notSubmitted')}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="space-x-1 text-right">
                    {manage ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                          {t('edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void post(
                              `/assignments/${a.id}/${a.status === 'PUBLISHED' ? 'unpublish' : 'publish'}`,
                              { method: 'POST' },
                            )
                          }
                        >
                          {a.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
                        </Button>
                        <Button
                          size="sm"
                          nativeButton={false}
                          render={<Link href={`/edu/classes/${classId}/assignments/${a.id}`} />}
                        >
                          {t('grade')}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        nativeButton={false}
                        render={<Link href={`/edu/classes/${classId}/assignments/${a.id}`} />}
                      >
                        {t('open')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function AssignmentForm({
  classId,
  initial,
  onDone,
}: {
  classId: string;
  initial?: Assignment;
  onDone: () => void;
}) {
  const t = useTranslations('educ');
  const { call } = useAuth();
  const [f, setF] = useState({
    week: String(initial?.week ?? 1),
    titleEn: initial?.title.en ?? '',
    titleVi: initial?.title.vi ?? '',
    description: initial?.description ?? '',
    deliverable: initial?.deliverable ?? '',
    type: initial?.type ?? 'TEAM',
    dueAt: initial ? toLocalInput(initial.dueAt) : '',
    criteria: initial?.criteria.join(', ') ?? '',
    maxFiles: String(initial?.maxFiles ?? 3),
  });
  const [error, setError] = useState<unknown>();
  const set =
    (k: keyof typeof f) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setF({ ...f, [k]: e.target.value });
  const field = (
    k: keyof typeof f,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`af-${k}`}>{label}</Label>
      <Input id={`af-${k}`} value={f[k]} onChange={set(k)} {...props} />
    </div>
  );
  return (
    <Card>
      <CardContent className="pt-6">
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(undefined);
            const body = {
              week: Number(f.week),
              title: { en: f.titleEn, vi: f.titleVi || undefined },
              description: f.description,
              deliverable: f.deliverable,
              type: f.type,
              dueAt: new Date(f.dueAt).toISOString(),
              criteria: f.criteria
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean),
              maxFiles: Number(f.maxFiles),
            };
            try {
              await call(
                initial ? `/assignments/${initial.id}` : `/classes/${classId}/assignments`,
                { method: initial ? 'PATCH' : 'POST', body: JSON.stringify(body) },
              );
              onDone();
            } catch (err) {
              setError(err);
            }
          }}
        >
          {field('week', t('week'), { type: 'number', min: 1, max: 30, required: true })}
          <div className="space-y-1">
            <Label htmlFor="af-type">{t('type')}</Label>
            <select
              id="af-type"
              className="h-9 w-full rounded-md border bg-white px-2 text-sm"
              value={f.type}
              onChange={set('type')}
            >
              <option value="TEAM">{t('types.TEAM')}</option>
              <option value="INDIVIDUAL">{t('types.INDIVIDUAL')}</option>
            </select>
          </div>
          {field('titleEn', t('titleEn'), { required: true })}
          {field('titleVi', t('titleVi'))}
          {field('deliverable', t('deliverable'))}
          {field('dueAt', t('due'), { type: 'datetime-local', required: true })}
          {field('criteria', t('criteria'), { placeholder: 'strategy, teamwork' })}
          {field('maxFiles', t('maxFiles'), { type: 'number', min: 0, max: 5 })}
          <div className="space-y-1 md:col-span-2">
            <Label htmlFor="af-description">{t('description')}</Label>
            <Textarea id="af-description" value={f.description} onChange={set('description')} />
          </div>
          <div className="flex gap-2 md:col-span-2">
            <ApiErrorAlert error={error} />
            <Button type="submit">{t('save')}</Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
