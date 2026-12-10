import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { EduHome } from '@/views/edu-home';

export const metadata: Metadata = { title: 'Education Center' };

export default function Page() {
  return (
    <RequireAuth>
      <EduHome />
    </RequireAuth>
  );
}
