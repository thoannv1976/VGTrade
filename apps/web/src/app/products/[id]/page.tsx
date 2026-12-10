import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { ProductDetail } from '@/views/product-detail';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <ProductDetail />
      </RequireAuth>
    </Suspense>
  );
}
