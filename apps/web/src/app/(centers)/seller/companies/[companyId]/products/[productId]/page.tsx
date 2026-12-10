import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { ProductEditor } from '@/views/product-editor';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <ProductEditor />
      </RequireAuth>
    </Suspense>
  );
}
