import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { NewConversation } from '@/views/b2b/conversation';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <NewConversation />
      </RequireAuth>
    </Suspense>
  );
}
