import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { BuyerRfqDetail } from '@/views/b2b/buyer-rfq';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <BuyerRfqDetail />
      </RequireAuth>
    </Suspense>
  );
}
