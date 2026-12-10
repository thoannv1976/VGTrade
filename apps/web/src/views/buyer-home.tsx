'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Button } from '@/components/ui/button';
import { useApi } from '@/lib/use-api';
import type { Order } from './order-detail';
import { OrdersTable } from './orders-list';

export function BuyerHome() {
  const t = useTranslations('orders');
  const tc = useTranslations('cart');
  const orders = useApi<Order[]>('/me/orders');
  return (
    <PageShell
      title={t('title')}
      actions={
        <Button variant="outline" nativeButton={false} render={<Link href="/cart" />}>
          {tc('title')}
        </Button>
      }
    >
      <ApiErrorAlert error={orders.error} />
      <OrdersTable orders={orders.data ?? []} hrefBase="/buyer/orders" />
      <p className="mt-6 text-xs text-muted-foreground">
        <Link href="/products" className="underline">
          {tc('browse')}
        </Link>
      </p>
    </PageShell>
  );
}

export function SellerOrdersTab({ companyId }: { companyId: string }) {
  const orders = useApi<Order[]>(`/companies/${companyId}/orders`);
  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={orders.error} />
      <OrdersTable orders={orders.data ?? []} hrefBase="/seller/orders" showBuyer />
    </div>
  );
}
