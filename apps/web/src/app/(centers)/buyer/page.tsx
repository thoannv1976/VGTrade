import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { BuyerHome } from '@/views/buyer-home';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <BuyerHome />
      </RequireAuth>
    </Suspense>
  );
}
