import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { AccountView } from '@/views/account-view';

export const metadata: Metadata = { title: 'Account' };

export default function Page() {
  return (
    <RequireAuth>
      <AccountView />
    </RequireAuth>
  );
}
