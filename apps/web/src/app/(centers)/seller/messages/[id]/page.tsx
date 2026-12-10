import { Suspense } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { ConversationView } from '@/views/b2b/conversation';

export default function Page() {
  return (
    <Suspense>
      <RequireAuth>
        <ConversationView />
      </RequireAuth>
    </Suspense>
  );
}
