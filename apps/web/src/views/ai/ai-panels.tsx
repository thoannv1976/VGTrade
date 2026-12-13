'use client';

import { Bot, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from '@/i18n/locale-provider';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';

interface Usage {
  used: number;
  limit: number;
  provider: 'simulated' | 'gemini';
}

function UsageBadge({ u }: { u?: Usage }) {
  const t = useTranslations('ai');
  if (!u) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={u.used >= u.limit ? 'destructive' : 'secondary'}>
        {t('usage', { used: u.used, limit: u.limit })}
      </Badge>
      <span>{u.provider === 'gemini' ? t('geminiProvider') : t('simulatedProvider')}</span>
    </div>
  );
}

/** Minimal markdown: **bold** headings and "- " bullets, rendered as text (no HTML injection). */
function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-sm">
      {text.split('\n').map((line, i) => {
        const bold = /^\*\*(.+)\*\*$/.exec(line.trim());
        if (bold)
          return (
            <p key={i} className="pt-1 font-semibold">
              {bold[1]}
            </p>
          );
        if (line.trim().startsWith('- '))
          return (
            <p key={i} className="pl-3">
              • {line.trim().slice(2).replace(/\*\*/g, '')}
            </p>
          );
        return line.trim() ? <p key={i}>{line.replace(/\*\*/g, '')}</p> : null;
      })}
    </div>
  );
}

/** Company workspace tab: AI Business Coach + translation (ai.use; data of this company only). */
export function AiCoachPanel({ companyId }: { companyId: string }) {
  const t = useTranslations('ai');
  const { call } = useAuth();
  const usage = useApi<Usage>(`/companies/${companyId}/ai/usage`);
  const sessions = useApi<{ id: string; title: string; updatedAt: string }[]>(
    `/companies/${companyId}/ai/sessions`,
  );
  const [sessionId, setSessionId] = useState<string | null>(null);
  const session = useApi<{ messages: { role: 'user' | 'model'; text: string; at: string }[] }>(
    sessionId ? `/companies/${companyId}/ai/sessions/${sessionId}` : null,
  );
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [tr, setTr] = useState({ text: '', out: '' });

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ sessionId: string }>(`/companies/${companyId}/ai/coach`, {
        method: 'POST',
        body: JSON.stringify({ question: q, sessionId: sessionId ?? undefined }),
      });
      setQ('');
      if (r.sessionId !== sessionId) setSessionId(r.sessionId);
      else void session.reload();
      void sessions.reload();
      void usage.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function translate(to: 'en' | 'vi') {
    setError(undefined);
    try {
      const r = await call<{ text: string }>(`/companies/${companyId}/ai/translate`, {
        method: 'POST',
        body: JSON.stringify({ text: tr.text, to }),
      });
      setTr({ ...tr, out: r.text });
      void usage.reload();
    } catch (err) {
      setError(err);
    }
  }

  const quota = error instanceof ApiError && error.status === 429;
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[16rem_1fr]">
      <div className="space-y-2">
        <Button variant="outline" size="sm" className="w-full" onClick={() => setSessionId(null)}>
          {t('newSession')}
        </Button>
        <p className="text-xs font-medium text-muted-foreground">{t('sessions')}</p>
        <ul className="space-y-1 text-sm">
          {sessions.data?.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={`w-full truncate rounded px-2 py-1 text-left hover:bg-slate-100 ${s.id === sessionId ? 'bg-slate-100 font-medium' : ''}`}
                onClick={() => setSessionId(s.id)}
              >
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-5" aria-hidden /> {t('coach')}
            </CardTitle>
            <p className="text-xs text-muted-foreground">{t('coachHint')}</p>
            <UsageBadge u={usage.data} />
          </CardHeader>
          <CardContent className="space-y-3">
            <ApiErrorAlert error={quota ? undefined : (error ?? sessions.error)} />
            {quota && (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm">
                {t('quotaExceeded')}
              </p>
            )}
            <div className="max-h-[50vh] space-y-3 overflow-y-auto">
              {session.data?.messages.map((m, i) => (
                <div
                  key={i}
                  className={
                    m.role === 'user'
                      ? 'ml-auto max-w-[85%] rounded-lg bg-brand px-3 py-2 text-sm text-white'
                      : 'max-w-[95%] rounded-lg border bg-slate-50 px-3 py-2'
                  }
                >
                  {m.role === 'user' ? m.text : <Answer text={m.text} />}
                </div>
              ))}
            </div>
            <form onSubmit={ask} className="flex gap-2">
              <Textarea
                aria-label={t('question')}
                placeholder={t('question')}
                rows={2}
                required
                minLength={3}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <Button type="submit" disabled={busy}>
                {t('ask')}
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('translate')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Textarea
              aria-label={t('translateHint')}
              placeholder={t('translateHint')}
              rows={3}
              value={tr.text}
              onChange={(e) => setTr({ ...tr, text: e.target.value })}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!tr.text.trim()}
                onClick={() => void translate('en')}
              >
                {t('toEn')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!tr.text.trim()}
                onClick={() => void translate('vi')}
              >
                {t('toVi')}
              </Button>
            </div>
            {tr.out && (
              <p className="rounded border bg-slate-50 p-2 text-sm whitespace-pre-wrap">{tr.out}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** Product editor helper: fills the description fields with an AI draft (not saved). */
export function AiDescribeButton({
  productId,
  onDraft,
}: {
  productId: string;
  onDraft: (d: { en: string; vi: string }) => void;
}) {
  const t = useTranslations('ai');
  const { call } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await call<{ description: { en: string; vi: string }; warnings: string[] }>(
            `/products/${productId}/ai/describe`,
            { method: 'POST', body: JSON.stringify({}) },
          );
          onDraft(r.description);
          toast.success(t('drafted'));
          for (const w of r.warnings) toast.warning(w);
        } catch (err) {
          toast.error(
            err instanceof ApiError && err.status === 429
              ? t('quotaExceeded')
              : (err as Error).message,
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <Sparkles className="size-4" aria-hidden /> {busy ? t('drafting') : t('writeDescription')}
    </Button>
  );
}

interface Template {
  key: string;
  name: string;
  company: string;
  country: string;
  style: 'FIRM' | 'BALANCED' | 'FLEXIBLE';
  difficulty: number;
  budgetPct: number;
  focus: { en: string; vi: string };
  requirements: string;
  certifications: string[];
}
type Buyer = Omit<Template, 'focus' | 'key'> & { id: string; focus: string; templateKey?: string };

/** Class tab for lecturers: create simulated AI buyers from templates and send their RFQs. */
export function AiBuyersPanel({ classId }: { classId: string }) {
  const t = useTranslations('ai');
  const { locale } = useLocale();
  const { call } = useAuth();
  const templates = useApi<Template[]>('/ai-buyer-templates');
  const buyers = useApi<Buyer[]>(`/classes/${classId}/ai-buyers`);
  const teams = useApi<{ companyId: string; name: string; companyName: string | null }[]>(
    `/classes/${classId}/teams`,
  );
  const [draft, setDraft] = useState<Omit<Buyer, 'id'> | null>(null);
  const [launch, setLaunch] = useState<Record<string, { companyId: string; quantity: string }>>({});
  const [error, setError] = useState<unknown>();

  async function run(fn: () => Promise<void>) {
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">{t('buyersHint')}</p>
      <ApiErrorAlert error={error ?? buyers.error} />
      <div>
        <p className="mb-2 text-sm font-semibold">{t('templates')}</p>
        <div className="grid gap-2 sm:grid-cols-4">
          {templates.data?.map((x) => (
            <button
              key={x.key}
              type="button"
              className="rounded-md border bg-white p-3 text-left text-sm hover:border-brand"
              onClick={() =>
                setDraft({
                  templateKey: x.key,
                  name: x.name,
                  company: x.company,
                  country: x.country,
                  style: x.style,
                  difficulty: x.difficulty,
                  budgetPct: x.budgetPct,
                  focus: locale === 'vi' ? x.focus.vi : x.focus.en,
                  requirements: x.requirements,
                  certifications: x.certifications,
                })
              }
            >
              <p className="font-medium">
                {x.name} · {x.country}
              </p>
              <p className="text-xs text-muted-foreground">
                {locale === 'vi' ? x.focus.vi : x.focus.en}
              </p>
            </button>
          ))}
        </div>
      </div>
      {draft && (
        <Card>
          <CardContent className="grid gap-3 pt-6 md:grid-cols-3">
            {(['name', 'company', 'country'] as const).map((k) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`ab-${k}`}>{t(k)}</Label>
                <Input
                  id={`ab-${k}`}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </div>
            ))}
            <div className="space-y-1">
              <Label htmlFor="ab-style">{t('style')}</Label>
              <select
                id="ab-style"
                className="h-9 w-full rounded-md border bg-white px-2 text-sm"
                value={draft.style}
                onChange={(e) => setDraft({ ...draft, style: e.target.value as Buyer['style'] })}
              >
                {(['FIRM', 'BALANCED', 'FLEXIBLE'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`styles.${s}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ab-difficulty">{t('difficulty')}</Label>
              <Input
                id="ab-difficulty"
                type="number"
                min={1}
                max={3}
                value={draft.difficulty}
                onChange={(e) => setDraft({ ...draft, difficulty: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ab-budget">{t('budgetPct')}</Label>
              <Input
                id="ab-budget"
                type="number"
                min={40}
                max={120}
                value={draft.budgetPct}
                onChange={(e) => setDraft({ ...draft, budgetPct: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1 md:col-span-3">
              <Label htmlFor="ab-focus">{t('focus')}</Label>
              <Input
                id="ab-focus"
                value={draft.focus}
                onChange={(e) => setDraft({ ...draft, focus: e.target.value })}
              />
            </div>
            <div className="space-y-1 md:col-span-3">
              <Label htmlFor="ab-req">{t('requirements')}</Label>
              <Textarea
                id="ab-req"
                value={draft.requirements}
                onChange={(e) => setDraft({ ...draft, requirements: e.target.value })}
              />
            </div>
            <div className="flex gap-2 md:col-span-3">
              <Button
                onClick={() =>
                  void run(async () => {
                    await call(`/classes/${classId}/ai-buyers`, {
                      method: 'POST',
                      body: JSON.stringify({ ...draft, country: draft.country.toUpperCase() }),
                    });
                    toast.success(t('created'));
                    setDraft(null);
                    void buyers.reload();
                  })
                }
              >
                {t('create')}
              </Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                ✕
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div className="space-y-2">
        <p className="text-sm font-semibold">{t('buyers')}</p>
        {buyers.data && !buyers.data.length && (
          <p className="text-sm text-muted-foreground">{t('noBuyers')}</p>
        )}
        {buyers.data?.map((b) => {
          const l = launch[b.id] ?? { companyId: '', quantity: '' };
          return (
            <div
              key={b.id}
              className="flex flex-wrap items-end gap-3 rounded-md border bg-white p-3 text-sm"
            >
              <div className="min-w-48 flex-1">
                <p className="font-medium">
                  <Bot className="mr-1 inline size-4" aria-hidden />
                  {b.name} · {b.company} · {b.country}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(`styles.${b.style}`)} · {t('difficulty')}: {b.difficulty} · {t('budgetPct')}:{' '}
                  {b.budgetPct}% · {b.focus}
                </p>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`lc-${b.id}`} className="text-xs">
                  {t('launchTo')}
                </Label>
                <select
                  id={`lc-${b.id}`}
                  className="h-9 rounded-md border bg-white px-2 text-sm"
                  value={l.companyId}
                  onChange={(e) =>
                    setLaunch({ ...launch, [b.id]: { ...l, companyId: e.target.value } })
                  }
                >
                  <option value="">—</option>
                  {teams.data?.map((x) => (
                    <option key={x.companyId} value={x.companyId}>
                      {x.companyName ? `${x.name} – ${x.companyName}` : x.name}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                aria-label={t('quantity')}
                placeholder={t('quantity')}
                className="w-36"
                type="number"
                min={1}
                value={l.quantity}
                onChange={(e) =>
                  setLaunch({ ...launch, [b.id]: { ...l, quantity: e.target.value } })
                }
              />
              <Button
                disabled={!l.companyId}
                onClick={() =>
                  void run(async () => {
                    const r = await call<{ rfq: { number: string } }>(`/ai-buyers/${b.id}/rfqs`, {
                      method: 'POST',
                      body: JSON.stringify({
                        companyId: l.companyId,
                        quantity: l.quantity ? Number(l.quantity) : undefined,
                      }),
                    });
                    toast.success(t('launched', { number: r.rfq.number }));
                  })
                }
              >
                {t('launch')}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Order page helper for lecturers: settle an AI buyer's order in the training gateway. */
export function AiOrderPayButton({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const t = useTranslations('ai');
  const { call } = useAuth();
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await call(`/orders/${orderId}/ai-buyer-payment`, { method: 'POST' });
          toast.success(t('aiPaid'));
          onDone();
        } catch (err) {
          toast.error((err as Error).message);
        }
      }}
    >
      {t('payAiOrder')}
    </Button>
  );
}
