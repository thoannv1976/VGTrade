import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { RfqForm } from '@/views/b2b/rfq-form';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <RfqForm />
      </RequireAuth>
    </Suspense>
  );
}
