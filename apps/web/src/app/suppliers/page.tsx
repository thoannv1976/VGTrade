import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { SuppliersView } from '@/views/suppliers-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <SuppliersView />
      </RequireAuth>
    </Suspense>
  );
}
