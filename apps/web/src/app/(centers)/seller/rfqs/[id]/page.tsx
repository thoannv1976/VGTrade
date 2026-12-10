import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { SellerRfqPage } from '@/views/b2b/seller-b2b';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <SellerRfqPage />
      </RequireAuth>
    </Suspense>
  );
}
