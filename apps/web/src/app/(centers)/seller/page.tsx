import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { SellerHome } from '@/views/seller-home';

export const metadata: Metadata = { title: 'Seller Center' };

export default function Page() {
  return (
    <RequireAuth>
      <SellerHome />
    </RequireAuth>
  );
}
