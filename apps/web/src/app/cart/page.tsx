import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { CartView } from '@/views/cart-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <CartView />
      </RequireAuth>
    </Suspense>
  );
}
