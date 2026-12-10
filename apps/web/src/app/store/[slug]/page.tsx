import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { Storefront } from '@/views/storefront';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <Storefront />
      </RequireAuth>
    </Suspense>
  );
}
