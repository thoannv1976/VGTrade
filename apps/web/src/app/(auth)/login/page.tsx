import { Suspense } from 'react';
import { LoginView } from '@/views/login-view';

export default function Page() {
  return (
    <Suspense>
      <LoginView />
    </Suspense>
  );
}
