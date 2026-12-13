'use client';

import { FileDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/i18n/locale-provider';
import { localTime } from '@/lib/dates';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import { useDownload } from '@/lib/download';

export interface Rfq {
  id: string;
  number: string;
  type: string;
  productName: string;
  categoryId: string;
  quantity: number;
  unit: string;
  specifications: string;
  qualityRequirements?: string;
  targetPrice?: { amountMinor: number; currency: string };
  destinationCountry: string;
  destinationPort?: string;
  shippingMode: string;
  preferredIncoterm?: string;
  certificationsRequired: string[];
  deliveryDeadline?: string;
  oem?: {
    customLogo: boolean;
    customPackaging: boolean;
    customFormula: boolean;
    designNotes?: string;
  };
  buyerDisplay: string;
  visibility: 'PUBLIC' | 'INVITED';
  invitedCompanyId: string | null;
  status: string;
  expiresAt: string;
  createdAt: string;
  matchedCompanyIds?: string[];
}

export interface QuotationItem {
  productId?: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceMinor: number;
}

export interface QuotationDraft {
  currency: string;
  items: QuotationItem[];
  freightMinor: number;
  insuranceMinor: number;
  developmentCostMinor: number;
  incoterm: string;
  namedPlace: string;
  validUntil: string;
  paymentTerms: string;
  leadTimeDays: number;
  sample: { available: boolean; priceMinor?: number; quantity?: number };
  terms?: string;
}

export interface QuotationVersion extends QuotationDraft {
  version: number;
  subtotalMinor: number;
  totalMinor: number;
  warnings: string[];
  sentAt: string;
}

export interface QuotationDetail {
  quotation: {
    id: string;
    number: string;
    rfqId: string;
    rfqNumber: string;
    companyId: string;
    companyName: string;
    status: string;
    currentVersion: number;
    draft: QuotationDraft | null;
    latest: QuotationVersion | null;
    negotiation: {
      at: string;
      by: 'BUYER' | 'SELLER';
      message: string;
      targetUnitPriceMinor?: number;
    }[];
  };
  versions: QuotationVersion[];
  isBuyer: boolean;
  expired: boolean;
  canManage: boolean;
}

export const INCOTERMS = [
  'EXW',
  'FCA',
  'FAS',
  'FOB',
  'CPT',
  'CIP',
  'CFR',
  'CIF',
  'DAP',
  'DPU',
  'DDP',
] as const;
export const PAYMENT_TERMS = [
  'TT_ADVANCE',
  'TT_30_70',
  'TT_50_50',
  'LC_AT_SIGHT',
  'LC_USANCE_60',
  'DP',
  'OPEN_ACCOUNT_30',
] as const;
export const SHIPPING_MODES = ['SEA_FCL', 'SEA_LCL', 'AIR', 'EXPRESS', 'RAIL', 'ROAD'] as const;
export const RFQ_TYPES = ['STANDARD', 'SAMPLE', 'OEM', 'ODM', 'PRIVATE_LABEL'] as const;
export const RFQ_UNITS = [
  'piece',
  'box',
  'pack',
  'bag',
  'bottle',
  'kg',
  'tonne',
  'set',
  'carton',
  'pallet',
  'metre',
  'litre',
] as const;

export const selectClass = 'h-9 w-full rounded-md border bg-white px-2 text-sm';

/** Unit name in the reader's language; unknown units are shown as entered. */
export function useUnitName(): (unit: string) => string {
  const t = useTranslations('products');
  return (u) =>
    (RFQ_UNITS as readonly string[]).includes(u) ? t(`units.${u}` as 'units.piece') : u;
}

export function RfqStatus({ status }: { status: string }) {
  const t = useTranslations('b2b.rfqStatuses');
  return (
    <Badge variant={status === 'OPEN' ? 'default' : status === 'AWARDED' ? 'secondary' : 'outline'}>
      {t.has(status) ? t(status) : status}
    </Badge>
  );
}

export function QuotationStatus({ status }: { status: string }) {
  const t = useTranslations('b2b.quotationStatuses');
  const v =
    status === 'ACCEPTED'
      ? 'default'
      : ['NOT_SELECTED', 'WITHDRAWN', 'REJECTED', 'EXPIRED'].includes(status)
        ? 'outline'
        : 'secondary';
  return <Badge variant={v}>{t.has(status) ? t(status) : status}</Badge>;
}

export function PdfButton({ path, filename }: { path: string; filename: string }) {
  const t = useTranslations('b2b');
  const download = useDownload();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => download(path, filename).catch((e: Error) => toast.error(e.message))}
    >
      <FileDown className="size-4" aria-hidden /> {t('pdf')}
    </Button>
  );
}

/** Read-only RFQ facts, shared by buyer and supplier pages. */
export function RfqFacts({ rfq }: { rfq: Rfq }) {
  const unitName = useUnitName();
  const t = useTranslations('b2b');
  const { locale } = useLocale();
  const rows: [string, React.ReactNode][] = [
    [t('rfqType'), t(`rfqTypes.${rfq.type}`)],
    [t('quantity'), `${rfq.quantity.toLocaleString(locale)} ${unitName(rfq.unit)}`],
    [
      t('destination'),
      `${rfq.destinationCountry}${rfq.destinationPort ? ` – ${rfq.destinationPort}` : ''}`,
    ],
    [t('shippingMode'), t(`shippingModes.${rfq.shippingMode}`)],
    [t('preferredIncoterm'), rfq.preferredIncoterm ?? '—'],
    [
      t('targetPriceShort'),
      rfq.targetPrice ? fmt(rfq.targetPrice.amountMinor, rfq.targetPrice.currency, locale) : '—',
    ],
    [t('certificationsShort'), rfq.certificationsRequired.join(', ') || '—'],
    [t('deadline'), rfq.deliveryDeadline ?? '—'],
    [t('expires'), rfq.expiresAt.slice(0, 10)],
  ];
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="text-muted-foreground">{t('specifications')}</p>
        <p className="whitespace-pre-wrap">{rfq.specifications}</p>
      </div>
      {rfq.qualityRequirements && (
        <div>
          <p className="text-muted-foreground">{t('quality')}</p>
          <p className="whitespace-pre-wrap">{rfq.qualityRequirements}</p>
        </div>
      )}
      {rfq.oem && (
        <p>
          <span className="text-muted-foreground">{t('oem')}: </span>
          {[
            rfq.oem.customLogo && t('customLogo'),
            rfq.oem.customPackaging && t('customPackaging'),
            rfq.oem.customFormula && t('customFormula'),
          ]
            .filter(Boolean)
            .join(', ') || '—'}
          {rfq.oem.designNotes ? ` – ${rfq.oem.designNotes}` : ''}
        </p>
      )}
    </div>
  );
}

/** One sent version, with totals, terms, Incoterm warnings and PDF. */
export function VersionCard({
  quotationId,
  number,
  v,
}: {
  quotationId: string;
  number: string;
  v: QuotationVersion;
}) {
  const t = useTranslations('b2b');
  const { locale } = useLocale();
  const unitName = useUnitName();
  const m = (x: number) => fmt(x, v.currency, locale);
  return (
    <div className="space-y-2 rounded-md border bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {t('version', { v: v.version })} ·{' '}
          <span className="text-xs text-muted-foreground">{localTime(v.sentAt)}</span>
        </p>
        <PdfButton
          path={`/quotations/${quotationId}/versions/${v.version}/pdf`}
          filename={`${number}-v${v.version}.pdf`}
        />
      </div>
      <table className="w-full text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="text-left">{t('description')}</th>
            <th className="text-right">{t('quantity')}</th>
            <th className="text-right">{t('unitPrice')}</th>
            <th className="text-right">{t('total')}</th>
          </tr>
        </thead>
        <tbody>
          {v.items.map((i, k) => (
            <tr key={k}>
              <td>{i.description}</td>
              <td className="text-right">
                {i.quantity.toLocaleString(locale)} {unitName(i.unit)}
              </td>
              <td className="text-right">{m(i.unitPriceMinor)}</td>
              <td className="text-right">{m(i.unitPriceMinor * i.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-1 text-xs sm:grid-cols-2">
        {v.freightMinor > 0 && (
          <span>
            {t('freight')}: {m(v.freightMinor)}
          </span>
        )}
        {v.insuranceMinor > 0 && (
          <span>
            {t('insurance')}: {m(v.insuranceMinor)}
          </span>
        )}
        {v.developmentCostMinor > 0 && (
          <span>
            {t('development')}: {m(v.developmentCostMinor)}
          </span>
        )}
        <span>
          {t('incoterm')}: <b>{v.incoterm}</b> {v.namedPlace} (Incoterms® 2020)
        </span>
        <span>
          {t('paymentTerms')}: {t(`paymentTermsList.${v.paymentTerms}`)}
        </span>
        <span>
          {t('leadTime')}: {t('leadTimeDays', { days: v.leadTimeDays })}
        </span>
        <span>
          {t('validUntil')}: {v.validUntil}
        </span>
        <span>
          {t('sample')}:{' '}
          {v.sample.available
            ? `${t('sampleAvailable')}${v.sample.priceMinor !== undefined ? ` – ${v.sample.quantity ?? 1} × ${m(v.sample.priceMinor)}` : ''}`
            : t('noSample')}
        </span>
      </div>
      {v.terms && <p className="text-xs whitespace-pre-wrap">{v.terms}</p>}
      <p className="text-right font-semibold">
        {t('total')}: {m(v.totalMinor)}
      </p>
      {v.warnings.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <p className="font-medium">{t('warnings')}</p>
          <ul className="list-disc pl-4">
            {v.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface Guide {
  group: string;
  anyMode: boolean;
  mainCarriage: string;
  insurance: string;
  exportClearance: string;
  importClearance: string;
  riskPasses: string;
}

/** Incoterms 2020 responsibilities for one term (guidance only). */
export function IncotermGuide({ term }: { term: string }) {
  const t = useTranslations('b2b');
  const guide = useApi<{ terms: Record<string, Guide> }>('/incoterms');
  const g = guide.data?.terms[term];
  if (!g) return null;
  const who = (x: string) => t(`party.${x}`);
  return (
    <div className="rounded-md border bg-slate-50 p-3 text-xs">
      <p className="mb-1 font-semibold">{t('incotermGuide', { term })}</p>
      <ul className="grid gap-0.5 sm:grid-cols-2">
        <li>{g.anyMode ? t('anyMode') : t('seaOnly')}</li>
        <li>
          {t('mainCarriage')}: {who(g.mainCarriage)}
        </li>
        <li>
          {t('insuranceBy')}: {who(g.insurance)}
        </li>
        <li>
          {t('exportClearance')}: {who(g.exportClearance)}
        </li>
        <li>
          {t('importClearance')}: {who(g.importClearance)}
        </li>
        <li>
          {t('riskPasses')}: {g.riskPasses}
        </li>
      </ul>
      <p className="mt-1 text-muted-foreground">{t('guideNote')}</p>
    </div>
  );
}
