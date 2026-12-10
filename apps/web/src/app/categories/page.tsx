import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { CategoriesView } from '@/views/categories-view';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <CategoriesView />
      </RequireAuth>
    </Suspense>
  );
}
