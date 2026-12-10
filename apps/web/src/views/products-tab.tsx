'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLocale } from '@/i18n/locale-provider';
import { API_BASE_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { firebaseAuth } from '@/lib/firebase';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import type { Product } from './product-editor';

interface ImportResult {
  dryRun: boolean;
  summary: { total: number; valid: number; created: number; errors: number };
  results: { rowNumber: number; sku: string; status: string; errors: string[] }[];
}

const TEMPLATE =
  'SKU,Name (EN),Name (VI),Description (EN),Category,Unit,Currency,Retail price,MOQ,Wholesale tiers,HS code,Markets,Incoterms\n' +
  'VGC-DRIP-002,Drip coffee 10 bags,Cà phê túi lọc 10 túi,Single-origin drip coffee from Lam Dong,coffee,box,USD,12.00,100,100:8.00; 500:6.50,0901.21,JP; SG,FOB; CIF\n';

export function statusVariant(s: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (s === 'PUBLISHED') return 'default';
  if (['REJECTED', 'SUSPENDED', 'OUT_OF_STOCK'].includes(s)) return 'destructive';
  if (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(s)) return 'secondary';
  return 'outline';
}

export function ProductsTab({ companyId, canCreate }: { companyId: string; canCreate: boolean }) {
  const t = useTranslations('products');
  const { locale } = useLocale();
  const { call } = useAuth();
  const list = useApi<{ items: Product[] }>(`/companies/${companyId}/products?limit=100`);
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function runImport(dryRun: boolean) {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      setResult(
        await call<ImportResult>(`/companies/${companyId}/products/import`, {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, contentBase64, dryRun }),
        }),
      );
      if (!dryRun) await list.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    const token = await firebaseAuth().currentUser?.getIdToken();
    const res = await fetch(`${API_BASE_URL}/companies/${companyId}/products/export.csv`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) return setError(new Error(res.statusText));
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function download(text: string, name: string) {
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-2">
        {canCreate ? (
          <Button
            nativeButton={false}
            render={<Link href={`/seller/companies/${companyId}/products/new`} />}
          >
            {t('new')}
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => void exportCsv()}>
          {t('export')}
        </Button>
      </div>
      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('import')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t('importHelp')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => download(TEMPLATE, 'vgtrade-products-template.csv')}
              >
                {t('downloadTemplate')}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                className="text-xs"
                aria-label={t('import')}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void runImport(true)}
              >
                {t('dryRun')}
              </Button>
              {result?.dryRun && result.summary.valid > 0 ? (
                <Button size="sm" disabled={busy} onClick={() => void runImport(false)}>
                  {t('commitImport')}
                </Button>
              ) : null}
            </div>
            {result ? (
              <div>
                <p>{t('importResult', result.summary)}</p>
                <ul className="mt-1 max-h-40 overflow-auto text-xs">
                  {result.results
                    .filter((r) => r.errors.length)
                    .map((r) => (
                      <li key={r.rowNumber} className="text-destructive">
                        #{r.rowNumber} {r.sku}: {r.errors.join('; ')}
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      <ApiErrorAlert error={error ?? list.error} />
      {(list.data?.items ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <div className="rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead />
                <TableHead>{t('sku')}</TableHead>
                <TableHead>{t('name')}</TableHead>
                <TableHead>{t('category')}</TableHead>
                <TableHead>{t('price')}</TableHead>
                <TableHead>{t('moq')}</TableHead>
                <TableHead>{t('stock')}</TableHead>
                <TableHead>{t('status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(list.data?.items ?? []).map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    {p.images[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                      <img src={p.images[0].url} alt="" className="size-10 rounded object-cover" />
                    ) : (
                      <div className="size-10 rounded bg-slate-100" />
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{p.sku}</TableCell>
                  <TableCell>
                    <Link
                      className="text-brand underline"
                      href={`/seller/companies/${companyId}/products/${p.id}`}
                    >
                      {locale === 'vi' ? p.name.vi || p.name.en : p.name.en}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">{p.categoryId}</TableCell>
                  <TableCell>{fmt(p.retailPriceMinor, p.currency, locale)}</TableCell>
                  <TableCell>{p.moq}</TableCell>
                  <TableCell>{p.stockAvailable}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(p.status)}>
                      {t(`statusNames.${p.status}` as 'statusNames.DRAFT')}
                    </Badge>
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
