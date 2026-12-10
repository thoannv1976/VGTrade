import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Seller Center' };

export default function SellerPage() {
  return (
    <ComingSoon
      title="Seller Center"
      phase="Phase 2–3, 5–6, 9"
      description="Each student team runs one export company with its own storefront and back office."
      items={[
        'Company profile & team roles',
        'Store builder',
        'Products, SKUs & wholesale tiers',
        'Inventory',
        'Orders & shipping (simulated)',
        'RFQ & quotations',
        'Dashboard & analytics',
      ]}
    />
  );
}
