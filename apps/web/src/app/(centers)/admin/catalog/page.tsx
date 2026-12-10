import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { CatalogAdmin } from '@/views/catalog-admin';

export const metadata: Metadata = { title: 'Catalogue' };

export default function Page() {
  return (
    <RequireAuth>
      <CatalogAdmin />
    </RequireAuth>
  );
}
