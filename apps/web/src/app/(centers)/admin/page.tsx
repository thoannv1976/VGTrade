import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Platform Admin' };

export default function AdminPage() {
  return (
    <ComingSoon
      title="Platform Admin"
      phase="Phase 1, 9"
      description="Multi-tenant administration across universities, users, roles and catalogue."
      items={[
        'Universities & faculties',
        'Users & account lifecycle',
        'Roles & scoped permissions',
        'Categories & markets',
        'Product moderation',
        'Audit log',
      ]}
    />
  );
}
