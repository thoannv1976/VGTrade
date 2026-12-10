import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { ProductSearch } from '@/views/product-search';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <ProductSearch />
      </RequireAuth>
    </Suspense>
  );
}
