import { Suspense } from 'react';
import { RegisterView } from '@/views/register-view';

export default function Page() {
  return (
    <Suspense>
      <RegisterView />
    </Suspense>
  );
}
