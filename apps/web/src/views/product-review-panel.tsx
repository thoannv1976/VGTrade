'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/components/api-error';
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
import type { Product } from './product-editor';
import { statusVariant } from './products-tab';

/** Lecturer queue: products submitted for approval in this class. */
export function ProductReviewPanel({ classId }: { classId: string }) {
  const t = useTranslations('products');
  const tc = useTranslations('common');
  const { locale } = useLocale();
  const { call } = useAuth();
  const [status, setStatus] = useState('SUBMITTED');
  const [comment, setComment] = useState('');
  const queue = useApi<(Product & { companyName: string | null; restricted?: boolean })[]>(
    `/classes/${classId}/products?status=${status}`,
  );

  async function act(id: string, action: 'approve' | 'reject') {
    try {
      await call(`/products/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ comment: comment || undefined }),
      });
      setComment('');
      toast.success(tc('saved'));
      await queue.reload();
    } catch (err) {
      toast.error(errorMessage(err, tc('error')));
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <Input
        placeholder={t('reviewComment')}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={2000}
        className="max-w-xl"
      />
      <select
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        className="h-9 rounded-md border bg-white px-2 text-sm"
        aria-label={t('status')}
      >
        {['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'SUSPENDED'].map(
          (s) => (
            <option key={s} value={s}>
              {t(`statusNames.${s}` as 'statusNames.DRAFT')}
            </option>
          ),
        )}
      </select>
      {(queue.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('reviewEmpty')}</p>
      ) : (
        <div className="rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('company')}</TableHead>
                <TableHead>{t('sku')}</TableHead>
                <TableHead>{t('name')}</TableHead>
                <TableHead>{t('category')}</TableHead>
                <TableHead>{t('price')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(queue.data ?? []).map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.companyName}</TableCell>
                  <TableCell className="font-mono text-xs">{p.sku}</TableCell>
                  <TableCell>
                    <Link
                      className="text-brand underline"
                      href={`/seller/companies/${p.companyId}/products/${p.id}`}
                    >
                      {locale === 'vi' ? p.name.vi || p.name.en : p.name.en}
                    </Link>
                    {p.restricted ? (
                      <Badge variant="destructive" className="ml-2">
                        !
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs">{p.categoryId}</TableCell>
                  <TableCell>{fmt(p.retailPriceMinor, p.currency, locale)}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(p.status)}>
                      {t(`statusNames.${p.status}` as 'statusNames.DRAFT')}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-x-1 whitespace-nowrap">
                    {['SUBMITTED', 'UNDER_REVIEW'].includes(p.status) ? (
                      <>
                        <Button size="xs" onClick={() => void act(p.id, 'approve')}>
                          {t('approve')}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => void act(p.id, 'reject')}
                        >
                          {t('reject')}
                        </Button>
                      </>
                    ) : null}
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
