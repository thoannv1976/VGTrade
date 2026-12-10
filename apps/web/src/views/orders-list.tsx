'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLocale } from '@/i18n/locale-provider';
import { fmt } from '@/lib/money';
import { type Order, StatusBadges } from './order-detail';

export function OrdersTable({
  orders,
  hrefBase,
  showBuyer,
}: {
  orders: Order[];
  hrefBase: string;
  showBuyer?: boolean;
}) {
  const t = useTranslations('orders');
  const tc = useTranslations('cart');
  const format = useFormatter();
  const { locale } = useLocale();
  if (!orders.length) return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  return (
    <div className="rounded-md border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('number')}</TableHead>
            <TableHead>{t('date')}</TableHead>
            <TableHead>{showBuyer ? t('buyer') : tc('seller')}</TableHead>
            <TableHead>{t('total')}</TableHead>
            <TableHead>{t('status')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((o) => (
            <TableRow key={o.id}>
              <TableCell>
                <Link href={`${hrefBase}/${o.id}`} className="font-mono text-brand underline">
                  {o.number}
                </Link>
              </TableCell>
              <TableCell className="text-xs">
                {o.createdAt
                  ? format.dateTime(new Date(o.createdAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : ''}
              </TableCell>
              <TableCell>{showBuyer ? o.buyerName : o.companyName}</TableCell>
              <TableCell>{fmt(o.totalMinor, o.paymentCurrency, locale)}</TableCell>
              <TableCell>
                <StatusBadges o={o} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
