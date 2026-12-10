import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { CompanyWorkspace } from '@/views/company-workspace';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <CompanyWorkspace />
      </RequireAuth>
    </Suspense>
  );
}
