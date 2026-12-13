'use client';

import { FileDown, Paperclip, X } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { localTime } from '@/lib/dates';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useDownload } from '@/lib/download';
import { useApi } from '@/lib/use-api';
import { type Assignment, type I18nText, useText } from './assignments';

interface SubmissionFile {
  name: string;
  path: string;
  contentType: string;
  size: number;
}
interface Submission {
  id: string;
  subjectType: 'TEAM' | 'INDIVIDUAL';
  subjectId: string;
  text: string;
  links: string[];
  files: SubmissionFile[];
  status: 'DRAFT' | 'SUBMITTED' | 'GRADED';
  version: number;
  late: boolean;
  submittedAt: string | null;
  evidence: {
    capturedAt: string;
    company?: {
      storeStatus: string | null;
      planStatus: string | null;
      products: { sku: string; name: string; status: string }[];
      quotations: { number: string; status: string; version: number }[];
      paidOrders: string[];
    };
    studentActions?: Record<string, number>;
  } | null;
}
interface Criterion {
  key: string;
  name: I18nText;
  weightBps: number;
  clo: string[];
  plo: string[];
}
interface Grade {
  total: number;
  scores: Record<string, number>;
  feedback: string;
  members: { uid: string; contributionPct: number; individualTotal: number; comment?: string }[];
  rubric: { version: number; criteria: Criterion[] };
  published: boolean;
  submissionVersion: number;
}
interface Row {
  subjectId: string;
  name: string;
  members: { uid: string; fullName: string; studentId: string | null }[];
  submission: Submission | null;
  grade: { total: number; published: boolean } | null;
}

/** /edu/classes/[classId]/assignments/[id] – grading for teaching staff, submission for students. */
export function AssignmentPage() {
  const t = useTranslations('educ');
  const text = useText();
  const format = useFormatter();
  const { classId, id } = useParams<{ classId: string; id: string }>();
  const list = useApi<{ canManage: boolean; items: Assignment[] }>(
    `/classes/${classId}/assignments`,
  );
  const a = list.data?.items.find((x) => x.id === id);
  return (
    <PageShell
      title={a ? `${t('week')} ${a.week} – ${text(a.title)}` : t('assignments')}
      actions={
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link href={`/edu/classes/${classId}?tab=assignments`} />}
        >
          {t('backToClass')}
        </Button>
      }
    >
      <ApiErrorAlert error={list.error} />
      {a && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm text-muted-foreground">
          <Badge variant="secondary">{t(`types.${a.type}`)}</Badge>
          <span>
            {t('due')}:{' '}
            {format.dateTime(new Date(a.dueAt), { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
          {a.deliverable && <span>· {a.deliverable}</span>}
        </div>
      )}
      {a?.description && <p className="mb-4 text-sm whitespace-pre-wrap">{a.description}</p>}
      {a && list.data?.canManage && <GradingView classId={classId} assignment={a} />}
      {a && list.data && !list.data.canManage && <StudentView assignment={a} />}
    </PageShell>
  );
}

function FileList({
  submissionId,
  files,
  onRemove,
}: {
  submissionId?: string;
  files: SubmissionFile[];
  onRemove?: (i: number) => void;
}) {
  const download = useDownload();
  if (!files.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {files.map((f, i) => (
        <li key={f.path} className="flex items-center gap-2">
          <Paperclip className="size-3" aria-hidden />
          {submissionId ? (
            <button
              type="button"
              className="text-brand hover:underline"
              onClick={() =>
                download(
                  `/submissions/${submissionId}/file?path=${encodeURIComponent(f.path)}`,
                  f.name,
                ).catch((e: Error) => toast.error(e.message))
              }
            >
              {f.name}
            </button>
          ) : (
            <span>{f.name}</span>
          )}
          <span className="text-xs text-muted-foreground">{Math.ceil(f.size / 1024)} KB</span>
          {onRemove && (
            <button
              type="button"
              aria-label="Remove"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => onRemove(i)}
            >
              <X className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Evidence({ e }: { e: Submission['evidence'] }) {
  const t = useTranslations('educ');
  if (!e) return null;
  const c = e.company;
  return (
    <details className="rounded-md border bg-slate-50 p-3 text-xs">
      <summary className="cursor-pointer font-medium">
        {t('evidence')} · {localTime(e.capturedAt)}
      </summary>
      {c && (
        <div className="mt-2 space-y-1">
          <p>
            {t('store')}: {c.storeStatus ?? '—'} · {t('plan')}: {c.planStatus ?? '—'}
          </p>
          <p>
            {t('evidenceProducts')} ({c.products.length}):{' '}
            {c.products.map((p) => `${p.sku} (${p.status})`).join(', ') || '—'}
          </p>
          <p>
            {t('evidenceQuotations')} ({c.quotations.length}):{' '}
            {c.quotations.map((q) => `${q.number} v${q.version} ${q.status}`).join(', ') || '—'}
          </p>
          <p>
            {t('evidenceOrders')} ({c.paidOrders.length}): {c.paidOrders.join(', ') || '—'}
          </p>
        </div>
      )}
      {e.studentActions && (
        <p className="mt-1">
          {t('evidenceActions')}:{' '}
          {Object.entries(e.studentActions)
            .map(([k, v]) => `${k} ×${v}`)
            .join(', ') || '—'}
        </p>
      )}
    </details>
  );
}

// ------------------------------------------------------------------ student
function StudentView({ assignment }: { assignment: Assignment }) {
  const t = useTranslations('educ');
  const text = useText();
  const { call } = useAuth();
  const mine = useApi<{ submission: Submission; grade: Grade | null }>(
    `/assignments/${assignment.id}/my-submission`,
  );
  const [draft, setDraft] = useState<{ text: string; links: string } | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const noTeam = mine.error instanceof ApiError && mine.error.status === 409;
  const s = mine.data?.submission;
  const grade = mine.data?.grade;
  const f = draft ?? { text: s?.text ?? '', links: s?.links.join('\n') ?? '' };

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      await mine.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (noTeam) return <p className="text-sm text-muted-foreground">{t('noTeam')}</p>;
  if (!s) return <ApiErrorAlert error={mine.error} />;
  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {t('yourWork')}{' '}
            <Badge variant="outline">
              {s.subjectType === 'TEAM' ? t('teamWork') : t('individualWork')}
            </Badge>
            {s.version > 0 && <Badge>{t('version', { v: s.version })}</Badge>}
            {s.late && <Badge variant="destructive">{t('late')}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ApiErrorAlert error={error} />
          {grade?.published ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm">
              {t('locked')}
            </p>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="sub-text">{t('text')}</Label>
            <Textarea
              id="sub-text"
              rows={8}
              disabled={!!grade}
              value={f.text}
              onChange={(e) => setDraft({ ...f, text: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sub-links">{t('links')}</Label>
            <Textarea
              id="sub-links"
              rows={2}
              disabled={!!grade}
              value={f.links}
              onChange={(e) => setDraft({ ...f, links: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('files')}</p>
            <FileList
              submissionId={s.version > 0 || s.files.length ? s.id : undefined}
              files={s.files}
              onRemove={
                grade
                  ? undefined
                  : (i) =>
                      void run(() =>
                        call(`/assignments/${assignment.id}/my-submission/files/${i}`, {
                          method: 'DELETE',
                        }),
                      )
              }
            />
            {!grade && s.files.length < assignment.maxFiles && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-brand">
                <Paperclip className="size-4" aria-hidden /> {t('addFile')}
                <input
                  type="file"
                  className="sr-only"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void run(async () => {
                      const b64 = await new Promise<string>((resolve, reject) => {
                        const r = new FileReader();
                        r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
                        r.onerror = () => reject(new Error('Could not read the file'));
                        r.readAsDataURL(file);
                      });
                      await call(`/assignments/${assignment.id}/my-submission/files`, {
                        method: 'POST',
                        body: JSON.stringify({ fileName: file.name, contentBase64: b64 }),
                      });
                    });
                  }}
                />
              </label>
            )}
          </div>
          {!grade && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await call<{ submission: Submission }>(
                    `/assignments/${assignment.id}/my-submission/submit`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        text: f.text,
                        links: f.links
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean),
                      }),
                    },
                  );
                  setDraft(null);
                  toast.success(t('submitted', { v: r.submission.version }));
                })
              }
            >
              {s.version > 0 ? t('resubmit') : t('submit')}
            </Button>
          )}
          {s.version > 0 && <Evidence e={s.evidence} />}
        </CardContent>
      </Card>
      {grade && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('yourGrade')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-3xl font-bold text-brand">
              {grade.members[0]?.individualTotal ?? grade.total}/100
            </p>
            {grade.members[0] && (
              <p className="text-xs text-muted-foreground">
                {t('total')}: {grade.total} · {t('contribution')}:{' '}
                {grade.members[0].contributionPct}%
              </p>
            )}
            <ul className="space-y-0.5 text-xs">
              {grade.rubric.criteria.map((c) => (
                <li key={c.key}>
                  {text(c.name)}: <b>{grade.scores[c.key]}</b>/10 · {c.weightBps / 100}%
                </li>
              ))}
            </ul>
            {grade.feedback && (
              <p className="rounded bg-slate-50 p-2 whitespace-pre-wrap">{grade.feedback}</p>
            )}
            {grade.members[0]?.comment && <p className="text-xs">{grade.members[0].comment}</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ teaching staff
function GradingView({ classId, assignment }: { classId: string; assignment: Assignment }) {
  const t = useTranslations('educ');
  const format = useFormatter();
  const { call } = useAuth();
  const subs = useApi<{ rows: Row[] }>(`/assignments/${assignment.id}/submissions`);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const row = subs.data?.rows.find((r) => r.subjectId === open);
  return (
    <div className="space-y-4">
      <ApiErrorAlert error={subs.error ?? error} />
      <div className="flex justify-end">
        <Button
          variant="outline"
          onClick={async () => {
            setError(undefined);
            try {
              const r = await call<{ published: number }>(
                `/assignments/${assignment.id}/publish-grades`,
                { method: 'POST' },
              );
              toast.success(t('gradesPublished', { count: r.published }));
              void subs.reload();
            } catch (err) {
              setError(err);
            }
          }}
        >
          {t('publishGrades')}
        </Button>
      </div>
      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{assignment.type === 'TEAM' ? t('company') : t('student')}</TableHead>
              <TableHead>{t('submission')}</TableHead>
              <TableHead>{t('grade')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subs.data?.rows.map((r) => (
              <TableRow
                key={r.subjectId}
                className="cursor-pointer"
                data-state={open === r.subjectId ? 'selected' : undefined}
                onClick={() =>
                  r.submission && r.submission.status !== 'DRAFT' && setOpen(r.subjectId)
                }
              >
                <TableCell>
                  <span className="font-medium">{r.name}</span>
                  {assignment.type === 'TEAM' && (
                    <span className="block text-xs text-muted-foreground">
                      {r.members.map((m) => m.fullName).join(', ')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="space-x-1">
                  {r.submission && r.submission.status !== 'DRAFT' ? (
                    <>
                      <Badge variant="secondary">{t('version', { v: r.submission.version })}</Badge>
                      {r.submission.late && <Badge variant="destructive">{t('late')}</Badge>}
                      <span className="text-xs text-muted-foreground">
                        {r.submission.submittedAt
                          ? format.dateTime(new Date(r.submission.submittedAt), {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : ''}
                      </span>
                    </>
                  ) : (
                    <Badge variant="outline">{t('notSubmitted')}</Badge>
                  )}
                </TableCell>
                <TableCell>
                  {r.grade ? (
                    <span>
                      <b>{r.grade.total}</b>/100{' '}
                      {!r.grade.published && <Badge variant="outline">{t('unpublished')}</Badge>}
                    </span>
                  ) : (
                    '—'
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {row?.submission && (
        <GradeEditor
          key={row.subjectId}
          classId={classId}
          assignment={assignment}
          row={row}
          onSaved={() => void subs.reload()}
        />
      )}
    </div>
  );
}

function GradeEditor({
  classId,
  assignment,
  row,
  onSaved,
}: {
  classId: string;
  assignment: Assignment;
  row: Row;
  onSaved: () => void;
}) {
  const t = useTranslations('educ');
  const text = useText();
  const { call } = useAuth();
  const sid = row.submission!.id;
  const detail = useApi<{ submission: Submission; versions: Submission[] }>(`/submissions/${sid}`);
  const rubric = useApi<{ rubric: { version: number; criteria: Criterion[] } }>(
    `/classes/${classId}/rubric`,
  );
  const existing = useApi<Grade>(`/submissions/${sid}/grade`);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const criteria = (rubric.data?.rubric.criteria ?? []).filter(
    (c) => !assignment.criteria.length || assignment.criteria.includes(c.key),
  );
  const g = existing.data;
  const s = detail.data?.submission;

  return (
    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {row.name} · {s ? t('version', { v: s.version }) : ''}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ApiErrorAlert error={detail.error} />
          {s && (
            <>
              <p className="whitespace-pre-wrap">{s.text}</p>
              {s.links.map((l) => (
                <a
                  key={l}
                  href={l}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="block text-brand underline"
                >
                  {l}
                </a>
              ))}
              <FileList submissionId={s.id} files={s.files} />
              <Evidence e={s.evidence} />
              {detail.data!.versions.length > 1 && (
                <details>
                  <summary className="cursor-pointer font-medium">{t('versions')}</summary>
                  <ul className="mt-2 space-y-2">
                    {[...detail.data!.versions].reverse().map((v) => (
                      <li key={v.version} className="rounded border p-2 text-xs">
                        <b>{t('version', { v: v.version })}</b> ·{' '}
                        {v.submittedAt ? localTime(v.submittedAt) : null}
                        <p className="whitespace-pre-wrap">{v.text}</p>
                        <FileList submissionId={s.id} files={v.files} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t('scores')}{' '}
            {rubric.data && (
              <span className="text-xs font-normal text-muted-foreground">
                {t('rubricVersion', { v: rubric.data.rubric.version })}
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(undefined);
              try {
                const body = {
                  scores: Object.fromEntries(
                    criteria.map((c) => [c.key, Number(scores[c.key] ?? g?.scores[c.key] ?? '')]),
                  ),
                  feedback: feedback ?? g?.feedback ?? '',
                  members: row.members
                    .filter((m) => members[m.uid] !== undefined)
                    .map((m) => ({ uid: m.uid, contributionPct: Number(members[m.uid]) })),
                };
                const r = await call<Grade>(`/submissions/${sid}/grade`, {
                  method: 'PUT',
                  body: JSON.stringify(body),
                });
                toast.success(t('gradeSaved', { total: r.total }));
                void existing.reload();
                onSaved();
              } catch (err) {
                setError(err);
              }
            }}
          >
            <ApiErrorAlert error={error} />
            {criteria.map((c) => (
              <div key={c.key} className="grid grid-cols-[1fr_5rem] items-center gap-2">
                <Label htmlFor={`sc-${c.key}`} className="text-xs">
                  {text(c.name)}{' '}
                  <span className="text-muted-foreground">
                    ({c.weightBps / 100}% · {[...c.clo, ...c.plo].join(', ')})
                  </span>
                </Label>
                <Input
                  id={`sc-${c.key}`}
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  required
                  value={
                    scores[c.key] ?? (g?.scores[c.key] !== undefined ? String(g.scores[c.key]) : '')
                  }
                  onChange={(e) => setScores({ ...scores, [c.key]: e.target.value })}
                />
              </div>
            ))}
            {assignment.type === 'TEAM' && (
              <div className="space-y-1">
                <p className="text-xs font-medium">{t('members')}</p>
                {row.members.map((m) => (
                  <div key={m.uid} className="grid grid-cols-[1fr_5rem] items-center gap-2 text-xs">
                    <Label htmlFor={`mb-${m.uid}`} className="text-xs">
                      {m.studentId} {m.fullName}
                      {g && (
                        <span className="text-muted-foreground">
                          {' '}
                          → {g.members.find((x) => x.uid === m.uid)?.individualTotal ?? '—'}
                        </span>
                      )}
                    </Label>
                    <Input
                      id={`mb-${m.uid}`}
                      type="number"
                      min={0}
                      max={120}
                      placeholder={String(
                        g?.members.find((x) => x.uid === m.uid)?.contributionPct ?? 100,
                      )}
                      value={members[m.uid] ?? ''}
                      onChange={(e) => setMembers({ ...members, [m.uid]: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            )}
            <Textarea
              aria-label={t('feedback')}
              placeholder={t('feedback')}
              value={feedback ?? g?.feedback ?? ''}
              onChange={(e) => setFeedback(e.target.value)}
            />
            <div className="flex items-center justify-between">
              {g ? (
                <span className="text-sm">
                  {t('total')}: <b>{g.total}</b>/100{' '}
                  {!g.published && <Badge variant="outline">{t('unpublished')}</Badge>}
                </span>
              ) : (
                <span />
              )}
              <Button type="submit">{t('saveGrade')}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function DownloadCsvButton({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const download = useDownload();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() =>
        download(`/classes/${classId}/gradebook.csv`, `grades-${classId}.csv`).catch((e: Error) =>
          toast.error(e.message),
        )
      }
    >
      <FileDown className="size-4" aria-hidden /> {t('downloadCsv')}
    </Button>
  );
}
