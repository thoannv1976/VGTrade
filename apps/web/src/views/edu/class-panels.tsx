'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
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
import { useLocale } from '@/i18n/locale-provider';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { fmt, fromInput, toInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import { DownloadCsvButton } from './assignment-page';
import { type I18nText, useText } from './assignments';

const LB = [
  'revenue',
  'profit',
  'capitalEfficiency',
  'marketing',
  'serviceQuality',
  'compliance',
  'strategy',
  'teamwork',
] as const;
const EFFECTS = [
  'demandPct',
  'materialCostPct',
  'fxPct',
  'logisticsCostPct',
  'competitorPriceCutPct',
  'discountRequestPct',
  'customsDelayDays',
] as const;

// ------------------------------------------------------------------ rubric
interface Criterion {
  key: string;
  name: I18nText;
  weightBps: number;
  clo: string[];
  plo: string[];
}

export function RubricPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const text = useText();
  const { call } = useAuth();
  const res = useApi<{
    rubric: { name: string; version: number; criteria: Criterion[] };
    canManage: boolean;
  }>(`/classes/${classId}/rubric`);
  const [rows, setRows] = useState<Criterion[] | null>(null);
  const [error, setError] = useState<unknown>();
  const r = res.data?.rubric;
  const list = rows ?? r?.criteria ?? [];
  const total = list.reduce((s, c) => s + c.weightBps, 0) / 100;
  const edit = (i: number, patch: Partial<Criterion>) =>
    setRows(list.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const manage = res.data?.canManage;
  const csv = (v: string) =>
    v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);

  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={res.error ?? error} />
      {r && (
        <p className="text-sm text-muted-foreground">
          {r.name} · {t('rubricVersion', { v: r.version })}
        </p>
      )}
      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('criterion')}</TableHead>
              <TableHead className="w-24">{t('weight')}</TableHead>
              <TableHead className="w-32">{t('clo')}</TableHead>
              <TableHead className="w-32">{t('plo')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((c, i) => (
              <TableRow key={`${c.key}-${i}`}>
                <TableCell>
                  {manage ? (
                    <div className="grid gap-1 sm:grid-cols-[7rem_1fr_1fr]">
                      <Input
                        aria-label={t('key')}
                        value={c.key}
                        onChange={(e) => edit(i, { key: e.target.value })}
                      />
                      <Input
                        aria-label="EN"
                        value={c.name.en}
                        onChange={(e) => edit(i, { name: { ...c.name, en: e.target.value } })}
                      />
                      <Input
                        aria-label="VI"
                        value={c.name.vi ?? ''}
                        onChange={(e) => edit(i, { name: { ...c.name, vi: e.target.value } })}
                      />
                    </div>
                  ) : (
                    text(c.name)
                  )}
                </TableCell>
                <TableCell>
                  {manage ? (
                    <Input
                      aria-label={t('weight')}
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={c.weightBps / 100}
                      onChange={(e) =>
                        edit(i, { weightBps: Math.round(Number(e.target.value) * 100) })
                      }
                    />
                  ) : (
                    `${c.weightBps / 100}%`
                  )}
                </TableCell>
                <TableCell>
                  {manage ? (
                    <Input
                      aria-label={t('clo')}
                      value={c.clo.join(', ')}
                      onChange={(e) => edit(i, { clo: csv(e.target.value) })}
                    />
                  ) : (
                    c.clo.join(', ')
                  )}
                </TableCell>
                <TableCell>
                  {manage ? (
                    <Input
                      aria-label={t('plo')}
                      value={c.plo.join(', ')}
                      onChange={(e) => edit(i, { plo: csv(e.target.value) })}
                    />
                  ) : (
                    c.plo.join(', ')
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className={`text-sm ${total === 100 ? 'text-muted-foreground' : 'text-destructive'}`}>
        {t('weightsTotal', { total })}
      </p>
      {manage && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() =>
              setRows([
                ...list,
                {
                  key: `criterion${list.length + 1}`,
                  name: { en: '', vi: '' },
                  weightBps: 0,
                  clo: [],
                  plo: [],
                },
              ])
            }
          >
            {t('addCriterion')}
          </Button>
          <Button
            disabled={total !== 100}
            onClick={async () => {
              setError(undefined);
              try {
                const saved = await call<{ rubric: { version: number } }>(
                  `/classes/${classId}/rubric`,
                  {
                    method: 'PUT',
                    body: JSON.stringify({ name: r?.name ?? 'Rubric', criteria: list }),
                  },
                );
                toast.success(t('rubricSaved', { v: saved.rubric.version }));
                setRows(null);
                void res.reload();
              } catch (err) {
                setError(err);
              }
            }}
          >
            {t('save')}
          </Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ simulation + scenarios
interface SimConfig {
  initialCapitalMinor: number;
  adBudgetMinor: number;
  weeks: number;
  rounds: number;
  currentRound: number;
  markets: string[];
  competitionLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  leaderboardVisible: boolean;
  publishedCriteria: string[];
  weights: Partial<Record<string, number>>;
}

export function SimulationPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const { locale } = useLocale();
  const { call } = useAuth();
  const res = useApi<{
    config: SimConfig;
    canManage: boolean;
    totals: { companies: number; capitalMinor: number; adBudgetMinor: number };
  }>(`/classes/${classId}/simulation`);
  const [f, setF] = useState<
    (SimConfig & { capital: string; budget: string; marketsText: string }) | null
  >(null);
  const [error, setError] = useState<unknown>();
  const d = res.data;
  if (!d) return <ApiErrorAlert error={res.error} />;
  const c = f ?? {
    ...d.config,
    capital: toInput(d.config.initialCapitalMinor, 'USD'),
    budget: toInput(d.config.adBudgetMinor, 'USD'),
    marketsText: d.config.markets.join(', '),
  };
  const set = (patch: Partial<typeof c>) => setF({ ...c, ...patch });
  const weights = {
    revenue: 20,
    profit: 15,
    capitalEfficiency: 10,
    marketing: 15,
    serviceQuality: 15,
    compliance: 10,
    strategy: 10,
    teamwork: 5,
    ...c.weights,
  };

  return (
    <div className="mt-4 space-y-6">
      <ApiErrorAlert error={error} />
      <p className="text-sm text-muted-foreground">
        {t('classTotals', {
          companies: d.totals.companies,
          capital: fmt(d.totals.capitalMinor, 'USD', locale),
          budget: fmt(d.totals.adBudgetMinor, 'USD', locale),
        })}{' '}
        · {t('simulatedNote')}
      </p>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('simulation')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-3 md:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(undefined);
              try {
                await call(`/classes/${classId}/simulation`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    initialCapitalMinor: fromInput(c.capital, 'USD') ?? 0,
                    adBudgetMinor: fromInput(c.budget, 'USD') ?? 0,
                    weeks: Number(c.weeks),
                    rounds: Number(c.rounds),
                    markets: c.marketsText
                      .split(',')
                      .map((x) => x.trim().toUpperCase())
                      .filter(Boolean),
                    competitionLevel: c.competitionLevel,
                    leaderboardVisible: c.leaderboardVisible,
                    publishedCriteria: c.publishedCriteria,
                    weights: c.weights,
                  }),
                });
                toast.success(t('configSaved'));
                setF(null);
                void res.reload();
              } catch (err) {
                setError(err);
              }
            }}
          >
            <fieldset disabled={!d.canManage} className="contents">
              <div className="space-y-1">
                <Label htmlFor="sim-capital">{t('capital')}</Label>
                <Input
                  id="sim-capital"
                  inputMode="decimal"
                  value={c.capital}
                  onChange={(e) => set({ capital: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-budget">{t('adBudget')}</Label>
                <Input
                  id="sim-budget"
                  inputMode="decimal"
                  value={c.budget}
                  onChange={(e) => set({ budget: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-markets">{t('markets')}</Label>
                <Input
                  id="sim-markets"
                  value={c.marketsText}
                  onChange={(e) => set({ marketsText: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-weeks">{t('weeks')}</Label>
                <Input
                  id="sim-weeks"
                  type="number"
                  min={1}
                  max={30}
                  value={c.weeks}
                  onChange={(e) => set({ weeks: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-rounds">{t('rounds')}</Label>
                <Input
                  id="sim-rounds"
                  type="number"
                  min={1}
                  max={20}
                  value={c.rounds}
                  onChange={(e) => set({ rounds: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-comp">{t('competition')}</Label>
                <select
                  id="sim-comp"
                  className="h-9 w-full rounded-md border bg-white px-2 text-sm"
                  value={c.competitionLevel}
                  onChange={(e) =>
                    set({ competitionLevel: e.target.value as SimConfig['competitionLevel'] })
                  }
                >
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((x) => (
                    <option key={x} value={x}>
                      {t(`competitionLevels.${x}`)}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm md:col-span-3">
                <input
                  type="checkbox"
                  checked={c.leaderboardVisible}
                  onChange={(e) => set({ leaderboardVisible: e.target.checked })}
                />{' '}
                {t('leaderboardVisible')}
              </label>
              <div className="space-y-1 md:col-span-3">
                <p className="text-sm font-medium">
                  {t('weightsLb')} / {t('publishedCriteria')}
                </p>
                <div className="grid gap-2 sm:grid-cols-4">
                  {LB.map((k) => (
                    <div key={k} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        aria-label={`${t(`lbCriteria.${k}`)} – ${t('publishedCriteria')}`}
                        checked={c.publishedCriteria.includes(k)}
                        onChange={(e) =>
                          set({
                            publishedCriteria: e.target.checked
                              ? [...c.publishedCriteria, k]
                              : c.publishedCriteria.filter((x) => x !== k),
                          })
                        }
                      />
                      <span className="flex-1">{t(`lbCriteria.${k}`)}</span>
                      <Input
                        aria-label={`${t(`lbCriteria.${k}`)} – ${t('weight')}`}
                        className="h-8 w-16"
                        type="number"
                        min={0}
                        max={100}
                        value={weights[k]}
                        onChange={(e) =>
                          set({ weights: { ...c.weights, [k]: Number(e.target.value) } })
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
              {d.canManage && (
                <div className="md:col-span-3">
                  <Button type="submit">{t('save')}</Button>
                </div>
              )}
            </fieldset>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

interface Scenario {
  id: string;
  templateKey: string | null;
  title: I18nText;
  description: string;
  effects: Record<string, number>;
  companyIds: string[];
  status: 'ACTIVE' | 'ENDED';
  live: boolean;
  startsAt: string;
}

export function ScenariosPanel({ classId, canManage }: { classId: string; canManage: boolean }) {
  const t = useTranslations('educ');
  const text = useText();
  const format = useFormatter();
  const { call } = useAuth();
  const list = useApi<Scenario[]>(`/classes/${classId}/scenarios`);
  const library = useApi<
    {
      key: string;
      title: { en: string; vi: string };
      description: { en: string; vi: string };
      effects: Record<string, number>;
    }[]
  >(canManage ? '/scenario-library' : null);
  const companies = useApi<{ companyId: string; name: string }[]>(
    canManage ? `/classes/${classId}/teams` : null,
  );
  const [draft, setDraft] = useState<{
    templateKey?: string;
    title: I18nText;
    description: string;
    effects: Record<string, number>;
    companyIds: string[];
  } | null>(null);
  const [error, setError] = useState<unknown>();

  return (
    <div className="mt-4 space-y-6">
      <ApiErrorAlert error={list.error ?? error} />
      {canManage && (
        <div className="space-y-2">
          <h3 className="font-semibold">{t('library')}</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            {library.data?.map((s) => (
              <button
                key={s.key}
                type="button"
                className="rounded-md border bg-white p-3 text-left text-sm hover:border-brand"
                onClick={() =>
                  setDraft({
                    templateKey: s.key,
                    title: { ...s.title },
                    description: text(s.description),
                    effects: { ...s.effects },
                    companyIds: [],
                  })
                }
              >
                <p className="font-medium">{text(s.title)}</p>
                <p className="text-xs text-muted-foreground">{text(s.description)}</p>
              </button>
            ))}
          </div>
        </div>
      )}
      {draft && (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label="EN"
                value={draft.title.en}
                onChange={(e) =>
                  setDraft({ ...draft, title: { ...draft.title, en: e.target.value } })
                }
              />
              <Input
                aria-label="VI"
                value={draft.title.vi ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, title: { ...draft.title, vi: e.target.value } })
                }
              />
            </div>
            <Textarea
              aria-label={t('description')}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
            <div>
              <p className="mb-1 text-sm font-medium">{t('effects')}</p>
              <div className="grid gap-2 sm:grid-cols-4">
                {EFFECTS.map((k) => (
                  <label key={k} className="space-y-1 text-xs">
                    <span>{t(`effectNames.${k}`)}</span>
                    <Input
                      type="number"
                      min={-90}
                      max={300}
                      value={draft.effects[k] ?? ''}
                      onChange={(e) => {
                        const effects = { ...draft.effects };
                        if (e.target.value === '') delete effects[k];
                        else effects[k] = Number(e.target.value);
                        setDraft({ ...draft, effects });
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1 text-sm font-medium">{t('targets')}</p>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={!draft.companyIds.length}
                    onChange={() => setDraft({ ...draft, companyIds: [] })}
                  />{' '}
                  {t('allCompanies')}
                </label>
                {companies.data?.map((c) => (
                  <label key={c.companyId} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={draft.companyIds.includes(c.companyId)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          companyIds: e.target.checked
                            ? [...draft.companyIds, c.companyId]
                            : draft.companyIds.filter((x) => x !== c.companyId),
                        })
                      }
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={async () => {
                  setError(undefined);
                  try {
                    await call(`/classes/${classId}/scenarios`, {
                      method: 'POST',
                      body: JSON.stringify({
                        ...draft,
                        title: { en: draft.title.en, vi: draft.title.vi || undefined },
                      }),
                    });
                    toast.success(t('scenarioCreated'));
                    setDraft(null);
                    void list.reload();
                  } catch (err) {
                    setError(err);
                  }
                }}
              >
                {t('createScenario')}
              </Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                {t('cancel')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div className="space-y-2">
        <h3 className="font-semibold">{t('scenarios')}</h3>
        {list.data && !list.data.length && (
          <p className="text-sm text-muted-foreground">{t('noScenarios')}</p>
        )}
        {list.data?.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-start gap-3 rounded-md border bg-white p-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {text(s.title)}{' '}
                <Badge variant={s.live ? 'default' : 'outline'}>
                  {s.live ? t('live') : t('ended')}
                </Badge>
              </p>
              <p className="text-xs text-muted-foreground">
                {format.dateTime(new Date(s.startsAt), { dateStyle: 'short', timeStyle: 'short' })}
              </p>
              <p className="mt-1 whitespace-pre-wrap">{s.description}</p>
              {Object.keys(s.effects).length > 0 && (
                <p className="mt-1 text-xs">
                  {Object.entries(s.effects)
                    .map(
                      ([k, v]) =>
                        `${t(`effectNames.${k}` as 'effectNames.demandPct')}: ${v > 0 ? '+' : ''}${v}${k === 'customsDelayDays' ? '' : '%'}`,
                    )
                    .join(' · ')}
                </p>
              )}
            </div>
            {canManage && s.status === 'ACTIVE' && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await call(`/scenarios/${s.id}/end`, { method: 'POST' });
                  void list.reload();
                }}
              >
                {t('end')}
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ leaderboard
interface Board {
  round: number;
  rounds: number;
  visibleToStudents: boolean;
  criteria: string[];
  rows: {
    companyId: string;
    companyName: string;
    total: number;
    rank: number;
    scores: Record<string, number | null>;
    metrics: Record<string, number>;
  }[];
}

export function LeaderboardPanel({ classId, canManage }: { classId: string; canManage: boolean }) {
  const t = useTranslations('educ');
  const { locale } = useLocale();
  const { call } = useAuth();
  const board = useApi<Board>(`/classes/${classId}/leaderboard`);
  const rounds = useApi<{ round: number; rows: Board['rows'] }[]>(
    `/classes/${classId}/leaderboard/rounds`,
  );
  const hidden = board.error instanceof ApiError && board.error.status === 403;
  if (hidden) return <p className="mt-4 text-sm text-muted-foreground">{t('hiddenLb')}</p>;
  const b = board.data;
  return (
    <div className="mt-4 space-y-4">
      <ApiErrorAlert error={board.error} />
      {b && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge>{t('round', { round: b.round, rounds: b.rounds })}</Badge>
            {canManage && (
              <Badge variant="outline">
                {b.visibleToStudents ? t('visibleToStudents') : t('hiddenFromStudents')}
              </Badge>
            )}
            <span className="text-muted-foreground">{t('simulatedNote')}</span>
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                onClick={async () => {
                  const r = await call<{ round: number }>(
                    `/classes/${classId}/leaderboard/close-round`,
                    { method: 'POST' },
                  );
                  toast.success(t('roundClosed', { round: r.round }));
                  void board.reload();
                  void rounds.reload();
                }}
              >
                {t('closeRound')}
              </Button>
            )}
          </div>
          <div className="overflow-x-auto rounded-md border bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('rank')}</TableHead>
                  <TableHead>{t('company')}</TableHead>
                  <TableHead>{t('score')}</TableHead>
                  {b.criteria.map((c) => (
                    <TableHead key={c}>{t(`lbCriteria.${c}` as 'lbCriteria.revenue')}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {b.rows.map((r) => (
                  <TableRow key={r.companyId}>
                    <TableCell className="font-bold">{r.rank}</TableCell>
                    <TableCell>
                      {r.companyName}
                      <span className="block text-xs text-muted-foreground">
                        {fmt(r.metrics.revenueUsdMinor ?? 0, 'USD', locale)}
                      </span>
                    </TableCell>
                    <TableCell className="font-semibold text-brand">{r.total}</TableCell>
                    {b.criteria.map((c) => (
                      <TableCell key={c}>{r.scores[c] ?? '—'}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      {!!rounds.data?.length && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">{t('history')}</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {rounds.data.map((r) => (
              <div key={r.round} className="rounded border bg-white p-2 text-xs">
                <p className="font-medium">
                  {t('round', { round: r.round, rounds: b?.rounds ?? r.round })}
                </p>
                <ol className="list-decimal pl-4">
                  {r.rows.map((x) => (
                    <li key={x.companyId}>
                      {x.companyName} – {x.total}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ grade book, my grades, activity
export function GradebookPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const text = useText();
  const book = useApi<{
    assignments: { id: string; week: number; title: I18nText; type: string }[];
    rows: {
      uid: string;
      studentId: string | null;
      fullName: string;
      companyName: string | null;
      cells: ({ score: number | null; published: boolean } | null)[];
      average: number | null;
    }[];
  }>(`/classes/${classId}/gradebook`);
  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={book.error} />
      <div className="flex justify-end">
        <DownloadCsvButton classId={classId} />
      </div>
      {book.data && (
        <div className="overflow-x-auto rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('student')}</TableHead>
                <TableHead>{t('company')}</TableHead>
                {book.data.assignments.map((a) => (
                  <TableHead key={a.id} title={text(a.title)}>
                    W{a.week}
                  </TableHead>
                ))}
                <TableHead>{t('average')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {book.data.rows.map((r) => (
                <TableRow key={r.uid}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{r.studentId}</span> {r.fullName}
                  </TableCell>
                  <TableCell className="text-xs">{r.companyName ?? '—'}</TableCell>
                  {r.cells.map((c, i) => (
                    <TableCell
                      key={i}
                      className={c && !c.published ? 'text-muted-foreground italic' : ''}
                    >
                      {c?.score ?? ''}
                    </TableCell>
                  ))}
                  <TableCell className="font-semibold">{r.average ?? ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export function MyGradesPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const text = useText();
  const grades = useApi<
    {
      assignmentId: string;
      week: number;
      subjectType: string;
      total: number;
      individualTotal: number | null;
      feedback: string;
      rubric: { criteria: Criterion[] };
      scores: Record<string, number>;
    }[]
  >(`/classes/${classId}/my-grades`);
  if (grades.data && !grades.data.length)
    return <p className="mt-4 text-sm text-muted-foreground">{t('noGrades')}</p>;
  return (
    <div className="mt-4 space-y-2">
      <ApiErrorAlert error={grades.error} />
      {grades.data?.map((g) => (
        <div key={g.assignmentId} className="rounded-md border bg-white p-3 text-sm">
          <p className="font-medium">
            {t('week')} {g.week} · {t(`types.${g.subjectType}` as 'types.TEAM')} ·{' '}
            <span className="text-brand">{g.individualTotal ?? g.total}/100</span>
            {g.subjectType === 'TEAM' && (
              <span className="text-xs text-muted-foreground">
                {' '}
                ({t('total')}: {g.total})
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {g.rubric.criteria.map((c) => `${text(c.name)} ${g.scores[c.key]}/10`).join(' · ')}
          </p>
          {g.feedback && <p className="mt-1 whitespace-pre-wrap">{g.feedback}</p>}
        </div>
      ))}
    </div>
  );
}

export function ActivityPanel({ classId }: { classId: string }) {
  const t = useTranslations('educ');
  const format = useFormatter();
  const res = useApi<{
    days: number;
    students: {
      uid: string;
      studentId: string | null;
      fullName: string;
      companyName: string | null;
      actions: number;
      lastActivityAt: string | null;
      submissions: number;
    }[];
  }>(`/classes/${classId}/activity`);
  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={res.error} />
      <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs">
        {t('activityNote')}
      </p>
      {res.data && (
        <div className="rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('student')}</TableHead>
                <TableHead>{t('company')}</TableHead>
                <TableHead>{t('actions', { days: res.data.days })}</TableHead>
                <TableHead>{t('submissions')}</TableHead>
                <TableHead>{t('lastActivity')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {res.data.students.map((s) => (
                <TableRow key={s.uid}>
                  <TableCell>
                    <span className="font-mono text-xs">{s.studentId}</span> {s.fullName}
                  </TableCell>
                  <TableCell className="text-xs">{s.companyName ?? '—'}</TableCell>
                  <TableCell>{s.actions}</TableCell>
                  <TableCell>{s.submissions}</TableCell>
                  <TableCell className="text-xs">
                    {s.lastActivityAt
                      ? format.dateTime(new Date(s.lastActivityAt), {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : '—'}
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
