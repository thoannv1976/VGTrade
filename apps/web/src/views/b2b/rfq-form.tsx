'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth-context';
import { fromInput } from '@/lib/money';
import { useCategoryOptions } from '@/lib/use-categories';
import {
  INCOTERMS,
  type Rfq,
  RFQ_TYPES,
  RFQ_UNITS,
  selectClass,
  SHIPPING_MODES,
  useUnitName,
} from './common';

/** Buyer RFQ form; ?companyId=&productId=&name=&categoryId= pre-fill an invited request. */
export function RfqForm() {
  const unitName = useUnitName();
  const t = useTranslations('b2b');
  const router = useRouter();
  const sp = useSearchParams();
  const { call } = useAuth();
  const cats = useCategoryOptions();
  const invited = sp.get('companyId');
  const [f, setF] = useState({
    type: 'STANDARD',
    productName: sp.get('name') ?? '',
    categoryId: sp.get('categoryId') ?? '',
    quantity: '1000',
    unit: 'box',
    specifications: '',
    qualityRequirements: '',
    targetPrice: '',
    targetCurrency: 'USD',
    destinationCountry: 'US',
    destinationPort: '',
    shippingMode: 'SEA_LCL',
    preferredIncoterm: 'FOB',
    certifications: '',
    deliveryDeadline: '',
    validDays: '30',
    customLogo: false,
    customPackaging: false,
    customFormula: false,
    designNotes: '',
  });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const set =
    (k: keyof typeof f) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setF({
        ...f,
        [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
      });
  const isOem = ['OEM', 'ODM', 'PRIVATE_LABEL'].includes(f.type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const target = fromInput(f.targetPrice, f.targetCurrency);
      const res = await call<{ rfq: Rfq; matches: unknown[] }>('/rfqs', {
        method: 'POST',
        body: JSON.stringify({
          type: f.type,
          productName: f.productName,
          categoryId: f.categoryId,
          quantity: Number(f.quantity),
          unit: f.unit,
          specifications: f.specifications,
          qualityRequirements: f.qualityRequirements || undefined,
          targetPrice:
            target !== null ? { amountMinor: target, currency: f.targetCurrency } : undefined,
          destinationCountry: f.destinationCountry,
          destinationPort: f.destinationPort || undefined,
          shippingMode: f.shippingMode,
          preferredIncoterm: f.preferredIncoterm || undefined,
          certificationsRequired: f.certifications
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          deliveryDeadline: f.deliveryDeadline || undefined,
          validDays: Number(f.validDays),
          oem: isOem
            ? {
                customLogo: f.customLogo,
                customPackaging: f.customPackaging,
                customFormula: f.customFormula,
                designNotes: f.designNotes || undefined,
              }
            : undefined,
          invitedCompanyId: invited ?? undefined,
          productId: sp.get('productId') ?? undefined,
        }),
      });
      toast.success(t('rfqCreated', { count: res.matches.length }));
      router.push(`/buyer/rfqs/${res.rfq.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const field = (
    k: keyof typeof f,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} value={f[k] as string} onChange={set(k)} {...props} />
    </div>
  );

  return (
    <PageShell title={t('newRfq')}>
      {invited && (
        <p className="mb-4 text-sm text-muted-foreground">
          {t('invited', { company: sp.get('company') ?? invited })}
        </p>
      )}
      <form onSubmit={submit}>
        <Card>
          <CardContent className="grid gap-4 pt-6 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="type">{t('rfqType')}</Label>
              <select id="type" className={selectClass} value={f.type} onChange={set('type')}>
                {RFQ_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`rfqTypes.${x}`)}
                  </option>
                ))}
              </select>
            </div>
            {field('productName', t('productName'), { required: true, minLength: 3 })}
            <div className="space-y-1">
              <Label htmlFor="categoryId">{t('category')}</Label>
              <select
                id="categoryId"
                required
                className={selectClass}
                value={f.categoryId}
                onChange={set('categoryId')}
              >
                <option value="">—</option>
                {cats.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {field('quantity', t('quantity'), { type: 'number', min: 1, required: true })}
              <div className="space-y-1">
                <Label htmlFor="unit">{t('unit')}</Label>
                <select id="unit" className={selectClass} value={f.unit} onChange={set('unit')}>
                  {RFQ_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {unitName(u)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="specifications">{t('specifications')}</Label>
              <Textarea
                id="specifications"
                required
                minLength={10}
                placeholder={t('specificationsHint')}
                value={f.specifications}
                onChange={set('specifications')}
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="qualityRequirements">{t('quality')}</Label>
              <Textarea
                id="qualityRequirements"
                value={f.qualityRequirements}
                onChange={set('qualityRequirements')}
              />
            </div>
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              {field('targetPrice', t('targetPrice'), { inputMode: 'decimal' })}
              <div className="space-y-1">
                <Label htmlFor="targetCurrency">&nbsp;</Label>
                <select
                  id="targetCurrency"
                  className={selectClass}
                  value={f.targetCurrency}
                  onChange={set('targetCurrency')}
                >
                  {['USD', 'EUR', 'JPY', 'VND', 'GBP', 'AUD', 'SGD', 'KRW', 'CNY'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            {field('certifications', t('certifications'), { placeholder: 'HACCP, ISO 22000' })}
            {field('destinationCountry', t('destinationCountry'), {
              required: true,
              maxLength: 2,
              pattern: '[A-Za-z]{2}',
            })}
            {field('destinationPort', t('destinationPort'))}
            <div className="space-y-1">
              <Label htmlFor="shippingMode">{t('shippingMode')}</Label>
              <select
                id="shippingMode"
                className={selectClass}
                value={f.shippingMode}
                onChange={set('shippingMode')}
              >
                {SHIPPING_MODES.map((x) => (
                  <option key={x} value={x}>
                    {t(`shippingModes.${x}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="preferredIncoterm">{t('preferredIncoterm')}</Label>
              <select
                id="preferredIncoterm"
                className={selectClass}
                value={f.preferredIncoterm}
                onChange={set('preferredIncoterm')}
              >
                <option value="">—</option>
                {INCOTERMS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            {field('deliveryDeadline', t('deadline'), { type: 'date' })}
            {field('validDays', t('validDays'), { type: 'number', min: 1, max: 90 })}
            {isOem && (
              <fieldset className="space-y-2 rounded-md border p-3 md:col-span-2">
                <legend className="px-1 text-sm font-medium">{t('oem')}</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  {(['customLogo', 'customPackaging', 'customFormula'] as const).map((k) => (
                    <label key={k} className="flex items-center gap-2">
                      <input type="checkbox" checked={f[k]} onChange={set(k)} /> {t(k)}
                    </label>
                  ))}
                </div>
                <Textarea
                  aria-label={t('designNotes')}
                  placeholder={t('designNotes')}
                  value={f.designNotes}
                  onChange={set('designNotes')}
                />
              </fieldset>
            )}
            <div className="md:col-span-2">
              <ApiErrorAlert error={error} />
              <Button type="submit" disabled={busy}>
                {t('submitRfq')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </PageShell>
  );
}
