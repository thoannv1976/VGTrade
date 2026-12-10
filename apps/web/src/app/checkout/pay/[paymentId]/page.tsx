import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { PayView } from '@/views/pay-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <PayView />
      </RequireAuth>
    </Suspense>
  );
}
