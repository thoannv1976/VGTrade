'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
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
import { useLocale } from '@/i18n/locale-provider';
import { localTime } from '@/lib/dates';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { fmt, fromInput, toInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import { ConversationList } from './conversation';
import {
  IncotermGuide,
  INCOTERMS,
  PAYMENT_TERMS,
  type QuotationDetail,
  type QuotationDraft,
  QuotationStatus,
  type Rfq,
  RfqFacts,
  RfqStatus,
  selectClass,
  VersionCard,
  useUnitName,
} from './common';

type InboxRfq = Rfq & {
  match: { score: number; reasons: string[] };
  quotation: { id: string; status: string; currentVersion: number } | null;
};

function RfqTable({
  rows,
  companyId,
}: {
  rows: (Rfq & Partial<Pick<InboxRfq, 'match' | 'quotation'>>)[];
  companyId: string;
}) {
  const unitName = useUnitName();
  const t = useTranslations('b2b');
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t('noRfqs')}</p>;
  return (
    <div className="rounded-md border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('number')}</TableHead>
            <TableHead>{t('productName')}</TableHead>
            <TableHead>{t('quantity')}</TableHead>
            <TableHead>{t('buyer')}</TableHead>
            <TableHead>{t('match')}</TableHead>
            <TableHead>{t('expires')}</TableHead>
            <TableHead>{t('status')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <Link
                  href={`/seller/rfqs/${r.id}?company=${companyId}`}
                  className="font-mono text-brand underline"
                >
                  {r.number}
                </Link>
              </TableCell>
              <TableCell>{r.productName}</TableCell>
              <TableCell>
                {r.quantity} {unitName(r.unit)}
              </TableCell>
              <TableCell>{r.buyerDisplay}</TableCell>
              <TableCell className="space-x-1">
                {r.match?.reasons.map((x) => (
                  <Badge key={x} variant="outline" className="text-[10px]">
                    {t(`reasons.${x}`)}
                  </Badge>
                ))}
              </TableCell>
              <TableCell className="text-xs">{r.expiresAt.slice(0, 10)}</TableCell>
              <TableCell className="space-x-1">
                <RfqStatus status={r.status} />
                {r.quotation && <QuotationStatus status={r.quotation.status} />}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** "B2B" tab of the company workspace: matched RFQs, the public board and buyer conversations. */
export function SellerB2bTab({ companyId }: { companyId: string }) {
  const t = useTranslations('b2b');
  const [view, setView] = useState<'inbox' | 'board' | 'messages'>('inbox');
  const inbox = useApi<InboxRfq[]>(view === 'inbox' ? `/companies/${companyId}/rfqs` : null);
  const board = useApi<Rfq[]>(view === 'board' ? '/rfqs/board' : null);
  return (
    <div className="mt-4 space-y-3">
      <div className="flex gap-2">
        {(['inbox', 'board', 'messages'] as const).map((v) => (
          <Button
            key={v}
            size="sm"
            variant={view === v ? 'default' : 'outline'}
            onClick={() => setView(v)}
          >
            {t(v)}
          </Button>
        ))}
      </div>
      {view === 'inbox' && (
        <>
          <ApiErrorAlert error={inbox.error} />
          <RfqTable rows={inbox.data ?? []} companyId={companyId} />
        </>
      )}
      {view === 'board' && (
        <>
          <ApiErrorAlert error={board.error} />
          <RfqTable rows={board.data ?? []} companyId={companyId} />
        </>
      )}
      {view === 'messages' && (
        <ConversationList
          path={`/companies/${companyId}/conversations`}
          hrefBase="/seller/messages"
          side="SELLER"
        />
      )}
    </div>
  );
}

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** /seller/rfqs/[id]?company= – RFQ details and this company's quotation (draft → versions). */
export function SellerRfqPage() {
  const t = useTranslations('b2b');
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const { memberships } = useAuth();
  const companyId =
    sp.get('company') ?? memberships.find((m) => m.scopeType === 'COMPANY')?.companyId ?? '';
  const rfq = useApi<{ rfq: Rfq }>(`/rfqs/${id}`);
  const quote = useApi<QuotationDetail>(companyId ? `/quotations/${id}-${companyId}` : null);
  const notFound = quote.error instanceof ApiError && quote.error.status === 404;
  const r = rfq.data?.rfq;
  return (
    <PageShell title={r ? `${r.number} – ${r.productName}` : t('rfqs')}>
      <ApiErrorAlert error={rfq.error ?? (notFound ? undefined : quote.error)} />
      {r && (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RfqStatus status={r.status} /> {r.buyerDisplay}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <RfqFacts rfq={r} />
            </CardContent>
          </Card>
          {(quote.data || notFound) && (
            <QuotationWorkspace
              rfq={r}
              companyId={companyId}
              detail={quote.data}
              reload={() => void quote.reload()}
            />
          )}
        </div>
      )}
    </PageShell>
  );
}

function QuotationWorkspace({
  rfq,
  companyId,
  detail,
  reload,
}: {
  rfq: Rfq;
  companyId: string;
  detail?: QuotationDetail;
  reload: () => void;
}) {
  const t = useTranslations('b2b');
  const { call } = useAuth();
  const { locale } = useLocale();
  const [error, setError] = useState<unknown>();
  const q = detail?.quotation;
  const editable =
    rfq.status === 'OPEN' && (!q || ['DRAFT', 'SENT', 'NEGOTIATING'].includes(q.status));
  const base: QuotationDraft =
    q?.draft ??
    (q?.latest
      ? { ...q.latest }
      : {
          currency: rfq.targetPrice?.currency ?? 'USD',
          items: [
            {
              description: rfq.productName,
              quantity: rfq.quantity,
              unit: rfq.unit,
              unitPriceMinor: 0,
            },
          ],
          freightMinor: 0,
          insuranceMinor: 0,
          developmentCostMinor: 0,
          incoterm: rfq.preferredIncoterm ?? 'FOB',
          namedPlace:
            rfq.preferredIncoterm &&
            ['CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'].includes(rfq.preferredIncoterm)
              ? (rfq.destinationPort ?? '')
              : 'Ho Chi Minh City',
          validUntil: inDays(30),
          paymentTerms: 'TT_30_70',
          leadTimeDays: 30,
          sample: { available: false },
        });

  async function post(path: string, ok: string) {
    setError(undefined);
    try {
      await call(path, { method: 'POST' });
      toast.success(ok);
      reload();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <ApiErrorAlert error={error} />
      {q && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm">{q.number}</span>
          <QuotationStatus status={q.status} />
          {q.draft && <Badge variant="outline">{t('draft')}</Badge>}
        </div>
      )}
      {q && q.negotiation.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('negotiation')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {q.negotiation.map((n, i) => (
              <p key={i} className="rounded bg-amber-50 p-2 text-xs">
                <b>{n.by === 'BUYER' ? t('buyer') : t('you')}</b> · {localTime(n.at)} – {n.message}
                {n.targetUnitPriceMinor !== undefined &&
                  ` (${t('targetUnitPrice')}: ${fmt(n.targetUnitPriceMinor, q.latest?.currency ?? 'USD', locale)})`}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
      {editable && (detail?.canManage ?? true) && (
        <QuotationEditor
          key={`${q?.currentVersion ?? 0}-${q?.draft ? 'd' : 'n'}`}
          initial={base}
          onSave={async (draft) => {
            setError(undefined);
            try {
              await call(`/rfqs/${rfq.id}/quotations/${companyId}`, {
                method: 'PUT',
                body: JSON.stringify(draft),
              });
              toast.success(t('saved'));
              reload();
              return true;
            } catch (err) {
              setError(err);
              return false;
            }
          }}
          onSend={
            q?.draft
              ? () => post(`/quotations/${q.id}/send`, t('sent', { v: q.currentVersion + 1 }))
              : undefined
          }
        />
      )}
      {detail && !detail.canManage && (
        <p className="text-sm text-muted-foreground">{t('cannotQuote')}</p>
      )}
      {q &&
        detail?.canManage &&
        !['ACCEPTED', 'NOT_SELECTED', 'WITHDRAWN'].includes(q.status) &&
        q.currentVersion > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void post(`/quotations/${q.id}/withdraw`, t('withdrawn'))}
          >
            {t('withdraw')}
          </Button>
        )}
      {detail && detail.versions.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">{t('versions')}</h3>
          {[...detail.versions].reverse().map((v) => (
            <VersionCard key={v.version} quotationId={q!.id} number={q!.number} v={v} />
          ))}
        </div>
      )}
    </div>
  );
}

function QuotationEditor({
  initial,
  onSave,
  onSend,
}: {
  initial: QuotationDraft;
  onSave: (d: QuotationDraft) => Promise<boolean>;
  onSend?: () => void;
}) {
  const t = useTranslations('b2b');
  const { locale } = useLocale();
  const cur = initial.currency;
  const [currency, setCurrency] = useState(cur);
  const [items, setItems] = useState(
    initial.items.map((i) => ({ ...i, price: toInput(i.unitPriceMinor, cur) })),
  );
  const [f, setF] = useState({
    freight: toInput(initial.freightMinor, cur),
    insurance: toInput(initial.insuranceMinor, cur),
    development: toInput(initial.developmentCostMinor, cur),
    incoterm: initial.incoterm,
    namedPlace: initial.namedPlace,
    validUntil: initial.validUntil,
    paymentTerms: initial.paymentTerms,
    leadTimeDays: String(initial.leadTimeDays),
    sampleAvailable: initial.sample.available,
    samplePrice: toInput(initial.sample.priceMinor, cur),
    sampleQty: String(initial.sample.quantity ?? 1),
    terms: initial.terms ?? '',
  });
  const [dirty, setDirty] = useState(false);
  const set =
    (k: keyof typeof f) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      setDirty(true);
      setF({
        ...f,
        [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
      });
    };
  const m = (s: string) => fromInput(s, currency) ?? 0;
  const subtotal = items.reduce((s, i) => s + m(i.price) * i.quantity, 0);
  const total = subtotal + m(f.freight) + m(f.insurance) + m(f.development);

  const draft = (): QuotationDraft => ({
    currency,
    items: items.map(({ price, ...i }) => ({
      ...i,
      unitPriceMinor: m(price),
      quantity: Number(i.quantity),
    })),
    freightMinor: m(f.freight),
    insuranceMinor: m(f.insurance),
    developmentCostMinor: m(f.development),
    incoterm: f.incoterm,
    namedPlace: f.namedPlace,
    validUntil: f.validUntil,
    paymentTerms: f.paymentTerms,
    leadTimeDays: Number(f.leadTimeDays),
    sample: f.sampleAvailable
      ? { available: true, priceMinor: m(f.samplePrice), quantity: Number(f.sampleQty) }
      : { available: false },
    terms: f.terms || undefined,
  });
  const money = (k: 'freight' | 'insurance' | 'development', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={k}>
        {label} ({currency})
      </Label>
      <Input id={k} inputMode="decimal" value={f[k]} onChange={set(k)} />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('yourQuote')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSave(draft())) setDirty(false);
          }}
        >
          <div className="w-32 space-y-1">
            <Label htmlFor="currency">{t('currency')}</Label>
            <select
              id="currency"
              className={selectClass}
              value={currency}
              onChange={(e) => {
                setDirty(true);
                setCurrency(e.target.value);
              }}
            >
              {['USD', 'EUR', 'JPY', 'VND', 'GBP', 'AUD', 'SGD', 'KRW', 'CNY'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('items')}</p>
            {items.map((i, k) => (
              <div key={k} className="grid gap-2 sm:grid-cols-[1fr_6rem_5rem_7rem_auto]">
                <Input
                  aria-label={t('description')}
                  value={i.description}
                  required
                  onChange={(e) => {
                    setDirty(true);
                    setItems(
                      items.map((x, j) => (j === k ? { ...x, description: e.target.value } : x)),
                    );
                  }}
                />
                <Input
                  aria-label={t('quantity')}
                  type="number"
                  min={1}
                  value={i.quantity}
                  onChange={(e) => {
                    setDirty(true);
                    setItems(
                      items.map((x, j) =>
                        j === k ? { ...x, quantity: Number(e.target.value) } : x,
                      ),
                    );
                  }}
                />
                <Input
                  aria-label={t('unit')}
                  value={i.unit}
                  onChange={(e) => {
                    setDirty(true);
                    setItems(items.map((x, j) => (j === k ? { ...x, unit: e.target.value } : x)));
                  }}
                />
                <Input
                  aria-label={t('unitPrice')}
                  placeholder={t('unitPrice')}
                  inputMode="decimal"
                  required
                  value={i.price}
                  onChange={(e) => {
                    setDirty(true);
                    setItems(items.map((x, j) => (j === k ? { ...x, price: e.target.value } : x)));
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={items.length === 1}
                  onClick={() => {
                    setDirty(true);
                    setItems(items.filter((_, j) => j !== k));
                  }}
                >
                  {t('remove')}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setItems([
                  ...items,
                  {
                    description: '',
                    quantity: 1,
                    unit: items[0]?.unit ?? 'piece',
                    unitPriceMinor: 0,
                    price: '',
                  },
                ])
              }
            >
              {t('addItem')}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {money('freight', t('freight'))}
            {money('insurance', t('insurance'))}
            {money('development', t('development'))}
            <div className="space-y-1">
              <Label htmlFor="incoterm">{t('incoterm')}</Label>
              <select
                id="incoterm"
                className={selectClass}
                value={f.incoterm}
                onChange={set('incoterm')}
              >
                {INCOTERMS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="namedPlace">{t('namedPlace')}</Label>
              <Input
                id="namedPlace"
                required
                minLength={2}
                value={f.namedPlace}
                onChange={set('namedPlace')}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="paymentTerms">{t('paymentTerms')}</Label>
              <select
                id="paymentTerms"
                className={selectClass}
                value={f.paymentTerms}
                onChange={set('paymentTerms')}
              >
                {PAYMENT_TERMS.map((x) => (
                  <option key={x} value={x}>
                    {t(`paymentTermsList.${x}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="leadTimeDays">{t('leadTime')}</Label>
              <Input
                id="leadTimeDays"
                type="number"
                min={1}
                max={365}
                value={f.leadTimeDays}
                onChange={set('leadTimeDays')}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="validUntil">{t('validUntil')}</Label>
              <Input
                id="validUntil"
                type="date"
                required
                value={f.validUntil}
                onChange={set('validUntil')}
              />
            </div>
          </div>
          <IncotermGuide term={f.incoterm} />
          <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.sampleAvailable}
                onChange={set('sampleAvailable')}
              />{' '}
              {t('sampleAvailable')}
            </label>
            {f.sampleAvailable && (
              <>
                <Input
                  aria-label={t('samplePrice')}
                  placeholder={`${t('samplePrice')} (${currency})`}
                  inputMode="decimal"
                  value={f.samplePrice}
                  onChange={set('samplePrice')}
                />
                <Input
                  aria-label={t('sampleQty')}
                  type="number"
                  min={1}
                  value={f.sampleQty}
                  onChange={set('sampleQty')}
                />
              </>
            )}
          </fieldset>
          <Textarea
            aria-label={t('terms')}
            placeholder={t('terms')}
            value={f.terms}
            onChange={set('terms')}
          />
          <p className="text-right font-semibold">
            {t('total')}: {fmt(total, currency, locale)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline">
              {t('saveDraft')}
            </Button>
            {onSend && (
              <Button type="button" disabled={dirty} onClick={onSend}>
                {t('send')}
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
