import { Suspense } from 'react';
import { VerifyView } from '@/views/verify-view';

export default function Page() {
  return (
    <Suspense>
      <VerifyView />
    </Suspense>
  );
}
