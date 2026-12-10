import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { CheckoutView } from '@/views/checkout-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <CheckoutView />
      </RequireAuth>
    </Suspense>
  );
}
