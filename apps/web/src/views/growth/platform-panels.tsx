'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { StatTile } from '@/components/charts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';

interface Overview {
  universities: number;
  classes: number;
  lecturerSeats: number;
  studentSeats: number;
  companies: { simulated: number; verified: number; suspended: number };
  products: { listed: number; pendingReview: number };
  openReports: number;
  gmv: {
    simulatedMinor: number;
    simulatedOrders: number;
    realMinor: number;
    realOrders: number;
  };
  ai: { requests: number; tokens: number };
}

export function PlatformOverview() {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const res = useApi<Overview>('/admin/dashboard');
  const d = res.data;
  if (!d) return <ApiErrorAlert error={res.error} />;
  const n = (x: number) => x.toLocaleString(locale);
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{t('platform')}</h2>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatTile
          label={t('gmvSim')}
          value={fmt(d.gmv.simulatedMinor, 'USD', locale)}
          note={`${t('orders')}: ${n(d.gmv.simulatedOrders)}`}
        />
        <StatTile
          label={t('gmvReal')}
          value={fmt(d.gmv.realMinor, 'USD', locale)}
          note={`${t('orders')}: ${n(d.gmv.realOrders)}`}
        />
        <StatTile
          label={t('universities')}
          value={n(d.universities)}
          note={`${t('classes')}: ${n(d.classes)}`}
        />
        <StatTile
          label={t('students')}
          value={n(d.studentSeats)}
          note={`${t('lecturers')}: ${n(d.lecturerSeats)}`}
        />
        <StatTile
          label={t('companiesSim')}
          value={n(d.companies.simulated)}
          note={`${t('companiesReal')}: ${n(d.companies.verified)}`}
        />
        <StatTile
          label={t('listed')}
          value={n(d.products.listed)}
          note={`${t('pendingReview')}: ${n(d.products.pendingReview)}`}
        />
        <StatTile label={t('openReports')} value={n(d.openReports)} />
        <StatTile label={t('aiMonth')} value={n(d.ai.requests)} note={`${n(d.ai.tokens)} tokens`} />
      </div>
      <p className="text-xs text-muted-foreground">
        {t('students')}, {t('lecturers')}: {t('seatsNote')}
      </p>
    </section>
  );
}

interface Report {
  id: string;
  type: 'MESSAGE' | 'PRODUCT';
  reason: string;
  text: string | null;
  productId?: string;
  productName?: string;
  createdAt: string;
}

/** Moderation queue: whole platform, or one class for its lecturer. */
export function ReportsPanel({ classId }: { classId?: string }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const { call } = useAuth();
  const res = useApi<Report[]>(classId ? `/classes/${classId}/reports` : '/admin/reports');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();

  async function resolve(id: string, action: string) {
    setError(undefined);
    try {
      await call(`/reports/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action, note: notes[id] }),
      });
      toast.success(t('resolved'));
      void res.reload();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <section className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{t('reports')}</h2>
      <ApiErrorAlert error={error ?? res.error} />
      {res.data && !res.data.length ? (
        <p className="text-sm text-muted-foreground">{t('noReports')}</p>
      ) : null}
      {res.data?.map((r) => {
        const note = notes[r.id] ?? '';
        const actions =
          r.type === 'PRODUCT'
            ? (['SUSPEND_PRODUCT', 'DISMISS'] as const)
            : (['REMOVE_MESSAGE', 'BLOCK_CONVERSATION', 'DISMISS'] as const);
        return (
          <div key={r.id} className="space-y-2 rounded-md border bg-white p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {r.type === 'PRODUCT' ? t('productReport') : t('messageReport')}
              </Badge>
              {r.productId ? (
                <Link
                  href={`/products/${r.productId}`}
                  className="font-medium text-brand underline"
                >
                  {r.productName}
                </Link>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {new Date(r.createdAt).toLocaleString(locale)}
              </span>
            </div>
            {r.text ? <blockquote className="border-l-4 pl-3">{r.text}</blockquote> : null}
            <p>
              {t('reason')}: {r.reason}
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                className="max-w-sm"
                value={note}
                onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                placeholder={t('note')}
                aria-label={t('note')}
              />
              {actions.map((a) => (
                <Button
                  key={a}
                  size="sm"
                  variant={a === 'DISMISS' ? 'outline' : 'default'}
                  disabled={note.trim().length < 3}
                  onClick={() => void resolve(r.id, a)}
                >
                  {t(`actions.${a}`)}
                </Button>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function CompaniesAdmin() {
  const t = useTranslations('mkt');
  const ts = useTranslations('status');
  const { call } = useAuth();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const res = useApi<{
    total: number;
    items: {
      id: string;
      name: string;
      status: string;
      verificationStatus: string;
      memberCount: number;
      statusReason: string | null;
    }[];
  }>(`/admin/companies?q=${encodeURIComponent(query)}`);
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>();

  async function change(id: string, status: string) {
    setError(undefined);
    try {
      await call(`/admin/companies/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason }),
      });
      setTarget(null);
      setReason('');
      void res.reload();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <section className="mt-4 space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q);
        }}
      >
        <Input
          className="max-w-sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('search')}
        />
        <Button type="submit" variant="outline">
          {t('search')}
        </Button>
      </form>
      <ApiErrorAlert error={error ?? res.error} />
      <Table>
        <TableBody>
          {res.data?.items.map((c) => {
            const next = c.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
            return (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/seller/companies/${c.id}`} className="text-brand underline">
                    {c.name}
                  </Link>
                  {c.statusReason ? (
                    <p className="text-xs text-muted-foreground">{c.statusReason}</p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge variant={c.status === 'SUSPENDED' ? 'destructive' : 'secondary'}>
                    {ts.has(c.status) ? ts(c.status) : c.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {['ACTIVE', 'SUSPENDED'].includes(c.status) ? (
                    target === c.id ? (
                      <span className="inline-flex gap-2">
                        <Input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder={t('reason')}
                          aria-label={t('reason')}
                        />
                        <Button
                          size="sm"
                          disabled={reason.trim().length < 3}
                          onClick={() => void change(c.id, next)}
                        >
                          {t('confirm')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setTarget(null)}>
                          {t('cancel')}
                        </Button>
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTarget(c.id);
                          setReason('');
                        }}
                      >
                        {next === 'SUSPENDED' ? t('suspend') : t('reinstate')}
                      </Button>
                    )
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}

export function AuditPanel() {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const res = useApi<
    {
      id: string;
      at: string;
      action: string;
      actorUid: string;
      targetType: string;
      targetId: string;
    }[]
  >('/admin/audit-logs?limit=100');
  return (
    <section className="mt-4">
      <ApiErrorAlert error={res.error} />
      <Table>
        <TableHeader>
          <TableRow>
            {(['time', 'action', 'target', 'actor'] as const).map((h) => (
              <TableHead key={h}>{t(h)}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {res.data?.map((a) => (
            <TableRow key={a.id} className="text-xs">
              <TableCell>{new Date(a.at).toLocaleString(locale)}</TableCell>
              <TableCell className="font-mono">{a.action}</TableCell>
              <TableCell className="font-mono">
                {a.targetType}:{a.targetId}
              </TableCell>
              <TableCell className="font-mono">{a.actorUid}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

/** Product page: tell the moderators about a problem with this listing. */
export function ReportProduct({ productId }: { productId: string }) {
  const t = useTranslations('mkt');
  const { call } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open)
    return (
      <button
        type="button"
        className="text-xs text-muted-foreground underline"
        onClick={() => setOpen(true)}
      >
        {t('reportProduct')}
      </button>
    );
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await call(`/public/products/${productId}/report`, {
            method: 'POST',
            body: JSON.stringify({ reason }),
          });
          toast.success(t('reportSent'));
          setOpen(false);
        } catch (err) {
          toast.error((err as Error).message);
        }
      }}
    >
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t('reportReason')}
        aria-label={t('reportReason')}
        required
        minLength={3}
      />
      <Button type="submit" size="sm" variant="outline">
        {t('send')}
      </Button>
    </form>
  );
}
