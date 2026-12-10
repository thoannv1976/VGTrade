import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { UniversityAdmin } from '@/views/university-admin';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <UniversityAdmin />
      </RequireAuth>
    </Suspense>
  );
}
