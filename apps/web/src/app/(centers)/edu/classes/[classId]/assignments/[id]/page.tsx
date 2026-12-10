import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { AssignmentPage } from '@/views/edu/assignment-page';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <AssignmentPage />
      </RequireAuth>
    </Suspense>
  );
}
