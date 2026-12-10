import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { AdminHome } from '@/views/admin-home';

export const metadata: Metadata = { title: 'Administration' };

export default function Page() {
  return (
    <RequireAuth>
      <AdminHome />
    </RequireAuth>
  );
}
