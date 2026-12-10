import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { ClassView } from '@/views/class-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <ClassView />
      </RequireAuth>
    </Suspense>
  );
}
