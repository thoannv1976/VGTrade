import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { OrderDetail } from '@/views/order-detail';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <OrderDetail />
      </RequireAuth>
    </Suspense>
  );
}
