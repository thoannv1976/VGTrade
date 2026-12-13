'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { BarList, ChartCard, StatTile } from '@/components/charts';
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
import { fmt, fromInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';

const STAGES = ['LEAD', 'QUALIFIED', 'QUOTATION', 'NEGOTIATION', 'WON', 'LOST'] as const;
const TYPES = ['IMPORTER', 'DISTRIBUTOR', 'RETAILER', 'AGENT', 'INDIVIDUAL', 'OTHER'] as const;
const ACTIVITIES = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'TASK'] as const;
type Stage = (typeof STAGES)[number];
const select = 'h-9 w-full rounded-md border bg-white px-2 text-sm';

interface Lead {
  id: string;
  name: string;
  organisation: string | null;
  type: (typeof TYPES)[number];
  country: string | null;
  interest: string | null;
  source: 'MANUAL' | 'RFQ';
  stage: Stage;
  valueUsdMinor: number;
  assigneeUid: string | null;
  nextFollowUpAt: string | null;
  lostReason: string | null;
  rfqId: string | null;
  quotationId: string | null;
  score: number;
  overdue: boolean;
}
interface Board {
  canManage: boolean;
  overdue: number;
  summary: {
    total: number;
    winRatePct: number | null;
    openValueUsdMinor: number;
    forecastUsdMinor: number;
    probabilities: Record<string, number>;
    funnel: { stage: Stage; reached: number; current: number; conversionPct: number | null }[];
  };
  leads: Lead[];
}
interface Person {
  userId: string;
  fullName?: string | null;
  email?: string | null;
}

export function CrmPanel({ companyId, members }: { companyId: string; members: Person[] }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const { call } = useAuth();
  const board = useApi<Board>(`/companies/${companyId}/crm`);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const usd = (m: number) => fmt(m, 'USD', locale);
  const who = (uid: string | null) => {
    const m = members.find((x) => x.userId === uid);
    return m ? (m.fullName ?? m.email ?? '') : t('unassigned');
  };

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? '').trim() || undefined;
    setError(undefined);
    try {
      await call(`/companies/${companyId}/crm/leads`, {
        method: 'POST',
        body: JSON.stringify({
          name: s('name'),
          organisation: s('organisation'),
          type: s('type'),
          country: s('country'),
          interest: s('interest'),
          valueUsdMinor: fromInput(String(f.get('value') ?? ''), 'USD') ?? 0,
          nextFollowUpAt: s('followUp'),
        }),
      });
      setOpen(false);
      void board.reload();
    } catch (err) {
      setError(err);
    }
  }

  const d = board.data;
  if (!d) return <ApiErrorAlert error={board.error} />;
  const lead = d.leads.find((l) => l.id === selected);
  const probs = STAGES.slice(0, 4)
    .map((s) => `${t(`stages.${s}`)} ${d.summary.probabilities[s]}%`)
    .join(', ');

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">{t('simulated')}</p>
        {d.canManage ? (
          <Button size="sm" onClick={() => setOpen(!open)}>
            {open ? t('cancel') : t('newLead')}
          </Button>
        ) : null}
      </div>
      <ApiErrorAlert error={error} />
      {open ? (
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                name="name"
                placeholder={t('name')}
                aria-label={t('name')}
                required
                minLength={2}
              />
              <Input
                name="organisation"
                placeholder={t('organisation')}
                aria-label={t('organisation')}
              />
              <select name="type" className={select} aria-label={t('customerType')}>
                {TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`types.${x}`)}
                  </option>
                ))}
              </select>
              <Input
                name="country"
                placeholder={`${t('country')} (ISO)`}
                aria-label={t('country')}
                maxLength={2}
                pattern="[A-Za-z]{2}"
              />
              <Input name="interest" placeholder={t('interest')} aria-label={t('interest')} />
              <Input
                name="value"
                placeholder={t('value')}
                aria-label={t('value')}
                inputMode="decimal"
              />
              <label className="text-sm">
                {t('followUp')}
                <Input name="followUp" type="date" />
              </label>
              <div className="flex items-end">
                <Button type="submit">{t('create')}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <ChartCard
          title={t('funnel')}
          tableLabel={t('showTable')}
          head={[t('status'), t('reached'), '%']}
          rows={d.summary.funnel.map((f) => [
            t(`stages.${f.stage}`),
            f.reached,
            f.conversionPct === null ? '—' : `${f.conversionPct}%`,
          ])}
          empty={d.summary.total ? null : t('noLeads')}
        >
          <BarList
            title={t('funnel')}
            data={d.summary.funnel.map((f) => ({
              key: f.stage,
              label: t(`stages.${f.stage}`),
              value: f.reached,
              text: String(f.reached),
              detail:
                f.conversionPct === null ? [t('reached')] : [t('reached'), `${f.conversionPct}%`],
            }))}
          />
        </ChartCard>
        <div className="grid gap-3">
          <StatTile
            label={t('forecast')}
            value={usd(d.summary.forecastUsdMinor)}
            note={t('forecastNote', { p: probs })}
          />
          <StatTile
            label={t('winRate')}
            value={d.summary.winRatePct === null ? '—' : `${d.summary.winRatePct}%`}
            note={`${t('openValue')}: ${usd(d.summary.openValueUsdMinor)}`}
          />
          <StatTile label={t('overdue')} value={String(d.overdue)} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[64rem] grid-cols-6 gap-3">
          {STAGES.map((s) => (
            <section key={s} className="space-y-2" aria-label={t(`stages.${s}`)}>
              <h3 className="text-sm font-semibold">
                {t(`stages.${s}`)} ({d.leads.filter((l) => l.stage === s).length})
              </h3>
              {d.leads
                .filter((l) => l.stage === s)
                .map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelected(l.id === selected ? null : l.id)}
                    className={`w-full rounded-md border bg-white p-2 text-left text-xs hover:border-brand ${l.id === selected ? 'border-brand' : ''}`}
                  >
                    <p className="font-medium">{l.name}</p>
                    <p className="line-clamp-2 text-muted-foreground">{l.interest}</p>
                    <p>{usd(l.valueUsdMinor)}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge variant="outline">
                        {t('score')} {l.score}
                      </Badge>
                      {l.overdue ? <Badge variant="destructive">{t('overdue')}</Badge> : null}
                    </div>
                  </button>
                ))}
            </section>
          ))}
        </div>
      </div>
      {lead ? (
        <LeadDetail
          key={lead.id}
          lead={lead}
          companyId={companyId}
          canManage={d.canManage}
          members={members}
          who={who}
          onChange={() => void board.reload()}
        />
      ) : null}
      <Customers companyId={companyId} />
    </div>
  );
}

function LeadDetail({
  lead: l,
  companyId,
  canManage,
  members,
  who,
  onChange,
}: {
  lead: Lead;
  companyId: string;
  canManage: boolean;
  members: Person[];
  who: (uid: string | null) => string;
  onChange: () => void;
}) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const { call } = useAuth();
  const detail = useApi<{
    activities: { id: string; type: (typeof ACTIVITIES)[number]; text: string; at: string }[];
  }>(`/leads/${l.id}`);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>();

  async function send(path: string, method: string, body: unknown) {
    setError(undefined);
    try {
      await call(`/leads/${l.id}${path}`, { method, body: JSON.stringify(body) });
      onChange();
      void detail.reload();
      return true;
    } catch (err) {
      setError(err);
      return false;
    }
  }

  // platform opportunities follow the quotation; only early stages are moved by hand
  const locked = !!l.rfqId && (!!l.quotationId || !['LEAD', 'QUALIFIED'].includes(l.stage));
  const targets: Stage[] = locked
    ? []
    : (l.rfqId ? (['LEAD', 'QUALIFIED'] as Stage[]) : STAGES.filter((s) => s !== 'LOST')).filter(
        (s) => s !== l.stage,
      );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {l.name}
          <Badge>{t(`stages.${l.stage}`)}</Badge>
          <Badge variant="outline">{l.rfqId ? t('fromPlatform') : t('manual')}</Badge>
          {l.rfqId ? (
            <Link
              className="text-sm font-normal text-brand underline"
              href={`/seller/rfqs/${l.rfqId}?company=${companyId}`}
            >
              {t('openRfq')}
            </Link>
          ) : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {[l.organisation, t(`types.${l.type}`), l.country, l.interest]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {l.lostReason ? (
          <p className="text-sm">
            {t('lostReason')}: {l.lostReason}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 text-sm">
          <ApiErrorAlert error={error} />
          {canManage ? (
            <>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void send('', 'PATCH', {
                    assigneeUid: f.get('assignee') || null,
                    nextFollowUpAt: f.get('followUp') || null,
                  });
                }}
              >
                <label>
                  {t('assignee')}
                  <select name="assignee" className={select} defaultValue={l.assigneeUid ?? ''}>
                    <option value="">{t('unassigned')}</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName ?? m.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('followUp')}
                  <Input name="followUp" type="date" defaultValue={l.nextFollowUpAt ?? ''} />
                </label>
                <Button type="submit" size="sm" variant="outline">
                  {t('save')}
                </Button>
              </form>
              {locked ? (
                <p className="text-muted-foreground">{t('autoStage')}</p>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{t('moveTo')}</span>
                    {targets.map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant="outline"
                        onClick={() => void send('/stage', 'POST', { stage: s })}
                      >
                        {t(`stages.${s}`)}
                      </Button>
                    ))}
                  </div>
                  {l.stage !== 'LOST' ? (
                    <div className="flex gap-2">
                      <Input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={t('lostReason')}
                        aria-label={t('lostReason')}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!reason.trim()}
                        onClick={() => void send('/stage', 'POST', { stage: 'LOST', reason })}
                      >
                        {t('stages.LOST')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            <p>
              {t('assignee')}: {who(l.assigneeUid)}
            </p>
          )}
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-medium">{t('activities')}</p>
          {canManage ? (
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                if (await send('/activities', 'POST', { type: f.get('type'), text: f.get('text') }))
                  form.reset();
              }}
            >
              <select name="type" className={`${select} w-32`} aria-label={t('type')}>
                {ACTIVITIES.map((a) => (
                  <option key={a} value={a}>
                    {t(`activityTypes.${a}`)}
                  </option>
                ))}
              </select>
              <Input
                name="text"
                required
                placeholder={t('activityText')}
                aria-label={t('activityText')}
              />
              <Button type="submit" size="sm">
                {t('addActivity')}
              </Button>
            </form>
          ) : null}
          <ul className="space-y-1">
            {detail.data?.activities.map((a) => (
              <li key={a.id}>
                <span className="text-muted-foreground">
                  {new Date(a.at).toLocaleString(locale)} · {t(`activityTypes.${a.type}`)}:
                </span>{' '}
                {a.text}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

function Customers({ companyId }: { companyId: string }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const res = useApi<
    {
      name: string;
      country: string;
      type: string;
      orders: number;
      revenueUsdMinor: number;
      lastOrderAt: string;
      repeat: boolean;
    }[]
  >(`/companies/${companyId}/crm/customers`);
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{t('customers')}</h2>
      <ApiErrorAlert error={res.error} />
      {res.data && !res.data.length ? (
        <p className="text-sm text-muted-foreground">{t('noCustomers')}</p>
      ) : null}
      {res.data?.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('name')}</TableHead>
              <TableHead>{t('country')}</TableHead>
              <TableHead>{t('type')}</TableHead>
              <TableHead>{t('orders')}</TableHead>
              <TableHead>{t('revenue')}</TableHead>
              <TableHead>{t('lastOrder')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {res.data.map((c, i) => (
              <TableRow key={i}>
                <TableCell>
                  {c.name} {c.repeat ? <Badge variant="secondary">{t('repeat')}</Badge> : null}
                </TableCell>
                <TableCell>{c.country}</TableCell>
                <TableCell>{c.type}</TableCell>
                <TableCell>{c.orders}</TableCell>
                <TableCell>{fmt(c.revenueUsdMinor, 'USD', locale)}</TableCell>
                <TableCell>{new Date(c.lastOrderAt).toLocaleDateString(locale)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </section>
  );
}
